// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// word-crowding.mjs — HOW OFTEN EACH WORD OF THE NAME APPEARS ON THE REGISTERS SEARCHED, from the counts the run already
// holds. Computed, never judged (design, 2026-12-09).
//
// The lawyer sizes each word's field on every preliminary: the filings that contain it, those in the client's classes,
// the word alone, and the marketplace titles. She reads the result as strength, never as a rating. The model is told the
// same fact is given, so code builds it from what the run asked, and asks nothing new: a word and office with no count in
// the run reads `not counted`, and filling it would be a register call the run did not buy.
//
// WHAT A COUNT CAN SAY, measured on saved runs (2026-12-09):
//   - A register total counts filings of ANY status. The request carries no status filter; only a fetched record carries
//     one. So a register count says "any status", and "live" is said only of records an enumeration fetched.
//   - A count is per office only where the run kept it per office: an enumeration keeps each record's office, and an
//     over-ceiling slice keeps the register's per-office counts. A count-only probe asks every region in one call and keeps
//     one total; that total is shown as the offices together, never split.
//   - Every plan entry is scoped to classes. A count fills "in the classes the order searched" only where it covered
//     exactly those classes, and "in any class" only where it carried no class at all.
//   - A marketplace title count is read from the results the common-law search returned, a page per platform: a lower
//     bound always.
// A count is exact or a lower bound, and says which. An errored slice, a refused one, a null total and a question never
// asked are not zero: each reads `not counted`, with the reason the run recorded where it recorded one.
//
// NO THRESHOLD AND NO LABEL. Nothing here compares a count with a number, and nothing names a word crowded or weak.
// Nothing reads this fact to set a band, keep a row or gate a stage: it is read by its block and by the run record.
//
// The derivation is PURE (`wordCrowding`); `wordCrowdingFromRun` reads a run folder, with no network call, so a saved run
// gives the same fact offline.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { formWords, positionIn, prepareForm, titleForms } from "./title-position.mjs";
import { driverDir } from "../shared/driver-dir.mjs";

export const WORD_CROWDING_SCHEMA = 1;
export const NOT_COUNTED = "not counted";
export const NOT_COMPUTED = "not computed";
/** The four counts each word gets, in the order the block prints them. */
export const COLUMNS = Object.freeze(["inClasses", "anyClass", "alone", "marketplace"]);
// The general web is not a marketplace: its results are pages, not titles offered for sale.
const NOT_A_MARKETPLACE = new Set(["web"]);

const countOf = (v) => {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const classList = (v) => (Array.isArray(v) ? [...new Set(v.map((c) => String(c).trim()).filter(Boolean))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)) : []);
const sameClasses = (a, b) => a.length === b.length && a.every((c, i) => c === b[i]);
const officeList = (v) => (Array.isArray(v) ? [...new Set(v.map((o) => String(o).trim().toUpperCase()).filter(Boolean))].sort() : []);
const trimWord = (w) => String(w ?? "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** Is this question's term the word itself, as the position fact compares two strings? A stack, a pattern or a phrase is not. */
function termIsWord(term, prepared) {
  if (typeof term !== "string" || /[*?]/.test(term)) return false;
  return positionIn(term, prepared) === "whole";
}

/**
 * One question the run asked, with its answer, in the shape the derivation reads. PURE.
 * question: { from, predicate: "contains" | "alone", term, classes: [..] | null (no class), narrowed }
 * answer:   { kind: "records", exhausted, total, records: [{ id, office, live, mark }] }
 *         | { kind: "register", total, floor, perOffice: { office: n } | null, records: [...] }
 *         | { kind: "none", why }
 */
export function answerOfBlock(block) {
  if (!block || typeof block !== "object") return { kind: "none", why: "not asked: the run holds no answer to this question" };
  if (block.error) return { kind: "none", why: `the register did not answer: ${String(block.reason ?? "no reason recorded").slice(0, 160)}` };
  if (block.deferred) return { kind: "none", why: `not run: ${String(block.reason ?? block.deferred).slice(0, 160)}` };
  const records = [];
  const seen = new Set();
  for (const r of [...(Array.isArray(block.records) ? block.records : []), ...(Array.isArray(block.sample) ? block.sample : [])]) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const id = String(r.record_id ?? r.recordId ?? r.guid ?? "").trim();
    if (!id || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    const status = String(r.screen?.live_status ?? r.statusClass ?? "").toLowerCase();
    records.push({ id, office: String(r.office ?? r.territory ?? r.jurisdictions ?? "").trim().toUpperCase() || null,
      live: status === "live" ? true : status === "dead" ? false : null, mark: r.mark_text ?? r.mark ?? null });
  }
  const total = countOf(block.total_hits ?? block.count);
  if (String(block.state ?? "").toLowerCase() === "enumerated") {
    // Exact only against a total: an enumeration that names no total cannot say it fetched everything, and one that also
    // fetched nothing has counted nothing.
    if (total == null && !records.length) return { kind: "none", why: "the register gave no total and no record for this question" };
    return { kind: "records", exhausted: total != null && records.length >= total, total, records };
  }
  const perOffice = block.per_office_counts && typeof block.per_office_counts === "object" && !Array.isArray(block.per_office_counts)
    ? Object.fromEntries(Object.entries(block.per_office_counts).map(([o, n]) => [String(o).trim().toUpperCase(), countOf(n)]).filter(([o, n]) => o && n != null)) : null;
  const floor = countOf(block.total_floor);
  if (total == null && floor == null && !(perOffice && Object.keys(perOffice).length)) {
    return { kind: "none", why: `the register gave no count${block.reason ? `: ${String(block.reason).slice(0, 160)}` : ""}` };
  }
  return { kind: "register", total, floor, perOffice: perOffice && Object.keys(perOffice).length ? perOffice : null, records };
}

/**
 * The questions a run folder's plan files hold, each joined to its answer. Reads the frozen plan, every supplemental plan
 * and band under `register-units/`, and the crowd-context pass. An entry's empty classes inherit the plan's (every register
 * entry is class-scoped); a crowd-context entry with none counted in every class. PURE over parsed documents.
 */
export function questionsOf({ plan = null, supplemental = [], bands = [], crowdPlan = null, crowdBand = null }) {
  // Every block a question has. A question answered twice keeps both answers, each its own count line: measured on the
  // twelve tuning runs (2026-12-09) no question was, and a later one silently replacing an earlier one would lose a count.
  const blocks = new Map();
  for (const b of [...bands.flat(), ...(Array.isArray(crowdBand) ? crowdBand : crowdBand?.blocks ?? [])]) {
    if (b && typeof b === "object" && b.qid) blocks.set(String(b.qid), [...(blocks.get(String(b.qid)) ?? []), b]);
  }
  const planClasses = classList(plan?.nice_classes);
  const planRegions = officeList(plan?.regions);
  const out = [];
  const seen = new Set();
  const add = (e, { anyClassWhenEmpty }) => {
    const qid = String(e?.qid ?? "").trim();
    if (!qid || seen.has(qid)) return;
    seen.add(qid);
    const predicate = e?.predicate === "default" ? "contains" : e?.predicate === "exact" ? "alone" : null;
    if (!predicate) return;
    const own = classList(e?.nice_classes);
    const classes = own.length ? own : anyClassWhenEmpty ? null : planClasses.length ? planClasses : null;
    // A question narrowed by goods wording or by an owner counts a slice of the word's field, not the field.
    const narrowed = Boolean(e?.goods_text || e?.narrows || e?.owner || (Array.isArray(e?.terms) && e.terms.length > 1));
    // An entry with no regions of its own asks the plan's (the executor's inheritance); the offices a question covered are
    // what an exhausted enumeration's zero is exact for.
    // An office the register left out of the question (a goods-narrowed list names them) was not covered by it.
    const ownRegions = officeList(e?.regions);
    const asked = ownRegions.length ? ownRegions : planRegions.length ? planRegions : null;
    const answers = blocks.get(qid) ?? [null];
    answers.forEach((block, i) => {
      const leftOut = new Set(officeList(block?.offices_without_goods_field));
      out.push({ from: answers.length > 1 ? `${qid} (answer ${i + 1} of ${answers.length})` : qid,
        predicate, term: Array.isArray(e?.terms) ? (e.terms.length === 1 ? e.terms[0] : null) : e?.term ?? null,
        classes, narrowed, regions: asked ? asked.filter((o) => !leftOut.has(o)) : null, answer: answerOfBlock(block) });
    });
  };
  for (const e of plan?.entries ?? []) add(e, { anyClassWhenEmpty: false });
  for (const doc of supplemental) for (const e of (Array.isArray(doc) ? doc : doc?.entries) ?? []) add(e, { anyClassWhenEmpty: false });
  for (const e of crowdPlan?.entries ?? (Array.isArray(crowdPlan) ? crowdPlan : [])) add(e, { anyClassWhenEmpty: true });
  return out;
}

/**
 * The Knockout's own name counts (register-counts.json) as questions: each name's `containing` and `identical` totals,
 * across the offices counted together, of any status. A name of one word is that word's count; a longer name's is not.
 */
export function questionsOfNameCounts(doc) {
  const out = [];
  for (const m of doc?.marks ?? []) {
    const classes = classList(m?.classes);
    for (const [key, predicate] of [["containing", "contains"], ["identical", "alone"]]) {
      const cell = m?.counts?.[key];
      if (!cell) continue;
      const total = countOf(cell.total);
      const floor = countOf(cell.floor);
      const answer = total != null ? { kind: "register", total, floor: null, perOffice: null, records: [] }
        : floor != null ? { kind: "register", total: null, floor, perOffice: null, records: [] }
        : { kind: "none", why: `the register gave no count${cell.unavailable ? `: ${String(cell.unavailable).slice(0, 160)}` : ""}` };
      const regions = officeList(doc?.scope?.regions);
      out.push({ from: `register-counts.json: "${m.name}", ${key}`, predicate, term: m?.name ?? null, classes: classes.length ? classes : null, narrowed: false,
        regions: regions.length ? regions : null, answer });
    }
  }
  return out;
}

/** The common-law grid's marketplace cells, merged across the grid files. PURE. */
export function marketplaceCellsOf(grids) {
  const cells = [];
  for (const g of grids) for (const c of Array.isArray(g?.cells) ? g.cells : []) {
    const platform = String(c?.platform ?? "").trim();
    if (!platform || NOT_A_MARKETPLACE.has(platform.toLowerCase())) continue;
    if (c?.status !== "hit" && c?.status !== "no_hit") continue;
    cells.push({ platform, term: String(c?.term ?? ""), candidates: Array.isArray(c?.candidates) ? c.candidates : [] });
  }
  return cells;
}

// One count line from one question: what it counted, where, how exactly. `pick` chooses the records a records-answer counts
// (every record for "contains", the word alone for "alone"); a register answer is the register's own count.
function countFrom(q, pick) {
  const a = q.answer;
  const base = { from: q.from, classes: q.classes, covered: q.regions ?? null };
  if (a.kind === "records") {
    const by = new Map();
    for (const r of a.records.filter(pick)) {
      const k = r.office ?? "office not recorded";
      const cur = by.get(k) ?? { office: k, n: 0, live: 0, statusKnown: 0 };
      cur.n += 1;
      if (r.live != null) { cur.statusKnown += 1; if (r.live) cur.live += 1; }
      by.set(k, cur);
    }
    return { ...base, what: "records", exact: a.exhausted, fetched: a.records.length, total: a.total,
      offices: [...by.values()].sort((x, y) => y.n - x.n || x.office.localeCompare(y.office)) };
  }
  if (a.kind === "register") {
    // A register count is the field's count, never the word-alone subset of a wider question.
    if (pick !== ALL && q.predicate !== "alone") return null;
    if (a.perOffice) {
      return { ...base, what: "register", exact: true, total: a.total,
        offices: Object.entries(a.perOffice).map(([office, n]) => ({ office, n })).sort((x, y) => y.n - x.n || x.office.localeCompare(y.office)) };
    }
    return { ...base, what: "register", exact: a.total != null, total: a.total ?? a.floor, together: true };
  }
  return null;
}
const ALL = () => true;

/**
 * The fact: for each name, each word of each of its forms, the four counts. PURE.
 * names: [{ name, classes }] (the classes the order searched for that name); questions: questionsOf / questionsOfNameCounts;
 * marketplace: marketplaceCellsOf, or null where the run holds no common-law grid.
 */
export function wordCrowding({ names, questions = [], marketplace = null }) {
  const list = (Array.isArray(names) ? names : []).filter((n) => String(n?.name ?? "").trim());
  if (!list.length) return { schema: WORD_CROWDING_SCHEMA, state: "unknown", why: "the order names no title", names: [] };
  const out = [];
  for (const n of list) {
    const searched = classList(n.classes);
    const words = new Map();
    for (const form of titleForms([n.name])) {
      for (const raw of formWords(form)) {
        const word = trimWord(raw);
        if (!word) continue;
        const prepared = prepareForm(word);
        const key = [...prepared.whole][0];
        if (!key) continue;
        if (words.has(key)) { const w = words.get(key); if (!w.forms.includes(form)) w.forms.push(form); continue; }
        words.set(key, { word, forms: [form], prepared });
      }
    }
    const rows = [];
    for (const { word, forms, prepared } of words.values()) {
      const onWord = questions.filter((q) => !q.narrowed && termIsWord(q.term, prepared));
      const isAlone = (r) => positionIn(r.mark, prepared) === "whole";
      const cell = (qs, pick) => {
        const counts = qs.map((q) => countFrom(q, pick)).filter(Boolean);
        if (counts.length) return { counts };
        const why = [...new Set(qs.filter((q) => q.answer.kind === "none").map((q) => `\`${q.from}\`: ${q.answer.why}`))];
        return { notCounted: why.length ? why : ["no question in the run asked for this word"] };
      };
      const contains = onWord.filter((q) => q.predicate === "contains");
      const inClasses = searched.length ? cell(contains.filter((q) => q.classes && sameClasses(q.classes, searched)), ALL)
        : { notCounted: ["the order searched no classes"] };
      const anyClass = cell(contains.filter((q) => q.classes == null), ALL);
      // The word alone: every question on the word whose records can hold it alone, and the register's own count of it.
      const alone = cell(onWord.filter((q) => q.predicate === "alone" || q.answer.kind === "records"), isAlone);
      let market;
      if (!marketplace) market = { notCounted: ["the run holds no common-law grid"] };
      else {
        const cells = marketplace.filter((c) => termIsWord(c.term, prepared));
        if (!cells.length) market = { notCounted: ["no marketplace search in the run asked for this word"] };
        else {
          const byPlatform = new Map();
          for (const c of cells) {
            const p = byPlatform.get(c.platform) ?? { platform: c.platform, read: new Set(), holding: new Set() };
            for (const x of c.candidates) {
              const url = String(x?.url ?? x?.title ?? "").trim();
              if (!url) continue;
              p.read.add(url);
              const titleWords = formWords(String(x?.title ?? "")).map(trimWord);
              if (titleWords.some((t) => positionIn(t, prepared) === "whole")) p.holding.add(url);
            }
            byPlatform.set(c.platform, p);
          }
          market = { counts: [...byPlatform.values()].map((p) => ({ platform: p.platform, titles: p.holding.size, read: p.read.size, exact: false }))
            .sort((x, y) => y.titles - x.titles || x.platform.localeCompare(y.platform)) };
        }
      }
      rows.push({ word, forms, inClasses, anyClass, alone, marketplace: market });
    }
    out.push({ name: n.name, classes: searched, offices: officeList(n.offices), words: rows });
  }
  return { schema: WORD_CROWDING_SCHEMA, state: "computed", names: out };
}

const readJsonOrNull = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const filesIn = (dir, suffix) => { try { return readdirSync(dir).filter((f) => f.endsWith(suffix)).sort().map((f) => join(dir, f)); } catch { return []; } };

/**
 * The fact for a run folder, read offline. names: [{ name, classes }], or null to take the clearance's title and the
 * plan's classes. Reads only files the run wrote; no network call.
 */
export function wordCrowdingFromRun(runDir, names = null) {
  const driver = driverDir(runDir);
  const units = join(runDir, "register-units");
  const plan = readJsonOrNull(join(driver, "register-plan.json"));
  const nameCounts = readJsonOrNull(join(driver, "register-counts.json"));
  const questions = [
    ...questionsOf({
      plan,
      supplemental: filesIn(units, "-supplemental-plan.json").map(readJsonOrNull).filter(Boolean),
      bands: filesIn(units, "-band.json").map(readJsonOrNull).map((d) => (Array.isArray(d) ? d : d?.blocks ?? [])),
      crowdPlan: readJsonOrNull(join(driver, "crowd-context-plan.json")),
      crowdBand: readJsonOrNull(join(driver, "crowd-context-band.json")),
    }),
    ...questionsOfNameCounts(nameCounts),
  ];
  const grids = [join(runDir, "common-law-grid.json"), ...filesIn(runDir, ".json").filter((f) => /common-law-grid\.half-[^.]+\.json$/.test(f))]
    .filter((f) => existsSync(f)).map(readJsonOrNull).filter(Boolean);
  // A name given without its classes takes the ones it was counted in (a Knockout's), else the plan's.
  const countedIn = (name) => (nameCounts?.marks ?? []).find((m) => String(m?.name ?? "").trim().toLowerCase() === String(name).trim().toLowerCase())?.classes
    ?? nameCounts?.scope?.classes ?? plan?.nice_classes ?? [];
  let list = names?.map((n) => (n?.classes == null ? { ...n, classes: countedIn(n.name) } : n)) ?? null;
  if (!list) {
    // The order as the run kept it; a run from before the kept order has its title and classes in status.json, which is
    // what the pipeline rebuilds such a run's order from.
    const order = readJsonOrNull(join(driver, "accepted-order.json"))?.order ?? readJsonOrNull(join(runDir, "status.json"));
    const titles = Array.isArray(order?.marks) && order.marks.length ? order.marks.map((m) => (typeof m === "string" ? m : m?.name)) : [order?.markName];
    list = titles.filter(Boolean).map((name) => ({ name, classes: plan?.nice_classes ?? order?.classes ?? [] }));
  }
  // The offices the order searched: the plan's regions, or a Knockout's counted scope.
  const searchedOffices = plan?.regions ?? nameCounts?.scope?.regions ?? [];
  list = list.map((n) => (n.offices ? n : { ...n, offices: searchedOffices }));
  return wordCrowding({ names: list, questions, marketplace: grids.length ? marketplaceCellsOf(grids) : null });
}

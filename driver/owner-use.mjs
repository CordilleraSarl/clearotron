// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// owner-use.mjs — WHAT EACH OWNER DOES WITH ITS MARK, AS THIS RUN FOUND IT: one record shape per owner, on a clearance and
// on a Knockout, and the block that hands it to the stages that rate and review.
//
// Whether an owner trades in the client's field is the fact a dispute's type turns on, and a model that is never handed it
// guesses it from the owner's name. This module computes nothing about the owner: it says, for each owner of a record the
// stage is handed, whether the run looked, where, what the answer says, and the source. A fact decides nothing here: no
// band, no row and no stage reads it, only the block and the run's record.
//
// FOUR STATUSES, each its own value, and never read as one another:
//   found                   a lookup answered; the answer is quoted, with its source
//   not found where looked  a lookup answered that it found nothing (the code-owned no-result answer)
//   looked, no answer       a lookup was sent and did not answer: failed, refused or unsaved. Not "no result" (2026-10-28)
//   not looked for          no lookup was made for this owner
// The status comes from the lookup's own record, never from the owner's name or classes. An answer is quoted, not read:
// "found" says a lookup answered, and the quote says what it answered, so a reader sees an answer that found little for
// what it is.
import { createHash } from "node:crypto";

export const OWNER_USE_STATUSES = Object.freeze(["found", "not found where looked", "looked, no answer", "not looked for"]);
export const OWNER_USE_FILE = "owner-use.json";
// The heading is design's draft wording, character for character (its final form arrives with the manual's next draft).
export const OWNER_USE_HEADING = "What each owner does with its mark, as far as the lookups that reached this stage show. Each line says whether one reached it, where it looked, and what it found, with the source.";
// An answer longer than this is quoted to here and points at the whole answer, as the Knockout's review evidence does.
export const OWNER_USE_ANSWER_CHARS = 1500;
// The code-owned answer of a lookup that found nothing (owner-use-check.mjs, the clearance's use check).
export const OWNER_USE_NO_RESULT = "perplexity_research — no result";

const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const list = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
const ownerKey = (s) => one(s).toLowerCase();

/**
 * One owner's record. PURE.
 * `marks`: the marks of the owner's filings, which name it in the line, never the name screened.
 * @returns {{owner: string, marks: string[], records: string[], status: string, sells: string|null, answer_file: string|null,
 *   sources: string[], where: string|null, question: string|null, date: string|null}}
 */
export function ownerUseRecord({ owner, marks = [], records = [], status, sells = null, answerFile = null, sources = [], where = null, question = null, date = null }) {
  if (!OWNER_USE_STATUSES.includes(status)) throw new Error(`owner-use: "${status}" is not a status`);
  return {
    owner: one(owner), marks: [...new Set(list(marks).map(one).filter(Boolean))], records: [...new Set(list(records).map((r) => one(r)).filter(Boolean))], status,
    sells: status === "found" ? one(sells) || null : null, answer_file: answerFile ?? null,
    sources: [...new Set(list(sources).map(one).filter(Boolean))], where: where ? one(where) : null,
    question: question ? one(question) : null, date: date ? String(date) : null,
  };
}

/**
 * A Knockout owner lookup (a row of owner-checks.json) as a record. `answerText` is its saved answer, or null when none is
 * on disk. PURE.
 */
export function fromOwnerCheck(c, answerText) {
  const base = {
    owner: c?.owner, marks: list(c?.filingMarks).map((f) => f?.mark), records: c?.recordIds, question: c?.query ?? null, date: c?.ts ?? null,
    where: c?.notRun === true ? null : ["web research", c?.service, c?.preset].filter(Boolean).join(", "),
  };
  if (c?.notRun === true) return ownerUseRecord({ ...base, status: "not looked for" });
  const text = one(answerText);
  if (!c?.ok || !text) return ownerUseRecord({ ...base, status: "looked, no answer" });
  if (text === OWNER_USE_NO_RESULT) return ownerUseRecord({ ...base, status: "not found where looked", sources: [] });
  return ownerUseRecord({ ...base, status: "found", sells: text, answerFile: c.payloadFile ? `research/${c.payloadFile}` : null, sources: [c.source].filter(Boolean) });
}

/**
 * The Knockout's records for a group of names: one per owner of the filings handed for those names, the lookup made for it
 * where there is one, else `not looked for`. recordsDoc: the order's held register records ({ marks: [{ name, records:
 * [{ recordId, owner }] }] }); checksDoc: owner-checks.json ({ checks }), or null; answerOf(payloadFile) → text or null.
 * An identical question asked for two names is one record. PURE but for answerOf.
 */
export function knockoutOwnerUse({ recordsDoc, checksDoc, names, answerOf = () => null }) {
  const want = new Set(list(names).map(ownerKey));
  const filings = (recordsDoc?.marks ?? []).filter((m) => want.has(ownerKey(m?.name))).flatMap((m) => list(m?.records));
  const checks = list(checksDoc?.checks).filter((c) => want.has(ownerKey(c?.mark)));
  const out = [];
  const byQuestion = new Set();
  const covered = new Set();
  for (const c of checks) {
    if (c?.query && byQuestion.has(c.query)) { list(c.recordIds).forEach((r) => covered.add(one(r))); continue; }
    if (c?.query) byQuestion.add(c.query);
    out.push(fromOwnerCheck(c, c?.payloadFile ? answerOf(c.payloadFile) : null));
    list(c.recordIds).forEach((r) => covered.add(one(r)));
  }
  // Every other owner of a filing handed: no lookup was made for it.
  const rest = new Map();
  for (const f of filings) {
    const id = one(f?.recordId);
    if (!id || covered.has(id) || !one(f?.owner)) continue;
    const k = ownerKey(f.owner);
    if (!rest.has(k)) rest.set(k, { owner: f.owner, marks: [], records: [] });
    rest.get(k).records.push(id);
    if (one(f?.mark)) rest.get(k).marks.push(f.mark);
  }
  for (const r of rest.values()) out.push(ownerUseRecord({ ...r, status: "not looked for" }));
  return out;
}

const quote = (text) => {
  const t = one(text);
  return t.length > OWNER_USE_ANSWER_CHARS ? `"${t.slice(0, OWNER_USE_ANSWER_CHARS)}…" (cut)` : `"${t}"`;
};

/** One record's line in the block: data only. PURE. */
export function ownerUseLine(r) {
  const records = r.records.length ? `, records ${r.records.join(", ")}` : "";
  const marks = (r.marks ?? []).map((m) => `"${m}"`);
  const holds = marks.length ? ` (proprietor of the filings for ${marks.length > 1 ? `${marks.slice(0, -1).join(", ")} and ${marks.at(-1)}` : marks[0]})` : "";
  const asked = [r.where ? `asked of ${r.where}` : null, r.date ? `on ${r.date}` : null, r.question ? `the question: "${r.question}"` : null].filter(Boolean).join("; ");
  const parts = [`- ${r.owner}${holds}${records}: ${r.status}`];
  if (r.status === "found" && r.sells) parts.push(`the answer${r.answer_file ? `, kept whole in ${r.answer_file}` : ""}: ${quote(r.sells)}`);
  if (r.sources.length) parts.push(`source ${r.sources.join(", ")}`);
  if (asked) parts.push(asked);
  return parts.join(". ");
}

/** The block: the heading and one line per record, or "" where there is no owner to list. PURE. */
export function ownerUseBlock(records) {
  const rs = list(records);
  return rs.length ? [OWNER_USE_HEADING, ...rs.map(ownerUseLine)].join("\n") : "";
}

/** The run's record of the fact, with its digest, as the run keeps it. PURE. */
export function ownerUseDocument(records, { level }) {
  const body = { schema: 1, level, owners: list(records) };
  return { ...body, sha256: createHash("sha256").update(JSON.stringify(body)).digest("hex") };
}

// ── A CLEARANCE: the owner of every row handed to the writer ───────────────────────────────────────────────────────
//
// The rows are placement's ({ mark, owner, records }). An owner the placement step named is asked before the writer
// runs (clearance-owner-checks.mjs), and that check, a row of owner-checks.json, is its record as the Knockout's is,
// when it answered. Otherwise an owner is looked up where the run kept a research answer, or recorded a research call
// that did not answer, whose QUESTION names it: the question is matched to the owner, and the status still comes from
// the call's own record. For the reviewer, the writer's own use checks (a finding's `use_check`) are written into the
// same shape, so the reviewer reads one shape. A named owner whose check did not answer keeps that check's record where
// nothing later found it; an owner nobody looked up reads `not looked for`.
const LEGAL_FORMS = new Set(["inc", "ltd", "llc", "llp", "lp", "gmbh", "ag", "sa", "sas", "sarl", "bv", "nv", "plc", "co", "corp", "corporation", "limited", "kk", "company", "srl", "spa", "oy", "ab", "as", "pty", "pte", "kg", "se"]);
const words = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The forms of an owner's name a question may use: as written, and without a trailing legal form. PURE. */
export function ownerNameForms(owner) {
  const full = words(owner);
  const parts = full.split(" ").filter(Boolean);
  while (parts.length > 1 && LEGAL_FORMS.has(parts.at(-1))) parts.pop();
  return [...new Set([full, parts.join(" ")])].filter((f) => f.replace(/ /g, "").length >= 3);
}
const names = (question, owner) => { const q = ` ${words(question)} `; return ownerNameForms(owner).some((f) => q.includes(` ${f} `)); };

/**
 * @param {{rows: {mark?: string, owner?: string, records?: any[]}[], answers?: {task: string, text: string, ts?: string, preset?: string}[],
 *   failed?: {task: string, ts?: string, preset?: string}[], useChecks?: {owner: string, source?: string, question?: string}[],
 *   checks?: object[], answerOf?: (payloadFile: string) => string|null}} args
 *   answers: the run's kept research answers; failed: research calls the run recorded that did not answer; useChecks: the
 *   writer's own, after it has written them; checks: the owner checks asked before the writer (owner-checks.json), each
 *   answer read through answerOf.
 */
export function clearanceOwnerUse({ rows = [], answers = [], failed = [], useChecks = [], checks = [], answerOf = () => null }) {
  const recordIdOf = (x) => one(typeof x === "string" ? x : x?.record_id ?? x?.recordId ?? x?.id ?? x?.uri);
  const owners = new Map();
  for (const row of list(rows)) {
    if (!one(row?.owner)) continue;
    const k = ownerKey(row.owner);
    if (!owners.has(k)) owners.set(k, { owner: row.owner, marks: [], records: [] });
    const o = owners.get(k);
    if (one(row.mark)) o.marks.push(row.mark);
    o.records.push(...list(row.records).map(recordIdOf).filter(Boolean));
  }
  const where = (preset) => ["web research", preset].filter(Boolean).join(", ");
  // The check asked for the owner before the writer, its marks and records the rows' own.
  const checked = new Map(list(checks).filter((c) => one(c?.owner)).map((c) => [ownerKey(c.owner), c]));
  const fromCheck = (o) => { const c = checked.get(ownerKey(o.owner)); return c ? { ...fromOwnerCheck(c, c.payloadFile ? answerOf(c.payloadFile) : null), owner: one(o.owner), marks: [...new Set(o.marks.map(one).filter(Boolean))], records: [...new Set(o.records)] } : null; };
  return [...owners.values()].map((o) => {
    const pre = fromCheck(o);
    if (pre && (pre.status === "found" || pre.status === "not found where looked")) return pre;
    const asked = list(answers).filter((a) => names(a?.task, o.owner)).sort((a, b) => String(b.ts ?? "").localeCompare(String(a.ts ?? "")));
    const a = asked[0];
    if (a) {
      const noResult = one(a.text) === OWNER_USE_NO_RESULT;
      return ownerUseRecord({ ...o, status: noResult ? "not found where looked" : "found", sells: noResult ? null : a.text, question: a.task, date: a.ts ?? null, where: where(a.preset), answerFile: "_driver/research-answers.jsonl" });
    }
    const check = list(useChecks).find((c) => ownerKey(c?.owner) === ownerKey(o.owner) && one(c?.source));
    if (check) {
      const noResult = one(check.source) === OWNER_USE_NO_RESULT;
      return ownerUseRecord({ ...o, status: noResult ? "not found where looked" : "found", sources: noResult ? [] : [check.source], question: check.question ?? null, where: "the writer's own use check" });
    }
    const miss = list(failed).filter((f) => names(f?.task, o.owner)).sort((x, y) => String(y.ts ?? "").localeCompare(String(x.ts ?? "")))[0];
    if (miss) return ownerUseRecord({ ...o, status: "looked, no answer", question: miss.task, date: miss.ts ?? null, where: where(miss.preset) });
    return pre ?? ownerUseRecord({ ...o, status: "not looked for" });
  });
}

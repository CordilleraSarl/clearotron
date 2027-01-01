// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// owner-use-check.mjs — the scoped owner lookup a Knockout search owes a promoted register filing
//.
//
// THE DEFECT. When the register pass named the owner of an identical live registration, nothing ever
// searched that owner. The assessment inferred what the owner sells from the owner's NAME and its class
// numbers, then deferred the question to a document it did not have. On the run that produced this issue
// the owner's name was known 48 seconds before the sweep ran and was never searched; the conclusion
// happened to be right, and the route to it was a guess from a string. The reviewing lawyer settled it in
// one web search. That fact was decisive, free, and never fetched.
//
// It generalises badly in the other direction too, which is the real reason this is worth code: the same
// inference produces a confident WRONG answer when the owner's name is uninformative, or informative and
// misleading.
//
// ── WHY THE DRIVER RUNS THE QUERY, RATHER THAN THE SEAT BEING TOLD TO ───────────────────────────────
//
// The clearance lane enforced its use-check on the DOCUMENT SHAPE of the narrative, and the retired gate
// said plainly why: "There is no perplexity call ledger … so the cited result inside the narrative is the
// only proof a query ran." That was the best substrate available there; it is a findings-record field now.
//
// This lane has a better one. The driver already owns the register store, already runs the sweep, and
// already writes a receipts ledger — so it can issue the query ITSELF and record the outcome at the
// moment of the call. The cite then is a driver fact joined by `recordId`, exactly like the record link,
// and not a word the seat typed about its own sourcing. That closes the failure the issue names last:
// "Reject a fix that satisfies the check by asserting 'no result' without issuing a query." Here nothing
// can assert it — the row exists because a call was made, or it says the call did not answer.
//
// SAME CONTRACT, DIFFERENT PROOF. The literals are the clearance lane's, verbatim — the
// `**Use-check source:**` label and the honest `perplexity_research — no result`. What differs is where
// the proof lives, and it differs because this lane has a receipt the other one does not.
//
// ── RULING, 2026-09-07: THE ABSENCE OF A CITE NEVER REFUSES DELIVERY ──────────────────────────
//
// Option A. The report delivers with an honest "no result" on any row the lookup could not answer; the
// cite is enforced in that it is always PRESENT and always the driver's, never in the sense that a
// missing one can withhold a report. Nothing in this module throws. A provider outage produces rows that
// say the query did not answer, and the run publishes.
//
// ── 2026-10-28: A LOOKUP THAT DID NOT ANSWER IS NOT A "NO RESULT" ──────────────────────────────────────
//
// The row's source was that literal for a failed lookup and for a completed answer with no link alike, and the card
// printed it: neither shows a search that found nothing. A row now keeps the link it has and nothing in its place, and
// its `ok` says whether the lookup answered. The card's words for the two are the owner's (render-knockout.mjs). A
// reply the formatter could not read is a lookup that did not answer.
import { writeFileSync, appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

import { promotableRecords } from "./publish/render-knockout.mjs";
import { isResearchAnswer } from "./research-answers.mjs";   // a reply the formatter could not read is no answer
import { RunCancelled } from "./cancel.mjs";

/** The literal the clearance lane uses for an honest non-answer. Copied, not re-worded. */
export const NO_RESULT = "perplexity_research — no result";

// The page shows at most three promoted filings per mark (REGISTER_CARDS in render-knockout.mjs), so
// querying past that would bill for a filing no reader will ever see. Same number, stated here rather
// than imported, because these two caps answer different questions and coupling them would hide the day
// one of them should move.
export const OWNER_CHECK_CAP = 3;

/**
 * The owners this run owes a lookup, bounded — one row per (mark, owner), never per filing.
 *
 * THE BOUND IS THE RULED ONE: a PROMOTED register record only. `promotableRecords` is imported rather
 * than re-derived so "promoted" cannot come to mean two things.
 *
 * TWO OWNERS ON ONE MARK ARE TWO QUESTIONS; two FILINGS by one owner are one. Deduplicating on the owner
 * is what keeps a portfolio holder with nine filings from costing nine queries on a 5–10 minute product.
 * `recordIds` carries every filing the answer covers, so the join reaches all of them.
 */
export function ownersOwedACheck(recordsDoc, { cap = OWNER_CHECK_CAP } = {}) {
  if (!recordsDoc || recordsDoc.unavailable) return [];
  const out = [];
  for (const entry of (Array.isArray(recordsDoc.marks) ? recordsDoc.marks : [])) {
    const mark = String(entry?.name ?? "").trim();
    if (!mark) continue;
    // `classesSearched` does not exist on a plan row at pipeline time — it is written by the assess
    // stage. The scope therefore comes from `entry.classes`, which register-records.mjs sets to the
    // classes it actually searched. Passing the entry's own classes as the mark's keeps the predicate
    // reading the same scope it reads at publish time instead of silently widening to every record.
    // THE READING STEP NAMES THE FILINGS WHOSE OWNER MERITS A SEARCH, where it finished: judgment, not the first few owners
    // of what would be promoted. A run whose step did not finish keeps the bounded rule below. Either way at most
    // `cap` owners per name are searched (owner's ruling, 2026-11-08), in the register's record order.
    const named = Array.isArray(entry?.reading?.ownerChecks) ? new Set(entry.reading.ownerChecks.map(String)) : null;
    const promoted = named ? (entry?.records ?? []).filter((r) => named.has(String(r?.recordId ?? ""))) : promotableRecords(entry, { classesSearched: entry?.classes ?? [] });
    const byOwner = new Map();
    for (const r of promoted) {
      const owner = String(r?.owner ?? "").trim();
      // A filing with no proprietor on the record cannot be searched by owner. Skipping it is not a
      // silent drop: it produces no row, and a card with no row keeps the standing line that claims
      // nothing — the same shape the register read itself uses.
      if (!owner) continue;
      const key = owner.toLowerCase();
      const g = byOwner.get(key) ?? { owner, mark, recordIds: [], classes: new Set(), filingMarks: new Map() };
      g.recordIds.push(String(r.recordId ?? "").trim());
      // THE QUESTION NAMES THE FILING'S OWN MARK with its own classes,
      // never the name screened. A filing with no mark text on the record adds no mark to the question.
      const fm = String(r?.mark ?? "").trim();
      const f = fm ? (g.filingMarks.get(fm.toUpperCase()) ?? { mark: fm, classes: new Set() }) : null;
      if (f) g.filingMarks.set(fm.toUpperCase(), f);
      for (const c of (Array.isArray(r.classes) ? r.classes : [])) if (Number.isFinite(Number(c))) { g.classes.add(Number(c)); f?.classes.add(Number(c)); }
      byOwner.set(key, g);
    }
    for (const g of [...byOwner.values()].slice(0, cap)) {
      const filingMarks = [...g.filingMarks.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, f]) => ({ mark: f.mark, classes: [...f.classes].sort((a, b) => a - b) }));
      out.push({ mark: g.mark, owner: g.owner, recordIds: g.recordIds.filter(Boolean), classes: [...g.classes].sort((a, b) => a - b), filingMarks });
    }
  }
  return out;
}

/**
 * The scoped query — owner + mark + goods/field, which is the clearance lane's own shape
 * (`phase2-execution.md` step 3.5: "the scoped query (owner + mark + goods/field)").
 *
 * It asks what the owner SELLS, not whether they use the mark. That is deliberate and it is the question
 * the issue turns on. The reviewing lawyer settled it by learning what line of business the proprietor is
 * actually in — an answer no question phrased about the MARK returns, because the owner had never traded
 * under it.
 */
export function composeOwnerQuery({ owner, mark, classes = [], filingMarks = null }) {
  // Each filing mark with its own classes, in words that hold for an application as for a registration. A row with
  // no filing marks (a caller that names one mark) names that mark; a row whose filings carry no mark text names none.
  const named = Array.isArray(filingMarks) ? filingMarks : [{ mark, classes }];
  const one = (f) => `"${f.mark}"${f.classes?.length ? ` in class${f.classes.length === 1 ? "" : "es"} ${f.classes.join(", ")}` : ""}`;
  const list = named.map((f) => `for ${one(f)}`);
  const marks = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
  return `What goods or services does the company "${owner}" actually sell or trade in? `
    + (marks ? `The trademark record names this company ${marks}. ` : "")
    + `Report what the business does today, with sources. If nothing can be established about this company, say so plainly.`;
}

/** The first http(s) URL in a payload — the receipt of WHERE the answer came from. */
export function firstSourceUrl(text) {
  const m = String(text ?? "").match(/https?:\/\/[^\s<>"')\]]+/);
  return m ? m[0].replace(/[.,;:]+$/, "") : null;
}

/**
 * Run the owner lookups and return the rows, one per owner. NEVER THROWS, and never rejects.
 *
 * `exec` is the sweep's own executor — injected, so the fixture path that makes this product testable at
 * $0 covers this call too and a test never reaches a provider.
 *
 * Each row carries `source`: a URL when the payload gave one, otherwise null, and `ok`: whether the lookup
 * answered. A row is written for EVERY owner owed a check, including the ones that failed — an owner with
 * no row would be indistinguishable from an owner nobody owed a check to, which is the absence-reads-as-
 * a-pass shape this repository keeps paying for.
 *
 * THE LOOKUPS RUN SIDE BY SIDE, `concurrency` at a time, and the rows come back in the owners' order.
 * Each lookup is its own question with its own payload file, so asking them one after another only added
 * their times together: measured in testing, 2026-09-25, nine lookups in series took 3.9 of a four-mark
 * knockout's 13.7 minutes. The questions asked are the same either way. The receipts ledger takes each
 * row as its lookup finishes, so its lines follow completion; the returned rows, which the report reads,
 * keep the owners' order.
 */
export async function runOwnerChecks({ owners, exec, runDir, ledgerPath = null, rawDir = null, preset = "pro-search", concurrency = 1, now = () => new Date().toISOString(), service = null }) {
  const list = Array.isArray(owners) ? owners : [];
  const rows = new Array(list.length);
  // AN IDENTICAL QUESTION IS ASKED ONCE, and its answer goes to every row that owes it: a paid request is not repeated.
  const byQuery = new Map();
  list.forEach((o, i) => { const q = composeOwnerQuery(o); byQuery.set(q, [...(byQuery.get(q) ?? []), i]); });
  const questions = [...byQuery.values()];
  const check = async (o, sharers = [o]) => {
    const query = composeOwnerQuery(o);
    const started = Date.now();
    let r;
    try { r = await exec(query, { mark: o.mark, preset }); }
    catch (e) {
      if (e instanceof RunCancelled) throw e;   // a stop is not an unanswered check: the run ends, and asks no more
      r = { ok: false, cause: `executor threw: ${String(e?.message ?? e).slice(0, 200)}` };
    }

    // THE SEARCHES BEHIND THE ANSWER ARE KEPT, answered or not, beside the answer's own name: the answer
    // alone cannot say which pages the lookup was handed.
    const ok = Boolean(r?.ok && isResearchAnswer(r?.text));
    // THE SOURCE COMES FROM THE CALL'S RECORD where the service keeps one: own search names the pages its searches
    // returned (engine/mcp/own-search.mjs, questionAnswer), and an address the answer's wording names that no search returned
    // is never the source. A service that keeps no such record has its answer's first address, as before.
    const source = !ok ? null : Array.isArray(r.sources) ? r.sources[0] ?? null : firstSourceUrl(r.text);
    const ts = now(), took = r?.tookMs ?? (Date.now() - started);
    const out = sharers.map((s, k) => {
      if (rawDir && Array.isArray(r?.raw) && r.raw.length) {
        try {
          mkdirSync(rawDir, { recursive: true });
          writeFileSync(join(rawDir, ownerPayloadFile(s).replace(/\.md$/, ".json")), JSON.stringify({ mark: s.mark, owner: s.owner, query, items: r.raw }, null, 1) + "\n");
        } catch { /* the ledger row is the receipt; a raw-results write never fails a lookup */ }
      }
      let payloadFile = null;
      if (ok && runDir) {
        // The payload lands beside the mark payloads, under a name derived from the row rather than the
        // record, because one payload answers for every filing that owner holds under that mark.
        payloadFile = ownerPayloadFile(s);
        try { writeFileSync(join(runDir, "research", payloadFile), r.text); } catch { payloadFile = null; }
      }
      return {
        mark: s.mark, owner: s.owner, recordIds: s.recordIds, classes: s.classes, filingMarks: s.filingMarks ?? null,
        query, preset, ok, source, payloadFile,
        ...(ok ? {} : { cause: String(r?.cause ?? "no result").slice(0, 300) }),
        // A LOOKUP THAT WAS NEVER SENT says so, and is not a lookup that did not answer: nothing searched for it.
        ...(r?.notRun === true ? { notRun: true } : {}),
        // WHICH SERVICE WAS ASKED, on every lookup sent, its failures included: the executor's own word where it gives
        // one, else the service the run's sweep resolved (`service`). A lookup never sent names none: nothing searched.
        ...(r?.notRun === true ? {} : typeof r?.service === "string" ? { service: r.service } : typeof service === "string" && service ? { service } : {}),
        ...(typeof r?.model === "string" ? { model: r.model } : {}),
        ...(r?.outage === true ? { outage: true } : {}),
        ...(k > 0 ? { sharedQuestion: true } : {}),
        ts, took_ms: took,
      };
    });
    // One ledger line per question asked, naming every row its answer went to.
    if (ledgerPath) { try { appendFileSync(ledgerPath, JSON.stringify({ ...out[0], servesMarks: sharers.map((s) => s.mark) }) + "\n"); } catch { /* receipts best-effort, never fatal */ } }
    return out;
  };
  // A non-finite or sub-1 limit runs one lookup at a time, never none.
  const limit = Number.isFinite(concurrency) && concurrency >= 1 ? Math.floor(concurrency) : 1;
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, questions.length)) }, async () => {
    while (next < questions.length) {
      const idx = questions[next++];
      const out = await check(list[idx[0]], idx.map((i) => list[i]));
      idx.forEach((i, k) => { rows[i] = out[k]; });
    }
  }));
  return rows;
}

/**
 * Which owner checks this run already holds an answer to, and which it must still ask. PURE but for reads of the
 * answers' own files.
 *
 * AN OWNER CHECK IS PAID FOR, AND ITS ANSWER DOES NOT CHANGE WITHIN THE RUN (2026-11-11), as a register answer does
 * not. So a resume asks again only what the run holds no answer to. A held row answers an owed check only when it is
 * the same question: the same name, owner, filings and classes, the same words put to the provider at the same depth,
 * and an answer whose payload is still under research/ beside it. Anything else is unfinished work and is asked: a
 * failed check, a check with no row, a row whose payload is gone, and an owner or filing that changed. A changed
 * owner does not inherit another owner's answer. A held row is returned as it was written, its time and its sources
 * included, so what the rating reads is the evidence the run paid for.
 */
export function heldOwnerChecks(priorRows, owed, { runDir, preset }) {
  const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length
    && [...a].map(String).sort().join("\u0000") === [...b].map(String).sort().join("\u0000");
  const rows = Array.isArray(priorRows) ? priorRows : [];
  const held = new Map();
  const ask = [];
  owed.forEach((o, i) => {
    const payloadFile = ownerPayloadFile(o);
    const row = rows.find((r) => r?.ok === true && r.mark === o.mark && r.owner === o.owner
      && sameSet(r.recordIds, o.recordIds) && sameSet(r.classes, o.classes)
      && r.query === composeOwnerQuery(o) && r.preset === preset && r.payloadFile === payloadFile);
    let answer = null;
    try { answer = row ? readFileSync(join(runDir, "research", payloadFile), "utf8") : null; } catch { answer = null; }
    if (row && isResearchAnswer(answer)) held.set(i, row); else ask.push(o);
  });
  return { held, ask };
}

/**
 * The file one check's answer is written to: one per (mark, owner) row, the same name on every run. The
 * readable part is the owner's name in Latin letters, and a fingerprint of the mark and the owner keeps two
 * rows apart where that part is the same: one owner holding filings for two marks, two owners whose names
 * reduce to the same letters, or names with no Latin letters at all. The reading seat is given each row's
 * path, so two rows sharing one file would point one owner at another owner's answer.
 */
export function ownerPayloadFile({ mark, owner }) {
  const key = createHash("sha256").update(`${mark ?? ""}\u0000${owner ?? ""}`).digest("hex").slice(0, 10);
  return `owner-${slug(owner)}-${key}.md`;
}

const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "owner";

/**
 * EACH HELD CHECK'S ID, `h1`, `h2`…, the one a decision's ground cites it by (concern-record.mjs `groundsProblems`). It
 * is kept on the row once given (`checkId`), so a check keeps its id however the run's checks are later filtered, joined
 * or asked again; a row saved without one takes the next free id, in file order. The clearance writers of the run's
 * checks give the ids through it; the knockout's checks are cited by no ground. PURE.
 */
export function withCheckIds(checks = []) {
  const rows = (Array.isArray(checks) ? checks : []).filter(Boolean);
  let n = Math.max(0, ...rows.map((c) => Number(/^h(\d+)$/.exec(String(c.checkId ?? ""))?.[1] ?? 0)));
  return rows.map((c) => (/^h\d+$/.test(String(c.checkId ?? "")) ? c : { ...c, checkId: `h${++n}` }));
}

/**
 * The rows a writer is about to save, each with its id: its own, else the id the run's earlier row on the same owner and
 * question had (a check asked again keeps its id), else the next free one. PURE.
 */
export function keepCheckIds(prior = [], rows = []) {
  const before = withCheckIds(prior);
  const key = (c) => `${String(c?.owner ?? "").replace(/\s+/g, " ").trim().toLowerCase()}\u0000${c?.query ?? ""}`;
  const byQuestion = new Map(before.map((c) => [key(c), c.checkId]));
  let n = Math.max(0, ...before.map((c) => Number(/^h(\d+)$/.exec(c.checkId)?.[1] ?? 0)));
  const out = (Array.isArray(rows) ? rows : []).filter(Boolean).map((c) => (/^h\d+$/.test(String(c.checkId ?? "")) ? c : { ...c, checkId: byQuestion.get(key(c)) ?? `h${++n}` }));
  return out;
}

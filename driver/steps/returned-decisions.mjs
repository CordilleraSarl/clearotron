// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// steps/returned-decisions.mjs — the writer's one correction for the decisions a review's returns were given, and the
// settling of the reviewer's stamp over it (returned-decisions.mjs says when that is sound).
//
// THE RECHECK'S RETURNS ARE WRITTEN BEFORE THE REPORT IS BUILT. The correction cycle ends by deciding again every concern
// the recheck after the correction returned. The writer used to be handed those decisions by the delivery check, which
// ran the writer again whole because the record it reads had changed, and then the whole review again because the writer
// had: a third review no rule asks for, run where no pass was left to answer what it returned. Now the writer is handed
// the decisions here, in one correction, and nothing reviews that correction again. The reviewer's stamp takes it as
// accounted for when it wrote, carried every decision it was handed on the findings the report is built from, and changed
// nothing outside those concerns. Otherwise no stamp is settled, and the delivery check reviews as it did.
//
// EVERY DECISION HANDED IS JUDGED AGAIN AT THE END. The concerns each such correction was handed are kept, and the
// delivery check reads them once more on the findings it publishes (`handedNotWritten`): a decision the report does not
// carry is a return not answered, and the assessment is stated as not completed, as for a return nothing decided.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { readConcernRecord, redecidedForWriter, redecidedRunForWriter, withHeldChecks } from "../concern-record-run.mjs";
import { note, runLog } from "../log.mjs";
import { recordSynthesisSeam } from "../record-carry-trace.mjs";
import { modelRecordPath } from "../record-fold.mjs";
import { repairFollowup } from "../repair-composers.mjs";
import { changedOutsideScope, coveredFindingLabels, decisionsNotWritten, movedBeyondBand, noteWritten, previousDecision, printsBefore, restated, runRestated,
  untouchedAgainst, whatTheCorrectionChanged } from "../returned-decisions.mjs";
import { postRepairRecordPath, repairBasePath, snapshotRepairBase } from "../repair-scope.mjs";
import { atomicWrite } from "../run-record.mjs";
import { stage } from "../stage-dispatch.mjs";
import { holdStampEntry, settleOneShotStamp, shaOf, stampEntryFor } from "../stage-freshness.mjs";
import { lastAcceptedCall } from "../synthesis-record.mjs";
import { afterWriter } from "./concern-decision.mjs";
import { REDECIDED_AFTER_RETURN, RUN_REDECIDED_AFTER_RETURN } from "./corrections.mjs";
import { markOwedHanded, owedForTheWriter } from "./owed-findings.mjs";

const HANDED_FILE = "returned-decisions.json";

/** The corrections a review's returned decisions were handed to in this run, with the concerns each carried. IMPURE. */
export function readHanded(runDir) {
  try {
    const doc = JSON.parse(readFileSync(driverDir(runDir, HANDED_FILE), "utf8"));
    return Array.isArray(doc?.handed) ? doc.handed : [];
  } catch { return []; }
}
function recordHanded(runDir, entry) {
  try { atomicWrite(driverDir(runDir, HANDED_FILE), JSON.stringify({ handed: [...readHanded(runDir), entry] }, null, 2) + "\n"); }
  catch (e) { note(`[returned-decisions] the record of a correction's handed decisions could not be written (${String(e?.message ?? e).slice(0, 100)})`); }
}

const readFindingsDoc = (P) => { try { return JSON.parse(readFileSync(P.findings, "utf8")); } catch { return null; } };
const readModelFindings = (runDir, P) => { try { return JSON.parse(readFileSync(modelRecordPath(runDir, P.findings), "utf8")); } catch { return null; } };

/**
 * What a correction handed the decisions of `keys` did with them: it completed and wrote; every decision is in the findings
 * as the report is built from them (`notWritten`); each decision that moved beyond its band had its finding touched
 * (`untouched`); and nothing outside its scope changed (`outside`). `moved` are the decisions that moved beyond their band,
 * whose touched findings only a reader can judge. `pass` is the writer turn's result; `before` and `after` the writer's
 * accepted calls either side of it; `flagged` the items the flags of the correction after the review of a repair name,
 * whose own note may name an allowed consequence (returned-decisions.mjs changedOutsideScope). IMPURE (reads the run).
 * @returns {{ carried: boolean, why: string|null, notWritten: object[], untouched: object[], outside: string[], moved: string[], prints: object, changed: object }}
 */
export function correctionCarriesItsDecisions(P, { pass, before, after, keys, run = false, flagged = null }) {
  const changed = whatTheCorrectionChanged(before, after);
  const record = readConcernRecord(P);
  const prints = printsBefore(record, before, keys);
  const moved = Object.keys(prints);
  const no = (why, more = {}) => ({ carried: false, why, notWritten: [], untouched: [], outside: [], moved, prints, changed, ...more });
  if (!pass?.ok) return no("the correction did not complete");
  if (pass.wrote === false) return no("the correction wrote nothing");
  const notWritten = decisionsNotWritten(record, readFindingsDoc(P), keys, { run });
  if (notWritten.length) return no("a decision it was handed is not in the findings", { notWritten });
  const untouched = untouchedAgainst(record, prints, after?.findings?.findings);
  if (untouched.length) return no("a decision moved beyond its band and its finding came back unchanged", { untouched });
  const outside = changedOutsideScope(before, after, record, keys, { run, flagged, note: noteWritten(before, after) });
  if (outside.length) return no("it changed what it was not handed", { outside });
  return { carried: true, why: null, notWritten: [], untouched: [], outside: [], moved, prints, changed };
}

const rewriteCycleReceipt = (P, settledBy) => {
  try {
    if (!existsSync(P.correctiveCycle)) return;
    const receipt = JSON.parse(readFileSync(P.correctiveCycle, "utf8"));
    atomicWrite(P.correctiveCycle, JSON.stringify({ ...receipt, ts: new Date().toISOString(), shas: { review: shaOf(P.seniorEyeReview), narrative: shaOf(P.narrative) }, settledBy }, null, 2) + "\n");
  } catch (e) { note(`[corrections] the cycle receipt could not be rewritten (${String(e?.message ?? e).slice(0, 100)}) — a resume may re-fire the first correction`); }
};

/**
 * THE ONE CORRECTION FOR THE RECHECK'S RETURNS. `keys` are the concerns decided again, `runBack` whether the run's own
 * decisions were sent again; `ref` the writer's winning key, model and thinking. Three ends, and one review at most:
 *   - every decision restated, its finding already agreeing: no writer pass, and the writer's and the review's stamps take
 *     the decisions as they stand;
 *   - carried, and no decision moved beyond its band: the review's stamp is settled over the correction;
 *   - carried where a decision moved beyond its band, or with a change its note does not account for: what a reader must
 *     judge goes to the existing review of a repair, on a base kept before this pass, at the delivery check, and its
 *     returns to that review's one correction;
 *   - not carried: the decisions stay owed, and the delivery check hands them to the writer as before.
 * The cycle is done in every case, so its receipt is rewritten and a resume does not fire the first correction again.
 * IMPURE (dispatches the writer, keeps a base, settles stamps, logs).
 */
export async function correctForTheRecheckReturns(ctx, P, run, { keys = [], runBack = false, ref }) {
  if (!ref?.key || (!keys.length && !runBack)) return { ran: false, settled: false };
  const runDir = run.runDir;
  const record = readConcernRecord(P);
  const owed = owedForTheWriter(P, { shown: keys });
  // A DECISION MERELY RESTATED owes the writer nothing: its outcome, input values and band, and the finding written from it,
  // already agree. Where every one handed is that, no writer pass runs.
  if (!owed.keys.length && keys.every((k) => restated(record, k)) && (!runBack || runRestated(record))
    && !decisionsNotWritten(record, readFindingsDoc(P), keys, { run: runBack }).length) {
    settleOneShotStamp(runDir, "synthesis", [P.concernRecord], "recheck-decisions-restated");
    settleOneShotStamp(runDir, "narrative-refutation", [P.concernRecord], "recheck-decisions-restated");
    rewriteCycleReceipt(P, "recheck-decisions-restated");
    recordHanded(runDir, { trigger: "recheck-returns", keys, run: Boolean(runBack), at: new Date().toISOString(), settled: true, restated: true });
    runLog(runDir, { event: "returned-decisions-restated", concerns: keys, run: Boolean(runBack) });
    note(`[corrections] the recheck's ${keys.length} returned decision(s) restate the decisions the findings were written from — no writer pass`);
    return { ran: false, settled: true, restated: true };
  }
  const redecided = keys.length ? redecidedForWriter(withHeldChecks(P, record), keys) : "";
  const runRedecided = runBack ? redecidedRunForWriter(record) : "";
  // Where a decision moved beyond its band, a reader judges the finding written from it after this pass, so the message
  // does not tell the writer that nothing does.
  const read = keys.some((k) => { const c = record.concerns.find((x) => x.concernKey === k); return c?.decision && movedBeyondBand(previousDecision(record, k), c.decision); });
  // Its own message (repair-composers.mjs, design's wording), then the blocks every correction handed decisions carries.
  const followup = repairFollowup("synthesis:recheck-returns", {
    narrative: P.narrative, findings: modelRecordPath(runDir, P.findings), items: coveredFindingLabels(record, readModelFindings(runDir, P), keys), read,
  }) + (redecided ? `\n${REDECIDED_AFTER_RETURN}\n${redecided}\n` : "") + (runRedecided ? `\n${RUN_REDECIDED_AFTER_RETURN}\n${runRedecided}\n` : "")
    + owed.text;
  const before = lastAcceptedCall(runDir);
  // THE BASE A REVIEW OF A REPAIR WOULD READ FROM, kept before the pass; dropped again where no such review follows.
  const baseKept = snapshotRepairBase(runDir);
  // What the writer's stamp held for the decisions before this turn: put back where the turn did not carry them.
  const writerHeld = stampEntryFor(runDir, "synthesis", P.concernRecord);
  // Nothing reaches the writer to decline: every filing and page sits in a decided concern.
  ctx.findingsSurface = [];
  const pass = await stage("synthesis", ctx, { force: true, sessionKey: ref.key, model: ref.model, thinking: ref.thinking,
    trigger: "recheck-returns", followup, ...(owed.positions.length ? { correction: { positions: owed.positions } } : {}) });
  // A pass that saved nothing took nothing: the delivery check's one repair may still hand these on.
  if (owed.keys.length) markOwedHanded(P, owed.keys, "recheck-returns", { ok: Boolean(pass.ok) && pass.wrote !== false });
  recordSynthesisSeam(ctx, pass, "recheck-returns");
  afterWriter(ctx);   // the findings as this correction leaves them, against the decisions
  const handed = [...new Set([...keys, ...owed.keys])];
  const judged = correctionCarriesItsDecisions(P, { pass, before, after: lastAcceptedCall(runDir), keys: handed, run: Boolean(runBack) });
  const toReview = baseKept && (judged.carried ? judged.moved.length > 0 : judged.outside.length > 0 && !judged.notWritten.length && !judged.untouched.length);
  const end = judged.carried && !judged.moved.length ? "settled" : toReview ? "review-of-repair" : "owed";
  if (end === "settled") settleOneShotStamp(runDir, "narrative-refutation", [P.narrative, P.concernRecord], "recheck-returns-correction");
  // THE REVIEW OF A REPAIR READS WHAT THIS PASS CHANGED, against each concern's decision as it now stands: the review's
  // stamp takes the decisions, so what it is stale on is the change, and the delivery check reaches that review on the
  // base kept before this pass.
  if (end === "review-of-repair") settleOneShotStamp(runDir, "narrative-refutation", [P.concernRecord], "recheck-returns-for-review");
  // Where the decisions stay owed, the review that follows the writer's run on them at the delivery check is a review of
  // that repair, and keeps the base too. Only a settled correction owes no review, and drops it.
  if (end === "settled" && baseKept) { try { rmSync(repairBasePath(runDir), { force: true }); } catch { /* the delivery check keeps its own */ } }
  // A CORRECTION THAT DID NOT CARRY THE DECISIONS LEAVES THEM OWED. Its turn stamped the writer on the decisions as they now
  // stand; that entry is put back, so the writer reads stale on them and the delivery check runs it again on the decisions.
  const kept = end === "owed" && writerHeld ? holdStampEntry(runDir, "synthesis", writerHeld) : false;
  rewriteCycleReceipt(P, "recheck-returns-correction");
  recordHanded(runDir, { trigger: "recheck-returns", keys: handed, run: Boolean(runBack), at: new Date().toISOString(), settled: end === "settled",
    end, prints: judged.prints });
  runLog(runDir, { event: "returned-decisions-correction", trigger: "recheck-returns", concerns: handed, run: Boolean(runBack),
    ok: Boolean(pass.ok), wrote: pass.wrote ?? null, settled: end === "settled", end, ...(judged.why ? { why: judged.why } : {}),
    ...(judged.moved.length ? { moved: judged.moved } : {}),
    ...(judged.notWritten.length ? { notWritten: judged.notWritten.map((c) => ({ concern: c.concernKey, kind: c.kind })) } : {}),
    ...(judged.untouched.length ? { untouched: judged.untouched.map((c) => ({ concern: c.concernKey, kind: c.kind })) } : {}),
    ...(judged.outside.length ? { outside: judged.outside } : {}), ...(kept ? { writerKeptOwed: true } : {}), changed: judged.changed });
  note(end === "settled"
    ? `[corrections] the recheck's ${handed.length} returned decision(s) are written into the findings in one correction, and the reviewer's stamp is settled over it`
    : end === "review-of-repair"
      ? `[corrections] the recheck's returned decision(s) are written, and what only a reader can judge goes to the review of a repair at the delivery check`
      : `[corrections] the correction for the recheck's returned decision(s) did not carry them (${judged.why}) — the delivery check hands them to the writer as before`);
  return { ran: true, ok: Boolean(pass.ok), wrote: pass.wrote ?? null, settled: end === "settled", end, judged };
}

/**
 * Whether a review of a repair is owed over the correction for the recheck's returns, on the base kept before it: that
 * correction sent what a reader must judge to it, or left its decisions owed to the writer's run at the delivery check;
 * its base is there; and no review of a repair has read a change since. A resume after that review ran owes none, so
 * none runs after its one correction. IMPURE.
 */
export function reviewOfRepairOwed(runDir) {
  const last = readHanded(runDir).filter((h) => h.trigger === "recheck-returns").at(-1);
  if (!["review-of-repair", "owed"].includes(last?.end) || !existsSync(repairBasePath(runDir))) return false;
  let rec = null;
  try { rec = JSON.parse(readFileSync(postRepairRecordPath(runDir), "utf8")); } catch { rec = null; }
  return !(rec?.status === "read" && Date.parse(rec.ts ?? "") >= Date.parse(last.at ?? ""));
}

/**
 * The terminal correction after the review of a repair was handed returned decisions: kept, with what it did not carry, so
 * the delivery check reads them again; nothing reviews it. IMPURE.
 */
export const recordPostRepairHanded = (runDir, keys, { run = false, judged }) => recordHanded(runDir,
  { trigger: "post-repair-corrective", keys: [...new Set(keys)], run: Boolean(run), at: new Date().toISOString(), terminal: true,
    settled: Boolean(judged?.carried), prints: judged?.prints ?? {}, outside: judged?.outside ?? [] });

/**
 * THE DECISIONS EVERY CORRECTION WAS HANDED, READ ON THE FINDINGS THE REPORT PUBLISHES. [] when each is carried, or when
 * no correction in this run was handed one. IMPURE (reads the run).
 */
export function handedNotWritten(P) {
  const handed = readHanded(P.runDir);
  if (!handed.length) return [];
  const keys = [...new Set(handed.flatMap((h) => h.keys ?? []))];
  const record = readConcernRecord(P);
  // The findings: a band, a decided finding, a set-aside. The run's own positions are part of what settles a correction,
  // and one not carried leaves the writer owing them, which the delivery check answers as it always has. And a decision
  // that moved beyond its band whose finding the writer's record still holds as it was before the correction handed it:
  // read on the writer's own record, in the numbering the correction compared.
  const writer = readModelFindings(P.runDir, P)?.findings;
  const prints = Object.assign({}, ...handed.map((h) => h.prints ?? {}));
  return [...decisionsNotWritten(record, readFindingsDoc(P), keys), ...untouchedAgainst(record, prints, writer)];
}

/**
 * WHAT A TERMINAL CORRECTION CHANGED THAT IT WAS NOT HANDED AND ITS NOTE DOES NOT NAME. Nothing reviews it, so it does not
 * pass: the run ends with the assessment not completed. [] when every terminal correction kept to its scope. IMPURE.
 */
export function terminalOutsideScope(P) {
  return readHanded(P.runDir).filter((h) => h.terminal && (h.outside ?? []).length).flatMap((h) => h.outside);
}

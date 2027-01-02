// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// steps/concern-decision.mjs — the one judgement per concern, between the sceptic and the writer.
//
// On every clearance run the driver builds the concern record from what the earlier steps left, the deciding step decides every concern once, and the driver hands
// the decisions on: to the writer as its block, to the register's surfaces through the record itself, and, after the
// writer, to the review with every place the findings contradict them. A concern the review returns comes back here, alone, and the
// writer then rewrites only what changed.

import { outputMeta, runLog } from "../log.mjs";
import { stageWallFields } from "../run-outcome.mjs";
import { recordSeamDiscards } from "../record-carry-trace.mjs";
import { asPartNotCompleted, must, stage } from "../stage-dispatch.mjs";
import { prepareInstallationCopies } from "../installation-copies.mjs";
import { rederiveRecallAfterDecision } from "../register-digest-run.mjs";
import { deriveFloorDuty } from "../placement-pass-record.mjs";
import { armFloorDuty } from "../floor-duty.mjs";
import {
  buildAndKeepConcernRecord, checkWriterAgainstDecisions, concernRecordForDecision, concernRecordPath, withHeldChecks, writerDecisions,
  readConcernRecord, rebuildKeepingDecisions, reviewBlock, syncWriterFromFindings,
} from "../concern-record-run.mjs";
import { settleOneShotStamp } from "../stage-freshness.mjs";
import { stageInputs } from "../stages.mjs";
import { readFileSync } from "node:fs";
import {
  batchClasses, clearBatchScope, concernAsServed, goesInParts, groupPartAsServed, groupPartAt, groupSlices, isInParts, keepBatchScope,
  lastDecisionSessionNumber, lastPartSlices, logServedAsRead, otherConcernsView, packNextBatch, runDecisionsView, servedGoods, INLINE_RECORD_BYTES,
} from "../decision-batches.mjs";
import { stageSessionKey } from "../stage-dispatch.mjs";
import { writeFileSync, renameSync } from "node:fs";

const keepRecord = (P, record) => { const f = P.concernRecord; writeFileSync(`${f}.tmp`, JSON.stringify(record, null, 2) + "\n"); renameSync(`${f}.tmp`, f); };

/**
 * THE NEXT SESSION OF THE DECISION, as code alone: the next batch of undecided concerns of `only` (all when null) in the
 * record's order, each with its records' goods; or, where the next concern is a register group too large for one batch,
 * its next part. null when nothing of `only` is undecided. A group first served in parts has its slices kept on the
 * record, so every later part, and a resumed run, takes the same ones. IMPURE (reads the run's files; writes the slices).
 */
export function nextDecisionSession(P, only, classes) {
  let record = readConcernRecord(P);
  const served = new Map();
  const serve = (c) => { if (!served.has(c.concernKey)) served.set(c.concernKey, concernAsServed(P.runDir, record, c, classes)); return served.get(c.concernKey); };
  const want = new Set(only ?? record.concerns.map((c) => c.concernKey));
  const first = record.concerns.find((c) => want.has(c.concernKey) && !c.decision);
  if (!first) return null;
  // Only a register group comes in parts. A filing split out of one is decided as itself, in a batch, whatever its
  // record carries.
  if (isInParts(first) || goesInParts(first, serve(first))) {
    if (!isInParts(first)) {
      first.parts = { slices: groupSlices(serve(first)), named: {} };
      keepRecord(P, record);
      record = readConcernRecord(P);
    }
    let c = record.concerns.find((x) => x.concernKey === first.concernKey);
    let at = groupPartAt(c);
    // THE LAST PART IS MADE UP when the earlier parts have run: with what it serves again counted, it holds within the
    // batch size, and what does not fit goes into one more part before it.
    for (let guard = 0; at.k >= at.of && at.of > 1 && guard < 64; guard++) {
      const made = groupPartAsServed(P.runDir, record, c, classes, at);
      const own = new Set((c.parts.slices.at(-1) ?? []).map(String));
      const againBytes = made.served.filter((g) => !own.has(String(g.uri))).reduce((n, g) => n + Buffer.byteLength(g.text) + 64, 0);
      const sizes = new Map(made.served.filter((g) => own.has(String(g.uri))).map((g) => [String(g.uri), Buffer.byteLength(g.text) + 64]));
      const next = lastPartSlices(c.parts.slices, { head: Buffer.byteLength(made.block) + 256, again: againBytes, budget: INLINE_RECORD_BYTES,
        sizeOf: (u) => sizes.get(String(u)) ?? Buffer.byteLength(servedGoods(P.runDir, u, classes).text ?? "") + 64 });
      if (next.over) runLog(P.runDir, { event: "group-last-part-over-batch", group: c.concernKey, parts: at.of, againBytes });
      if (!next.added) break;
      c.parts.slices = next.slices;
      keepRecord(P, record);
      runLog(P.runDir, { event: "group-part-added", group: c.concernKey, parts: next.slices.length, againBytes });
      record = readConcernRecord(P);
      c = record.concerns.find((x) => x.concernKey === first.concernKey);
      at = groupPartAt(c);
    }
    const s = groupPartAsServed(P.runDir, record, c, classes, at);
    return { kind: "part", group: c.concernKey, ...at, keys: at.k >= at.of ? [c.concernKey] : [], concerns: [s], text: s.text, bytes: s.bytes, record };
  }
  // A group in parts is never packed with other concerns: the batch stops before one.
  const batch = packNextBatch(record, only, (c) => (goesInParts(c, serve(c)) ? { ...serve(c), bytes: INLINE_RECORD_BYTES + 1 } : serve(c)));
  return { kind: "batch", keys: batch.keys, concerns: batch.concerns, text: batch.concerns.map((x) => x.text).join("\n\n"), bytes: batch.bytes, record };
}

async function decide(ctx, { only = null, why = "returned", runQuestion = null } = {}) {
  const P = ctx.paths, t0 = Date.now();
  ctx.returnedConcerns = only;
  ctx.redecideWhy = only ? why : null;
  const again = Boolean(only || runQuestion);
  const classes = batchClasses(P.runDir);
  const base = stageSessionKey(ctx, "concern-decision");
  // THE CONCERNS, BATCH BY BATCH (decision-batches.mjs). Each session is handed its concerns with their records' goods, and
  // decides them there. A first decision sends the run's own decisions once, after every batch, in a session of their
  // own; a pass on returned concerns may send them again where it changes them.
  // Each session of the run has its own number, a pass on returned concerns and a resumed run included, so what a
  // session read is never taken for what another read.
  let n = lastDecisionSessionNumber(P.runDir, base), last = null, dispatched = 0;
  try {
  for (;;) {
    const next = nextDecisionSession(P, only, classes);
    if (!next || !next.concerns.length) break;
    const sig = `${next.kind}:${next.keys.join(",")}:${next.k ?? ""}`;
    // A session that left its batch as it was handed would be handed the same batch again: the stage's own check failed it,
    // and must() below has already ended the assessment, so this is only the guard against a loop.
    if (sig === last) break;
    last = sig; n++;
    const session = `${base}-batch-${n}`;
    keepBatchScope(P.runDir, { session, keys: next.keys, ...(next.kind === "part" ? { part: { group: next.group, k: next.k, of: next.of } } : {}),
      run: again ? "allowed" : "refused", why: only ? why : "first" });
    logServedAsRead(P.runDir, session, next, classes);
    const total = next.record.concerns.length;
    ctx.concernView = { inline: true, text: next.text, bytes: next.bytes, concerns: next.kind === "part" ? 1 : next.keys.length,
      unverified: next.record.concerns.filter((c) => next.keys.includes(c.concernKey) && c.owner.identified === "unverified").length, file: null };
    ctx.decisionBatch = { kind: next.kind, part: n, total, ...(next.kind === "part" ? { group: next.group, k: next.k, of: next.of } : {}),
      others: otherConcernsView(next.record, next.kind === "part" ? [next.group] : next.keys) };
    ctx.runReturned = null;
    runLog(P.runDir, { event: "concern-decision-batch", part: n, kind: next.kind, concerns: next.keys.length, bytes: next.bytes,
      records: next.concerns.reduce((k, x) => k + x.served.length, 0), ...(next.kind === "part" ? { groupPart: next.k, groupParts: next.of } : {}) });
    dispatched++;
    const r = await asPartNotCompleted("assessment", () => stage("concern-decision", ctx, { sessionKey: session }));
    // A decision that cannot finish is the assessment not completed, as the reading step's is: the run delivers what it
    // holds, never fails for it (steps/placement-and-digest.mjs).
    await asPartNotCompleted("assessment", async () => must(r, "concern-decision"));
  }
  const held = readConcernRecord(P);
  if (!held.run || runQuestion) {
    // THE RUN'S OWN DECISIONS, once every concern is decided, on the whole record with its decisions.
    keepBatchScope(P.runDir, { session: `${base}-run`, keys: [], run: "owed", why: runQuestion ? "returned" : "first" });
    let crowd = null;
    try { crowd = JSON.parse(readFileSync(P.crowdContext, "utf8")); } catch { crowd = null; }
    const view = runDecisionsView(held, { question: runQuestion, crowd, serve: (c) => concernAsServed(P.runDir, held, c, classes) });
    runLog(P.runDir, { event: "run-decisions-view", bytes: view.bytes, shortened: view.shortened, over: view.over, named: view.named.length });
    ctx.concernView = { inline: true, text: view.text, bytes: view.bytes, concerns: held.concerns.length, unverified: 0, file: null };
    ctx.decisionBatch = { kind: "run", total: held.concerns.length };
    ctx.returnedConcerns = null;   // every concern is decided: this session sends the run's own decisions only
    ctx.runReturned = runQuestion;
    dispatched++;
    const r = await asPartNotCompleted("assessment", () => stage("concern-decision", ctx, { sessionKey: `${base}-run` }));
    ctx.runReturned = null;
    await asPartNotCompleted("assessment", async () => must(r, "concern-decision"));
  }
  } finally {
    // No session's scope outlives the decision: the writer, the review and a later pass read the record whole.
    clearBatchScope(P.runDir);
    ctx.decisionBatch = null;
  }
  // A RESUMED RUN WHOSE RECORD HOLDS EVERY DECISION, the run's own included, dispatches no session, and says so as a stage
  // the runner finds already done says so.
  if (!dispatched && !again) runLog(P.runDir, { event: "skip", stage: "concern-decision", trigger: "skip", ok: true, why: "every decision is held",
    model: null, output: outputMeta(concernRecordPath(P)), ...stageWallFields(t0) });
  // Each group's answer is read from the record where it is printed (register-groups.mjs groupAnswers): no second copy.
  const record = readConcernRecord(ctx.paths);
  // The recall join counts what the decisions ended, before any verdict reads it (recall-reconciliation.mjs), and the
  // floor duty is held to the decision: placement does not run on this route, so the decision is the pass whose account
  // of the floors the run is held to (stage-dispatch.mjs floorDutyNow reads it from the record).
  rederiveRecallAfterDecision(ctx);
  armFloorDuty(ctx.paths.runDir);
  deriveFloorDuty(ctx, { ok: true }, again ? "concern-redecided" : "concern-decision");
  ctx.concernDecisions = writerDecisions(ctx.paths, withHeldChecks(ctx.paths, record));
  recordDecisionSeam(ctx, record, again);
  runLog(ctx.paths.runDir, {
    event: again ? "concerns-redecided" : "concerns-decided", concerns: record.concerns.length, returned: only?.length ?? 0, runReturned: Boolean(runQuestion),
    findings: record.concerns.filter((c) => c.decision?.outcome === "finding").length,
    setAside: record.concerns.filter((c) => c.decision?.outcome === "set-aside").length,
    joined: record.concerns.filter((c) => c.decision?.outcome === "joined").length,
    groupsAnswered: record.concerns.filter((c) => c.concernKey.startsWith("group:") && c.decision?.outcome === "finding").length,
    groupsSetAside: record.concerns.filter((c) => c.concernKey.startsWith("group:") && c.decision?.outcome === "set-aside").length,
  });
  return record;
}

/**
 * WHAT THE DECISION DID WITH EACH RECORD, written where the record trace reads it (record-discard.mjs, the first seam):
 * a record in a concern decided as a finding is carried to the writer; one in a concern set aside is set aside with the
 * decision's own reasons; a joined concern's records follow the concern they joined. NEVER THROWS (record-carry-trace.mjs).
 */
function recordDecisionSeam(ctx, record, again) {
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  const finalOf = (c, seen = new Set()) => {
    if (c?.decision?.outcome !== "joined" || seen.has(c.concernKey)) return c;
    seen.add(c.concernKey);
    return finalOf(byKey.get(c.decision.into) ?? c, seen);
  };
  const saw = [], carried = [], reasons = new Map();
  for (const c of record?.concerns ?? []) {
    const ids = [...(c.evidence?.records ?? []).map((r) => r?.uri), ...(c.evidence?.groups ?? []).flatMap((g) => g?.recordIds ?? [])].filter(Boolean);
    const end = finalOf(c);
    for (const uri of ids) {
      saw.push(uri);
      if (end?.decision?.outcome === "finding") carried.push(uri);
      else reasons.set(uri, { key: end?.concernKey ?? c.concernKey, why: end?.decision?.reasons ?? end?.decision?.changesAdvice?.why ?? "" });
    }
  }
  recordSeamDiscards(ctx, { seam: "placement", stage: "concern-decision", trigger: again ? "redecided" : "decided", completed: true, saw, carried,
    reasonFor: (rec, uri) => {
      const r = reasons.get(rec?.uri ?? rec) ?? reasons.get(uri);
      return { reason: "placement:set-aside", reason_source: "step-stated", detail: `the decision set aside ${r?.key ?? "its concern"}: ${r?.why ?? ""}` };
    } });
}

/**
 * Build the record and decide it. A run whose register grouping left no file has no register input to decide on, and
 * stops here as the assessment not completed rather than deciding on the web alone. IMPURE.
 */
export async function runConcernDecision({ ctx }) {
  const P = ctx.paths;
  // A RESUMED RUN KEEPS ITS DECISIONS. A record already decided whole is the one the writer was or will be handed;
  // rebuilding it would throw the decisions away. Anything less is built again from the run's files.
  const held = readConcernRecord(P);
  const decided = held && Array.isArray(held.concerns) && held.concerns.every((c) => c.decision) && held.run;
  // A record decided in part, by the batches of a run that stopped, keeps every decision whose evidence still stands, and
  // only the rest are decided (concern-record-run.mjs carryDecisions). A record with no decision is built again.
  const partly = !decided && held && Array.isArray(held.concerns) && held.concerns.some((c) => c.decision);
  const built = decided ? held : partly ? rebuildKeepingDecisions(P, ctx).record : buildAndKeepConcernRecord(P, ctx);
  if (!decided && !partly) clearBatchScope(P.runDir);
  runLog(P.runDir, { event: "concern-record-built", concerns: built.concerns.length, ...built.built,
    unverified: built.concerns.filter((c) => c.owner.identified === "unverified").length });
  if (!built.built.groupsFile) {
    await asPartNotCompleted("assessment", async () => must({ ok: false, fail: "register_groups_missing" }, "concern-decision"));
  }
  // The installation's own copies the decision reads, as the store holds them now (installation-copies.mjs).
  prepareInstallationCopies(ctx);
  return decide(ctx);
}

/**
 * THE STALE REPAIR ON THIS ROUTE. When the evidence a decision rests on moved after it was made (a re-run reading step, a
 * re-merged band), the record is rebuilt from the run's files as they now stand; each concern whose evidence is unchanged
 * keeps its decision, and only the rest are decided again, alone. Returns the keys decided again ([] when none). IMPURE.
 */
export async function redecideStale(ctx) {
  const { record, keys } = rebuildKeepingDecisions(ctx.paths, ctx);
  runLog(ctx.paths.runDir, { event: "concern-record-rebuilt", concerns: record.concerns.length, changed: keys.length });
  if (!keys.length) {
    // NOTHING A DECISION RESTS ON MOVED: an input was written again, and every concern built from it is as it was decided.
    // The decision's stamp takes the files as they now stand, so the delivery check does not hold the run on them.
    settleOneShotStamp(ctx.paths.runDir, "concern-decision", stageInputs("concern-decision", ctx.paths, { axes: ctx.axes ?? [] }), "no-concern-moved");
    ctx.concernDecisions = writerDecisions(ctx.paths, withHeldChecks(ctx.paths, record));
    return [];
  }
  prepareInstallationCopies(ctx);
  await decide(ctx, { only: keys, why: "evidence-changed" });
  return keys;
}

/** Concerns whose evidence the delivery check completed are decided again, alone, before the writer's repair. IMPURE. */
export async function redecideForNewEvidence(ctx, keys) {
  if (!Array.isArray(keys) || !keys.length) return null;
  prepareInstallationCopies(ctx);
  return decide(ctx, { only: keys, why: "evidence-changed" });
}

/**
 * A concern the review returned is decided again, alone, and the writer is handed the new decisions. The run's own
 * decisions returned (`runQuestion`, concern-record-run.mjs runReturnedWith) are sent again on the whole record, with any
 * returned concern. IMPURE.
 */
export async function redecideReturned(ctx, returned, { runQuestion = null } = {}) {
  const keys = Array.isArray(returned) ? returned : [];
  if (!keys.length && !runQuestion) return null;
  return decide(ctx, { only: keys.length ? keys : null, runQuestion });
}

/**
 * After a writer pass: its write-up choices are read from its findings, the findings are checked against the decisions,
 * and the review is handed what it must see. Returns the contradictions found. IMPURE.
 */
export function afterWriter(ctx) {
  const P = ctx.paths;
  let doc = null;
  try { doc = JSON.parse(readFileSync(P.findings, "utf8")); } catch { doc = null; }
  const synced = syncWriterFromFindings(P, doc);
  const contradictions = checkWriterAgainstDecisions(P, doc);
  ctx.concernReview = reviewBlock(readConcernRecord(P), contradictions);
  runLog(P.runDir, { event: "writer-against-decisions", contradictions: contradictions.length,
    kinds: [...new Set(contradictions.map((c) => c.kind))], writeUpRefusals: synced.refusals?.length ?? 0 });
  return contradictions;
}

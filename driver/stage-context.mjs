// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// WHAT A STAGE IS ACTUALLY HANDED — one source of truth, two views (item)
//
// `stageInputs` (stages.mjs) answers ONE question, and answers it well: which files, when their bytes
// move, make this stage's output stale. It was read as if it answered a second one — what the
// `--experiment` sandbox must contain — and it does not, because a stage's context is more than its
// declared files. Four things are missing from every declaration, by construction:
//
//   · what `pipeline()` DERIVES between stages (`_driver/band-shape.json`, `band-shape.md`,
//     `_driver/register-positions.json`, `_driver/grid-spec*.json`) — nobody declares them because no
//     stage's staleness depends on them in the way the freshness gate means;
//   · what a TOOL opens inside its own process (`register-named-band.json` is read by the band MCP
//     server, not by the agent — the most-consumed artifact in a run, and it appears in no `reads[]`);
//   · what is passed INLINE (`report-card` gets its finding as `ctx.finding`; the declaration exists so
//     the freshness gate can see findings.json move, not because the agent opens it);
//   · what only SOMETIMES reaches the prompt (`matter-frame` and `blind-frame` name
//     `inbound-request.txt` only when `job.rawRequest` exists).
//
// ── THE ONE RULE THIS MODULE EXISTS TO KEEP ──────────────────────────────────────────────────────────
//
// `stageInputs` IS NOT REWRITTEN HERE. This module CALLS it and layers on top. That is deliberate and it
// is the whole safety argument: `stageInputs` feeds `stageStaleness`, `writeStamp`, `dependencyOrder`,
// `reconcilePassStamps`, `mcp-server/lib/trace.mjs` and `driver/stage-freshness.mjs`, so widening what
// it returns makes previously-fresh stages read STALE and can park a live run. The skeptic declaration
// was held back an entire wave for exactly that (stages.mjs, the `skeptic:` entry). One source of truth
// underneath, two views on top: the freshness view is the untouched list, the sandbox view is this.
//
// ── AND THE RULE THE SANDBOX KEEPS ───────────────────────────────────────────────────────────────────
//
// The copy loop used to `continue` past any declared input that was not on disk. An absence read as a
// pass — the defect class this codebase has shipped seven times. `sandboxGaps` replaces it: the arbiter
// is the CANONICAL run, never a hand-kept optional list. If the canonical run has the file, the sandbox
// must have it too or the dispatch is refused by name. If the canonical run does not have it,
// `pipeline()` would not have handed it either, and its absence in the sandbox is faithful.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { RUN_RECORD_LOG_FILE } from "../providers/_shared/ledger-path.mjs";   // the record log, which an archived run keeps as .gz
import { basename, dirname, join } from "node:path";
import { REVIEW_EXCLUSIONS_FILE } from "./narrative-refutation-record.mjs";   // the exclusions the last review was shown   //

import { STAGES, stageInputs, REGISTER_AXES } from "./stages.mjs";
import { withheldFamiliesPath } from "./withheld-families.mjs";
import { toolGroupsForStage } from "./engine/mcp/gather-config.mjs";
import { FACTS_FILE as DIGEST_FACTS_FILE, ACCOUNTING_STAMP as DIGEST_ACCOUNTING_STAMP } from "./register-digest-record.mjs";
import { driverDir, paths } from "./run-record.mjs";
import { ACCEPTED_ORDER_FILE } from "./accepted-order.mjs";
import { FROZEN_METHOD_FILE } from "./framework-method.mjs";   // the run's frozen framework method, which the writer's record tool reads

/*
 * The five ways an artifact reaches a stage. A declaration can express the first one; production uses
 * all five, and a rig that models only the first replays a pipeline that does not exist.
 *
 *   agent-reads-file — the prompt names the path; the agent opens it. The only kind `reads[]` records.
 *   tool-mediated    — a tool the stage holds opens it INSIDE the tool's own process.
 *   passed-inline    — the driver puts the content in the message; the file is never opened.
 *   conditional      — the prompt names it only on some runs (a job field decides).
 *   driver-side      — the DRIVER reads it and turns it into a prompt block or a ctx field.
 */

const bareStage = (label) => String(label).replace(/:.*$/, "");

// ── the kind of each DECLARED edge ───────────────────────────────────────────────────────────────────
//
// Keyed on the paths() KEY, not the string, so a path rename cannot silently drop a classification.
// Anything not named here is `agent-reads-file` — the common case and the one the declaration means.
const DECLARED_KIND = {
  "narrative-refutation": {
    // As synthesis: the product the client stated, from the facts read from the order and the order as sent.
    statedFacts: ["conditional", "named by the manual; written only where the order states a labelled fact"],
    inboundRequest: ["conditional", "the prompt names it only when job.rawRequest exists (CLIENT_REQUEST_AVAILABLE)"],
  },
  "blind-frame": {
    inboundRequest: ["conditional",
      "the prompt names it ONLY when job.rawRequest exists (stages.mjs blind-frame message); on a run with no raw forward this edge is a staleness dependency and nothing more"],
  },
  "report-card": {
    findings: ["passed-inline",
      "the finding's machine record rides the message as ctx.finding (pipeline.mjs dispatches report-card with {axis:String(ordinal), finding:f}); the file is declared so the freshness gate sees findings.json move"],
  },
  // SETTLED WITH EVIDENCE (the sub-question asks). Neither file is opened by the skeptic's agent —
  // in the reference run neither appears in any dispatch's reads[] — because `skepticDeferralExtra`
  // (pipeline.mjs) reads BOTH driver-side and hands the skeptic the answer as a table:
  // `loadCoverageLedger(P.runDir).rows` reads register-coverage-ledger.json (machine ledger first,
  // register-findings.md prose as the fallback), and `readPlanExecution(ctx)` reads
  // _driver/plan-execution.json (ctx first, then disk). The block names both paths as the authority and
  // says they are "also yours to read directly" — so the agent MAY open them, but nothing requires it
  // and the escalation decision is made from the driver-computed rows either way.
  skeptic: {
    planExecution: ["driver-side",
      "skepticDeferralExtra reads it via readPlanExecution(ctx) and emits the refused-query rows; the prompt names the path as the authority but the answer is already in the message"],
    registerCoverageLedger: ["driver-side",
      "skepticDeferralExtra reads it via loadCoverageLedger(P.runDir) and emits the axis|unit|status|reason table plus the closeable/not-closeable split"],
  },
  "register-digest": {
    registerNamedBand: ["tool-mediated",
      "opened inside the band MCP server process (CLEAROTRON_BAND_RUN_DIR), never by the agent — band_lookup/band_shape are the reading layer"],
  },
  "placement-inquiry": {
    registerNamedBand: ["tool-mediated", "same — the band tools are this stage's reading layer"],
    // — the placement form is CONTEXT, and deliberately NOT a freshness input. The driver writes it
    // before dispatch and rewrites it after every judgement (the union runs on each one), so it is always
    // newer than the md the seat just wrote — and adding it to stageInputs would make the largest stage in
    // the run read stale on every resume and re-dispatch itself. That ruling exactly: the fix is a
    // second view, not a wider freshness list.
    placementForm: ["driver-side",
      "written by the driver before dispatch and re-unioned on every judgement; the prompt names the path because the seat writes its selections there"],
  },
  synthesis: {
    registerNamedBand: ["tool-mediated", "same — the band tools are this stage's reading layer"],
    // The product the client stated: the manual sends the seat to the facts read from the order, and the message names the
    // order as sent only where the order archived one. Both are declared in stageInputs, with the review's: they are written
    // at intake, and again on a resume, from the job, so they move only when the order does. An amended request stales the
    // writer and the reviewer; an older stamp, which records neither, is not made stale by the declaration
    // (stage-freshness.mjs diffFingerprint reads recorded inputs only). Design, 2026-12-08.
    statedFacts: ["conditional", "named by the manual; written only where the order states a labelled fact"],
    inboundRequest: ["conditional", "the prompt names it only when job.rawRequest exists (CLIENT_REQUEST_AVAILABLE)"],
    // — declared for staleness, DELIVERED as data. Neither file is something the agent has to
    // open: `planAuditExtra` (stage:"synthesis") and `coverageLedgerExtra` read both driver-side and
    // hand the stage the rows. The prompt names the paths as the authority, exactly as the skeptic's
    // twin does, so the agent MAY open them and nothing requires it.
    planExecution: ["driver-side",
      "planAuditExtra tabulates it into the PLAN-EXECUTION CHECK block; the prompt names the path as the authority but the answer is already in the message"],
    registerCoverageLedger: ["driver-side",
      "coverageLedgerExtra reads it via loadCoverageLedger(P.runDir) and emits the axis|unit|status|reason table"],
  },
};

// ── what a stage's TOOLS open, inside their own processes ────────────────────────────────────────────
//
// Derived from `toolGroupsForStage` (engine/mcp/gather-config.mjs) rather than a hand-kept list of
// stages: the group map already IS the statement of which stage holds which tool, and a stage that
// gains the band group gains these edges with no edit here.
export const TOOL_GROUP_EDGES = {
  band: (P) => [
    { path: P.registerNamedBand, why: "band_lookup / band_shape read the merged band (band-server.mjs bandPath)" },
    { path: P.bandShape, why: "band_shape serves _driver/band-shape.json; without it the tier filter returns ok:false and the stage runs with no floors" },
    { path: P.bandShapeMd, why: "band_shape serves band-shape.md (the readable shape, part-paged)" },
    { path: P.registerPositions, why: "the exact-identity projection the shape and the recall join read as one unit" },
    { path: join(P.runDir, "_records"), dir: true, why: "band_record serves the official registry records fetched into this run" },
    // SEVENTH OCCURRENCE OF THIS TABLE'S OWN SUBJECT, and the arm written to prevent it could not see this
    // one. `band_record` serves a body from `_records/` OR from this log, and at step 2 the real run served
    // placement's reads from the log rather than from files. Undeclared, the sandbox copy held no bodies and
    // every one of those reads failed — measured on five saved runs, where placement opened 31, 32, 2, 2 and
    // 0 records: in the sandbox as shipped, all of them fail.
    //
    // WHY THE GENERIC ARM MISSED IT. That arm walked the servers for `driverDir(runDir, X)` and kept X only
    // when it ended in `.json`; this file ends in `.jsonl`, so it was never in the population the arm
    // checked. The filter stood in for telling a read from a write, since every file the servers write is
    // `.jsonl` too. The walk now makes that distinction itself, at any extension (experiment-context.test.mjs,
    // `driverFileUses`), so this file is held by the same rule as every other read.
    { path: paths(P.runDir).registerRecordBodies,
      why: "band_record serves a record body from this log when the run fetched it through the ledger rather than into _records/ (band-server.mjs recordLedgerPath); without it the sandbox's record reads all fail and the re-run sees less than the stage saw" },
  ],
  // ── conversion 11 — THE RECORD TOOL READS A DRIVER-WRITTEN SIDECAR, AND NOTHING DECLARED IT ───────
  //
  // FOURTH OCCURRENCE OF THE CLASS THE DISPATCH_EXTRAS BANNER BELOW ALREADY RECORDS. `--experiment
  // register-digest` calls `stage()` directly and never enters `runDigest`, which is the only site that
  // writes these two files. So a sandboxed arm got neither, `readDigestFacts` returned empty facts, and
  // the seat's first call refused `registerdigest_uri_unknown` — the transport's documented fail-closed
  // degradation firing correctly about the wrong thing, because the DRIVER never wrote the file and no
  // seat-facing error can say so. Measured by the replay rig before any model call, 2026-08-27.
  //
  // DECLARED HERE RATHER THAN AS AN UNDECLARED EDGE because it is genuinely tool-mediated: the sidecar
  // is what lets `record_register_digest` take no record fields at all, so it belongs to the grant, and
  // any stage ever given this recording group needs it for the same reason.
  //
  // THE STAMP IS LISTED THOUGH IT IS CONDITIONALLY WRITTEN. `writeRegisterDigestFacts` writes it only
  // when the run has an owed population, and `sandboxGaps` reports a gap only for something the
  // CANONICAL run holds — so a run that legitimately never armed the accounting contributes no gap,
  // while one that did and lost it in the copy refuses by name. Listing it costs nothing on the first
  // and is the whole point on the second.
  // ── FIFTH AND SIXTH OCCURRENCE OF THIS TABLE'S OWN SUBJECT ───────────────────────────────────────
  //
  // The digest entry below calls its gap "the fourth occurrence of the class". These are the fifth and
  // sixth, and they were found IN THE TABLE ADDED TO FIX THE FOURTH — because that fix was an entry for
  // one server rather than a rule about all of them. Measured across all fifteen MCP servers: three open
  // a driver-written file (`band`, `declination`, `recording`) and only `band` and the digest half were
  // declared. Both files below are present on any canonical run that reached synthesis and were ABSENT
  // from its sandbox, so an `--experiment synthesis` arm ran with the declination floor silent and the
  // closure spec missing, and nothing refused because `sandboxGaps` had no gap to refuse on.
  //
  // NO DERIVATION FOR EITHER, unlike the digest's sidecar: the driver writes both before dispatching the
  // stage that reads them, so on any run that reached the stage they exist and the manifest copy is the
  // whole fix. Declared, `sandboxGaps` refuses BY NAME when one is missing instead of dispatching into
  // the silence.
  //
  // The arm that keeps this from having a SEVENTH occurrence is in `experiment-context.test.mjs`: it
  // walks the servers for driver-written reads and asserts each is declared, rather than listing these
  // two. A list is what produced this comment.
  // The research server sends every question on the tier the run's frozen policy pins. A sandbox without
  // the policy asks on the question's own depth instead, so the arm would measure a different tier.
  perplexity: (P) => [
    { path: paths(P.runDir).searchPolicy, why: "perplexity_research sends every question on the tier the run's frozen policy pins (web.questionPreset); without it a question goes out on its own depth" },
  ],
  declination: (P) => [
    { path: paths(P.runDir).declinationSpec, why: "record_declination resolves every row_index against this spec; without it the tool refuses the call and the seat cannot decline at all" },
  ],
  "recording-doubt-closure": (P) => [
    { path: paths(P.runDir).doubtClosureSpec, why: "record_doubt_closure resolves its rows against this spec; without it the tool refuses and the closure verdicts cannot be recorded" },
  ],
  "recording-register-digest": (P) => [
    { path: driverDir(P.runDir, DIGEST_FACTS_FILE), why: "record_register_digest resolves every uri the seat cites against this sidecar (readDigestFacts); without it every call refuses registerdigest_uri_unknown" },
    { path: driverDir(P.runDir, DIGEST_ACCOUNTING_STAMP), why: "the era stamp that arms the digest's accounting refusal — absent, the rule silently does not apply" },
  ],
};

// ── the edges a declaration cannot carry ─────────────────────────────────────────────────────────────
// PLACEMENT'S SET-ASIDES, as the reading step and the writer are told them when their message is built
// (placement-decisions.mjs, `standingPlacementDecisions`): the form's driver copy, judged against the shape, the
// positions, the scope, what the band tools served and the goods evidence, under the era stamp that says a form is
// required. An arm without them was told of no set-aside at all.
const placementSetAsideReads = (P) => [
  { path: paths(P.runDir).placementFormAccumulator, kind: "driver-side", why: "standingPlacementDecisions reads placement's set-asides from the form's driver copy" },
  { path: paths(P.runDir).stageContracts, kind: "driver-side", why: "the era stamp that says this run's placement records a form; without it a missing form reads as none set aside" },
  { path: P.placementModel, kind: "driver-side", why: "the placed records a set-aside is checked against (placedUriRows)" },
  { path: P.bandShape, kind: "driver-side", why: "readPlacementFormInput: the floors and groups a set-aside is judged against" },
  { path: P.registerPositions, kind: "driver-side", why: "readPlacementFormInput: the positions a named set-aside resolves to" },
  { path: paths(P.runDir).instructedScope, kind: "driver-side", why: "readPlacementFormInput: the applied-for marks a ground is refused on" },
  { path: paths(P.runDir).readingLog, kind: "driver-side", why: "readServed: the lines a group row may cover are the lines placement was shown" },
  { path: paths(P.runDir).goodsEvidence, kind: "driver-side", why: "readGoodsStates: a ground on a record's goods is checked against what its goods rest on" },
];

// THE STATE A CORRECTIVE PASS STARTS FROM, for an arm that reproduces one (`--dispatch-trigger corrective`): the findings
// before the pass, the review and the typed call whose flags the pass answers, and the writer's declinations. A first
// pass is handed none of them, so only a corrective arm carries them. Without them an arm on a saved run refused as having
// no corrective state (measured 2026-10-29).
const correctiveStateReads = (P) => [
  { path: paths(P.runDir).findingsPreCorrective, kind: "driver-side", why: "correctiveReadiness and the pass's snapshot: the findings the corrective pass started from" },
  { path: P.seniorEyeReview, kind: "driver-side", why: "the review whose flags the corrective pass answers; correctionsExtra hands it on verbatim" },
  { path: paths(P.runDir).refutationCalls, dir: true, kind: "driver-side", why: "readAcceptedFlags: the review's typed flags, the corrective worklist's source, from its newest accepted call" },
  { path: driverDir(P.runDir, "review-addresses.json"), kind: "driver-side", why: "readAcceptedFlags and correctionsExtra: the review dispatch the calls belong to, and the labels of the parts its flags declare" },
  { path: paths(P.runDir).declinations, kind: "driver-side", why: "the writer's declinations the corrective pass starts from" },
  { path: driverDir(P.runDir, REVIEW_EXCLUSIONS_FILE), kind: "driver-side", why: "correctionsExtra names each excluded position a flag is about, with its mark, owner and row, from the exclusions the review was shown" },
  // The writer's own record while a fold is in force, which the correction is handed in place of the folded one.
  { path: paths(P.runDir).fold, kind: "driver-side", why: "modelRecordPath: whether findings.json is the folded record, which decides the record correctionsExtra names" },
  { path: paths(P.runDir).findingsUnfolded, kind: "conditional", why: "named in the correction's message only while a fold is in force: the writer's own record, which its patch updates" },
];

const UNDECLARED = {
  // The verbatim request, named in the variants message only when job.rawRequest exists, for a local name it gives for a
  // market. Undeclared because it is written once at intake and never changes, so it cannot make the stage stale.
  "clearance-variants": (P) => [
    { path: P.inboundRequest, kind: "conditional",
      why: "the prompt names it only when job.rawRequest exists, as evidence for a local name the request gives for a market" },
  ],
  // The verbatim forward is named in the prompt only when job.rawRequest exists — and matter-frame,
  // unlike blind-frame, never declared it at all (stages.mjs "matter-frame": []).
  "matter-frame": (P) => [
    { path: P.inboundRequest, kind: "conditional",
      why: "the prompt names it only when job.rawRequest exists; undeclared because matter-frame has no upstream to go stale against" },
    // An order that names no goods of its own has its goods and use lines, and the frame's instructed scope, filled from
    // what its request states. Without it an arm frames such an order as if its request stated nothing.
    { path: paths(P.runDir).statedFacts, kind: "driver-side",
      why: "statedSlot and the frame record fill a goods-less order's goods and use from it (stated-facts.mjs); written at intake" },
  ],
  // The half-grid spec sidecar the message hands the plugin as grid_spec_path. Undeclared, derived in
  // pipeline() — which is precisely why `--experiment common-law-half` could not run at all.
  "common-law-half": (P, { axis } = {}) => (axis
    ? [{ path: P.gridSpecHalf(axis), kind: "agent-reads-file",
      why: "the prompt hands this half's spec to perplexity_research as grid_spec_path; derived in pipeline(), declared nowhere" }]
    : []),
  "common-law": (P) => [
    { path: P.gridSpec, kind: "agent-reads-file",
      why: "ctx.gridSpecPath — the prompt hands the canonical spec to perplexity_research as grid_spec_path; derived in pipeline(), declared nowhere" },
  ],
  //, typed transport — the coverage form's SEAT COPY IS GONE from this map because it is gone
  // from the run: the prompt names no coverage path any more (coverageFormBrief enumerates the rows
  // inline and names the `record_coverage` tool), the seat opens no coverage file, and the accumulator
  // the gate judges is declared on VALIDATOR_SIDECARS below. The brief's own read of that accumulator
  // is declared on DISPATCH_EXTRAS.
  // THE PROMPT NAMES A FILE THE SANDBOX DID NOT COPY, so a re-run of the digest differed from the real
  // stage in one input the prompt names, invisibly: the stage passed. The digest's message ("MARK THE LIST")
  // names the hit list and asks the model to mark lines on it, and `hit-list.mjs` reads those marks back.
  // Absent from the copy, a marking the model sends lands nowhere and nothing refuses — measured on a bench
  // plumbing run where the digest completed with owed 7 accounted 7 and the hit list was simply not there.
  //
  // DECLARED UNCONDITIONALLY, for the reason the digest's accounting stamp above is: `sandboxGaps` reports a
  // gap only for something the CANONICAL run holds, so a run that never built a hit list contributes no gap,
  // and one that built it and lost it in the copy refuses by name. Listing it costs nothing on the first and
  // is the whole point on the second.
  "register-digest": (P) => [
    ...placementSetAsideReads(P),
    { path: P.registerHitList,
      why: "the digest's own message names this file and asks the model to mark lines on it (hit-list.mjs reads the marks back); without it in the copy a marking lands nowhere and the stage passes having been given a different input than the real one" },
  ],
  // The provider enforcement telemetry: the prompt names the path only when ctx.enforcerSignals is a
  // non-zero count (stages.mjs synthesis message). Undeclared on purpose — it is aim-attention only and
  // must never move a freshness stamp — but a sandbox without it hands a different prompt.
  synthesis: (P, { researchHandOff = false, dispatchTrigger = "fresh" } = {}) => [
    ...placementSetAsideReads(P),
    ...(dispatchTrigger === "corrective" ? correctiveStateReads(P) : []),
    // The research the run already got, handed to a later attempt of the writer as a file (messageCtxFor,
    // research-answers.mjs). Carried only by an arm that reproduces one: a first attempt is handed none, and the copy
    // is readable by the arm's own commands, so an arm that carried the run's later answers would hand them on.
    ...(researchHandOff ? [{ path: paths(P.runDir).researchAnswers, kind: "driver-side",
      why: "handResearchAnswers writes research-answers.md from it for an arm that reproduces a later attempt; without it that arm is handed nothing" }] : []),
    { path: P.enforcerSignals, kind: "conditional",
      why: "named in the prompt only when ctx.enforcerSignals > 0; aim-attention telemetry, deliberately outside the freshness map" },
    // The job's own scope. The prompt never names it, so nothing declared it, and the sandbox rebuilt the
    // declination spec without it: no marks and no classes, so both of the tool's refusals were off in every
    // synthesis arm while the canonical pass had them on.
    { path: P.instructedScope, kind: "driver-side",
      why: "prepareDeclinationSpec writes the declination spec's scope from it; without it the tool's refusals rest on nothing and accept what the canonical pass refused" },
    // The Chinese-evidence flags, named in the prompt only when ctx.jxAim is set (stages.mjs synthesis
    // message). Undeclared, an arm on a run that had them dispatched without the block.
    { path: driverDir(P.runDir, "jx", "aim-attention.json"), kind: "conditional",
      why: "named in the prompt only when ctx.jxAim > 0 — the zh lane's aim-attention flags; aim-attention only, deliberately outside the freshness map" },
  ],
  // The research behind the findings' use checks, written by the writer's record beside the findings (research-checks.mjs)
  // and named in the review's prompt only when it is there. Undeclared on purpose: it moves only when the record does, and
  // the narrative this stage declares moves with it, so the freshness map needs no entry for it. A sandbox without it
  // hands the review a different prompt and no evidence.
  "narrative-refutation": (P, { dispatchTrigger = "fresh" } = {}) => [
    { path: P.researchChecks, kind: "conditional",
      why: "named in the prompt only when the writer's record wrote it; it moves with narrative.md, so it stays outside the freshness map" },
    // What the full review was shown, which a later review's list is compared with. Without it an arm reproducing a later
    // review reads as a run with no full review on record and is given the whole list as decisions to check, a shape
    // production never sends. A full-review arm writes its own over the copy.
    { path: paths(P.runDir).reviewExclusionsFull, kind: "driver-side",
      why: "writerExclusionBlock: a later review's list is the full review's compared with the run as it stands" },
    // What each exclusion's evidence is read from beside the band and the bodies: the goods state the writer's list gave
    // each record, and, from the delivery seam on, the writer's own record and the fold's map, which keep the writer's
    // numbering. Without the list an arm reads every exclusion's evidence without its goods state, so a later review's
    // arm reads every exclusion the full review read with one as changed.
    { path: paths(P.runDir).declinationSpec, kind: "driver-side", why: "writerExclusions: the goods state each record's evidence is read with" },
    { path: paths(P.runDir).fold, kind: "driver-side", why: "modelRecordPath: whether findings.json is the folded record" },
    { path: paths(P.runDir).findingsUnfolded, kind: "driver-side", why: "modelRecordPath: the writer's own record while a fold is in force" },
    // The research a later review is told the run obtained after the full review, and the writer's research every review is
    // handed. Copied whole only for an arm that reproduces a later review: a full review's copy would hold answers the run
    // got after it. A full review's arm is handed instead the answers the full review held, and none the run got after
    // it, written by the experiment itself (research-answers.mjs keepAnswersTheFullReviewHeld).
    ...(dispatchTrigger !== "fresh" ? [{ path: paths(P.runDir).researchAnswers, kind: "driver-side",
      why: "writerExclusionBlock writes research-after-review.md and research-answers.md from it for a later review; without it that arm is told of neither" }] : []),
    // Placement's floor decisions and the writer's declinations, which the review is told when its message is built
    // (messageCtxFor): placement's are read through the same files as the set-asides the reading step and the writer are
    // told. Measured on a saved run, 2026-10-29: an arm without them was told none of placement's 33 floor decisions and
    // none of the writer's 30 floor lines.
    ...placementSetAsideReads(P),
    { path: paths(P.runDir).declinations, kind: "driver-side",
      why: "the review is told the writer's declinations from it when its message is built; without it the arm is told of none" },
  ],
};

// ── the sidecars a stage's own VALIDATOR resolves ────────────────────────────────────────────────────
//
// A gate is context too. Every one of these is read by verify.mjs from the run dir holding the output
// under test, so a sandbox without them judges the arm under different rules than production did —
// which is precisely why one bespoke `copyFileSync` of `_driver/profile.json` was hand-patched into
// runExperiment (a shadow common-law validation without it fell back to the default platform floor and
// made the comparison lie). This table generalises that patch: one statement of fact about verify.mjs,
// covering every stage, and `experiment-context.test.mjs` fails if verify.mjs grows a read that no
// stage declares.
//
// STARVATION SURVIVES BY CONSTRUCTION, not by an exception: `blind-frame`'s validator resolves NO
// sidecar, so the blind pass's sandbox still holds exactly one file. Widening the sandbox is only safe
// because this list is a fact about gates rather than a convenience copy of `_driver/`.
export const VALIDATOR_SIDECARS = {
  "matter-frame": ["instructed-scope.json", "stage-contracts.json"],
  "clearance-variants": ["instructed-scope.json", "stage-contracts.json"],
  "register-unit": ["instructed-scope.json", "register-plan.json"],
  "common-law": ["grid-spec.json", "profile.json"],
  // — the DRIVER'S copy of the placement form. Without it in the sandbox an experiment arm would
  // union against nothing and re-render an empty deliverable — the same class of defect fixed
  // for the coverage form one line down. The band shape's floors tell the gate which unfinished rows hold a floor.
  "placement-inquiry": ["stage-contracts.json", "placement-form.form.json", "band-shape.json"],
  // — `register-coverage-form.form.json` is the DRIVER'S copy of the coverage form and the artifact
  // validators.registerFindings judges. Without it in the sandbox an experiment arm would judge the
  // register digest under different rules than production did — the exact defect this table generalises.
  "register-digest": ["coverage-enum.json", "plan-execution.json", "register-plan.json", "register-coverage-form.form.json"],
  // The frozen framework method beside the framework: the writer's record tool (synthesis-record.mjs) and the findings
  // gate read it from the run dir to require, or refuse, each rated finding's inputs. Without it in the copy, an arm on a
  // run whose framework has a method was told to record the inputs and then refused them (finding_inputs_forbidden).
  synthesis: ["intake-asks.json", "coverage-closure.json", "framework.json", FROZEN_METHOD_FILE],
  "narrative-refutation": ["plan-execution.json"],
};
// The half-spec is axis-parameterised, so it is declared as an edge (UNDECLARED below) rather than a
// flat filename; named here only so the drift guard can see it is accounted for.
export const AXIS_PARAMETERISED_SIDECARS = ["grid-spec.half-"];
// Read by validators.clientSummary ONLY, and the `client-summary` STAGE was deleted (2026-08-01) — the
// validator survives as an archive read handle. No dispatch is judged by these, so no sandbox needs
// them. Recorded rather than filtered silently: if that stage ever returns, the omission is visible
// here instead of showing up as an arm quietly validating under different rules.
export const STAGELESS_VALIDATOR_SIDECARS = ["verdict.json", "client-summary-scope.json"];

// ── what pipeline() DERIVES ──────────────────────────────────────────────────────────────────────────
//
// The registry is DECLARATIVE on purpose: `writes` says which artifacts exist only because the driver
// computed them, `reads` says what that computation needs. pipeline.mjs binds an `id` to the function
// that actually runs it. Nothing here names a stage — a derivation is pulled into a sandbox because its
// OUTPUT is in that stage's context, which is the general rule and the reason this is not two special
// cases. A new derived artifact is one entry here plus its runner; the rig needs no edit at all.
export const CONTEXT_DERIVATIONS = [
  {
    id: "band-shape",
    // PR-8 / P2-A — deriveBandShape(), run after every named-band merge. All three `probeOrder` seams
    // live inside these functions (band-shape.mjs: dominantElementComposites, deriveRegisterPositions,
    // buildBandShape), which is why a rig that REPLAYS a persisted band-shape.json cannot serve a
    // seeded arm: it would replay the unseeded artifact and report no movement.
    // goods-evidence.json: what each record's goods rest on, read from the same run files; no band tool serves it.
    writes: (P) => [P.bandShape, P.bandShapeMd, P.registerPositions, paths(P.runDir).goodsEvidence],
    reads: (P) => [
      { path: P.registerNamedBand, why: "the merged band the shape is derived FROM" },
      { path: P.variantManifestModel, why: "targets: the mark, its dominant element, distinctive elements and variants" },
      { path: P.crowdContext, why: "the crowd join the shape's crowd descriptors carry" },
      { path: join(P.runDir, "_records"), dir: true, why: "recordDetailIndex — registration/application numbers, IR↔base linkage, Madrid designations; no search row carries them" },
      { path: paths(P.runDir).registerRecordBodies, why: "record-goods.mjs bandGoodsIndex: each record's goods, which the groups test against the client's goods words" },
      // THE REGISTER'S OWN PAGES THE RUN'S RESEARCH SAVED complete a goods statement a search answer cut, so they are an
      // input of this derivation (saved-register-pages.mjs). Seeded as the canonical run holds the folder, as `_records`
      // is: a page saved after the replayed stage is in the sandbox too. That is this input's stated replay limit.
      { path: paths(P.runDir).webResults, dir: true, why: "saved-register-pages.mjs savedStatusPages: the register's own status pages the run's research saved, which complete a goods statement the search answer cut; seeded as the run holds them, so a page saved after the replayed stage is seeded too" },
      { path: P.registerPlan, why: "record-goods.mjs bandShapeGoods: the word the register's goods-narrowed search asked for, which the shape sorts on" },
      { path: driverDir(P.runDir, "matter-frame-calls", "accepted.json"), why: "withFrameClasses: the classes the frame added for the client's own goods join the in-scope set and the floors" },
      { path: P.instructedScope, why: "record-goods.mjs instructedOrder: the order's goods wording and markets, which the groups sort by" },
    ],
  },
  {
    id: "grid-spec",
    // The deterministic common-law grid contract + the A1 half-split sidecars.
    writes: (P) => [P.gridSpec, P.gridSpecHalf("a"), P.gridSpecHalf("b")],
    reads: (P) => [
      { path: P.variantManifest, why: "ctx.gridVariants = parseManifestVariants(variant-manifest.md)" },
      { path: P.matterContext, why: "the generic profile's channels and the derived meaning angles come from the frame" },
      { path: driverDir(P.runDir, "matter-frame-calls", "accepted.json"), why: "web-grid.mjs frameWebChoiceFor: the forms the frame names and the stores it set aside decide the grid's blocks" },
      { path: paths(P.runDir).stageContracts, why: "web-grid.mjs frameAskedForWebGrid: a frame asked for its forms that sent none gets the mark itself; one never asked keeps the full grid" },
      { path: P.variantManifestModel, why: "the transliteration connotation bucket" },
    ],
  },
  {
    id: "register-digest-facts",
    // conversion 11 — the sidecar the record tool resolves uris against, plus the era stamp that arms
    // the accounting refusal. Written by `writeRegisterDigestFacts`, whose only call site is inside
    // `runDigest`; declaring it here is what lets the `--experiment` rig REPLAY the derivation instead
    // of dispatching into a context the driver never built.
    //
    // THE READ SET IS SIX PATHS AND NOT THE THREE THE WRITER OPENS DIRECTLY. `digestSummaryCounts` and
    // `digestAuditRows` are called from inside it and open three more — the plan-execution receipt, the
    // register findings, and the coverage form behind its own era stamp. A read set naming only the
    // obvious three would let the sandbox derive a sidecar with different counts and audit rows from
    // the canonical one, silently, which is this registry's whole subject matter one level down.
    writes: (P) => [driverDir(P.runDir, DIGEST_FACTS_FILE), driverDir(P.runDir, DIGEST_ACCOUNTING_STAMP)],
    // A projection taken at dispatch, which the replay fills only where the run has none and never re-derives over
    // (pipeline.mjs DERIVATION_RUNNERS). Its reads include the digest's own output, which moves once the digest
    // writes, so a replay is handed the dispatch's picture when the copy is the one the dispatch wrote (derived-state.mjs).
    projection: true,
    reads: (P) => [
      { path: P.registerNamedBand, why: "the slim record index — every identifier cell the render prints, keyed by the uri the seat cites" },
      { path: P.readingLog, why: "readOkRecordUris — which records this run actually read" },
      { path: P.placementModel, why: "THE OWED SET: the records placement carried in, which is what the accounting refusal holds the seat to" },
      { path: P.planExecution, why: "digestSummaryCounts and digestAuditRows both tabulate the plan-execution receipt" },
      { path: P.registerFindings, why: "digestAuditRows returns EMPTY without it — the audit rows would silently vanish from the sandboxed sidecar" },
      { path: P.coverageEnum, why: "coverageFormStamp — whether this run requires a coverage form at all, which decides whether the audit rows read one" },
      { path: paths(P.runDir).registerCoverageFormAccumulator, why: "readCoverageForm — the accumulator digestAuditRows reads when the stamp says a form is required" },
    ],
  },
];

// ── the DRIVER-COMPUTED prompt blocks ────────────────────────────────────────────────────────────────
//
// `opts.extra` is context the stage receives and no file records. `--experiment register-digest`
// bypassed `runDigest` entirely, so an arm ran without the deferred-axis hint, the placement rulings
// tail and the owner-screen receipt — three blocks the production dispatch carries. Declared here with
// their read sets so the sandbox manifest covers them like any other edge.
// Where a waiting family's judgment is on record: the reading turn's per-axis files, and the coverage
// form (with the stamp that names it). planAuditExtra counts a waiting family as withheld from these, so
// a sandbox without them would count every such family as still awaiting the reading turn's ask.
const waitingFamilyJudgmentReads = (P) => [
  ...REGISTER_AXES.map((a) => ({ path: withheldFamiliesPath(P.runDir, a),
    why: "planAuditExtra reads the reading turn's record of the families it chose not to ask (readWithheldFamilies)" })),
  { path: paths(P.runDir).registerCoverageFormAccumulator, why: "planAuditExtra counts a family whose form row is settled withheld-by-judgment as withheld" },
  { path: P.coverageEnum, why: "the stamp that names the coverage form planAuditExtra reads" },
];

export const DISPATCH_EXTRAS = [
  {
    id: "digest-dispatch-extra", stage: "register-digest",
    reads: (P) => [
      //, typed transport — the driver's coverage ACCUMULATOR. coverageFormBrief ENUMERATES its
      // rows into the dispatch (the seat's only sight of them — the seat-facing copy is dead, statuses
      // ride record_coverage), so an arm dispatched without it is not measuring its variable — it is
      // measuring the absence of the rows the stage's whole coverage contract now runs through. The
      // same file is on VALIDATOR_SIDECARS, because it is also the copy the gate judges.
      { path: paths(P.runDir).registerCoverageFormAccumulator, why: "the accumulator coverageFormBrief enumerates into the dispatch (typed transport)" },
      { path: P.coverageEnum, why: "the era stamp that says a coverage form is required on this run" },
      { path: P.planExecution, why: "the coverage form's skeleton + per-qid deferral reasons (was the A8 deferred-axis hint)" },
      { path: P.registerPlan, why: "the coverage form's unit labels and open-block join come from the frozen plan" },
      { path: P.placementModel, why: "the borderline-declaration count row" },
      { path: P.placement, why: "the placement RULINGS TAIL, carried as data on a corrective pass (P5)" },
      { path: P.ownerScreen, why: "the owner×element screen receipt (P2-B)" },
    ],
  },
  {
    id: "skeptic-deferral-extra", stage: "skeptic",
    reads: (P, { axes = [] } = {}) => [
      { path: P.registerCoverageLedger, why: "loadCoverageLedger — the machine ledger rows" },
      { path: P.registerFindings, why: "loadCoverageLedger's prose fallback when the machine ledger is absent" },
      { path: P.planExecution, why: "readPlanExecution — the deterministically-refused queries" },
      { path: P.ownerScreen, why: "the owner-screen negative that rides the same block" },
      { path: P.registerPlan, why: "capabilityGapAxes / fullyDeferredAxes split the deferrals against the frozen plan" },
      { path: paths(P.runDir).registerTaint, why: "readActiveTaintAxes — a kill-touched axis is relabelled deferred at the same choke point" },
      // …and the FALLBACK behind that receipt: with no register-taint.json, readActiveTaintAxes reads
      // the per-axis unit telemetry directly (register-taint.jsonlTaintedAxes). A sandbox without these
      // would silently relabel nothing on exactly the runs that never wrote a receipt — the taint would
      // vanish rather than fail, which is the wrong direction for a gap that CLAMPS a verdict.
      ...(axes ?? []).map((a) => ({ path: driverDir(P.runDir, `register-unit:${a}.jsonl`),
        why: `readActiveTaintAxes' receipt-less fallback reads this axis's unit telemetry for kill-touched attempts` })),
    ],
  },
  // ── corruption 2 — narrative-refutation's two blocks, which were declared NOWHERE ─────────────
  //
  // `refute()` (pipeline.mjs) has always composed TWO driver-computed blocks for this stage, and this
  // table knew about neither. So `--experiment narrative-refutation` dispatched with `extra: undefined`
  // while every canonical dispatch of the same stage carried both — and an A/B arm run that way is not
  // measuring its variable, it is measuring the absence of two prompt blocks. There is no error path
  // for that: the shadow prompt was simply shorter and the diff looked like a result.
  //
  // The import-time guard below (DISPATCH_EXTRA_BUILDERS in pipeline.mjs) only ever checked the
  // direction that could not catch this — declared-but-unbuildable. `ab-tooling-honesty.test.mjs` now
  // walks the OTHER direction: every `stage(…, {extra:…})` call site in pipeline.mjs must name a stage
  // that is either declared here or on the stated repair-dispatch allowlist.
  {
    id: "plan-audit", stage: "narrative-refutation",
    reads: (P) => [
      { path: P.planExecution, why: "planAuditExtra tabulates executed/missing/skipped/unplanned + the per-axis skeleton from this receipt — the whole PLAN-EXECUTION CHECK block is derived from it" },
      { path: P.registerPlan, why: "planAuditExtra returns EMPTY unless ctx.registerPlan is attached, and reconstructCtx attaches it from this frozen sidecar (attachRegisterPlan, frozenOnly)" },
      ...waitingFamilyJudgmentReads(P),
    ],
  },
  {
    id: "refute-registry-check", stage: "narrative-refutation",
    reads: (P) => [
      { path: P.narrative, why: "the B2 deterministic registry check runs findRegistryArithmeticIssues / findRegistryViolations OVER the narrative text" },
      { path: join(P.runDir, "_records"), dir: true, why: "assembleRunRecords — the fetched official records each claimed field is checked against; without them the check finds zero mismatches and the block silently vanishes" },
    ],
  },
  {
    // Rule 1 of the two-register rule, measured over the record's default-visible lines and handed to
    // the pass that already rewrites. Advisory by construction: it reaches the writer, never the reader.
    //
    // It reads the RECORD rather than the narrative, and that is the point — the lines a client meets
    // first are typed fields (each conflict's one sentence, the coverage notes, the actions, the mark
    // assessment's two reads), not prose to be re-parsed out of a document. A sandbox without this file
    // composes no block, which is correct and visible: the composer stamps what it built.
    id: "refute-plain-register", stage: "narrative-refutation",
    reads: (P) => [
      { path: P.findings, why: "plainRegisterExtra reads the typed default-visible fields — net, coverage notes, actions, mark assessment — and the owners it must blank before reading" },
    ],
  },
  // ── — synthesis's two, and the asymmetry they close ─────────────────────────────────────────
  //
  // The reviewer received the plan-execution receipt as a code-derived table; the stage it reviews
  // received neither the receipt nor the coverage ledger — not in its prompt, not in `stageInputs`. A
  // grep for either path over the whole synthesis stage block returned zero. So the run's own record of
  // what had and had not been searched reached the auditor and never reached the author, and the author
  // is the one who writes the claim.
  //
  // Two entries rather than one: the two artifacts fail independently (an unreadable receipt must not
  // take the ledger table down with it — `composeDispatchExtra` catches per builder), and the arm's
  // receipt then records which of the two a dispatch actually carried instead of one merged id that
  // cannot say.
  {
    id: "synthesis-plan-audit", stage: "synthesis",
    reads: (P) => [
      { path: P.planExecution, why: "planAuditExtra tabulates executed/missing/skipped/unplanned + the per-axis skeleton from this receipt — the whole PLAN-EXECUTION CHECK block is derived from it" },
      { path: P.registerPlan, why: "planAuditExtra returns EMPTY unless ctx.registerPlan is attached; pipelineInner attaches it at attachRegisterPlan, well upstream of the synthesis dispatch, and reconstructCtx attaches it from this frozen sidecar" },
      ...waitingFamilyJudgmentReads(P),
    ],
  },
  {
    id: "synthesis-coverage-ledger", stage: "synthesis",
    reads: (P) => [
      { path: P.registerCoverageLedger, why: "loadCoverageLedger — the machine ledger rows the block tabulates" },
      { path: P.registerFindings, why: "loadCoverageLedger's prose fallback when the machine ledger is absent" },
    ],
  },
  // Where each placed registration sits in the title, for the writer and for the reviewer. Both files are already what
  // moves these stages: the positions are written in the same pass as the named band, and placements.json is declared.
  {
    id: "synthesis-title-position", stage: "synthesis",
    reads: (P) => titlePositionReads(P),
  },
  {
    id: "refute-title-position", stage: "narrative-refutation",
    reads: (P) => titlePositionReads(P),
  },
  // What each owner does with its mark (owner-use-block.mjs), for the writer and the reviewer: placement's rows and the
  // owner checks asked before the writer, each with its answer; the reviewer's also reads the writer's own use checks from
  // its findings. Neither reads the run's later research answers.
  {
    id: "synthesis-owner-use", stage: "synthesis",
    reads: (P) => ownerUseReads(P, { writersChecks: false }),
  },
  {
    id: "refute-owner-use", stage: "narrative-refutation",
    reads: (P) => ownerUseReads(P, { writersChecks: true }),
  },
  // How often each word of the title appears on the registers searched, for the writer and for the reviewer: the fact the
  // run wrote just before the writer's dispatch.
  {
    id: "synthesis-word-crowding", stage: "synthesis",
    reads: (P) => wordCrowdingReads(P),
  },
  {
    id: "refute-word-crowding", stage: "narrative-refutation",
    reads: (P) => wordCrowdingReads(P),
  },
  // Whether each placed registration is inside its owner's period to start using it (use-period-block.mjs): placement's
  // rows, the named band's office and registration date for each, and the reference date's two sources: the order as
  // accepted, for the date it was placed, else the run's own log, for its start.
  {
    id: "synthesis-use-period", stage: "synthesis",
    reads: (P) => usePeriodReads(P),
  },
  {
    id: "refute-use-period", stage: "narrative-refutation",
    reads: (P) => usePeriodReads(P),
  },
  // What the order says about the product and how the name will be used, in its own words (order-words.mjs): files
  // written at intake, before any model ran.
  {
    id: "synthesis-order-words", stage: "synthesis",
    reads: (P) => orderWordsReads(P),
  },
  {
    id: "refute-order-words", stage: "narrative-refutation",
    reads: (P) => orderWordsReads(P),
  },
];
function usePeriodReads(P) {
  return [
    { path: P.placementModel, why: "the placement rows whose registrations the block lists" },
    { path: P.registerNamedBand, why: "each placed registration's office and registration date" },
    { path: driverDir(P.runDir, ACCEPTED_ORDER_FILE), why: "the date the order was placed, the reference date where the run kept its order" },
    { path: P.run, why: "the start of the run that served the order, the reference date otherwise" },
  ];
}
function ownerUseReads(P, { writersChecks }) {
  // Each answer the checks name, file by file, never the research folder: the checks are asked before the writer, so
  // their answers exist before either stage; the folder also holds research the run got later.
  const checks = (() => { try { return JSON.parse(readFileSync(P.ownerChecks, "utf8"))?.checks ?? []; } catch { return []; } })();
  const answers = [...new Set(checks.map((c) => c?.payloadFile).filter((f) => typeof f === "string" && f))];
  return [
    { path: P.placementModel, why: "the placement rows whose owners the block lists" },
    { path: P.ownerChecks, why: "the owner checks asked before the writer, which the block reads" },
    ...answers.map((f) => ({ path: join(P.runDir, "research", f), why: "an owner check's answer, asked before the writer, which the block quotes" })),
    ...(writersChecks ? [{ path: P.findings, why: "the writer's own use checks, written into the same shape for the reviewer" }] : []),
  ];
}
function orderWordsReads(P) {
  return [
    { path: P.statedFacts, why: "what the order states, each fact with its source, as intake kept it" },
    { path: P.orderWords, why: "the order's campaign shape, as intake kept it with the block's record" },
    { path: driverDir(P.runDir, ACCEPTED_ORDER_FILE), why: "the order as accepted, where the run kept no stated facts or record" },
    { path: P.instructedScope, why: "the order's goods, where the run kept no order" },
    { path: P.inboundRequest, why: "the verbatim request, where the run kept no order" },
  ];
}
function wordCrowdingReads(P) {
  return [{ path: P.wordCrowding, why: "wordCrowdingExtra words each title word's counts from it; absent, the block reads not computed" }];
}
function titlePositionReads(P) {
  return [
    { path: P.titlePosition, why: "titlePositionExtra lists each placed registration's computed position from it; absent, every placed registration is listed unknown" },
    { path: P.placementModel, why: "the placement rows whose registrations the block lists" },
  ];
}

// ── context the driver passes INLINE ─────────────────────────────────────────────────────────────────
//
// ctx fields the message builder reads that no file copy can supply. Declared here, resolved in
// pipeline.mjs (the resolver needs the case-law join) — the same declaration/execution split the
// derivations use. A stage whose REQUIRED inline context cannot be rebuilt is REFUSED, never dispatched
// against an undefined.
//
// The resolver reads the CANONICAL run, not the sandbox: this is the driver reading the run it is
// introspecting, exactly as pipelineInner reads its own run dir before it dispatches a card. findings
// .json is a `passed-inline` edge and is therefore not in the sandbox at all.
export const INLINE_CONTEXT = {
  //. The stage cannot derive this: its tool layer reports an un-enrolled bridge
  // as a configured server that failed to connect, so "unavailable" reaches the seat with the reason
  // already wrong. The driver reads the same inventory the portal's product card reads and hands the
  // answer down, which is why it is declared here rather than discovered there.
  "case-law": {
    from: "caseLawInventory(process.env), filtered to the case-law rows",
    required: [],
    // production: ctx.caseLawSources = [{label, enrolment, available}, …] set before stage("case-law", ctx)
    fields: ["caseLawSources"],
  },
  "report-card": {
    // The dispatch label is already `report-card:<ordinal>` (see _driver/report-card:N.jsonl), so the
    // axis slot IS the ordinal — no new selector, and no stage-specific branch in the rig.
    from: "findings.json (+ the case-law join over case-law-findings.md), by the ordinal in --axis",
    required: ["finding"],
    // production: stage("report-card", {…ctx, axis:String(f.ordinal), finding:f, caseLawProfile:…})
    fields: ["finding", "caseLawProfile"],
  },
};

/**
 * Every edge into `name`'s context, with the KIND of each. The declared inputs come through
 * `stageInputs` VERBATIM and in order — this function classifies them, it never re-states them.
 */
export function stageContext(name, P, opts = {}) {
  const bare = bareStage(name);
  if (!STAGES[bare]) return [];
  const edges = [];
  const seen = new Set();
  const push = (e) => {
    if (!e?.path) return;
    if (seen.has(e.path)) return;
    seen.add(e.path);
    edges.push({ dir: false, declared: false, ...e });
  };
  const kinds = DECLARED_KIND[bare] ?? {};
  // the paths() key each declared path came from, so a kind override is keyed on meaning not on string
  const keyByPath = new Map();
  for (const [k, v] of Object.entries(P)) if (typeof v === "string") keyByPath.set(v, k);
  for (const path of stageInputs(bare, P, opts)) {
    const [kind, why] = kinds[keyByPath.get(path)] ?? ["agent-reads-file", "named in the stage's prompt"];
    push({ path, kind, why, declared: true });
  }
  for (const group of toolGroupsForStage(name)) {
    for (const e of TOOL_GROUP_EDGES[group]?.(P) ?? []) push({ ...e, kind: "tool-mediated" });
  }
  for (const e of UNDECLARED[bare]?.(P, opts) ?? []) push(e);
  for (const f of VALIDATOR_SIDECARS[bare] ?? []) {
    push({ path: driverDir(P.runDir, f), kind: "driver-side", via: "validator",
      why: `verify.mjs resolves _driver/${f} from the run dir when it judges this stage's output` });
  }
  return edges;
}

/**
 * The files (and directories) a sandbox must hold before `name` may be dispatched into it.
 *
 * Context edges, plus the read set of every driver-computed prompt block bound to the stage, plus the
 * TRANSITIVE read set of every derivation whose output is already in the set — to a fixed point. The
 * closure is what makes this general: a derived artifact enters a stage's manifest because the stage's
 * context names it, and its inputs follow automatically.
 *
 * `passed-inline` edges are excluded — there is nothing to copy; INLINE_CONTEXT covers them.
 */
export function sandboxManifest(name, P, opts = {}) {
  const bare = bareStage(name);
  const out = new Map();
  const add = (e) => { if (e?.path && !out.has(e.path)) out.set(e.path, { dir: false, ...e }); };
  for (const e of stageContext(name, P, opts)) if (e.kind !== "passed-inline") add(e);
  for (const x of DISPATCH_EXTRAS) {
    if (x.stage !== bare) continue;
    for (const r of x.reads(P, opts)) add({ ...r, kind: "driver-side", via: x.id });
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const d of CONTEXT_DERIVATIONS) {
      if (!d.writes(P).some((w) => out.has(w))) continue;
      for (const r of d.reads(P)) if (!out.has(r.path)) { add({ ...r, kind: "driver-side", via: d.id }); grew = true; }
    }
  }
  return [...out.values()];
}

/**
 * Copy a sandbox manifest's files and folders from the canonical run into `shadowDir`, at the same relative paths.
 * What the canonical run does not hold is skipped: `sandboxGaps` decides whether that absence is honest. A run's
 * record log may be held only as its archived .gz (providers/_shared/record-log-file.mjs), and is copied in that form.
 */
export function copySandbox(manifest, runDir, shadowDir) {
  const copyTree = (src, dst) => {
    for (const ent of readdirSync(src, { withFileTypes: true })) {
      const s = join(src, ent.name), d = join(dst, ent.name);
      if (ent.isDirectory()) { mkdirSync(d, { recursive: true }); copyTree(s, d); }
      else if (ent.isFile()) copyFileSync(s, d);
    }
  };
  for (const e of manifest) {
    const src = existsSync(e.path) ? e.path
      : !e.dir && basename(e.path) === RUN_RECORD_LOG_FILE && existsSync(`${e.path}.gz`) ? `${e.path}.gz` : null;
    if (!src) continue;
    const dst = join(shadowDir, src.slice(runDir.length + 1));
    if (e.dir) { mkdirSync(dst, { recursive: true }); copyTree(src, dst); }
    else { mkdirSync(dirname(dst), { recursive: true }); copyFileSync(src, dst); }
  }
}

/** The derivation ids whose output `name`'s sandbox needs, in registry order. */
export function derivationsFor(name, P, opts = {}) {
  const want = new Set(sandboxManifest(name, P, opts).map((e) => e.path));
  return CONTEXT_DERIVATIONS.filter((d) => d.writes(P).some((w) => want.has(w))).map((d) => d.id);
}

// A run's record log is held in either form: plain while the run is live, `.gz` once its archive is compressed
// (providers/_shared/record-log-file.mjs).
const holds = (path, dir) => {
  if (!existsSync(path)) return !dir && basename(path) === RUN_RECORD_LOG_FILE && existsSync(`${path}.gz`);
  if (!dir) return true;
  try { return readdirSync(path).length > 0; } catch { return false; }
};

/**
 * What the sandbox FAILED to reproduce — the replacement for the silent `if (!existsSync(src)) continue`.
 *
 * The canonical run is the arbiter, and that is the point: "the pipeline never produced this" and "the
 * rig lost it" are different facts, and only the second one is a defect. An empty directory counts as
 * missing (a `_records/` that exists and holds nothing serves no record).
 *
 * Returns [] when the sandbox is faithful. Never throws — the caller decides what a gap means.
 */
export function sandboxGaps(manifest, canonicalRunDir, shadowRunDir) {
  const gaps = [];
  for (const e of manifest) {
    const p = String(e.path);   // joined with this machine's separator, so a Windows path has "\\" here
    if (!p.startsWith(canonicalRunDir) || !/[\\/]/.test(p[canonicalRunDir.length] ?? "")) continue;   // not a run-dir artifact
    const rel = e.path.slice(canonicalRunDir.length + 1);
    if (!holds(e.path, e.dir)) continue;                                // the canonical run has no such thing
    if (!holds(join(shadowRunDir, rel), e.dir)) gaps.push({ rel, kind: e.kind, via: e.via ?? null, why: e.why ?? null });
  }
  return gaps;
}

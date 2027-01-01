// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// result-noun-fields.mjs —. Every field whose NAME promises a result, and what its writer knows.
//
// fixed four instances in four modules and named the reason they were one issue: *"every field
// written into `_driver/*.json` or `run.jsonl` whose name is a result noun, checked against what the
// writing site actually knows at that moment."* No such enumeration existed. A failure list is a sample.
//
// ── WHY THIS IS A TABLE AND NOT A LINT ──────────────────────────────────────────────────────────────
//
// The class is *a field whose name promises a result and whose value reports an invocation*. That is a
// property of the WRITING SITE, not of the name — a field called `outcome` carrying an outcome is fine,
// and a field called `settled` carrying a dispatch return is the defect. Only reading the writer tells
// them apart, so the population is SPLIT and classified rather than filtered down to the offenders.
// Both halves are kept, for the reason: a filtered population produces no number, and nobody can see
// what was hidden.
//
// ── THE TWO HALVES ──────────────────────────────────────────────────────────────────────────────────
//
// `atWriteSite` is how many of a pair's sites sit inside a call that actually writes one of those two
// artifact families — `runLog`/`stageLog`/`log`/`appendLine`/`recordSpan`, or `writeFileSync`/
// `atomicWrite` against a `driverDir()` path, or a `P.<key>` or `paths(run).<key>` built with `driverRel()`.
// A pair with zero is REPORTED, never dropped: it is a result noun in a module that writes these artifacts,
// and the reason it is out of scope is a fact worth stating rather than a filter nobody can see.
//
// ── WHAT THIS CANNOT SEE, SO THE NUMBER IS NOT READ AS COVERAGE ─────────────────────────────────────
//
// Fields that reach an artifact by SPREAD from a pure builder. `pipeline.mjs` writes
// `atomicWrite(P.recordCarry, JSON.stringify({ ts, trigger, ...artifact }))`, where `artifact` comes from
// `traceRecordCarry` in `record-carry.mjs`. No object literal at the write site carries those fields, so
// a call-site-scoped scan structurally cannot reach them.
//
// That limit was found by measurement, not by reasoning: extending the scan from
// `writeFileSync(driverDir(…))` to `atomicWrite` — the DOMINANT form in this tree, 59 sites against 19 —
// changed the hit count from 26 to 26. A matching count is not agreement. Closing it means scanning the
// pure builders as a second population, which is a larger job than this issue's criteria.
//
// ── HOW TO ADD A ROW ────────────────────────────────────────────────────────────────────────────────
//
// The guard derives (file, noun, siteCount, atWriteSiteCount) from the tree and fails on any pair this
// table does not carry, and on any pair whose counts moved. A new site in an already-listed file moves
// the count, so it fires too — the count is the thing that makes this more than a file list.
//
// `verdict` is one of:
//   "result"      — the value states what happened. The name is honest.
//   "invocation"  — the value states that something was CALLED. Fix by renaming, or by adding a sibling
//                   that carries the result (the remedy createRepairLedger() in repairs.mjs already uses, keeping
//                   `outcome` for existing readers beside `dispatch` and `verdict`).
//   "out-of-scope" — never reaches `_driver/*.json` or `run.jsonl`; `atWriteSite` is 0.

/** The result nouns this sweep is about — the list, verbatim. */
export const RESULT_NOUNS = Object.freeze(["outcome", "executed", "permanent", "settled", "closed", "recovered", "verified"]);

export const RESULT_NOUN_FIELDS = Object.freeze([
  // ── in scope: written into _driver/*.json or run.jsonl ────────────────────────────────────────────
  { file: "driver/digest-queue.mjs", noun: "recovered", sites: 1, atWriteSite: 1, verdict: "result",
    why: "written on the branch where the post-repair `check()` returned zero violations — a re-measured state, not a call returning" },
  { file: "driver/ladder/form-repair.mjs", noun: "outcome", sites: 1, atWriteSite: 1, verdict: "result",
    why: "the repair verdict the same row tests with `ok: outcome === \"repaired\"`; judged, not dispatched" },
  { file: "driver/ladder/attempt-record.mjs", noun: "settled", sites: 2, atWriteSite: 2, verdict: "result",
    why: "counts read off the coverage/placement unions" },
  { file: "driver/pipeline-knockout.mjs", noun: "recovered", sites: 2, atWriteSite: 1, verdict: "result",
    why: "written after the chunk files were actually removed" },
  { file: "driver/knockout-correction-record.mjs", noun: "outcome", sites: 5, atWriteSite: 0, verdict: "out-of-scope",
    why: "the model's answer to a defect, `changed` or `stands`, and the driver's own reading of a defect beside it, both read back and never returned by a call being logged" },
  { file: "driver/engine/mcp/recording-server.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "out-of-scope",
    why: "a tool schema's description of the field a defect's answer carries" },
  { file: "driver/engine/mcp/concern-server.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "out-of-scope",
    why: "a tool schema's field: a concern's decision, a finding or a set-aside, never what a call returned" },
  { file: "driver/search-coverage.mjs", noun: "executed", sites: 1, atWriteSite: 0, verdict: "result",
    why: "the plan-execution receipt's executed questions, read back by qid to say whether each form was searched" },
  { file: "driver/engine/mcp/own-search.mjs", noun: "outcome", sites: 19, atWriteSite: 0, verdict: "result",
    why: "what became of each dictated search, read from the program's own tool records: a failed, pooled or capped "
      + "record, no record at all, the results it returned and whether each was on the site asked for. A literal the "
      + "record decides, never a call's return. It reaches the run's search-records file inside each record, which a "
      + "call-site scan does not see. A question's outcome is the same kind of fact: what its answer was by those records" },
  { file: "driver/engine/mcp/perplexity-server.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "result",
    why: "a question its run's own AI program answered: the logged outcome is what the answer was by the program's own records (supported, unsupported-cited, no-source, failed, unsearched), never whether a call returned" },
  { file: "driver/pipeline-knockout.mjs", noun: "outcome", sites: 4, atWriteSite: 4, verdict: "result",
    why: "the reviewing pass's own verdict on itself, read at each writing site: `nothing-flagged` when "
      + "the record had no line a reader meets first, `applied` after the rewrite passed the merged gate and was "
      + "written, and the `keep()` forms after the artifact or the gate refused it. Every one is a fact "
      + "about what already happened to the record, never the return of the call being logged" },
  // Read at the writing site: `settled` names WHICH packet a receipt is for, "delivery" or "failure", taken from the run's own
  // packet on disk (`owedPacket`). It is never a call's return read back as a verdict. Moved here from the connector's
  // mark_sent when the settle became one function for every sender.
  { file: "driver/send-settle.mjs", noun: "settled", sites: 3, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/steps/register-sweep.mjs", noun: "closed", sites: 6, atWriteSite: 4, verdict: "result",
    why: "closure counts derived from the landed set (`qids.filter(q => landed.has(q)).length`) and from the receipt" },
  { file: "driver/steps/register-sweep.mjs", noun: "executed", sites: 3, atWriteSite: 3, verdict: "result",
    why: "lengths of the executed set as the join computed it" },
  { file: "driver/register-band-run.mjs", noun: "executed", sites: 1, atWriteSite: 0, verdict: "result",
    why: "lengths of the executed set as the join computed it" },
  { file: "driver/steps/frame-comparison.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "result",
    why: "the frame-reopen sweep hands back what dispatchPlanQids answered for the axis, in process; nothing writes it under this name" },
  { file: "driver/steps/skeptic-and-follow-up.mjs", noun: "outcome", sites: 1, atWriteSite: 1, verdict: "result",
    why: "the escalation recheck logs what dispatchPlanQids answered for the axis, or that the repair budget was spent" },
  { file: "driver/steps/skeptic-and-follow-up.mjs", noun: "recovered", sites: 2, atWriteSite: 2, verdict: "result",
    why: "each sits on the branch reached only after the screen gate read clean again" },
  { file: "driver/steps/register-sweep.mjs", noun: "outcome", sites: 4, atWriteSite: 2, verdict: "result",
    why: "what a fan-in repair's dispatch answered for the axis, logged beside the slices it closed, which are counted apart" },
  { file: "driver/steps/open-run.mjs", noun: "outcome", sites: 3, atWriteSite: 3, verdict: "result",
    why: "the skills-store, profile-store and engine-build receipts, each logging the result its own check returned" },
  { file: "driver/report-assembly.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "result",
    why: "the one member that reported an invocation — taint-rerun's `r.ok ? \"ok\" : …`, which travels on a StageFailure packet — now carries a `cleared` sibling read from the taint, the remedy 10/5 -> 11/6 at the profile-store receipt's `outcome: pr.outcome`. Classified by READING ITS WRITING SITE, which is profiles.mjs and not this file: the value is one of three literals chosen by a situation the resolver decided (`overlay` and `bundled-fallback` are `pass`, `env-arrived-late` is `blocked`), never a call's return read as a verdict. `bundled-fallback` being `pass` is the point of the whole receipt — a legitimate install that nobody was told about is what this row says out loud. 11/6 -> 12/6 at the reviewing lawyer's record, where a read review whose one correction never ran prints its points with `outcome: \"not-checkable\"`: a literal the situation decides (no correction is on record to compare), never a call's return." },
  { file: "driver/stage-dispatch.mjs", noun: "outcome", sites: 2, atWriteSite: 0, verdict: "result",
    why: "the one member that reported an invocation — taint-rerun's `r.ok ? \"ok\" : …`, which travels on a StageFailure packet — now carries a `cleared` sibling read from the taint, the remedy 10/5 -> 11/6 at the profile-store receipt's `outcome: pr.outcome`. Classified by READING ITS WRITING SITE, which is profiles.mjs and not this file: the value is one of three literals chosen by a situation the resolver decided (`overlay` and `bundled-fallback` are `pass`, `env-arrived-late` is `blocked`), never a call's return read as a verdict. `bundled-fallback` being `pass` is the point of the whole receipt — a legitimate install that nobody was told about is what this row says out loud. 11/6 -> 12/6 at the reviewing lawyer's record, where a read review whose one correction never ran prints its points with `outcome: \"not-checkable\"`: a literal the situation decides (no correction is on record to compare), never a call's return." },
  { file: "driver/register-band-run.mjs", noun: "permanent", sites: 1, atWriteSite: 1, verdict: "result",
    why: "`permanent.length` — a count of the classified set" },
  { file: "driver/steps/register-sweep.mjs", noun: "recovered", sites: 3, atWriteSite: 3, verdict: "result",
    why: "each sits on a branch reached only after the gap was cleared; one follows a `throw` that guarantees the ledger exists. "
      + "The two newest record what an engine-side re-issue of a missing meaning search actually brought back, counted off the rows "
      + "in hand at the write site rather than from anything the call promised — an attempt that recovered nothing writes 0, which "
      + "is the fact the disclosure downstream depends on" },
  { file: "driver/delivered-record-run.mjs", noun: "settled", sites: 1, atWriteSite: 0, verdict: "result",
    why: "counts off the union" },
  { file: "driver/register-digest-run.mjs", noun: "settled", sites: 2, atWriteSite: 1, verdict: "result",
    why: "counts off the union" },
  { file: "driver/steps/overview-and-cards.mjs", noun: "settled", sites: 2, atWriteSite: 2, verdict: "result",
    why: "counts off the doubt ledger" },
  { file: "driver/steps/returned-decisions.mjs", noun: "settled", sites: 7, atWriteSite: 1, verdict: "result",
    why: "the end the correction of returned decisions reached, read off the judged record (`end === \"settled\"`), never a call returning" },
  { file: "driver/run-attachments.mjs", noun: "verified", sites: 1, atWriteSite: 1, verdict: "result",
    why: "a measured state rather than a call returning. The house-element ownership row's `verified: receipt.verified`, which the verifier sets only where a returned register record matched the client's own name AND was live AND carried an instructed class; the lookup CALL returning is a separate field on the same receipt (`reason`), and an unanswered lookup writes this false" },
  { file: "driver/steps/verdict-gate.mjs", noun: "verified", sites: 3, atWriteSite: 1, verdict: "result",
    why: "a measured state rather than a call returning. `rows.filter(r => r.verified).length`, where each row's flag is `srRecords.has(senior.uri)` — a lookup, not a call" },
  { file: "driver/repairs.mjs", noun: "closed", sites: 2, atWriteSite: 1, verdict: "result",
    why: "`effect.closed`, measured against `effect.asked`" },
  { file: "driver/repairs.mjs", noun: "outcome", sites: 1, atWriteSite: 1, verdict: "result",
    why: "#960 already remediated this one and left `outcome` in place beside `dispatch` and `verdict`, so archived rows keep parsing — the sibling remedy this table names" },

  // ── out of scope: a result noun in a module that writes these artifacts, but not at a write site ───
  { file: "driver/ask-ledger.mjs", noun: "executed", sites: 2, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/commonlaw-carry.mjs", noun: "executed", sites: 2, atWriteSite: 0, verdict: "out-of-scope" },
  // added a third: the `packaged` branch of classifyEngineCheckout. Read at the
  // writing site like the other two — it is a returned CLASSIFICATION of a checkout, not a field named
  // for a result whose value is what a call returned, so the verdict is unchanged.
  { file: "driver/engine-build.mjs", noun: "outcome", sites: 3, atWriteSite: 0, verdict: "out-of-scope" },
  // Read at the writing site: the third is the reply when every proposal was the house element the
  // compile set aside — `executed: false` because nothing ran, the same statement as the error reply.
  { file: "driver/engine/mcp/supplemental.mjs", noun: "executed", sites: 3, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/outbox-backoff.mjs", noun: "outcome", sites: 5, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/portal-service.mjs", noun: "outcome", sites: 2, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/remedy-accounting.mjs", noun: "executed", sites: 1, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/runner.mjs", noun: "recovered", sites: 1, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/skills-store-provenance.mjs", noun: "outcome", sites: 6, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/stage-freshness.mjs", noun: "settled", sites: 1, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "driver/status-snapshot.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "mcp-server/lib/events.mjs", noun: "recovered", sites: 1, atWriteSite: 0, verdict: "out-of-scope" },
  // Read at the writing site, as this table requires. All three sites are in `knockoutSearches`, a
  // READ-ONLY projection that composes the rows `list_searches` answers with: it opens no artifact and
  // writes nothing, so nothing here can reach `_driver/*.json` or `run.jsonl`. Each value is a literal
  // chosen from the run's own stored record — "found" or "no-hit" from whether the mark has findings,
  // and "recorded" for a register term whose stored row says it did NOT answer. None is a call's return
  // read back as a verdict, which is the defect this table exists to find.
  { file: "mcp-server/lib/knockout.mjs", noun: "outcome", sites: 3, atWriteSite: 0, verdict: "out-of-scope" },
  // A watch notice's settle, and an administrator's delivery test settled the same way: what the delivery service
  // reports happened to the send, written to the notice's receipt or the test's record under the workspace's watching
  // folder, never to a run's records. The second site in ops.mjs and the third in server.mjs are the same report given
  // per channel (`outcomes`): the input schema's item, and each item read as given, defaulting to a send as the single
  // form does. Neither is a call's return read back as a verdict.
  { file: "mcp-server/lib/ops.mjs", noun: "outcome", sites: 2, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "mcp-server/server.mjs", noun: "outcome", sites: 3, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "scripts/backfill-started-at.mjs", noun: "outcome", sites: 5, atWriteSite: 0, verdict: "out-of-scope" },
  { file: "scripts/e2e.mjs", noun: "outcome", sites: 1, atWriteSite: 0, verdict: "out-of-scope" },
]);

/** The verdicts a row may carry. A row outside this set is a typo, not a classification. */
export const VERDICTS = Object.freeze(["result", "invocation", "out-of-scope"]);

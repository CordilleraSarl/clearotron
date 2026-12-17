#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Standalone MCP server wrapping the perplexity CORE so a `claude -p` process can call
// perplexity_research off-gateway. Replicates the plugin index handler VERBATIM (deterministic grid mode
// + normal/sandbox research). Auth = PERPLEXITY_API_KEY. The grid mode writes the ledger to
// spec.output_path itself (never round-trips the grid through the model's bounded turn output).
import { existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname, basename } from "node:path";
import { driverDir, paths, readJson } from "../../run-record.mjs";   //
import { underStudioSegment } from "../../../shared/path-seps.mjs";   // Windows builds the path with "\"
import { serve } from "./stdio-server.mjs";
import { answerBudget, quotedBytes } from "../../../shared/answer-parts.mjs";
import {
  isKnownPreset, questionPresetFor, buildRequestBody, callAgentAPI, formatResponse, formatSandboxResponse,
  validateGridSpec, buildGridProgramTask, captureGridFromResponse, requiredLedgerRefusal,
  reconcileGridLedger, findUnrecordedConnotationQueries, candidatesForJudgment, candidateParts, rawResultItems, withoutProviderCharge,
} from "../../../providers/perplexity/src/core.js";
// — the seat's meaning-receipt obligations, told here because this is the first instant they exist.
// The SAME function the validator judges with (driver/connotation-search.mjs); see its doc block for why
// there is exactly one of it. Never re-derive any of this locally.
import { parsePrRiskResults, connotationObligations, renderConnotationObligations, obligationRows } from "../../connotation-search.mjs";
// — the form the seat fills in, built from those same obligations. The UNION, not the empty builder:
// see the write below for what an empty one cost.
// — `record_dispositions` LEFT THIS SERVER, and the reason is a grant rather than a tidy-up: it
// rode this shared key, `allowedToolsFor` enumerates every tool on every entry, and four stages held the
// key while one lane's doctrine ever ordered the tool. It is `dispositions-server.mjs` now, on its own
// key granted to the common-law lane alone; that file carries the whole argument.
// What stays is the GRID path's own need — the obligations sidecar written beside the grid's ledger.
import { obligationsSidecarPath } from "../../disposition-tool.mjs";
import { writeGridProvenance } from "./grid-provenance.mjs";
import { recordServedPage } from "../../grid-pages.mjs";   // — which candidates this tool handed the reviewer, page by page   // — what served the grid, beside the ledger
import { ownSearchOn } from "./own-search-setting.mjs";   // a run whose dictated searches are its own AI program's
import { askTheDriver } from "./own-question-channel.mjs";   // — and whose questions the driver answers with its own engine
import { insideRun } from "../../../shared/inside-run.mjs";   // a path a tool is handed is served only inside this run
import { keepResearchAnswer, isResearchAnswer, replayAnswersFrom, researchReplayOn, savedResearchAnswer, researchRequestKey, heldAnswerToRequest } from "../../research-answers.mjs";   // each answer's text, kept for a later attempt of its stage, which is answered from it; a replay answers from them

const API_KEY = process.env.PERPLEXITY_API_KEY || "";

// ── — THE FREE-FORM CALL IS THE ONE NOTHING RECORDS ─────────────────────────────────────────────
//
// This server has two paths and only one of them was auditable. The GRID path writes its ledger to
// `spec.output_path` itself — machine receipts, saved verbatim, and reconciled against the dictated
// cells before the driver accepts them. The FREE-FORM path returns through formatResponse into the
// model's turn and touched no run-dir file at all, while `_driver/tool-calls.jsonl` records only
// `server / tool / axis / seq` — that a call happened, and nothing about it.
//
// So the driver could prove a lookup occurred and could not show what was asked or what came back. A
// seat's `**Use-check source:** <result URL>` line is retyped out of exactly that turn result, and
// nothing could distinguish a URL the tool returned from one composed around it.
//
// THE LOG IS NOT DISTRUST. It makes the seat's account CHECKABLE, which is what lets a later round
// trust it cheaply instead of re-deriving it. Emit-at-source, the same doctrine as the rest of the
// week: the fact exists at the moment of the call and is written then.
//
// THE RUN DIR ARRIVES UNDER A BAND-SHAPED NAME, and that is historical rather than wrong:
// gather-config's `serverEnv` builds ONE env object and hands it to EVERY local server, so
// CLEAROTRON_BAND_RUN_DIR has always been this process's run dir too — it was simply never read here.
// Reading the existing variable is deliberate: minting a second name for one fact is the defect this
// codebase spent 2026-08-14 removing.
const RUN_DIR = process.env.CLEAROTRON_BAND_RUN_DIR || "";
const SESSION = process.env.CLEAROTRON_GATHER_SESSION_KEY || "";
const AGENT = process.env.CLEAROTRON_GATHER_AGENT || "";

// WHAT IS LOGGED, AND WHAT IS DELIBERATELY NOT. The task text, the resolved preset and the flags that
// change what was searched — the answer to "what was asked". The response BODY is never written: it can
// run to tens of KB, it is the client's matter content, and the question this log exists to answer is
// answered by its SHAPE (ok, bytes, how many citations came back). The API key is never in `params` and
// never touches this file. An answer's text is kept apart, in the run folder, for a later attempt of the same stage
// to be handed (research-answers.mjs), and never in this log.
function logCall(tool, args, result) {
  if (!RUN_DIR) return;
  try {
    const p = paths(RUN_DIR).readingLog;
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify({
      ts: new Date().toISOString(), tool, args, ...result,
      ...(SESSION ? { session: SESSION } : {}), ...(AGENT ? { agent: AGENT } : {}),
    }) + "\n");
  } catch { /* best-effort — a log failure must never break a lookup (band-server.mjs's rule) */ }
}

// THE TIER THIS RUN'S QUESTIONS GO OUT ON, pinned by its product (search-policy.mjs PRODUCT_POLICIES,
// ruled 2026-09-25) and frozen in the run's own policy, read once from the run folder this process already
// serves. Every question is sent on it, whatever depth the question names. A run frozen before the rule
// names none, and the question's own depth, or the task's shape, decides as it always did. Grids are not
// questions: they run on their own tier, and their lever is the results each cell keeps.
const PINNED_QUESTION_PRESET = (() => {
  if (!RUN_DIR) return null;
  try {
    const p = readJson(paths(RUN_DIR).searchPolicy)?.web?.questionPreset;
    return typeof p === "string" && isKnownPreset(p) ? p : null;
  } catch { return null; }
})();

// WHAT CAME BACK, KEPT IN THE RUN: one file a call, under `_driver/web-results/`. The log above records what
// was asked and the answer's shape; this keeps the searches the provider ran and the pages it was handed,
// which the formatted answer drops. Without them a run cannot say whether a page was never retrieved or was
// retrieved and left out. They are the matter's own content, so they are written to the run folder and
// nowhere else. Best-effort like the log: a failed write never fails a lookup.
let rawSeq = 0;
function keepRaw(kind, asked, data) {
  if (!RUN_DIR) return;
  const items = rawResultItems(data);
  if (!items.length) return;
  try {
    const p = driverDir(RUN_DIR, "web-results", `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}-${++rawSeq}.json`);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify({
      tool: "perplexity_research", kind, ...asked,
      ...(SESSION ? { session: SESSION } : {}), ...(AGENT ? { agent: AGENT } : {}), items,
    }, null, 1) + "\n");
  } catch { /* best-effort */ }
}

/** How many sources the answer carried, when the shape says so. Never the sources themselves. */
const citationCount = (data) => {
  const c = data?.citations ?? data?.search_results ?? data?.sources;
  return Array.isArray(c) ? c.length : null;
};

// ── — THE GRID IS A FACT OF THE RUN, NOT OF THE ATTEMPT ────────────────────────────────────────
// A cold retry of common-law-half re-calls this tool, and until now that re-ran the whole paid grid: the
// terminal production run of 2026-08-06 dispatched this stage ten times. The sweep's result cannot change
// between attempts of the same run — the spec is byte-identical, the ledger is on disk — so a retry that
// pays for it again buys nothing and delays convergence by minutes per attempt.
//
// THE GUARD IS COMPLETENESS, NOT MERE EXISTENCE, because a half-written ledger short-circuited into a
// "recorded" answer is a coverage hole that reads as a pass. Every dictated (term × platform) cell must be
// accounted and every dictated connotation query must carry a receipt, judged by the SAME two functions
// the driver's own gates use — reconcileGridLedger and findUnrecordedConnotationQueries. Anything less
// falls through and the grid runs, exactly as before.
function recordedLedgerFor(spec) {
  if (!existsSync(spec.output_path)) return null;
  let raw;
  try { raw = readFileSync(spec.output_path, "utf8"); } catch { return null; }
  let rec;
  try { rec = reconcileGridLedger(raw, spec); } catch { return null; }   // unparseable ⇒ re-run it
  if (rec.missing.length) return null;                                    // a cell never ran ⇒ re-run it
  if (findUnrecordedConnotationQueries(spec, rec.ledger).missing.length) return null;
  return rec;
}

// The obligations block and the obligations sidecar — everything the seat is told and given at
// the moment its obligations first exist. (The seat-facing FORM this comment used to promise died with
// the form path; rulings ride `record_dispositions`.) Best-effort as a whole (see the caller): the ledger is already
// on disk by the time this runs and the grid cost real money, so a fault here degrades the seat to
// learning by refusal and must never turn a completed grid into an error.
// The length of the obligations block part 1 carries, computed without writing anything, so a later
// part splits the ledger exactly as part 1 did. Nothing to reserve when the render cannot be made.
function obligationsReserve(spec, ledgerJson) {
  try {
    const owed = renderConnotationObligations(connotationObligations(parsePrRiskResults(ledgerJson)),
      { ledgerPath: spec.output_path, dispositionsPath: spec.connotation?.dispositions_path ?? null });
    return owed ? owed.length + 2 : 0;
  } catch { return 0; }
}

function tellObligations(spec, ledgerJson) {
  const ob = connotationObligations(parsePrRiskResults(ledgerJson));
  // — the path is the DRIVER'S, taken from the spec it wrote (splitGridSpec dictates it). Never
  // derived here: the validator reads the same file, and two derivations of one filename is the drift
  // cost weeks.
  const dispositionsPath = spec.connotation?.dispositions_path ?? null;
  const owed = renderConnotationObligations(ob, { ledgerPath: spec.output_path, dispositionsPath });
  // — THE ORDER IS RECORDED AT THE INSTANT THE PAGE IS WRITTEN, and it is the whole reason a
  // position is a safe address. `renderConnotationObligations` numbers off `obligationRows(ob)`; this is
  // the same call on the same object, so what lands here IS the numbering the seat can see. The tool
  // resolves the seat's numbers against this list rather than re-deriving one, because the obligation set
  // is re-derived every call against a ledger that can grow mid-turn — and a row inserted into the middle
  // of a fresh derivation would slide the page the seat is holding out from under it, silently.
  const rowsTold = obligationRows(ob).map((r) => r.row_id);
  writeFileSync(
    obligationsSidecarPath(spec.output_path),
    JSON.stringify({
      _provenance: `what the seat was TOLD it owed, computed by connotationObligations() from ${basename(spec.output_path)} at the moment the grid tool returned — the same calculation the validator judges with`,
      floor: ob.floor,
      queriesOwed: ob.queries.map((e) => e.query),
      rowsTold,
      recurrent: ob.recurrent.map(({ result, owners, reasons }) => ({
        result: String(result.url || result.title || "").trim(),
        queries: owners.map((o) => o.query),
        reasons,
      })),
      toldBytes: owed.length,
    }, null, 2) + "\n",
  );
  // B — NO SEAT-FACING FORM IS WRITTEN, ANY MORE, BY ANYONE. The -era write-back that lived here
  // (a union of the seat's file bytes into a rebuilt seat-facing form, plus the whose-bytes referee)
  // died with the form path: the seat records rulings only through `record_dispositions`, the
  // accumulator in `_driver/` is the one copy and the tool is its writer mid-turn. What the seat needs
  // at this moment — the obligations, the candidates, the positions and the recording route — is all in
  // `owed` above, told in-turn.
  return owed;
}



// ── A GRID'S CANDIDATES, SERVED UNDER THE ENGINE'S CAP ON ONE TOOL RESULT ──────────────────────────
// The engine errors a tool result past MAX_MCP_OUTPUT_TOKENS (25,000 tokens, about 100KB, by default),
// and a grid's candidates grow with its results per cell. So they are served in parts, split between
// cells, as band_shape serves an oversize shape, with the same part size. A later part is read from the
// saved ledger: nothing is searched again.
// Smaller when this server was given an answer size (codex cuts the middle out of a longer read;
// shared/answer-parts.mjs): three quarters of it, which leaves room for the rest of the reply and for the
// quotes and line breaks a printout adds, so a part of the grid is never split again on its way to the model.
const GRID_PART_CHARS = answerBudget() ? Math.min(70000, Math.floor(answerBudget() * 0.75)) : 70000;

// `reserve` is what part 1's reply also carries (the meaning obligations): part 1 is that much smaller,
// and every call passes the same reserve for the same ledger, so every call splits it the same way.
// What a grid answer says about the cells it does not list (design, 2026-11-24, word for word).
const LEDGER_HOLDS_EVERY_CELL = "The ledger records each requested cell as a result or a gap. Read it for completed searches with no hits "
  + "and for gaps. The list below contains only cells with candidates.";

// EVERY PAGE RETURNED IS RECORDED, cell by cell, as it is returned (grid-pages.mjs): the record is what the
// validator credits, because nothing else shows which candidates reached the reviewer. `ledgerPath` is the
// spec's output_path, beside which the run keeps the record.
// `page`, when given, is filled with the page this reply carries, for `served` to record once the whole reply is built.
function judgeBlock(cands, part, gridSpecPath, reserve = 0, page = null) {
  if (!cands.length) return "\n\nNo candidates to review.";
  const parts = candidateParts(cands, GRID_PART_CHARS, Math.max(GRID_PART_CHARS - reserve, 10000));
  const hold = (p) => { if (page) Object.assign(page, { part: p, total: parts.length, cells: parts[p - 1], layout: parts }); };
  if (parts.length === 1) { hold(1); return `\n\nCandidates from ${cands.length} cells, the whole result:\n` + JSON.stringify(cands, null, 2); }
  const total = parts.length;
  const p = Math.min(Math.max(1, Math.floor(Number(part)) || 1), total);
  hold(p);
  const head = `[perplexity_research part ${p}/${total} — these candidates exceed one tool response, so they are served in ${total} parts`
    + ` split between cells (every cell is intact). The candidates are COMPLETE only once ALL ${total} parts are read — never judge from a partial list.]`;
  const tail = p < total
    ? `[end of part ${p}/${total} — call perplexity_research again with {"grid_spec_path": ${JSON.stringify(gridSpecPath)}, "part": ${p + 1}} for the next part]`
    : `[end of part ${total}/${total} — the candidates are complete once parts 1..${total} are all read]`;
  return `\n\n${head}\nCandidates from ${parts[p - 1].length} cells on this page, of ${cands.length} cells in the whole result:\n`
    + JSON.stringify(parts[p - 1], null, 2) + `\n${tail}`;
}

// The page a reply carries, recorded with the whole reply's size against the answer size this server was given (none on
// an engine that is given none), and the reply returned unchanged.
function served(ledgerPath, page, reply) {
  if (page?.part) recordServedPage({ ledgerPath, ...page, session: SESSION || null, agent: AGENT || null,
    bytes: quotedBytes(reply), cut: answerBudget() || null });
  return reply;
}

async function research(params, { preparing = false } = {}) {
  // A REPLAY SENDS NOTHING OUT, so it is answered before the key is asked for: an offline replay needs none.
  if (researchReplayOn(RUN_DIR)) return replayResearch(params);
  // A REFUSED QUESTION IS LOGGED as a failed one is. It left no line, so the run's record could not tell a question
  // refused for want of a credential from one never asked, and a writer whose every question was refused wrote
  // "no result" with nothing in the log to say otherwise. The reason names the refusal, never the key.
  // A RUN WHOSE SEARCHES ARE ITS OWN AI PROGRAM'S (engine/mcp/own-search.mjs) needs no key: the driver has prepared its
  // grid's ledger, which is served below as recorded, and answers its questions with the run's own engine.
  const ownSearch = ownSearchOn(RUN_DIR);
  if (!API_KEY) {
    if (!ownSearch) {
      logCall("perplexity_research", { task: params?.task ?? "", ...(params?.grid_spec_path ? { grid: true } : {}) },
        { ok: false, error: "refused: no research credential" });
      return "ERROR: PERPLEXITY_API_KEY not set — marketplace research unavailable.";
    }
  }
  // THE STEP CHOOSES THE QUESTION AND ITS SEARCH CONTROLS, NEVER THE TIER, THE MODEL OR AN OUTPUT SCHEMA: the run's frozen
  // settings decide those. A depth, model or schema a step still sends (an older call shape) is read and ignored.
  const { task, allow_fetch = false, domain_filter, enable_sandbox = false, grid_spec_path, part } = params;
  const depth = null, modelOverride = null;
  // A LATER PAGE IS A PAGE OF A GRID: it names the grid it pages, or it is no request at all.
  if (!grid_spec_path && Number(part) > 1)
    return "ERROR: a later page takes the same `grid_spec_path` as the first page, with `part`.";

  // ── Deterministic grid mode: the caller dictates the cells; the tool runs + captures them. ──
  if (grid_spec_path) {
    // THIS RUN'S SPEC, WRITING THIS RUN'S LEDGER: a spec, or a ledger it names, in another run's folder is never served.
    if (RUN_DIR && !insideRun(RUN_DIR, grid_spec_path))
      return "ERROR: grid_spec_path is outside this run's folder. The driver writes the spec inside the run; use the path it gave you.";
    let spec;
    try { spec = validateGridSpec(readJson(grid_spec_path)); }
    catch (err) { return `ERROR: grid_spec_path unreadable/invalid (${err.message}). The driver writes this file; do not hand-author it.`; }
    if (RUN_DIR && !insideRun(RUN_DIR, spec.output_path))
      return requiredLedgerRefusal("ERROR: the grid spec's output_path is outside this run's folder. The driver writes the spec inside the run; use the path it gave you.", { spec, gridSpecPath: grid_spec_path });
    if (!underStudioSegment(spec.output_path))   // either spelling: an install keeps the studio segment it has
      return requiredLedgerRefusal(`ERROR: grid spec.output_path must be within a studio/clearance-search run dir; got ${spec.output_path}`, { spec, gridSpecPath: grid_spec_path });
    // — already recorded and complete? Answer from the ledger; do not buy the grid twice. This is also
    // where a later part is read: a saved ledger always passes, because its cells and meaning queries
    // are accounted as rows or as honest gaps when it is written.
    const already = recordedLedgerFor(spec);
    if (already) {
      const ledgerJson = JSON.stringify(already.ledger, null, 2);
      const cands = candidatesForJudgment(already.ledger);
      // A later part is part 1's answer read on: the obligations and the provenance record stay with
      // part 1, and the split reserves the same room for them, so every call cuts the same parts.
      if (Number(part) > 1) {
        const page = {};
        return served(spec.output_path, page, judgeBlock(cands, part, grid_spec_path, obligationsReserve(spec, ledgerJson), page).trimStart());
      }
      let owed = "";
      try { owed = tellObligations(spec, ledgerJson); } catch { /* best-effort — see tellObligations */ }
      // A grid this run's own program searched keeps the record its search wrote beside it: this service bought
      // nothing for it, and a record naming this service would say a search ran somewhere it never did.
      if (!ownSearch) writeGridProvenance(spec, { ran: false, present: already.present, requested: already.requested, model: modelOverride });
      const page = {};
      return served(spec.output_path, page, `Grid ALREADY RECORDED for this spec (${already.present}/${already.requested} cells present) at ${spec.output_path} — every dictated cell is accounted and every dictated meaning query carries a receipt, so it was NOT run again. The sweep is a fact of this run, not of this attempt.\n` +
        `Do NOT write the grid ledger yourself — it is already saved. ${LEDGER_HOLDS_EVERY_CELL}` +
        judgeBlock(cands, 1, grid_spec_path, owed ? owed.length + 2 : 0, page) +
        (owed ? `\n\n${owed}` : ""));
    }
    // A LATER PAGE ONLY READS THE SAVED RESULT. With none saved there is no page to serve, and the request never
    // becomes a new search: that is the first page's call, made with the path alone.
    if (Number(part) > 1)
      return requiredLedgerRefusal(`ERROR: page ${Math.floor(Number(part))} of this grid cannot be served: no saved result was found at ${spec.output_path}. Call perplexity_research with grid_spec_path alone for the first page.`, { spec, gridSpecPath: grid_spec_path });
    // A GRID THIS RUN'S OWN PROGRAM SEARCHES IS NEVER SENT HERE. The driver prepares it before the stage; one it did not
    // prepare, a repair's supplementary grid among them, is handed to the driver to prepare now
    // (engine/mcp/own-question-channel.mjs) and served as recorded once it is. One still not prepared is refused, and
    // nothing is sent, so a run keeps one search service.
    if (ownSearch) {
      const prepared = preparing ? null : await askTheDriver(RUN_DIR, { grid: grid_spec_path }, { session: SESSION || null, agent: AGENT || null });
      if (prepared?.ok && recordedLedgerFor(spec)) return research(params, { preparing: true });
      return requiredLedgerRefusal(`ERROR: this run's searches are run by its own AI program, and the driver has not prepared the grid at ${spec.output_path}${prepared?.cause ? ` (${prepared.cause})` : ""}, so nothing was searched and nothing was sent elsewhere. Do not retry the call.`, { spec, gridSpecPath: grid_spec_path });
    }
    const gridTask = buildGridProgramTask(spec);
    try {
      const data = await callAgentAPI(API_KEY, buildRequestBody({ task: gridTask, preset: "pro-search", modelOverride, enableSandbox: true }));
      keepRaw("grid", { output_path: spec.output_path }, data);
      const cap = captureGridFromResponse(data, spec);
      if (!cap.ok) return requiredLedgerRefusal(`ERROR: grid run failed — ${cap.error}.${cap.stderrTail ? ` stderr: ${cap.stderrTail}` : ""} Retry the call.`, { spec, gridSpecPath: grid_spec_path });
      mkdirSync(dirname(spec.output_path), { recursive: true });
      writeFileSync(spec.output_path, cap.ledgerJson + "\n");
      writeGridProvenance(spec, { ran: true, present: cap.present, requested: cap.requested, model: modelOverride });
      const note = cap.missing.length ? ` ${cap.missing.length} cell(s) the program did not return were recorded as honest gaps (coverage-limited).` : "";
      const page = {};
      const judge = judgeBlock(cap.candidates, 1, grid_spec_path, obligationsReserve(spec, cap.ledgerJson), page);
      // The meaning-receipt obligations, from the ledger THIS call just wrote. Empty string when the seat
      // owns no meaning queries (half a always) — nothing is appended then.
      //
      // BEST-EFFORT, NEVER FATAL. The ledger is already on disk at this point; the grid cost real money and
      // real minutes. A fault in composing an advisory block must never turn that into "ERROR: grid research
      // failed", which would send the model back to re-run the whole grid. The gate still judges the same
      // obligations either way — the model would simply be learning them the old way, by refusal.
      //
      // AND IT IS RECORDED. Nothing in a run dir captures a tool RESULT — dispatch text is saved per
      // attempt, the model's turn is not — so without this the record cannot say what the seat was told,
      // and a round that improves cannot attribute the improvement to having been told. That is the
      // attribution the charter asks for: one run, one commit, and which change moved the result.
      // Written beside the ledger it was computed from, so no run-dir layout is inferred.
      let owed = "";
      try { owed = tellObligations(spec, cap.ledgerJson); } catch { /* best-effort, all of them: never cost a completed grid */ }
      return served(spec.output_path, page, `Grid complete. The tool wrote the verbatim grid ledger (${cap.present}/${cap.requested} cells present) to ${spec.output_path}.${note}\n` +
        `Do NOT write the grid ledger yourself — it is already saved. ${LEDGER_HOLDS_EVERY_CELL}` +
        judge + (owed ? `\n\n${owed}` : ""));
    } catch (err) { return requiredLedgerRefusal(`ERROR: grid research failed — ${err.message}${err?.cause ? ` (${err.cause.code || err.cause.name || err.cause})` : ""}`, { spec, gridSpecPath: grid_spec_path }); }
  }

  if (!task || task.trim().length === 0) {
    logCall("perplexity_research", { task: "", depth: null }, { ok: false, error: "empty task" });
    return "ERROR: `task` is required for research. A grid call needs only `grid_spec_path`.";
  }
  if (ownSearch) return askOwnSearch(task);
  const preset = questionPresetFor({ pinned: PINNED_QUESTION_PRESET, depth, task });
  // The resolved preset, not the requested one: `depth` is often absent and detectPreset decides, so
  // logging the request would record a null where the fact is what actually ran. `pinned` says the run's
  // setting decided it rather than the question.
  const asked = { task, depth: depth ?? null, preset, ...(PINNED_QUESTION_PRESET ? { pinned: true } : {}), allow_fetch, enable_sandbox,
    ...(domain_filter ? { domain_filter } : {}), ...(modelOverride ? { model: modelOverride } : {}) };
  const body = buildRequestBody({ task, preset, allowFetch: allow_fetch, domainFilter: domain_filter, modelOverride, enableSandbox: enable_sandbox });
  // A QUESTION THIS STAGE ALREADY GOT AN ANSWER TO IS NOT SENT AGAIN (research-answers.mjs): the same request, from
  // this stage or a retry of it, answered by what the run kept. It is logged as a lookup is, marked as reused, so the
  // run's record says which questions were paid for on this pass.
  const request = researchRequestKey(body);
  const held = heldAnswerToRequest(RUN_DIR, SESSION, request);
  if (held) {
    logCall("perplexity_research", asked, { ok: true, bytes: held.text.length, reused: true });
    return withoutProviderCharge(held.text);
  }
  try {
    const data = await callAgentAPI(API_KEY, body);
    keepRaw("question", { task, preset }, data);
    const text = enable_sandbox ? formatSandboxResponse(data, preset) : formatResponse(data, preset);
    // A REPLY THE FORMATTER COULD NOT READ IS NO ANSWER, and is logged as a failure: it was logged as answered, beside
    // completed searches, though it is not kept and is asked again (research-answers.mjs).
    logCall("perplexity_research", asked, isResearchAnswer(text)
      ? { ok: true, bytes: String(text ?? "").length, citations: citationCount(data) }
      : { ok: false, error: String(text ?? "").slice(0, 200) });
    keepResearchAnswer(RUN_DIR, { session: SESSION, agent: AGENT, task, preset, request, text });
    return text;
  } catch (err) {
    // A FAILED LOOKUP IS LOGGED TOO, and that is the half that matters most: without it, "the search
    // ran and found nothing" and "the search errored" leave the same trace, which is the exact
    // ambiguity this whole issue is about.
    logCall("perplexity_research", asked, { ok: false, error: String(err?.message ?? err).slice(0, 200) });
    return `ERROR: Research failed — ${err.message}${err?.cause ? ` (${err.cause.code || err.cause.name || err.cause})` : ""}`;
  }
}

// ── A QUESTION ON A RUN WHOSE SEARCHES ARE ITS OWN AI PROGRAM'S ──────────────────────────────────────────
//
// Answered by the driver with a session of the run's engine (engine/mcp/own-question-channel.mjs): this server holds
// none of the engine's settings, so it hands the question over and waits. A question this stage already got an answer
// to is not asked again. Every call is logged as a lookup is, naming the service that answered, so the run's record
// says who searched; one with no answer is logged as failed, with why, and the stage is told it did not complete.
async function askOwnSearch(task) {
  const request = researchRequestKey({ service: "own", task });
  const held = heldAnswerToRequest(RUN_DIR, SESSION, request);
  if (held) {
    logCall("perplexity_research", { task, service: "own" }, { ok: true, bytes: held.text.length, reused: true, service: "own" });
    return held.text;
  }
  const a = await askTheDriver(RUN_DIR, task, { session: SESSION || null, agent: AGENT || null });
  const service = typeof a?.service === "string" ? a.service : "own";
  // AN ANSWER IS ONLY ONE ITS PROGRAM'S SEARCHES SUPPORT (engine/mcp/own-search.mjs, questionAnswer): its text holds only
  // the addresses those searches returned, and one that cites none of them is not an answer. Each call's outcome is logged.
  const outcome = typeof a?.outcome === "string" ? { outcome: a.outcome } : {};
  if (!a?.ok || !isResearchAnswer(a.text)) {
    const cause = String(a?.cause ?? "own search gave no answer").slice(0, 200);
    logCall("perplexity_research", { task, service: "own" }, { ok: false, error: cause, service, ...outcome });
    return `ERROR: Research failed — ${cause}`;
  }
  logCall("perplexity_research", { task, service: "own" }, { ok: true, bytes: a.text.length, service, ...outcome,
    ...(a.model ? { model: a.model } : {}), sources: Array.isArray(a.sources) ? a.sources.length : 0 });
  keepResearchAnswer(RUN_DIR, { session: SESSION, agent: AGENT, task, preset: null, request, text: a.text });
  return a.text;
}

// ── A REPLAY: THE RUN'S OWN ANSWER, OR NOTHING ─────────────────────────────────────────────────────────
//
// In the experiment sandbox under `--research replay` (research-answers.mjs), a question the run already asked
// gets the answer the run got, and any other question, a grid among them, is refused: nothing goes out to the
// research service. Both are logged as a lookup is, marked as a replay, so the arm's reading log says which. The answers
// are read from the copy the marker names, outside the arm's folder, where the stage's own commands cannot reach them.
function replayResearch(params) {
  const { task, grid_spec_path } = params ?? {};
  if (grid_spec_path) {
    logCall("perplexity_research", { task: task ?? "", grid: true, replay: true }, { ok: false, error: "replay: grid not replayed" });
    return "ERROR: replay — this replays the run's saved research answers and runs no grid; nothing was sent to the research service.";
  }
  const from = replayAnswersFrom(RUN_DIR);
  const saved = savedResearchAnswer(from, task);
  if (!saved) {
    logCall("perplexity_research", { task: task ?? "", replay: true }, { ok: false, error: from ? "replay: no saved answer" : "replay: the marker names no answers file" });
    return "ERROR: replay — the run asked no question worded exactly like this one, so there is no saved answer to give; nothing was sent to the research service.";
  }
  logCall("perplexity_research", { task, replay: true }, { ok: true, bytes: saved.text.length, replayed: true });
  return withoutProviderCharge(saved.text);
}

serve({
  name: "perplexity", version: "0.1.0",
  tools: [{
    name: "perplexity_research",
    // On a run whose search sets the tier, the tool says so and offers no depth: a depth the model chose
    // would be ignored, and a parameter that is ignored is one the model spends a thought on for nothing. It names no
    // service: the order's own selection answers (design's words, 2026-11-27), which on own search is the run's AI program.
    description: PINNED_QUESTION_PRESET
      ? "Research this question using the web research service selected for this order, at the depth this search is set to. Return the answer and its sources. For deterministic marketplace grids, pass `grid_spec_path` (absolute, the driver writes it) — the tool runs every (term × platform) cell and saves the verbatim ledger to the spec's output_path; you get back only candidates needing judgment (never write the grid yourself)."
      : "Research this question using the web research service selected for this order. Return the answer and its sources. For deterministic marketplace grids, pass `grid_spec_path` (absolute, the driver writes it) — the tool runs every (term × platform) cell and saves the verbatim ledger to the spec's output_path; you get back only candidates needing judgment (never write the grid yourself).",
    // NO FIELD IS REQUIRED BY THE SCHEMA: a grid's first page takes `grid_spec_path`, a later page that and `part`, and
    // research a nonblank `task`. The handler checks the route before anything is sent.
    inputSchema: { type: "object", properties: {
      task: { type: "string", description: "Sanitized research query (~200 tokens max). Not used with grid_spec_path." },
      allow_fetch: { type: "boolean", default: false },
      domain_filter: { type: "array", items: { type: "string" }, description: "Restrict/exclude domains (max 20), e.g. ['nature.com','-reddit.com']." },
      enable_sandbox: { type: "boolean", default: false, description: "Search-as-code mode." },
      grid_spec_path: { type: "string", description: "Absolute path to the driver-written grid spec (implies enable_sandbox)." },
      part: { type: "number", description: "1-based part number when a grid's candidates are served in parts (default 1)" },
    } },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    handler: research,
  }],
});

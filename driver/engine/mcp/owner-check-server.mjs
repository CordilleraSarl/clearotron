#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// owner-check-server.mjs — THE ONE DECISION'S OWNER CHECK: one question about one owner's trade, asked in the owner
// check's own words, its answer returned in the same turn and recorded where the writer and the review read it.
//
// The decision names the owner, and the register records it names with it (decision-owner-checks.mjs ownerCheckRow);
// code chooses neither. The question is composeOwnerQuery's, so an identical question is asked once, whichever step or
// attempt asks it, and a run's saved answer to it can be replayed. The service is the run's own: its AI program, which
// the driver answers through the question channel (own-question-channel.mjs), else Perplexity at the frozen policy's
// question preset. Under a research replay a question is answered from the run's saved answers or not at all: nothing
// is sent. Its own key in gather-config.mjs, granted to the decision alone.
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { serve } from "./stdio-server.mjs";
import { paths } from "../../run-record.mjs";
import { ownSearchOn } from "./own-search-setting.mjs";
import { askTheDriver } from "./own-question-channel.mjs";
import { composeOwnerQuery, heldOwnerCheck, ownerCheckRow, withCheckIds, withOwnerCheck } from "../../decision-owner-checks.mjs";
import { checkCitedAs } from "../../concern-record-run.mjs";
import { runOwnerChecks } from "../../owner-use-check.mjs";
import { isResearchAnswer, replayAnswersFrom, researchReplayOn, savedResearchAnswer } from "../../research-answers.mjs";

const RUN_DIR = process.env.CLEAROTRON_BAND_RUN_DIR || "";
const SESSION = process.env.CLEAROTRON_GATHER_SESSION_KEY || "";
const AGENT = process.env.CLEAROTRON_GATHER_AGENT || "";
const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** Each call is a line in the run's reading log, as a research lookup is: what was asked, and how it was answered. */
function logCall(args, result) {
  if (!RUN_DIR) return;
  try {
    const p = paths(RUN_DIR).readingLog;
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify({ ts: new Date().toISOString(), tool: "ask_owner_check", args, ...result,
      ...(SESSION ? { session: SESSION } : {}), ...(AGENT ? { agent: AGENT } : {}) }) + "\n");
  } catch { /* best-effort: a log failure never breaks a check */ }
}

/** Perplexity, asked exactly as the driver's own owner checks ask it (driver.config.mjs RESEARCH_PROVIDERS.perplexity). */
async function askPerplexity(task, { preset = "pro-search" } = {}) {
  if (!process.env.PERPLEXITY_API_KEY) return { ok: false, notRun: true, cause: "no research credential is set" };
  const core = await import("../../../providers/perplexity/src/core.js");
  const started = Date.now();
  try {
    const body = core.buildRequestBody({ task, preset });
    const data = await core.callAgentAPI(process.env.PERPLEXITY_API_KEY, body, { retries: core.retriesForPreset(preset) });
    const text = core.formatResponse(data, preset);
    const raw = core.rawResultItems(data);
    if (!text || !String(text).trim()) return { ok: false, cause: "empty research response", raw };
    return { ok: true, text: String(text), tookMs: Date.now() - started, raw };
  } catch (e) { return { ok: false, cause: String(e?.message ?? e).slice(0, 300) }; }
}

/** The run's own AI program, through the driver, which holds its sessions. */
async function askOwnSearch(task) {
  const a = await askTheDriver(RUN_DIR, task, { session: SESSION || null, agent: AGENT || null });
  return a?.ok && isResearchAnswer(a.text) ? { ok: true, text: a.text, service: a.service ?? "own", sources: a.sources, model: a.model }
    : { ok: false, cause: String(a?.cause ?? "own search gave no answer").slice(0, 300), service: a?.service ?? "own" };
}

/** A replay's answer: the saved run's own answer to exactly this question, or none. Nothing is sent. */
function askReplay(task) {
  const saved = savedResearchAnswer(replayAnswersFrom(RUN_DIR), task);
  return saved ? { ok: true, text: saved.text, service: "replay" } : { ok: false, notRun: true, cause: "replay: no saved answer to this question; nothing was sent" };
}

async function askOwnerCheck({ owner, record_ids = [] } = {}) {
  if (!RUN_DIR) return { error: "this server was started without a run — the driver wires it per run; there is no parameter for it" };
  const P = paths(RUN_DIR);
  const built = ownerCheckRow({ owner, recordIds: record_ids }, readJsonOr(P.registerNamedBand));
  if (built.refused) { logCall({ owner, record_ids }, { ok: false, refused: built.refused }); return { refused: built.refused }; }
  const row = built.row;
  const query = composeOwnerQuery(row);
  const preset = readJsonOr(P.searchPolicy)?.web?.questionPreset ?? null;
  const record = readJsonOr(P.ownerChecks);
  // Every reply ends with the id a ground cites the check by, on each concern it bears on (design's text).
  const cites = (stored) => { const line = checkCitedAs(P, stored); return line ? { cite: line } : {}; };
  const held = heldOwnerCheck(withCheckIds(record?.checks ?? []), row, { runDir: RUN_DIR, preset });
  if (held) {
    let text = "";
    try { text = readFileSync(join(RUN_DIR, "research", held.payloadFile), "utf8"); } catch { text = ""; }
    logCall({ owner: row.owner, record_ids: row.recordIds }, { ok: true, reused: true, query });
    return { owner: row.owner, question: query, answer: text, source: held.source ?? null, held: true, ...cites(held) };
  }
  const replay = researchReplayOn(RUN_DIR);
  const service = replay ? "replay" : ownSearchOn(RUN_DIR) ? "own" : process.env.PERPLEXITY_API_KEY ? "perplexity" : null;
  const exec = replay ? askReplay : service === "own" ? askOwnSearch : (task, o) => askPerplexity(task, o);
  mkdirSync(join(RUN_DIR, "research"), { recursive: true });
  const [checked] = await runOwnerChecks({ owners: [row], exec, runDir: RUN_DIR, ledgerPath: P.ownerCheck, rawDir: P.webResults,
    preset: preset ?? undefined, concurrency: 1, service });
  const next = withOwnerCheck(readJsonOr(P.ownerChecks), checked);
  const tmp = `${P.ownerChecks}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  renameSync(tmp, P.ownerChecks);
  logCall({ owner: row.owner, record_ids: row.recordIds }, { ok: checked.ok, query, service, ...(checked.ok ? {} : { cause: checked.cause ?? null }),
    ...(replay ? { replayed: checked.ok } : {}) });
  const stored = next.checks[next.checks.length - 1];   // the row as kept, with its id (withOwnerCheck)
  if (!checked.ok) return { owner: row.owner, question: query, answer: null, unanswered: checked.cause ?? "no result", ...cites(stored) };
  let text = "";
  try { text = readFileSync(join(RUN_DIR, "research", checked.payloadFile), "utf8"); } catch { text = ""; }
  return { owner: row.owner, question: query, answer: text, source: checked.source ?? null, ...cites(stored) };
}

serve({
  name: "owner-check",
  tools: [{
    name: "ask_owner_check",
    description: "Ask what one owner actually sells or trades in today, in the owner check's own words, naming the register "
      + "filings you ask it about. Ask it where that owner's use or enforcement could change the advice, after reading the "
      + "answers the run already holds, which are printed with the concern. A question already answered in this run is answered "
      + "from that answer, and is not asked again.",
    inputSchema: { type: "object", required: ["owner", "record_ids"], properties: {
      owner: { type: "string", description: "The owner, as the record or page names it." },
      record_ids: { type: "array", items: { type: "string" }, description: "The register record ids (uri) of this owner's filings the question is about; none for an owner known only from the web." },
    } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    handler: askOwnerCheck,
  }],
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE CLEARANCE NAMES THE SERVICE THAT RAN ITS WEB RESEARCH (design, 2026-11-29). An installation chooses its web
// research: Perplexity, or its own AI program's search. "What was searched" now says which service ran the web searches
// and which the follow-up questions, each read from its own records, naming only work that ran: one row where both ran
// on the same service. A part the run's records do not attribute draws no row. Invented names only; no model, search or
// register call.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { researchServices } from "../publish/search-depth.mjs";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";

const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const grid = (extra = {}) => ({ tool: "perplexity_research", args: { task: "grid for FERNQUILL", grid: true }, ok: true, ...extra });
const question = (extra = {}) => ({ tool: "perplexity_research", args: { task: "Who sells FERNQUILL candles?" }, ok: true, ...extra });
const ownSearch = (extra = {}) => ({ attempt: 1, service: "claude", query: "FERNQUILL", sent: "FERNQUILL", outcome: "found", ...extra });

test("each part is read from its own records, and names only work that ran", () => {
  // Own search throughout: the program's own records for the web searches, its answers for the questions.
  assert.deepEqual(researchServices({ ownSearchJsonl: jsonl([ownSearch()]), readingLogJsonl: jsonl([question({ args: { task: "q", service: "own" }, service: "own:claude" })]),
    recordedResearch: "own", recordedEngine: "anthropic-agent" }), { web: ["claude"], questions: ["claude"] });
  // Perplexity: its rows name no service, which is how the call log has always written Perplexity's.
  assert.deepEqual(researchServices({ readingLogJsonl: jsonl([grid(), question()]) }), { web: ["perplexity"], questions: ["perplexity"] });
  // Each part on its own service.
  assert.deepEqual(researchServices({ ownSearchJsonl: jsonl([ownSearch({ service: "codex" })]), readingLogJsonl: jsonl([question()]) }),
    { web: ["codex"], questions: ["perplexity"] });
  // Work that did not run names nothing: a failed or unsent search, a call that did not complete.
  assert.deepEqual(researchServices({ ownSearchJsonl: jsonl([ownSearch({ outcome: "failed" }), ownSearch({ sent: null, outcome: "too-long" })]),
    readingLogJsonl: jsonl([question({ ok: false }), grid({ ok: false })]) }), { web: [], questions: [] });
  // Other tools' rows are not research.
  assert.deepEqual(researchServices({ readingLogJsonl: jsonl([{ tool: "band_lookup", args: {}, ok: true }]) }), { web: [], questions: [] });
});

test("a row its record cannot say takes the run's recorded choice, and history without one stays unattributed", () => {
  const unreadable = { tool: "perplexity_research", args: { task: "q" } };   // no `ok`: a record this reader cannot read
  const reused = question({ args: { task: "q", service: "own" }, service: "own" });   // an answer reused from the run's saved research
  assert.deepEqual(researchServices({ readingLogJsonl: jsonl([unreadable, reused]), recordedResearch: "own", recordedEngine: "openai-agent" }),
    { web: [], questions: ["codex"] });
  assert.deepEqual(researchServices({ readingLogJsonl: jsonl([unreadable, reused]) }), { web: [], questions: [] },
    "a run with no recorded choice was attributed a service its records do not name");
});

function whatWasSearched(researchBy) {
  const dir = mkdtempSync(join(tmpdir(), "research-by-"));
  const path = join(dir, "f.report.md");
  writeFileSync(path, "# Clearance read\n\n## Overall\n\nMEDIUM\n\n## What we found\n\nNothing notable.\n");
  let parsed;
  try { parsed = parseReport(path); } finally { rmSync(dir, { recursive: true, force: true }); }
  const html = renderHtml(parsed, [], [], { runId: "research-by", searchDepth: { cleared: { register: [], web: [], groups: {} },
    counts: { sweep: { checks: 12, platforms: 3 }, ...(researchBy ? { researchBy } : {}) } } });
  const rowOf = (label) => {
    const at = html.indexOf(`>${label}<`);
    return at < 0 ? null : html.slice(at + 1, at + 400).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  };
  return { rowOf };
}

test("What was searched names the service: one row where both parts ran on it, two where they did not, none where unattributed", () => {
  const same = whatWasSearched({ web: ["claude"], questions: ["claude"] });
  assert.match(same.rowOf("Web searches and follow-up questions") ?? "", /^Web searches and follow-up questions Claude\b/);
  assert.equal(same.rowOf("Web searches"), null, "the parts were drawn apart although one service ran both");

  const apart = whatWasSearched({ web: ["codex"], questions: ["perplexity"] });
  assert.match(apart.rowOf("Web searches") ?? "", /^Web searches Codex\b/);
  assert.match(apart.rowOf("Follow-up questions") ?? "", /^Follow-up questions Perplexity\b/);

  const both = whatWasSearched({ web: ["claude", "perplexity"], questions: [] });
  assert.match(both.rowOf("Web searches") ?? "", /^Web searches Claude and Perplexity\b/);
  assert.equal(both.rowOf("Follow-up questions"), null, "a part with no work that ran drew a row");

  const none = whatWasSearched(null);
  for (const label of ["Web searches", "Follow-up questions", "Web searches and follow-up questions"])
    assert.equal(none.rowOf(label), null, `${label} was drawn for a run whose records attribute no service`);
});

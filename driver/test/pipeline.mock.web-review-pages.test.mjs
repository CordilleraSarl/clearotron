// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the whole mock clearance pipeline: a web review short of grid pages is told which, and after its attempts is kept and delivered
// Offline driver dry-run against a mock engine (no billable calls). The shared harness is pipeline-mock-harness.mjs.
//
// The grid's cells carry candidates (MOCK_GRID_PAGES) and the mock tool serves them in two parts. The unit
// file a-web-review-passes-only-on-the-pages-it-was-served.test.mjs pins the server, the validator and the
// sweep's last resort one by one; this pins that they meet in the real ladder.
import { runPipeline } from "./pipeline-mock-harness.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";

// The run's delivered documents (outside the driver's own records) that carry `text`.
function deliveredWith(runDir, text) {
  // The walk is a corpus: a run with nothing in it would leave every caller's search empty for the wrong reason. A
  // subfolder below may be empty; the run itself may not.
  assert.ok(readdirSync(runDir).length > 0, `the run at ${runDir} holds no files, so nothing it delivered can be searched`);
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const f = join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "_driver") walk(f); continue; }
    if (/\.(md|html)$/.test(e.name) && readFileSync(f, "utf8").includes(text)) out.push(f.slice(runDir.length + 1));
  } };
  walk(runDir);
  return out;
}
const pagesRecords = (runDir) => { try { return readdirSync(driverDir(runDir, "grid-pages")); } catch { return []; } };

test("a review served part 1 of 2 is told part 2 by number, reads it, and passes on the retry", async () => {
  const { res, events } = await runPipeline({ MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced", MOCK_GRID_PAGES: "partial", CLEAROTRON_MAX_RETRIES: "1" });
  assert.equal(res.ok, true, JSON.stringify(res));
  const journal = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8");
  assert.match(journal, /grid_pages_unread:2\/2/, "no attempt was refused for the unread part");
  assert.equal(events.filter((e) => e.event === "common-law-pages-unreviewed").length, 0, "the retry converged, so nothing was accepted unreviewed");
  assert.ok(pagesRecords(res.runDir).some((n) => n.endsWith(".served.jsonl")));
  assert.ok(!pagesRecords(res.runDir).some((n) => n.endsWith(".unreviewed.json")));
  // Every page reached its review, so the report says nothing about unreviewed results.
  assert.equal(JSON.parse(readFileSync(join(res.runDir, "findings.json"), "utf8")).coverage.filter((c) => c.area === "Web results review").length, 0);
  assert.deepEqual(deliveredWith(res.runDir, "web searches that returned results were not reviewed"), []);
  // Every page the ladder's turns were served carries the conversation the dispatch recorded for its seat, never none.
  for (const h of ["a", "b"]) {
    const rows = readFileSync(driverDir(res.runDir, "grid-pages", `common-law-grid.half-${h}.served.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const conv = JSON.parse(readFileSync(driverDir(res.runDir, "grid-pages", `common-law-findings.half-${h}.conversation.json`), "utf8"));
    assert.ok(rows.every((r) => typeof r.conversation === "string" && r.conversation.length), `half ${h}: a page carries no conversation`);
    assert.ok(rows.some((r) => r.conversation === conv.current), `half ${h}: no page was served to the conversation whose notes were accepted`);
    // Each turn's session record was read after the turn: the pages it was served show as received on its attempt row.
    const attempts = readFileSync(driverDir(res.runDir, `common-law-half:${h}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const marked = attempts.filter((a) => a.gridPages);
    assert.ok(marked.length >= 1, `half ${h}: no attempt row says what its session record showed`);
    assert.ok(marked.every((a) => a.gridPages.unreceived === 0 && a.gridPages.received >= 1), `half ${h}: ${JSON.stringify(marked.map((a) => a.gridPages))}`);
  }
});

// The second engine, as the Codex mock plays it: its turns print the Codex session record's shape.
const HERE = dirname(fileURLToPath(import.meta.url));
const OPENAI = { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" };

for (const [engine, pins] of [["anthropic-agent", {}], ["openai-agent", OPENAI]]) test(`${engine}: a review never served part 2 is kept after its attempts, its cells recorded not reviewed, and the run delivers without buying them`, async () => {
  // At the product's own retry setting (2 retries, 3 attempts), so the ladder's stops run as they do in production.
  let run;
  const codexLog = join(mkdtempSync(join(tmpdir(), "codex-calls-")), "codex-calls.jsonl");
  try { run = await runPipeline({ MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced", MOCK_GRID_PAGES: "never", CLEAROTRON_MAX_RETRIES: "2", ...pins, ...(engine === "openai-agent" ? { MOCK_CODEX_CALL_LOG: codexLog } : {}) }); }
  finally { for (const k of [...Object.keys(OPENAI), "MOCK_CODEX_CALL_LOG"]) delete process.env[k]; }   // a Codex billing pin left behind refuses the next Claude run
  if (engine === "openai-agent") assert.ok(existsSync(codexLog) && readFileSync(codexLog, "utf8").trim().length, "the stages did not run on the Codex engine");
  rmSync(dirname(codexLog), { recursive: true, force: true });
  const { res, events } = run;
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(events.filter((e) => /park/i.test(String(e.event))).length, 0, "the run parked instead of keeping the short review");
  const kept = events.filter((e) => e.event === "common-law-pages-unreviewed");
  assert.ok(kept.length >= 1, "the sweep did not keep the short review");
  assert.ok(kept.every((e) => e.accepted === true && e.cells > 0));
  const unreviewed = pagesRecords(res.runDir).filter((n) => n.endsWith(".unreviewed.json"));
  assert.ok(unreviewed.length >= 1);
  for (const n of unreviewed) assert.equal(JSON.parse(readFileSync(driverDir(res.runDir, "grid-pages", n), "utf8")).reason, "not reviewed");
  // Searched cells, so never a gap: the merged ledger holds none, and the closure bought no grid for them.
  const merged = JSON.parse(readFileSync(join(res.runDir, "common-law-grid.json"), "utf8"));
  assert.deepEqual(merged.gaps ?? [], [], "an unreviewed cell was turned into a ledger gap");
  for (const e of events.filter((x) => x.event === "coverage-closure")) assert.equal(e.gridCalls ?? 0, 0, "the closure bought a grid");
  assert.equal(existsSync(join(res.runDir, "common-law-grid.half-a.supp-closure.json")), false);
  // The notes give every cell a row; a row for a cell its review was never served is not a ruling, so the later trace
  // reads each such candidate as unexplained.
  const carry = JSON.parse(readFileSync(driverDir(res.runDir, "commonlaw-carry.json"), "utf8"));
  const notReviewed = kept.reduce((n, e) => n + e.cells, 0);
  assert.ok(notReviewed > 0);
  assert.equal(carry.by_reason["findings:never-served"], notReviewed * 2, `the trace read rows for never-served cells as rulings: ${JSON.stringify(carry.by_reason)}`);
  assert.equal(carry.by_reason["findings:not-reviewed-here"] ?? 0, 0, "a cell no conversation was served was counted as one an earlier conversation read");
  // What the ladder spent on the short half before the sweep kept it, as the product runs it.
  const halves = events.filter((e) => e.event === "stage" && /^common-law-half:[ab]$/.test(String(e.stage)) && e.ok === false);
  assert.ok(halves.length >= 1, "no half failed on its own before the sweep kept it");
  for (const e of halves) assert.match(String(e.fail), /grid_pages_unread/);
  // WHAT THE READER IS GIVEN: the report's coverage carries the approved row with the run's own counts, and the delivered
  // documents show it. M is every search in the merged ledger with results; N those recorded as not reviewed.
  const owed = new Set(merged.cells.filter((c) => Array.isArray(c.candidates) && c.candidates.length).map((c) => `${c.term}|${c.platform}`));
  // The approved sentence; where every search went unreviewed it ends at the semicolon (no rest to draw on).
  const sentence = `Results from ${notReviewed} of the ${owed.size} web searches that returned results were not reviewed${notReviewed === owed.size ? "." : "; the web findings draw only on the rest."}`;
  const rows = JSON.parse(readFileSync(join(res.runDir, "findings.json"), "utf8")).coverage.filter((c) => c.area === "Web results review");
  assert.deepEqual(rows.map((c) => [c.state, c.note]), [[notReviewed === owed.size ? "open" : "coverage-limited", sentence]]);
  // The mock run renders no page; the page draws the same row (the unit file pins coverageGrid's words).
  assert.deepEqual(deliveredWith(res.runDir, sentence), ["report.md"], "the delivered Markdown does not show the row");
  process.stdout.write(`# never-served: ${halves.map((e) => `${e.stage} ${e.attempts} attempt(s)`).join(", ")}; cells kept not reviewed ${notReviewed}\n`);
});

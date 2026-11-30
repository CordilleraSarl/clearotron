// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE KNOCKOUT'S AUDIT TRAIL NAMES THE SERVICE THAT SEARCHED (2026-11-29). An installation chooses its web research:
// Perplexity, or its own AI program's search. The trail printed "perplexity" for every owner lookup that got no answer
// and for every search whose record was not kept, and for a web search with no recorded executor, whichever service
// ran. Each row now names the service its own record names, and where that record names none, the service the run
// recorded; a run with no record of the choice predates it and searched on Perplexity. Each is named in the words design
// approved: Perplexity, Claude's own web search, Codex's own web search. Invented names only.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildKnockoutWorkbook, runResearchService, OWN_SEARCH_PROGRAM } from "../publish/knockout.mjs";
import { webResearchCapability } from "../web-research-install.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

const FINDINGS = { marks: [{ name: "LANTERNWICK", findings: [] }] };

function runWith(t, choices) {
  const dir = mkdtempSync(join(tmpdir(), "ko-service-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  if (choices) writeFileSync(driverDir(dir, "run-choices.json"), JSON.stringify({ schema: 1, ...choices }));
  return dir;
}

async function trailOf(t, { receipts = [], ownerChecks = [], recordsNotKept = [], researchService = null }) {
  const dir = mkdtempSync(join(tmpdir(), "ko-service-book-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "knockout-audit.xlsx");
  await buildKnockoutWorkbook(FINDINGS, receipts, out, null, [], null, null, null, ownerChecks, { recordsNotKept }, researchService);
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(out);
  const ws = wb.getWorksheet("Audit Trail");
  const head = ws.getRow(1).values.slice(1);
  const rows = [];
  ws.eachRow((row, n) => { if (n > 1) rows.push(Object.fromEntries(head.map((h, i) => [h, String(row.values[i + 1] ?? "")]))); });
  return rows;
}

test("the run's service: what it recorded, its own program's search named by its engine, and Perplexity before the choice", (t) => {
  assert.equal(runResearchService(runWith(t, null)), "perplexity", "a run with no record of the choice predates it and searched on Perplexity");
  assert.equal(runResearchService(runWith(t, { engine: "anthropic-agent", register: "signa" })), "perplexity", "a run recorded before the choice existed");
  assert.equal(runResearchService(runWith(t, { engine: "openai-agent", register: "signa", research: "perplexity" })), "perplexity");
  assert.equal(runResearchService(runWith(t, { engine: "anthropic-agent", register: "signa", research: "own" })), "own:claude");
  assert.equal(runResearchService(runWith(t, { engine: "openai-agent", register: "clarivate", research: "own" })), "own:codex");
});

test("the program names are the ones the installation's own search reports, lowercased", () => {
  for (const [engine, program] of Object.entries(OWN_SEARCH_PROGRAM)) {
    const can = webResearchCapability({ service: "own", engine, env: {} });
    assert.equal(String(can.search ?? "").toLowerCase(), program, `${engine}'s own search is named ${can.search}, not ${program}`);
  }
});

test("every trail row names the service that searched it, and Perplexity only where Perplexity did", async (t) => {
  const own = await trailOf(t, {
    researchService: "own:claude",
    receipts: [
      { mark: "LANTERNWICK", callNo: 1, preset: "light", executor: "own:claude", ok: true, bytes: 10 },
      // A receipt written before the executor was recorded takes the run's service.
      { mark: "LANTERNWICK", callNo: 2, preset: "light", ok: true, bytes: 12 },
    ],
    ownerChecks: [
      { mark: "LANTERNWICK", query: "Who sells Lanternwick candles?", preset: "light", ok: false, cause: "timed out", service: "own:claude" },
      // A lookup that was not run names no service of its own; its row is the run's.
      { mark: "LANTERNWICK", query: "Who owns the Lanternwick filing?", preset: "light", ok: false, cause: "not run", notRun: true },
    ],
    recordsNotKept: [{ mark: "LANTERNWICK", preset: "light" }],
  });
  const sources = own.map((r) => r["Source / context"]).filter(Boolean);
  assert.equal(sources.length, 5, `the trail does not hold the five rows: ${JSON.stringify(own)}`);
  assert.ok(sources.every((s) => s.startsWith("Claude's own web search (")), `a row on an own-search run names another service: ${JSON.stringify(sources)}`);
  assert.ok(!sources.some((s) => /perplexity/i.test(s)), "a run that searched with its own program is credited to Perplexity");

  // A row whose own record names a service keeps it, whatever the run recorded.
  const mixed = await trailOf(t, { researchService: "own:codex",
    receipts: [{ mark: "LANTERNWICK", callNo: 1, preset: "pro-search", executor: "perplexity", ok: true, bytes: 10 }] });
  assert.match(mixed[0]["Source / context"], /^Perplexity \(pro-search\)/);

  // A workbook built with no service at all, as one republished from a document written before this, reads as before.
  const before = await trailOf(t, { ownerChecks: [{ mark: "LANTERNWICK", query: "Who sells it?", preset: "pro", ok: false, cause: "x" }],
    recordsNotKept: [{ mark: "LANTERNWICK", preset: "pro" }] });
  assert.deepEqual(before.map((r) => r["Source / context"]), ["Perplexity (pro)", "Perplexity (pro)"]);
  // Each approved name, and an id with none, such as a test's, as the run wrote it.
  const codex = await trailOf(t, { researchService: "own:codex", recordsNotKept: [{ mark: "LANTERNWICK", preset: "light" }],
    receipts: [{ mark: "LANTERNWICK", callNo: 1, preset: "light", executor: "fixtures:grid", ok: true, bytes: 1 }] });
  assert.deepEqual(codex.map((r) => r["Source / context"]), ["fixtures:grid (light)", "Codex's own web search (light)"]);
});

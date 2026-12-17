// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A WEB REVIEW PASSES ONLY ON THE PAGES IT WAS SERVED.
//
// A large grid's candidates reach the review in parts. The seat was accepted when its notes had the right
// sections and its ledger held every dictated cell, so a review that read 2 parts of 12 and wrote rows for
// those cells alone passed. The research tool now records every page it returns, and the seat passes only
// when every cell with candidates was on one. A review short of pages is told which, by number; after its
// attempts the sweep keeps the work as it stands and records the rest as not reviewed, buying nothing.
//
// Spawns the real research server over real MCP stdio, on a recorded ledger of invented records, at both
// engines' part sizes (none set, and codex's answer size). No model and no network: a placeholder key would
// fail any search, so a clean page is the proof that nothing was bought.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { codexToolAnswerBytes } from "../engine/mcp/codex-config.mjs";
import { validators } from "../verify.mjs";
import { correctionHint } from "../ladder/repair-messages.mjs";
import { servedPagesPath, unreviewedPath, recordUnreviewed, cellsOwed, recordServedPage, markReceivedPages, seatPageCounts, beginConversation, readConversation } from "../grid-pages.mjs";
import { streamLines } from "../engine/session-record.mjs";
import { acceptUnreviewedPages, keepClosureUnreviewed } from "../steps/register-sweep.mjs";
import { traceCommonLawCarry } from "../commonlaw-carry.mjs";
import { unreviewedCellKeys } from "../grid-pages.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "..", "engine", "mcp", "perplexity-server.mjs");

function callTool(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, PERPLEXITY_API_KEY: "placeholder-not-a-key", ...env } });
    let buf = "", text = null;
    // NO REPLY FAILS LOUDLY: an empty reply read as a page served nothing, and a loaded machine could produce one.
    const done = () => {
      try { child.kill("SIGKILL"); } catch { /* gone */ }
      if (text === null) reject(new Error(`the research server sent no reply to ${JSON.stringify(args)} within 60 s`)); else resolve(text);
    };
    const timer = setTimeout(done, 60000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      buf += d; let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        try { const m = JSON.parse(line); if (m.id === 2) text = m.result?.content?.[0]?.text ?? ""; } catch { /* non-json */ }
      }
      if (text !== null) { clearTimeout(timer); done(); }
    });
    child.on("error", reject);
    for (const r of [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "perplexity_research", arguments: args } }]) child.stdin.write(JSON.stringify(r) + "\n");
  });
}

const cellsIn = (text) => {
  const s = text.indexOf("\n[", text.indexOf("Candidates from "));
  const e = text.includes("\n[end of part") ? text.indexOf("\n[end of part") : text.length;
  return JSON.parse(text.slice(s + 1, e));
};
const totalOf = (text) => Number(text.match(/part 1\/(\d+) — /)?.[1] ?? 1);

// Invented spellings and example hosts: 16 terms × 10 platforms × 10 candidates, a stamped half-b spec.
function recordedHalf({ terms = 16, perCell = 10, stamped = true, emptyCells = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "grid-pages-"));
  const runDir = join(root, "studio", "clearance-search", "run-under-test");
  mkdirSync(driverDir(runDir), { recursive: true });
  const termList = Array.from({ length: terms }, (_, i) => `QUILLMERE${String.fromCharCode(65 + i)}`);
  const platforms = ["web", "shop.example.com", "store.example.net", "games.example.org", "market.example.io",
    "apps.example.com", "crafts.example.net", "books.example.org", "music.example.io", "toys.example.com"];
  const ledgerPath = join(runDir, "common-law-grid.half-b.json");
  const specPath = driverDir(runDir, "grid-spec.half-b.json");
  writeFileSync(specPath, JSON.stringify({ terms: termList, platforms, output_path: ledgerPath, half: "b", ledger_required: true,
    ...(stamped ? { pages_required: true } : {}) }, null, 2) + "\n");
  const cells = termList.flatMap((term) => platforms.map((platform) => ({ term, platform, status: emptyCells ? "empty" : "hit",
    candidates: emptyCells ? [] : Array.from({ length: perCell }, (_, i) => ({
      title: `${term} listing ${i + 1} on ${platform}, a page title of ordinary length`,
      url: `https://${platform === "web" ? "pages.example.com" : platform}/${term.toLowerCase()}/item-${i + 1}` })) })));
  writeFileSync(ledgerPath, JSON.stringify({ cells, gaps: [] }, null, 2) + "\n");
  const halfPath = join(runDir, "common-law-findings.half-b.md");
  return { root, runDir, specPath, ledgerPath, halfPath, cells };
}

// The review's notes: a negative row for each cell it was handed, and none for any other.
function notesFor(halfPath, served) {
  const rows = served.map((c) => `| ${c.term} | ${c.platform} | No similar listings (${c.candidates.length} candidates reviewed) |`).join("\n");
  const doc = `# Common-law findings, half b\n\n## Findings\n\nNo conflicting use found.\n\n## Negative-results matrix\n\n`
    + `| Variant | Platform | Result |\n|---|---|---|\n${rows}\n\n## Coverage ledger\n\nGrid tool ledger.\n\n## Audit trail\n\nGrid called.\n`;
  writeFileSync(halfPath, doc);
  return doc;
}

const ENGINES = [
  ["anthropic-agent part size (none given)", {}],
  ["openai-agent part size (codex's answer size)", { CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) }],
];
const envOf = (g, extra, session = "half-b") => ({ HOME: join(g.root, "home"), CLEAROTRON_BAND_RUN_DIR: g.runDir, CLEAROTRON_GATHER_SESSION_KEY: session, ...extra });

for (const [engine, extra] of ENGINES) {
  test(`${engine}: a review served 2 parts of the grid fails, naming the unread parts; served the rest, it passes`, async () => {
    const g = recordedHalf();
    try {
      const env = envOf(g, extra);
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const total = totalOf(p1);
      assert.ok(total >= 4, `served in ${total} parts`);
      const p2 = await callTool({ grid_spec_path: g.specPath, part: 2 }, env);
      const partial = [...cellsIn(p1), ...cellsIn(p2)];
      assert.ok(partial.length < g.cells.length);
      const doc = notesFor(g.halfPath, partial);
      const before = validators.commonLawHalf(g.halfPath, doc);
      assert.equal(before.ok, false, "a review served 2 parts passed");
      const unread = Array.from({ length: total - 2 }, (_, i) => i + 3).join(",");
      assert.match(before.reason, new RegExp(`^grid_pages_unread:${unread}/${total} \\(${g.cells.length - partial.length} of ${g.cells.length} cells`));
      const hint = correctionHint(before.reason);
      assert.match(hint, new RegExp(`^You have not received parts ${unread.split(",").join(", ")} of ${total}\\. `));
      assert.match(hint, /judge every cell on those parts as your manual says/);
      assert.doesNotMatch(hint, /Negative-results|negative row/, "the hint leans the review toward negative rows on the pages it missed");
      assert.match(hint, /nothing is searched again/);
      // The rest, by number, as the hint asks: the review now holds every cell.
      const rest = [];
      for (let p = 3; p <= total; p++) rest.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: p }, env)));
      const all = [...partial, ...rest];
      assert.deepEqual(all.map((c) => `${c.term}|${c.platform}`), g.cells.map((c) => `${c.term}|${c.platform}`));
      const after = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, all));
      assert.deepEqual(after, { ok: true, reason: "machine-receipts" });
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });

  test(`${engine}: a part served twice counts once, and a review interrupted and RESUMED keeps its credit`, async () => {
    const g = recordedHalf();
    try {
      const seat = [g.halfPath];
      const env = envOf(g, extra, "half-b");
      const a = beginConversation(seat, { attempt: 1, key: "half-b" });
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const total = totalOf(p1);
      const half = Math.floor(total / 2);
      const seen = [...cellsIn(p1)];
      for (let p = 2; p <= half; p++) seen.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: p }, env)));
      seen.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: 2 }, env)));   // the same part again
      // The turn stops here and the same conversation is resumed (a warm patch): it reads the rest.
      assert.deepEqual(beginConversation(seat, { resumed: true, attempt: 2, key: "half-b" }), a);
      for (let p = half + 1; p <= total; p++) seen.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: p }, env)));
      const rows = readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.equal(rows.length, total + 1, "every page returned is one row, the repeat included");
      assert.deepEqual([...new Set(rows.map((r) => r.conversation))], [a.current], "a resumed turn is the same conversation");
      const unique = [...new Map(seen.map((c) => [`${c.term}|${c.platform}`, c])).values()];
      assert.equal(unique.length, g.cells.length);
      assert.deepEqual(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, unique)), { ok: true, reason: "machine-receipts" });
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });

  test(`${engine}: a review interrupted and started again COLD keeps no credit: the pages the first conversation read are owed again`, async () => {
    const g = recordedHalf();
    try {
      const seat = [g.halfPath];
      const env = envOf(g, extra, "half-b");
      beginConversation(seat, { attempt: 1, key: "half-b" });
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const total = totalOf(p1);
      const half = Math.floor(total / 2);
      for (let p = 2; p <= half; p++) await callTool({ grid_spec_path: g.specPath, part: p }, env);
      // Killed. The rerun is a fresh conversation (same stage key, as production's is), and reads only the rest.
      beginConversation(seat, { attempt: 2, key: "half-b" });
      const rest = [];
      for (let p = half + 1; p <= total; p++) rest.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: p }, env)));
      const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells));
      assert.equal(v.ok, false, "a cold rerun inherited the pages its predecessor was shown");
      const first = Array.from({ length: half }, (_, i) => i + 1).join(",");
      assert.match(v.reason, new RegExp(`^grid_pages_unread:${first}/${total} \\(\\d+ of 160 cells with candidates not served to this review; \\d+ of them were served to an earlier conversation, which this one is not\\)$`));
      // Served again, to this conversation: accepted. Nothing was searched.
      for (let p = 1; p <= half; p++) await callTool({ grid_spec_path: g.specPath, part: p }, env);
      assert.deepEqual(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells)), { ok: true, reason: "machine-receipts" });
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });

  test(`${engine}: attempt 1 complete, then a fresh attempt 2 that is served nothing and writes from the saved file, is refused`, async () => {
    const g = recordedHalf();
    try {
      const seat = [g.halfPath];
      const env = envOf(g, extra, "half-b");
      beginConversation(seat, { attempt: 1, key: "half-b" });
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const total = totalOf(p1);
      for (let p = 2; p <= total; p++) await callTool({ grid_spec_path: g.specPath, part: p }, env);
      assert.equal(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells)).ok, true, "attempt 1 was served every page");
      // Attempt 1 failed some other check; attempt 2 is a fresh conversation that prints the ledger and writes rows.
      beginConversation(seat, { attempt: 2, key: "half-b" });
      const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells));
      assert.equal(v.ok, false, "a fresh attempt passed on the pages its predecessor read");
      assert.match(v.reason, new RegExp(`^grid_pages_unread:${Array.from({ length: total }, (_, i) => i + 1).join(",")}/${total} \\(160 of 160 cells with candidates not served to this review; 160 of them were served to an earlier conversation`));
      // Kept as it stands after the attempts, every cell is recorded as seen by an earlier conversation only.
      const cells = recordUnreviewed(g.runDir, g.ledgerPath, readFileSync(g.ledgerPath, "utf8"));
      assert.deepEqual([...new Set(cells.map((c) => c.seen))], ["earlier-conversation"]);
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });

  test(`${engine}: a resumed conversation keeps its credit only for unchanged cells`, async () => {
    const g = recordedHalf();
    try {
      const seat = [g.halfPath];
      const env = envOf(g, extra, "half-b");
      beginConversation(seat, { attempt: 1, key: "half-b" });
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const total = totalOf(p1);
      for (let p = 2; p <= total; p++) await callTool({ grid_spec_path: g.specPath, part: p }, env);
      beginConversation(seat, { resumed: true, attempt: 2, key: "half-b" });
      const ledger = JSON.parse(readFileSync(g.ledgerPath, "utf8"));
      ledger.cells[0].candidates.push({ title: "a listing added later", url: "https://pages.example.com/added" });
      writeFileSync(g.ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
      const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells));
      assert.match(String(v.reason), /^grid_pages_unread:1\/\d+ \(1 of 160 cells with candidates not served to this review\)$/);
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });

  test(`${engine}: a cell whose candidates changed after it was served is owed again, by its part`, async () => {
    const g = recordedHalf();
    try {
      const env = envOf(g, extra);
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const total = totalOf(p1);
      const all = [...cellsIn(p1)];
      for (let p = 2; p <= total; p++) all.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: p }, env)));
      const ledger = JSON.parse(readFileSync(g.ledgerPath, "utf8"));
      const last = ledger.cells.at(-1);
      last.candidates.push({ title: `${last.term} a listing added later`, url: `https://${last.platform}/added` });
      writeFileSync(g.ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
      const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, all));
      assert.equal(v.ok, false);
      assert.match(v.reason, new RegExp(`^grid_pages_unread:${total}/${total} \\(1 of ${g.cells.length} cells`), "the changed cell is not named by its part");
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });
}

test("an unsplit run's single seat is held to the same rule; a split run's merged document is not asked again", async () => {
  const g = recordedHalf({ terms: 3, perCell: 30 });
  try {
    // The same ledger as the canonical one, under its canonical spec: the seat a one-term matter runs.
    const spec = JSON.parse(readFileSync(g.specPath, "utf8"));
    const ledger = join(g.runDir, "common-law-grid.json");
    writeFileSync(ledger, readFileSync(g.ledgerPath, "utf8"));
    const canonSpec = driverDir(g.runDir, "grid-spec.json");
    writeFileSync(canonSpec, JSON.stringify({ ...spec, half: undefined, output_path: ledger, connotation: { queries: [], none_named: true } }, null, 2) + "\n");
    const findings = join(g.runDir, "common-law-findings.md");
    const env = envOf(g, { CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) }, "common-law");
    const p1 = await callTool({ grid_spec_path: canonSpec }, env);
    assert.ok(totalOf(p1) >= 2, "the fixture no longer needs parts");
    const doc = notesFor(findings, cellsIn(p1));
    const v = validators.commonLaw(findings, doc);
    assert.equal(v.ok, false, `an unsplit seat served part 1 passed: ${JSON.stringify(v)}`);
    assert.match(v.reason, /^grid_pages_unread:/);
    // On a split run the halves were each held to it, and the merged document is the driver's assembly.
    writeFileSync(driverDir(g.runDir, "grid-spec.half-a.json"), "{}\n");
    assert.doesNotMatch(String(validators.commonLaw(findings, doc).reason ?? ""), /grid_pages_unread/);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("a review that only read the saved ledger file, and was served no part, is owed the whole grid", () => {
  const g = recordedHalf();
  try {
    // Every row written from the file itself: the record shows nothing served.
    const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells));
    assert.equal(v.ok, false);
    assert.match(v.reason, /^grid_pages_unread:all \(160 of 160 cells/);
    assert.match(correctionHint(v.reason), /^You have not received the grid's candidates from part 1 through its last part\./);
    assert.match(correctionHint(v.reason), /Printing or opening the saved ledger file does not count as receiving a part/);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("a grid that fits one reply is served as part 1 of 1, and the review that read it passes", async () => {
  const g = recordedHalf({ terms: 1, perCell: 2 });
  try {
    const text = await callTool({ grid_spec_path: g.specPath }, envOf(g, {}));
    assert.doesNotMatch(text, /part \d+\//);
    const rows = readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(rows.map((r) => [r.part, r.total, r.cells.length]), [[1, 1, 10]]);
    assert.deepEqual(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, cellsIn(text))), { ok: true, reason: "machine-receipts" });
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("a grid with no candidates owes no page", () => {
  const g = recordedHalf({ emptyCells: true });
  try {
    assert.equal(cellsOwed(readFileSync(g.ledgerPath, "utf8")).length, 0);
    assert.deepEqual(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells)), { ok: true, reason: "machine-receipts" });
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("THE CONTROL: a spec written before the stamp keeps its verdict, served or not", () => {
  const g = recordedHalf({ stamped: false });
  try {
    assert.deepEqual(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, g.cells.slice(0, 20))), { ok: true, reason: "machine-receipts" });
    assert.equal(existsSync(servedPagesPath(g.ledgerPath)), false);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("after its attempts, the sweep keeps a review short of pages as it stands, records the rest not reviewed, and buys nothing", async () => {
  const g = recordedHalf();
  try {
    const env = envOf(g, { CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) });
    const p1 = await callTool({ grid_spec_path: g.specPath }, env);
    const doc = notesFor(g.halfPath, cellsIn(p1));
    const ledgerBytes = readFileSync(g.ledgerPath, "utf8");
    const fail = validators.commonLawHalf(g.halfPath, doc).reason;
    assert.match(fail, /^grid_pages_unread:/);
    const P = { commonLawHalf: () => g.halfPath, commonLawGridHalf: () => g.ledgerPath, commonLaw: null, commonLawGrid: null };
    const gather = [{ name: "common-law-half", axis: "b" }, { name: "register-unit", axis: "x" }];
    const results = [{ ok: false, fail: `invalid_file:common-law-findings.half-b.md:${fail}`, sessionKey: "k" }, { ok: false, fail: "grid_pages_unread:1/2" }];
    acceptUnreviewedPages({ P, runDir: g.runDir, gather, gatherResults: results });
    assert.equal(results[0].ok, true, "the half was not kept");
    assert.equal(results[0].clPagesUnreviewed, g.cells.length - cellsIn(p1).length);
    assert.equal(results[1].ok, false, "a register unit was touched");
    const rec = JSON.parse(readFileSync(unreviewedPath(g.ledgerPath), "utf8"));
    assert.equal(rec.reason, "not reviewed");
    assert.equal(rec.cells.length, g.cells.length - cellsIn(p1).length);
    const ledger = JSON.parse(readFileSync(g.ledgerPath, "utf8"));
    assert.equal(readFileSync(g.ledgerPath, "utf8"), ledgerBytes, "the ledger was rewritten");
    assert.deepEqual(ledger.gaps, [], "unreviewed cells became ledger gaps, which the closure would search again");
    assert.deepEqual(validators.commonLawHalf(g.halfPath, doc), { ok: true, reason: "machine-receipts" });
    assert.deepEqual(recordUnreviewed(g.runDir, g.ledgerPath, ledgerBytes), [], "a second pass recorded the same cells again");
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("the sweep keeps a seat failed when its notes fail another check as well", () => {
  const g = recordedHalf();
  try {
    writeFileSync(g.halfPath, "# Common-law findings\n\nNothing here.\n");
    const P = { commonLawHalf: () => g.halfPath, commonLawGridHalf: () => g.ledgerPath };
    const results = [{ ok: false, fail: "grid_pages_unread:all" }];
    acceptUnreviewedPages({ P, runDir: g.runDir, gather: [{ name: "common-law-half", axis: "b" }], gatherResults: results });
    assert.equal(results[0].ok, false);
    assert.equal(existsSync(unreviewedPath(g.ledgerPath)), false, "a seat still failing kept a not-reviewed record a later pass would inherit");
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

// ── a reply past the engine's answer size, a coverage-closure append, and the stream check ───────────────

test("a page whose reply ran past the engine's answer size is recorded and earns no credit", () => {
  const g = recordedHalf({ terms: 1, perCell: 2 });
  try {
    const cells = JSON.parse(readFileSync(g.ledgerPath, "utf8")).cells;
    recordServedPage({ ledgerPath: g.ledgerPath, part: 1, total: 1, cells, layout: [cells], bytes: 41000, cut: 40000 });
    const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, cells));
    assert.equal(v.ok, false);
    assert.match(v.reason, /^grid_pages_unread:1\/1 \(10 of 10 cells/);
    const [row] = readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual([row.bytes, row.cut, row.overCut], [41000, 40000, true]);
    // The same page under the size is credited.
    recordServedPage({ ledgerPath: g.ledgerPath, part: 1, total: 1, cells, layout: [cells], bytes: 39000, cut: 40000 });
    assert.equal(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, cells)).ok, true);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

for (const [engine, extra] of ENGINES) {
  test(`${engine}: a coverage-closure append owes its new cells' pages, and the cells already shown are not served again`, async () => {
    const g = recordedHalf({ terms: 2, perCell: 10 });
    try {
      const env = envOf(g, extra);
      const seat = [g.halfPath];
      const accepted = beginConversation(seat, { attempt: 1, key: "half-b" });
      const p1 = await callTool({ grid_spec_path: g.specPath }, env);
      const main = [...cellsIn(p1)];
      for (let p = 2; p <= totalOf(p1); p++) main.push(...cellsIn(await callTool({ grid_spec_path: g.specPath, part: p }, env)));
      const doc = notesFor(g.halfPath, main);
      assert.equal(validators.commonLawHalf(g.halfPath, doc).ok, true);
      const mainRows = readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").length;
      // The closure follow-up's own spec and the ledger the tool wrote for it: new cells, with candidates.
      const suppLedger = join(g.runDir, "common-law-grid.half-b.supp-closure.json");
      const suppSpec = driverDir(g.runDir, "grid-spec.half-b.supp-closure.json");
      const terms = ["QUILLMEREX", "QUILLMEREY"], platforms = ["web", "shop.example.com"];
      writeFileSync(suppSpec, JSON.stringify({ terms, platforms, output_path: suppLedger, half: "b", ledger_required: true, pages_required: true }, null, 2) + "\n");
      writeFileSync(suppLedger, JSON.stringify({ cells: terms.flatMap((term) => platforms.map((platform) => ({ term, platform, status: "hit",
        candidates: [{ title: `${term} closure listing on ${platform}`, url: `https://${platform === "web" ? "pages.example.com" : platform}/${term.toLowerCase()}` }] }))), gaps: [] }, null, 2) + "\n");
      // The closure follow-up is a fresh conversation that follows the accepted one: it carries that one's credit.
      const followup = beginConversation(seat, { followup: true, attempt: 1, key: "half-b" });
      assert.deepEqual(followup.carried, [accepted.current]);
      const before = validators.commonLawHalf(g.halfPath, doc);
      assert.equal(before.ok, false, "the closure cells were never served and the half still passed");
      assert.match(before.reason, /^grid_pages_unread:all \(4 of 4 cells/);
      const supp = await callTool({ grid_spec_path: suppSpec }, env);
      assert.doesNotMatch(supp, /ERROR/);
      assert.equal(validators.commonLawHalf(g.halfPath, doc).ok, true);
      assert.equal(readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").length, mainRows, "the main grid was served again");
      // The follow-up's own retry is fresh again: it carries the accepted conversation, never its failed predecessor.
      const retry = beginConversation(seat, { followup: true, attempt: 2, key: "half-b" });
      assert.deepEqual(retry.carried, [accepted.current]);
      assert.match(String(validators.commonLawHalf(g.halfPath, doc).reason), /^grid_pages_unread:1\/1 \(4 of 4 cells .*served to an earlier conversation/);
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });
}

test("a closure follow-up still short of pages leaves its cells recorded as not reviewed, and nothing else", () => {
  const g = recordedHalf({ terms: 1, perCell: 2 });
  try {
    const suppLedger = join(g.runDir, "common-law-grid.half-b.supp-closure.json");
    writeFileSync(suppLedger, JSON.stringify({ cells: [{ term: "QUILLMEREX", platform: "web", status: "hit", candidates: [{ title: "t", url: "https://pages.example.com/x" }] }], gaps: [] }) + "\n");
    assert.deepEqual(keepClosureUnreviewed(g.runDir, suppLedger, "invalid_file:x.md:platforms_missing:x"), [], "another failure was taken for an unread page");
    assert.equal(keepClosureUnreviewed(g.runDir, suppLedger, "invalid_file:x.md:grid_pages_unread:all (1 of 1 cells …)").length, 1);
    assert.equal(JSON.parse(readFileSync(unreviewedPath(suppLedger), "utf8")).cells.length, 1);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

// Stream fixtures in each engine's own shape, every word invented: the closing line of a served page arrives inside a
// tool result (Claude: a `user` event's `tool_result`; Codex: an `mcp_tool_call` item's result).
const claudeResult = (text) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text }] }] } });
const codexResult = (text) => JSON.stringify({ type: "item.completed", item: { id: "i1", type: "mcp_tool_call", server: "perplexity", tool: "perplexity_research", status: "completed", result: { content: [{ type: "text", text }] } } });

for (const [engine, shape] of [["anthropic-agent", claudeResult], ["openai-agent", codexResult]]) {
  test(`${engine}: a page the turn's readable session record shows never arrived earns no credit, by its id; one with no readable record is credited as unverified`, () => {
    const g = recordedHalf({ terms: 1, perCell: 2 });
    try {
      const seat = [g.halfPath];
      beginConversation(seat, { attempt: 1, key: "half-b" });
      // Every served row and every turn's window carries an explicit time, each strictly after the one before: taken from
      // the clock, a row written in the same millisecond as the next window's start fell inside both turns.
      const at = (sec) => () => new Date(Date.UTC(2026, 0, 1, 0, 0, sec)).toISOString();
      const since = at(0)();
      const cells = JSON.parse(readFileSync(g.ledgerPath, "utf8")).cells;
      const layout = [cells.slice(0, 5), cells.slice(5)];
      for (const part of [1, 2]) recordServedPage({ ledgerPath: g.ledgerPath, part, total: 2, cells: layout[part - 1], layout, now: at(part) });
      const stream = join(g.root, "stream.jsonl");
      // Part 2 was served and its call was killed: the session record holds part 1's result only.
      writeFileSync(stream, shape("[perplexity_research part 1/2 — …]\n[…]\n[end of part 1/2 — call perplexity_research again …]") + "\n");
      const m = markReceivedPages(seat, { file: stream, present: true }, { since, lines: streamLines });
      assert.deepEqual([m.received, m.unreceived, m.unverified, m.unreceivedIds.length], [1, 1, 0, 1]);
      const ids = readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").map((l) => JSON.parse(l).id);
      assert.deepEqual(m.unreceivedIds, [ids[1]], "the unreceived page is not named by its id");
      const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, cells));
      assert.match(String(v.reason), /^grid_pages_unread:2\/2 \(5 of 10 cells/, "a page the record shows never arrived was credited");
      // Served again in the same conversation, and this time the record shows it: accepted.
      const since2 = at(10)();
      recordServedPage({ ledgerPath: g.ledgerPath, part: 2, total: 2, cells: layout[1], layout, now: at(11) });
      writeFileSync(stream, shape("[end of part 2/2 — the candidates are complete once parts 1..2 are all read]") + "\n");
      assert.equal(markReceivedPages(seat, { file: stream, present: true }, { since: since2, lines: streamLines }).received, 1);
      assert.equal(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, cells)).ok, true);
      // No readable record for a later turn's page: credited, and counted apart as unverified.
      const since3 = at(20)();
      recordServedPage({ ledgerPath: g.ledgerPath, part: 1, total: 2, cells: layout[0], layout, now: at(21) });
      assert.deepEqual(markReceivedPages(seat, { file: null, present: false, reason: "not written: under the floor" }, { since: since3, lines: streamLines }),
        { received: 0, unreceived: 0, unverified: 1, unreceivedIds: [] });
      assert.equal(validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, cells)).ok, true);
      const counts = seatPageCounts(g.runDir, readFileSync(g.ledgerPath, "utf8"));
      assert.deepEqual(counts, { cells: 10, received: 10, unverified: 0, knownUnseen: 0, neverServed: 0, notReviewedHere: 0, unaccounted: 0 });
      // Nothing served to the seat in a turn: nothing to say.
      assert.equal(markReceivedPages(seat, { file: stream, present: true }, { since: "2999-01-01T00:00:00.000Z", lines: streamLines }), null);
    } finally { rmSync(g.root, { recursive: true, force: true }); }
  });
}

test("a run with no record of pages reports unknown, never none: no counts and no not-reviewed set", () => {
  const g = recordedHalf({ terms: 1, perCell: 2, stamped: false });
  try {
    assert.equal(seatPageCounts(g.runDir, readFileSync(g.ledgerPath, "utf8")), null);
    assert.equal(unreviewedCellKeys(g.runDir), null);
    const art = traceCommonLawCarry({ gridRaw: readFileSync(g.ledgerPath, "utf8"), findingsText: notesFor(g.halfPath, []),
      outcomes: { "common-law-half:b": { completed: true } }, unreviewed: unreviewedCellKeys(g.runDir), pages: seatPageCounts(g.runDir, readFileSync(g.ledgerPath, "utf8")) });
    assert.equal(art.pages, null);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("served only unverified pages, the counts say so rather than received", () => {
  const g = recordedHalf({ terms: 1, perCell: 2 });
  try {
    const cells = JSON.parse(readFileSync(g.ledgerPath, "utf8")).cells;
    beginConversation([g.halfPath], { attempt: 1, key: "half-b" });
    const since = "2026-01-01T00:00:00.000Z";
    recordServedPage({ ledgerPath: g.ledgerPath, part: 1, total: 1, cells, layout: [cells], now: () => "2026-01-01T00:00:01.000Z" });
    markReceivedPages([g.halfPath], { file: null, present: false, reason: "not written" }, { since, lines: streamLines });
    assert.deepEqual(seatPageCounts(g.runDir, readFileSync(g.ledgerPath, "utf8")),
      { cells: 10, received: 0, unverified: 10, knownUnseen: 0, neverServed: 0, notReviewedHere: 0, unaccounted: 0 });
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("a run whose searches are its own AI program's: the prepared ledger's pages are recorded the same way, and nothing is prepared again", async () => {
  const g = recordedHalf();
  try {
    writeFileSync(driverDir(g.runDir, "run-choices.json"), JSON.stringify({ research: "own" }) + "\n");
    const env = { ...envOf(g, { CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) }), PERPLEXITY_API_KEY: "" };
    const p1 = await callTool({ grid_spec_path: g.specPath }, env);
    assert.doesNotMatch(p1, /ERROR/, `the prepared grid was not served: ${p1.slice(0, 200)}`);
    const p2 = await callTool({ grid_spec_path: g.specPath, part: 2 }, env);
    const v = validators.commonLawHalf(g.halfPath, notesFor(g.halfPath, [...cellsIn(p1), ...cellsIn(p2)]));
    assert.match(String(v.reason), new RegExp(`^grid_pages_unread:3,`), "an own-search review short of pages passed");
    assert.equal(readFileSync(servedPagesPath(g.ledgerPath), "utf8").trim().split("\n").length, 2);
    assert.equal(existsSync(driverDir(g.runDir, "own-questions")), false, "the driver was asked to prepare a grid it had prepared");
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

test("the trace keeps apart results no review received and results only an earlier conversation received", () => {
  const g = recordedHalf({ terms: 2, perCell: 2 });
  try {
    const seat = [g.halfPath];
    const cells = JSON.parse(readFileSync(g.ledgerPath, "utf8")).cells;
    beginConversation(seat, { attempt: 1, key: "half-b" });
    recordServedPage({ ledgerPath: g.ledgerPath, part: 1, total: 2, cells: cells.slice(0, 10), layout: [cells.slice(0, 10), cells.slice(10)] });
    beginConversation(seat, { attempt: 2, key: "half-b" });   // cold: served nothing
    recordUnreviewed(g.runDir, g.ledgerPath, readFileSync(g.ledgerPath, "utf8"));
    const art = traceCommonLawCarry({ gridRaw: readFileSync(g.ledgerPath, "utf8"), findingsText: notesFor(g.halfPath, cells),
      outcomes: { "common-law-half:b": { completed: true } }, unreviewed: unreviewedCellKeys(g.runDir) });
    assert.deepEqual([art.by_reason["findings:not-reviewed-here"], art.by_reason["findings:never-served"]], [20, 20]);
  } finally { rmSync(g.root, { recursive: true, force: true }); }
});

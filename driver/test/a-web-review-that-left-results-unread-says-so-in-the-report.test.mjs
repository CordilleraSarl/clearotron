// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A WEB REVIEW THAT LEFT RESULTS UNREAD SAYS SO IN THE REPORT, IN THE OWNER'S WORDS, AND ONLY WHERE THE RECORD PROVES IT.
//
// When the web review is kept after its attempts with results it was never served, the cells are recorded as not
// reviewed (grid-pages.mjs). The report now carries one coverage row saying how many of the searches that returned
// results went unreviewed, in the sentence the owner approved word for word (2026-12-17). It is drawn only from the run's
// own record of the pages served: no record, an unreadable one, or a run from before the record draws nothing. A search
// that did not run keeps its own line and is never counted here. Every term, host and listing below is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { injectWebReviewCoverage } from "../coverage-rows-run.mjs";
import { recordServedPage, recordUnreviewed, beginConversation, unreviewedPath } from "../grid-pages.mjs";
import { codexToolAnswerBytes } from "../engine/mcp/codex-config.mjs";
import { coverageGrid } from "../publish/render.mjs";
import { leftOpenMarkdown } from "../left-open-md.mjs";

// The owner's approved sentence, written out here rather than read from the strings file, so a change to either is seen.
const approved = (n, m) => `Results from ${n} of the ${m} web searches that returned results were not reviewed; the web findings draw only on the rest.`;
// Every search unreviewed: no rest, so the sentence ends at the semicolon, and no word is added (decided 2026-12-17).
const noneReviewed = (m) => `Results from ${m} of the ${m} web searches that returned results were not reviewed.`;
const HEAD = "Web results review";
const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..", "engine", "mcp", "perplexity-server.mjs");
const NO_NETWORK = "data:text/javascript,globalThis.fetch = async () => { throw new Error('this test refuses the network'); };";

// A run after the merge: the canonical spec (stamped or not), the merged ledger with `hit` cells carrying candidates,
// cells that returned nothing, and one search that did not run (a gap), and a findings file with a search-gap row already.
function run({ stamped = true, hits = 10 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "web-review-row-"));
  const dir = join(root, "studio", "clearance-search", "run-under-test");
  mkdirSync(driverDir(dir), { recursive: true });
  const P = paths(dir);
  const terms = ["QUILLMEREA", "QUILLMEREB"], platforms = ["web", "shop.example.com", "store.example.net", "games.example.org", "market.example.io", "apps.example.com", "toys.example.com"];
  const cells = terms.flatMap((term) => platforms.map((platform) => ({ term, platform, status: "hit",
    candidates: [{ title: `${term} listing on ${platform}`, url: `https://${platform === "web" ? "pages.example.com" : platform}/${term.toLowerCase()}` }] })));
  cells.forEach((c, i) => { if (i >= hits) { c.status = "empty"; c.candidates = []; } });
  // The search that did not run is a gap row for each dictated cell on that platform, as the reconciled ledger records it.
  const ledger = { cells, gaps: terms.map((term) => ({ term, platform: "crafts.example.net", error: "the search did not complete" })) };
  writeFileSync(P.commonLawGrid, JSON.stringify(ledger, null, 2) + "\n");
  writeFileSync(P.gridSpec, JSON.stringify({ terms, platforms: [...platforms, "crafts.example.net"], output_path: P.commonLawGrid, ledger_required: true,
    ...(stamped ? { pages_required: true } : {}) }, null, 2) + "\n");
  const gapRow = { area: "Marketplace / web", state: "coverage-limited", note: "One marketplace search did not complete: crafts.example.net." };
  writeFileSync(P.findings, JSON.stringify({ schema_version: 7, rated_under_framework: "house-default", findings: [], coverage: [gapRow] }) + "\n");
  return { root, dir, P, cells, gapRow, ledgerRaw: () => readFileSync(P.commonLawGrid, "utf8") };
}
const coverage = (P) => JSON.parse(readFileSync(P.findings, "utf8")).coverage;
const events = (dir) => { try { return readFileSync(driverDir(dir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "web-review-coverage"); } catch { return []; } };

// The review was served the first `shown` cells with results; the sweep kept the rest as not reviewed.
function reviewed(r, shown) {
  const owed = r.cells.filter((c) => c.candidates.length);
  beginConversation([join(r.dir, "common-law-findings.md")], { attempt: 1, key: "common-law" });
  if (shown) recordServedPage({ ledgerPath: r.P.commonLawGrid, part: 1, total: 1, cells: owed.slice(0, shown), layout: [owed.slice(0, shown)] });
  return recordUnreviewed(r.dir, r.P.commonLawGrid, r.ledgerRaw());
}

test("PARTIAL: 3 of the 10 searches that returned results were not reviewed — the row says so, word for word, beside the search-gap line", () => {
  const r = run();
  try {
    assert.equal(reviewed(r, 7).length, 3);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow, { area: HEAD, state: "coverage-limited", note: approved(3, 10) }],
      "the row is not the owner's sentence, or the search-gap line was touched or merged into it");
    assert.deepEqual(events(r.dir).at(-1), { ...events(r.dir).at(-1), proved: true, notReviewed: 3, withResults: 10 });
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("SERVED NOTHING: a review that received no page at all is reported as every search unreviewed, from the not-reviewed record alone", () => {
  const r = run();
  try {
    assert.equal(reviewed(r, 0).length, 10);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow, { area: HEAD, state: "open", note: noneReviewed(10) }],
      "the worst case, nothing received, drew no row, or claimed a rest it does not have");
    assert.doesNotMatch(coverage(r.P).at(-1).note, /draw only on the rest/);
    assert.deepEqual(events(r.dir).map((e) => [e.proved, e.notReviewed, e.withResults]), [[true, 10, 10]]);
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("COUNTS: only searches that returned results count; empty searches and the search that did not run are never in M", () => {
  const r = run({ hits: 6 });
  try {
    reviewed(r, 4);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.equal(coverage(r.P).at(-1).note, approved(2, 6));
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("FULL: every search with results reached the review — no row", () => {
  const r = run();
  try {
    reviewed(r, 10);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow]);
    assert.equal(events(r.dir).at(-1).notReviewed, 0);
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("ABSENT: no record of the pages served proves nothing — no row, and the run log says it was not proved", () => {
  const r = run();
  try {
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow]);
    assert.deepEqual(events(r.dir).map((e) => e.proved), [false]);
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("LEGACY: a run whose spec never asked for the record gets no row and no event, whatever is on disk", () => {
  const r = run({ stamped: false });
  try {
    reviewed(r, 7);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow]);
    assert.equal(events(r.dir).length, 0);
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("UNREADABLE: a not-reviewed record that cannot be read proves nothing — no row", () => {
  const r = run();
  try {
    reviewed(r, 7);
    writeFileSync(unreviewedPath(r.P.commonLawGrid), "{ torn");
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow]);
    assert.equal(events(r.dir).at(-1).proved, false);
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("INTERRUPTED: cells sent but never received, and cells only an earlier conversation read, both count as not reviewed", () => {
  const r = run();
  try {
    const owed = r.cells.filter((c) => c.candidates.length);
    const seat = [join(r.dir, "common-law-findings.md")];
    beginConversation(seat, { attempt: 1, key: "common-law" });
    recordServedPage({ ledgerPath: r.P.commonLawGrid, part: 1, total: 2, cells: owed.slice(0, 8), layout: [owed.slice(0, 8), owed.slice(8)] });
    beginConversation(seat, { attempt: 2, key: "common-law" });   // a cold rerun: only the last 2 reach it
    recordServedPage({ ledgerPath: r.P.commonLawGrid, part: 2, total: 2, cells: owed.slice(8), layout: [owed.slice(0, 8), owed.slice(8)] });
    const kept = recordUnreviewed(r.dir, r.P.commonLawGrid, r.ledgerRaw());
    assert.deepEqual([...new Set(kept.map((c) => c.seen))], ["earlier-conversation"]);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.equal(coverage(r.P).at(-1).note, approved(8, 10));
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

test("REPEAT: a second pass adds nothing; a pass after more went unreviewed replaces the row; one after none removes it", () => {
  const r = run();
  try {
    reviewed(r, 7);
    injectWebReviewCoverage(r.P, r.dir, () => {});
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.equal(coverage(r.P).filter((c) => c.area === HEAD).length, 1, "the row was added twice");
    // A closure append: two more cells with results, never served.
    const ledger = JSON.parse(r.ledgerRaw());
    ledger.cells.slice(10, 12).forEach((c) => { c.status = "hit"; c.candidates = [{ title: `${c.term} late listing`, url: `https://late.example.com/${c.platform}` }]; });
    writeFileSync(r.P.commonLawGrid, JSON.stringify(ledger, null, 2) + "\n");
    recordUnreviewed(r.dir, r.P.commonLawGrid, r.ledgerRaw());
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P).filter((c) => c.area === HEAD).map((c) => c.note), [approved(5, 12)]);
    // Everything later reached a review, and the record says so: the row goes, the search-gap line stays.
    rmSync(unreviewedPath(r.P.commonLawGrid));
    injectWebReviewCoverage(r.P, r.dir, () => {});
    assert.deepEqual(coverage(r.P), [r.gapRow]);
  } finally { rmSync(r.root, { recursive: true, force: true }); }
});

// The real research server over stdio at each engine's part size, on the merged ledger: the review reads part 1 only.
function callTool(args, env) {
  return new Promise((resolve, reject) => {
    // THE NETWORK IS REFUSED in the server's process: a fixture the server does not read as a saved grid fails here, loudly,
    // and never reaches the research service.
    const child = spawn(process.execPath, ["--import", NO_NETWORK, SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PERPLEXITY_API_KEY: "placeholder-not-a-key", ...env } });
    let buf = "", text = null;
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
        try { const m = JSON.parse(line); if (m.id === 2) text = m.result?.content?.[0]?.text ?? ""; } catch { /* non-json */ }
      }
      if (text !== null) { clearTimeout(timer); done(); }
    });
    child.on("error", reject);
    for (const q of [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "perplexity_research", arguments: args } }]) child.stdin.write(JSON.stringify(q) + "\n");
  });
}
const cellsIn = (text) => { const s = text.indexOf("\n[", text.indexOf("Candidates from ")); const e = text.includes("\n[end of part") ? text.indexOf("\n[end of part") : text.length; return JSON.parse(text.slice(s + 1, e)); };

for (const [engine, extra] of [["anthropic-agent part size", {}], ["openai-agent part size", { CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) }]]) {
  test(`BOTH ENGINE PATHS, ${engine}: a review that read part 1 alone is reported with the cells on the parts it never received`, async () => {
    const r = run();
    try {
      // Long listings, so the grid is served in parts at both sizes.
      const ledger = JSON.parse(r.ledgerRaw());
      for (const c of ledger.cells) if (c.candidates.length) c.candidates = Array.from({ length: 60 }, (_, i) => ({ title: `${c.term} listing ${i + 1} on ${c.platform}, a page title of ordinary length`, url: `https://${c.platform === "web" ? "pages.example.com" : c.platform}/${c.term.toLowerCase()}/item-${i + 1}` }));
      writeFileSync(r.P.commonLawGrid, JSON.stringify(ledger, null, 2) + "\n");
      beginConversation([join(r.dir, "common-law-findings.md")], { attempt: 1, key: "common-law" });
      const p1 = await callTool({ grid_spec_path: r.P.gridSpec }, { HOME: join(r.root, "home"), CLEAROTRON_BAND_RUN_DIR: r.dir, ...extra });
      assert.doesNotMatch(p1, /ERROR/, `the saved grid was not served: ${p1.slice(0, 160)}`);
      assert.match(p1, /Grid ALREADY RECORDED/);
      assert.match(p1, /part 1\/\d+/, "the fixture no longer needs parts");
      const read = cellsIn(p1).length;
      recordUnreviewed(r.dir, r.P.commonLawGrid, r.ledgerRaw());
      injectWebReviewCoverage(r.P, r.dir, () => {});
      assert.equal(coverage(r.P).at(-1).note, approved(10 - read, 10));
    } finally { rmSync(r.root, { recursive: true, force: true }); }
  });
}

test("WHAT THE READER SEES: the page draws the row under its head with the sentence, the Markdown as a bold head and the sentence", () => {
  const row = { area: HEAD, state: "coverage-limited", note: approved(3, 10) };
  const html = coverageGrid([row]);
  assert.match(html, /<div class="ct">Web results review <span class="cst">· Partially covered<\/span><\/div><div class="cd">Results from 3 of the 10 web searches that returned results were not reviewed; the web findings draw only on the rest\.<\/div>/);
  assert.match(leftOpenMarkdown([row]), /- \*\*Web results review\*\*: Results from 3 of the 10 web searches that returned results were not reviewed; the web findings draw only on the rest\./);
  // Every search unreviewed: both displays end the sentence at the semicolon, as a full stop.
  // ...and the row is an open item, not partly covered: nothing of the review was covered.
  const all = { area: HEAD, state: "open", note: noneReviewed(10) };
  assert.match(coverageGrid([all]), /<div class="covgh">Open item <span class="covgn">\(1\)<\/span><\/div><div class="cov"><div class="covcell [^"]+"><div class="ck">[^<]*<\/div><div><div class="ct">Web results review <span class="cst">· Open item<\/span><\/div><div class="cd">Results from 10 of the 10 web searches that returned results were not reviewed\.<\/div>/);
  assert.doesNotMatch(coverageGrid([all]), /Partially covered/);
  assert.match(leftOpenMarkdown([all]), /\*\*Open item \(1\)\*\*\n\n- \*\*Web results review\*\*: Results from 10 of the 10 web searches that returned results were not reviewed\.(\n|$)/);
  assert.doesNotMatch(leftOpenMarkdown([all]), /Partially covered/);
  // Some reviewed: the row stays partly covered, on both displays.
  assert.match(coverageGrid([row]), /<div class="covgh">Partially covered <span class="covgn">\(1\)<\/span>/);
  assert.match(leftOpenMarkdown([row]), /\*\*Partially covered \(1\)\*\*/);
  assert.doesNotMatch(coverageGrid([all]) + leftOpenMarkdown([all]), /draw only on the rest/);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WRITER IS SENT ITS DECISIONS WITHIN A BOUND, AND CAN READ EVERY ONE OF THEM WHOLE.
//
// A product that takes no groups decides each owner on its own, so a crowded register gives the record a concern per owner,
// nearly all of them set aside. Whole, their blocks outgrow what one writer session holds. The block is whole while it fits
// the budget, byte for byte as before; past it, it is shortened in a fixed order, and the whole record is written beside the
// run's artifacts, one concern per line, where the run-artifact search hands back any entry whole by its key. Every input
// below is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decisionFirst, decisionsForWriter, estimateTokens, searchableDecisions, writerDecisions, writerDecisionsFiles, writerDecisionsPlan, WRITER_DECISIONS_BUDGET_TOKENS, WRITER_DECISIONS_FILE } from "../concern-record-run.mjs";
import { dictatedPaths, findStrayArtifacts } from "../stray-artifacts.mjs";
import { renderConcern } from "../concern-record.mjs";
import { paths } from "../run-record.mjs";
import { searchRunArtifacts } from "../skeptic-search.mjs";
import { allowedToolsFor, buildGatherMcpConfig, toolGroupsForStage } from "../engine/mcp/gather-config.mjs";
import { renderCodexConfigToml } from "../engine/mcp/codex-config.mjs";

const DIRS = [];
after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });
const runPaths = () => { const d = mkdtempSync(join(tmpdir(), "writer-bound-")); DIRS.push(d); mkdirSync(join(d, "_driver"), { recursive: true }); return paths(d); };
const decisionFiles = (P) => readdirSync(P.runDir).filter((f) => f.startsWith("concern-decisions")).sort();
const refOf = (record, c) => `[d${record.concerns.indexOf(c) + 1}]`;
const entryOf = (record, c) => `${refOf(record, c)} ${decisionFirst(c)}`;
// The answer size Codex gives a tool server, the smaller of the two engines': the search's whole-line cap follows it.
const CODEX_ANSWER_BYTES = "36000";
/** Every line the search hands back for one exact term, across the files the block names, at the engine's answer size. */
const lookUp = (P, files, term) => {
  const was = process.env.CLEAROTRON_TOOL_ANSWER_BYTES;
  process.env.CLEAROTRON_TOOL_ANSWER_BYTES = CODEX_ANSWER_BYTES;
  try {
    return files.flatMap((file) => { const r = searchRunArtifacts(P.runDir, { file, terms: [term] }); assert.ok(!r.refused, r.refused); assert.equal(r.truncated, false, `${term}: the answer was cut`); return r.matches.map((m) => m.text); });
  } finally { if (was === undefined) delete process.env.CLEAROTRON_TOOL_ANSWER_BYTES; else process.env.CLEAROTRON_TOOL_ANSWER_BYTES = was; }
};
/** A decision's whole entry, read back by its reference: its first line and, for a long one, each later part by its own. */
const readBack = (P, files, record, c) => {
  const ref = refOf(record, c), num = ref.slice(1, -1);
  const first = lookUp(P, files, ref);
  for (const t of first) assert.ok(t.startsWith(`${ref} `) || t.startsWith("[findings "), `${ref} matched another concern's line`);
  const own = first.filter((t) => t.startsWith(`${ref} `));
  assert.equal(own.length, 1, `${ref}: ${own.length} first lines`);
  const m = own[0].match(/^\[d\d+\] part 1 of (\d+) \|\| /);
  if (!m) return own[0];
  let text = own[0].slice(m[0].length);
  for (let k = 2; k <= Number(m[1]); k++) {
    const got = lookUp(P, files, `[${num} part ${k} of ${m[1]}]`);
    assert.equal(got.length, 1, `${ref} part ${k}: ${got.length} lines`);
    text += got[0].slice(`[${num} part ${k} of ${m[1]}] || `.length);
  }
  return `${ref} ${text}`;
};

// A deterministic invented word, so two runs of this file build the same record.
const SYL = ["ka", "lo", "mi", "ren", "tas", "vo", "qui", "zel", "pra", "dun", "sil", "bor", "nev", "quo", "ta", "mar"];
const word = (n) => { let s = "", k = n + 7; for (let i = 0; i < 3; i++) { s += SYL[k % SYL.length]; k = Math.floor(k / SYL.length) + i * 5 + 3; } return s[0].toUpperCase() + s.slice(1); };
const SENTENCE = "The goods of this filing sit apart from the client's software and services, the marks differ in their first element, and nothing the run holds joins this owner to any use in the client's market or channel.";
const reasons = (n) => `${SENTENCE} ${SENTENCE.slice(0, 120 + (n % 60))}`;   // about 360 characters, as set-aside reasons run
const WHY = "nothing in this concern meets the client's goods, and no use of the mark in the client's market is on record.";   // about 100
const RUN_FLAGS = [
  "the register answered every ordered class, and its counts for the wider forms were read rather than assumed; no crowd was set aside without its count.",
  "the web reader found no use of the name in the client's field in the market searched, and its pages are on the run for the writer to cite.",
  "the owner checks the decision asked are held on the run, each with the answer the register gave, and none of them is still open.",
];

function concern(i, { outcome = "set-aside", records = 1, monitor = false, open = false, page = false } = {}) {
  const key = page ? `page:example-${i}.test` : `owner:${word(i).toLowerCase()}-${i}`;
  const recs = page ? [] : Array.from({ length: records }, (_, k) => ({ id: `r${k + 1}`, uri: `/mark/cn/EX${String(i).padStart(6, "0")}${k}`, why: "by-name",
    status: k % 3 ? "Pending" : "Registered", trademark: `${word(i + k).toUpperCase()} ${word(i * 3 + k).toUpperCase()}` }));
  const decision = outcome === "finding"
    ? { outcome, band: i % 2 ? "High" : "Medium", changesAdvice: { value: true, why: "the live filing covers the client's goods." }, reasons: reasons(i), for: recs.map((r) => r.id) }
    : { outcome, changesAdvice: { value: false, why: WHY }, reasons: reasons(i), against: recs.map((r) => r.id),
      ...(monitor ? { monitor: "a renewal or a new filing in the ordered classes would reopen this concern." } : {}),
      ...(open ? { open: ["the filing's goods in class 42 are not on file."] } : {}) };
  return {
    concernKey: key,
    owner: { name: page ? null : `${word(i)} ${word(i + 1)} Co., Ltd.`, aliases: [], identified: page ? "unverified" : "register" },
    evidence: { pages: page ? [{ id: "p1", url: `https://example-${i}.test/`, key: `example-${i}.test`, title: "An invented page", labels: [], use: null, type: null, rows: [] }] : [], records: recs, groups: [] },
    riskSignal: null, contrary: [], coverage: [{ id: "k1", kind: "register-owner-search", status: "not-searched" }, { id: "k2", kind: "owner-use", status: "not-searched" }],
    flags: RUN_FLAGS.map((text, k) => ({ id: `f${k + 1}`, ref: null, text, scope: "run" })),
    decision, writer: null, review: null,
  };
}

// AT A CROWDED SEARCH'S SHAPE: 1,234 owner concerns, 911 of them with one filing, and 5 pages; 3 in 100 are findings, and
// 6 in 100 of the set-asides carry a monitor.
function crowded() {
  const sizes = [[7, 0], [911, 1], [217, 2], [52, 3], [25, 4], [22, 6]];
  const concerns = [];
  let i = 0;
  for (const [n, records] of sizes) for (let k = 0; k < n; k++, i++) {
    concerns.push(concern(i, { outcome: i % 33 === 0 ? "finding" : "set-aside", records: Math.max(1, records), monitor: i % 17 === 0, open: i % 37 === 0 }));
  }
  for (let k = 0; k < 5; k++, i++) concerns.push(concern(i, { page: true }));
  return { schema: "concern-record/test", scale: [], forms: [], run: { nameAssessment: "an invented assessment of the proposed name", coverageJudgement: { sufficient: true, reason: "every ordered slice was read", gaps: [] },
    overallPosition: { third_party_rights: { read: "invented", token: "moderate" } } }, concerns, history: [] };
}
function small(n = 62) {
  const concerns = Array.from({ length: n }, (_, i) => concern(i, { outcome: i % 2 ? "finding" : "set-aside", records: 1 + (i % 3), monitor: i % 5 === 0 }));
  return { ...crowded(), concerns };
}

test("a record that fits is sent whole, byte for byte as the whole block, and leaves no file beside the run", () => {
  for (const record of [small(), small(150), small(400)]) {
    const plan = writerDecisionsPlan(record);
    assert.equal(plan.tier, 0);
    assert.equal(plan.text, decisionsForWriter(record), "the block a smaller order is sent is the whole block");
    assert.ok(estimateTokens(plan.text) <= WRITER_DECISIONS_BUDGET_TOKENS);
    const P = runPaths();
    assert.equal(writerDecisions(P, record), decisionsForWriter(record));
    assert.deepEqual(decisionFiles(P), [], "no whole-record file for a block sent whole");
  }
});

test("the token estimate is an upper one: above the o200k count for English, Han, Hangul and kana alike", () => {
  // o200k counts measured 2027-01-01: English prose about 4.2 bytes a token; Han 1.9 tokens a character, Hangul 2.2, kana 1.2.
  const en = "The goods of this filing sit apart from the client's software and services. ".repeat(100);
  assert.ok(estimateTokens(en) >= Math.ceil(Buffer.byteLength(en) / 4.2));
  for (const [cp, perChar] of [[0x4e2d, 1.9], [0xac00, 2.2], [0x30a2, 1.2]]) {
    const t = String.fromCodePoint(cp).repeat(1000);
    assert.ok(estimateTokens(t) >= Math.ceil(1000 * perChar), `U+${cp.toString(16)}`);
  }
  assert.ok(estimateTokens("\u{20000}") >= 4, "a four-byte character is counted at a token a byte");
});

test("a crowded record is sent within the budget: every finding whole, every kept set-aside whole, every other set-aside on one line", () => {
  const record = crowded();
  const whole = decisionsForWriter(record);
  assert.ok(estimateTokens(whole) > WRITER_DECISIONS_BUDGET_TOKENS, "guard: the invented record does not exceed the budget whole");
  const plan = writerDecisionsPlan(record);
  assert.equal(plan.tier, 1);
  assert.ok(estimateTokens(plan.text) <= WRITER_DECISIONS_BUDGET_TOKENS, `sent ${estimateTokens(plan.text)} tokens`);
  assert.ok(plan.text.includes("Each decision listed below is recorded whole in the file, as it was made"), "the block does not say the shortening is of the message");
  for (const c of record.concerns.filter((x) => x.decision)) assert.ok(plan.text.includes(`[${c.concernKey}]`), `${c.concernKey} is missing from the block`);
  for (const c of record.concerns.filter((x) => x.decision?.outcome === "finding")) assert.ok(plan.text.includes(renderConcern(c)), `${c.concernKey}: a finding is not whole`);
  const kept = record.concerns.filter((x) => x.decision?.outcome === "set-aside" && (x.decision.monitor || x.decision.open));
  assert.ok(kept.some((c) => c.decision.open) && kept.some((c) => c.decision.monitor), "guard: no set-aside carries a monitor or an open point");
  for (const c of kept) assert.ok(plan.text.includes(renderConcern(c)), `${c.concernKey}: a set-aside with a monitor or an open point is not whole`);
  for (const c of record.concerns.filter((x) => x.decision?.outcome === "set-aside" && !x.decision.monitor && !x.decision.open)) {
    const at = plan.text.indexOf(`[${c.concernKey}]`);
    const end = plan.text.indexOf("\n", at);
    const line = plan.text.slice(at, end === -1 ? undefined : end);
    assert.ok(line.includes(c.owner.name ?? "(no name)"), `${c.concernKey}: the owner is missing`);
    for (const r of c.evidence.records) assert.ok(line.includes(`${r.id} ${r.uri}`), `${c.concernKey}: a record is missing`);
    assert.ok(line.includes("changes the advice: no") && line.includes(WHY), `${c.concernKey}: the answer on the advice is missing`);
    assert.ok(line.endsWith(` — ${refOf(record, c)}`), `${c.concernKey}: the line does not end with its reference`);
  }
  assert.equal(plan.counts.setAsideWhole + plan.counts.setAsideListed, plan.counts.setAside);
});

test("the whole record beside the run holds every decision whole, decision first, and its reference finds it alone, whatever its key", () => {
  const record = crowded(), P = runPaths();
  const sent = writerDecisions(P, record);
  assert.ok(sent.includes(WRITER_DECISIONS_FILE), "the block does not name where the whole record is");
  assert.deepEqual(decisionFiles(P), [WRITER_DECISIONS_FILE]);
  assert.equal(readFileSync(join(P.runDir, WRITER_DECISIONS_FILE), "utf8"), searchableDecisions(record).join(""));
  // A key that is the start of another's, and one too long to be a search term, are found by their reference all the same.
  const decided = record.concerns.filter((x) => x.decision);
  decided[6].concernKey = `${decided[5].concernKey}-annex`;   // one key the start of another, as owner keys can be
  decided[8].concernKey = `${decided[7].concernKey}0`;
  const nested = decided.filter((c) => record.concerns.some((o) => o !== c && o.concernKey.startsWith(c.concernKey)));
  assert.ok(nested.length, "guard: no key is the start of another");
  const long = decided.find((c) => c.decision.outcome === "set-aside" && !c.decision.monitor && !c.decision.open);
  long.concernKey = `owner:${"longer-than-any-search-term-".repeat(4)}${record.concerns.indexOf(long)}`;
  // Renamed keys are other concerns, and a run keeps each key's reference (assignReferences), so the renamed record is
  // written as its own run, where the references are the places in its list again.
  const P2 = runPaths();
  writerDecisions(P2, record);
  for (const c of [...decided.filter((_, k) => k % 61 === 0), ...nested.slice(0, 5), long, decided.at(-1)]) {
    assert.equal(readBack(P2, [WRITER_DECISIONS_FILE], record, c), entryOf(record, c), `${c.concernKey}: not handed back whole and alone`);
  }
  // Every line of the rendering is in the entry, the decision before the evidence.
  for (const c of decided.filter((_, k) => k % 97 === 0)) {
    const e = decisionFirst(c);
    for (const l of renderConcern(c).split("\n")) assert.ok(e.includes(l), `${c.concernKey}: a line of the decision is missing`);
    assert.ok(e.indexOf("  decision: ") < e.indexOf("  r1 ") || !e.includes("  r1 "), `${c.concernKey}: the evidence comes before the decision`);
  }
  const events = [P, P2].flatMap((x) => readFileSync(x.run, "utf8").trim().split("\n")).map((l) => JSON.parse(l)).filter((e) => e.event === "writer-decisions-shortened");
  assert.equal(events.length, 2, "a shortening is not on the run log");
  assert.ok(events.every((e) => e.tier === 1));
});

test("an entry longer than one search answer, in any script, is read back whole across its parts, and in split files too", () => {
  for (const script of ["latin", "han"]) {
    const record = crowded(), P = runPaths();
    const big = record.concerns.find((c) => c.decision?.outcome === "set-aside");
    big.evidence.records = Array.from({ length: 700 }, (_, k) => ({ id: `r${k + 1}`, uri: `/mark/cn/EX9${String(k).padStart(6, "0")}`, why: "by-name", status: "Registered",
      trademark: script === "han" ? String.fromCodePoint(0x4e00 + k, 0x4e80 + k, 0x4f00 + k) : `${word(k).toUpperCase()} MARK` }));
    const sent = writerDecisions(P, record, { partBytes: 200_000 });
    const files = decisionFiles(P);
    assert.ok(files.length > 3, `${files.length} files`);
    for (const f of files) assert.ok(sent.includes(f), `${f} is not named in the block`);
    const text = readBack(P, files, record, big);
    assert.equal(text, entryOf(record, big), `${script}: the long entry is not whole`);
    assert.match(readFileSync(join(P.runDir, files.find((f) => readFileSync(join(P.runDir, f), "utf8").includes(`${refOf(record, big)} part 1 of `))), "utf8"), /part 1 of \d+ \|\| /);
    for (const f of files) for (const l of readFileSync(join(P.runDir, f), "utf8").split("\n")) assert.ok(Buffer.byteLength(l) <= 20_000, `${script}: a line of ${Buffer.byteLength(l)} bytes`);
    const last = record.concerns.filter((x) => x.decision?.outcome === "set-aside").at(-1);
    assert.equal(readBack(P, files, record, last), entryOf(record, last), "the last decision of the last file is not found whole");
  }
});

test("a later pass rewrites the record as it is now, keeps every file a session was told of, and the references do not move", () => {
  const record = crowded(), P = runPaths();
  writerDecisions(P, record, { partBytes: 200_000 });
  const before = decisionFiles(P);
  const c = record.concerns.find((x, i) => i > 70 && x.decision?.outcome === "set-aside" && !x.decision.monitor && !x.decision.open);
  const ref = refOf(record, c);
  // A return clears another concern's decision: the references of the rest stay what they were.
  const cleared = record.concerns.find((x) => x.decision?.outcome === "set-aside" && x !== c && record.concerns.indexOf(x) < record.concerns.indexOf(c));
  cleared.decision = null;
  c.decision = { ...c.decision, changesAdvice: { value: false, why: "decided again after a return: the goods were read and differ." } };
  writerDecisions(P, record);   // the default part size would need one file
  for (const f of before) assert.ok(decisionFiles(P).includes(f), `${f}, named in an earlier message, is gone`);
  assert.equal(refOf(record, c), ref);
  assert.equal(readBack(P, decisionFiles(P), record, c), entryOf(record, c), "the files still hold the earlier decision");
  assert.equal(writerDecisions(P, record), writerDecisions(P, record), "the same record builds the same block twice");
  // Back under the budget: the block is whole, and the files are rewritten from the record as it is now, not left stale.
  const fits = small();
  assert.equal(writerDecisions(P, fits), decisionsForWriter(fits));
  for (const f of before) assert.ok(decisionFiles(P).includes(f), `${f} is gone once the block fits`);
  const all = decisionFiles(P).map((f) => readFileSync(join(P.runDir, f), "utf8")).join("");
  assert.ok(!all.includes(c.concernKey), "a decision no longer in the record is still in the files");
  assert.ok(fits.concerns.filter((x) => x.decision).every((x) => all.includes(`[${x.concernKey}]`)));
});

test("the stray-file sweep expects the files the writer's pass logged, and still reports a look-alike it did not write", () => {
  const record = crowded(), P = runPaths();
  writerDecisions(P, record, { partBytes: 200_000 });
  const files = writerDecisionsFiles(P.runDir);
  assert.deepEqual([...files].sort(), decisionFiles(P));
  const dictated = dictatedPaths(P);
  for (const f of files) assert.ok(dictated.has(`${P.runDir}/${f}`), `${f} is not expected`);
  writeFileSync(join(P.runDir, "concern-decisions-99.md"), "x\n");
  const strays = findStrayArtifacts(readdirSync(P.runDir).filter((f) => f.endsWith(".md")), dictated, { runDir: P.runDir }).map((s) => s.name);
  assert.ok(strays.includes("concern-decisions-99.md"), "a file the writer did not write is not reported");
  for (const f of files) assert.ok(!strays.includes(f), `${f} is reported as a stray`);
});

test("past the set-aside tiers the bound still holds, the most serious findings stay whole, and every finding can be found", () => {
  const record = crowded();
  record.scale = ["Low", "Medium", "High"];
  for (const budget of [40_000, 15_000, 1_500]) {
    const plan = writerDecisionsPlan(record, { budget });
    assert.ok(estimateTokens(plan.text) <= budget, `budget ${budget}: sent ${estimateTokens(plan.text)}`);
    assert.ok(plan.tier >= 2, `budget ${budget}: tier ${plan.tier}`);
    assert.ok(plan.text.includes(WRITER_DECISIONS_FILE), `budget ${budget}: the block does not name the whole record`);
    const findings = record.concerns.filter((x) => x.decision?.outcome === "finding");
    if (plan.tier === 3) {
      const wholeBands = findings.filter((f) => plan.text.includes(renderConcern(f))).map((f) => f.decision.band);
      const listedBands = findings.filter((f) => !plan.text.includes(renderConcern(f))).map((f) => f.decision.band);
      if (wholeBands.length && listedBands.length) assert.ok(!(wholeBands.includes("Medium") && listedBands.includes("High")), "a Medium finding kept whole over a High one");
    }
    if (plan.tier === 4) assert.match(plan.text, new RegExp(`the other ${plan.counts.leftOut} are left out of this message only`));
    for (const c of record.concerns.filter((x) => x.decision)) assert.ok(!plan.text.includes(`${c.concernKey},`) || plan.text.includes(`[${c.concernKey}]`), `${c.concernKey} printed bare`);
  }
});

test("at the floor, on a record with more than fifty findings and a split entry, every finding is found through the index lines", () => {
  const record = crowded();
  for (const [i, c] of record.concerns.entries()) if (i % 10 === 3 && c.decision?.outcome === "set-aside") {
    c.decision = { outcome: "finding", band: i % 20 === 3 ? "High" : "Medium", changesAdvice: { value: true, why: "the live filing covers the client's goods." }, reasons: c.decision.reasons, for: c.evidence.records.map((r) => r.id) };
  }
  const findings = record.concerns.filter((x) => x.decision?.outcome === "finding");
  assert.ok(findings.length > 50, `guard: ${findings.length} findings`);
  const big = findings.find((f) => f.evidence.records.length);
  big.evidence.records = Array.from({ length: 500 }, (_, k) => ({ id: `r${k + 1}`, uri: `/mark/cn/EX8${String(k).padStart(6, "0")}`, why: "by-name", status: "Registered", trademark: `${word(k).toUpperCase()} MARK` }));
  const P = runPaths();
  const sent = writerDecisions(P, record, { budget: 1_500, partBytes: 300_000 });
  assert.match(sent, /DECISIONS \(/, "guard: the floor was not reached");
  const files = decisionFiles(P);
  assert.ok(files.length > 1, "guard: the record did not split across files");
  const idx = Number(sent.match(/\[findings 1\] to \[findings (\d+)\]/)?.[1]);
  assert.equal(idx, Math.ceil(findings.length / 40));
  const indexed = [];
  for (let i = 1; i <= idx; i++) {
    const got = lookUp(P, files, `[findings ${i}]`);
    assert.equal(got.length, 1, `[findings ${i}] matched ${got.length} lines`);
    indexed.push(...got[0].slice(`[findings ${i}] `.length).split(", "));
  }
  assert.deepEqual(indexed, findings.map((f) => `${refOf(record, f)} [${f.concernKey}]`), "the index does not hold every finding, once, in order");
  for (const f of findings) assert.equal(readBack(P, files, record, f), entryOf(record, f), `${f.concernKey}: not found whole`);
  assert.match(readBack(P, files, record, big), /^\[d\d+\] /);
  assert.ok(lookUp(P, files, `${refOf(record, big)} part 1 of`).length === 1, "guard: the long finding did not split");
});

test("a concern with no decision is in no tier, and is never counted as shortened", () => {
  const record = crowded();
  const undecided = record.concerns.filter((_, i) => i % 50 === 7);
  for (const c of undecided) c.decision = null;
  const plan = writerDecisionsPlan(record, { budget: 1_500 });
  for (const c of undecided) assert.ok(!plan.text.includes(`[${c.concernKey}]`), `${c.concernKey} has no decision and is listed`);
  assert.equal(plan.counts.findings + plan.counts.setAside, record.concerns.filter((c) => c.decision).length);
});

test("every writer message is built through the bound: the first pass, a pass after a return, and a resumed run", () => {
  // stage-dispatch builds it on a resumed run and again where the message is fitted to its engine's length.
  const sites = [["../steps/concern-decision.mjs", 2], ["../stage-dispatch.mjs", 2]];
  for (const [rel, n] of sites) {
    const src = readFileSync(new URL(rel, import.meta.url), "utf8");
    assert.equal((src.match(/\bwriterDecisions\(/g) ?? []).length, n, `${rel}: the bounded block is not built at each of its writer sites`);
    assert.equal((src.match(/\bdecisionsForWriter\(/g) ?? []).length, 0, `${rel}: a writer message is built from the whole block`);
  }
});

test("the writer on either engine reaches the whole record through its own tool server, wired to its own run", async () => {
  const record = crowded(), P = runPaths();
  writerDecisions(P, record);
  const groups = toolGroupsForStage("synthesis");
  assert.ok(allowedToolsFor(groups).split(" ").includes("mcp__recording-synthesis__search_run_artifacts"), "the writer is not granted the search");
  const cfg = buildGatherMcpConfig(groups, { sessionKey: "s", agent: "synthesis", runDir: P.runDir });
  const server = cfg.mcpServers["recording-synthesis"];
  assert.equal(server.env.CLEAROTRON_BAND_RUN_DIR, P.runDir);
  // The Codex engine is configured from the same servers, translated: the same script, wired to the same run.
  const toml = renderCodexConfigToml({ mcpConfig: JSON.stringify(cfg), allowedTools: ["mcp__recording-synthesis__search_run_artifacts"], developerInstructions: "x" });
  const r = spawnSync("python3", ["-c", "import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))"], { input: toml, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const codex = JSON.parse(r.stdout).mcp_servers["recording-synthesis"];
  assert.equal(codex.env.CLEAROTRON_BAND_RUN_DIR, P.runDir, "the Codex configuration is not wired to the run");
  assert.deepEqual(codex.args, server.args, "the Codex configuration starts a different server");
  // The server itself, as the writer's session starts it, answers a key with the whole entry.
  const c = record.concerns.filter((x) => x.decision?.outcome === "set-aside").at(-1);
  const answer = await new Promise((resolve, reject) => {
    const child = spawn(server.command === "node" ? process.execPath : server.command, server.args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...server.env } });
    child.stdout.setEncoding("utf8");
    let buf = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(null); }, 15000);
    child.stdout.on("data", (d) => {
      buf += d; let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        try { const m = JSON.parse(line); if (m.id === 2) { clearTimeout(timer); child.kill("SIGKILL"); resolve(m.result); } } catch { /* not ours */ }
      }
    });
    child.on("error", reject);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) + "\n");
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_run_artifacts", arguments: { file: WRITER_DECISIONS_FILE, terms: [refOf(record, c)] } } }) + "\n");
  });
  assert.ok(answer, "the tool server did not answer");
  const got = JSON.parse(answer.content[0].text);
  assert.deepEqual(got.matches.map((m) => m.text), [entryOf(record, c)], "a set-aside's reference is answered with its entry alone");
});

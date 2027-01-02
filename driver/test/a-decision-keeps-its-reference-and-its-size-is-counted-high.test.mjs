// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A DECISION KEEPS ITS REFERENCE FOR THE RUN, AND THE BLOCK'S SIZE IS NEVER COUNTED LOW.
//
// A shortened block points to each decision by a short reference, and a writer session keeps the messages it was sent.
// A rebuild sorts the record again, moves a split-out concern beside its parent, and adds or drops concerns, so a
// reference taken from the record's order named another decision after one. The run now keeps each key's reference:
// a new concern takes the next number never given, and a concern that is gone leaves its number unused.
//
// The budget is counted in estimated tokens, and the estimate has to be an upper one. One rate per character undercounted
// the shortened tiers, which are mostly record ids and addresses. It is now counted run by run; the counts below were
// measured on the o200k tokenizer in testing, 2027-01-02. Every input below is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assignReferences, carryDecisions, estimateTokens, writerDecisions, WRITER_REFERENCES_FILE } from "../concern-record-run.mjs";
import { searchRunArtifacts } from "../skeptic-search.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

const DIRS = [];
after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

const SYL = ["ka", "lo", "mi", "ren", "tas", "vo", "qui", "zel", "pra", "dun", "sil", "bor", "nev", "quo", "ta", "mar"];
const word = (n) => { let s = "", k = n * 7 + 3; for (let i = 0; i < 2 + (n % 3); i++) { s += SYL[k % 16]; k = Math.floor(k / 16) + i * 5 + 3; } return s; };
const EN = "The goods of this filing sit apart from the client's goods, and nothing the run holds joins this owner to any use in the client's market.";

function concern(key, i, outcome = "set-aside") {
  return { concernKey: key, builtHash: `h-${key}`, owner: { name: `${word(i)} Co`, aliases: [], identified: "register" },
    evidence: { pages: [], records: [{ id: "r1", uri: `/mark/xx/EX${i}`, why: "by-name", status: "Registered", trademark: word(i).toUpperCase() }], groups: [] },
    riskSignal: null, contrary: [], coverage: [], flags: [],
    decision: outcome === "finding" ? { outcome, band: "High", changesAdvice: { value: true, why: "invented" }, reasons: EN, for: ["r1"] }
      : { outcome, changesAdvice: { value: false, why: "invented" }, reasons: `${EN} ${EN} ${EN}`, against: ["r1"] }, writer: null, review: null };
}
function record() {
  const cs = Array.from({ length: 400 }, (_, i) => concern(`owner:${word(i)}-${String(i).padStart(3, "0")}`, i, i % 20 === 0 ? "finding" : "set-aside"));
  cs.sort((a, b) => a.concernKey.localeCompare(b.concernKey));
  return { schema: "concern-record/test", scale: ["Low", "Medium", "High"], forms: [], history: [],
    run: { nameAssessment: "invented", coverageJudgement: { sufficient: true, reason: "invented" }, overallPosition: {} }, concerns: cs };
}
/** The references a block printed on its short lines, each with the key printed beside it. */
const printed = (text) => new Map([...text.matchAll(/\[([^\]\s]+)\][^\n]*? — (\[d\d+\])/g)].map((m) => [m[2], m[1]]));
/** The key on the line the writer's search returns for a reference, or null. */
function keyFor(dir, ref) {
  const files = readdirSync(dir).filter((x) => /^concern-decisions/.test(x));
  assert.ok(files.length > 0, "the run holds no decisions file to search");
  for (const f of files) {
    const hit = searchRunArtifacts(dir, { file: f, terms: [`${ref} `] }).matches?.find((m) => m.text.startsWith(`${ref} `));
    if (hit) return hit.text.match(/^\[d\d+\][^[]*\[([^\]]+)\]/)?.[1] ?? null;
  }
  return null;
}
const rebuiltAs = (r, concerns) => carryDecisions(r, { ...r, concerns: concerns.map((x) => ({ ...x, decision: null })) }).record;
const split = (r, at) => { const p = r.concerns[at], c = structuredClone(p); c.concernKey = `${p.concernKey}-split`; c.splitFrom = { key: p.concernKey, reason: "invented" }; r.concerns.push(c); return r; };

/** Print a shortened block, change the record, write again, and look up every reference the first block printed. */
function across(change) {
  const dir = mkdtempSync(join(tmpdir(), "refs-")); DIRS.push(dir);
  const r0 = record();
  const shown = printed(writerDecisions({ runDir: dir }, r0, { budget: 20_000 }));
  assert.ok(shown.size > 300, `guard: the first block printed ${shown.size} references`);
  const r1 = change(structuredClone(r0));
  writerDecisions({ runDir: dir }, r1, { budget: 20_000 });
  const present = new Set(r1.concerns.filter((c) => c.decision).map((c) => c.concernKey));
  const out = { shown: shown.size, same: 0, other: 0, missing: 0, goneFindsNothing: 0 };
  for (const [ref, key] of shown) {
    const k = keyFor(dir, ref);
    if (!present.has(key)) { if (k) out.other++; else out.goneFindsNothing++; } else if (k === key) out.same++; else if (k) out.other++; else out.missing++;
  }
  return out;
}
const allSame = (r, why) => assert.deepEqual([r.same, r.other, r.missing], [r.shown, 0, 0], why);

test("a reference names the same decision across a rebuild that adds a concern ahead of it", () => {
  allSame(across((x) => rebuiltAs(x, [...x.concerns, { ...concern("owner:aaa-new", 999), decision: null }]
    .sort((a, b) => a.concernKey.localeCompare(b.concernKey)))));
});

test("a reference names the same decision across a split, and across the rebuild that moves it beside its parent", () => {
  allSame(across((x) => split(x, 10)), "the split, within its pass");
  allSame(across((x) => { const y = split(x, 10); return rebuiltAs(y, y.concerns.filter((c) => !c.splitFrom)); }), "the rebuild after it");
});

test("a reference names the same decision when the record is reordered, and names nothing once its concern is gone", () => {
  allSame(across((x) => { x.concerns.reverse(); return x; }));
  const removed = across((x) => rebuiltAs(x, x.concerns.filter((_, i) => i % 50 !== 7)));
  assert.equal(removed.other, 0, "a number was given to another concern");
  assert.ok(removed.goneFindsNothing > 0, "guard: no printed concern was removed");
  assert.equal(removed.same + removed.goneFindsNothing, removed.shown);
});

test("the run keeps the references in its own bookkeeping, and a new concern takes the next number never given", () => {
  const dir = mkdtempSync(join(tmpdir(), "refs-")); DIRS.push(dir);
  const r0 = record();
  writerDecisions({ runDir: dir }, r0, { budget: 20_000 });
  const kept = JSON.parse(readFileSync(driverDir(dir, WRITER_REFERENCES_FILE), "utf8"));
  assert.equal(Object.keys(kept).length, 400);
  const max = Math.max(...Object.values(kept));
  const r1 = structuredClone(r0); r1.concerns.unshift(concern("owner:aaa-new", 999));
  const { table } = assignReferences(r1, kept);
  assert.equal(table["owner:aaa-new"], max + 1);
  for (const [k, n] of Object.entries(kept)) assert.equal(table[k], n, `${k} changed its number`);
});

// ── THE ESTIMATE ─────────────────────────────────────────────────────────────────────────────────────────────────────

const HAN = "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地玄黄宇宙洪荒";
const hex = (n) => { let x = (n * 2654435761) >>> 0, s = ""; for (let i = 0; i < 16; i++) { x = (x * 1103515245 + 12345) >>> 0; s += ((x >>> 16) & 15).toString(16); } return s; };
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// The length of each sample when it was measured.
const LENGTHS = { prose: 6159, marks: 10804, words: 13555, addresses: 13198, keys: 18167, hex: 10798, records: 113792, han: 38185 };
// Each sample with its o200k count, measured in testing, 2027-01-02.
const SAMPLES = {
  prose: [lines(40, () => "The goods of this filing sit apart from the client's software and services, and nothing the run holds joins this owner to any use in the client's market.").join(" "), 1200],
  marks: [lines(600, (i) => `${word(i).toUpperCase()} ${word(i + 7).toUpperCase()}`).join(" "), 4822],
  words: [lines(1500, (i) => word(i)).join(" "), 4428],
  addresses: [lines(600, (i) => `r${(i % 7) + 1} /mark/cn/${40000000 + i * 7919}`).join(", "), 6599],
  keys: [lines(600, (i) => `[owner:${word(i)}-${i * 37 % 10000}] [d${i * 13 % 2000 + 1}]`).join(", "), 8466],
  hex: [lines(600, (i) => hex(i)).join(", "), 6612],
  records: [lines(600, (i) => `[owner:${word(i)}-${i}] ${word(i + 1)} ${word(i + 2)} Co., Ltd. — r1 /mark/cn/${10000000 + i * 104729}, r2 /mark/wo/${1000000 + i * 7919} — set aside; changes the advice: no — nothing in this concern meets the client's goods. — [d${i + 1}]`).join("\n"), 38779],
  han: [lines(600, (i) => `[owner:${word(i)}-${i}] ${[0, 1, 2, 3, 4, 5].map((k) => HAN[(i * 7 + k * 3) % HAN.length]).join("")}有限公司 — r1 /mark/cn/${10000000 + i * 104729} — [d${i + 1}]`).join("\n"), 20816],
};

test("the estimate is never below the measured count, on prose, marks, keys, record addresses, hexadecimal ids and Han", () => {
  for (const [name, [text, counted]] of Object.entries(SAMPLES)) {
    const e = estimateTokens(text);
    assert.ok(e >= counted, `${name}: estimated ${e}, counted ${counted}`);
    assert.ok(e <= counted * 2, `${name}: estimated ${e}, over twice the count ${counted}, which wastes the budget`);
  }
});

test("the samples are the ones that were measured", () => {
  // A changed generator would test the estimate against counts it was never measured with.
  const lengths = Object.fromEntries(Object.entries(SAMPLES).map(([k, [t]]) => [k, t.length]));
  assert.deepEqual(lengths, LENGTHS);
});

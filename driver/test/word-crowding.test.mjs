// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// HOW OFTEN EACH WORD OF THE NAME APPEARS ON THE REGISTERS SEARCHED: built only from the counts the run holds, each
// count exact or a lower bound and naming its question, and `not counted` where the run holds none. Every name here is
// invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerOfBlock, marketplaceCellsOf, questionsOf, questionsOfNameCounts, wordCrowding, wordCrowdingFromRun } from "../word-crowding.mjs";
import { WORD_CROWDING_HEADING, wordCrowdingBlock } from "../word-crowding-block.mjs";

const NAME = "Velkoran Mirrowen";
const CLASSES = ["9", "41"];
const rec = (id, mark, office, live = true) => ({ record_id: id, mark_text: mark, office, screen: { live_status: live ? "live" : "dead" } });
const entry = (qid, predicate, term, extra = {}) => ({ qid, axis: "primary-sweep", predicate, term, nice_classes: CLASSES, regions: [], expected_kind: "enumerate", ...extra });
const plan = (entries) => ({ nice_classes: CLASSES, regions: ["EM", "US"], entries });
const wordOf = (doc, w) => doc.names[0].words.find((x) => x.word === w);
const crowding = (entries, blocks, extra = {}) => wordCrowding({ names: [{ name: NAME, classes: CLASSES }], questions: questionsOf({ plan: plan(entries), bands: [blocks] }), ...extra });

test("a word counted exactly: an enumeration fetched to the end gives each office's filings, and the live ones among them", () => {
  const doc = crowding([entry("ps:contains:velkoran", "default", "Velkoran")], [{ qid: "ps:contains:velkoran", state: "enumerated", total_hits: 3,
    records: [rec("a1", "VELKORAN", "em"), rec("a2", "Velkoran Sky", "EM", false), rec("a3", "Velkoran", "US")] }]);
  const cell = wordOf(doc, "Velkoran").inClasses;
  assert.equal(cell.counts.length, 1);
  const [c] = cell.counts;
  assert.equal(c.exact, true);
  assert.equal(c.from, "ps:contains:velkoran");
  assert.deepEqual(c.classes, CLASSES);
  assert.deepEqual(c.offices.map((o) => [o.office, o.n, o.live]), [["EM", 2, 1], ["US", 1, 1]], "office codes are one case; the dead filing is counted, not as live");
});

test("a lower bound: an enumeration that stopped short, and a register that answered only 'at least'", () => {
  const short = crowding([entry("q1", "default", "Velkoran")], [{ qid: "q1", state: "enumerated", total_hits: 40, records: [rec("a1", "Velkoran Sky", "EM")] }]);
  const c1 = wordOf(short, "Velkoran").inClasses.counts[0];
  assert.equal(c1.exact, false);
  assert.equal(c1.fetched, 1);
  assert.equal(c1.total, 40);
  const floor = crowding([entry("q2", "default", "Velkoran", { expected_kind: "count" })], [{ qid: "q2", state: "incomplete", total_hits: null, total_floor: 30000 }]);
  const c2 = wordOf(floor, "Velkoran").inClasses.counts[0];
  assert.equal(c2.exact, false);
  assert.equal(c2.total, 30000);
  assert.equal(c2.together, true, "a count over every office at once is never split by office");
  assert.match(wordCrowdingBlock(floor), /a lower bound: the register answered at least that many: 30,000/);
});

test("a word with no count reads `not counted`, and an error, a refusal, a null total or a question never asked is never zero", () => {
  const doc = crowding([
    entry("err", "default", "Mirrowen"), entry("nul", "default", "Mirrowen", { qid: "nul" }), entry("def", "default", "Mirrowen", { qid: "def" }),
    entry("wait", "default", "Mirrowen", { qid: "wait", when: { awaits_reading_turn: true } }),
  ], [
    { qid: "err", state: "incomplete", total_hits: 0, fetched: 0, error: true, reason: "provider error" },
    { qid: "nul", state: "incomplete", total_hits: null, reason: "the copy is older than a day" },
    { qid: "def", state: "incomplete", deferred: "office not covered", total_hits: 0 },
  ]);
  const cell = wordOf(doc, "Mirrowen").inClasses;
  assert.equal(cell.counts, undefined);
  assert.equal(cell.notCounted.length, 4);
  assert.ok(cell.notCounted.some((w) => /`err`: the register did not answer/.test(w)));
  assert.ok(cell.notCounted.some((w) => /`wait`: not asked/.test(w)));
  const none = crowding([], []);
  assert.deepEqual(wordOf(none, "Velkoran").anyClass.notCounted, ["no question in the run asked for this word"]);
  assert.match(wordCrowdingBlock(none), /- in any class: not counted \(no question in the run asked for this word\)/);
  assert.equal(answerOfBlock({ state: "incomplete", total_hits: 0, error: true }).kind, "none", "the executor writes an error as a zero total");
  for (const block of [{ state: "enumerated", total_hits: null, records: [] }, { state: "enumerated", records: [] }]) {
    const d = crowding([entry("q", "default", "Mirrowen")], [{ qid: "q", ...block }]);
    assert.deepEqual(wordOf(d, "Mirrowen").inClasses.notCounted, ["`q`: the register gave no total and no record for this question"], "an enumeration with no total and nothing fetched is never an exact none");
    assert.doesNotMatch(wordCrowdingBlock(d), /every filing fetched, exact: none/);
  }
  const noTotal = crowding([entry("q", "default", "Mirrowen")], [{ qid: "q", state: "enumerated", records: [rec("m1", "Mirrowen", "EM")] }]);
  assert.equal(wordOf(noTotal, "Mirrowen").inClasses.counts[0].exact, false, "records with no total to hold them against are a lower bound");
});

test("the word alone is counted apart from the word inside longer marks", () => {
  const doc = crowding([entry("c", "default", "Velkoran")], [{ qid: "c", state: "enumerated", total_hits: 4,
    records: [rec("a1", "VELKORAN", "EM"), rec("a2", "Velkoran Sky", "EM"), rec("a3", "Velkoran.", "US", false), rec("a4", "Velkorano", "US")] }]);
  const w = wordOf(doc, "Velkoran");
  assert.deepEqual(w.inClasses.counts[0].offices.map((o) => [o.office, o.n]), [["EM", 2], ["US", 2]]);
  const alone = w.alone.counts[0];
  assert.equal(alone.exact, true, "the enumeration that fetched every filing containing the word fetched every filing of it alone");
  assert.deepEqual(alone.offices.map((o) => [o.office, o.n, o.live]), [["EM", 1, 1], ["US", 1, 0]], "punctuation and case are folded; a near spelling is not the word");
});

test("a question answered twice keeps both answers, each its own count line", () => {
  const doc = crowding([entry("q", "default", "Velkoran")], [{ qid: "q", state: "incomplete", total_hits: 12 }, { qid: "q", state: "incomplete", total_hits: 15 }]);
  assert.deepEqual(wordOf(doc, "Velkoran").inClasses.counts.map((c) => [c.from, c.total]), [["q (answer 1 of 2)", 12], ["q (answer 2 of 2)", 15]]);
});

test("only a question on exactly the word, over exactly the order's classes, fills the column", () => {
  const doc = crowding([
    entry("sub", "default", "Velkoran", { nice_classes: ["9"] }),
    entry("phrase", "default", "Velkoran Mirrowen"), entry("star", "wildcard", "Velkoran*"), entry("stack", "default", null, { terms: ["Velkoran", "Velkorano"] }),
    entry("goods", "default", "Velkoran", { goods_text: "games" }),
  ], ["sub", "phrase", "star", "stack", "goods"].map((qid) => ({ qid, state: "incomplete", total_hits: 9 })));
  const w = wordOf(doc, "Velkoran");
  assert.equal(w.inClasses.counts, undefined, "a count over class 9 alone is not one over 9 and 41");
  assert.equal(w.anyClass.counts, undefined);
});

test("a count with no class at all fills `in any class`; the crowd-context pass is where the run takes one", () => {
  const crowdPlan = { entries: [{ qid: "crowdctx:all", axis: "crowd-context", predicate: "default", term: "Mirrowen", nice_classes: [] },
    { qid: "crowdctx:cls", axis: "crowd-context", predicate: "default", term: "Mirrowen", nice_classes: CLASSES }] };
  const crowdBand = [{ qid: "crowdctx:all", state: "incomplete", total_hits: 812 }, { qid: "crowdctx:cls", state: "incomplete", total_hits: 64, per_office_counts: { em: 40, US: 24 } }];
  const doc = wordCrowding({ names: [{ name: NAME, classes: CLASSES }], questions: questionsOf({ plan: plan([]), crowdPlan, crowdBand }) });
  const w = wordOf(doc, "Mirrowen");
  assert.equal(w.anyClass.counts[0].total, 812);
  assert.equal(w.anyClass.counts[0].classes, null);
  assert.deepEqual(w.inClasses.counts[0].offices.map((o) => [o.office, o.n]), [["EM", 40], ["US", 24]], "the register's own per-office counts, exact");
  assert.match(wordCrowdingBlock(doc), /^ {2}- from `crowdctx:all`, any class, the register's count of any status, the offices it covered together, exact: 812$/m);
});

test("marketplace titles are counted among the results read, per platform, and the general web is not a marketplace", () => {
  const cells = marketplaceCellsOf([{ cells: [
    { term: "Velkoran", platform: "store.example", status: "hit", candidates: [{ title: "Velkoran Saga", url: "u1" }, { title: "Other game", url: "u2" }, { title: "VELKORAN", url: "u3" }] },
    { term: "Velkoran", platform: "web", status: "hit", candidates: [{ title: "Velkoran wiki", url: "w1" }] },
    { term: "Velkoran", platform: "apps.example", status: "no_hit", candidates: [] },
  ] }]);
  const doc = wordCrowding({ names: [{ name: NAME, classes: CLASSES }], questions: [], marketplace: cells });
  assert.deepEqual(wordOf(doc, "Velkoran").marketplace.counts, [{ platform: "store.example", titles: 2, read: 3, exact: false }, { platform: "apps.example", titles: 0, read: 0, exact: false }]);
  assert.deepEqual(wordOf(doc, "Mirrowen").marketplace.notCounted, ["no marketplace search in the run asked for this word"]);
  assert.deepEqual(wordOf(wordCrowding({ names: [{ name: NAME, classes: CLASSES }] }), "Velkoran").marketplace.notCounted, ["the run holds no common-law grid"]);
});

test("the Knockout's name counts are a word's count only where the name is that one word", () => {
  const counts = { scope: { classes: CLASSES }, marks: [
    { name: "Velkoran", classes: CLASSES, counts: { identical: { total: 3 }, containing: { total: 51 }, close: { total: 9 } } },
    { name: NAME, classes: CLASSES, counts: { identical: { total: 0 }, containing: { total: null, unavailable: "rate limited" } } },
  ] };
  const qs = questionsOfNameCounts(counts);
  const one = wordCrowding({ names: [{ name: "Velkoran", classes: CLASSES }], questions: qs });
  const w = wordOf(one, "Velkoran");
  assert.equal(w.inClasses.counts[0].total, 51);
  assert.equal(w.alone.counts[0].total, 3);
  const two = wordCrowding({ names: [{ name: NAME, classes: CLASSES }], questions: qs.filter((q) => q.term === NAME) });
  assert.equal(wordOf(two, "Mirrowen").inClasses.counts, undefined, "a two-word name's count is not either word's");
});

test("the block: design's heading, one entry per word, no threshold word, and `not computed` where the run holds no fact", () => {
  const block = wordCrowdingBlock(crowding([entry("c", "default", "Velkoran")], [{ qid: "c", state: "enumerated", total_hits: 1, records: [rec("a1", "Velkoran", "EM")] }]));
  assert.equal(block.split("\n")[0], WORD_CROWDING_HEADING);
  assert.equal(WORD_CROWDING_HEADING, "How often each word of the name appears on the registers searched, from this run's own counts. A count shows how strong a word is for these goods, not who would win.");
  assert.match(block, /^- "Velkoran":$/m);
  assert.match(block, /^- "Mirrowen":$/m);
  assert.doesNotMatch(block, /crowded|saturated|weak|strong word/i);
  assert.match(block, /every filing fetched, exact: EM 1 \(1 live\); none in any other office the question covered/);
  assert.equal(wordCrowdingBlock(null, { why: "the run holds no word-crowding file" }), `${WORD_CROWDING_HEADING}\n- not computed: the run holds no word-crowding file`);
});

test("the block says each question once: a question's filings and the ones among them that are the word alone share its line, and no line repeats", () => {
  const same = [rec("a1", "Velkoran", "EM"), rec("a2", "Velkoran Sky", "EM"), rec("a3", "Velkoran", "US", false)];
  const asked = ["q1", "q2", "q3"].map((q) => entry(q, "default", "Velkoran"));
  const doc = crowding([...asked, entry("q4", "default", "Velkoran"), entry("q5", "exact", "Velkoran")], [
    ...asked.map((e) => ({ qid: e.qid, state: "enumerated", total_hits: 3, records: same })),
    { qid: "q4", state: "enumerated", total_hits: 900, records: same }, { qid: "q5", state: "enumerated", total_hits: 2, records: [same[0], same[2]] }],
    { marketplace: marketplaceCellsOf([{ cells: [{ platform: "steam", term: "Velkoran", status: "hit", candidates: [{ url: "u1", title: "Velkoran Dawn" }, { url: "u2", title: "Velkorania" }] }] }]) });
  const word = wordOf(doc, "Velkoran"), lines = wordCrowdingBlock(doc).split("\n"), own = lines.slice(lines.indexOf('- "Velkoran":') + 1, lines.indexOf('- "Mirrowen":'));
  assert.equal(word.inClasses.counts.length + word.alone.counts.length, 9, "premise: the fact holds nine counts, four of the word and five of the word alone");
  assert.deepEqual(own, [
    "  - from `q1`, `q2`, `q3`, classes 9, 41, every filing fetched, exact: EM 2 (2 live), US 1 (0 live); none in any other office the question covered. Of these, the word alone: EM 1 (1 live), US 1 (0 live); none in any other office the question covered",
    "  - from `q4`, classes 9, 41, 3 of 900 filings fetched, a lower bound: EM 2 (2 live), US 1 (0 live). Of these, the word alone: EM 1 (1 live), US 1 (0 live)",
    "  - from `q5`, classes 9, 41, every filing fetched, exact: the word alone: EM 1 (1 live), US 1 (0 live); none in any other office the question covered",
    "  - in any class: not counted (no question in the run asked for this word)",
    "  - marketplace titles, a lower bound, titles holding it as a separate word among the results read: steam 1 of 2"]);
  assert.equal(new Set(own).size, own.length);
  // Every count the fact holds is still on the block: each question named once, each figure on its question's line.
  for (const q of ["q1", "q2", "q3", "q4", "q5"]) assert.equal(own.join("\n").split(`\`${q}\``).length - 1, 1, `${q} is printed once`);
});

test("a saved run folder gives the same fact offline, read from the files the run wrote", () => {
  const d = mkdtempSync(join(tmpdir(), "word-crowding-"));
  try {
    mkdirSync(join(d, "_driver")); mkdirSync(join(d, "register-units"));
    writeFileSync(join(d, "_driver", "accepted-order.json"), JSON.stringify({ order: { markName: NAME, classes: [9, 41] } }));
    writeFileSync(join(d, "_driver", "register-plan.json"), JSON.stringify(plan([entry("c", "default", "Velkoran")])));
    writeFileSync(join(d, "register-units", "primary-sweep-supplemental-plan.json"), JSON.stringify({ entries: [entry("supp", "exact", "Mirrowen")] }));
    writeFileSync(join(d, "register-units", "primary-sweep-band.json"), JSON.stringify([
      { qid: "c", state: "enumerated", total_hits: 1, records: [rec("a1", "Velkoran", "EM")] },
      { qid: "supp", state: "enumerated", total_hits: 1, records: [rec("b1", "MIRROWEN", "US")] },
    ]));
    const doc = wordCrowdingFromRun(d);
    assert.equal(doc.state, "computed");
    assert.deepEqual(doc.names[0].classes, CLASSES);
    assert.equal(wordOf(doc, "Velkoran").inClasses.counts[0].exact, true);
    assert.deepEqual(doc.names[0].offices, ["EM", "US"], "the offices the order searched: the plan's regions");
    assert.deepEqual(wordOf(doc, "Velkoran").inClasses.counts[0].covered, ["EM", "US"], "a question with no regions of its own asked the plan's");
    const leftOut = questionsOf({ plan: plan([entry("c", "default", "Velkoran")]), bands: [[{ qid: "c", state: "enumerated", total_hits: 0, records: [], offices_without_goods_field: ["us"] }]] });
    assert.deepEqual(leftOut[0].regions, ["EM"], "an office the register left out of the question was not covered by it");
    assert.deepEqual(wordOf(doc, "Mirrowen").alone.counts[0].offices.map((o) => [o.office, o.n]), [["US", 1]], "a supplemental question counts like a planned one");
    rmSync(join(d, "_driver", "accepted-order.json"));
    assert.equal(wordCrowdingFromRun(d).state, "unknown", "no kept order and no status: no title");
    writeFileSync(join(d, "status.json"), JSON.stringify({ markName: NAME, classes: [9, 41] }));
    assert.equal(wordCrowdingFromRun(d).names[0].name, NAME, "a run from before the kept order: the title from its status");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("the block reaches both levels: the clearance's writer and reviewer, and the Knockout's rating and review", async (t) => {
  const { DISPATCH_EXTRAS } = await import("../stage-context.mjs");
  const { composeDispatchExtra } = await import("../dispatch-extras.mjs");
  const { paths } = await import("../stages.mjs");
  const { deriveWordCrowding, deriveKnockoutWordCrowding, wordCrowdingBlockFor, wordCrowdingExtra } = await import("../word-crowding-block.mjs");
  for (const [stage, id] of [["synthesis", "synthesis-word-crowding"], ["narrative-refutation", "refute-word-crowding"]]) {
    const x = DISPATCH_EXTRAS.find((e) => e.id === id);
    assert.equal(x?.stage, stage, `${id} is declared for ${stage}`);
    assert.deepEqual(x.reads(paths("/RUN")).map((r) => r.path), [paths("/RUN").wordCrowding]);
  }
  const runDir = mkdtempSync(join(tmpdir(), "word-crowding-run-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  const P = paths(runDir);
  mkdirSync(join(runDir, "_driver"), { recursive: true }); mkdirSync(join(runDir, "register-units"));
  const ctx = { paths: P, job: { markName: NAME, classes: [9, 41] } };
  assert.match(wordCrowdingExtra(ctx), /- not computed: the run holds no word-crowding file/, "before the fact is written, the block says so");
  writeFileSync(P.registerPlan, JSON.stringify(plan([entry("c", "default", "Velkoran")])));
  writeFileSync(join(runDir, "register-units", "primary-sweep-band.json"), JSON.stringify([{ qid: "c", state: "enumerated", total_hits: 1, records: [rec("a1", "Velkoran", "EM")] }]));
  assert.equal(deriveWordCrowding(ctx)?.state, "computed");
  const block = wordCrowdingExtra(ctx);
  assert.ok(block.startsWith(WORD_CROWDING_HEADING) && block.includes("from `c`, classes 9, 41, every filing fetched, exact: EM 1 (1 live)"));
  for (const stage of ["synthesis", "narrative-refutation"]) assert.ok(composeDispatchExtra(stage, ctx).text.includes(block), `${stage}'s composed message carries the block`);

  const counts = { scope: { classes: CLASSES }, marks: [{ name: "Velkoran", classes: CLASSES, counts: { containing: { total: 51 }, identical: { total: 3 } } }] };
  writeFileSync(join(runDir, "_driver", "register-counts.json"), JSON.stringify(counts));
  const doc = deriveKnockoutWordCrowding(runDir, counts, ["Velkoran", NAME]);
  const ko = wordCrowdingBlockFor(doc, ["Velkoran"]);
  assert.ok(ko.includes("51") && !ko.includes('"Mirrowen"'), "a rating group reads its own names' lines");
  assert.equal(wordCrowdingBlockFor(doc, []), "");
  const { KO_STAGES, koPaths } = await import("../stages-knockout.mjs");
  const K = koPaths(runDir);
  const assess = KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: "Velkoran" }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "", wordCrowdingBlock: ko });
  assert.ok(assess.includes(ko), "the rating is handed the block");
  assert.ok(KO_STAGES["knockout-review"].message({ K, wordCrowdingBlock: ko }).includes(ko), "the review is handed the same block");
});

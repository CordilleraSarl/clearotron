// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A DECISION IS MADE WITH EACH FILING'S OWN TERMS IN VIEW.
//
// The decision used to read each record's goods through the band tool and then decide, and on a crowded case the session
// summarised its own context between the two: the reading log said the goods were read, and the decision was written
// from the summary. Now the driver hands the decision its concerns in batches, each concern with the goods of each live
// record it holds under that record's own id, and a level that rests on a registration quotes, for each live registration
// it cites, the term of its goods nearest the offer, found in that filing's own goods. A page, an application and a
// record that is not live give none of the ruled fields. A concern named from outside the batch is served before it is
// decided, and a register group too large for one batch comes in parts. Every owner, mark and record below is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { buildConcernRecord } from "../concern-record.mjs";
import { carryDecisions, decisionReading, recordConcernDecisionsCall, NOT_IN_BATCH, ANSWERED_BEFORE_LAST_PART, PART_NAMES_NONE, NOT_OF_THIS_PART, RUN_AFTER_EVERY_BATCH } from "../concern-record-run.mjs";
import { concernAsServed, groupPartAt, lastDecisionSessionNumber, lastPartSlices, groupPartAsServed, groupSlices, keepBatchScope, clearBatchScope, logServedAsRead, otherConcernsView, packNextBatch, recordsServedWith } from "../decision-batches.mjs";
import { filingKind, quoteFound } from "../held-records.mjs";
import { validators } from "../verify.mjs";
import { nextDecisionSession } from "../steps/concern-decision.mjs";
/** A string made literal inside a regular expression, every special character escaped. */
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const DIRS = [];
test.after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

const LEVEL = "Legal Level", KIND = "Clash Kind";
const OWNER = "Alder Fen Ltd", KEY = "owner:alder fen ltd";
// Two filings of one owner: the first limited by purpose, the second not.
const LIMITED = "/mark/eu/5001", PLAIN = "/mark/eu/5002", APPLIED = "/mark/eu/5003", LAPSED = "/mark/eu/5004", NO_STATUS = "/mark/eu/5005";
const GOODS = {
  [LIMITED]: { status: "Registered", goods: "Computer software, all for use in teaching mathematics in schools" },
  [PLAIN]: { status: "Registered", goods: "Computer software; cases for handheld game consoles" },
  [APPLIED]: { status: "Pending", goods: "Computer software" },
  [LAPSED]: { status: "Expired", goods: "Computer software" },
  [NO_STATUS]: { status: null, goods: "Stands for tablet computers", limitation: "None of the foregoing for use with gaming devices" },
};
const body = (uri) => {
  const g = GOODS[uri];
  return { _uri: uri, markText: "QUILLAVEN", owner: OWNER, ...(g.status ? { status: g.status } : {}),
    goodsServices: [{ classes: ["9"], description: g.goods, language: "en" }], ...(g.limitation ? { limitation: g.limitation } : {}) };
};

/** A run folder with an invented two-input framework, the order's class, and the bodies of the records it holds. */
function seed({ records = [LIMITED, PLAIN], groups = [], extra = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "terms-in-view-")); DIRS.push(dir);
  mkdirSync(driverDir(dir), { recursive: true }); mkdirSync(join(dir, "_records"), { recursive: true });
  writeFileSync(driverDir(dir, "framework.json"), JSON.stringify({ framework_key: "invented-matrix", bands: [{ label: "High" }, { label: "Medium" }, { label: "Low" }] }));
  writeFileSync(driverDir(dir, "framework-method.json"), JSON.stringify({ schema_version: 1, framework_key: "invented-matrix",
    inputs: [{ label: LEVEL, values: ["A", "B", "C", "D", "E"], ordered: true }, { label: KIND, values: ["Shelf Clash", "Market Clash"] }], table: [{ band: "Medium", when: {} }] }));
  writeFileSync(paths(dir).bandShape, JSON.stringify({ in_scope_classes: ["9"] }));
  for (const uri of [...records, ...extra.map((e) => e.uri), ...groups.flatMap((g) => g.recordIds)]) if (GOODS[uri] || uri.startsWith("/mark/eu/6") || uri.startsWith("/mark/eu/7")) {
    writeFileSync(join(dir, "_records", `${uri.replace(/^\/mark\//, "").replace(/[^a-z0-9]+/g, "-")}.json`), JSON.stringify(GOODS[uri] ? body(uri) : groupBody(uri)));
  }
  const record = buildConcernRecord({ scale: ["Low", "Medium", "High"],
    records: [...records.map((uri) => ({ uri, owner: OWNER, why: "a", status: GOODS[uri]?.status ?? undefined })), ...extra], groups });
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  return dir;
}
const concernOf = (dir, key = KEY) => JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === key);
const idOf = (dir, uri, key = KEY) => concernOf(dir, key).evidence.records.find((r) => r.uri === uri).id;
const kind = { input: KIND, value: "Market Clash", items: ["order"], shows: "the order names the owner's field" };
const level = (items, extra = {}) => ({ input: LEVEL, value: "C", items, shows: "the filings' goods", position: "begins", sameGoods: false, ...extra });
const finding = (grounds, extra = {}) => ({ concernKey: KEY, outcome: "finding", band: "Medium", for: grounds[0].items.filter((x) => /^r/.test(x)),
  reasons: "the decision in words, on both sides", changesAdvice: { value: true, why: "near goods" }, grounds: [...grounds, kind], ...extra });
// Each filing read once, as a batch serves it, so only the grounds check speaks.
const readAll = (dir, uris) => writeFileSync(paths(dir).readingLog, uris.map((u) => JSON.stringify({ tool: "band_record", args: { record_id: u, goods: true }, ok: true, goods_view: "listed" })).join("\n") + "\n");
const problemsOf = (dir, d, key = KEY) => (recordConcernDecisionsCall(paths(dir), { decisions: [d] }).refused ?? []).filter((x) => x.concernKey === key).flatMap((x) => x.problems);

test("a filing's kind is read from its own status, negation first, a word that ends a right yielding only where qualified", () => {
  // Invented status wordings, one or more for each step of design's order.
  const cases = [
    // 1. any registration word under negation is not a live registration
    ["Not registered", "not-live"], ["Unregistered", "not-live"], ["non-registered", "not-live"], ["Not protected", "not-live"],
    ["Never registered", "not-live"], ["No longer registered", "not-live"], ["No longer protected", "not-live"],
    ["not granted", "not-live"], ["never granted", "not-live"], ["not renewed", "not-live"], ["unprotected", "not-live"],
    // non and un negate joined, hyphenated or spaced
    ["non registered", "not-live"], ["Non-registered", "not-live"], ["unrenewed", "not-live"], ["un-renewed", "not-live"], ["Un renewed", "not-live"],
    // 2. a word that ends a right means not live, unless qualified, before it or after it; the qualified phrase is set aside whole
    ["Registration expired", "not-live"], ["Registration cancelled", "not-live"], ["Expired", "not-live"], ["Abandoned application", "not-live"],
    ["Registered; cancellation pending", "registration"], ["registered; pending cancellation", "registration"], ["registered; pending invalidity action", "registration"],
    ["Registered (partial refusal)", "registration"], ["Protected, partially withdrawn", "registration"], ["Registered, subject to cancellation proceedings", "registration"],
    ["Cancellation requested", "unknown"], ["request for cancellation", "unknown"], ["Invalidity action filed", "unknown"], ["partially refused", "unknown"],
    ["Registered - invalidity action filed", "registration"],
    // 3. a registration, 4. an application
    ["Registered", "registration"], ["Granted", "registration"], ["Renewed", "registration"],
    ["Pending", "application"], ["Filed", "application"], ["Published for opposition", "application"], ["Under examination", "application"], ["Opposed", "application"],
    ["Application", "application"], ["Application for registration", "application"],
    // 5. anything else is unknown
    ["", "unknown"], ["Active", "unknown"],
  ];
  assert.deepEqual(cases.map(([s]) => [s, filingKind(s)]), cases);
});

test("a quote is found in its own filing, ignoring case, spacing, punctuation and quotation marks, its ellipsis pieces in order", () => {
  const texts = ["Computer software, all for use in teaching mathematics in schools"];
  assert.ok(quoteFound("“computer software … for use in teaching mathematics”", texts));
  assert.ok(quoteFound("COMPUTER  SOFTWARE", texts));
  assert.ok(!quoteFound("teaching mathematics ... computer software", texts), "pieces out of order were found");
  assert.ok(!quoteFound("cases for handheld game consoles", texts), "another filing's words were found");
  // An ellipsis may join a statement's term to a limit the record holds beside its goods, or stay within one limit field;
  // never two statements.
  const filing = { statements: ["Computer software", "Stands for tablet computers"], limits: ["None of the foregoing for use with gaming devices"] };
  assert.ok(quoteFound("computer software … none of the foregoing for use with gaming devices", filing));
  assert.ok(quoteFound("none of the foregoing … gaming devices", filing));
  assert.ok(!quoteFound("computer software … stands for tablet computers", filing), "two statements were joined");
  assert.ok(!quoteFound("gaming devices … computer software", filing), "a limit was read ahead of its term");
});

test("a level gives a term for each live registration it cites, each found in that filing's own goods", () => {
  const dir = seed();
  const [l, p] = [idOf(dir, LIMITED), idOf(dir, PLAIN)];
  // Every filing read once, as a batch serves it, so only the term check speaks.
  writeFileSync(paths(dir).readingLog, [LIMITED, PLAIN].map((u) => JSON.stringify({ tool: "band_record", args: { record_id: u, goods: true }, ok: true, goods_view: "listed" })).join("\n") + "\n");
  assert.deepEqual(problemsOf(dir, finding([level([l, p], { terms: [{ record: l, term: "computer software, all for use in teaching mathematics" }] })])),
    [`the ${LEVEL} entry rests on registration ${p} and \`terms\` gives no term for it: quote the term of its goods nearest the client's offer, as the record holds it, with any limitation the term carries`]);
  // A limit read on one filing is not carried onto the other: the limited filing's words, cited for the plain one, are refused.
  assert.deepEqual(problemsOf(dir, finding([level([l, p], { terms: [{ record: l, term: "computer software … teaching mathematics" }, { record: p, term: "computer software, all for use in teaching mathematics" }] })])),
    [`the term given for ${p} is not in that registration's goods as this run holds them; it is in the goods of ${l}: quote ${p}'s own term, as its record holds it`]);
  assert.deepEqual(problemsOf(dir, finding([level([l], { terms: [{ record: l, term: "computer software" }, { record: p, term: "computer software" }] })], { against: [p] })),
    [`\`terms\` gives a term for ${p}, which the ${LEVEL} entry does not cite: cite it under \`items\`, or give no term for it`]);
  assert.deepEqual(problemsOf(dir, finding([level([l, p], { terms: [{ record: l, term: "Computer software ... in schools" }, { record: p, term: "computer software" }] })])), []);
});

test("a limit held beside the goods can be quoted, and a filing whose record gives no status is served saying so", () => {
  const dir = seed({ records: [NO_STATUS] });
  const r = idOf(dir, NO_STATUS);
  writeFileSync(paths(dir).readingLog, JSON.stringify({ tool: "band_record", args: { record_id: NO_STATUS, goods: true }, ok: true, goods_view: "listed" }) + "\n");
  assert.deepEqual(problemsOf(dir, finding([level([r], { terms: [{ record: r, term: "none of the foregoing for use with gaming devices" }] })])), []);
  const served = concernAsServed(dir, JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")), concernOf(dir), ["9"]);
  assert.match(served.text, /status: not stated in the record this run holds/);
  assert.match(served.text, /Beside its goods, limitation: None of the foregoing for use with gaming devices/);
});

test("a page, an application and a record that is not live give none of the ruled fields", () => {
  const dir = seed({ records: [APPLIED, LAPSED] });
  readAll(dir, [APPLIED, LAPSED]);
  const [a, x] = [idOf(dir, APPLIED), idOf(dir, LAPSED)];
  assert.deepEqual(problemsOf(dir, finding([level([a, x], { terms: [{ record: a, term: "computer software" }] })])),
    [`the ${LEVEL} entry gives \`position\`, \`sameGoods\`, \`terms\` for a level that rests on no live registration (${a}: an application, ${x}: not live). Weigh it under the ordinary rules, and give none of these`]);
  assert.deepEqual(problemsOf(dir, finding([{ input: LEVEL, value: "C", items: [a, x], shows: "an application and a lapsed filing" }])), []);
});

test("a level on a group with no live registration gives none of the ruled fields; a group with one among applications still does", () => {
  const groupOf = (uris) => seed({ records: [], groups: [{ groupId: "b", group: "b", owners: uris.map((u) => `Holder ${u.split("/").pop()} Ltd`),
    recordIds: uris, lineKeys: [], goodsToRead: uris, reason: "the same word on other goods" }] });
  const answer = (grounds) => finding(grounds, { concernKey: "group:b", for: ["g1"] });
  const ruledOf = (dir, d) => problemsOf(dir, d, "group:b").filter((x) => /live registration|`position`/.test(x));
  for (const [uris, what] of [[[APPLIED], "an application"], [[LAPSED], "dead filings"]]) {
    const dir = groupOf(uris);
    readAll(dir, uris);
    assert.deepEqual(ruledOf(dir, answer([level(["g1"])])), [
      "the Legal Level entry gives `position`, `sameGoods` for a level that rests on no live registration (g1: a group with no live registration). Weigh it under the ordinary rules, and give none of these"],
      `a group of ${what} was accepted the ruled fields`);
    const plain = { input: LEVEL, value: "C", items: ["g1"], shows: "the filings' goods" };
    assert.deepEqual(ruledOf(dir, answer([plain])), [], `a group of ${what} was asked for the ruled fields`);
  }
  const dir = groupOf([APPLIED, PLAIN]);
  readAll(dir, [APPLIED, PLAIN]);
  assert.match(ruledOf(dir, answer([{ input: LEVEL, value: "C", items: ["g1"], shows: "the filings' goods" }])).join(" | "), /the level rests on group g1: give `position`/,
    "a group with a live registration among applications was not asked");
});

test("a record taken out of a group, with no status in the concern record, is read for its status from the record itself", () => {
  const dir = seed({ records: [], extra: [{ uri: APPLIED, owner: OWNER, why: "a" }] });
  readAll(dir, [APPLIED]);
  const a = idOf(dir, APPLIED);
  assert.equal(concernOf(dir).evidence.records[0].status ?? null, null, "guard: the concern record carries a status");
  assert.match(problemsOf(dir, finding([level([a])])).join(" | "), new RegExp(`\\(${a}: an application\\)`));
});

test("a concern is served with the goods of each live record it holds, under its own id, and the batch is filled to its size", () => {
  const dir = seed({ records: [LIMITED, PLAIN, LAPSED] });
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const c = concernOf(dir);
  assert.deepEqual(recordsServedWith(c).map((x) => x.uri).sort(), [LIMITED, PLAIN].sort(), "a lapsed filing was served, or a live one was not");
  const s = concernAsServed(dir, record, c, ["9"]);
  assert.match(s.text, new RegExp(`${idOf(dir, LIMITED)}:\\n\\[goods of ${escapeRe(LIMITED)}`));
  assert.match(s.text, /all for use in teaching mathematics in schools/);
  assert.ok(!/before deciding, read the goods/.test(s.text), "the block still asks for a read the batch has served");
  const one = packNextBatch(record, null, () => ({ ...s, bytes: 10 }), 15);
  assert.equal(one.keys.length, 1, "a concern larger than the room left was packed with another");
  assert.match(otherConcernsView(record, []), /^\[owner:alder fen ltd\] Alder Fen Ltd — owner/);
});

test("in a batch, a concern named from outside is served once with its goods and joins the batch; the run's own decisions wait", () => {
  const dir = seed({ records: [LIMITED], extra: [{ uri: PLAIN, owner: "Birch Moor Ltd", why: "a", status: "Registered" }] });
  const other = "owner:birch moor ltd";
  keepBatchScope(dir, { session: "clearance-x-y-concern-decision-batch-1", keys: [KEY], run: "refused" });
  const r = idOf(dir, PLAIN, other);
  const d = { concernKey: other, outcome: "set-aside", against: [r], reasons: "other goods", changesAdvice: { value: false, why: "other goods" } };
  const first = recordConcernDecisionsCall(paths(dir), { decisions: [d], run: { nameAssessment: "x" } });
  assert.deepEqual(first.refused.find((x) => x.concernKey === other).problems, [NOT_IN_BATCH(other)]);
  assert.ok(first.refused.some((x) => x.concernKey === null && x.problems.includes(RUN_AFTER_EVERY_BATCH)), "the run's decisions were taken in a batch");
  assert.match(first.served, /cases for handheld game consoles/, "the concern was not served with its goods");
  assert.ok(decisionReading(paths(dir)).unreadRecords([PLAIN]).length === 0, "what was served is not counted as read by the session");
  assert.deepEqual(first.undecidedKeys.sort(), [KEY, other].sort(), "the answer lists concerns outside the batch, or not the one served");
  const again = recordConcernDecisionsCall(paths(dir), { decisions: [d] });
  assert.deepEqual(again.refused.filter((x) => x.concernKey === other), [], "the served concern was refused again");
  // The stage's check holds the session to its batch, the served concern included, and owes no run decisions of it.
  const check = (p) => validators.concernDecision(paths(dir).concernRecord, readFileSync(paths(dir).concernRecord, "utf8"));
  assert.match(check().reason ?? "", /concern_undecided:1/);
  clearBatchScope(dir);
  assert.match(check().reason ?? "", /concern_undecided:1|concern_run_decisions_missing/);
});

// ── A register group too large for one batch, in parts ──────────────────────────────────────────────────────────────

const GROUP = Array.from({ length: 12 }, (_, i) => `/mark/eu/${6001 + i}`);
function groupBody(uri) {
  const n = Number(uri.split("/").pop());
  // The 7000s come in parts at the real batch size: a few long filings, about 30 KB of goods each, and many short ones.
  const words = n >= 7000 && n < 7100 ? "measuring instruments ".repeat(1400) : n >= 7100 ? "measuring instruments ".repeat(60) : "measuring instruments ".repeat(40);
  return { _uri: uri, markText: "QUILLAVEN", owner: `Holder ${n} Ltd`, status: "Registered",
    goodsServices: [{ classes: ["9"], description: `Invented goods line ${n}: ${words}`, language: "en" }] };
}
const seedGroup = () => seed({ records: [], groups: [{ groupId: "b", group: "b", owners: GROUP.map((u) => `Holder ${u.split("/").pop()} Ltd`),
  recordIds: GROUP, lineKeys: [], goodsToRead: GROUP, reason: "the same word on other goods" }] });

test("a group too large for one batch comes in parts: each names its nearest filing, and its last part serves those again", () => {
  const dir = seedGroup();
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const g = record.concerns.find((c) => c.concernKey === "group:b");
  const served = concernAsServed(dir, record, g, ["9"]);
  const slices = groupSlices(served, Math.ceil(served.bytes / 2.2));
  assert.ok(slices.length >= 3, `guard: ${slices.length} parts`);
  assert.deepEqual(slices.flat(), GROUP, "a filing was left out of the parts, or served twice");
  g.parts = { slices, named: {} };
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  const at = groupPartAt(g);
  assert.deepEqual(at, { k: 1, of: slices.length });
  keepBatchScope(dir, { session: "clearance-x-y-concern-decision-batch-1", keys: [], part: { group: "group:b", ...at }, run: "refused" });
  const answer = { concernKey: "group:b", outcome: "finding", band: "Low", reasons: "x", changesAdvice: { value: false, why: "other goods" }, for: ["g1"] };
  assert.deepEqual(problemsOf(dir, answer, "group:b"), [ANSWERED_BEFORE_LAST_PART("group:b")]);
  assert.deepEqual(problemsOf(dir, { concernKey: "group:b" }, "group:b"), [PART_NAMES_NONE(1, "group:b")]);
  const outside = slices[1][0];
  assert.deepEqual(problemsOf(dir, { concernKey: "group:b", nearest: [{ record: outside, term: "measuring instruments" }] }, "group:b"), [NOT_OF_THIS_PART(outside)]);
  const near = slices[0][0];
  assert.match(problemsOf(dir, { concernKey: "group:b", nearest: [{ record: near, term: "game consoles" }] }, "group:b").join(" | "), /is not in that registration's goods/);
  const check = () => validators.concernDecision(paths(dir).concernRecord, readFileSync(paths(dir).concernRecord, "utf8"));
  assert.match(check().reason ?? "", /concern_part_nearest_missing:1/);
  // Part 1 takes one filing out and names its nearest: the split is decided here, and the group is still unanswered.
  const taken = slices[0][1] ?? null;
  const entry = { concernKey: "group:b", nearest: [{ record: near, term: `invented goods line ${near.split("/").pop()}` }],
    ...(taken ? { split: [{ key: "record:taken-out", records: [taken], owner: "Holder Ltd", reason: "claims the client's goods" }] } : {}) };
  assert.deepEqual(problemsOf(dir, entry, "group:b"), []);
  const held = concernOf(dir, "group:b");
  assert.equal(held.decision ?? null, null, "the group was answered before its last part");
  assert.deepEqual(held.parts.named[1].map((t) => t.record), [near]);
  if (taken) assert.ok(concernOf(dir, "record:taken-out"), "the split was not applied");
  // The last part is served its own filings and, again, the filing each earlier part named.
  held.parts.named = Object.fromEntries(slices.slice(0, -1).map((s, i) => [i + 1, [{ record: s[0], term: "x" }]]));
  const rec2 = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  rec2.concerns = rec2.concerns.map((c) => (c.concernKey === "group:b" ? held : c));
  const last = groupPartAsServed(dir, rec2, held, ["9"], groupPartAt(held));
  assert.equal(groupPartAt(held).k, slices.length);
  for (const s of slices.slice(0, -1)) assert.match(last.text, new RegExp(`${escapeRe(s[0])} \\(named nearest in part`));
  // The last part is made up once the earlier parts have run: what it serves again is counted, and what of its slice does
  // not fit goes into one more part before it, which names its own nearest filing.
  const size = () => 10;
  assert.deepEqual(lastPartSlices([["a", "b"], ["c", "d", "e"]], { head: 5, again: 10, sizeOf: size, budget: 50 }).slices, [["a", "b"], ["c", "d", "e"]]);
  // Room is kept for the filing the new part will name, at most its largest.
  const made = lastPartSlices([["a", "b"], ["c", "d", "e"]], { head: 5, again: 20, sizeOf: size, budget: 45 });
  assert.deepEqual(made.slices, [["a", "b"], ["c", "d"], ["e"]]);
  assert.equal(made.added, true);
  assert.equal(lastPartSlices([["a"], ["b", "c"]], { head: 5, again: 60, sizeOf: size, budget: 50 }).over, true, "served-again filings alone over the size were not flagged");
  // No filing fits beside what is served again: the whole slice goes before it, and the last part holds those alone.
  assert.deepEqual(lastPartSlices([["a"], ["b", "c"]], { head: 5, again: 40, sizeOf: size, budget: 50 }).slices, [["a"], ["b", "c"], []]);
  // A return answered in the last part is also served the filing its question names, though its evidence names none.
  const asked = slices[0].at(-1);
  const returned = { ...held, review: { verdict: "returned", question: `the complete goods statement of ${asked} is now held (it was cut when this was decided)`, evidence: [] } };
  assert.match(groupPartAsServed(dir, rec2, returned, ["9"], groupPartAt(returned)).text, new RegExp(`${escapeRe(asked)} \\(cited by the review's question\\)`));
});

test("a run resumed after some batches keeps their decisions, and its next batch is what is left", () => {
  const dir = seed({ records: [LIMITED], extra: [{ uri: PLAIN, owner: "Birch Moor Ltd", why: "a", status: "Registered" }] });
  const built = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const held = structuredClone(built);
  held.concerns[0].decision = { outcome: "set-aside", reasons: "decided in an earlier batch", changesAdvice: { value: false, why: "other goods" }, against: ["r1"] };
  const { record, keys } = carryDecisions(held, built);
  assert.deepEqual(keys, [built.concerns[1].concernKey], "the resumed run would decide again a concern an earlier batch decided");
  assert.equal(record.concerns[0].decision.reasons, "decided in an earlier batch");
  const next = packNextBatch(record, null, (c) => ({ key: c.concernKey, bytes: 1, served: [], missed: [] }));
  assert.deepEqual(next.keys, [built.concerns[1].concernKey]);
});

test("the driver's next session is the next batch, or the next part of a group too large for one", () => {
  const dir = seedGroup();
  const next = nextDecisionSession(paths(dir), null, ["9"]);
  assert.equal(next.kind, next.bytes > 150_000 ? "part" : "batch");
  assert.deepEqual(next.keys.length ? next.keys : [next.group], ["group:b"]);
  // What the batch serves is logged as read by the batch's own session, in the rows the run already counts.
  logServedAsRead(dir, "clearance-x-y-concern-decision-batch-1", next, ["9"]);
  const rows = readFileSync(paths(dir).readingLog, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(rows.every((r) => r.tool === "band_record" && r.args.goods === true && r.served_with === "decision-batch"));
  assert.equal(decisionReading(paths(dir)).unreadGoods(concernOf(dir, "group:b").evidence.groups[0]).length, next.kind === "part" ? GROUP.length - next.concerns[0].served.length : 0);
  assert.ok(existsSync(paths(dir).concernRecord));
});

test("the driver makes up a group's last part when it comes to it: a slice its named filings push over the batch size gives one more part", () => {
  const LONG = [...Array.from({ length: 4 }, (_, i) => `/mark/eu/${7001 + i}`), ...Array.from({ length: 130 }, (_, i) => `/mark/eu/${7101 + i}`)];
  const dir = seed({ records: [], groups: [{ groupId: "b", group: "b", owners: LONG.map((u) => `Holder ${u.split("/").pop()} Ltd`),
    recordIds: LONG, lineKeys: [], goodsToRead: LONG, reason: "the same word on other goods" }] });
  const first = nextDecisionSession(paths(dir), null, ["9"]);
  assert.equal(first.kind, "part", "guard: the long group did not come in parts");
  const g = concernOf(dir, "group:b");
  const of = g.parts.slices.length;
  assert.ok(of >= 2, `guard: ${of} parts`);
  // The parts as the slicer might leave them: the long filings first, and a last slice of short filings filled close to the
  // batch size. The first part names a long filing, so the last part with it served again is over the size.
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const held = record.concerns.find((c) => c.concernKey === "group:b");
  held.parts.slices = [LONG.slice(0, 4), LONG.slice(4)];
  held.parts.named = { 1: [{ record: LONG[0], term: "measuring instruments" }] };
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  const next = nextDecisionSession(paths(dir), null, ["9"]);
  const after = concernOf(dir, "group:b");
  assert.equal(after.parts.slices.length, 3, "the filings that did not fit did not go into one more part");
  assert.equal(next.k, 2, "the new part is not the one served next");
  assert.deepEqual(after.parts.slices.flat().sort(), LONG.slice().sort(), "a filing was lost or doubled in the new part");
  // As each new part names its nearest, the last part is made up again, until with everything it serves again it holds
  // within the batch size.
  let at = next;
  for (let i = 0; i < 6 && at.k < at.of; i++) {
    const r = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
    const h = r.concerns.find((c) => c.concernKey === "group:b");
    h.parts.named[at.k] = [{ record: h.parts.slices[at.k - 1][0], term: "measuring instruments" }];
    writeFileSync(paths(dir).concernRecord, JSON.stringify(r, null, 2) + "\n");
    at = nextDecisionSession(paths(dir), null, ["9"]);
  }
  assert.equal(at.k, at.of, "the last part was never served");
  assert.ok(at.bytes <= 150_000, `the last part is ${at.bytes} bytes, over the batch size`);
  assert.deepEqual(concernOf(dir, "group:b").parts.slices.flat().sort(), LONG.slice().sort());
});

test("a run resumed part-way through a group in parts keeps the parts it ran, the filing each named and what each split out", () => {
  const dir = seedGroup();
  const built = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const held = structuredClone(built);
  const g = held.concerns.find((c) => c.concernKey === "group:b");
  g.parts = { slices: [GROUP.slice(0, 6), GROUP.slice(6)], named: { 1: [{ record: GROUP[0], term: "measuring instruments" }] } };
  // Part 1 took one filing out, and decided it there.
  g.evidence.groups[0].recordIds = g.evidence.groups[0].recordIds.filter((u) => u !== GROUP[1]);
  g.evidence.groups[0].takenOut = [{ uri: GROUP[1], into: "record:taken-out" }];
  held.concerns.push({ ...structuredClone(g), concernKey: "record:taken-out", splitFrom: { key: "group:b", reason: "claims the client's goods" }, parts: undefined,
    evidence: { pages: [], records: [{ id: "r1", uri: GROUP[1], why: null, fromGroup: "b" }], groups: [] },
    decision: { outcome: "set-aside", reasons: "decided in part 1", changesAdvice: { value: false, why: "other goods" }, against: ["r1"] } });
  const { record, keys } = carryDecisions(held, built);
  const kept = record.concerns.find((c) => c.concernKey === "group:b");
  assert.deepEqual(kept.parts.named[1].map((t) => t.record), [GROUP[0]], "the part's named filing was lost");
  assert.equal(kept.parts.slices.length, 2, "the group's parts were lost");
  assert.ok(!kept.evidence.groups[0].recordIds.includes(GROUP[1]), "the filing split out came back into the group");
  assert.equal(record.concerns.find((c) => c.concernKey === "record:taken-out")?.decision?.reasons, "decided in part 1", "the split decided in part 1 was lost");
  assert.ok(!keys.includes("group:b"), "the group in parts is counted as moved evidence");
  assert.equal(groupPartAt(kept).k, 2, "the resumed group does not go on from its next part");
  // Where the group's evidence moved, it is built again from the run's files, and starts over.
  const moved = structuredClone(built);
  moved.concerns.find((c) => c.concernKey === "group:b").builtHash = "moved";
  assert.ok(carryDecisions(held, moved).keys.includes("group:b"));
});

// ── A filing split out of a group in parts ──────────────────────────────────────────────────────────────────────────
//
// A filing split out of a group is a concern of its own. It used to take its group's parts with it, so when the review
// returned it the driver served it as the group's last part: the group's named filings, and none of its own. Its decision
// still passed the reading check, because the group's parts had read its filing in their own sessions.

const CHILD = "record:taken-out";
const childFinding = (n, extra = {}) => finding([level(["r1"], { terms: [{ record: "r1", term: `invented goods line ${n}` }] })], { concernKey: CHILD, ...extra });
/** The group of twelve, in two parts, as the driver keeps them. */
function seedGroupInParts() {
  const dir = seedGroup();
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  record.concerns.find((c) => c.concernKey === "group:b").parts = { slices: [GROUP.slice(0, 6), GROUP.slice(6)], named: {} };
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  return dir;
}
const editRecord = (dir, fn) => { const r = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")); fn(r); writeFileSync(paths(dir).concernRecord, JSON.stringify(r, null, 2) + "\n"); };
const returnIt = (dir, key) => editRecord(dir, (r) => { const c = r.concerns.find((x) => x.concernKey === key); c.decision = null; c.review = { verdict: "returned", question: "is the goods overlap weighed", evidence: [] }; });
const servedUris = (next) => next.concerns.flatMap((s) => s.served.map((g) => g.uri));

test("a filing split out of a group in parts is decided as itself: served its own goods, never the group's remaining parts", () => {
  const dir = seedGroupInParts();
  const S1 = "clearance-x-y-concern-decision-batch-1";
  const p1 = nextDecisionSession(paths(dir), null, ["9"]);
  assert.equal(p1.kind, "part", "guard: the group is not in parts");
  keepBatchScope(dir, { session: S1, keys: [], part: { group: "group:b", k: p1.k, of: p1.of }, run: "refused" });
  logServedAsRead(dir, S1, p1, ["9"]);
  // Part 1 takes one of its filings out, and decides it there with its goods in view.
  const near = GROUP[0], TAKEN = GROUP[1];
  assert.deepEqual(problemsOf(dir, { concernKey: "group:b", nearest: [{ record: near, term: "invented goods line 6001" }],
    split: [{ key: CHILD, records: [TAKEN], owner: "Holder 6002 Ltd", reason: "claims the client's goods" }] }, "group:b"), []);
  assert.equal(concernOf(dir, CHILD).parts, undefined, "the split took its group's parts");
  assert.deepEqual(problemsOf(dir, childFinding(6002), CHILD), [], "the split was not decided in the part that served its goods");
  // The review returns it: the driver hands it alone, in a batch, with its own filing's goods and none of the group's.
  returnIt(dir, CHILD);
  clearBatchScope(dir);
  const again = nextDecisionSession(paths(dir), [CHILD], ["9"]);
  assert.equal(again.kind, "batch", "the returned split was served as a part of its group");
  assert.deepEqual(again.keys, [CHILD]);
  assert.deepEqual(servedUris(again), [TAKEN], "the returned split was not served its own filing's goods alone");
  // A session that is not handed its goods does not count the group's reads of its filing as its own.
  const S2 = "clearance-x-y-concern-decision-batch-2";
  keepBatchScope(dir, { session: S2, keys: [CHILD], run: "allowed" });
  assert.match(problemsOf(dir, childFinding(6002), CHILD).join(" | "), /have not had their goods in the ordered classes read/, "a read the group's part made counted for the split");
  logServedAsRead(dir, S2, again, ["9"]);
  assert.deepEqual(problemsOf(dir, childFinding(6002), CHILD), []);
});

test("a split filing an earlier build saved with its group's parts is still decided as itself, and its siblings and its group stand", () => {
  const dir = seedGroupInParts();
  // The shape such a record holds: three filings split out of the group, each with a copy of the group's parts and the
  // filings they named, two decided and one returned. The group itself was answered in its last part.
  const kids = [[CHILD, GROUP[1]], ["record:second", GROUP[2]], ["record:third", GROUP[7]]];
  editRecord(dir, (r) => {
    const g = r.concerns.find((c) => c.concernKey === "group:b");
    g.parts.named = { 1: [{ record: GROUP[0], term: "invented goods line 6001" }] };
    for (const [key, uri] of kids) {
      g.evidence.groups[0].recordIds = g.evidence.groups[0].recordIds.filter((u) => u !== uri);
      r.concerns.push({ ...structuredClone(g), concernKey: key, splitFrom: { key: "group:b", reason: "claims the client's goods" },
        owner: { name: `Holder ${uri.split("/").pop()} Ltd`, aliases: [], identified: "register" },
        evidence: { pages: [], records: [{ id: "r1", uri, why: null, fromGroup: "b" }], groups: [] },
        decision: key === CHILD ? null : { outcome: "set-aside", reasons: "decided in its part", changesAdvice: { value: false, why: "other goods" }, against: ["r1"] } });
    }
    g.decision = { outcome: "set-aside", reasons: "answered in its last part", changesAdvice: { value: false, why: "other goods" }, against: ["g1"] };
  });
  const before = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  assert.ok(before.concerns.find((c) => c.concernKey === CHILD).parts?.slices?.length, "guard: the saved split holds no parts");
  returnIt(dir, CHILD);
  const next = nextDecisionSession(paths(dir), [CHILD], ["9"]);
  assert.equal(next.kind, "batch", "a saved split with its group's parts was served as the group's last part");
  assert.deepEqual(servedUris(next), [GROUP[1]], "a saved split was served its group's named filings in place of its own");
  // Decided in that batch, with its goods in view there, it passes; the parts it carries raise nothing in the stage's check.
  const S5 = "clearance-x-y-concern-decision-batch-5";
  keepBatchScope(dir, { session: S5, keys: [CHILD], run: "allowed" });
  logServedAsRead(dir, S5, next, ["9"]);
  assert.deepEqual(problemsOf(dir, childFinding(6002), CHILD), []);
  assert.doesNotMatch(validators.concernDecision(paths(dir).concernRecord, readFileSync(paths(dir).concernRecord, "utf8")).reason ?? "", /concern_part/);
  clearBatchScope(dir);
  const after = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  for (const key of ["record:second", "record:third", "group:b"]) {
    assert.deepEqual(after.concerns.find((c) => c.concernKey === key).decision, before.concerns.find((c) => c.concernKey === key).decision, `${key}'s decision moved`);
  }
  assert.deepEqual(after.concerns.find((c) => c.concernKey === "group:b").parts, before.concerns.find((c) => c.concernKey === "group:b").parts, "the group's parts moved");
  // Resumed, the run keeps the group in parts and the splits' decisions; the splits keep none of the group's parts.
  const built = buildConcernRecord({ scale: ["Low", "Medium", "High"], records: [], groups: [{ groupId: "b", group: "b", owners: GROUP.map((u) => `Holder ${u.split("/").pop()} Ltd`),
    recordIds: GROUP, lineKeys: [], goodsToRead: GROUP, reason: "the same word on other goods" }] });
  const undecided = structuredClone(after);
  undecided.concerns.find((c) => c.concernKey === "group:b").decision = null;
  const { record, keys } = carryDecisions(undecided, built);
  assert.equal(record.concerns.find((c) => c.concernKey === "group:b").parts.slices.length, 2, "the resumed group lost its parts");
  for (const [key] of kids) assert.equal(record.concerns.find((c) => c.concernKey === key)?.parts, undefined, `${key} kept its group's parts on resume`);
  assert.equal(record.concerns.find((c) => c.concernKey === "record:second").decision.reasons, "decided in its part");
  assert.ok(!keys.includes("group:b"));
  // Where the group's evidence moved, it is built again, and nothing in the record holds parts.
  const moved = structuredClone(built);
  moved.concerns.find((c) => c.concernKey === "group:b").builtHash = "moved";
  assert.ok(carryDecisions(undecided, moved).record.concerns.every((c) => c.parts === undefined), "parts survived a change of evidence");
});

test("a group in parts is still decided through its parts, with what each part's session read", () => {
  const dir = seedGroupInParts();
  const S1 = "clearance-x-y-concern-decision-batch-1", S2 = "clearance-x-y-concern-decision-batch-2";
  const p1 = nextDecisionSession(paths(dir), null, ["9"]);
  keepBatchScope(dir, { session: S1, keys: [], part: { group: "group:b", k: p1.k, of: p1.of }, run: "refused" });
  logServedAsRead(dir, S1, p1, ["9"]);
  assert.deepEqual(problemsOf(dir, { concernKey: "group:b", nearest: [{ record: GROUP[0], term: "invented goods line 6001" }] }, "group:b"), []);
  const p2 = nextDecisionSession(paths(dir), null, ["9"]);
  assert.equal(p2.kind, "part");
  assert.deepEqual([p2.k, p2.of], [2, 2], "the group's last part was not served next");
  keepBatchScope(dir, { session: S2, keys: [], part: { group: "group:b", k: p2.k, of: p2.of }, run: "refused" });
  logServedAsRead(dir, S2, p2, ["9"]);
  // The last part's session holds only its own slice and the named filing; the first part's reads count for the group.
  const answer = { concernKey: "group:b", outcome: "set-aside", reasons: "the group's goods are apart from the offer", changesAdvice: { value: false, why: "other goods" }, against: ["g1"] };
  assert.doesNotMatch(problemsOf(dir, answer, "group:b").join(" | "), /have not had their goods|records whose whole goods/, "the group's first part's reads did not count in its last");
  // Returned, it is served its last part again, as its design asks.
  returnIt(dir, "group:b");
  clearBatchScope(dir);
  const back = nextDecisionSession(paths(dir), ["group:b"], ["9"]);
  assert.equal(back.kind, "part");
  assert.equal(back.k, back.of);
});

test("a pass on returned concerns, or a resumed run, numbers its sessions after the run's earlier ones", () => {
  const dir = seedGroupInParts();
  const base = "clearance-x-y-concern-decision";
  assert.equal(lastDecisionSessionNumber(dir, base), 0);
  logServedAsRead(dir, `${base}-batch-3`, { concerns: [{ key: "group:b", served: [{ uri: GROUP[0], state: "listed", bytes: 1 }], missed: [] }] }, ["9"]);
  const tool = (session) => JSON.stringify({ tool: "band_record", args: { record_id: GROUP[1], goods: true }, ok: true, goods_view: "listed", session });
  writeFileSync(paths(dir).readingLog, readFileSync(paths(dir).readingLog, "utf8") + [tool(`${base}-batch-7`), tool(`${base}-run`), tool("clearance-z-w-concern-decision-batch-9")].join("\n") + "\n");
  assert.equal(lastDecisionSessionNumber(dir, base), 7, "a later pass would take a session key an earlier session used");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A JOIN NAMES, FOR EACH CONCERN IT TAKES IN, THE ITEM THAT SHOWS IT BELONGS.
//
// A concern is joined into another where the evidence shows one owner or one business. A join now names, under `shows`,
// for each concern it takes in, an item of that concern and the one of three grounds it shows: the same owner on the
// register (a register record), the same business on a ruled ground (a page or a record), or the same listing or page
// (a page). The record checks that the item is the joined concern's, that the ground is one of the three, and that it
// fits the item; whether the item does show it is the review's to read. A join that names no such item is refused by
// name, its concern stays its own and is decided on its own, and nothing about the joining decision's other evidence is
// asked: no item has to be cited anywhere else for a join to stand. Every mark and owner below is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildConcernRecord, applyDecisions, JOIN_NO_ITEM, JOIN_ITEM_NOT_HELD, JOIN_GROUND_UNKNOWN, JOIN_GROUND_MISFIT, JOIN_SHOWS_UNJOINED } from "../concern-record.mjs";

const HALF_A = [
  "# Common-law findings — GLIMMERFEN",
  "## Findings — Mark: GLIMMERFEN",
  "<!-- clearotron:section=findings -->",
  "### Consumer-confusion risks",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |",
  "|---|---|---|---|---|---|---|",
  "| \"Glimmerfen Quest\" | store.example | https://store.example/app/12/Glimmerfen_Quest | Ashvale Interactive | Ashvale Interactive | Direct conflict — identical title | Active, 2025 release |",
  "| \"Glimmerfen\" fan wiki | wiki.example | https://wiki.example/glimmerfen | not extracted | not extracted | Fan page | Describes the Ashvale title |",
  "| \"Glimmer Fen\" board game | boardgames.example | https://boardgames.example/glimmer-fen | Orrowby Games | Orrowby Games | Similar title | Tabletop, same audience |",
].join("\n");
const base = () => buildConcernRecord({
  halves: { a: HALF_A, b: "" }, scale: ["Low", "Manageable", "Medium", "High"],
  records: [{ uri: "/mark/eu/tm_glimmerfen-1", owner: "Ashvale Interactive Ltd" }, { uri: "/mark/eu/tm_glimmerfen-2", owner: "Ashvale Interactive Holdings SA" }],
  ownerSearches: [], flags: [],
});
const keyOf = (r, test) => r.concerns.find(test)?.concernKey;
const itemOf = (r, key, kind) => r.concerns.find((c) => c.concernKey === key).evidence[kind][0]?.id;
function setUp() {
  const r = base();
  const k = {
    head: keyOf(r, (c) => c.evidence.records.some((x) => x.uri === "/mark/eu/tm_glimmerfen-1")),
    store: keyOf(r, (c) => c.evidence.pages.some((p) => /store\.example/.test(p.url))),
    wiki: keyOf(r, (c) => c.evidence.pages.some((p) => /wiki\.example/.test(p.url))),
    filing: keyOf(r, (c) => c.evidence.records.some((x) => x.uri === "/mark/eu/tm_glimmerfen-2")),
  };
  for (const [n, v] of Object.entries(k)) assert.ok(v, `the invented record builds the ${n} concern`);
  assert.notEqual(k.head, k.filing, "guard: the second filing is a concern of its own");
  assert.notEqual(k.store, k.filing, "guard: the store page and the second filing are two concerns");
  assert.equal(r.concerns.find((c) => c.concernKey === k.store).evidence.records.length, 0, "guard: the store page's concern holds a register record");
  return { r, k };
}
const decide = (r, key, extra = {}) => ({ concernKey: key, outcome: "finding", band: "High", changesAdvice: { value: true, why: "an identical title in the client's field" },
  reasons: "the decision in words, with both sides", for: [r.concerns.find((c) => c.concernKey === key).evidence.records[0]?.id ?? r.concerns.find((c) => c.concernKey === key).evidence.pages[0].id], ...extra });
const allItems = (r, key) => { const c = r.concerns.find((x) => x.concernKey === key); return [...c.evidence.pages, ...c.evidence.records].map((x) => x.id); };
// Every item of each concern taken in is answered (joinAnswerProblems), so each arm here tests the ground alone.
const R0 = base();
const joinWith = (keys, shows) => ({ join: { keys, reason: "the store page credits the register's owner as the developer", ...(shows ? { shows } : {}),
  weighs: keys.filter((key) => R0.concerns.some((c) => c.concernKey === key)).map((key) => ({ key, items: allItems(R0, key), side: "neither", reason: "it shows who the owner is and bears on neither side of the risk" })) } });
const problemsOf = (out, key) => out.refusals.find((x) => x.concernKey === key)?.problems ?? [];

test("a join that names an item of each concern it takes in, on a ground that fits it, stands, and the joined concern keeps what it showed", () => {
  const { r, k } = setUp();
  const shows = [
    { key: k.store, item: itemOf(r, k.store, "pages"), ground: "same-business" },
    { key: k.filing, item: itemOf(r, k.filing, "records"), ground: "same-owner-on-register" },
  ];
  const out = applyDecisions(r, [decide(r, k.head, joinWith([k.store, k.filing], shows))]);
  assert.deepEqual(problemsOf(out, k.head), []);
  const store = out.record.concerns.find((c) => c.concernKey === k.store);
  assert.deepEqual([store.decision.outcome, store.decision.into], ["joined", k.head]);
  assert.deepEqual(store.decision.shows, [{ item: shows[0].item, ground: "same-business" }]);
  const head = out.record.concerns.find((c) => c.concernKey === k.head);
  assert.ok(head.evidence.pages.some((p) => p.joinedFrom === k.store), "the joined page is not held by the concern it joined");
  // Nothing else is asked of the joining decision: it cites only its own record, and the join stands.
  assert.deepEqual(head.decision.for, [itemOf(r, k.head, "records")]);
});

test("a join that names no item for a concern is refused by name, and that concern stays its own, to be decided on its own", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [decide(r, k.head, joinWith([k.wiki]))]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_NO_ITEM(k.wiki)]);
  const wiki = out.record.concerns.find((c) => c.concernKey === k.wiki);
  assert.equal(wiki.decision ?? null, null, "a refused join decided the concern");
  assert.equal(out.record.concerns.find((c) => c.concernKey === k.head).evidence.pages.some((p) => p.joinedFrom === k.wiki), false);
  // Decided on its own, it stands as any concern's decision does.
  const own = applyDecisions(out.record, [{ concernKey: k.wiki, outcome: "set-aside", against: [itemOf(r, k.wiki, "pages")], reasons: "a fan page about another's title",
    changesAdvice: { value: false, why: "a fan page by someone else" } }]);
  assert.deepEqual(problemsOf(own, k.wiki), []);
});

test("an item that is not the joined concern's, a ground that is not one of the three, and a ground that does not fit the item are each refused", () => {
  const { r, k } = setUp();
  const tries = [
    [{ key: k.store, item: itemOf(r, k.head, "records"), ground: "same-owner-on-register" }, JOIN_ITEM_NOT_HELD(k.store, itemOf(r, k.head, "records"))],
    [{ key: k.store, item: "p99", ground: "same-listing" }, JOIN_ITEM_NOT_HELD(k.store, "p99")],
    [{ key: k.store, item: itemOf(r, k.store, "pages"), ground: "same-title" }, JOIN_GROUND_UNKNOWN(k.store, "same-title")],
    [{ key: k.store, item: itemOf(r, k.store, "pages"), ground: "same-owner-on-register" }, JOIN_GROUND_MISFIT(k.store, itemOf(r, k.store, "pages"), "same-owner-on-register")],
    [{ key: k.filing, item: itemOf(r, k.filing, "records"), ground: "same-listing" }, JOIN_GROUND_MISFIT(k.filing, itemOf(r, k.filing, "records"), "same-listing")],
  ];
  for (const [shown, problem] of tries) {
    const out = applyDecisions(r, [decide(r, k.head, joinWith([shown.key], [shown]))]);
    assert.deepEqual(problemsOf(out, k.head), [problem], JSON.stringify(shown));
    assert.equal(out.record.concerns.find((c) => c.concernKey === shown.key).decision ?? null, null, "a refused join decided the concern");
  }
});

test("a ground named for a concern the join does not take in is refused", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [decide(r, k.head, joinWith([k.store], [
    { key: k.store, item: itemOf(r, k.store, "pages"), ground: "same-listing" },
    { key: k.wiki, item: itemOf(r, k.wiki, "pages"), ground: "same-listing" }]))]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_SHOWS_UNJOINED(k.wiki)]);
});

test("a join refused for its ground is refused with every other problem the decision has, in one answer", () => {
  const { r, k } = setUp();
  const bad = decide(r, k.head, { ...joinWith([k.wiki]), outcome: "maybe" });
  const problems = problemsOf(applyDecisions(r, [bad]), k.head);
  assert.ok(problems.some((p) => /outcome must be one of/.test(p)), JSON.stringify(problems));
  assert.ok(problems.includes(JOIN_NO_ITEM(k.wiki)), JSON.stringify(problems));
});

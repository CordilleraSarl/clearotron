// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// EVERY JOINED SOURCE IS ANSWERED: FOR, AGAINST, BOTH, OR NEITHER WITH ITS REASON. NONE IS LEFT SILENT.
//
// A join and the weighing of what it brings are two things. The join names the item that shows a concern belongs
// (a-join-names-the-item-that-shows-the-concern-belongs.test.mjs). A decision's `for` and `against` can cite only the
// items its concern holds, and a join's items reach the concern only once the join is applied, so a decision that joins
// could never cite what it joined. A source that bears on neither side is a valid result, but the absence of a citation
// does not show the decision reached it. So the decision answers, under `join.weighs`, by the joined concern's own ids,
// every page and record each joined concern brings: for, against, both, or neither with the reason, one reason shared by
// several items where it fits. Every item without an answer is named in one refusal. Neither is kept apart: never cited,
// never counted as weighed, owed no name in the finding. Only a record saved before answers existed holds a joined source
// unanswered, and a decision sent again answers for itself: it inherits no earlier answer or citation.
// Every mark and owner below is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildConcernRecord, applyDecisions, applyReview, sourceStanding, joinedSourcesUnnamed, JOIN_NO_ITEM,
  JOIN_WEIGHS_UNJOINED, JOIN_WEIGHS_NOT_HELD, JOIN_WEIGHS_SIDE, JOIN_WEIGHS_UNANSWERED, JOIN_WEIGHS_NO_REASON, JOIN_WEIGHS_TWICE,
  JOIN_WEIGHS_FLOOR_NEITHER, JOIN_WEIGHS_FLOOR_UNANSWERED, renderConcern, isFloorRecord, JOIN_RELEASED_CITED, JOIN_RELEASE_REFUSED } from "../concern-record.mjs";

const HALF_A = [
  "# Common-law findings — GLIMMERFEN",
  "## Findings — Mark: GLIMMERFEN",
  "<!-- clearotron:section=findings -->",
  "### Consumer-confusion risks",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |",
  "|---|---|---|---|---|---|---|",
  "| \"Glimmerfen Quest\" | store.example | https://store.example/app/12/Glimmerfen_Quest | Ashvale Interactive | Ashvale Interactive | Direct conflict — identical title | Active, 2025 release |",
  "| \"Glimmerfen\" fan wiki | wiki.example | https://wiki.example/glimmerfen | not extracted | not extracted | Fan page | Describes the Ashvale title |",
].join("\n");
const base = () => buildConcernRecord({
  halves: { a: HALF_A, b: "" }, scale: ["Low", "Manageable", "Medium", "High"],
  records: [{ uri: "/mark/eu/tm_glimmerfen-1", owner: "Ashvale Interactive Ltd" }, { uri: "/mark/eu/tm_glimmerfen-2", owner: "Ashvale Interactive Holdings SA" }],
  ownerSearches: [], flags: [],
});
const UNRELATED = "a search results page that lists the title among others; it says nothing of this owner's use";
const DUPLICATE = "the same store page as p1, in another language";

// The store's concern holds its product page (p1), the same page in two other languages (p2, p3: duplicates) and a search
// results page (p4: unrelated). The second filing's concern holds its record (r1).
function setUp() {
  const r = base();
  const key = (t) => r.concerns.find(t)?.concernKey;
  const k = {
    head: key((c) => c.evidence.records.some((x) => x.uri === "/mark/eu/tm_glimmerfen-1")),
    store: key((c) => c.evidence.pages.some((p) => /store\.example/.test(p.url))),
    wiki: key((c) => c.evidence.pages.some((p) => /wiki\.example/.test(p.url))),
    filing: key((c) => c.evidence.records.some((x) => x.uri === "/mark/eu/tm_glimmerfen-2")),
  };
  for (const [n, v] of Object.entries(k)) assert.ok(v, `the invented record builds the ${n} concern`);
  assert.equal(new Set(Object.values(k)).size, 4, "guard: four distinct concerns");
  const store = r.concerns.find((c) => c.concernKey === k.store), p1 = store.evidence.pages[0];
  assert.deepEqual([p1.id, store.evidence.pages.length], ["p1", 1], "guard: the store's concern holds its product page alone");
  store.evidence.pages.push({ ...p1, id: "p2", url: p1.url.replace("/app/", "/de/app/") }, { ...p1, id: "p3", url: p1.url.replace("/app/", "/fr/app/") },
    { ...p1, id: "p4", url: "https://store.example/search?q=glimmerfen" });
  assert.equal(r.concerns.find((c) => c.concernKey === k.filing).evidence.records[0].id, "r1");
  return { r, k };
}
const SHOWS = (k) => [{ key: k.store, item: "p1", ground: "same-business" }, { key: k.filing, item: "r1", ground: "same-owner-on-register" }];
const FULL = (k) => [
  { key: k.store, item: "p1", side: "for" },
  { key: k.store, items: ["p2", "p3"], side: "neither", reason: DUPLICATE },
  { key: k.store, item: "p4", side: "neither", reason: UNRELATED },
  { key: k.filing, item: "r1", side: "both" },
];
const hostOf = (r, k, join, extra = {}) => ({ concernKey: k.head, outcome: "finding", band: "High", changesAdvice: { value: true, why: "an identical title in the client's field" },
  reasons: "the decision in words, with both sides", for: [r.concerns.find((c) => c.concernKey === k.head).evidence.records.find((x) => !x.joinedFrom).id],
  join: { keys: [k.store, k.filing], reason: "the store page credits the register's owner as the developer", shows: SHOWS(k), ...join }, ...extra });
const problemsOf = (out, key) => out.refusals.find((x) => x.concernKey === key)?.problems ?? [];
const concern = (rec, key) => rec.concerns.find((c) => c.concernKey === key);
const held = (rec, k) => [...concern(rec, k.head).evidence.pages, ...concern(rec, k.head).evidence.records];
const copyId = (rec, k, from, id) => held(rec, k).find((x) => x.joinedFrom === from && x.joinedId === id)?.id;
const standings = (rec, k) => Object.fromEntries(sourceStanding(concern(rec, k.head)).filter((s) => s.joinedFrom)
  .map((s) => [`${s.joinedFrom === k.store ? "store" : "filing"}:${held(rec, k).find((x) => x.id === s.id).joinedId ?? s.ref}`, s.standing]));

test("every source answered: for, both and neither land as answered, one reason covers two duplicates, and neither is never cited", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]);
  assert.deepEqual(problemsOf(out, k.head), []);
  assert.deepEqual(standings(out.record, k), { "store:p1": "for", "store:p2": "neither", "store:p3": "neither", "store:p4": "neither", "filing:r1": "both" });
  const d = concern(out.record, k.head).decision;
  const neither = ["p2", "p3", "p4"].map((id) => copyId(out.record, k, k.store, id));
  for (const id of neither) assert.ok(!d.for.includes(id) && !(d.against ?? []).includes(id), `${id}, answered neither, was cited`);
  assert.deepEqual(d.neither, [{ reason: DUPLICATE, ids: neither.slice(0, 2) }, { reason: UNRELATED, ids: [neither[2]] }], "one entry, one reason, for the two duplicates");
  const reasons = sourceStanding(concern(out.record, k.head)).filter((s) => s.standing === "neither").map((s) => s.reason);
  assert.deepEqual(reasons, [DUPLICATE, DUPLICATE, UNRELATED]);
});

test("neither costs the writer nothing: its finding owes a name for what was weighed, never for what bears on neither side", () => {
  const { r, k } = setUp();
  const rec = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]).record;
  const owed = joinedSourcesUnnamed(concern(rec, k.head), { owner: { registrations: [{ uri: "/mark/eu/tm_glimmerfen-1" }] } });
  assert.deepEqual(owed.sort(), [copyId(rec, k, k.store, "p1"), copyId(rec, k, k.filing, "r1")].sort());
});

test("a missing answer: one refusal names every unanswered item of every joined concern, and nothing is joined", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [hostOf(r, k, { weighs: [{ key: k.store, item: "p1", side: "for" }] })]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_WEIGHS_UNANSWERED(k.store, 3, "p2, p3, p4"), JOIN_WEIGHS_UNANSWERED(k.filing, 1, "r1")]);
  for (const key of [k.head, k.store, k.filing]) assert.equal(concern(out.record, key).decision ?? null, null, `${key} was decided by a refused join`);
  const fixed = applyDecisions(out.record, [hostOf(out.record, k, { weighs: FULL(k) })]);
  assert.deepEqual(problemsOf(fixed, k.head), [], "the one correction answers them all");
});

test("a join with no answers at all is refused: silence is not neither", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [hostOf(r, k, {})]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_WEIGHS_UNANSWERED(k.store, 4, "p1, p2, p3, p4"), JOIN_WEIGHS_UNANSWERED(k.filing, 1, "r1")]);
});

test("each malformed answer is named, all of them in the one refusal", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [hostOf(r, k, { weighs: [
    { key: k.store, item: "p1", side: "for" },
    { key: k.store, items: ["p2", "p3"], side: "neither" },
    { key: k.store, item: "p4", side: "maybe" },
    { key: k.store, item: "p1", side: "against" },
    { key: k.store, item: "p9", side: "for" },
    { key: k.wiki, item: "p1", side: "neither", reason: UNRELATED },
    { key: k.filing, item: "r1", side: "for" },
  ] })]);
  assert.deepEqual(problemsOf(out, k.head), [
    JOIN_WEIGHS_NO_REASON(k.store, "p2, p3"), JOIN_WEIGHS_SIDE(k.store, "p4", "maybe"), JOIN_WEIGHS_TWICE(k.store, "p1"), JOIN_WEIGHS_NOT_HELD(k.store, "p9"),
    JOIN_WEIGHS_UNJOINED(k.wiki), JOIN_WEIGHS_UNANSWERED(k.store, 1, "p4"),
  ]);
});

test("an unsupported join is refused with its unanswered items in one answer, and the concern is decided apart", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [hostOf(r, k, { shows: [SHOWS(k)[0]], weighs: FULL(k).filter((w) => w.key === k.store) })]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_NO_ITEM(k.filing), JOIN_WEIGHS_UNANSWERED(k.filing, 1, "r1")]);
  // The correction leaves the filing unjoined and decides it on its own.
  const apart = applyDecisions(out.record, [
    hostOf(out.record, k, { keys: [k.store], shows: [SHOWS(k)[0]], weighs: FULL(k).filter((w) => w.key === k.store) }),
    { concernKey: k.filing, outcome: "finding", band: "Medium", for: ["r1"], reasons: "the decision in words, with both sides", changesAdvice: { value: true, why: "a live filing of the same mark" } },
  ]);
  assert.deepEqual(problemsOf(apart, k.head), []);
  assert.deepEqual(problemsOf(apart, k.filing), []);
  assert.equal(concern(apart.record, k.filing).decision.outcome, "finding");
  assert.ok(!concern(apart.record, k.head).evidence.records.some((x) => x.joinedFrom === k.filing));
});

test("a mixed batch: the complete join stands, the silent one is refused by name, and its concern stays to be decided", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [
    hostOf(r, k, { keys: [k.store], shows: [SHOWS(k)[0]], weighs: FULL(k).filter((w) => w.key === k.store) }),
    { concernKey: k.filing, outcome: "finding", band: "Medium", for: ["r1"], reasons: "the decision in words, with both sides", changesAdvice: { value: true, why: "a live filing of the same mark" },
      join: { keys: [k.wiki], reason: "the wiki describes the title", shows: [{ key: k.wiki, item: "p1", ground: "same-business" }] } },
  ]);
  assert.deepEqual(problemsOf(out, k.head), []);
  assert.deepEqual(problemsOf(out, k.filing), [JOIN_WEIGHS_UNANSWERED(k.wiki, 1, "p1")]);
  assert.equal(concern(out.record, k.head).decision.outcome, "finding");
  assert.equal(concern(out.record, k.wiki).decision ?? null, null, "the wiki was joined by a refused decision");
});

test("a saved record from before answers: its joined sources read unanswered, never weighed, and a decision sent again must answer them", () => {
  const { r, k } = setUp();
  // As such a record was saved: copies with no id of their own concern, cited by nothing, and no answers kept.
  const old = structuredClone(applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]).record);
  const h = concern(old, k.head);
  const copies = new Set(held(old, k).filter((x) => x.joinedFrom).map((x) => x.id));
  for (const x of held(old, k)) delete x.joinedId;
  h.decision.for = h.decision.for.filter((id) => !copies.has(id));
  h.decision.against = []; delete h.decision.neither; delete h.decision.join.weighs;
  assert.deepEqual([...new Set(sourceStanding(h).filter((s) => s.joinedFrom).map((s) => s.standing))], ["unanswered"]);
  assert.deepEqual(joinedSourcesUnnamed(h, { owner: { registrations: [] } }), [], "an unanswered source is not counted as weighed");
  const back = applyReview(old, [{ concernKey: k.head, verdict: "returned", question: "is the band right on the store page?" }]).record;
  const silent = applyDecisions(back, [hostOf(back, k, {})]);
  assert.deepEqual(problemsOf(silent, k.head), [JOIN_WEIGHS_UNANSWERED(k.store, 4, "p1, p2, p3, p4"), JOIN_WEIGHS_UNANSWERED(k.filing, 1, "r1")]);
  // Answered by the joined concern's own ids, the old copies are found by their address.
  const answered = applyDecisions(back, [hostOf(back, k, { weighs: FULL(k) })]);
  assert.deepEqual(problemsOf(answered, k.head), []);
  const s = sourceStanding(concern(answered.record, k.head)).filter((x) => x.joinedFrom).map((x) => x.standing).sort();
  assert.deepEqual(s, ["both", "for", "neither", "neither", "neither"]);
});

test("a decision sent again inherits nothing: its answers replace the earlier ones, and a returned concern takes its answers with it", () => {
  const { r, k } = setUp();
  const first = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]).record;
  const back = applyReview(first, [{ concernKey: k.head, verdict: "returned", question: "is the band right on the store page?" }]).record;
  const changed = applyDecisions(back, [hostOf(back, k, { weighs: [
    { key: k.store, items: ["p1", "p2", "p3"], side: "neither", reason: DUPLICATE }, { key: k.store, item: "p4", side: "neither", reason: UNRELATED },
    { key: k.filing, item: "r1", side: "for" },
  ] })]);
  assert.deepEqual(problemsOf(changed, k.head), []);
  assert.equal(standings(changed.record, k)["store:p1"], "neither", "the earlier for on the store page carried over");
  assert.ok(!concern(changed.record, k.head).decision.for.includes(copyId(changed.record, k, k.store, "p1")));
  assert.equal(standings(changed.record, k)["filing:r1"], "for", "the earlier both carried over");

  // The store's concern is returned: its copies leave, its neither answers with them, and a decision that weighed none of them stands.
  const out = applyReview(changed.record, [{ concernKey: k.store, verdict: "returned", question: "is the store page this owner's?" }]);
  assert.deepEqual(out.returned, [k.store]);
  const d = concern(out.record, k.head).decision;
  assert.ok(d, "a decision that weighed none of the returned concern's items was returned with it");
  assert.deepEqual(d.neither ?? [], [], "an answer for a source the concern no longer holds stayed");
  // One that weighed the store page goes back with it.
  const weighed = applyReview(first, [{ concernKey: k.store, verdict: "returned", question: "is the store page this owner's?" }]);
  assert.deepEqual(weighed.returned.sort(), [k.head, k.store].sort());
});

test("a decision cannot mark its own neither: one it sends is dropped, and only answers under join.weighs stand", () => {
  const { r, k } = setUp();
  const out = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) }, { neither: [{ reason: UNRELATED, ids: ["p1", "p2", "p3", "p4", "p5", "r1", "r2"] }] })]);
  assert.deepEqual(problemsOf(out, k.head), []);
  const d = concern(out.record, k.head).decision;
  assert.deepEqual(d.neither.flatMap((n) => n.ids).sort(), ["p2", "p3", "p4"].map((id) => copyId(out.record, k, k.store, id)).sort());
});

test("a decision sent again that drops a joined concern from its join releases it: its copies leave, and it is decided on its own", () => {
  const { r, k } = setUp();
  const first = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]).record;
  const back = applyReview(first, [{ concernKey: k.head, verdict: "returned", question: "is the band right on the store page?" }]).record;
  const storeOnly = { keys: [k.store], shows: [SHOWS(k)[0]], weighs: FULL(k).filter((w) => w.key === k.store) };
  const own = { concernKey: k.filing, outcome: "finding", band: "Medium", for: ["r1"], reasons: "the decision in words, with both sides", changesAdvice: { value: true, why: "a live filing of the same mark" } };
  // Released and decided apart in the same call, in either order.
  for (const batch of [[hostOf(back, k, storeOnly), own], [own, hostOf(back, k, storeOnly)]]) {
    const out = applyDecisions(back, batch);
    assert.deepEqual([problemsOf(out, k.head), problemsOf(out, k.filing)], [[], []]);
    assert.ok(!held(out.record, k).some((x) => x.joinedFrom === k.filing), "the released concern's copies stayed");
    assert.equal(concern(out.record, k.filing).decision.outcome, "finding");
  }
  // Released and not decided: it is named as having no decision, never carried silently.
  const alone = applyDecisions(back, [hostOf(back, k, storeOnly)]);
  assert.deepEqual(problemsOf(alone, k.filing), ["no decision"]);
  // What it leaves with may not be answered or cited by the decision that releases it.
  assert.deepEqual(problemsOf(applyDecisions(back, [hostOf(back, k, { ...storeOnly, weighs: [...storeOnly.weighs, { key: k.filing, item: "r1", side: "for" }] }), own]), k.head),
    [JOIN_WEIGHS_UNJOINED(k.filing)]);
  const copy = held(back, k).find((x) => x.joinedFrom === k.filing).id;
  const citing = hostOf(back, k, storeOnly); citing.for = [...citing.for, copy];
  assert.deepEqual(problemsOf(applyDecisions(back, [citing, own]), k.head), [JOIN_RELEASED_CITED(k.filing, copy)]);
});

test("the review reads each neither answer with its reason and the items it covers, apart from what is cited", async () => {
  const { reviewEntry } = await import("../concern-record.mjs");
  const { r, k } = setUp();
  const rec = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]).record;
  const e = reviewEntry(concern(rec, k.head));
  assert.deepEqual(e.neither.map((n) => [n.reason, n.items.map((x) => x.url)]), [
    [DUPLICATE, ["https://store.example/de/app/12/Glimmerfen_Quest", "https://store.example/fr/app/12/Glimmerfen_Quest"]],
    [UNRELATED, ["https://store.example/search?q=glimmerfen"]],
  ]);
  const cited = new Set([...e.for, ...e.against].map((x) => x.id));
  assert.ok(e.neither.flatMap((n) => n.items).every((x) => !cited.has(x.id)));
  // A decision with nothing answered neither shows the review no such entry.
  const plain = applyDecisions(r, [hostOf(r, k, { weighs: [{ key: k.store, items: ["p1", "p2", "p3", "p4"], side: "for" }, { key: k.filing, item: "r1", side: "for" }] })]).record;
  assert.equal("neither" in reviewEntry(concern(plain, k.head)), false);
});


// ── A FLOOR IS WEIGHED, OR ITS CONCERN STAYS ITS OWN ────────────────────────────────────────────────────────────────
//
// A floor (a live identical or near-identical record in an ordered or added class) joined into another concern is weighed,
// for, against or both, or its concern is decided on its own. It is never answered neither, and never left unanswered.
// The invented case: the holding company's concern brings a registered identical record (a floor by the run's floors
// list), a pending identical filing (a floor by line (a)) and a pending filing of another mark (no floor); the store's
// concern brings its product page, a second view of that listing and an unrelated search page.
const floorCase = ({ floors = ["/mark/eu/tm_glimmerfen-2"] } = {}) => {
  const r = buildConcernRecord({
    halves: { a: HALF_A, b: "" }, scale: ["Low", "Manageable", "Medium", "High"], ownerSearches: [], flags: [],
    records: [
      { uri: "/mark/eu/tm_glimmerfen-1", owner: "Ashvale Interactive Ltd", why: "kept-line-by-line", status: "registered", trademark: "GLIMMERFEN" },
      { uri: "/mark/eu/tm_glimmerfen-2", owner: "Ashvale Interactive Holdings SA", why: "kept-line-by-line", status: "registered", trademark: "GLIMMERFEN" },
      { uri: "/mark/eu/tm_glimmerfen-3", owner: "Ashvale Interactive Holdings SA", why: "a", status: "pending", trademark: "GLIMMERFEN QUEST" },
      { uri: "/mark/eu/tm_ashvale-4", owner: "Ashvale Interactive Holdings SA", why: "no-line", status: "pending", trademark: "ASHVALE NORTH" },
    ],
    ...(floors ? { floors } : {}),
  });
  const key = (t) => r.concerns.find(t)?.concernKey;
  const k = {
    head: key((c) => c.evidence.records.some((x) => x.uri === "/mark/eu/tm_glimmerfen-1")),
    holding: key((c) => c.evidence.records.some((x) => x.uri === "/mark/eu/tm_glimmerfen-2")),
    store: key((c) => c.evidence.pages.some((p) => /store\.example/.test(p.url))),
  };
  assert.equal(new Set(Object.values(k)).size, 3, "guard: three distinct concerns");
  const holding = r.concerns.find((c) => c.concernKey === k.holding);
  assert.deepEqual(holding.evidence.records.map((x) => [x.id, x.uri]), [["r1", "/mark/eu/tm_glimmerfen-2"], ["r2", "/mark/eu/tm_glimmerfen-3"], ["r3", "/mark/eu/tm_ashvale-4"]]);
  const store = r.concerns.find((c) => c.concernKey === k.store), p1 = store.evidence.pages[0];
  store.evidence.pages.push({ ...p1, id: "p2", url: p1.url.replace("/app/", "/de/app/") }, { ...p1, id: "p3", url: "https://store.example/search?q=glimmerfen" });
  return { r, k };
};
const floorJoin = (r, k, weighs, extra = {}) => ({ concernKey: k.head, outcome: "finding", band: "High", changesAdvice: { value: true, why: "an identical mark in the client's field" },
  reasons: "the decision in words, with both sides", for: ["r1"],
  join: { keys: [k.holding, k.store], reason: "the register shows the holding company's name change; the store page credits it as developer",
    shows: [{ key: k.holding, item: "r1", ground: "same-owner-on-register" }, { key: k.store, item: "p1", ground: "same-business" }], weighs, ...extra } });
const SECOND_VIEW = "the same listing as p1, in another view";
const NEITHER_OK = (k) => [
  { key: k.store, item: "p1", side: "for" },
  { key: k.store, items: ["p2"], side: "neither", reason: SECOND_VIEW },
  { key: k.store, item: "p3", side: "neither", reason: UNRELATED },
  { key: k.holding, item: "r3", side: "neither", reason: "a pending filing of another mark, ASHVALE NORTH, in no ordered class" },
];

test("a floor answered neither is refused, the registered one and the pending one alike; neither stands for the page, the second view and the other filing", () => {
  const { r, k } = floorCase();
  const out = applyDecisions(r, [floorJoin(r, k, [...NEITHER_OK(k), { key: k.holding, items: ["r1", "r2"], side: "neither", reason: "the same owner's own marks" }])]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_WEIGHS_FLOOR_NEITHER(k.holding, "r1"), JOIN_WEIGHS_FLOOR_NEITHER(k.holding, "r2")]);
  for (const key of Object.values(k)) assert.equal(concern(out.record, key).decision ?? null, null, `${key} was decided by a refused join`);
});

test("a floor left unanswered is named as a floor, apart from the items that may be answered neither", () => {
  const { r, k } = floorCase();
  const out = applyDecisions(r, [floorJoin(r, k, [{ key: k.store, item: "p1", side: "for" }])]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_WEIGHS_FLOOR_UNANSWERED(k.holding, "r1"), JOIN_WEIGHS_FLOOR_UNANSWERED(k.holding, "r2"),
    JOIN_WEIGHS_UNANSWERED(k.holding, 1, "r3"), JOIN_WEIGHS_UNANSWERED(k.store, 2, "p2, p3")]);
});

test("floors weighed stand, each kept a floor with the ground it was joined on, and nothing is left unanswered", () => {
  const { r, k } = floorCase();
  const out = applyDecisions(r, [floorJoin(r, k, [...NEITHER_OK(k), { key: k.holding, item: "r1", side: "for" }, { key: k.holding, item: "r2", side: "against" }])]);
  assert.deepEqual(problemsOf(out, k.head), []);
  const by = Object.fromEntries(sourceStanding(concern(out.record, k.head), out.record).filter((s) => s.joinedFrom).map((s) => [s.ref, s]));
  assert.deepEqual(Object.fromEntries(Object.entries(by).map(([ref, s]) => [ref, [s.standing, s.floor ?? false, s.grounds.join(",")]])), {
    "/mark/eu/tm_glimmerfen-2": ["for", true, "same-owner-on-register"],
    "/mark/eu/tm_glimmerfen-3": ["against", true, "same-owner-on-register"],
    "/mark/eu/tm_ashvale-4": ["neither", false, "same-owner-on-register"],
    "https://store.example/app/12/Glimmerfen_Quest": ["for", false, "same-business"],
    "https://store.example/de/app/12/Glimmerfen_Quest": ["neither", false, "same-business"],
    "https://store.example/search?q=glimmerfen": ["neither", false, "same-business"],
  });
  assert.ok(!Object.values(by).some((s) => s.standing === "unanswered"));
});

test("a floor not weighed keeps its concern apart: decided on its own, it answers its kept-apart filings by name as before", () => {
  const { r, k } = floorCase();
  const out = applyDecisions(r, [
    floorJoin(r, k, NEITHER_OK(k).filter((w) => w.key === k.store), { keys: [k.store], shows: [{ key: k.store, item: "p1", ground: "same-business" }] }),
    { concernKey: k.holding, outcome: "finding", band: "High", for: ["r1", "r2"], against: ["r3"], reasons: "the decision in words, with both sides",
      changesAdvice: { value: true, why: "an identical registered mark and an identical pending filing" } },
  ]);
  assert.deepEqual([problemsOf(out, k.head), problemsOf(out, k.holding)], [[], []]);
  assert.equal(concern(out.record, k.holding).decision.outcome, "finding");
  // The existing rule still holds a concern decided on its own to its kept-apart filings.
  const silent = applyDecisions(r, [{ concernKey: k.holding, outcome: "finding", band: "High", for: ["r1"], reasons: "the decision in words, with both sides",
    changesAdvice: { value: true, why: "an identical registered mark" } }]);
  assert.equal(problemsOf(silent, k.holding).length, 2, JSON.stringify(problemsOf(silent, k.holding)));
});

test("the writer and the deciding step see each joined copy's concern and ground, and which records are floors", () => {
  const { r, k } = floorCase();
  const rec = applyDecisions(r, [floorJoin(r, k, [...NEITHER_OK(k), { key: k.holding, items: ["r1", "r2"], side: "for" }])]).record;
  const text = renderConcern(concern(rec, k.head), rec);
  assert.match(text, new RegExp(`tm_glimmerfen-2 — GLIMMERFEN — registered — .* — a floor — joined from ${k.holding} as same-owner-on-register`));
  assert.match(text, new RegExp(`tm_ashvale-4 — ASHVALE NORTH — pending — .*; answer it by name — joined from ${k.holding} as same-owner-on-register$`, "m"));
  assert.match(text, new RegExp(`search\\?q=glimmerfen .* — joined from ${k.store} as same-business`));
  assert.doesNotMatch(renderConcern(concern(rec, k.head)), /tm_glimmerfen-2 [^\n]*a floor/, "without the run's floors list only line (a) is known");
});

test("a record saved without the floors list still holds a line (a) filing to being weighed, and no more", () => {
  const { r, k } = floorCase({ floors: null });
  assert.equal("floors" in r, false, "absent is unknown, never an empty list");
  const out = applyDecisions(r, [floorJoin(r, k, [...NEITHER_OK(k), { key: k.holding, items: ["r1", "r2"], side: "neither", reason: "the same owner's own marks" }])]);
  assert.deepEqual(problemsOf(out, k.head), [JOIN_WEIGHS_FLOOR_NEITHER(k.holding, "r2")]);
});

test("a decision sent again answers the floor copies it holds under join.weighs, and is never held to them twice", () => {
  const { r, k } = floorCase();
  const first = applyDecisions(r, [floorJoin(r, k, [...NEITHER_OK(k), { key: k.holding, items: ["r1", "r2"], side: "for" }])]).record;
  const back = applyReview(first, [{ concernKey: k.head, verdict: "returned", question: "is the band right?" }]).record;
  const again = applyDecisions(back, [floorJoin(back, k, [...NEITHER_OK(k), { key: k.holding, item: "r1", side: "both" }, { key: k.holding, item: "r2", side: "for" }])]);
  assert.deepEqual(problemsOf(again, k.head), []);
  const neither = applyDecisions(back, [floorJoin(back, k, [...NEITHER_OK(k), { key: k.holding, items: ["r1", "r2"], side: "neither", reason: "the same owner's own marks" }])]);
  assert.deepEqual(problemsOf(neither, k.head), [JOIN_WEIGHS_FLOOR_NEITHER(k.holding, "r1"), JOIN_WEIGHS_FLOOR_NEITHER(k.holding, "r2")]);
});

test("the record takes the run's floors from the band shape the live-filings warning reads, and says nothing when the shape holds no list", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { paths } = await import("../run-record.mjs");
  const { readConcernInputs, REGISTER_GROUPS_FILE } = await import("../concern-record-run.mjs");
  const runDir = mkdtempSync(join(tmpdir(), "floors-")), P = paths(runDir);
  try {
    mkdirSync(join(runDir, "_driver"), { recursive: true });
    writeFileSync(join(runDir, "_driver", REGISTER_GROUPS_FILE), JSON.stringify({ groups: [], individual: [
      { recordId: "/mark/eu/tm_glimmerfen-2", owner: "Ashvale Interactive Holdings SA", why: "kept-line-by-line", status: "registered" }] }));
    assert.equal(readConcernInputs(P).floors, null, "no band shape: the floors are unknown");
    writeFileSync(P.bandShape, JSON.stringify({ floors: { in_class_identical_or_near: [{ record_id: "/MARK/EU/TM_GLIMMERFEN-2" }] } }));
    const inputs = readConcernInputs(P);
    assert.deepEqual(inputs.floors, ["/MARK/EU/TM_GLIMMERFEN-2"]);
    const rec = buildConcernRecord(inputs);
    assert.ok(isFloorRecord(rec, rec.concerns.flatMap((c) => c.evidence.records).find((x) => x.uri === "/mark/eu/tm_glimmerfen-2")), "the floor is found whatever its case");
    writeFileSync(P.bandShape, JSON.stringify({ floors: {} }));
    assert.equal(readConcernInputs(P).floors, null, "a shape with no floors list is unknown, never none");
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("a release is atomic: a host decision refused in the call leaves its joined concern joined, untouched, and that concern's own decision is refused, in either order", () => {
  const { r, k } = setUp();
  const first = applyDecisions(r, [hostOf(r, k, { weighs: FULL(k) })]).record;
  const back = applyReview(first, [{ concernKey: k.head, verdict: "returned", question: "is the band right on the store page?" }]).record;
  const own = { concernKey: k.filing, outcome: "finding", band: "Medium", for: ["r1"], reasons: "the decision in words, with both sides", changesAdvice: { value: true, why: "a live filing of the same mark" } };
  const storeOnly = { keys: [k.store], shows: [SHOWS(k)[0]], weighs: FULL(k).filter((w) => w.key === k.store) };
  // The host decided and standing, and the host returned and undecided: each is sent again without the filing, and refused.
  for (const [label, rec] of [["decided", first], ["returned", back]]) {
    const bad = hostOf(rec, k, storeOnly, { band: "Not A Band" });
    for (const batch of [[bad, own], [own, bad]]) {
      const before = JSON.stringify([concern(rec, k.head), concern(rec, k.filing)]);
      const out = applyDecisions(rec, batch);
      assert.ok(problemsOf(out, k.head).length, `${label}: the host's bad band was accepted`);
      assert.deepEqual(problemsOf(out, k.filing), [JOIN_RELEASE_REFUSED(k.filing, k.head)], label);
      assert.equal(JSON.stringify([concern(out.record, k.head), concern(out.record, k.filing)]), before, `${label}: a refused release changed the record`);
      assert.equal(concern(out.record, k.filing).decision.outcome, "joined");
    }
  }
  // Corrected, the same pair stands: the filing leaves the host and is decided on its own.
  const fixed = applyDecisions(first, [own, hostOf(first, k, storeOnly)]);
  assert.deepEqual([problemsOf(fixed, k.head), problemsOf(fixed, k.filing)], [[], []]);
  assert.equal(concern(fixed.record, k.filing).decision.outcome, "finding");
  assert.ok(!held(fixed.record, k).some((x) => x.joinedFrom === k.filing));
});

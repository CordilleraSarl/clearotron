// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FINDING NAMES THE GROUNDS OF ITS LEVEL AND ITS TYPE, AND THE RULED CALLS ARE HELD TO THEM.
//
// A decision rated in prose: it could name a ruled test and depart from it, or rest a type on a check that gave no
// answer, and only the review, reading the reasons, could find it. A finding now gives, for each input its framework
// rates, the value, the items of the concern it rests on and one line on what they show. The decision tool holds the form
// of the ruled calls in the decision's own turn. An input with no entry, a value the framework does not have, an item
// the concern does not hold, and a ground resting on no item are refused. A held check that gave no answer counts as no
// item. A level resting on a registration states its position and whether the goods are the same; at a position the title
// rules apply to, for the same goods, it states the ruled read, and a level below it names the fact specific to that
// right. Lower, higher, unmatched and open calls pass. Whether a ground shows what its value needs is the review's, which
// is shown the grounds first. The order's own statements about an owner are citable as `order`.
//
// A ground cites what the decision holds in the same submission: under `joined`, the items its join takes in, named as
// join.weighs names them and kept as the copies; the checks on the concerns its join takes in; a split's items where the
// split put them; a group, through the filing that sets its band; and a check answered in this session, by the id its
// reply names, which it keeps when asked again. A ground is a
// citation only: it answers nothing under join.weighs, and a copy the decision releases cannot carry it. Every framework,
// owner, mark and record below is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { buildConcernRecord, renderConcern, reviewEntry } from "../concern-record.mjs";
import { checkCitedAs, concernRecordForDecision, recordConcernDecisionsCall, renderReviewEntry } from "../concern-record-run.mjs";
import { withOwnerCheck } from "../decision-owner-checks.mjs";
import { keepCheckIds } from "../owner-use-check.mjs";

const DIRS = [];
test.after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

const LEVEL = "Legal Level", KIND = "Clash Kind";
const KINDS = ["Shelf Clash", "Market Clash", "Top Clash"];
const REC = "/mark/eu/3001", REC2 = "/mark/eu/3002";

// A run folder with an invented two-input framework, one owner holding one registration whose goods the step has read,
// and two checks on that owner: one answered, one that gave no answer.
function seed({ method = true, more = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "grounds-")); DIRS.push(dir);
  mkdirSync(driverDir(dir), { recursive: true }); mkdirSync(join(dir, "research"), { recursive: true });
  writeFileSync(driverDir(dir, "framework.json"), JSON.stringify({ framework_key: "invented-matrix", bands: [{ label: "High" }, { label: "Medium" }, { label: "Low" }] }));
  if (method) writeFileSync(driverDir(dir, "framework-method.json"), JSON.stringify({ schema_version: 1, framework_key: "invented-matrix",
    inputs: [{ label: LEVEL, values: ["A", "B", "C", "D", "E"], ordered: true }, { label: KIND, values: KINDS }], table: [{ band: "Medium", when: {} }] }));
  writeFileSync(paths(dir).ownerChecks, JSON.stringify({ checks: [
    { owner: "Alder Fen Ltd", ok: true, payloadFile: "owner-1.md", service: "invented-research" },
    { owner: "Alder Fen Ltd", ok: false, cause: "no result" },
  ] }));
  writeFileSync(join(dir, "research", "owner-1.md"), "Alder Fen Ltd sells invented controllers in the client's field.");
  writeFileSync(paths(dir).readingLog, JSON.stringify({ tool: "band_record", args: { record_id: REC, goods: true }, ok: true, goods_view: "listed" }) + "\n");
  const record = buildConcernRecord({ scale: ["Low", "Medium", "High"], records: [{ uri: REC, owner: "Alder Fen Ltd", why: "a", status: "Registered" },
    ...(more ? [{ uri: REC2, owner: "Briar Holt Ltd", why: "a", status: "Registered" }] : [])],
 });
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  return dir;
}
const KEY = "owner:alder fen ltd";
const level = (extra = {}) => ({ input: LEVEL, value: "D", items: ["r1"], shows: "the registration covers the client's goods", position: "begins", sameGoods: true, ruled: "D", ...extra });
const kind = (extra = {}) => ({ input: KIND, value: "Market Clash", items: ["h1"], shows: "the owner sells controllers in the client's field", ...extra });
const finding = (grounds, extra = {}) => ({ concernKey: KEY, outcome: "finding", band: "Medium", for: ["r1"], reasons: "the decision in words, on both sides",
  changesAdvice: { value: true, why: "a registration of the title for the client's goods" }, ...(grounds ? { grounds } : {}), ...extra });
const notHeld = (input, id) => `the ${input} entry cites ${id}, which this concern does not hold: cite its own pages, records, groups, flags or held checks, the pages and records its join takes in (named as in \`join.weighs\`, under \`joined\`), or the order's statements about an owner (\`order\`); a fact in another concern's record is named in \`shows\` or \`specific\``;
const problemsOf = (dir, d) => (recordConcernDecisionsCall(paths(dir), { decisions: [d] }).refused ?? []).filter((x) => x.concernKey === KEY).flatMap((x) => x.problems);

test("a finding with no grounds is sent back once, naming every input it owes", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, finding(null)), [`\`grounds\` has no entry for ${LEVEL}, ${KIND}: give for each its value, the ids of the items it rests on, and one line on what they show`]);
  assert.deepEqual(problemsOf(dir, finding([level()])), [`\`grounds\` has no entry for ${KIND}: give its value, the ids of the items it rests on, and one line on what they show`]);
});

test("a value the framework does not have, and an item the concern does not hold, are named", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ value: "Odd Clash" })])), [`${KIND} has no value "Odd Clash": give one of ${KINDS.join(", ")}`]);
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ items: ["h1", "p9"] })])),
    [notHeld(KIND, "p9")]);
});

test("a check that gave no answer counts as no item: alone it is refused, beside what the concern holds it may be listed", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ items: ["h2"] })])),
    [`the ${KIND} entry rests on no item: give the ids of this concern's items its value rests on. A check that gave no answer shows nothing about the owner: rest the value on what the concern holds`]);
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ items: [] })])).length, 1);
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ items: ["h2", "h1"] })])), [], "an unanswered check listed beside the answer was refused");
  // The order's own statement about the owner is citable, and is an item.
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ items: ["order", "h2"] })])), []);
});

test("a level resting on a registration states its position and whether the goods are the same", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, finding([level({ position: undefined, sameGoods: undefined, ruled: undefined }), kind()])),
    ["the level rests on registration r1: give `position`, its position in the title that sets the band (`ruled-text.md`), and `sameGoods`"]);
  assert.deepEqual(problemsOf(dir, finding([level({ position: "middle" }), kind()])), ["`position` \"middle\" is not one of whole, begins, part, later, none"]);
  // A level resting on what is not a registration states neither.
  assert.deepEqual(problemsOf(dir, finding([{ input: LEVEL, value: "C", items: ["order"], shows: "the order names the owner's product" }, kind()])), []);
});

test("at a title position for the same goods, the ruled read is stated, and a level below it names the fact specific to that right", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, finding([level({ ruled: undefined }), kind()])),
    ["the level rests on a registration at `begins` for the same goods: give `ruled`, the value of the framework's read that the owner is likely to win"]);
  assert.deepEqual(problemsOf(dir, finding([level({ ruled: "Z" }), kind()])), [`${LEVEL} has no value "Z": give one of A, B, C, D, E`]);
  assert.deepEqual(problemsOf(dir, finding([level({ value: "C" }), kind()])),
    ["the level C is below D, the framework's read that the owner is likely to win, for a registration at `begins` for the same goods: name under `specific` the fact specific to that right that explains it, or give the level those rules give"]);
});

test("lower with its specific fact, higher, equal, unmatched and other goods all pass, and an open call stays in the reasons", () => {
  const dir = seed();
  const pass = (grounds, extra) => assert.deepEqual(problemsOf(dir, finding(grounds, extra)), [], JSON.stringify(grounds));
  pass([level({ value: "C", specific: "the registration's non-use period has run, on its own dates" }), kind()]);   // lower, on the right's own fact
  pass([level({ value: "E" }), kind()]);                                                                                 // higher
  pass([level(), kind()]);                                                                                               // equal
  pass([level({ value: "B", position: "none", ruled: undefined }), kind()]);                                            // a position the title rules do not reach
  pass([level({ value: "B", sameGoods: false, ruled: undefined }), kind()]);                                            // other goods
  pass([level({ value: "C", specific: "the registration is cancelled in part" }), kind({ value: "Shelf Clash", items: ["r1"] })],
    { reasons: "the framework does not settle between Medium and High; Medium is the better answer" });               // an open call, declared in the reasons
});

test("a set-aside owes no grounds, and a framework that rates no input owes none", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, { concernKey: KEY, outcome: "set-aside", against: ["r1"], reasons: "other goods", changesAdvice: { value: false, why: "other goods" } }), []);
  const plain = seed({ method: false });
  assert.deepEqual(problemsOf(plain, finding(null)), []);
});

test("the grounds are kept and shown ahead of the reasons, and each held check carries the id a ground cites", () => {
  const dir = seed();
  assert.deepEqual(problemsOf(dir, finding([level(), kind()])), []);
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const c = record.concerns.find((x) => x.concernKey === KEY);
  const keys = Object.keys(c.decision);
  assert.ok(keys.indexOf("grounds") < keys.indexOf("reasons"), keys.join(", "));
  const block = renderConcern(c).split("\n");
  const at = (re) => block.findIndex((l) => re.test(l));
  assert.ok(at(/^ {4}ground: Legal Level D — r1 — .*; position begins, the same goods; ruled D$/) > 0, block.join("\n"));
  assert.ok(at(/^ {4}ground: Clash Kind Market Clash — h1 — /) < at(/^ {4}reasons: /));
  const review = renderReviewEntry(reviewEntry(c));
  assert.ok(review.findIndex((l) => /ground: Clash Kind/.test(l)) < review.findIndex((l) => /reasons: /.test(l)), review.join("\n"));
  const view = concernRecordForDecision(paths(dir)).text;
  assert.match(view, /\n {2}h1 owner check on Alder Fen Ltd \(invented-research\): /);
  assert.match(view, /\n {2}h2 owner check on Alder Fen Ltd: no answer — no result/);
  // The cited check keeps what it was, beside its id, wherever the grounds are read.
  assert.match(block.join("\n"), /ground: Clash Kind Market Clash — h1 \(owner check on Alder Fen Ltd, answered\) — /);
});

// ── WHAT THE SAME SUBMISSION HOLDS: a join's items, a group, and a check answered in this session ─────────────────────

function joinSeed() {
  const dir = seed({ more: true });
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const other = record.concerns.find((c) => /briar/.test(c.concernKey));
  // The owner's own page, as the web reader would have filed it under the owner.
  other.evidence.pages.push({ id: "p1", url: "https://example.invalid/briar", key: "example.invalid/briar", title: "Briar Holt controllers", labels: [], use: "sells controllers in the client's field", type: null, rows: [] });
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  writeFileSync(paths(dir).readingLog, readFileSync(paths(dir).readingLog, "utf8") + JSON.stringify({ tool: "band_record", args: { record_id: REC2, goods: true }, ok: true, goods_view: "listed" }) + "\n");
  return { dir, otherKey: other.concernKey, page: other.evidence.pages[0].id, rec: other.evidence.records[0].id };
}
const joining = (otherKey, grounds, weighs) => finding(grounds, { join: { keys: [otherKey], reason: "the same owner group trades under both", shows: [{ key: otherKey, item: weighs[0].items[0], ground: "same-business" }], weighs } });

test("in the call that makes a join, a ground cites an item the join takes in, as join.weighs names it, and keeps it as the copy", () => {
  const { dir, otherKey, page, rec } = joinSeed();
  const weighs = [{ key: otherKey, items: [page, rec], side: "for" }];
  const d = joining(otherKey, [level(), kind({ items: [], joined: [{ key: otherKey, item: page }] })], weighs);
  const before = problemsOf(dir, d).filter((x) => !/^join/.test(x));
  assert.deepEqual(before, [], before.join("\n"));
  const kept = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === KEY);
  const copy = kept.evidence.pages.find((x) => x.joinedFrom === otherKey && x.joinedId === page);
  assert.ok(copy, "the join's page was not copied in");
  assert.deepEqual(kept.decision.grounds.find((g) => g.input === KIND).items, [copy.id]);
  // The ground is a citation only: the item is still answered under join.weighs, and nothing leaves for, against or neither.
  assert.ok(kept.decision.for.includes(copy.id));
  // Where the host holds a page of the same id, a bare id stays the host's own, and the joined page is kept as its copy.
  const c3 = joinSeed();
  const rec3 = JSON.parse(readFileSync(paths(c3.dir).concernRecord, "utf8"));
  rec3.concerns.find((c) => c.concernKey === KEY).evidence.pages.push({ id: c3.page, url: "https://example.invalid/alder", key: "example.invalid/alder", title: "Alder Fen", labels: [], use: "an unrelated page", type: null, rows: [] });
  writeFileSync(paths(c3.dir).concernRecord, JSON.stringify(rec3, null, 2) + "\n");
  assert.deepEqual(problemsOf(c3.dir, joining(c3.otherKey, [level(), kind({ items: [], joined: [{ key: c3.otherKey, item: c3.page }] })], [{ key: c3.otherKey, items: [c3.page, c3.rec], side: "for" }])), []);
  const host3 = JSON.parse(readFileSync(paths(c3.dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === KEY);
  const copy3 = host3.evidence.pages.find((x) => x.joinedFrom === c3.otherKey && x.joinedId === c3.page);
  assert.notEqual(copy3.id, c3.page);
  assert.deepEqual(host3.decision.grounds.find((g) => g.input === KIND).items, [copy3.id]);
  // A joined record is a registration for the level check, and an item of a concern the join does not take in is not held.
  const { dir: d2, otherKey: k2, page: p2, rec: r2 } = joinSeed();
  const w2 = [{ key: k2, items: [p2, r2], side: "for" }];
  assert.deepEqual(problemsOf(d2, joining(k2, [{ input: LEVEL, value: "D", items: [], joined: [{ key: k2, item: r2 }], shows: "its registration" }, kind()], w2)).filter((x) => !/^join/.test(x)),
    [`the level rests on registration ${r2} of ${k2}: give \`position\`, its position in the title that sets the band (\`ruled-text.md\`), and \`sameGoods\``]);
  assert.deepEqual(problemsOf(d2, finding([level(), kind({ items: ["h1"], joined: [{ key: k2, item: p2 }] })])), [notHeld(KIND, `${p2} of ${k2}`)]);
});

test("the checks on a concern a join takes in are the joining decision's to cite, in the joining call and after", () => {
  const { dir, otherKey, page, rec } = joinSeed();
  const P = paths(dir);
  // A check on the taken-in owner by name alone, about no filing: it rides that owner's concern, and the host's once joined.
  const file = JSON.parse(readFileSync(P.ownerChecks, "utf8"));
  const asked = withOwnerCheck(file, { owner: "Briar Holt Ltd", query: "what does Briar Holt Ltd sell today", ok: true, payloadFile: "owner-3.md" });
  writeFileSync(join(dir, "research", "owner-3.md"), "Briar Holt Ltd sells invented controllers.");
  writeFileSync(P.ownerChecks, JSON.stringify(asked));
  assert.equal(checkCitedAs(P, asked.checks.at(-1)), `A ground on ${otherKey} cites this check as h3`);
  const weighs = [{ key: otherKey, items: [page, rec], side: "for" }];
  assert.deepEqual(problemsOf(dir, joining(otherKey, [level(), kind({ items: ["h3"] })], weighs)), []);
  const host = JSON.parse(readFileSync(P.concernRecord, "utf8")).concerns.find((c) => c.concernKey === KEY);
  assert.deepEqual(host.decision.grounds.find((g) => g.input === KIND).checks, [{ id: "h3", owner: "Briar Holt Ltd", answered: true }]);
  // Once joined, the check is printed on the host, the reply names the host, and a decision sent again may cite it.
  assert.match(concernRecordForDecision(P).text, new RegExp(`\\[${KEY}\\][\\s\\S]*\\n {2}h3 owner check on Briar Holt Ltd`));
  assert.equal(checkCitedAs(P, asked.checks.at(-1)), `A ground on ${KEY} cites this check as h3`);
  assert.deepEqual(problemsOf(dir, joining(otherKey, [level(), kind({ items: ["h3"] })], weighs)), []);
});

test("the placement step's checks keep their ids: a held one its own, one asked again the id it had, a new one the next", () => {
  const prior = [{ owner: "Alder Fen Ltd", query: "q1", ok: true, checkId: "h1" }, { owner: "Briar Holt Ltd", query: "q2", ok: false, checkId: "h2" }];
  const kept = keepCheckIds(prior, [prior[0], { owner: "Briar Holt Ltd", query: "q2", ok: true }, { owner: "Cedar Holt Ltd", query: "q3", ok: false }]);
  assert.deepEqual(kept.map((c) => c.checkId), ["h1", "h2", "h3"]);
});

test("a ground answers nothing under join.weighs: an item the join takes in and leaves unanswered is still owed", () => {
  const { dir, otherKey, page, rec } = joinSeed();
  const problems = problemsOf(dir, joining(otherKey, [level(), kind({ items: [], joined: [{ key: otherKey, item: page }] })], [{ key: otherKey, items: [rec], side: "for" }]));
  assert.ok(problems.some((x) => x.startsWith(`join takes in ${otherKey}, and 1 of its item(s) have no answer under \`weighs\`: ${page}`)), problems.join("\n"));
});

test("a split made in the same call: the new concern's ground cites what it took, and the concern it left can no longer", () => {
  const { dir, otherKey, page, rec } = joinSeed();
  const child = "page:briar-shop";
  const parent = { concernKey: otherKey, outcome: "finding", band: "Medium", for: [rec], reasons: "its registration", changesAdvice: { value: true, why: "a registration for the client's goods" },
    split: [{ key: child, ids: [page], reason: "the shop is another trader" }] };
  const taken = { concernKey: child, outcome: "finding", band: "Medium", for: [page], reasons: "the shop trades in the field", changesAdvice: { value: true, why: "a trader in the client's field" },
    grounds: [{ input: LEVEL, value: "C", items: [page], shows: "the shop's own page" }, { input: KIND, value: "Market Clash", items: [page], shows: "it sells controllers" }] };
  const refused = (r) => (r.refused ?? []).filter((x) => x.concernKey === otherKey || x.concernKey === child);
  const own = (extra) => ({ ...parent, grounds: [{ input: LEVEL, value: "D", items: [rec], shows: "its registration", position: "none", sameGoods: false }, { input: KIND, value: "Shelf Clash", items: extra, shows: "the register alone" }] });
  assert.deepEqual(refused(recordConcernDecisionsCall(paths(dir), { decisions: [own([rec, page]), taken] })).flatMap((x) => x.problems), [notHeld(KIND, page)]);
  assert.deepEqual(refused(recordConcernDecisionsCall(paths(joinSeed().dir), { decisions: [own([rec]), taken] })), []);
});

test("a copy of a concern the decision releases leaves with it, so a ground cannot rest on it", () => {
  const { dir, otherKey, page, rec } = joinSeed();
  assert.deepEqual(problemsOf(dir, joining(otherKey, [level(), kind()], [{ key: otherKey, items: [page, rec], side: "for" }])).filter((x) => !/^join/.test(x)), []);
  const host = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === KEY);
  const copy = host.evidence.pages.find((x) => x.joinedFrom === otherKey).id;
  // Decided again with no join, the copies leave: a ground on one is refused, as a citation of one is.
  assert.ok(problemsOf(dir, finding([level(), kind({ items: ["h1", copy] })])).includes(notHeld(KIND, copy)));
});

test("a level that rests on a group gives the position of the filing that sets its band", () => {
  const dir = seed();
  const record = JSON.parse(readFileSync(paths(dir).concernRecord, "utf8"));
  const c = record.concerns.find((x) => x.concernKey === KEY);
  c.evidence.groups.push({ id: "g1", groupId: "grp-1", recordIds: ["/mark/eu/3009"], reason: "same owner", goodsToRead: [], lineKeys: [] });
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  assert.deepEqual(problemsOf(dir, finding([{ input: LEVEL, value: "D", items: ["g1"], shows: "the group's lead filing" }, kind()])),
    ["the level rests on group g1: give `position`, the position in the title of the filing that sets its band (`ruled-text.md`), and `sameGoods`"]);
  assert.deepEqual(problemsOf(dir, finding([{ input: LEVEL, value: "C", items: ["g1"], shows: "the group's lead filing", position: "whole", sameGoods: true, ruled: "D" }, kind()])).length, 1);
  assert.deepEqual(problemsOf(dir, finding([{ input: LEVEL, value: "D", items: ["g1"], shows: "the group's lead filing", position: "whole", sameGoods: true, ruled: "D" }, kind()])), []);
});

test("a check answered in this session is cited by the id its reply names, and keeps that id when asked again", () => {
  const dir = seed();
  const P = paths(dir);
  const file = JSON.parse(readFileSync(P.ownerChecks, "utf8"));
  const asked = withOwnerCheck(file, { owner: "Alder Fen Ltd", query: "what does Alder Fen Ltd sell today", ok: true, payloadFile: "owner-2.md" });
  writeFileSync(join(dir, "research", "owner-2.md"), "Alder Fen Ltd sells invented controllers.");
  writeFileSync(P.ownerChecks, JSON.stringify(asked));
  const row = asked.checks.at(-1);
  assert.equal(row.checkId, "h3");
  assert.equal(checkCitedAs(P, row), `A ground on ${KEY} cites this check as h3`);
  assert.deepEqual(problemsOf(dir, finding([level(), kind({ items: ["h3"] })])), []);
  // Asked again, the check keeps its id, and the others keep theirs.
  const again = withOwnerCheck(asked, { owner: "Alder Fen Ltd", query: "what does Alder Fen Ltd sell today", ok: false, cause: "no result" });
  assert.deepEqual(again.checks.map((c) => c.checkId).sort(), ["h1", "h2", "h3"]);
  assert.equal(again.checks.find((c) => c.query === "what does Alder Fen Ltd sell today").checkId, "h3");
  const fresh = withOwnerCheck(again, { owner: "Alder Fen Ltd", query: "who sells under the mark", ok: false, cause: "no result" });
  assert.equal(fresh.checks.at(-1).checkId, "h4");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// EVERY BAND RECORD IS CARRIED ONCE, WHERE THE SHAPE CARRIES THE RULE.
//
// Where the band shape carries the rule of one entry per later group, the register's surface lists every band record
// once, with its group under an engineering label and whether its line is answered on its own, by its group's entry, or
// by no entry; and each group's entry carries the model's rating and reason. The register's preparation reads it, and the
// workbook's Register Filings sheet lists its records. A shape without the rule has none of it. Every mark, owner and
// goods line is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBandShape, deriveRegisterPositions } from "../band-shape.mjs";
import { setAsideKeysOf } from "../placement-form.mjs";
import { groupEntriesMarker, entryGroups } from "../group-entries.mjs";
import { goodsWordCounter, goodsWordsMatched } from "../record-goods.mjs";
import { groupEntriesSurface, registerFilingRows, FILING_COLUMNS } from "../publish/group-entries-surface.mjs";
import { registerGroupsPrep, groupAnswers, openedRecordIds, goodsUnread, INDIVIDUAL_WHY } from "../register-groups.mjs";

const r = (id, mark, owner, { cls = "9", status = "registered", goods = "joysticks" } = {}) =>
  ({ record_id: `/mark/eu/${id}`, mark_text: mark, owner_name: owner, classes: [cls], status, jurisdictions: ["EU"], _goods: goods });
const RECORDS = [r("a1", "QZORVAK", "Alder Fen Ltd"), r("b1", "QZORVAK", "Birch Moor Ltd", { goods: "printers" }),
  r("b2", "QZORVAK", "Cedar Holt Ltd", { status: "expired", goods: "printers" }), r("d1", "BLENTHARO", "Dunmore Ltd"),
  r("o1", "奇卓瓦克", "Elm Wick Co"), r("r1", "MORVENTH", "Fen Gate Ltd", { cls: "25" }), r("n1", "QZORVAK", "Gorse Hill Ltd", { goods: null }),
  r("n2", "BLENTHARQ", "Hazel Down Ltd", { goods: null })];

function run({ rule = true, entriesFor = ["b", "d", "other_script", "no_goods"] } = {}) {
  const band = { enumerated: RECORDS.map(({ _goods, ...x }) => x), crowds: [] };
  const g = new Map(RECORDS.map((x) => [x.record_id, x._goods]));
  const positions = deriveRegisterPositions(band.enumerated);
  const goods = { of: (x) => (g.get(x.record_id) ? [{ classes: ["9"], text: g.get(x.record_id) }] : null), hits: goodsWordCounter(["joysticks"]), matched: goodsWordsMatched(["joysticks"]) };
  const { shape } = buildBandShape(band, { targets: ["Qzorvak"], inScopeClasses: ["9"], positions, goods, goodsWordCount: 1, keysOf: setAsideKeysOf(positions.positions) });
  if (rule) shape.groups.group_entries = groupEntriesMarker({ product: "global-preliminary-search" });
  const eg = rule ? entryGroups(shape.groups) : {};
  const decisions = entriesFor.filter((k) => eg[k]).map((k) => ({ kind: "group", group: k, records: eg[k].records, covers_lines: eg[k].lines, rating: "Low",
    covered_lines: eg[k].list.map((l) => l.key), ground: `Invented reason for ${k}.` }));
  return groupEntriesSurface({ shape, positions: positions.positions, decisions, records: band.enumerated });
}

test("every band record is listed once, under its group's engineering label, with its line's answer", () => {
  const s = run();
  assert.equal(s.filings.length, RECORDS.length);
  assert.equal(new Set(s.filings.map((f) => f.record)).size, RECORDS.length, "a record was listed twice");
  assert.deepEqual(s.counts, { a: 1, b: 2, d: 1, "other script": 1, rest: 1, "no goods": 2 });
  const line = (id) => s.filings.find((f) => f.record === `/mark/eu/${id}`).line;
  assert.equal(line("a1"), "individual");
  assert.equal(line("n1"), "individual", "a floor whose goods could not be read was put in an entry");
  assert.equal(line("b1"), "entry");
  assert.equal(line("r1"), "no entry", "a group with no entry was said to be answered");
});

test("each group's entry carries the model's rating and reason; a group without one says so", () => {
  const s = run();
  const by = Object.fromEntries(s.entries.map((e) => [e.group, e]));
  assert.deepEqual([by.b.rating, by.b.reason], ["Low", "Invented reason for b."]);
  assert.deepEqual([by.b.records, by.b.live, by.b.lapsed], [2, 1, 1], "live and lapsed were not counted apart");
  assert.equal(by.rest.rating, null);
  const rows = registerFilingRows(s);
  assert.equal(rows.length, RECORDS.length, "the workbook's sheet lost a record");
  assert.deepEqual(Object.keys(rows[0]), [...FILING_COLUMNS]);
});

test("a shape without the rule prints none of it", () => {
  const s = run({ rule: false });
  assert.equal(s, null);
  assert.equal(registerFilingRows(s), null);
});

// The shape, positions and records of the invented band, for the register's preparation.
function inputs({ rule = true } = {}) {
  const band = { enumerated: RECORDS.map(({ _goods, ...x }) => x), crowds: [] };
  const g = new Map(RECORDS.map((x) => [x.record_id, x._goods]));
  const positions = deriveRegisterPositions(band.enumerated);
  const goods = { of: (x) => (g.get(x.record_id) ? [{ classes: ["9"], text: g.get(x.record_id) }] : null), hits: goodsWordCounter(["joysticks"]), matched: goodsWordsMatched(["joysticks"]) };
  const { shape } = buildBandShape(band, { targets: ["Qzorvak"], inScopeClasses: ["9"], positions, goods, goodsWordCount: 1, keysOf: setAsideKeysOf(positions.positions) });
  if (rule) shape.groups.group_entries = groupEntriesMarker({ product: "global-preliminary-search", bGoodsOwed: { [shape.groups.b?.list?.[0]?.key]: ["/mark/eu/b1"] } });
  return { shape, positions: positions.positions, records: band.enumerated };
}

test("the register's preparation hands every record on once, in a group or individually, and rates nothing", () => {
  const prep = registerGroupsPrep(inputs());
  assert.equal(prep.schema, "register-groups/2");
  const handed = [...prep.groups.flatMap((g) => g.recordIds), ...prep.individual.map((x) => x.recordId)];
  assert.equal(handed.length, RECORDS.length);
  assert.equal(new Set(handed).size, RECORDS.length, "a record was handed on twice");
  const b = prep.groups.find((g) => g.groupId === "group:b");
  assert.deepEqual(b.owners, ["Birch Moor Ltd", "Cedar Holt Ltd"], "a group lost an owner, or was split by owner");
  assert.deepEqual(b.recordIds, ["/mark/eu/b1", "/mark/eu/b2"]);
  assert.deepEqual(b.goodsToRead, ["/mark/eu/b1"]);
  assert.ok(prep.groups.every((g) => !("decision" in g) && !("rating" in g)), "the preparation carried a rating");
  assert.equal(prep.individual.find((x) => x.recordId === "/mark/eu/a1").why, INDIVIDUAL_WHY.a);
  assert.ok(prep.individual.some((x) => x.recordId === "/mark/eu/n1"), "a close match whose goods are unknown was put in a group");
  // A shape without the rule, on a run that names no product, takes no groups: every record is handed on line by line.
  assert.equal(registerGroupsPrep(inputs({ rule: false })).grouping, false);
});

test("a product that takes no groups hands every record on line by line, each its own concern, and a grouped one without its rule hands on nothing", () => {
  const prep = registerGroupsPrep({ ...inputs({ rule: false }), product: "full-country-search" });
  assert.equal(prep.schema, "register-groups/2");
  assert.equal(prep.grouping, false);
  assert.deepEqual(prep.groups, [], "a product that takes no groups was handed a group");
  assert.deepEqual(prep.individual.map((x) => x.recordId).sort(), RECORDS.map((x) => x.record_id).sort(), "a record was dropped or handed on twice");
  assert.ok(prep.individual.every((x) => x.why === INDIVIDUAL_WHY.byName), "a record on a product without groups was given a reason about its goods or match");
  assert.deepEqual(prep.counts, { records: RECORDS.length, inGroups: 0, individual: RECORDS.length });
  // A grouped product whose shape carries no rule is a fault named at the decision, never a silent line-by-line hand-on.
  assert.equal(registerGroupsPrep({ ...inputs({ rule: false }), product: "global-preliminary-search" }), null);
});

test("a group's goods are unread until the decision's own session opens them", () => {
  const b = registerGroupsPrep(inputs()).groups.find((g) => g.groupId === "group:b");
  assert.deepEqual(goodsUnread(b, openedRecordIds([])), ["/mark/eu/b1"]);
  assert.deepEqual(goodsUnread(b, openedRecordIds([{ tool: "band_record", ok: false, args: { record_id: "/mark/eu/b1" } }])), ["/mark/eu/b1"], "a failed open was read as a read");
  assert.deepEqual(goodsUnread(b, openedRecordIds([{ tool: "band_record", args: { record_id: "/mark/eu/b1" } }])), []);
});

test("each group's one answer comes from the decision record, never from the review; an unanswered group prints so", () => {
  const prep = registerGroupsPrep(inputs());
  // The review never sets a band: it upholds, returns the concern to the decision, or sends a writing defect. A review
  // entry beside a decision leaves the decision's band standing.
  const record = { concerns: [
    { concernKey: "group:b", decision: { outcome: "finding", band: "Low", changesAdvice: { value: false, why: "Invented reason for b." } } },
    { concernKey: "group:d", decision: { outcome: "finding", band: "Low", changesAdvice: { why: "Invented reason for d." } }, review: { verdict: "upheld" } }] };
  const answers = groupAnswers(record, prep);
  assert.deepEqual(answers.map((a) => [a.group, a.rating]), [["b", "Low"], ["d", "Low"]]);
  const s = groupEntriesSurface({ ...inputs(), decisions: answers });
  const by = Object.fromEntries(s.entries.map((e) => [e.group, e]));
  assert.deepEqual([by.b.rating, by.b.reason], ["Low", "Invented reason for b."]);
  assert.equal(by.rest.rating, null);
  assert.equal(s.filings.find((f) => f.record === "/mark/eu/b1").line, "entry");
  assert.equal(s.filings.find((f) => f.record === "/mark/eu/r1").line, "no entry");
});

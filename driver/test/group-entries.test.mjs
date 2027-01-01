// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// One entry per group of weaker filings: which lines stay line by line, and every record accounted for. Invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupEntryPlan, groupEntriesApply, lineDisposition, bFloorLinesWithoutGoods, bGoodsOwed, GROUP_ENTRY_SETTINGS } from "../group-entries.mjs";
import { productFor } from "../products.mjs";

const line = (key, over = {}) => ({ key, owner_name: "Halvern Brook GmbH", mark: "VORLINQ", best_tier: "identical", floors: 0, ...over });
const rec = (id, line, status = "Registered") => ({ record_id: id, line, status, mark_text: "VORLINQ", owner_name: "Halvern Brook GmbH" });
const shape = () => ({
  groups: {
    a: { list: [line("A1", { floors: 1 }), line("A2", { best_tier: "near-identical", floors: 1 })] },
    b: { list: [line("B1", { floors: 1 }), line("B2")] },
    c: { list: [line("C1", { best_tier: "same-family" })] },
    d: { list: [line("D1", { best_tier: "other" }), line("D2", { best_tier: "unclassifiable", mark: "沃林克", live_in_scope: 1 })] },
    rest: { list: [line("R1", { best_tier: "other" }), line("R2", { best_tier: "unclassifiable", mark: "ВОРЛИНК", live_in_scope: 1 }), line("R3", { best_tier: "unclassifiable", mark: "ΒΟΡΛΙΝΚ", live_in_scope: 0 })] },
    no_goods: { list: [line("N1", { floors: 1 }), line("N2", { best_tier: "same-family" })] },
  },
});
const records = [
  rec("r1", "A1"), rec("r2", "A1", "Pending"), rec("r3", "A2"),
  rec("r4", "B1"), rec("r5", "B1", "Expired"), rec("r6", "B2", "Cancelled"),
  rec("r7", "C1"), rec("r8", "D1"), rec("r9", "D2"), rec("r10", "R1"), rec("r11", "R2"), rec("r15", "R3", "Expired"),
  rec("r12", "N1"), rec("r13", "N2"),
];
const lineOf = (r) => r.line;

test("(a), and a no-goods line holding a floor, stay line by line; (b), (c), (d), the other no-goods lines and the rest become one entry each", () => {
  const p = groupEntryPlan(shape(), { records, lineOf });
  assert.deepEqual(p.lineByLine, { lines: 3, records: 4 });
  const by = Object.fromEntries(p.entries.map((e) => [e.group, e]));
  assert.deepEqual(Object.keys(by).sort(), ["b", "c", "d", "no_goods", "rest"]);
  assert.deepEqual(by.b, { group: "b", lines: 2, records: 3, live: 1, lapsed: 2, floors: 1, crowded: false });
  assert.deepEqual(by.d, { group: "d", lines: 1, records: 1, live: 1, lapsed: 0, floors: 0, crowded: false });
  assert.equal(p.dispositionOf("N1"), "line");
  assert.equal(p.dispositionOf("N2"), "entry:no_goods");
});

test("a pending filing counts as live and an expired or cancelled one as lapsed, from each record's own status", () => {
  const p = groupEntryPlan(shape(), { records, lineOf });
  const b = p.entries.find((e) => e.group === "b");
  assert.equal(b.live + b.lapsed, b.records);
  assert.equal(b.lapsed, 2);
});

test("a mark the classifier could not compare, live in the ordered classes, is kept apart from (d) and the rest alike; a lapsed one stays in its group; folding them is a setting", () => {
  const p = groupEntryPlan(shape(), { records, lineOf });
  assert.deepEqual(p.otherScripts, { lines: 2, records: 2, byList: { d: 1, rest: 1 } });
  assert.equal(p.dispositionOf("D2"), "other-script");
  assert.equal(p.dispositionOf("R3"), "entry:rest");
  const folded = groupEntryPlan(shape(), { records, lineOf, settings: { ...GROUP_ENTRY_SETTINGS, otherScripts: "fold" } });
  assert.equal(folded.otherScripts.lines, 0);
  assert.equal(folded.dispositionOf("D2"), "entry:d");
});

test("the rest is one entry, crowded at a thousand records as today, or a count with no rating, by the setting", () => {
  const p = groupEntryPlan(shape(), { records, lineOf });
  assert.equal(p.dispositionOf("R1"), "entry:rest");
  assert.equal(p.entries.find((e) => e.group === "rest").crowded, false);
  const crowdedShape = { groups: { ...shape().groups, crowded_at: 2 } };
  assert.equal(groupEntryPlan(crowdedShape, { records, lineOf }).entries.find((e) => e.group === "rest").crowded, true);
  const asCount = groupEntryPlan(shape(), { records, lineOf, settings: { ...GROUP_ENTRY_SETTINGS, rest: "count" } });
  assert.equal(asCount.dispositionOf("R1"), "rest-count");
  assert.deepEqual(asCount.rest, { lines: 2, records: 2 });
});

test("every record is accounted for, and one that maps to no line is counted, never forced into one", () => {
  const extra = [...records, rec("r14", "NO-SUCH-LINE")];
  const p = groupEntryPlan(shape(), { records: extra, lineOf });
  assert.deepEqual(p.ledger, { records: 15, accounted: 14, unmapped: 1 });
  const placed = p.lineByLine.records + p.entries.reduce((s, e) => s + e.records, 0) + p.otherScripts.records + p.rest.records;
  assert.equal(placed, p.ledger.accounted);
});

test("the product the run froze decides: worldwide, several countries and a region take the rule; one country, a Knockout and no product don't", () => {
  const takes = (pipeline, territories) => groupEntriesApply({ product: productFor({ pipeline, territories }) });
  assert.equal(takes("clearance", []), true, "a Global preliminary search");
  assert.equal(takes("clearance", ["CH", "DE"]), true, "a Multi-country focus search");
  assert.equal(takes("clearance", ["EU"]), true, "an EU-only order is a regional register, not one country");
  assert.equal(takes("clearance", ["BX"]), true, "a Benelux order is a regional register, not one country");
  assert.equal(takes("clearance", ["CH"]), false, "a Full country search");
  assert.equal(takes("knockout", []), false, "a Knockout");
  assert.equal(groupEntriesApply({ product: null }), false, "a run that froze no product");
});

test("a (b) line holding a live floor whose record holds no goods once opened stays line by line; a lapsed record without goods does not", () => {
  const groups = { b: { list: [line("B1", { floors: 1 }), line("B2", { floors: 1 })] } };
  const floors = [{ record_id: "f1", line: "B1" }, { record_id: "f2", line: "B2" }];
  const keys = bFloorLinesWithoutGoods({ floors, stateOf: (f) => (f.record_id === "f1" ? "absent" : "complete"), lineOf: (f) => f.line, groups });
  assert.deepEqual(keys, ["B1"]);
  const settings = { ...GROUP_ENTRY_SETTINGS, bFloorLinesWithoutGoods: new Set(keys) };
  assert.equal(lineDisposition(groups.b.list[0], "b", settings), "line");
  assert.equal(lineDisposition(groups.b.list[1], "b", settings), "entry:b");
  assert.deepEqual(bFloorLinesWithoutGoods({ floors: [], stateOf: () => "absent", lineOf: () => "B1", groups }), [], "a record that is no live floor never takes a line out");
});

test("no line is chosen by its owner or its mark: the same fields give the same disposition under any name", () => {
  const lists = ["a", "b", "c", "d", "rest", "no_goods"];
  const fields = [{ best_tier: "identical", floors: 1 }, { best_tier: "near-identical", floors: 0 }, { best_tier: "other", floors: 0 }, { best_tier: "unclassifiable", floors: 0, live_in_scope: 1 }, { best_tier: "unclassifiable", floors: 0, live_in_scope: 0 }];
  const names = [["Tamsor Ridge Ltd", "VORLINQ"], ["Halvern Brook GmbH", "QUORVELL"], ["", ""]];
  for (const list of lists) for (const f of fields) {
    const seen = new Set(names.map(([o, m]) => lineDisposition({ key: "k", owner_name: o, mark: m, ...f }, list)));
    assert.equal(seen.size, 1, `${list} ${JSON.stringify(f)}`);
  }
});

test("(b) owes every live record in the ordered classes on every live line, but one whose own goods the line shows whole", () => {
  const groups = { b: { list: [line("B1", { live: 2, floors: 1, floor_goods: "printers" }), line("B2", { live: 0 })] } };
  const recs = [{ record_id: "shown", line: "B1", live: true, cls: true, goods: "printers" },
    { record_id: "other", line: "B1", live: true, cls: true, goods: "printers, scanners" },
    { record_id: "lapsed", line: "B1", live: false, cls: true, goods: "pens" },
    { record_id: "outside", line: "B1", live: true, cls: false, goods: "pens" },
    { record_id: "nogoods", line: "B1", live: true, cls: true, goods: null, state: "absent" },
    { record_id: "deadline", line: "B2", live: false, cls: true, goods: "pens" }];
  const owed = bGoodsOwed({ groups, records: recs, lineOf: (r) => r.line, isLive: (r) => r.live, inScope: (r) => r.cls, stateOf: (r) => r.state ?? "complete",
    shownWhole: (r, l) => r.goods === l.floor_goods });
  assert.deepEqual(owed, { B1: ["other"] }, "a line that shows one floor's goods whole let another live record go unread, or owed one it need not");
});

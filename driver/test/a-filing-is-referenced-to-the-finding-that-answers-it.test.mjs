// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FILING IS REFERENCED TO THE FINDING THAT ANSWERS IT.
//
// Where the band shape carries the rule of one entry per later group, the workbook's Register Filings sheet lists every
// band record once, under the published headers, with the Finding Reference of each finding that answers it: the finding
// of the concern that holds it, of the concern that concern joined, or of its group. A filing a split took out of its
// group is answered by its own concern's finding, never also by the group's. A filing no finding answers reads "—", and
// a number the Findings sheet does not print is never given. The decisions are made through the real record code.
// Every mark, owner and record is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildConcernRecord, applyDecisions } from "../concern-record.mjs";
import { findingReferences, registerFilingRows, FILING_COLUMNS } from "../publish/group-entries-surface.mjs";

const SCALE = ["Low", "Manageable", "Medium", "High"];
const U = (id) => `/mark/eu/${id}`;

// Two filings kept individual, of two owners the register shows to be one, and two register groups: (b), of three
// filings, and (d), of one.
const base = () => buildConcernRecord({
  scale: SCALE,
  records: [{ uri: U("a1"), owner: "Quarnby Tools Ltd", why: "identical, live, in the searched class", list: "a", status: "registered", trademark: "VELTHRIX" },
    { uri: U("a2"), owner: "Quarnby Tools Holdings", why: "identical, live, in the searched class", list: "a", status: "registered", trademark: "VELTHRIX" }],
  groups: [{ groupId: "group:b", group: "b", owners: ["Birch Moor Ltd", "Cedar Holt Ltd"], recordIds: [U("b1"), U("b2"), U("b3")], lineKeys: ["L1", "L2"], goodsToRead: [], reason: null },
    { groupId: "group:d", group: "d", owners: ["Dunmore Ltd"], recordIds: [U("d1")], lineKeys: ["L3"], goodsToRead: [], reason: null }],
});

const concernOf = (r, pred) => r.concerns.find(pred);
const idOf = (c, uri) => c.evidence.records.find((x) => x.uri === uri)?.id;

function decided() {
  const r0 = base();
  const a1 = concernOf(r0, (c) => c.evidence.records.some((x) => x.uri === U("a1")));
  const a2 = concernOf(r0, (c) => c.evidence.records.some((x) => x.uri === U("a2")));
  assert.ok(a1 && a2 && a1.concernKey !== a2.concernKey, "guard: the two individual filings are two concerns");
  const why = { value: true, why: "invented reason" };
  const decisions = [
    // a1's concern takes a2's in: the register shows one owner. Every item a2 holds is answered.
    { concernKey: a1.concernKey, outcome: "finding", band: "High", changesAdvice: why, reasons: "invented", for: [idOf(a1, U("a1"))],
      join: { keys: [a2.concernKey], reason: "the register names the same owner",
        shows: [{ key: a2.concernKey, item: idOf(a2, U("a2")), ground: "same-owner-on-register" }],
        weighs: [{ key: a2.concernKey, items: [idOf(a2, U("a2"))], side: "for", reason: "an identical filing of the same owner" }] } },
    // Group (b) is rated, and b2 is taken out of it as a concern of its own, decided in the same call.
    { concernKey: "group:b", outcome: "finding", band: "Manageable", changesAdvice: why, reasons: "invented", for: ["g1"],
      split: [{ key: "record:b2", records: [U("b2")], reason: "its goods reach the client's", owner: "Cedar Holt Ltd" }] },
    { concernKey: "record:b2", outcome: "finding", band: "Medium", changesAdvice: why, reasons: "invented", for: ["r1"] },
    // Group (d) is set aside: no finding answers its filing.
    { concernKey: "group:d", outcome: "set-aside", against: ["g1"], reasons: "invented", changesAdvice: { value: false, why: "invented reason" } },
  ];
  const { record, refusals } = applyDecisions(r0, decisions);
  const standing = refusals.filter((x) => x.concernKey && !(x.problems.length === 1 && x.problems[0] === "no decision"));
  assert.deepEqual(standing, [], "guard: the invented decisions were refused");
  assert.equal(concernOf(record, (c) => c.concernKey === a2.concernKey).decision?.outcome, "joined", "guard: no join");
  assert.ok(concernOf(record, (c) => c.concernKey === "record:b2"), "guard: no split");
  return { record, a1: a1.concernKey, a2: a2.concernKey };
}

// The writer's findings: one per decided concern, by key or by its evidence alone, and a second finding on the joined
// concern's host. A context note has a number and answers nothing.
const findingsFor = ({ a1 }) => [
  { ordinal: 1, concern_key: "group:b", mark: "VELTHRIX" },
  { ordinal: 2, concern_key: "record:b2", mark: "VELTHRIX" },
  { ordinal: 3, mark: "VELTHRIX", owner: { name: "Quarnby Tools Ltd", registrations: [{ uri: U("a1") }] } },   // no key: matched by its record
  { ordinal: 4, concern_key: a1, mark: "VELTHRIX" },
  { ordinal: 5, isContextNote: true, concern_key: "group:d", mark: "VELTHRIX" },
];

const surfaceOf = (refs) => ({ filings: ["a1", "a2", "b1", "b2", "b3", "d1", "z9"].map((id) => ({ record: U(id), trademark: "VELTHRIX", owner: null, status: id === "b3" ? "Expired" : null,
  classes: "9", territory: "EU", filed: null, registered: null })), references: Object.fromEntries(refs) });

test("each filing points to the findings that answer it, through its concern, a join or its group, and a split filing to its own", () => {
  const d = decided();
  const refs = findingReferences(d.record, findingsFor(d));
  const at = (id) => refs.get(U(id).toLowerCase()) ?? null;
  assert.deepEqual(at("a1"), [3, 4], "the individual filing's two findings, one matched by its record and one by its key");
  assert.deepEqual(at("a2"), [3, 4], "a filing whose concern joined another is answered by the concern it joined");
  assert.deepEqual(at("b1"), [1]);
  assert.deepEqual(at("b3"), [1]);
  assert.deepEqual(at("b2"), [2], "a filing taken out of its group is answered by its own finding, and not also by the group's");
  assert.equal(at("d1"), null, "a set-aside group's filing is answered by no finding");
});

test("the sheet's rows carry the published headers, the record's own values, and '—' where nothing answers or is on file", () => {
  const d = decided();
  const rows = registerFilingRows(surfaceOf(findingReferences(d.record, findingsFor(d))), new Set([1, 2, 3, 4, 5]));
  assert.deepEqual(Object.keys(rows[0]), [...FILING_COLUMNS]);
  assert.ok(!FILING_COLUMNS.some((c) => /^(Group|Line|Lines|Lapsed|Live|Records)$/.test(c)), "an engineering column reached the sheet");
  const ref = Object.fromEntries(rows.map((r) => [r.Record, r["Finding Reference"]]));
  assert.deepEqual(ref, { [U("a1")]: "3, 4", [U("a2")]: "3, 4", [U("b1")]: "1", [U("b2")]: "2", [U("b3")]: "1", [U("d1")]: "—", [U("z9")]: "—" });
  assert.equal(rows.find((r) => r.Record === U("b3")).Status, "Expired", "the register's own status word");
  assert.equal(rows.find((r) => r.Record === U("b1")).Status, "—", "a status not on file reads as the Knockout prints it");
});

test("a number the Findings sheet does not print is never given", () => {
  const d = decided();
  const rows = registerFilingRows(surfaceOf(findingReferences(d.record, findingsFor(d))), new Set([1, 3]));
  const ref = Object.fromEntries(rows.map((r) => [r.Record, r["Finding Reference"]]));
  assert.equal(ref[U("a1")], "3");
  assert.equal(ref[U("b2")], "—");
});

test("a finding the review withdrew answers nothing, so its concern's filings read '—' unless another finding stands", () => {
  const d = decided();
  const withdrawn = findingsFor(d).map((f) => (f.ordinal === 2 || f.ordinal === 4 ? { ...f, disposition: "withdrawn" } : f));
  const refs = findingReferences(d.record, withdrawn);
  assert.equal(refs.get(U("b2").toLowerCase()) ?? null, null, "a withdrawn finding gave its number to its concern's filing");
  assert.deepEqual(refs.get(U("a1").toLowerCase()), [3], "the standing finding of the same concern still answers it");
  const rows = registerFilingRows(surfaceOf(refs), new Set([1, 2, 3, 4, 5]));
  assert.equal(rows.find((r) => r.Record === U("b2"))["Finding Reference"], "\u2014");
});

test("a finding whose key names no concern, or whose evidence names none, answers nothing", () => {
  const d = decided();
  const refs = findingReferences(d.record, [{ ordinal: 7, concern_key: "owner:nobody" }, { ordinal: 8, owner: { registrations: [{ uri: U("z9") }] } }]);
  assert.equal(refs.size, 0);
  assert.equal(registerFilingRows(null), null, "a run without the rule prints no sheet");
});

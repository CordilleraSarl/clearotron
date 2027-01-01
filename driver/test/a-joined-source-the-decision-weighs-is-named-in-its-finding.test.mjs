// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A JOINED SOURCE THE DECISION WEIGHS IS NAMED IN ITS FINDING. A joined concern's pages and records come into the concern
// it joined, each copy marked `joinedFrom`. Where that concern's decision cites a copy, for or against, the finding names
// it where a finding cites its sources: a record among its registrations, a page as its link, a meter's source or an
// address in its use check. The writer's check reports each one it does not, and the report goes to the review with the
// writer's other contradictions, the path a write-up that contradicts its decision already takes. Nothing else counts as
// naming a source: not the prose, not a page on the same site, not an address mentioned in passing, not the owner's name.
// A copy the decision does not cite is not weighed, and this check asks nothing for it. Every owner, mark and address here
// is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { citedPageKeys, joinedSourcesUnnamed, writerContradictions } from "../concern-record.mjs";
import { reviewBlock } from "../concern-record-run.mjs";
import { paths } from "../run-record.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { floorDutyNow } from "../stage-dispatch.mjs";
import { floorDutyBlock } from "../floor-duty.mjs";
import { clauseForDefect } from "../terminal-clamp.mjs";

const PAGE = "https://shop.example/en/item/4471";          // the joined page
const SAME_PAGE_OTHER_LOCALE = "https://shop.example/de/item/4471";
const SAME_SITE_OTHER_PAGE = "https://shop.example/en/item/9902";
const UNRELATED = "https://news.example/a/quill-launch";
const OWN_PAGE = "https://birchmoor.example/products";
const REC = "/mark/eu/w1";                                  // the joined record

// The host: Birch Moor Ltd's concern, holding its own record and page and, joined from two other concerns, a record and a
// page. `for`/`against` list what its decision weighs.
const host = ({ for: f = ["r1", "j1", "j2"], against = [], reasons = "decided on what the concern holds" } = {}) => ({
  concernKey: "owner:birch moor ltd",
  owner: { name: "Birch Moor Ltd", aliases: [], identified: "register" },
  evidence: {
    pages: [
      { id: "p1", url: OWN_PAGE, key: OWN_PAGE, labels: [], rows: [] },
      { id: "j2", url: PAGE, key: PAGE, labels: [{ label: "findings" }], rows: [], joinedFrom: "page:shop.example/en/item/4471" },
    ],
    records: [
      { id: "r1", uri: "/mark/eu/q1", trademark: "QZORVAK", status: "registered" },
      { id: "j1", uri: REC, trademark: "QZORVAK PLAY", status: "registered", joinedFrom: "owner:birch moor trading" },
    ],
    groups: [],
  },
  contrary: [], flags: [], coverage: [],
  decision: { outcome: "finding", band: "Medium", changesAdvice: { value: true, why: "near goods" }, reasons, for: f, against },
});
const rec = (c = host()) => ({ concerns: [c,
  { concernKey: "page:shop.example/en/item/4471", owner: { name: "shop.example", aliases: [], identified: "unverified" }, evidence: { pages: [], records: [], groups: [] }, contrary: [], flags: [], coverage: [], decision: { outcome: "joined", into: c.concernKey, reason: "one business" } },
  { concernKey: "owner:birch moor trading", owner: { name: "Birch Moor Trading", aliases: [], identified: "register" }, evidence: { pages: [], records: [], groups: [] }, contrary: [], flags: [], coverage: [], decision: { outcome: "joined", into: c.concernKey, reason: "one owner" } },
] });

// A finding as the writer delivers it, full or short; `extra` overrides fields.
const finding = (extra = {}, writeUp = "full") => ({
  ordinal: 1, mark: "QZORVAK", concern_key: "owner:birch moor ltd", band: "Medium", write_up: writeUp,
  owner: { name: "Birch Moor Ltd", registrations: [{ uri: "/mark/eu/q1" }] },
  source: { source_type: "register", resolved_link: OWN_PAGE },
  meters: { mark_similarity: { token: "high", basis: "verified-from-record" }, goods_proximity: { token: "medium", basis: "inferred-from-signal" }, use: { token: "medium", basis: "inferred-from-signal" }, enforcer: { token: "low", basis: "inferred-from-signal" } },
  legal_position: "Near goods.", practical_position: "Sold online.", net: "Medium.",
  ...extra,
});
const withRec = (f) => ({ ...f, owner: { ...f.owner, registrations: [...f.owner.registrations, { uri: REC }] } });
const withPageAsMeter = (f, url = PAGE) => ({ ...f, meters: { ...f.meters, use: { ...f.meters.use, source: url } } });

for (const writeUp of ["full", "grouped"]) {
  test(`${writeUp}: a weighed joined record and page are named only where the finding cites its sources`, () => {
    const c = host();
    // Neither named: both reported, by the record's ids.
    assert.deepEqual(joinedSourcesUnnamed(c, finding({}, writeUp)), ["j1", "j2"]);
    // The record among the registrations, the page as a meter's source: both named.
    assert.deepEqual(joinedSourcesUnnamed(c, withPageAsMeter(withRec(finding({}, writeUp)))), []);
    // The page as the finding's link, or in its use check among other addresses: named.
    assert.deepEqual(joinedSourcesUnnamed(c, withRec(finding({ source: { source_type: "common-law-web", resolved_link: PAGE } }, writeUp))), []);
    assert.deepEqual(joinedSourcesUnnamed(c, withRec(finding({ use_check: { source: `${OWN_PAGE}, ${PAGE}` } }, writeUp))), []);
    // The same page in another locale is the same page.
    assert.deepEqual(joinedSourcesUnnamed(c, withPageAsMeter(withRec(finding({}, writeUp)), SAME_PAGE_OTHER_LOCALE)), []);
  });

  test(`${writeUp}: an unrelated page, the same site, a passing mention or the owner's name never names a joined source`, () => {
    const c = host();
    const named = (f) => !joinedSourcesUnnamed(c, withRec(f)).includes("j2");
    assert.equal(named(withPageAsMeter(finding({}, writeUp), UNRELATED)), false, "an unrelated page named the joined page");
    assert.equal(named(withPageAsMeter(finding({}, writeUp), SAME_SITE_OTHER_PAGE)), false, "another page on the same site named it");
    assert.equal(named(finding({ practical_position: `Sold online, see ${PAGE} for the listing` }, writeUp)), false, "an address in the prose named it");
    assert.equal(named(finding({ net: "Medium; the shop.example listing is the same business." }, writeUp)), false, "the site's name named it");
    // The record: its number in the prose, or the joined owner's name, is not the record among the registrations.
    const recNamed = (f) => !joinedSourcesUnnamed(c, f).includes("j1");
    assert.equal(recNamed(finding({ legal_position: `Near goods; see ${REC} on the register` }, writeUp)), false, "a record number in the prose named the record");
    assert.equal(recNamed(finding({ owner: { name: "Birch Moor Trading", registrations: [{ uri: "/mark/eu/q1" }] } }, writeUp)), false, "the joined owner's name named the record");
  });
}

test("a copy the decision weighs, for or against, is owed a name; one it only mentions is not", () => {
  // Cited against: weighed, so named.
  assert.deepEqual(joinedSourcesUnnamed(host({ for: ["r1", "j1"], against: ["j2"] }), withRec(finding())), ["j2"]);
  // Not cited, only mentioned in the reasons: not weighed, and this check owes nothing for it. Whether the decision must
  // cite each joined source is the decision's own check, not the writer's.
  assert.deepEqual(joinedSourcesUnnamed(host({ for: ["r1"], reasons: `the listing at ${PAGE} and ${REC} are the same business` }), finding()), []);
  // A concern that is not a finding owes no names.
  const aside = { ...host(), decision: { ...host().decision, outcome: "set-aside", band: undefined } };
  assert.deepEqual(joinedSourcesUnnamed(aside, finding()), []);
});

test("the writer's check reports each one, and the review is handed it with the writer's other contradictions", () => {
  const record = rec();
  const out = writerContradictions(record, [withRec(finding())]);
  const row = out.find((x) => x.kind === "joined-source-unnamed");
  assert.ok(row, "the omitted joined page was not reported");
  assert.equal(row.concernKey, "owner:birch moor ltd");
  assert.match(row.detail, /1 source\(s\) joined into this concern that the finding does not cite: j2$/);
  assert.equal(writerContradictions(record, [withPageAsMeter(withRec(finding()))]).filter((x) => x.kind === "joined-source-unnamed").length, 0);
  assert.match(reviewBlock(record, out), /WRITER AGAINST DECISIONS \(\d+\):[\s\S]*joined-source-unnamed|WRITER AGAINST DECISIONS \(\d+\):[\s\S]*does not cite: j2/);
});

test("a finding's cited pages are its link, its meters' sources and every address in its use check, never its prose", () => {
  const keys = citedPageKeys(finding({ use_check: { source: `${OWN_PAGE}, ${PAGE} — listing` }, legal_position: `see ${UNRELATED}` }));
  assert.ok(keys.has([...citedPageKeys({ source: { resolved_link: PAGE } })][0]));
  assert.ok(!keys.has([...citedPageKeys({ source: { resolved_link: UNRELATED } })][0]), "the prose's address counted as cited");
});

// ── The live-filings warning, its trigger unchanged ─────────────────────────────────────────────────────────────────
// The floor's warning names live registrations identical or near-identical to the mark that the report does not address.
// On this route it counts a floor record as answered when the record's concern, or the concern it joined, is decided a
// finding. This check does not touch that: it reports a weighed source the finding leaves out, to the review. Shown here
// on the floor's own code, with the clause the warning would print.
function floorRun(t, record) {
  const d = mkdtempSync(join(tmpdir(), "joined-floor-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(driverDir(d), { recursive: true });
  const P = paths(d);
  writeFileSync(P.bandShape, JSON.stringify({ floors: { in_class_identical_or_near: [{ record_id: REC, mark: "QZORVAK PLAY" }, { record_id: "/mark/eu/q1", mark: "QZORVAK" }] } }));
  writeFileSync(P.concernRecord, JSON.stringify(record));
  return P;
}

test("the warning reads the decision: a weighed joined record the finding leaves out is answered for the floor, and the writer's check is what reports it", (t) => {
  const record = rec();
  const P = floorRun(t, record);
  const now = floorDutyNow(P);
  assert.equal(now.by, "decision");
  assert.equal(floorDutyBlock(now.artifact, { armed: true }), null, "the warning fires on a record its concern's decision answers");
  // The writer left the joined record out of the finding: the floor is unchanged, and the writer's check reports it.
  const out = writerContradictions(record, [withPageAsMeter(finding())]);
  assert.deepEqual(out.filter((x) => x.kind === "joined-source-unnamed").map((x) => x.detail.split(": ").pop()), ["j1"]);
});

test("the warning fires, in its own words, only where a live floor record's own concern is left without a decision that answers it", (t) => {
  // The joined record decided apart, on its own concern, and set aside with no reason: the floor has no answer for it.
  const apart = { concerns: [host({ for: ["r1"] }),
    { concernKey: "owner:birch moor trading", owner: { name: "Birch Moor Trading", aliases: [], identified: "register" },
      evidence: { pages: [], records: [{ id: "r1", uri: REC, trademark: "QZORVAK PLAY", status: "registered" }], groups: [] }, contrary: [], flags: [], coverage: [],
      decision: { outcome: "set-aside", changesAdvice: { value: false, why: "" }, reasons: "" } }] };
  apart.concerns[0].evidence.records = apart.concerns[0].evidence.records.filter((r) => !r.joinedFrom);
  const P = floorRun(t, apart);
  const block = floorDutyBlock(floorDutyNow(P).artifact, { armed: true });
  assert.ok(block, "a live floor record with no answer did not fire the warning");
  assert.equal(block.undischarged, 1);
  assert.equal(clauseForDefect("floor_duty_undischarged", block.undischarged, block.floors),
    "1 of the 2 live registrations identical or near-identical to the mark are not individually addressed in this report — each remains an open point a reader must weigh");
  // Decided apart with its reason, it is answered, and the warning stays silent.
  apart.concerns[1].decision = { outcome: "set-aside", changesAdvice: { value: false, why: "different goods, read whole" }, reasons: "different goods" };
  writeFileSync(P.concernRecord, JSON.stringify(apart));
  assert.equal(floorDutyBlock(floorDutyNow(P).artifact, { armed: true }), null);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FILING ON A PRODUCT WITHOUT GROUPS IS DECIDED BY NAME, AND DESCRIBED BY NOTHING MORE THAN IT SHOWS.
//
// A full country search takes no groups, so the register hands every band record on by itself, each answered by name.
// The reasons the grouped products give for a filing kept out of every group (identical and live on line (a), goods
// unknown, a line kept line by line) are statements about that filing's goods and match. On a product without groups none
// of them was established, so the decision is told only to answer the filing by name, a set-aside holding such filings
// is not queued for the review as if the register had kept them apart, and each must still be cited for or against. The
// grouped path is unchanged. Every name here is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBandShape, deriveRegisterPositions } from "../band-shape.mjs";
import { setAsideKeysOf } from "../placement-form.mjs";
import { goodsWordCounter, goodsWordsMatched } from "../record-goods.mjs";
import { registerGroupsPrep, INDIVIDUAL_WHY } from "../register-groups.mjs";
import { buildConcernRecord, renderConcernRecord, reviewQueue, DECIDED_BY_NAME, KEPT_APART } from "../concern-record.mjs";

const SCALE = ["Low", "Manageable", "Medium", "High"];
const rec = (id, mark, owner, extra = {}) =>
  ({ record_id: `/mark/eu/${id}`, mark_text: mark, owner_name: owner, classes: ["9"], status: "registered", jurisdictions: ["EU"], ...extra });
const RECORDS = [rec("p1", "VELMORIX", "Sorrel Gate Ltd"), rec("p2", "VELMORIX", "Sorrel Gate Ltd", { status: "expired" }),
  rec("p3", "VELMORIX PRO", "Tamsin Rook SA"), rec("p4", "VELMORA", "Ulvar Sound GmbH")];

// The band shape the register builds: so the filings sit on the lines it gives them, the identical live one on line (a).
function shapeAndPositions() {
  const band = { enumerated: RECORDS, crowds: [] };
  const positions = deriveRegisterPositions(band.enumerated);
  const goods = { of: () => null, hits: goodsWordCounter(["altimeters"]), matched: goodsWordsMatched(["altimeters"]) };
  const { shape } = buildBandShape(band, { targets: ["Velmorix"], inScopeClasses: ["9"], positions, goods, goodsWordCount: 1, keysOf: setAsideKeysOf(positions.positions) });
  return { shape, positions: positions.positions };
}

test("on a product without groups every filing is handed on as decided by name, whatever line it sits on", () => {
  const { shape, positions } = shapeAndPositions();
  const keyOf = setAsideKeysOf(positions);
  assert.ok(RECORDS.some((r) => keyOf(r)?.line), "no filing sits on a line, so this arm asserts about nothing");
  const prep = registerGroupsPrep({ shape, positions, records: RECORDS, product: "full-country-search" });
  assert.equal(prep.grouping, false);
  assert.deepEqual(prep.individual.map((x) => x.recordId).sort(), RECORDS.map((x) => x.record_id).sort());
  assert.ok(prep.individual.every((x) => x.why === INDIVIDUAL_WHY.byName), "a filing was given a reason about its goods or match");
  assert.equal(INDIVIDUAL_WHY.byName, DECIDED_BY_NAME, "the register and the record name the by-name hand-on alike");
});

function fullCountryRecord() {
  const records = RECORDS.map((r) => ({ uri: r.record_id, owner: r.owner_name, why: INDIVIDUAL_WHY.byName, status: r.status, trademark: r.mark_text }));
  return buildConcernRecord({ scale: SCALE, records });
}

test("the decision is told to answer each such filing by name, and nothing about its goods or its match", () => {
  const { text } = renderConcernRecord(fullCountryRecord());
  for (const r of RECORDS) {
    const line = text.split("\n").find((l) => l.includes(`register record ${r.record_id}`));
    assert.ok(line, `${r.record_id} is not shown to the decision`);
    assert.match(line, / — answer it by name/, `${r.record_id} is not asked for by name`);
    assert.doesNotMatch(line, /kept out of every group/, `${r.record_id} is described as kept out of a group on a product with none`);
    for (const said of Object.values(KEPT_APART)) assert.ok(!line.includes(said), `${r.record_id} is described as: ${said}`);
  }
});

test("a set-aside holding such filings is not queued for the review as if the register had kept them apart", () => {
  const record = fullCountryRecord();
  for (const c of record.concerns) c.decision = { outcome: "set-aside", reason: "different goods", for: [], against: [] };
  const queued = reviewQueue(record).filter((q) => JSON.stringify(q).includes("kept out of every group"));
  assert.deepEqual(queued, [], "a by-name filing queued a set-aside for review as one the register kept apart");
});

test("the grouped path still says why a filing was kept out of every group", () => {
  const record = buildConcernRecord({ scale: SCALE, records: [{ uri: "/mark/eu/q1", owner: "Wrenna Vale Ltd", why: INDIVIDUAL_WHY.line, status: "Registered" }] });
  const line = renderConcernRecord(record).text.split("\n").find((l) => l.includes("register record /mark/eu/q1"));
  assert.ok(line.includes(`kept out of every group: ${KEPT_APART[INDIVIDUAL_WHY.line]}; answer it by name`));
  for (const c of record.concerns) c.decision = { outcome: "set-aside", reason: "different goods", for: [], against: [] };
  assert.ok(reviewQueue(record).some((q) => JSON.stringify(q).includes("kept out of every group")),
    "a grouped set-aside holding a kept-apart filing is no longer queued for the review");
});

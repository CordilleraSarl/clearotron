// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE KNOCKOUT'S SCOPE NOTE IS DESIGN'S THREE SENTENCES (approved 2026-11-22, ruled 2026-11-29). The engine appends it once,
// at the end of the caveats. The note before it called the screen "not a clearance", which the owner's ruling that a
// Knockout is a level of clearance contradicts. The current product reads the approved words exactly; a historical product
// row names its own masthead product in the first sentence; and a record that already holds a note of either wording is
// never given a second one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { survivorBoundaryNote, SURVIVOR_BOUNDARY_RE } from "../pipeline-knockout.mjs";
import { reportIdentityFor } from "../search-policy.mjs";

const APPROVED = "This Knockout search screens for obvious conflicts. A name that passes this screen proceeds to fuller clearance. Its availability remains unconfirmed.";
const BEFORE = "This is a Knockout search, not a clearance. A mark not knocked out here is not clear — it is not knocked out at this screen's depth, and proceeds to clearance. Nothing above is a finding of availability.";

test("the current product reads the approved words exactly", () => {
  assert.equal(survivorBoundaryNote({ level: "knockout-search", pipeline: "knockout" }), APPROVED);
  assert.doesNotMatch(APPROVED, /not a clearance/);
});

test("a historical product row names its own masthead product, and an unknown one takes the current product's words", () => {
  for (const level of ["knockout-register", "knockout"]) {
    const product = reportIdentityFor(level).identity;
    assert.ok(product, `precondition: ${level} has a masthead product`);
    assert.equal(survivorBoundaryNote({ level }), APPROVED.replace("Knockout search", product), `${level}'s note does not name its masthead product`);
    assert.doesNotMatch(survivorBoundaryNote({ level }), /Depth \d/, "a rung reached the note");
  }
  assert.equal(survivorBoundaryNote(null), APPROVED);
});

test("a record holding either wording is never given a second note", () => {
  for (const p of [null, { level: "knockout-search" }, { level: "knockout-register" }, { level: "knockout" }])
    assert.match(survivorBoundaryNote(p), SURVIVOR_BOUNDARY_RE, `the guard does not know the note it guards (${JSON.stringify(p)})`);
  assert.match(BEFORE, SURVIVOR_BOUNDARY_RE, "a record written before the change would be given a second note");
  const add = (list, policy) => (list.some((c) => SURVIVOR_BOUNDARY_RE.test(c)) ? list : [...list, survivorBoundaryNote(policy)]);
  const caveats = ["Register analysis may adjust ratings in either direction."];
  assert.deepEqual(add(add(caveats, { level: "knockout-search" }), { level: "knockout-search" }), [...caveats, APPROVED]);
  assert.deepEqual(add([...caveats, BEFORE], { level: "knockout-search" }), [...caveats, BEFORE], "an old record was given the new note beside its own");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// — AN EXACT MATCH IN ANOTHER SCRIPT IS A FLOOR, NOT A BLIND SPOT.
//
// An exact-match registration of the jx lane's own target, in the matter's own classes, is a floor row: an
// obligation the lawyer answers. Classified `unclassifiable`, it would not be one of the two tiers the FLOORS
// accept, and it would sit in the script blind-spot list (context) instead, although the lane generated the
// token, the plan carried it and the register answered. The inputs below are invented.
//
// A comparison that discards non-Latin content at either end cannot find a mark identical to itself:
// prepareTargets must keep a target with no Latin skeleton, and classifyRecord must compare a record with
// none by its own characters. The tests below pin both, and pin the two things the classifier must NOT
// do — widen the floor by containment, and let an empty skeleton pull Latin marks into a CJK
// neighbourhood.

import { test } from "node:test";
import assert from "node:assert/strict";

import { classifyRecord, prepareTargets } from "../band-shape.mjs";

const TARGETS = ["EXAMPLE MARK", "甲乙"];

test("A MARK IS IDENTICAL TO ITSELF, whatever script it is written in", () => {
  const r = classifyRecord("甲乙", TARGETS);
  assert.equal(r.tier, "identical", "this is the tier the floors accept — the whole issue");
  assert.equal(r.target, "甲乙");
  assert.equal(r.basis, "script-exact", "and the basis names WHY, so a floor row can be audited");
});

test("the target survives preparation — the other half of the seam", () => {
  // `if (!norm) continue` dropped it, so the jx lane's own generated token was not a comparison target
  // at all. A lane built to generate a token no Latin sweep reaches, whose token is then discarded
  // before comparison, buys exactly nothing.
  assert.deepEqual(prepareTargets(TARGETS).map((t) => t.text), ["EXAMPLE MARK", "甲乙"]);
});

test("EQUALITY ONLY — 甲乙丙 contains 甲乙 and is a different mark", () => {
  // The scorer's rule 1 takes containment both ways; the floors may not. A floor row is a mechanical
  // obligation a lawyer answers individually, so every member must be defensible without judgment.
  // Whether a longer mark containing the token matters is judgment's call, reached through the family
  // tiers and the crowd descriptors.
  assert.equal(classifyRecord("甲乙丙", TARGETS).tier, "unclassifiable");
});

test("AN EMPTY SKELETON PULLS NOTHING IN — the failure mode the fix could have introduced", () => {
  // A non-Latin target is kept with empty edit1/cons/metaphone deliberately. Populated from an empty
  // skeleton, a one-character Latin mark would land in its edit neighbourhood and read as
  // near-identical to a Chinese mark — a fabricated conflict on a floor that must never carry one.
  for (const latin of ["X", "A", "AB", "ZZ"]) {
    const r = classifyRecord(latin, TARGETS);
    assert.notEqual(r.tier, "identical", `${latin} must not match 甲乙`);
    assert.notEqual(r.tier, "near-identical", `${latin} must not match 甲乙`);
  }
});

test("full-width and compatibility forms of the SAME characters still match (NFKC)", () => {
  assert.equal(classifyRecord("甲乙", ["甲乙"]).tier, "identical");
  assert.equal(classifyRecord("ｳﾞｪﾙﾄﾘﾝ", ["ヴェルトリン"]).tier, "identical", "half-width katakana is the same mark");
});

test("Latin classification is untouched — every existing tier still fires", () => {
  assert.equal(classifyRecord("EXAMPLE MARK", TARGETS).basis, "normalized-equal");
  assert.equal(classifyRecord("EXAMPLE MARKS", TARGETS).tier, "near-identical");
  assert.equal(classifyRecord("ZEBRA WIDGET", TARGETS).tier, "other");
  assert.equal(classifyRecord("", TARGETS).basis, "no-comparable-content");
});

test("a record in a script with NO matching target is still a declared blind spot", () => {
  // The blind-spot list keeps its job: this fix promotes only what it can prove, and everything else
  // stays visible as a script gap rather than silently becoming `other`.
  const r = classifyRecord("ヴェルトリン", TARGETS);
  assert.equal(r.tier, "unclassifiable");
  assert.match(r.basis, /^non-latin-script:/);
});

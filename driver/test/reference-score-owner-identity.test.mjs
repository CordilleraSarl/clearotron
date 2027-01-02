// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// — A RECORD MAY NEVER APPEAR IN TWO BUCKETS.
//
// A scorer can report the same trademark twice, in two states that contradict each other:
//
//   <reference mark>  — never retrieved      · <registration>  · <owner> (BX) · HIGH → MEDIUM
//   <surfaced mark>   — not in the reference · <registration>  · <owner>
//
// Identical owner; the reference mark sits whole inside the surfaced one. A scorer that reports both
// understates recall on that entry, and points a build issue at retrieval when retrieval worked.
//
// Two things are under test and the second matters more:
//   1. THE PAIRING — owner identity forces the mark comparison, so the record scores found.
//   2. THE CLASS — a surfaced record sharing an owner with an unfound reference entry is REPORTED as a
//      collision. The next pairing gets reported instead of discovered by reading two lists side by side.
//
// And the discipline the issue is explicit about: DO NOT FIX BY LOOSENING THE MATCH. Other marks can
// share the VORTESK token under different owners. Every one of them must stay out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesReference, ownerKey, ownersMatch, scoreRecall, scoreField } from "../reference-score.mjs";

// An invented gold entry and an invented finding, in the shapes a gold file and findings.json use.
const GOLD = { mark: "VORTESK TELSIDRA", owner: "VORTESK TELSIDRA S.A. (BX)", jurisdictions: ["US"],
  classes: [9, 35, 42], lawyer_risk: "HIGH → MEDIUM with mitigation", on_field: true };
const SURFACED = { mark: "ZQ VORTESK TELSIDRA", evidence: "register",
  owner: { name: "VORTESK TELSIDRA S.A.", country: "BE" }, band: "Manageable", group: "on-field" };
// The five same-token, different-owner marks the same run surfaced. Manufacturing recall from any of
// these is the failure mode that would be worse than the one being fixed.
const DIFFERENT_OWNERS = [
  { mark: "VORTESK Technologies", evidence: "register", owner: { name: "VORTESK Technologies" } },
  { mark: "vorteskilun", evidence: "register", owner: { name: "vorteskilun SA" } },
  { mark: "Dunmoor Ferralquinte", evidence: "register", owner: { name: "Dunmoor Ferralquinte" } },
  { mark: "VORTESK Tech", evidence: "register", owner: { name: "VORTESK Tech" } },
  { mark: "ZAPTO Enterprises", evidence: "register", owner: { name: "ZAPTO Enterprises, Inc." } },
];

// ── 1. THE PAIRING ───────────────────────────────────────────────────────────────────────────────────

test("the lawyer's trailing jurisdiction annotation is not part of the proprietor's name", () => {
  assert.equal(ownerKey("VORTESK TELSIDRA S.A. (BX)"), ownerKey({ name: "VORTESK TELSIDRA S.A." }));
  assert.equal(ownersMatch(GOLD.owner, SURFACED.owner), true);
  // Some entries of a gold set carry the annotation and others do not — which is what makes it a
  // convention rather than a name. The same fold on the other two:
  assert.equal(ownersMatch("VORTESK Enterprises, Inc. (US)", { name: "VORTESK Enterprises, Inc." }), true);
  assert.equal(ownersMatch("VORTESK Hollowmere, LLC (US)", { name: "VORTESK Hollowmere, LLC" }), true);
});

test("the fold is ONE trailing group — it is not a general parenthesis strip", () => {
  // A parenthetical INSIDE a name is part of the name and stays.
  assert.notEqual(ownerKey("Yzra (Holdings) International"), ownerKey("Yzra International"));
  // And the false-owner-match this module's own doc block is written against is untouched.
  assert.equal(ownersMatch("Brellimar Orvidel Systems Industries", "Brellimar Tressane Systems Industries"), false);
});

test("owner identity forces the comparison — the reference mark CONTAINED in the surfaced one", () => {
  assert.equal(matchesReference(GOLD.mark, SURFACED.mark, { sameOwner: true }), "contained");
  // Both directions: under one proprietor the direction carries no information.
  assert.equal(matchesReference(SURFACED.mark, GOLD.mark, { sameOwner: true }), "contained");
});

test("WITHOUT the owner, containment does not fire — the owner IS the gate", () => {
  assert.equal(matchesReference(GOLD.mark, SURFACED.mark), null);
  assert.equal(matchesReference(GOLD.mark, SURFACED.mark, { sameOwner: false }), null);
});

test("containment is over WHOLE WORDS — VORTESK never reaches inside vorteskilun", () => {
  // Even if an owner match were somehow established, a character-substring rule would be wrong here.
  assert.equal(matchesReference("VORTESK", "vorteskilun", { sameOwner: true }), null);
  assert.equal(matchesReference("VORTESK", "VORTESK TELSIDRA", { sameOwner: true }), "contained");
  // An empty side is contained in everything, and must never match.
  assert.equal(matchesReference("zx", "VORTESK TELSIDRA", { sameOwner: true }), null);
});

test("the run scores 7 of 9, and the five same-token different-owner marks stay noise", () => {
  const reference = [GOLD,
    { mark: "VORTESK Hollowmere", owner: "VORTESK Hollowmere, LLC (US)", classes: [9, 35, 42], jurisdictions: ["US"] },
    { mark: "BRAVOTH", owner: "Pelmoren", classes: [5], jurisdictions: ["EU"] }];
  const b = scoreRecall({ reference, findings: [SURFACED, ...DIFFERENT_OWNERS],
    scopeClasses: ["5", "42", "44"], scopeTerritories: ["CH", "EU", "US"] });

  assert.equal(b.found.length, 1, "the owner-identical record is a find");
  assert.equal(b.found[0].mark, "VORTESK TELSIDRA");
  assert.equal(b.found[0].rule, "contained", "and the report says WHY the two labels were treated as one mark");
  assert.equal(b.found[0].matched, "ZQ VORTESK TELSIDRA");

  assert.deepEqual(b.lost.map((x) => x.mark).sort(), ["BRAVOTH", "VORTESK Hollowmere"],
    "the other two stay lost — the fix must not manufacture recall it does not have");
  assert.deepEqual(b.noise.map((x) => x.mark).sort(), DIFFERENT_OWNERS.map((x) => x.mark).sort(),
    "every same-token different-owner mark stays noise");
  assert.deepEqual(b.collisions, [], "and nothing contradicts anything");
});

test("axis B can see the finding axis A matched — one record, one answer", () => {
  const rows = scoreField({ reference: [GOLD], findings: [SURFACED] });
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].state, "not-surfaced",
    "the axis that judges whether the GOODS were routed correctly must not report the mark as never seen");
});

// ── 2. THE CLASS — the assertion over the scorer's own output ────────────────────────────────────────

test("a surfaced record sharing an owner with an unfound entry is REPORTED, never silently split", () => {
  // The pre-fix state, reconstructed: same owner, and a mark pairing the matcher cannot join. This is
  // the shape that must never again reach a reader as two independent facts.
  //
  // ── THE FIXTURE HAD DRIFTED FROM THE INCIDENT IT CITES ──────────────────────────────────────────
  //
  // The incident was `KORPHI TELSIDRA` in LOST beside `ZQ KORPHI TELSIDRA` in NOISE — one record split,
  // and the second CONTAINS the first. This fixture substituted names and broke that relation while
  // keeping the label: `NUVRAL TELSIDRA` and `ZQ VORTESK TELSIDRA` share an owner and nothing else, so
  // it had stopped testing one-record-split and started testing same-proprietor.
  //
  // Both now have a home, and the arm covers both rather than conflating them: a shared owner with
  // unrelated marks is REPORTED as an advisory (this arm's own requirement — never silently split), and
  // a contained pair is still the loud collision. What changed is only the verdict on the first, and it
  // changed because "do not read the recall numbers above" over a large filer suppressed a whole run's
  // measurement.
  const reference = [{ ...GOLD, mark: "NUVRAL TELSIDRA" }];
  const b = scoreRecall({ reference, findings: [SURFACED],
    scopeClasses: ["5", "42", "44"], scopeTerritories: ["CH", "EU", "US"] });

  assert.equal(b.lost.length, 1, "the mark genuinely does not join");
  assert.equal(b.noise.length, 1);
  assert.deepEqual(b.collisions, [],
    "unrelated marks under one proprietor are not a contradiction — a filer may hold both");
  assert.equal(b.ownerEchoes.length, 1, "and it is still REPORTED, which is this arm's actual requirement");
  assert.equal(b.ownerEchoes[0].bucket, "lost");
  assert.equal(b.ownerEchoes[0].entry, "NUVRAL TELSIDRA");
  assert.equal(b.ownerEchoes[0].noise, "ZQ VORTESK TELSIDRA");
  assert.match(b.ownerEchoes[0].why, /not a contradiction/);
});

test("a collision now requires the MATCHER to have failed, and that is worth stating", () => {
  // Measured, not assumed: `matchesReference("VORTESK TELSIDRA", "ZQ VORTESK TELSIDRA", {sameOwner:true})`
  // returns "contained", so the finding is scored `found` and never reaches the noise bucket. The
  // contained pair — the incident's own shape — CANNOT be built through scoreRecall any more.
  //
  // That is the matcher having improved, and it means the collision branch fires only where the matcher
  // disagrees with itself. Asserted here so the next reader does not spend an hour building a fixture
  // for a state the scorer cannot reach, and so that a future matcher REGRESSION shows up as this arm
  // going red rather than as a collision nobody expected.
  const reference = [{ ...GOLD, mark: "VORTESK TELSIDRA" }];
  const b = scoreRecall({ reference, findings: [SURFACED],
    scopeClasses: ["5", "42", "44"], scopeTerritories: ["CH", "EU", "US"] });
  assert.equal(b.found.length, 1, "the matcher relates the contained pair, so this is a find");
  assert.deepEqual(b.collisions, [], "and there is no contradiction left to report");
  assert.deepEqual(b.ownerEchoes, [], "nor an advisory — the record was claimed, not split");
});

test("the collision report is a RECORD, not a verdict — it never promotes anything itself", () => {
  const reference = [{ ...GOLD, mark: "NUVRAL TELSIDRA" }];
  const b = scoreRecall({ reference, findings: [SURFACED],
    scopeClasses: ["5", "42", "44"], scopeTerritories: ["CH", "EU", "US"] });
  assert.equal(b.found.length, 0,
    "auto-promoting a collision would be the scorer manufacturing recall out of its own confusion — a reader adjudicates");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the placement manual, read as text
//
// PLACEMENT CARRIES A CLOSE NEIGHBOUR WITHOUT PICKING ITS TIER. A famous neighbour, an active brand in the same field and a
// family member in the ordered goods were each sent to the top two tiers by rule. The rules now say what must not count
// against such a mark, and the promotion question decides its tier like any other. None may be dropped in silence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INQUIRY_SENTENCES as S } from "./ruled-sentences-placement-inquiry.mjs";
const MANUAL = readFileSync(new URL("../skills/placement-inquiry/SKILL.md", import.meta.url), "utf8");
const RULES = [
  [S.famousNeighboursCrossFields, [S.carriedRegardlessFieldDivergence, S.mitigantNotReasonToDemote]],
  [S.activeSameFieldCoreClasses, [S.carryFlagNeverDemoteOnShape, S.phoneticDistanceConfusionInput, S.demotionNeedsSurfacedReason]],
  [S.donDumpLookAlikeShared, [S.markWhoseMeaningTheClient, S.carryMemberKeepFamily, S.familyDroppedMemberByMember]],
];
const rule = (heading) => { const hit = MANUAL.split("\n").filter((l) => l.startsWith(heading)); assert.equal(hit.length, 1, `one rule headed ${heading}`); return hit[0]; };

test("none of the three rules names a tier for the mark it protects", () => {
  for (const [heading] of RULES) assert.doesNotMatch(rule(heading), /headline-candidate|sheet-2|watchlist-annex|out-of-scope|headline tier/, heading);
  assert.doesNotMatch(MANUAL, /not down-placed below the headline tier/);
});

test("each keeps the ground that never counts against the mark, and the reason a drop needs", () => {
  for (const [heading, kept] of RULES) for (const sentence of kept) assert.ok(rule(heading).includes(sentence), sentence);
  assert.ok(MANUAL.includes(S.sameFieldNotDownPlaced));
  assert.match(MANUAL, /[Nn]othing is silently filtered/, "every listed mark is still accounted for");
});

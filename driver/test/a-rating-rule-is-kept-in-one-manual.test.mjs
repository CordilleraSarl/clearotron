// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the manuals of the steps that read the judging manual's weighing and ruled text, or that rate nothing, read as text
//
// A RATING RULE IS KEPT IN ONE MANUAL. The Knockout's manual repeated the shared manual's rules on crowding and on the client's
// own use, one of them with a fixed place on the ladder, and told the rating that a crowd is never about filings while the same
// message gave it the filing counts. Two steps that rate nothing carried the crowding rule too. The judging manual's weighing
// and ruled text hold them once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BLIND_FRAME_SENTENCES } from "./ruled-sentences-blind-frame.mjs";
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\s+/g, " ");
const KNOCKOUT = read("../skills/knockout-assess/SKILL.md"), BLIND = read("../skills/blind-frame/SKILL.md"), DIFF = read("../skills/frame-diff/SKILL.md");

test("the copies are gone from the Knockout, the second reading of the order and the comparison", () => {
  for (const gone of [/typically caps at the middle band/, /Give crowding mitigating weight only/, /never a claim about filings, families/, /Rate the full external landscape first/]) assert.doesNotMatch(KNOCKOUT, gone, String(gone));
  for (const text of [BLIND, DIFF]) assert.doesNotMatch(text, /as a (?:dilution )?mitigant until/);
  assert.doesNotMatch(read("../engine/mcp/recording-server.mjs"), /classes swept as a precaution/i, "a class is added for the client's own goods");
});

test("the ruled text holds the crowding rule, the Knockout points to it, and its own rules stay", () => {
  assert.match(read("../skills/clearance-decision/ruled-text.md"), /\*\*Absent any one of the three, the frame is unavailable/);
  for (const kept of [/`\.\.\/clearance-decision\/weighing\.md` → \*A crowd is evidence, never a machine rule\*/, /A NAME IS NEVER RATED ABOVE THE WORST CARD ON ITS PAGE/, /`crowdedField: true` means/, /Client's prior use mitigates, doesn't eliminate/]) assert.match(KNOCKOUT, kept, String(kept));
  assert.ok(BLIND.includes(BLIND_FRAME_SENTENCES.saturationIsAReasonToLookHarder));
  assert.match(DIFF, /Set `dominant_element_gap: true` when the run did not fully enumerate the dominant element/);
});

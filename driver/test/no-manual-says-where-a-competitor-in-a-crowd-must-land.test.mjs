// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the judging manual's weighing and ruled text and the writer's own stage lines, read as text
//
// NO MANUAL SAYS WHERE A COMPETITOR IN A CROWDED NAME MUST LAND. The writer was told five times that a holder in a crowd
// "tops out" at the framework's middle band, so an owner trading in the client's field under the disputed word was
// placed there before the client's own framework was read. The crowd is still evidence, counted in the conflict's own
// market, and the client's framework still sets the band.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULED_TEXT_SENTENCES } from "./ruled-sentences-ruled-text.mjs";
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\s+/g, " ");
const MANUAL = read("../skills/clearance-decision/ruled-text.md");
const WEIGHING = read("../skills/clearance-decision/weighing.md");
const WRITER = read("../skills/clearance-search/synthesis-rules.md");
// The writer's rating calibration lines went with its rating: the one decision rates, and the writer writes the band
// the decision set (stages.mjs). What remains to read is the judging manual and the writer's own.
const STAGES = read("../stages.mjs");

test("neither the judging manual nor the writer's stage lines set a ceiling, a floor or a usual band for a crowd", () => {
  assert.ok(!STAGES.includes("RATING CALIBRATION CHALLENGE —"), "the writer is still handed a rating calibration of its own");
  for (const [where, text] of [["ruled text", MANUAL], ["weighing", WEIGHING], ["writer's manual", WRITER]])
    for (const gone of [/ceiling, not a floor/i, /tops out at the framework/i, /caps? (?:it|any individual holder|every individual holder) at/i, /caps every individual holder/i, /a real middle-band conflict/i,
      /a crowded field is a ceiling/i, /never a floor that parks/i, /typically the framework's middle band/i])
      assert.doesNotMatch(text, gone, `the ${where} still say where a crowd lands: ${gone}`);
});

test("what makes a crowd count stays, and so do the checks against rating too high and too low", () => {
  for (const kept of ["crowdNeverAutoDowngrades", "crowdDoesNotDiluteAnActiveCompetitor", "crowdIsCountedInTheConflictsLane", "crowdFrameNeedsAllThree"])
    assert.ok(MANUAL.includes(RULED_TEXT_SENTENCES[kept]), `the manual lost: ${RULED_TEXT_SENTENCES[kept]}`);
  assert.match(WEIGHING, /Canadian official mark[^#]*at least the middle band/, "the statutory bar is a rule of law and stays");
});

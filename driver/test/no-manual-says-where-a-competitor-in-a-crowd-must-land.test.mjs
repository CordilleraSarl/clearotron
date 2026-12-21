// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the shared rating manual and the writer's own stage lines, read as text
//
// NO MANUAL SAYS WHERE A COMPETITOR IN A CROWDED NAME MUST LAND. The writer was told five times that a holder in a crowd
// "tops out" at the framework's middle band, so an owner trading in the client's field under the disputed word was
// placed there before the client's own framework was read. The crowd is still evidence, counted in the conflict's own
// market, and the client's framework still sets the band.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRM_WIDE_SENTENCES } from "./ruled-sentences-firm-wide-reasoning.mjs";
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\s+/g, " ");
const MANUAL = read("../skills/clearance-search/firm-wide-reasoning.md");
const WRITER = read("../skills/clearance-search/synthesis-rules.md");
const STAGES = read("../stages.mjs");
const LINE = STAGES.slice(STAGES.indexOf("RATING CALIBRATION CHALLENGE —"), STAGES.indexOf("the calibration checks kept leaking on three evidence bases"));

test("neither the shared manual nor the writer's stage lines set a ceiling, a floor or a usual band for a crowd", () => {
  assert.ok(LINE.length > 500, "premise: the writer's calibration lines were found");
  for (const [where, text] of [["shared manual", MANUAL], ["writer's manual", WRITER], ["stage lines", LINE]])
    for (const gone of [/ceiling, not a floor/i, /tops out at the framework/i, /caps? (?:it|any individual holder|every individual holder) at/i, /caps every individual holder/i, /a real middle-band conflict/i,
      /a crowded field is a ceiling/i, /never a floor that parks/i, /typically the framework's middle band/i])
      assert.doesNotMatch(text, gone, `the ${where} still say where a crowd lands: ${gone}`);
});

test("what makes a crowd count stays, and so do the checks against rating too high and too low", () => {
  for (const kept of ["crowdNeverAutoDowngrades", "crowdDoesNotDiluteAnActiveCompetitor", "crowdIsCountedInTheConflictsLane", "crowdFrameNeedsAllThree"])
    assert.ok(MANUAL.includes(FIRM_WIDE_SENTENCES[kept]), `the manual lost: ${FIRM_WIDE_SENTENCES[kept]}`);
  for (const kept of ["(a) OVER-RATING check", "the framework's LOWEST band", "(b) UNDER-RATING check", "An active in-field competitor is not diluted away by a crowd."]) assert.ok(LINE.includes(kept), `the stage lines lost: ${kept}`);
  assert.match(MANUAL, /Canadian official marks[^#]*at least the framework's middle band/, "the statutory bar is a rule of law and stays");
});

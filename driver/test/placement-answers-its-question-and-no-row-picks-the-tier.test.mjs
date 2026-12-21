// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the placement manual, read as text
//
// PLACEMENT ANSWERS ITS QUESTION, AND NO ROW PICKS THE TIER. Seven rows mapped fact combinations to a usual tier beside the
// questions that decide it, and an unconfirmed owner or publisher held a candidate at the second tier whatever the
// evidence. The questions, the duty to account for every live identical or near-identical mark, the grounds that never set
// one aside, and the flag on an unconfirmed owner stay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\s+/g, " ");
const MANUAL = read("../skills/placement-inquiry/SKILL.md");

test("no row maps facts to a usual tier, and an unconfirmed owner sets a flag, not a tier", () => {
  for (const gone of [/→ typically/, /\(NOT out-of-scope\)/, /stop promotion/i, /(?:place|placed?) at \*{0,2}sheet-2\*{0,2} with a verify/i, /→ \*\*sheet-2\*\* with verify/, /No common-law title goes to headline/])
    assert.doesNotMatch(MANUAL, gone, String(gone));
  for (const [where, rel] of [["the writer's manual", "../skills/clearance-search/synthesis-rules.md"], ["the web research manual", "../skills/clearance-common-law/grid.md"]])
    assert.doesNotMatch(read(rel), /at \*{0,2}sheet-2\*{0,2} with a verify-publisher flag/, `${where} still says placement caps an unconfirmed publisher`);
});

test("the questions, the floor duty, its grounds and the flag stay", () => {
  for (const kept of [/The placement follows from the answers, not from a rule table/, /A floor never takes out-of-scope-filtered\./, /a small owner and possible revocation are never reasons to set a floor aside/,
    /Filer size affects the \*Stage-2 read\*, never the \*placement\*\./, /Don't confabulate facts/, /Do NOT confabulate publishers/, /set a verify-flag/, /verify-publisher flag/])
    assert.match(MANUAL, kept);
});

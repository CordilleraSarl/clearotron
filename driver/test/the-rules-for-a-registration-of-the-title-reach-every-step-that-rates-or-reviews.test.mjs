// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the manuals that rate or review, read as text, and the manuals each such step is declared to read
//
// A REGISTRATION OF THE TITLE IS RATED BY THE RULES STATED FOR IT. Where a registration reproduces the title or its leading
// word for the same goods or services, the manuals say the word's meaning, others' use of the word and the client's manner
// of use are explained once, in the assessment of the proposed name, and do not lower that registration; an owner's own
// descriptive use shows the field it trades in and does not by itself reduce the likelihood; a rating below the owner's
// likely win names the fact specific to that right; and the ordinary defences apply only to a registration outside these
// rules. Each step that rates or reviews reads a manual that says so. What the evidence has to show stays beside them.
// The sentences are named from their manuals' fixtures, so a ruled wording change is one edit there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FIRM_WIDE_SENTENCES } from "./ruled-sentences-firm-wide-reasoning.mjs";
import { SYNTHESIS_SENTENCES } from "./ruled-sentences-synthesis-rules.mjs";
import { REFUTATION_SENTENCES } from "./ruled-sentences-narrative-refutation.mjs";
import { ASSESS_SENTENCES } from "./ruled-sentences-knockout-assess.mjs";
import { PHASE2_SENTENCES } from "./ruled-sentences-phase2-execution.mjs";
import { STAGES } from "../stages.mjs";
import { KO_STAGES } from "../stages-knockout.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const flat = (s) => String(s).replace(/\s+/g, " ");
const manual = (rel) => flat(readFileSync(join(DRIVER, rel), "utf8"));
const BASE = "skills/clearance-search/firm-wide-reasoning.md";
const RULES = "skills/clearance-search/synthesis-rules.md";
const REVIEW = "skills/narrative-refutation/SKILL.md";
const KNOCKOUT = "skills/knockout-assess/SKILL.md";
const PHASE2 = "skills/clearance-search/phase2-execution.md";

// Each manual, and the sentences of the rules for a registration of the title it carries.
const CARRIED = {
  [BASE]: [FIRM_WIDE_SENTENCES.titleRegistrationMeaningOnce, FIRM_WIDE_SENTENCES.belowTheOwnersLikelyWinNamesTheFact,
    FIRM_WIDE_SENTENCES.defencesApplyOnlyOutsideTheTitleRules, FIRM_WIDE_SENTENCES.readAWorkedExampleByTheSameRule,
    FIRM_WIDE_SENTENCES.crowdedRegisterIsNotThirdPartyUse, FIRM_WIDE_SENTENCES.wordMeaningIsNotTheClientsUse],
  [RULES]: [SYNTHESIS_SENTENCES.titleRegistrationMeaningOnce, SYNTHESIS_SENTENCES.belowTheOwnersLikelyWinNamesTheFact,
    SYNTHESIS_SENTENCES.defencesApplyOnlyOutsideTheTitleRules],
  [REVIEW]: [REFUTATION_SENTENCES.belowTheOwnersLikelyWinNamesTheFact, REFUTATION_SENTENCES.ownersDescriptiveUseOfTheTitle],
  [KNOCKOUT]: [ASSESS_SENTENCES.ownersDescriptiveUseOfTheTitle],
  [PHASE2]: [PHASE2_SENTENCES.ownersDescriptiveUseOfTheTitle],
};

test("the named sentences hold the rules for a registration of the title", () => {
  const said = (s, re) => assert.match(flat(s), re, `the fixture no longer says ${re}`);
  said(FIRM_WIDE_SENTENCES.titleRegistrationMeaningOnce, /once, in the assessment of the proposed name, .*not against that registration\.$/);
  said(FIRM_WIDE_SENTENCES.crowdedRegisterIsNotThirdPartyUse, /marketplace use by others does not lower its likelihood; state it once/);
  said(FIRM_WIDE_SENTENCES.crowdedRegisterIsNotThirdPartyUse, /A bare assertion that the word is widely used supplies no automatic ceiling\./);
  said(FIRM_WIDE_SENTENCES.wordMeaningIsNotTheClientsUse, /state the word’s meaning once, in the assessment of the proposed name, and do not lower that registration for it\./);
  said(FIRM_WIDE_SENTENCES.readAWorkedExampleByTheSameRule, /sets a floor for a similar mark, not a ceiling for such a registration\.$/);
  for (const s of [FIRM_WIDE_SENTENCES, SYNTHESIS_SENTENCES, REFUTATION_SENTENCES].map((f) => f.belowTheOwnersLikelyWinNamesTheFact))
    said(s, /is assessed below the framework’s read that the owner is likely to win .*name the fact specific to that right that explains the result\.$/);
  for (const s of [FIRM_WIDE_SENTENCES, SYNTHESIS_SENTENCES].map((f) => f.defencesApplyOnlyOutsideTheTitleRules))
    said(s, /apply only to a registration that does not reproduce the title .*none of those lowers it\.$/);
  for (const s of [REFUTATION_SENTENCES, ASSESS_SENTENCES, PHASE2_SENTENCES].map((f) => f.ownersDescriptiveUseOfTheTitle))
    said(s, /shows that the owner trades in that field; it does not by itself reduce the likelihood\.$/);
});

test("each manual that rates or reviews carries them, word for word", () => {
  for (const [rel, sentences] of Object.entries(CARRIED)) {
    const text = manual(rel);
    const gone = sentences.filter((s) => !text.includes(flat(s)));
    assert.deepEqual(gone, [], `${rel} no longer carries these`);
  }
});

test("every step that rates or reviews reads a manual that carries them", () => {
  assert.ok([BASE, RULES].every((m) => STAGES.synthesis.skillReads.includes(m)), "the clearance writer");
  assert.ok(STAGES["narrative-refutation"].skillReads.includes(REVIEW), "the clearance review");
  for (const stage of ["knockout-assess", "knockout-review"])
    assert.ok([KNOCKOUT, BASE].every((m) => KO_STAGES[stage].skillReads.includes(m)), `the Knockout's ${stage}`);
});

test("what the evidence has to show stays in each step that rates or reviews", () => {
  for (const rel of [BASE, RULES, REVIEW])
    for (const kept of [/A position is not a rating/, /Judge every registration's goods and services against what the order states/, /never does, whichever word is the more distinctive/])
      assert.match(manual(rel), kept, `${rel} lost: ${kept}`);
  assert.match(manual(BASE), /### The dispute type, where the framework rates one/, "the ruled dispute-type section stays");
});

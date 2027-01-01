// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the manuals that rate or review, read as text, and the manuals each such step is declared to read
//
// A REGISTRATION OF THE TITLE IS RATED BY THE RULES STATED FOR IT. Where a registration reproduces the title or its leading
// word for the same goods or services, the manuals say the word's meaning, others' use of the word and the client's manner
// of use are explained once, in the assessment of the proposed name, and do not lower that registration; an owner's own
// descriptive use shows the field it trades in and does not by itself reduce the likelihood; a rating below the owner's
// likely win names the fact specific to that right; and the ordinary defences apply only to a registration outside these
// rules. They are ruled text, kept once in clearance-decision/ruled-text.md, and each step that rates or reviews reads it.
// What the evidence has to show stays beside them. The sentences are named from their manuals' fixtures, so a ruled
// wording change is one edit there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSESS_SENTENCES } from "./ruled-sentences-knockout-assess.mjs";
import { PHASE2_SENTENCES } from "./ruled-sentences-phase2-execution.mjs";
import { RULED_TEXT_SENTENCES } from "./ruled-sentences-ruled-text.mjs";
import { STAGES, concernDecisionSkillReads } from "../stages.mjs";
import { KO_STAGES } from "../stages-knockout.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const flat = (s) => String(s).replace(/\s+/g, " ");
const manual = (rel) => flat(readFileSync(join(DRIVER, rel), "utf8"));
const BASE = "skills/clearance-decision/ruled-text.md";
const KNOCKOUT = "skills/knockout-assess/SKILL.md";
const PHASE2 = "skills/clearance-search/phase2-execution.md";

// Each manual, and the sentences of the rules for a registration of the title it carries.
const CARRIED = {
  [BASE]: [RULED_TEXT_SENTENCES.titleRegistrationMeaningOnce, RULED_TEXT_SENTENCES.belowTheOwnersLikelyWinNamesTheFact,
    RULED_TEXT_SENTENCES.defencesApplyOnlyOutsideTheTitleRules, RULED_TEXT_SENTENCES.readAWorkedExampleByTheSameRule,
    RULED_TEXT_SENTENCES.crowdedRegisterIsNotThirdPartyUse, RULED_TEXT_SENTENCES.wordMeaningIsNotTheClientsUse,
    RULED_TEXT_SENTENCES.ownersDescriptiveUseOfTheTitle],
  [KNOCKOUT]: [ASSESS_SENTENCES.ownersDescriptiveUseOfTheTitle],
  [PHASE2]: [PHASE2_SENTENCES.ownersDescriptiveUseOfTheTitle],
};

test("the named sentences hold the rules for a registration of the title", () => {
  const said = (s, re) => assert.match(flat(s), re, `the fixture no longer says ${re}`);
  said(RULED_TEXT_SENTENCES.titleRegistrationMeaningOnce, /once, in the assessment of the proposed name, .*not against that registration\.$/);
  said(RULED_TEXT_SENTENCES.crowdedRegisterIsNotThirdPartyUse, /marketplace use by others does not lower its likelihood; state it once/);
  said(RULED_TEXT_SENTENCES.crowdedRegisterIsNotThirdPartyUse, /A bare assertion that the word is widely used supplies no automatic ceiling\./);
  said(RULED_TEXT_SENTENCES.wordMeaningIsNotTheClientsUse, /state the word’s meaning once, in the assessment of the proposed name, and do not lower that registration for it\./);
  said(RULED_TEXT_SENTENCES.readAWorkedExampleByTheSameRule, /sets a floor for a similar mark, not a ceiling for such a registration\.$/);
  for (const s of [RULED_TEXT_SENTENCES].map((f) => f.belowTheOwnersLikelyWinNamesTheFact))
    said(s, /is assessed below the framework’s read that the owner is likely to win .*name the fact specific to that right that explains the result\.$/);
  for (const s of [RULED_TEXT_SENTENCES].map((f) => f.defencesApplyOnlyOutsideTheTitleRules))
    said(s, /apply only to a registration that does not reproduce the title .*none of those lowers it\.$/);
  for (const s of [RULED_TEXT_SENTENCES, ASSESS_SENTENCES, PHASE2_SENTENCES].map((f) => f.ownersDescriptiveUseOfTheTitle))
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
  assert.ok(concernDecisionSkillReads({ installationCopies: [] }).includes(BASE), "the decision");
  assert.ok(STAGES.synthesis.skillReads.includes(BASE) && STAGES.synthesis.skillReadsFor({ job: {} }).includes(BASE), "the clearance writer");
  assert.ok(STAGES["narrative-refutation"].skillReadsFor({ job: {} }).includes(BASE), "the clearance review");
  for (const stage of ["knockout-assess", "knockout-review"])
    assert.ok([KNOCKOUT, BASE].every((m) => KO_STAGES[stage].skillReads.includes(m)), `the Knockout's ${stage}`);
});

test("what the evidence has to show stays in each step that rates or reviews", () => {
  for (const rel of [BASE])
    for (const kept of [/A position is not a rating/, /Judge every registration's goods and services against what the order states/, /never does, whichever word is the more distinctive/])
      assert.match(manual(rel), kept, `${rel} lost: ${kept}`);
  assert.match(manual(BASE), /### The dispute type, where the framework rates one/, "the ruled dispute-type section stays");
});

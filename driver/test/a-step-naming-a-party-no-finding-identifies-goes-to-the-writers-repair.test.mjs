// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A STEP NAMING A PARTY NO FINDING IDENTIFIES GOES TO THE WRITER'S REPAIR (design, 2026-12-31).
//
// A step in "Only you can close these" named a party that no finding in the report identified: advice resting on no
// evidence the report holds. The reference check found it and, on a run whose steps the writer's register builds,
// shipped it flagged with no repair, because a redo could clear the flag by naming the party in prose. It now goes to
// the writer's repair of its steps, with one line in design's words. The repair may take the name out, name the carded
// finding that is the same party, or remove a step that then rests on nothing carded. It may not introduce the party
// anywhere: the names it was handed fail the check again wherever the report shows them. A save that removes the last
// condition keeps that step, so the verdict stays conditional and the step ships flagged. What the save did with each
// such step goes to the run's record, and the review after the repair lists each changed or removed step. Every name
// here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { referenceChecks, STEP_NAMES_UNCARDED_REPAIR } from "../predelivery-lint.mjs";
import { writersCitationFaults, locateReportFaults } from "../repair-targets.mjs";
import { readStepNamesHanded, recordStepNamesHanded, stepNamesTrace, stepsKeptForVerdict } from "../step-names-handed.mjs";
import { deriveActionConditions } from "../findings-model.mjs";
import { changedContent } from "../repair-scope.mjs";

const DIRS = [];
after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

const PARTY = "Brenmoor Ventures";   // named in a step, carded nowhere
const CARDED = "Halvenmoor Optics";  // the owner a card identifies
const CARD = `## 1. VESKARI — ${CARDED} Ltd\n\n${CARDED} Ltd holds a registration of VESKARI for optical instruments in class 9.\n`;
const OVERVIEW = "# Overview\n\nThe search for TARLOWEN found one conflict worth weighing.\n";
const step = (text) => `- ${text}`;
const STEP_UNCARDED = step(`Decide with counsel whether to approach ${PARTY} before the launch.`);
const surface = (steps, { extra = "" } = {}) => `${OVERVIEW}${extra}\n# Actions\n\n### Only you can close these\n\n${steps}\n\n# Findings\n\n${CARD}`;
const check = (steps, opts = {}) => referenceChecks({ actionsText: steps, fullSurface: surface(steps, opts), searchedNames: ["TARLOWEN"],
  surface: opts.surface ?? "report", markNames: ["VESKARI"], structural: true, handed: opts.handed ?? null })[0];

test("on a report whose steps the writer's register builds, the failure goes to the writer's repair, not to a flag alone", () => {
  const c = check(STEP_UNCARDED);
  assert.equal(c.pass, false, "the uncarded party was not found");
  assert.deepEqual(c.orphans, [PARTY]);
  assert.equal(c.register, "actions", "the failure is not the writer's");
  assert.equal(c.structural, undefined, "the failure is still marked as having no repair");
  const email = check(STEP_UNCARDED, { surface: "email" });
  assert.equal(email.structural, true, "the email's own surface has no repair and keeps its flag");
  assert.equal(email.register, undefined);
  const placed = locateReportFaults([c], {});
  assert.equal(placed.record.length, 1, "the router does not hand it to the writer");
});

test("the writer is handed design's line, naming the party, word for word", () => {
  const [handed] = writersCitationFaults(check(STEP_UNCARDED), (o) => o);
  assert.equal(handed.detail, `A step names ${PARTY}, and no finding in this report identifies them. Remove each such name from the step, or, where a finding this report cards is that same party by its own record, name that finding instead. Do not introduce the party anywhere else. A step that rests on no carded finding once the name is gone is removed.`);
  assert.equal(STEP_NAMES_UNCARDED_REPAIR([PARTY, "Orrel Trading"]).startsWith(`A step names ${PARTY}, Orrel Trading, and no finding`), true);
});

test("each of the repair's three moves passes the same check", () => {
  const handed = [PARTY];
  assert.equal(check(step("Decide with counsel whether to approach the owner of finding 1 before the launch."), { handed }).pass, true, "taking the name out");
  assert.equal(check(step(`Decide with counsel whether to approach ${CARDED} before the launch.`), { handed }).pass, true, "naming the carded finding");
  assert.equal(check(step("Obtain the written consent of the owner of finding 1 before filing."), { handed }).pass, true, "removing the step");
});

test("a repair that introduces the party anywhere fails again: in prose, by repetition, or as an added finding", () => {
  const handed = [PARTY];
  const prose = { extra: `\n${PARTY} sells optical goods online.\n`, handed };
  assert.equal(check(STEP_UNCARDED, { ...prose, handed: null }).pass, true, "the trap: without the handed names, prose clears the flag");
  assert.equal(check(STEP_UNCARDED, prose).pass, false, "a step still naming the party passed because prose introduced it");
  const named = check(step("Decide with counsel whether to approach the owner of finding 1 before the launch."), prose);
  assert.equal(named.pass, false, "the name left the step but was introduced in prose, and passed");
  assert.deepEqual(named.orphans, [PARTY]);
  const repeated = step(`Decide with counsel whether to approach ${PARTY} before the launch; ${PARTY} must be asked first.`);
  assert.equal(check(repeated, { handed }).pass, false, "repeating the name in the step cleared it");
  const card = { extra: `\n## 2. BRENMOOR — ${PARTY}\n\n${PARTY} holds no filing the run read.\n`, handed };
  assert.equal(check(step("Decide with counsel whether to approach the owner of finding 1 before the launch."), card).pass, false, "an added finding carded the party, and passed");
});

const finding = (ordinal) => ({ ordinal, mark: "VESKARI", owner: { name: `${CARDED} Ltd` }, band: "Medium" });
const doc = (actions) => ({ findings: [finding(1)], actions });
const uncardedConsent = { id: 2, kind: "consent", text: `Obtain the written consent of ${PARTY} before filing.`, ordinals: [1] };
const uncardedDecision = { id: 3, kind: "commercial-decision", text: `Decide whether to approach ${PARTY} before the launch.`, ordinals: [] };
const cardedConsent = { id: 1, kind: "consent", text: `Obtain the written consent of ${CARDED} Ltd before filing.`, ordinals: [1] };

test("a save that removes the last condition keeps that step, so the verdict stays conditional", () => {
  const stored = doc([uncardedConsent, uncardedDecision]);
  const saved = doc([]);
  assert.equal(deriveActionConditions(stored.actions, stored.findings).conditionActions.length, 1, "before the repair: conditional, on one condition");
  assert.equal(deriveActionConditions(saved.actions, saved.findings).conditionActions.length, 0, "the save as sent: no condition, so no longer conditional");
  const kept = stepsKeptForVerdict(stored, saved, [PARTY]);
  assert.deepEqual(kept.kept, [2], "the condition step is not kept");
  assert.deepEqual(kept.actions.map((a) => a.id), [2], "only the condition comes back; the advisory step stays removed");
  assert.equal(deriveActionConditions(kept.actions, saved.findings).conditionActions.length, 1, "after the guard: conditional, on the same condition");
  assert.equal(check(step(kept.actions[0].text), { handed: [PARTY] }).pass, false, "the kept step must still ship flagged");
});

test("a save that removes a step while another condition stands is taken as sent", () => {
  const stored = doc([cardedConsent, uncardedConsent]);
  const saved = doc([cardedConsent]);
  const kept = stepsKeptForVerdict(stored, saved, [PARTY]);
  assert.deepEqual(kept.kept, []);
  assert.deepEqual(kept.actions, saved.actions);
});

test("what the save did with each step that named the party goes to the run's record", () => {
  const stored = doc([cardedConsent, uncardedConsent, uncardedDecision, { id: 4, kind: "monitoring", text: `Watch for filings by ${PARTY}.`, ordinals: [] }]);
  const saved = doc([cardedConsent, { ...uncardedConsent, text: "Obtain the written consent of the owner of finding 1 before filing." }, stored.actions[3]]);
  const trace = stepNamesTrace(stored, saved, [PARTY]);
  assert.deepEqual(trace.map((t) => [t.id, t.change]), [[2, "name-removed"], [3, "step-removed"], [4, "still-named"]]);
  for (const t of trace) assert.equal(t.reason, "no finding in this report identifies it");
  assert.deepEqual(trace[0].names, [PARTY]);
  const dir = mkdtempSync(join(tmpdir(), "clearotron-steps-")); DIRS.push(dir);
  assert.deepEqual(readStepNamesHanded(dir), [], "a run that handed nothing reads none");
  recordStepNamesHanded(dir, [PARTY]); recordStepNamesHanded(dir, [PARTY, "Orrel Trading"]);
  assert.deepEqual(readStepNamesHanded(dir), [PARTY, "Orrel Trading"], "the handed names are not kept once each");
});

test("the review after the repair is shown each changed or removed step, before and after", () => {
  const before = { findings: doc([cardedConsent, uncardedConsent, uncardedDecision]) };
  const changedStep = { ...uncardedConsent, text: "Obtain the written consent of the owner of finding 1 before filing." };
  const afterRepair = { findings: doc([cardedConsent, changedStep]) };
  const steps = changedContent(before, afterRepair).registers.filter((r) => r.kind === "action");
  const byChange = Object.fromEntries(steps.map((r) => [r.change, r]));
  assert.equal(steps.length, 2, "the review does not list both steps");
  assert.equal(byChange.changed.before.text, uncardedConsent.text);
  assert.equal(byChange.changed.after.text, changedStep.text);
  assert.equal(byChange.removed.before.text, uncardedDecision.text);
  assert.equal(byChange.removed.after, null);
});

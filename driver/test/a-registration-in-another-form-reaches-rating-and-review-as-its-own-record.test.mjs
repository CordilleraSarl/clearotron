// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// No code decides which registrations are the name in another form. A registration whose mark is the name in the plural,
// its words reversed, a conjunction in place of another, a translation or the name in another script reaches the stages
// that rate and review it as its own record: its id, its mark as registered and its owner, on both levels, in the same
// bytes for both engines, and the variants manifest those forms were listed in stays a named input of the writer. Whether
// a mark is the same name is the model's to weigh. Every name, owner and record here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STAGES, paths, stageInputs } from "../stages.mjs";
import { DISPATCH_EXTRAS, sandboxManifest } from "../stage-context.mjs";
import { composeDispatchExtra } from "../dispatch-extras.mjs";
import { KO_STAGES, groupRecordsDoc, koPaths } from "../stages-knockout.mjs";
import { parseFrameworkManifest } from "../framework.mjs";
import { absolutizeSkillRefs } from "../engine/common.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAME = "Velkoran Mirrowen";
// Each form its own record, spelled as registered.
const PLURAL = { record_id: "/mark/xx/B2", mark_text: "Velkoran Mirrowens", owner_name: "Quorrel Labs Ltd", classes: ["9"] };
const REVERSED = { record_id: "/mark/xx/A1", mark_text: "Mirrowen Velkoran", owner_name: "Tessaly Works GmbH", classes: ["9"] };
const SCRIPT = { record_id: "/mark/xx/D4", mark_text: "维尔科兰 米罗文", owner_name: "Hollin Peak Co", classes: ["9"] };
const CONJUNCTION = { record_id: "/mark/xx/C3", mark_text: "Velkoran & Mirrowen", owner_name: "Brannoch Supply Ltd", classes: ["9"] };
const TRANSLATION = { record_id: "/mark/xx/E5", mark_text: "Fjellvind Sky", owner_name: "Oskeby Handel AS", classes: ["9"] };
const FORMS = [PLURAL, REVERSED, SCRIPT, CONJUNCTION, TRANSLATION];
const FORM_WORDS = /in another form|the name in another form|reversed order|singular or plural/i;

function clearanceRun(t) {
  const runDir = mkdtempSync(join(tmpdir(), "own-record-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  const P = paths(runDir);
  mkdirSync(dirname(P.placementModel), { recursive: true });
  mkdirSync(join(runDir, "_driver"), { recursive: true });
  writeFileSync(P.registerNamedBand, JSON.stringify({ enumerated: FORMS, crowds: [] }));
  writeFileSync(P.placementModel, JSON.stringify({ schema_version: 1, placements: FORMS.map((r) => ({
    mark: r.mark_text, owner: r.owner_name, jurisdiction: "XX", records: [r.record_id], tier: "sheet-2", reason: "invented" })) }));
  const fw = parseFrameworkManifest(JSON.parse(readFileSync(join(DRIVER, "skills/clearance-search/risk-framework.manifest.json"), "utf8")));
  const ctx = { paths: P, job: { markName: NAME, marks: [{ name: NAME, classes: ["9"] }], classes: ["9"], goods: "invented goods", jurisdictions: ["XX"] },
    profile: null, framework: fw, registerOnly: false, orderedTitles: [NAME] };
  return { runDir, P, ctx };
}

test("no stage is handed a label saying which registrations are the name in another form", (t) => {
  assert.equal(DISPATCH_EXTRAS.some((x) => /name-forms/.test(x.id)), false, "no fact block of that kind is declared for any stage");
  const { P, ctx } = clearanceRun(t);
  for (const stage of ["synthesis", "narrative-refutation"]) {
    assert.doesNotMatch(composeDispatchExtra(stage, ctx).text, FORM_WORDS, `${stage}'s fact blocks label no form of the name`);
  }
  assert.equal("nameForms" in P, false, "and the run keeps no record of such labels");
});

test("a clearance: the writer and the reviewer each read the registration's own record, as registered", (t) => {
  const { P, ctx } = clearanceRun(t);
  for (const stage of ["synthesis", "narrative-refutation"]) {
    // The placement row carries the record's id, its mark as registered and its owner; the band holds the record itself.
    assert.ok(stageInputs(stage, P).includes(P.placementModel), `${stage} declares the placement rows`);
    const manifest = sandboxManifest(stage, P).map((e) => e.path);
    assert.ok(manifest.includes(P.placementModel), `${stage}'s sandbox carries the placement rows`);
    assert.ok(manifest.includes(P.registerNamedBand), `${stage}'s sandbox carries the band its record tool reads`);
    assert.ok(STAGES[stage].message(ctx).includes(P.placementModel), `${stage}'s message names the placement rows`);
  }
  const rows = JSON.parse(readFileSync(P.placementModel, "utf8")).placements;
  assert.deepEqual(rows.map((r) => [r.records[0], r.mark, r.owner]), FORMS.map((x) => [x.record_id, x.mark_text, x.owner_name]));
  assert.deepEqual(JSON.parse(readFileSync(P.registerNamedBand, "utf8")).enumerated, FORMS, "the band keeps each record exactly as fetched");
  assert.ok(readFileSync(P.placementModel, "utf8").includes(JSON.stringify(SCRIPT.mark_text)), "a mark in another script is kept in its own characters");
});

test("the variants manifest that listed a translation or another script stays a named input of the writer", (t) => {
  const { P, ctx } = clearanceRun(t);
  assert.ok(stageInputs("synthesis", P).includes(P.variantManifest), "the writer declares the manifest");
  assert.ok(STAGES.synthesis.message(ctx).includes(`manifest ${P.variantManifest}`), "the writer's inputs line names the manifest");
});

test("a Knockout: the rating's filings file and the review's held records keep each filing as registered", (t) => {
  const runDir = mkdtempSync(join(tmpdir(), "own-record-ko-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  const K = koPaths(runDir);
  const held = { marks: [{ name: NAME, records: [
    { recordId: PLURAL.record_id, mark: PLURAL.mark_text, owner: PLURAL.owner_name, classes: [9] },
    { recordId: REVERSED.record_id, mark: REVERSED.mark_text, owner: REVERSED.owner_name, classes: [9] },
    { recordId: SCRIPT.record_id, mark: SCRIPT.mark_text, owner: SCRIPT.owner_name, classes: [9] },
    { recordId: CONJUNCTION.record_id, mark: CONJUNCTION.mark_text, owner: CONJUNCTION.owner_name, classes: [9] },
    { recordId: TRANSLATION.record_id, mark: TRANSLATION.mark_text, owner: TRANSLATION.owner_name, classes: [9] },
  ] }] };
  const group = groupRecordsDoc(held, [NAME]);
  assert.deepEqual(group.marks[0].records.map((r) => [r.recordId, r.mark, r.owner]),
    FORMS.map((x) => [x.record_id, x.mark_text, x.owner_name]),
    "the group's file holds each filing with its own mark and owner, and nothing about whether it is the name");
  for (const [stage, label] of [["knockout-assess", "the rating"], ["knockout-review", "the review"]]) {
    assert.ok(KO_STAGES[stage].reads(K).files.includes(K.registerRecords), `${label} declares the held filings`);
  }
  mkdirSync(dirname(K.registerRecords), { recursive: true });
  writeFileSync(K.registerRecords, JSON.stringify(held));
  const groupFile = join(runDir, "_driver", "group-0-records.json");
  const assess = KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: NAME }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "", registerRecordsFile: groupFile });
  assert.ok(assess.includes(groupFile), "the rating is pointed at its group's filings");
  const review = KO_STAGES["knockout-review"].message({ K });
  for (const [label, msg] of [["the rating", assess], ["the review", review]]) assert.doesNotMatch(msg, FORM_WORDS, `${label} is handed no form label`);
});

test("both engines: one composed message, whose run paths the shared resolver leaves as they are", (t) => {
  const { P, ctx } = clearanceRun(t);
  for (const stage of ["synthesis", "narrative-refutation"]) {
    const message = STAGES[stage].message(ctx);
    assert.equal(STAGES[stage].message(ctx), message, `${stage}'s message is the same bytes however often it is composed`);
    // Each adapter hands the message through the one resolver, which rewrites manual paths only.
    const resolved = absolutizeSkillRefs(message, "/store/skills");
    assert.ok(resolved.includes(P.placementModel), `${stage}: the placement rows' path reaches either engine as composed`);
  }
  for (const engine of ["anthropic-agent.mjs", "openai-agent.mjs"]) {
    assert.match(readFileSync(join(DRIVER, "engine", engine), "utf8"), /absolutizeSkillRefs\(message, skillsDir, resolveSkill\)/,
      `${engine} hands every stage message through the shared resolver`);
  }
});

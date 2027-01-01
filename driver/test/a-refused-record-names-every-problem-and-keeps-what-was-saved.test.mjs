// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REFUSED RECORD NAMES EVERY INDEPENDENT PROBLEM AT ONCE, AND SAYS WHAT IT KEPT ONLY WHERE THAT IS TRUE.
//
// The writer's whole record was refused for its first problem only, so a record with several problems came back once
// per problem, with the whole record sent each time: on one saved run, five refusals in a row, each for the next single
// problem. A refusal now names the first problem of every finding, coverage row, context note and action, and of every
// record-wide section, in the order the parse meets them; the first line is the one a single refusal gave. A gate the
// rest depends on (the JSON, its top-level shape, the framework it is rated under) is still named alone, as nothing past
// it can be checked. A refused completing call consumes no saved finding, and its answer says how many are still held;
// a patch, and a call with nothing saved, say nothing about saved findings. Every mark and owner below is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";

process.env.MOCK_FINDINGS_N = "3";
const M = await import("./mock-stage-fixtures.mjs");
const SR = await import("../synthesis-record.mjs");
const FM = await import("../findings-model.mjs");

const DOC = JSON.parse(M.synthesisFindings(null, ""));
const [F1, F2, F3] = DOC.findings;
const URIS = ["/mark/us/90000001", "/mark/us/90000002", "/mark/us/90000003"];
const SECTIONS = {
  spine: "Dominant-element analysis across the three near marks of one owner family, each read against the client's goods in class 9. "
    + "The marks share the element that carries the client's mark, and the goods overlap in the searched class, so the read turns on that overlap.",
  verdict: "The identical registration in the searched class drives the read, and the position is adverse on the current filing.",
  coverage: { read: "The register search ran across the instructed classes and territory." },
};
function run(t) {
  const dir = mkdtempSync(join(tmpdir(), "writer-problems-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(driverDir(dir, "declination-spec.json"), JSON.stringify({ schema_version: 1, rows: URIS.map((uri, i) => ({ uri, mark: DOC.findings[i].mark, owner: "an invented owner", tier: "headline-candidate" })) }) + "\n");
  return dir;
}
const save = (dir, list) => SR.recordSynthesis(dir, { save_findings: list });
const whole = (dir, doc) => SR.recordSynthesis(dir, { findings: doc, narrative: SECTIONS });
const lines = (reason) => String(reason ?? "").split("\n");

// Four independent problems: a finding with a key the record does not take, an action of no known kind, a mark assessment
// with an empty read, and four answers that are not an object.
const PROBLEM_DOC = (findings) => ({ ...DOC, findings,
  actions: [{ id: 1, kind: "not-a-kind", text: "Ask the invented owner for consent.", ordinals: [1] }],
  mark_assessment: { distinctiveness: "", connotation: "An invented coined word with no meaning." },
  four_answers: "not an object" });

test("the parse names every independent problem, the first being what a single refusal names; a clean record has none", () => {
  const raw = JSON.stringify(PROBLEM_DOC([{ ...F3, invented_key: 1 }]));
  let first = null;
  try { FM.parseFindingsJson(raw); } catch (e) { first = e.message; }
  assert.ok(first, "guard: the record parses");
  const all = FM.findingsProblems(raw);
  assert.equal(all[0], first, "the first problem is not the one the parse throws");
  assert.deepEqual(all.map((p) => p.split(/[:( ]/)[0]),
    ["finding_key_unknown", "finding_action_kind_invalid", "findings_mark_assessment_invalid", "findings_four_answers_invalid"]);
  assert.deepEqual(FM.findingsProblems(JSON.stringify(DOC)), []);
  assert.doesNotThrow(() => FM.parseFindingsJson(JSON.stringify(DOC)), "the throwing parse refuses a clean record");
});

test("a gate the rest depends on is named alone", () => {
  assert.deepEqual(FM.findingsProblems("{not json").map((p) => p.split(":")[0]), ["findings_unparseable"]);
  const wrongFramework = JSON.stringify({ ...PROBLEM_DOC([{ ...F3, invented_key: 1 }]), rated_under_framework: "" });
  assert.deepEqual(FM.findingsProblems(wrongFramework).map((p) => p.split(":")[0]), ["findings_rated_under_missing"]);
});

test("an action naming a finding that failed its own check is not refused for naming it", () => {
  const raw = JSON.stringify({ ...DOC, findings: [{ ...F1, ordinal: 1, invented_key: 1 }],
    actions: [{ id: 1, kind: DOC.actions?.[0]?.kind ?? "consent", text: "Ask the invented owner for consent.", ordinals: [1] }] });
  const all = FM.findingsProblems(raw);
  assert.equal(all.length, 1, JSON.stringify(all));
  assert.match(all[0], /^finding_key_unknown/);
});

test("an invented mixed batch: what was saved, what the refused record names, what is still held, and the repair that passes", (t) => {
  const dir = run(t);
  // A mixed save: the first finding passes and is kept; the second is refused alone.
  const s = save(dir, [F1, { ...F2, mark: "" }]);
  assert.equal(s.saved.length, 1);
  assert.match(s.save_refused[0].reason, /^synthesis_save_invalid:1: finding_mark_missing/);
  assert.equal(s.held, 1, "the save does not say how many are held");
  // The completing call: two findings of its own, one with a problem, and three record-wide problems.
  const refused = whole(dir, PROBLEM_DOC([F2, { ...F3, invented_key: 1 }]));
  assert.ok(refused.refused, "guard: the record is accepted");
  const named = lines(refused.refused);
  assert.equal(named.length, 4, refused.refused);
  assert.ok(named.every((l) => l.startsWith("synthesis_findings_invalid: ")), refused.refused);
  assert.deepEqual(named.map((l) => l.slice("synthesis_findings_invalid: ".length).split(/[:( ]/)[0]),
    ["finding_key_unknown", "finding_action_kind_invalid", "findings_mark_assessment_invalid", "findings_four_answers_invalid"]);
  // Nothing was consumed, and the answer says how many are still held.
  assert.equal(SR.readSavedFindings(dir).length, 1, "a refused completing call consumed a saved finding");
  assert.equal(refused.held, 1);
  assert.equal(refused.held_note, SR.HELD_NOTE(1));
  // The repair fixes every named problem in one call, and the saved finding is taken into the record.
  const done = whole(dir, { ...DOC, findings: [F2, F3] });
  assert.equal(done.refused, null, done.refused);
  const rec = JSON.parse(readFileSync(join(dir, "findings.json"), "utf8"));
  assert.deepEqual(rec.findings.map((f) => f.mark).sort(), [F1.mark, F2.mark, F3.mark].sort(), "the record lost the saved finding");
  assert.deepEqual(SR.readSavedFindings(dir), [], "the accepted record did not consume the saved finding");
});

test("a refusal says nothing about saved findings when none is held, or when a patch is refused", (t) => {
  const dir = run(t);
  const none = whole(dir, PROBLEM_DOC([F1, F2, { ...F3, invented_key: 1 }]));
  assert.ok(none.refused);
  assert.equal("held" in none, false, "a call with nothing saved spoke of saved findings");
  assert.equal("held_note" in none, false);
  // An accepted record, then a saved finding, then a refused patch: the patch takes no saved finding, so says none.
  assert.equal(whole(dir, { ...DOC, findings: [F1, F2, F3] }).refused, null);
  save(dir, [{ ...F1, legal_position: `${F1.legal_position ?? ""} Revised on the record's own evidence.`.trim() }]);
  const patch = SR.recordSynthesis(dir, { findings_patch: [{ ordinal: 99, band: "High" }] });
  assert.ok(patch.refused, "guard: the patch was accepted");
  assert.equal("held" in patch, false, "a refused patch spoke of saved findings");
});

test("a long list is held inside one answer, and what it leaves out is counted", () => {
  const many = Array.from({ length: 60 }, (_, i) => `finding_key_unknown:invented_${i} (${"an invented problem text ".repeat(10)})`);
  const reason = SR.problemsReason(many);
  const out = lines(reason);
  assert.ok(reason.length <= SR.PROBLEM_LIST_CHARS + SR.MORE_PROBLEMS(60).length + 1, `${reason.length}`);
  assert.equal(out.at(-1), SR.MORE_PROBLEMS(60 - (out.length - 1)));
  assert.equal(out[0], `synthesis_findings_invalid: ${many[0]}`, "the first problem is not the first line");
  assert.equal(SR.problemsReason([many[0]]), `synthesis_findings_invalid: ${many[0]}`, "a single problem does not read as it always did");
  // A problem past 300 characters is cut there, and the cut says so.
  const long = `finding_key_unknown:invented (${"x".repeat(400)})`;
  assert.equal(SR.problemsReason([long]), `synthesis_findings_invalid: ${long.slice(0, 300)}…`);
});

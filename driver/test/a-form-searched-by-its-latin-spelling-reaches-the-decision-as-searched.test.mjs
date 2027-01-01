// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FORM SEARCHED BY ITS LATIN SPELLING REACHES THE DECISION AS SEARCHED, ON A REGISTER THAT HOLDS NO NATIVE SCRIPT.
//
// The deciding step is told which forms the register search covered. On a register whose index holds no native script, a
// completed question that sent a form's verified Latin spelling asked that form, and the report's local names already
// read it so. The concern record's inputs now read it the same way, with the register's own script index; on a register
// that holds the native script, the Latin spelling does not stand for the form. Every mark, form and spelling is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readConcernInputs } from "../concern-record-run.mjs";
import { paths } from "../run-record.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

function seed(t) {
  const runDir = mkdtempSync(join(tmpdir(), "latin-form-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  mkdirSync(driverDir(runDir), { recursive: true });
  writeFileSync(join(runDir, "variant-manifest.json"), JSON.stringify({ mark: "VALEMORN", dominant_element: "VALEMORN", variants: [
    { value: "VALEMORN", category: "core" }, { value: "瓦摩", category: "transliteration", romanization: "WA MO" }] }));
  writeFileSync(driverDir(runDir, "register-plan.json"), JSON.stringify({ entries: [
    { qid: "q-core", axis: "primary-sweep", predicate: "exact", term: "VALEMORN" },
    { qid: "q-latin", axis: "primary-sweep", predicate: "exact", term: "WA MO" }] }));
  writeFileSync(driverDir(runDir, "plan-execution.json"), JSON.stringify({ executed: [
    { qid: "q-core", state: "enumerated", total_hits: 2 }, { qid: "q-latin", state: "enumerated", total_hits: 0 }], deferred: [], awaiting: [] }));
  return paths(runDir);
}
const stateOf = (inputs, form) => inputs.forms.find((r) => r.form === form)?.state;

test("on a register that holds no native script, the form whose Latin spelling was searched is searched", (t) => {
  const P = seed(t);
  const row = readConcernInputs(P, { register: "clarivate" }).forms.find((r) => r.form === "瓦摩");
  assert.equal(row.state, "searched-negative");
  assert.match(row.why, /of its Latin spelling/, "a search of the Latin spelling reads as a search in the form's own script");
  assert.match(row.why, /this register indexes marks in other scripts by their Latin spelling/, "the reason states what the register's index holds");
});

test("on a register that holds the native script, the Latin spelling does not stand for the form", (t) => {
  const P = seed(t);
  assert.notEqual(stateOf(readConcernInputs(P, { register: "corsearch" }), "瓦摩"), "searched-negative");
  assert.equal(stateOf(readConcernInputs(P, { register: "corsearch" }), "VALEMORN"), "searched-found");
});

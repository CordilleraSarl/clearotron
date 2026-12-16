// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented runs, copied into a sandbox as the single-stage experiment copies them; no model, no network
//
// A SANDBOXED RATING EXPERIMENT CARRIES THE RUN'S FROZEN FRAMEWORK METHOD, SO THE REAL RECORD TOOL ACCEPTS THE INPUTS
// THE WRITER IS TOLD TO RECORD.
//
// The writer's message dictates a framework's inputs where the run froze a method, and the record tool requires or
// refuses them by reading `_driver/framework-method.json` from the run it records into. The single-stage experiment
// copies into its sandbox only what the writer's context declares, so before this the method stayed behind: the arm
// was told to record the inputs and the tool, reading the sandbox, refused them (finding_inputs_forbidden). Each arm
// here builds the sandbox through the experiment's own manifest and copy, then records an invented finding through
// the real tool. An order whose framework states no method is covered too.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { parseFrameworkManifest } from "../framework.mjs";
import { parseFrameworkMethod, freezeFrameworkMethod, readFrozenMethod, methodDictation, FROZEN_METHOD_FILE } from "../framework-method.mjs";
import { STAGES, paths } from "../stages.mjs";
import { sandboxManifest, sandboxGaps, copySandbox } from "../stage-context.mjs";
import { recordSynthesis } from "../synthesis-record.mjs";
import { synthesisFindings } from "./mock-stage-fixtures.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const temp = (prefix) => { const d = mkdtempSync(join(tmpdir(), prefix)); MADE.push(d); return d; };

const MANIFEST = parseFrameworkManifest({
  schema_version: 1, framework_key: "harbour-test", title: "Invented test framework", source_deck: "none", entity_label: "the company",
  bands: [{ label: "High", tone: "high" }, { label: "Medium", tone: "medium" }, { label: "Low", tone: "low" }],
  structure: { kind: "matrix", axes: ["Claim Grade", "Conflict Kind"] },
});
const METHOD = parseFrameworkMethod({
  schema_version: 1, framework_key: "harbour-test",
  inputs: [{ label: "Claim Grade", values: ["P", "Q", "R"], ordered: true }, { label: "Conflict Kind", values: ["Orchard", "Harbour"], show_label: false }],
  table: [
    { band: "High", when: { "Claim Grade": ["R"] } },
    { band: "Medium", when: { "Claim Grade": ["Q"] } },
    { band: "Low", when: { "Claim Grade": ["P"] } },
  ],
}, MANIFEST);
const NARRATIVE = {
  spine: "Dominant-element analysis. The shared element carries both marks, and a register would weigh it first. "
    + "The conflicting registration covers the same distinctive element in the filed class, and the goods overlap.",
  verdict: "The identical registration in the searched class drives the read, and the position is adverse on the current filing.",
  coverage: { read: "The instructed registers were enumerated to completeness on the named band." },
};

/** A canonical run as attach leaves it: the frozen framework, and the frozen method where the framework states one. */
function canonicalRun({ method }) {
  const dir = temp("method-canonical-");
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(driverDir(dir, "framework.json"), JSON.stringify(MANIFEST, null, 2));
  if (method) freezeFrameworkMethod(driverDir(dir, FROZEN_METHOD_FILE), method);
  return dir;
}

/** The writer's sandbox, built through the experiment's own manifest and copy, as `--experiment synthesis` builds it. */
function writerSandbox(canonical) {
  const manifest = sandboxManifest("synthesis", paths(canonical), { dispatchTrigger: "fresh" });
  const shadow = temp("method-sandbox-");
  copySandbox(manifest, canonical, shadow);
  return { manifest, shadow, gaps: sandboxGaps(manifest, canonical, shadow) };
}

const findingsDoc = (dir, over = {}) => { const doc = JSON.parse(synthesisFindings(dir)); Object.assign(doc.findings[0], over); return doc; };

test("a run whose framework has a method: the sandbox holds the frozen method, and the real tool records the inputs the writer is told to", () => {
  const canonical = canonicalRun({ method: METHOD });
  const { manifest, shadow, gaps } = writerSandbox(canonical);
  assert.ok(manifest.some((e) => e.path === driverDir(canonical, FROZEN_METHOD_FILE)), "the writer's sandbox manifest leaves the frozen method out");
  assert.deepEqual(gaps, [], "the sandbox is missing something the canonical run holds");
  assert.ok(existsSync(driverDir(shadow, FROZEN_METHOD_FILE)));
  assert.deepEqual(readFrozenMethod(driverDir(shadow, FROZEN_METHOD_FILE), MANIFEST).method, readFrozenMethod(driverDir(canonical, FROZEN_METHOD_FILE), MANIFEST).method);

  // What the writer is told: the inputs, in the framework's labels.
  const message = STAGES.synthesis.message({ paths: paths(shadow), job: {}, profile: null, framework: MANIFEST, frameworkMethod: METHOD });
  assert.ok(message.includes(methodDictation(METHOD)));

  // What the real tool does with them, in the sandbox: recorded, never refused as forbidden.
  const r = recordSynthesis(shadow, { findings: findingsDoc(shadow, { inputs: { "Claim Grade": "Q", "Conflict Kind": "Harbour" }, band: "Medium" }), narrative: NARRATIVE });
  assert.doesNotMatch(String(r.refused ?? ""), /finding_inputs_forbidden/, "the tool in the sandbox forbids the inputs the message dictates");
  assert.ok(r.written, `recorded: ${r.refused ?? ""}`);
  assert.deepEqual(JSON.parse(readFileSync(join(shadow, "findings.json"), "utf8")).findings[0].inputs, { "Claim Grade": "Q", "Conflict Kind": "Harbour" });
  // And the tool still requires them there, as it does on the run.
  assert.match(String(recordSynthesis(shadow, { findings: findingsDoc(shadow), narrative: NARRATIVE }).refused ?? ""), /finding_inputs_missing:1/);
});

test("a run whose framework states no method: nothing is missing from the sandbox, a finding records as before, and inputs are refused", () => {
  const canonical = canonicalRun({ method: null });
  const { shadow, gaps } = writerSandbox(canonical);
  assert.deepEqual(gaps, []);
  assert.equal(existsSync(driverDir(shadow, FROZEN_METHOD_FILE)), false);
  const message = STAGES.synthesis.message({ paths: paths(shadow), job: {}, profile: null, framework: MANIFEST });
  assert.ok(!message.includes("rates through its inputs"), "a framework with no method dictates no inputs");
  const r = recordSynthesis(shadow, { findings: findingsDoc(shadow), narrative: NARRATIVE });
  assert.ok(r.written, `recorded: ${r.refused ?? ""}`);
  assert.match(String(recordSynthesis(shadow, { findings: findingsDoc(shadow, { inputs: { "Claim Grade": "R" } }), narrative: NARRATIVE }).refused ?? ""),
    /finding_inputs_forbidden:1/);
});

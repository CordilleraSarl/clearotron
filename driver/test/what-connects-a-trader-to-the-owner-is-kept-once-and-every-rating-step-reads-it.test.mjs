// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// What connects a trader to the registered owner, and the dispute type, are kept once: in the base reasoning manual's
// section on the dispute type. Every step that rates or reviews a rating, on both levels, is told to read that manual in its
// own message, so removing the copies takes no sentence from any step. The phase-2 manual's Step 3.5 keeps its copy until
// that manual's retirement is decided. Read from the manuals and the composed messages; no model is involved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FIRM_WIDE_SENTENCES } from "./ruled-sentences-firm-wide-reasoning.mjs";
import { STAGES, paths, USE_CHECK_ANSWERS_HELD } from "../stages.mjs";
import { KO_STAGES, koPaths } from "../stages-knockout.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const manual = (rel) => readFileSync(join(DRIVER, "skills", rel), "utf8");
const BASE = "skills/clearance-search/firm-wide-reasoning.md";
const CONNECTION = FIRM_WIDE_SENTENCES.rateEachInputOnTheRecord;
const TYPE = FIRM_WIDE_SENTENCES.disputeTypeOnTheRecordForEveryFramework;

test("the base manual's dispute-type section opens with what counts as a connection, then the dispute type, word for word", () => {
  const base = manual("clearance-search/firm-wide-reasoning.md");
  assert.ok(base.includes(`### The dispute type, where the framework rates one\n\n${CONNECTION}\n\n${TYPE}\n`));
});

test("no step's own manual or message carries a copy", () => {
  for (const rel of ["narrative-refutation/SKILL.md", "knockout-assess/SKILL.md"]) {
    const text = manual(rel);
    assert.ok(!text.includes("Rate each input on what the record indicates."), `${rel} still carries the connection sentences`);
    assert.ok(!text.includes("An unconfirmed connection is enough for the type."), `${rel} still carries the dispute type`);
  }
  assert.ok(!USE_CHECK_ANSWERS_HELD.includes("Rate each input on what the record indicates."), "the writer's use-check line still carries them");
  // The phase-2 manual is read by no step; its copy stays until its retirement is decided.
  assert.ok(manual("clearance-search/phase2-execution.md").includes(CONNECTION));
});

test("every step that rates or reviews a rating, on both levels, is told to read the base manual in its own message", () => {
  const P = paths("/RUN");
  const said = (m) => /First, read and follow exactly: [^\n]*skills\/clearance-search\/firm-wide-reasoning\.md/.test(String(m));
  assert.ok(STAGES.synthesis.skillReads.includes(BASE), "the clearance writer");
  assert.ok(said(STAGES["narrative-refutation"].message({ paths: P, job: {}, intakeAsks: [], registerOnly: false, profileSelection: null })), "the clearance review");
  const K = koPaths("/RUN");
  assert.ok(said(KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: "Velkoran" }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "" })), "the Knockout's rating");
  assert.ok(said(KO_STAGES["knockout-review"].message({ K })), "the Knockout's review");
  // The correction re-rates a finding's inputs; it reads the base manual and still not the rating manual.
  for (const frameworkPath of [null, "/RUN/framework.md"]) {
    const correct = String(KO_STAGES["knockout-correct"].message({ K, chunkNo: 0, frameworkPath }));
    assert.ok(said(correct), `the Knockout's correction${frameworkPath ? ", with a framework" : ""}`);
    assert.ok(!correct.includes("skills/knockout-assess/SKILL.md"), "the correction was handed the rating manual");
  }
  assert.deepEqual(KO_STAGES["knockout-correct"].skillReads, [BASE]);
});

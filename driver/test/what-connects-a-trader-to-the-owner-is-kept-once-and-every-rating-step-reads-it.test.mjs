// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// What connects a trader to the registered owner, and the dispute type, are kept once: in the base reasoning manual's
// section on the dispute type. Every step that rates or reviews a rating, on both levels, is told to read that manual in its
// own message, and the Knockout's correction is handed that section whole, so removing the copies takes no sentence from any
// step. The phase-2 manual's Step 3.5 keeps its copy until that manual's retirement is decided. Read from the manuals and the
// composed messages; no model is involved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FIRM_WIDE_SENTENCES } from "./ruled-sentences-firm-wide-reasoning.mjs";
import { STAGES, paths, USE_CHECK_ANSWERS_HELD } from "../stages.mjs";
import { KO_STAGES, koPaths, disputeTypeExcerptOf, BASE_REASONING_MANUAL, DISPUTE_TYPE_HEADING } from "../stages-knockout.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const manual = (rel) => readFileSync(join(DRIVER, "skills", rel), "utf8");
const BASE = "skills/clearance-search/firm-wide-reasoning.md";
const CONNECTION = FIRM_WIDE_SENTENCES.rateEachInputOnTheRecord;
const TYPE = FIRM_WIDE_SENTENCES.disputeTypeOnTheRecordForEveryFramework;
// Each sentence on its own, so a copy of any one of them is found.
const sentencesOf = (t) => t.split(/(?<=\.)\s+/).filter(Boolean);
const MOVED = [...sentencesOf(CONNECTION), ...sentencesOf(TYPE)];
const said = (m) => /First, read and follow exactly: [^\n]*skills\/clearance-search\/firm-wide-reasoning\.md/.test(String(m));

test("the base manual's dispute-type section opens with what counts as a connection, then the dispute type, word for word", () => {
  const base = manual("clearance-search/firm-wide-reasoning.md");
  assert.ok(base.includes(`### The dispute type, where the framework rates one\n\n${CONNECTION}\n\n${TYPE}\n`));
});

test("no step's own manual or message carries a copy", () => {
  assert.equal(MOVED.length, 11, "the four connection sentences and the seven full stops on the dispute type");
  for (const [where, text] of [["narrative-refutation/SKILL.md", manual("narrative-refutation/SKILL.md")],
    ["knockout-assess/SKILL.md", manual("knockout-assess/SKILL.md")], ["the writer's use-check line", USE_CHECK_ANSWERS_HELD]]) {
    assert.deepEqual(MOVED.filter((x) => text.includes(x)), [], `${where} still carries a copy`);
  }
  // The phase-2 manual is read by no step; its copy stays until its retirement is decided.
  assert.ok(manual("clearance-search/phase2-execution.md").includes(CONNECTION));
});

test("every step that rates or reviews a rating, on both levels, is told to read the base manual in its own message", () => {
  const P = paths("/RUN");
  assert.ok(STAGES.synthesis.skillReads.includes(BASE), "the clearance writer");
  assert.ok(said(STAGES["narrative-refutation"].message({ paths: P, job: {}, intakeAsks: [], registerOnly: false, profileSelection: null })), "the clearance review");
  const K = koPaths("/RUN");
  assert.ok(said(KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: "Velkoran" }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "" })), "the Knockout's rating");
  assert.ok(said(KO_STAGES["knockout-review"].message({ K })), "the Knockout's review");
});

test("the Knockout's correction is handed the dispute-type section whole, the whole manual only where its heading is missing, and never the rating manual", () => {
  const K = koPaths("/RUN");
  const base = manual("clearance-search/firm-wide-reasoning.md");
  assert.equal(BASE_REASONING_MANUAL, BASE);
  const section = disputeTypeExcerptOf(base);
  // The section whole: its heading, what counts as a connection and the dispute type, and nothing from the next section.
  assert.ok(section.includes(`${DISPUTE_TYPE_HEADING}\n\n${CONNECTION}\n\n${TYPE}\n=== END MANUAL EXCERPT ===`), section);
  assert.equal((section.match(/^#{1,3} /gm) ?? []).length, 1, "the excerpt runs into the next section");
  // A manual whose section has lost its heading gives no excerpt, and the correction reads the whole manual.
  assert.ok(base.includes(DISPUTE_TYPE_HEADING), "the cut looks for a heading the manual does not have");
  assert.equal(disputeTypeExcerptOf(base.replace(DISPUTE_TYPE_HEADING, "### Another heading")), null);
  for (const frameworkPath of [null, "/RUN/framework.md"]) {
    const handed = String(KO_STAGES["knockout-correct"].message({ K, chunkNo: 0, frameworkPath, disputeTypeExcerpt: section }));
    assert.ok(handed.includes(section), `the section is not in the correction's message${frameworkPath ? ", with a framework" : ""}`);
    assert.ok(!said(handed), "the correction handed the section is also told to read the whole manual");
    assert.ok(!/First, read and follow exactly: \./.test(handed), "an empty reading line");
    const fallback = String(KO_STAGES["knockout-correct"].message({ K, chunkNo: 0, frameworkPath, disputeTypeExcerpt: null }));
    assert.ok(said(fallback), `without the section the correction is not told to read the manual${frameworkPath ? ", with a framework" : ""}`);
    for (const m of [handed, fallback]) assert.ok(!m.includes("skills/knockout-assess/SKILL.md"), "the correction was handed the rating manual");
  }
  assert.deepEqual(KO_STAGES["knockout-correct"].skillReads, [BASE], "declared: the base manual, whose section the message carries and names, and not the rating manual");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the Knockout rating manual's partner-right rule, its dispatch, and the finding's basis on the page and in the data
//
// A KNOCKOUT FINDING HELD BY THE CLIENT'S PARTNER STATES ITS CONDITION IN ITS BASIS.
//
// A clearance now treats an apparent partner's open authority as a condition on the conflict, never as coexistence with
// it. A Knockout rated a partner-held right like any other holder's. The Knockout's rating manual now has a rule for it,
// held word for word in ruled-sentences-knockout-assess.mjs (`partnerRightInTheFindingsBasis`): the rater states the
// condition in the finding's existing `basis`. No field is added and no model call: the rule rides the basis the page
// already prints.
//
// These arms hold the three links a reader depends on. The manual carries the rule word for word. The rating step is
// sent to that manual. A finding whose basis states the condition is accepted as it stands and reaches the page's
// "Why this band" fold and the report data. That both engines' rating steps are sent to the manual is held in
// a-knockout-records-its-plain-language-counts-by-group-and-field.test.mjs, which drives the Knockout on both.
// Every name is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrameworkManifest } from "../framework.mjs";
import { validateKnockoutFinding } from "../findings-model.mjs";
import { KO_STAGES, koPaths } from "../stages-knockout.mjs";
import { renderKnockoutHtml } from "../publish/render-knockout.mjs";
import { knockoutReportData } from "../publish/report-data.mjs";
import { ASSESS_SENTENCES } from "./ruled-sentences-knockout-assess.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const flat = (s) => String(s).replace(/\s+/g, " ");
const MANIFEST = parseFrameworkManifest({
  schema_version: 1, framework_key: "ridge-test", title: "Invented test framework", source_deck: "none", entity_label: "the company",
  bands: [{ label: "Severe", tone: "severe" }, { label: "Serious", tone: "high" }, { label: "Notable", tone: "medium" }, { label: "Slight", tone: "low" }],
  structure: { kind: "bands" },
});
const EVIDENCE = "https://store.example.test/tarnwick-tales";
// The fixture's own wording, never the manual's: a test that wrote the manual's sentence out would pass on a reworded manual.
const CONDITION = "so use of this title waits on the partner confirming the licence reaches it";
const BASIS = `Tarnwick Tales is published by Harrowgate Studios, the distribution partner of the client, for the same games; the `
  + `licence on file does not name this title, ${CONDITION}.`;
const FINDING = {
  ordinal: 1, name: "TARNWICK TALES", owner: "Harrowgate Studios Ltd", band: "Serious", type: "Active Business",
  net: "Harrowgate Studios sells Tarnwick Tales in the client's own store category.",
  evidence: [EVIDENCE], basis: BASIS,
};
const MARK = {
  name: "TARNWICK", rating: "Serious", classesDriving: [9, 41], classesSearched: [9, 41],
  basis: "A partner's live title for the same games shares the name.",
  factors: ["The partner's title is on sale for the same games.", "The agreement on file does not name this title."],
  counterFactors: ["The relationship may already cover the use."], mitigation: "", bullets: ["One honest evidence bullet."], purpleNotes: [],
  findings: [FINDING],
};
const DOC = { batch: { overall: "Serious", executiveSummary: "summary" }, marks: [MARK] };

test("the rating manual carries the partner-right rule, word for word", () => {
  const manual = flat(readFileSync(join(HERE, "..", "skills", "knockout-assess", "SKILL.md"), "utf8"));
  assert.ok(manual.includes(flat(ASSESS_SENTENCES.partnerRightInTheFindingsBasis)), "the manual lacks the approved sentence");
});

test("the rating step is sent to that manual", () => {
  const K = koPaths("/tmp/ko-partner-run", "ko-partner", "test");
  const told = KO_STAGES["knockout-assess"].message({ K, chunkNo: 0, chunkMarks: [{ name: "TARNWICK" }], chunkTotal: 1,
    framework: MANIFEST, probeNote: null, frameworkMethod: null });
  assert.match(told, /First, read and follow exactly: skills\/knockout-assess\/SKILL\.md/);
});

test("a finding whose basis states the partner condition is accepted as it stands, with no new field", () => {
  assert.doesNotThrow(() => validateKnockoutFinding({ ...FINDING }, 0, new Set(), { manifest: MANIFEST }));
  assert.throws(() => validateKnockoutFinding({ ...FINDING, partnerCondition: "open" }, 0, new Set(), { manifest: MANIFEST }),
    /knockout_finding_key_unknown/, "premise: the record takes no extra key, so the condition can only live in the basis");
});

test("the basis reaches the page's Why-this-band fold and the report data", () => {
  const html = renderKnockoutHtml(DOC, MANIFEST, { runId: "r1", overall: "Serious" });
  const fold = html.match(/<p class="ko-findbasis">([\s\S]*?)<\/p>/)?.[1] ?? "";
  assert.ok(flat(fold).includes(CONDITION), `the page does not print the basis: ${fold.slice(0, 200)}`);
  const data = knockoutReportData(DOC, MANIFEST, { runId: "r1", overall: "Serious" });
  const rows = JSON.stringify(data);
  assert.ok(rows.includes(CONDITION), "the report data drops the basis");
});

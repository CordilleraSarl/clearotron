// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHICH REGISTRATIONS ARE THE NAME IN ANOTHER FORM: labelled from the two strings and the run's variants manifest, each
// label naming its source; a near spelling and a further word are never labelled. Every name here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { formLabelOf, manifestForms, nameForms, CONJUNCTIONS } from "../name-forms.mjs";
import { prepareForm } from "../title-position.mjs";
import { NAME_FORMS_HEADING, nameFormsBlock, knockoutNameFormsBlock } from "../name-forms-block.mjs";

const NAME = "Velkoran Mirrowen";
const MANIFEST = { variants: [
  { category: "transliteration", value: "维尔科兰 米罗文", romanization: "Velkoran Mirrowen", rationale: "the name in Chinese characters" },
  { category: "transliteration", value: "维尔科兰", romanization: "Velkoran", rationale: "the first word alone" },
  { category: "exact-phrase", value: "Fjellvind Sky", rationale: "Norwegian translation of the whole name" },
  { category: "other", value: "Fjellvind", rationale: "Norwegian translation of the first word" },
  { category: "other", value: "Grauvald", rationale: "a Germanic-sounding coinage, not a translation" },
  { category: "plural-root", value: "mirrow" },
] };
const label = (mark, name = NAME, manifest = null) => formLabelOf(mark, prepareForm(name), manifestForms(manifest))?.label ?? null;

test("the issue's table: each shape against a two-word name gets its label, or none", () => {
  assert.equal(label("Velkoran Mirrowens"), "plural", "the same name with one word in the plural");
  assert.equal(label("Velkoran & Mirrowen", "Velkoran and Mirrowen"), "conjunction", "'&' where the name has 'and'");
  assert.equal(label("Mirrowen Velkoran"), "reversed", "the two words reversed");
  assert.equal(label("维尔科兰 米罗文", NAME, MANIFEST), "script", "the name's native-script form, listed in the manifest");
  assert.equal(label("Velkoran Mirrowin"), null, "a one-letter respelling of a word is not labelled");
  assert.equal(label("Velkoran Mirrowen Sky"), null, "the name with one further word is not labelled");
});

test("each label names its source, the rule or the manifest entry", () => {
  const at = (mark, name = NAME, manifest = MANIFEST) => formLabelOf(mark, prepareForm(name), manifestForms(manifest));
  assert.match(at("VELKORAN-MIRROWEN").source, /folded/);
  assert.match(at("Velkoran Mirrowens").source, /regular plural ending \+s: "mirrowen" and "mirrowens"/);
  assert.equal(at("Velkoran Mirrowenor"), null, "a root plus an ending that is not a plural is a different word, manifest or not");
  assert.equal(at("Velkoran Mirrowe"), null, "another language's plural waits on design's rule: the manifest's root labels nothing");
  assert.match(at("维尔科兰 米罗文").source, /lists "维尔科兰 米罗文" as the name in another script, romanised "Velkoran Mirrowen"/);
  assert.match(at("Fjellvind Sky").source, /lists "Fjellvind Sky" as a translation of the whole name/);
});

test("the regular plural endings: -s, -es and a consonant's -y to -ies, either way round", () => {
  assert.equal(label("Velkoran Mirrowenes"), null, "+es only after s, x, z, ch or sh");
  assert.equal(label("Velkoran Mirrowen", "Velkoran Mirrowens"), "plural", "the singular where the name has the plural");
  assert.equal(label("Velkoran Berries", "Velkoran Berry"), "plural");
  assert.equal(label("Velkoran Keies", "Velkoran Key"), null, "a vowel's -y takes -s only");
  assert.equal(label("Velkoran Keys", "Velkoran Key"), "plural");
});

test("design's plural rule: three regular endings, whatever the language, and no ending from a manifest's root", () => {
  // Each pair is the name's second word against the mark's, the first word the same.
  for (const [nameWord, markWord, want] of [
    ["Mat", "Mates", null], ["Go", "Gos", null], ["Bus", "Buss", null], ["Box", "Boxs", null],
    ["Bus", "Buses", "plural"], ["Box", "Boxes", "plural"], ["Torch", "Torches", "plural"], ["Berry", "Berries", "plural"],
    ["Bay", "Baies", null], ["Lantern", "Lanterns", "plural"],
  ]) assert.equal(label(`Velkoran ${markWord}`, `Velkoran ${nameWord}`), want, `${nameWord} against ${markWord}`);
  const roots = { variants: ["star", "sun", "bell"].map((value) => ({ category: "plural-root", value, rationale: "shortest plural root of the element" })) };
  for (const [nameWord, markWord] of [["Star", "Start"], ["Sun", "Sunset"], ["Bell", "Belle"]]) {
    assert.equal(label(`Velkoran ${markWord}`, `Velkoran ${nameWord}`, roots), null, `a root plus a non-plural ending: ${nameWord} against ${markWord}`);
  }
  assert.equal(label("Velkoran Star", "Velkoran Stars", roots), "plural", "the regular ending still applies beside a root");
  assert.equal(label("Velkoran Bel", "Velkoran Bell", { variants: [{ category: "plural-root", value: "bel", rationale: "plural root" }] }), null,
    "a mark word equal to a listed root is not labelled: the root labels nothing by itself");
});

test("another language's plural is labelled where the manifest lists that exact form, with the entry as its source", () => {
  const listed = { variants: [{ category: "other", value: "Mirrowenen", rationale: "Dutch plural of the second word" },
    { category: "other", value: "Mirrowenar", rationale: "a coinage, not a plural" }] };
  const at = (mark) => formLabelOf(mark, prepareForm(NAME), manifestForms(listed));
  assert.equal(at("Velkoran Mirrowenen")?.label, "plural");
  assert.match(at("Velkoran Mirrowenen").source, /the variants manifest lists "Mirrowenen" as a plural form/);
  assert.equal(at("Velkoran Mirrowenar"), null, "a reason that says it is not a plural is not read as one");
  assert.equal(at("Velkoran Mirrowenin"), null, "an unlisted ending is a different word");
});

test("a translation is the name only where the manifest gives the whole name, or the name is one word", () => {
  assert.equal(label("Fjellvind", NAME, MANIFEST), null, "the manifest's translation of one word of a two-word name is not the name");
  assert.equal(label("Fjellvind", "Velkoran", MANIFEST), "translation", "for a one-word name, a listed translation is the name's");
  assert.equal(label("Grauvald", "Velkoran", MANIFEST), null, "a reason that says it is not a translation is not read as one");
});

test("a mark in another script the manifest does not list as the whole name stays unlabelled", () => {
  assert.equal(label("维尔科兰", NAME, MANIFEST), null, "the manifest romanises it as one word, not the name");
  assert.equal(label("米罗文 维尔科兰", NAME, MANIFEST), null, "a form the manifest does not list");
});

test("conjunctions come from a closed list; a word outside it is a different word", () => {
  assert.ok(CONJUNCTIONS.includes("&") && CONJUNCTIONS.includes("und"));
  assert.equal(label("Velkoran und Mirrowen", "Velkoran and Mirrowen"), "conjunction");
  assert.equal(label("Velkoran or Mirrowen", "Velkoran and Mirrowen"), null);
  assert.equal(label("Velkoran Y", "Velkoran E"), null, "a one-letter word last is a near spelling, not a conjunction");
  assert.equal(label("Y Velkoran", "E Velkoran"), null, "nor first");
  assert.equal(label("Velkoran y Mirrowen", "Velkoran e Mirrowen"), "conjunction", "between two words it is one");
});

test("nameForms lists only labelled records, per form of the title", () => {
  const records = [{ record_id: "/mark/xx/A1", mark_text: "Mirrowen Velkoran" }, { record_id: "/mark/xx/B2", mark_text: "Velkorin" }, { record_id: "/mark/xx/C3", mark_text: "Velkoran Mirrowen" }];
  const doc = nameForms(records, ["Velkoran Mirrowen / Mirrowen Velkoran"], null);
  assert.deepEqual(doc.forms, ["Velkoran Mirrowen", "Mirrowen Velkoran"]);
  assert.deepEqual(Object.keys(doc.records).sort(), ["/mark/xx/a1", "/mark/xx/c3"]);
  assert.equal(doc.records["/mark/xx/a1"].forms["Velkoran Mirrowen"].label, "reversed");
  assert.equal(doc.records["/mark/xx/a1"].forms["Mirrowen Velkoran"].label, "same");
  assert.equal(nameForms(records, [], null).state, "unknown");
});

test("the block lists labelled placed registrations under design's heading; no labels at all reads not computed", () => {
  const doc = nameForms([{ record_id: "/mark/xx/A1", mark_text: "Velkoran Mirrowens" }, { record_id: "/mark/xx/B2", mark_text: "Velkorin" }], [NAME], null);
  const rows = [{ mark: "VELKORAN MIRROWENS", owner: "Dunmere Ltd", records: ["/mark/xx/A1"] }, { mark: "VELKORIN", records: ["/mark/xx/B2"] }];
  const lines = nameFormsBlock(doc, rows).split("\n");
  assert.equal(lines[0], NAME_FORMS_HEADING);
  assert.equal(NAME_FORMS_HEADING, "Registrations that are the name in another form, computed from their mark text. A near spelling is not listed here: comparing it is yours.");
  assert.deepEqual(lines.slice(1), ['- "Velkoran Mirrowen": plural — /mark/xx/A1 "Velkoran Mirrowens", in the placement row "VELKORAN MIRROWENS" (Dunmere Ltd); regular plural ending +s: "mirrowen" and "mirrowens"']);
  assert.equal(nameFormsBlock(doc, [{ mark: "VELKORIN", records: ["/mark/xx/B2"] }]), "", "no labelled placed registration, no block");
  assert.equal(nameFormsBlock(null, rows), `${NAME_FORMS_HEADING}\n- not computed: the run holds no labels of the name's forms`);
});

test("the block reaches both levels: the clearance's writer and reviewer, and the Knockout's rating and review", async (t) => {
  const { DISPATCH_EXTRAS } = await import("../stage-context.mjs");
  const { composeDispatchExtra } = await import("../dispatch-extras.mjs");
  const { paths } = await import("../stages.mjs");
  const { deriveNameForms, nameFormsExtra } = await import("../name-forms-block.mjs");
  for (const [stage, id] of [["synthesis", "synthesis-name-forms"], ["narrative-refutation", "refute-name-forms"]]) {
    const x = DISPATCH_EXTRAS.find((e) => e.id === id);
    assert.equal(x?.stage, stage, `${id} is declared for ${stage}`);
    assert.deepEqual(x.reads(paths("/RUN")).map((r) => r.path).sort(), [paths("/RUN").nameForms, paths("/RUN").placementModel].sort());
  }
  const runDir = mkdtempSync(join(tmpdir(), "name-forms-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  const P = paths(runDir);
  mkdirSync(dirname(P.nameForms), { recursive: true });
  writeFileSync(P.variantManifestModel, JSON.stringify(MANIFEST));
  writeFileSync(P.placementModel, JSON.stringify({ schema_version: 1, placements: [{ mark: "维尔科兰 米罗文", records: ["/mark/xx/D4"] }] }));
  const ctx = { paths: P, job: { markName: NAME } };
  assert.equal(deriveNameForms(ctx, { enumerated: [{ record_id: "/mark/xx/D4", mark_text: "维尔科兰 米罗文" }] })?.state, "computed");
  const block = nameFormsExtra(ctx);
  assert.ok(block.startsWith(NAME_FORMS_HEADING) && block.includes('script — /mark/xx/D4 "维尔科兰 米罗文"'));
  for (const stage of ["synthesis", "narrative-refutation"]) assert.ok(composeDispatchExtra(stage, ctx).text.includes(block), `${stage}'s composed message carries the block`);

  const held = { marks: [{ name: NAME, records: [{ recordId: "/mark/xx/A1", mark: "Mirrowen Velkoran" }, { recordId: "/mark/xx/B2", mark: "Velkorin" }] }] };
  const ko = knockoutNameFormsBlock(held, null, [NAME]);
  assert.deepEqual(ko.split("\n").slice(1), ['- "Velkoran Mirrowen": reversed — /mark/xx/A1 "Mirrowen Velkoran"; the same words in another order']);
  assert.equal(knockoutNameFormsBlock(held, null, ["Dunmere"]), "");
  const { KO_STAGES, koPaths } = await import("../stages-knockout.mjs");
  const K = koPaths(runDir);
  const assess = KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: NAME }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "", nameFormsBlock: ko });
  assert.ok(assess.includes(ko), "the rating is handed the block");
  assert.ok(KO_STAGES["knockout-review"].message({ K, nameFormsBlock: ko }).includes(ko), "the review is handed the same block");
});

test("a saved run folder gives the same labels offline: the band, the title (or a status from before the kept order) and the manifest", async (t) => {
  const { nameFormsFromRun } = await import("../name-forms-block.mjs");
  const d = mkdtempSync(join(tmpdir(), "name-forms-run-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, "_driver")); mkdirSync(join(d, "register-units"));
  writeFileSync(join(d, "status.json"), JSON.stringify({ markName: NAME }));
  writeFileSync(join(d, "variant-manifest.json"), JSON.stringify(MANIFEST));
  writeFileSync(join(d, "register-units", "ko-velkoran-mirrowen-band.json"), JSON.stringify([
    { qid: "q", state: "enumerated", records: [{ record_id: "/mark/xx/A1", mark_text: "Mirrowen Velkoran" }, null, { record_id: "/mark/xx/D4", mark_text: "维尔科兰 米罗文" }] },
  ]));
  const fromBlocks = nameFormsFromRun(d);
  assert.deepEqual(Object.values(fromBlocks.records).map((r) => r.forms[NAME].label).sort(), ["reversed", "script"], "with no merged band, the enumerated blocks are read");
  writeFileSync(join(d, "register-named-band.json"), JSON.stringify({ enumerated: [{ record_id: "/mark/xx/B2", mark_text: "Velkoran Mirrowens" }], crowds: [] }));
  writeFileSync(join(d, "_driver", "accepted-order.json"), JSON.stringify({ order: { markName: NAME } }));
  assert.deepEqual(Object.values(nameFormsFromRun(d).records).map((r) => r.forms[NAME].label), ["plural"], "the merged band is the run's own");
});

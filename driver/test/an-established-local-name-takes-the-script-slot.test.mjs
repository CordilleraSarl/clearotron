// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ESTABLISHED LOCAL NAME TAKES THE SCRIPT SLOT, IN PLACE OF A PHONETIC RENDERING, NEVER BESIDE IT.
//
// The plan asks one form per market and script, and it took the variant list's first form in that script. A list that
// carried the name a market already uses for the product behind a phonetic rendering asked the rendering, which returned
// nothing, and set the established name aside as "this market already has its script question". The variants stage now
// flags such a form with `established_local_name`, and the slot goes to a flagged form first. Unflagged, the first form
// is asked as before: the phonetic option where nobody knows of an established name. The number of script questions
// does not change on any register. Every mark and form here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compileRegisterPlan } from "../register-plan.mjs";
import { PROVIDER_CAPABILITIES } from "../register-capabilities.mjs";
import { scriptQuestionsByMarket, SCRIPT_ALREADY_ASKED_REASON, SCRIPT_NOT_READ_REASON } from "../registration-scripts.mjs";
import { parseVariantManifestModel } from "../variant-manifest-model.mjs";
import { refuseUndeclared } from "../clearance-variants-record.mjs";

const PHONETIC = "维尔特里斯", ESTABLISHED = "星轨", KATAKANA = "ヴェルトリス", HANGUL = "벨트리스";
const variants = (flag) => [
  { value: "VELTRIS", category: "core" },
  { value: PHONETIC, category: "transliteration", romanization: "WEI ER TE LI SI" },
  { value: KATAKANA, category: "transliteration", romanization: "VERUTORISU" },
  { value: ESTABLISHED, category: "transliteration", romanization: "XING GUI", ...(flag ? { established_local_name: true } : {}) },
  { value: HANGUL, category: "transliteration", romanization: "BELTEURISEU" },
];
const manifestOf = (flag) => ({ schema_version: 1, mark: "VELTRIS", dominant_element: "VELTRIS",
  elements: [{ value: "VELTRIS", kind: "distinctive" }], variants: variants(flag), incumbent_classes: [], goods_words: ["software"] });
const scriptEntries = (id, flag, jurisdictions, frameMarkets) => compileRegisterPlan({ manifest: manifestOf(flag),
  job: { jobKey: "t", classes: ["9"], jurisdictions }, capabilities: PROVIDER_CAPABILITIES[id], frameMarkets })
  .entries.filter((e) => e.axis === "transliteration-numeric");
const SHAPES = [[["Global"], ["US", "CN"]], [["Global"], ["US", "EU", "CN", "JP"]], [["CN"], ["CN"]], [["CN", "JP", "KR"], null],
  [["JP"], ["JP"]], [["EU"], ["EU"]]];

test("a flagged form takes its script's slot in each market, and the first form is set aside in its place", () => {
  const values = [PHONETIC, KATAKANA, ESTABLISHED];
  const plain = scriptQuestionsByMarket(values, ["CN", "JP"]);
  assert.deepEqual(plain.asked.map((q) => q.value), [PHONETIC, KATAKANA], "unflagged, the first form no longer takes the slot");
  const flagged = scriptQuestionsByMarket(values, ["CN", "JP"], { established: [ESTABLISHED] });
  assert.deepEqual(flagged.asked.map((q) => q.value).sort(), [ESTABLISHED, KATAKANA].sort());
  assert.deepEqual(flagged.asked.find((q) => q.value === ESTABLISHED).markets, ["CN"], "the established name is not China's question");
  assert.deepEqual(flagged.setAside, [{ value: PHONETIC, reason: SCRIPT_ALREADY_ASKED_REASON }], "the rendering was not set aside in its place");
  assert.equal(flagged.asked.length, plain.asked.length, "the flag changed the number of questions");
});

test("a flagged form in a script no market on the list reads is still set aside as not read", () => {
  const r = scriptQuestionsByMarket([HANGUL, PHONETIC], ["CN"], { established: [HANGUL] });
  assert.deepEqual(r.asked.map((q) => q.value), [PHONETIC]);
  assert.deepEqual(r.setAside, [{ value: HANGUL, reason: SCRIPT_NOT_READ_REASON }]);
});

test("on every register and scope, the flag swaps the form asked and never adds a question", () => {
  for (const id of Object.keys(PROVIDER_CAPABILITIES)) for (const [j, f] of SHAPES) {
    const before = scriptEntries(id, false, j, f), after = scriptEntries(id, true, j, f);
    assert.equal(after.length, before.length, `${id} ${j} / frame ${f}: the flag changed the number of script questions`);
    if (before.some((e) => e.term === PHONETIC)) {
      assert.ok(after.some((e) => e.term === ESTABLISHED), `${id} ${j} / frame ${f}: the established name did not take the slot`);
      assert.ok(!after.some((e) => e.term === PHONETIC), `${id} ${j} / frame ${f}: the rendering was asked beside the established name`);
    }
  }
});

test("the established name is asked with its own romanisation, the form a register matches non-Latin filings by", () => {
  const e = scriptEntries("clarivate", true, ["Global"], ["US", "CN"]).find((x) => x.term === ESTABLISHED);
  assert.ok(e, "the established name was not compiled");
  assert.ok(e.regions.includes("CN"), "the established name was not put to China's offices");
  assert.ok(JSON.stringify(e.romanizedTerms ?? []).includes("XING GUI"), "the established name lost its romanisation");
});

test("the manifest keeps the flag only as true on a non-Latin row, and the recorder declares it", () => {
  const ok = parseVariantManifestModel(manifestOf(true));
  assert.equal(ok.variants.find((v) => v.value === ESTABLISHED).established_local_name, true);
  assert.equal("established_local_name" in ok.variants.find((v) => v.value === PHONETIC), false, "an unflagged row gained the flag");
  const withRow = (row) => ({ ...manifestOf(false), variants: [...variants(false), row] });
  assert.throws(() => parseVariantManifestModel(withRow({ value: "VELTRA", category: "phonetic", established_local_name: true })),
    /variantmodel_established_invalid:VELTRA/, "a flag on a Latin row was accepted");
  assert.throws(() => parseVariantManifestModel(withRow({ value: "星图", category: "transliteration", romanization: "XING TU", established_local_name: "yes" })),
    /variantmodel_established_invalid/, "a flag that is not true was accepted");
  assert.throws(() => parseVariantManifestModel(withRow({ value: "星图", category: "transliteration", romanization: "XING TU", established_local_name: false })),
    /variantmodel_established_invalid/, "a false flag was read as an answer");
  assert.doesNotThrow(() => refuseUndeclared({ variants: [{ value: ESTABLISHED, category: "transliteration", established_local_name: true }] }),
    "the recorder refuses the flag the manifest accepts");
});

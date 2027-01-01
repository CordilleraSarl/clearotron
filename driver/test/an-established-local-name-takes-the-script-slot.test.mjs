// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ESTABLISHED LOCAL NAME TAKES THE SCRIPT QUESTION, IN PLACE OF THE ORDINARY FORM, NEVER BESIDE IT.
//
// The plan asks one form per market and script, and it took the variant list's first form in that script. A list that
// carried the name a market already uses for the product behind a phonetic rendering asked the rendering, which returned
// nothing, and set the established name aside as "this market already has its script question". The variants stage now
// names, in `established_in`, the markets where the evidence supports a form as the established local name. A question
// asks that form only where those markets cover every market the question serves (design, 2026-12-04): several markets
// can share one script question, and a name evidenced for one of them is not evidence for the others. Where it covers
// only some, the ordinary form stays and the established form is set aside with its reason. The number of script
// questions never rises, on any register. Every mark and form here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compileRegisterPlan } from "../register-plan.mjs";
import { PROVIDER_CAPABILITIES } from "../register-capabilities.mjs";
import { scriptQuestionsByMarket, ESTABLISHED_WOULD_ADD_REASON, SCRIPT_ALREADY_ASKED_REASON, SCRIPT_NOT_READ_REASON } from "../registration-scripts.mjs";
import { parseVariantManifestModel } from "../variant-manifest-model.mjs";
import { refuseUndeclared } from "../clearance-variants-record.mjs";

const PHONETIC = "维尔特里斯", ESTABLISHED = "星轨", KATAKANA = "ヴェルトリス", HANGUL = "벨트리스";
const variants = (markets) => [
  { value: "VELTRIS", category: "core" },
  { value: PHONETIC, category: "transliteration", romanization: "WEI ER TE LI SI" },
  { value: KATAKANA, category: "transliteration", romanization: "VERUTORISU" },
  { value: ESTABLISHED, category: "transliteration", romanization: "XING GUI", ...(markets ? { established_in: markets } : {}) },
  { value: HANGUL, category: "transliteration", romanization: "BELTEURISEU" },
];
const manifestOf = (markets) => ({ schema_version: 1, mark: "VELTRIS", dominant_element: "VELTRIS",
  elements: [{ value: "VELTRIS", kind: "distinctive" }], variants: variants(markets), incumbent_classes: [], goods_words: ["software"] });
const planOf = (id, markets, jurisdictions, frameMarkets) => compileRegisterPlan({ manifest: manifestOf(markets),
  job: { jobKey: "t", classes: ["9"], jurisdictions }, capabilities: PROVIDER_CAPABILITIES[id], frameMarkets });
const scriptEntries = (...a) => planOf(...a).entries.filter((e) => e.axis === "transliteration-numeric");
const SHAPES = [[["Global"], ["US", "CN"]], [["Global"], ["US", "EU", "CN", "JP"]], [["CN"], ["CN"]], [["CN", "JP", "KR"], null],
  [["JP"], ["JP"]], [["EU"], ["EU"]]];

test("an established form covering every market of a question takes it, and the ordinary form is set aside", () => {
  const values = [PHONETIC, KATAKANA, ESTABLISHED];
  const plain = scriptQuestionsByMarket(values, ["CN", "JP"]);
  assert.deepEqual(plain.asked.map((q) => q.value), [PHONETIC, KATAKANA], "without evidence, the first form no longer takes the question");
  const est = scriptQuestionsByMarket(values, ["CN", "JP"], { established: new Map([[ESTABLISHED, ["CN"]]]) });
  assert.deepEqual(est.asked.map((q) => q.value).sort(), [ESTABLISHED, KATAKANA].sort());
  assert.deepEqual(est.asked.find((q) => q.value === ESTABLISHED).markets, ["CN"], "the established name is not China's question");
  assert.deepEqual(est.setAside, [{ value: PHONETIC, reason: SCRIPT_ALREADY_ASKED_REASON }], "the rendering was not set aside in its place");
  assert.equal(est.asked.length, plain.asked.length, "the established name changed the number of questions");
});

test("markets sharing one question: a name evidenced for some of them leaves the ordinary form and is set aside with its markets", () => {
  // China, Taiwan and Hong Kong share one Han question. A name evidenced for China alone would split it in two.
  const values = [PHONETIC, ESTABLISHED];
  const shared = ["CN", "TW", "HK"];
  const part = scriptQuestionsByMarket(values, shared, { established: new Map([[ESTABLISHED, ["CN"]]]) });
  assert.deepEqual(part.asked.map((q) => q.value), [PHONETIC], "the established name was asked beside, or instead of, the shared question");
  assert.deepEqual(part.asked[0].markets, shared);
  assert.deepEqual(part.setAside, [{ value: ESTABLISHED, reason: ESTABLISHED_WOULD_ADD_REASON, markets: ["CN"] }]);
  // Evidence for every market the question serves: the shared question asks the established name, still once.
  const all = scriptQuestionsByMarket(values, shared, { established: new Map([[ESTABLISHED, ["CN", "TW", "HK", "SG"]]]) });
  assert.deepEqual(all.asked.map((q) => q.value), [ESTABLISHED]);
  assert.deepEqual(all.asked[0].markets, shared);
  assert.equal(all.asked.length, part.asked.length, "a covering established name changed the count");
});

test("an established form in a script no market on the list reads is still set aside as not read", () => {
  const r = scriptQuestionsByMarket([HANGUL, PHONETIC], ["CN"], { established: new Map([[HANGUL, ["KR"]]]) });
  assert.deepEqual(r.asked.map((q) => q.value), [PHONETIC]);
  assert.deepEqual(r.setAside, [{ value: HANGUL, reason: SCRIPT_NOT_READ_REASON }]);
});

test("on every register and scope, the established name swaps the form asked and never adds a question", () => {
  for (const id of Object.keys(PROVIDER_CAPABILITIES)) for (const [j, f] of SHAPES) for (const markets of [["CN"], ["CN", "TW", "HK", "MO", "SG"]]) {
    const before = scriptEntries(id, null, j, f), after = scriptEntries(id, markets, j, f);
    assert.ok(after.length <= before.length, `${id} ${j} / frame ${f} / ${markets}: the established name added a script question`);
    assert.ok(!(after.some((e) => e.term === PHONETIC) && after.some((e) => e.term === ESTABLISHED)),
      `${id} ${j} / frame ${f} / ${markets}: the rendering and the established name were both asked`);
  }
  // China alone in scope: the established name takes China's question.
  assert.ok(scriptEntries("clarivate", ["CN"], ["CN"], ["CN"]).some((e) => e.term === ESTABLISHED), "the established name did not take China's question");
});

test("the established name is asked with its own romanisation, and a partial one goes with the question it cannot take", () => {
  const e = scriptEntries("clarivate", ["CN"], ["Global"], ["US", "CN"]).find((x) => x.term === ESTABLISHED);
  assert.ok(e, "the established name was not compiled");
  assert.ok(e.regions.includes("CN"), "the established name was not put to China's offices");
  assert.ok(JSON.stringify(e.romanizedTerms ?? []).includes("XING GUI"), "the established name lost its romanisation");
  const plan = planOf("clarivate", ["CN"], ["Global"], ["US", "CN", "TW"]);
  const shared = plan.entries.find((x) => x.term === PHONETIC);
  assert.deepEqual(shared.also, [{ term: ESTABLISHED, romanizedTerms: ["XING GUI", "XINGGUI"] }], "a name evidenced for only part of a shared question is not carried by it");
  // Where the register's request holds one form alone, it is still set aside, with the markets that evidence it.
  const narrow = compileRegisterPlan({ manifest: manifestOf(["CN"]), job: { jobKey: "t", classes: ["9"], jurisdictions: ["Global"] },
    capabilities: { ...PROVIDER_CAPABILITIES.corsearch, maxOrWidth: 1 }, frameMarkets: ["US", "CN", "TW"] });
  assert.deepEqual(narrow.scripts_set_aside.find((x) => x.term === ESTABLISHED), { term: ESTABLISHED, reason: ESTABLISHED_WOULD_ADD_REASON, markets: ["CN"] },
    "a name that could not go with the question is not recorded with its markets");
});

test("the manifest keeps the markets only on a non-Latin row, as two-letter codes, and the recorder declares them", () => {
  const ok = parseVariantManifestModel(manifestOf(["cn", "TW", "CN"]));
  assert.deepEqual(ok.variants.find((v) => v.value === ESTABLISHED).established_in, ["CN", "TW"]);
  assert.equal("established_in" in ok.variants.find((v) => v.value === PHONETIC), false, "a row with no evidence gained markets");
  const withRow = (row) => ({ ...manifestOf(null), variants: [...variants(null), row] });
  assert.throws(() => parseVariantManifestModel(withRow({ value: "VELTRA", category: "phonetic", established_in: ["CN"] })),
    /variantmodel_established_invalid:VELTRA/, "markets on a Latin row were accepted");
  for (const bad of [true, [], ["China"], "CN"])
    assert.throws(() => parseVariantManifestModel(withRow({ value: "星图", category: "transliteration", romanization: "XING TU", established_in: bad })),
      /variantmodel_established_invalid/, `established_in ${JSON.stringify(bad)} was accepted`);
  assert.doesNotThrow(() => refuseUndeclared({ variants: [{ value: ESTABLISHED, category: "transliteration", established_in: ["CN"] }] }),
    "the recorder refuses the field the manifest accepts");
});

test("an established form must be written in the script its question was asked in", () => {
  // Japan's question is asked in katakana. Its ordinary form mixes katakana and kanji, so it shares the Han script
  // with a kanji-only name; but a kanji-only name is not written in katakana and does not take Japan's question.
  const MIXED = "ヴェル星";
  const r = scriptQuestionsByMarket([MIXED, ESTABLISHED], ["JP"], { established: new Map([[ESTABLISHED, ["JP"]]]) });
  assert.deepEqual(r.asked.map((q) => q.value), [MIXED], "a kanji-only name took Japan's katakana question");
  assert.deepEqual(r.asked[0].keys, ["JP:katakana"]);
});

test("forms sharing one romanisation combine into one question on a register that searches by romanisation, and only there", () => {
  // The simplified form is evidenced for China, the traditional for Taiwan and Hong Kong; one romanisation.
  const TRAD = "星軌";
  const manifest = { ...manifestOf(null), variants: [
    { value: "VELTRIS", category: "core" },
    { value: PHONETIC, category: "transliteration", romanization: "WEI ER TE LI SI" },
    { value: ESTABLISHED, category: "transliteration", romanization: "XING GUI", established_in: ["CN"] },
    { value: TRAD, category: "transliteration", romanization: "Xing  Gui", established_in: ["TW", "HK"] }] };
  const plan = (id, m = manifest) => compileRegisterPlan({ manifest: m, job: { jobKey: "t", classes: ["9"], jurisdictions: ["Global"] },
    capabilities: PROVIDER_CAPABILITIES[id], frameMarkets: ["US", "CN", "TW", "HK"] });
  const han = (p) => p.entries.filter((e) => e.axis === "transliteration-numeric" && /[\u4e00-\u9fff]/.test(e.term));
  // A romanisation-only register sends both forms as XING GUI: one question, the established name, for all three markets.
  assert.equal(PROVIDER_CAPABILITIES.clarivate.nativeScriptIndex, false);
  const roman = han(plan("clarivate"));
  assert.deepEqual(roman.map((e) => e.term), [ESTABLISHED], "the romanisation register did not ask the established name once");
  assert.ok(["CN", "TW", "HK"].every((m) => roman[0].regions.includes(m)), "the combined question lost a market");
  assert.ok(JSON.stringify(roman[0].romanizedTerms).includes("XING GUI"), "the combined question lost its romanisation");
  // A register that indexes the characters keeps the ordinary shared form: one character form cannot stand in for the other.
  assert.equal(PROVIDER_CAPABILITIES.corsearch.nativeScriptIndex, true);
  const chars = plan("corsearch");
  assert.deepEqual(han(chars).map((e) => e.term), [PHONETIC], "a character register asked one character form for the other's markets");
  assert.deepEqual(han(chars)[0].also.map((f) => f.term).sort(), [ESTABLISHED, TRAD].sort(), "the two character forms do not go with the question neither can take");
  // Different romanisations are different questions on any register.
  const apart = { ...manifest, variants: manifest.variants.map((v) => (v.value === TRAD ? { ...v, romanization: "XING HE" } : v)) };
  assert.deepEqual(han(plan("clarivate", apart)).map((e) => e.term), [PHONETIC], "two different searches were combined");
  // Never a question more, on either register.
  const plain = { ...manifest, variants: manifest.variants.map(({ established_in: _e, ...v }) => v) };
  for (const id of ["clarivate", "corsearch"]) assert.equal(plan(id).entries.length, plan(id, plain).entries.length, `${id}: the count changed`);
});

test("the set-aside reason is design's wording", () => {
  assert.equal(ESTABLISHED_WOULD_ADD_REASON, "Local use is established in only part of the shared search area. Searching this form separately would add a question.");
});

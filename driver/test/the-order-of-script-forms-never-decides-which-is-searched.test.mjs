// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE ORDER OF THE SCRIPT FORMS NEVER DECIDES WHICH ONE IS SEARCHED, AND NO QUESTION IS ADDED.
//
// A market has one question per script its buyers read. The plan gave it to the first form the variants step listed in
// that script and set every other form aside, so a useful form was searched or not by its place in a list. A register
// takes several spellings in one request, so the question now carries the others with it. The form that takes the
// question is chosen as before, an established local name first, and it is still searched on its own whenever the wider
// answer cannot be read whole. Checked here on the compiled plan and on the requests each register's own code builds,
// with the network stubbed. Every mark and form is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const TMP = mkdtempSync(join(tmpdir(), "script-forms-"));
process.env.CLEAROTRON_REGISTER_CALL_LOG = join(TMP, "calls.jsonl");
process.env.CLEAROTRON_REGISTER_RECORD_LOG = join(TMP, "records.jsonl");
const { compileRegisterPlan, joinPlanToBands, parseRegisterPlan, planExactOrWidth, validatePlanFeasibility } = await import("../register-plan.mjs");
const { PROVIDER_CAPABILITIES } = await import("../register-capabilities.mjs");
const { SCRIPT_ALREADY_ASKED_REASON, SCRIPT_NOT_READ_REASON, SCRIPT_TOO_LONG_REASON } = await import("../registration-scripts.mjs");
const { localNamesNotSearched } = await import("../local-names-not-searched.mjs");
const { STAGES } = await import("../stages.mjs");
const { parseNamedBand, mergeNamedBands } = await import("../named-band.mjs");
const { buildBandShape } = await import("../band-shape.mjs");
const { driverDir } = await import("../../shared/driver-dir.mjs");
const { proposeSupplemental } = await import("../engine/mcp/supplemental.mjs");
const clarivate = await import("../../providers/clarivate/src/core.js");
const corsearch = await import("../../providers/corsearch/src/core.js");
const signa = await import("../../providers/signa/src/core.js");
const euipo = await import("../../providers/euipo/src/core.js");
test.after(() => rmSync(TMP, { recursive: true, force: true }));

const AXIS = "transliteration-numeric";
const T = (value, romanization, more = {}) => ({ value, category: "transliteration", romanization, ...more });
const HAN = [T("维尔特里斯", "WEI ER TE LI SI"), T("维特里", "WEI TE LI"), T("星轨", "XING GUI"), T("沃尔特", "WO ER TE")];
const KATAKANA = [T("ヴェルトリス", "VERUTORISU"), T("ベルトリス", "BERUTORISU")];
const CYRILLIC = [T("Вельтрис", "VELTRIS"), T("Велтрис", "VELTRIS"), T("Вэлтрис", "VELTRIS")];
const GREEK = [T("Βελτρις", "VELTRIS"), T("Βέλτρης", "VELTRIS")];
const HANGUL = [T("벨트리스", "BELTEURISEU")];
const manifestOf = (forms) => ({ schema_version: 1, mark: "VELTRIS", dominant_element: "VELTRIS", elements: [{ value: "VELTRIS", kind: "distinctive" }],
  variants: [{ value: "VELTRIS", category: "core" }, ...forms], incumbent_classes: [], goods_words: ["software"] });
const compile = (id, forms, frameMarkets, jurisdictions = ["Global"]) => compileRegisterPlan({ manifest: manifestOf(forms),
  job: { jobKey: "t", classes: ["9"], jurisdictions }, capabilities: PROVIDER_CAPABILITIES[id], frameMarkets });
const questions = (plan) => plan.entries.filter((e) => e.axis === AXIS);
const formsOf = (e) => [e.term, ...(e.also ?? []).map((f) => f.term)];
const carrying = Object.keys(PROVIDER_CAPABILITIES).filter((id) => typeof PROVIDER_CAPABILITIES[id].nativeScriptIndex === "boolean");

function* orders(list) {
  if (list.length < 2) { yield list; return; }
  for (let i = 0; i < list.length; i++) for (const rest of orders([...list.slice(0, i), ...list.slice(i + 1)])) yield [list[i], ...rest];
}
/** What a plan searches, whatever form leads: per question, its markets and every form in it. */
const searched = (plan) => questions(plan).map((e) => [[...e.regions].sort().join(), formsOf(e).sort().join()].join(" ")).sort();

// Many invented forms of one script, each with its reading: three syllables drawn from eight.
const SYLLABLES = [["维", "WEI"], ["尔", "ER"], ["特", "TE"], ["里", "LI"], ["斯", "SI"], ["洛", "LUO"], ["卡", "KA"], ["沃", "WO"]];
const many = (n) => {
  const out = [];
  for (const a of SYLLABLES) for (const b of SYLLABLES) for (const c of SYLLABLES)
    if (a !== b && b !== c && a !== c && out.length < n) out.push(T(a[0] + b[0] + c[0], `${a[1]} ${b[1]} ${c[1]}`));
  return out;
};

test("every order of the forms searches the same forms, in the same markets, with the same number of questions", () => {
  assert.ok(carrying.includes("clarivate") && carrying.includes("corsearch") && carrying.includes("signa"), `registers checked: ${carrying}`);
  for (const id of carrying) {
    const plain = compile(id, [HAN[0], KATAKANA[0], CYRILLIC[0], GREEK[0], HANGUL[0]], ["CN", "TW", "JP", "EU", "RU"]).entries.length;
    const seen = new Set(), aside = new Set();
    for (const han of orders(HAN)) for (const kana of orders(KATAKANA)) for (const greek of orders(GREEK)) {
      const plan = compile(id, [...han, HANGUL[0], ...kana, ...CYRILLIC, ...greek], ["CN", "TW", "JP", "EU", "RU"]);
      assert.equal(plan.entries.length, plain, `${id}: carrying the other forms changed the number of questions`);
      seen.add(JSON.stringify(searched(plan)));
      aside.add(JSON.stringify((plan.scripts_set_aside ?? []).map((s) => [s.term, s.reason]).sort()));
      parseRegisterPlan(plan);
      assert.deepEqual(validatePlanFeasibility(plan, { capabilities: PROVIDER_CAPABILITIES[id] }).filter((i) => i.severity === "unexecutable"), []);
    }
    assert.equal(seen.size, 1, `${id}: the order of the forms changed what is searched`);
    assert.equal(aside.size, 1, `${id}: the order of the forms changed what is set aside`);
    assert.deepEqual([...aside].map((x) => JSON.parse(x)), [[[HANGUL[0].value, SCRIPT_NOT_READ_REASON]]], `${id}: only the script no market reads is left out`);
  }
});

test("in a list of fifty, a form is searched from any place, and one request holds them all", () => {
  const forms = many(50), wanted = forms[12];
  for (const id of ["clarivate", "corsearch", "signa"]) for (const place of [0, 1, 12, 25, 48, 49]) {
    const others = forms.filter((f) => f !== wanted);
    const [q, ...rest] = questions(compile(id, [...others.slice(0, place), wanted, ...others.slice(place)], ["CN"]));
    assert.equal(rest.length, 0, `${id}: more than one question`);
    assert.ok(formsOf(q).includes(wanted.value), `${id}: the form in place ${place + 1} is not searched`);
    assert.equal(formsOf(q).length, 50, `${id}: a form was dropped`);
    assert.equal(q.term, place === 0 ? wanted.value : others[0].value, `${id}: the form that takes the question changed`);
  }
});

test("what one request cannot hold stays set aside with its reason, and the question goes out", () => {
  for (const id of ["corsearch", "signa"]) {
    const plan = compile(id, many(200), ["CN"]), [q] = questions(plan);
    assert.ok(formsOf(q).length > 50 && formsOf(q).length <= planExactOrWidth(PROVIDER_CAPABILITIES[id]), `${id}: ${formsOf(q).length} forms in one request`);
    assert.equal(formsOf(q).length + plan.scripts_set_aside.length, 200, `${id}: a form is neither searched nor set aside`);
    assert.ok(plan.scripts_set_aside.every((s) => s.reason === SCRIPT_ALREADY_ASKED_REASON));
  }
  const [q] = questions(compile("clarivate", many(300), ["CN"]));
  const spellings = new Set([...q.romanizedTerms, ...q.also.flatMap((f) => f.romanizedTerms)]);
  assert.ok(spellings.size <= PROVIDER_CAPABILITIES.clarivate.maxOrWidth, `clarivate: ${spellings.size} spellings in one request`);
});

test("an established local name still takes the question, and one established in part of its markets now goes with it", () => {
  const est = (markets) => HAN.map((f) => (f.value === "星轨" ? { ...f, established_in: markets } : f));
  for (const id of carrying) {
    const [whole] = questions(compile(id, est(["CN"]), ["CN"]));
    assert.equal(whole.term, "星轨", `${id}: the established name lost the question`);
    assert.deepEqual(formsOf(whole).sort(), HAN.map((f) => f.value).sort(), `${id}: the ordinary forms are no longer searched beside it`);
    const part = compile(id, est(["CN"]), ["CN", "TW", "HK"]), [q, ...rest] = questions(part);
    assert.equal(rest.length, 0, `${id}: a name established in part of the markets added a question`);
    assert.equal(q.term, HAN[0].value, `${id}: a name established in part of the markets took the whole question`);
    assert.equal(q.also[0].term, "星轨", `${id}: the established name does not come first among the forms carried`);
  }
});

test("a form is never sent to a question asked in another script", () => {
  for (const id of ["clarivate", "corsearch"]) {
    // Japan's question is asked in katakana: a kanji form is not one of its spellings, and stays set aside as before.
    const jp = compile(id, [...KATAKANA, HAN[0]], ["JP"]), [q] = questions(jp);
    assert.deepEqual(formsOf(q), KATAKANA.map((f) => f.value));
    assert.deepEqual(jp.scripts_set_aside, [{ term: HAN[0].value, reason: SCRIPT_ALREADY_ASKED_REASON }]);
    // A form mixing both goes where its script is asked.
    const mixed = T("ヴェル星", "VERU SEI");
    const both = questions(compile(id, [KATAKANA[0], HAN[0], mixed], ["CN", "JP"]));
    assert.deepEqual(both.map(formsOf), [[KATAKANA[0].value, mixed.value], [HAN[0].value, mixed.value]]);
    // EU's buyers read Greek and Cyrillic: two questions, and neither carries the other's forms.
    for (const e of questions(compile(id, [CYRILLIC[0], GREEK[0], CYRILLIC[1], GREEK[1]], ["EU"])))
      assert.equal(new Set(formsOf(e).map((f) => /\p{Script=Greek}/u.test(f))).size, 1, `${id}: ${formsOf(e)}`);
  }
});

test("a form the register cannot be asked takes the question only where no other form can", () => {
  const long = T("维尔特里斯洛卡沃安", "WEI ER TE LI SI LUO KA WO AN");   // nine words: past what this register reads as a mark
  const [q] = questions(compile("clarivate", [long, HAN[0], HAN[1]], ["CN"]));
  assert.equal(q.term, HAN[0].value, "a form that is refused before it is sent took the question");
  assert.deepEqual(formsOf(q), [HAN[0].value, HAN[1].value], "a form that is refused was put into the request, which would refuse them all");
  // The record says why each form was kept out, with its words and the register's most, on the row of that form alone.
  const longer = T("维尔特里斯洛卡沃安维", "WEI ER TE LI SI LUO KA WO AN WEI"), hangul = { ...HANGUL[0], romanization: long.romanization };
  assert.deepEqual(compile("clarivate", [long, HAN[0], longer, hangul], ["CN"]).scripts_set_aside, [{ term: hangul.value, reason: SCRIPT_NOT_READ_REASON },
    { term: long.value, reason: SCRIPT_TOO_LONG_REASON, words: 9, max_words: 8 }, { term: longer.value, reason: SCRIPT_TOO_LONG_REASON, words: 10, max_words: 8 }]
    .sort((a, b) => [long, longer, hangul].findIndex((f) => f.value === a.term) - [long, longer, hangul].findIndex((f) => f.value === b.term)));
  assert.equal(clarivate.CAPABILITIES.maxMarkWords, 8);
  assert.throws(() => clarivate.assertSingleMarkShape(long.romanization), /past the 8-word bound/, "the plan's limit is not the one the request is held to");
  // A name the research quotes later is still recorded as not searched when it was too long to ask.
  const kept = compile("clarivate", [HAN[0], long], ["CN"]);
  assert.deepEqual(localNamesNotSearched({ plan: kept, execution: { executed: [] }, manifest: manifestOf([HAN[0], long]), answers: [{ task: "x", text: `Sold as ${long.value}.` }], nativeScriptIndex: false }).map((n) => n.term), [long.value]);
  const [alone] = questions(compile("clarivate", [long], ["CN"]));
  assert.equal(alone.term, long.value, "with no other form, its refusal is no longer on the record");
  // The same form is an ordinary one on a register that takes the characters.
  assert.equal(questions(compile("corsearch", [long, HAN[0]], ["CN"]))[0].term, long.value);
});

test("the reading turn is shown every form a release would search, as this register searches it", () => {
  const lineOf = (id, forms, markets) => {
    const plan = compile(id, forms, markets), [q] = questions(plan);
    const message = STAGES["register-unit"].message({ paths: { registerBand: () => "band.json", registerPlan: "plan.json", variantManifest: "m", matterContext: "f" }, axis: AXIS,
      job: { jobKey: "t", classes: ["9"], jurisdictions: ["Global"] }, profile: {}, registerPlan: plan, register: id, capabilities: PROVIDER_CAPABILITIES[id] });
    return { q, plan, line: message.split("\n").find((l) => l.includes(`qid "${q.qid}"`)) };
  };
  const { q, line } = lineOf("clarivate", HAN, ["CN"]);
  assert.ok(line.includes(`exact ${JSON.stringify(q.term)} · searched here by its romanised form ${JSON.stringify(q.romanizedTerms)}`), line);
  assert.ok(line.includes(` · in the same call [${q.also.map((f) => `${JSON.stringify(f.term)} (searched here by its romanised form ${JSON.stringify(f.romanizedTerms)})`).join(", ")}]`), line);
  // The first form's spelling is a Latin question the plan already asks, and a carried form's is not: the line shows both.
  const mixed = lineOf("clarivate", [CYRILLIC[0], T("Велтрикс", "VELTRIKS")], ["RU"]);
  const latin = mixed.plan.entries.find((e) => e.term === "VELTRIS" && e.predicate === "exact");
  assert.ok(mixed.line.includes(`["VELTRIS"]; the Latin question qid "${latin.qid}" asks exact "VELTRIS"`), mixed.line);
  assert.ok(mixed.line.includes(` · in the same call ["Велтрикс" (searched here by its romanised form ["VELTRIKS"])]`), mixed.line);
  // And the other way round: a carried form that repeats a Latin question says so of itself.
  const carried = lineOf("clarivate", [T("Велтрикс", "VELTRIKS"), CYRILLIC[0]], ["RU"]);
  assert.match(carried.line, /in the same call \["Вельтрис" \(searched here by its romanised form \["VELTRIS"\]; the Latin question qid "[^"]+" asks /);
  // A register that takes the characters is shown them as they are sent.
  const chars = lineOf("corsearch", HAN, ["CN"]);
  assert.ok(chars.line.includes(` · in the same call [${HAN.slice(1).map((f) => JSON.stringify(f.value)).join(", ")}]`), chars.line);
});

// ── THE REQUESTS ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Runs one plan's script question through a register's own executor. `answer(url, body)` stands in for the register. */
async function ask(core, auth, plan, answer, { band = [] } = {}) {
  const run = mkdtempSync(join(TMP, "run-"));
  const planPath = join(run, "register-plan.json"), outPath = join(run, "band.json");
  writeFileSync(planPath, JSON.stringify({ ...plan, entries: questions(plan).map(({ when: _w, ...e }) => e) }));
  if (band.length) writeFileSync(outPath, JSON.stringify(band));
  const real = globalThis.fetch, sent = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url)), body = typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : null;
    sent.push({ path: u.pathname, url: u, body });
    const a = answer(u, body);
    return new Response(JSON.stringify(a.body ?? a), { status: a.status ?? 200, headers: { "content-type": "application/json" } });
  };
  try {
    const r = await core.doExecutePlan(...auth, { plan_path: planPath, axis: AXIS, output_path: outPath }, { kind: "execute_plan", sessionKey: `s-${run}` });
    return { reply: JSON.parse(r.text), blocks: JSON.parse(readFileSync(outPath, "utf8")), sent };
  } finally { globalThis.fetch = real; }
}
const CLARIVATE = ["k", "https://register.example.test"];
const markField = (body) => body.searchFields.find((f) => /MARK/.test(f.name));
const spellingsIn = (body) => markField(body).value.split(" OR ");
/** A register that holds `perSpelling` records for each spelling it is asked, all in the first office asked. */
const register = (perSpelling) => (u, body) => {
  if (u.pathname.endsWith("/text")) return { trademarks: (body.ids ?? body.guids ?? []).map((id) => ({ guid: id })) };
  const n = spellingsIn(body).reduce((sum, s) => sum + perSpelling(s), 0), office = body.registrationOfficeCodes[0];
  return u.pathname.endsWith("/count") ? { counts: { [office]: n } } : { ids: n ? { [office]: Array.from({ length: n }, (_, i) => `g${i}`) } : {} };
};

test("on a register that searches by romanisation, one count and one search carry every form's spellings", async () => {
  const plan = compile("clarivate", HAN, ["CN"]);
  const { blocks: [b], sent } = await ask(clarivate, CLARIVATE, plan, register(() => 0));
  assert.deepEqual(sent.map((s) => s.path), ["/count", "/search"], "the question costs more requests than a single form's did");
  assert.deepEqual(sent[0].body, sent[1].body, "the count and the search asked different things");
  assert.deepEqual(spellingsIn(sent[1].body).sort(), HAN.flatMap((f) => [`*${f.romanization.replaceAll(" ", " ADJ ")}*`, `*${f.romanization.replaceAll(" ", "")}*`]).sort());
  // Asked alone, before it carried any other form: the same field, offices, classes and match, one spelling pair.
  const alone = await ask(clarivate, CLARIVATE, compile("clarivate", [HAN[0]], ["CN"]), register(() => 0));
  const shape = (body) => ({ ...body, searchFields: body.searchFields.map((f) => (/MARK/.test(f.name) ? { ...f, value: "" } : f)) });
  assert.deepEqual(shape(sent[1].body), shape(alone.sent[1].body), "something besides the spellings changed");
  assert.ok(spellingsIn(alone.sent[1].body).every((s) => spellingsIn(sent[1].body).includes(s)), "the form asked before is no longer in the request");
  assert.equal(b.state, "enumerated");
  assert.deepEqual(b.also_asked, HAN.slice(1).map((f) => f.value));
  for (const f of HAN) assert.ok(b.query.includes(f.value), `the block's own question does not name ${f.value}`);
  assert.match(b.query, / \[cl 9\]$/);
  assert.equal("whole" in sent[1].body, false);
});

test("when the wider answer is too large to read, the first form is read as before for one more count, and the rest are named with their count", async () => {
  const plan = compile("clarivate", HAN, ["CN"]);
  const { reply, blocks: [b], sent } = await ask(clarivate, CLARIVATE, plan, register((s) => (/XING|WO/.test(s) ? 400 : 0)));
  assert.deepEqual(sent.map((s) => [s.path, spellingsIn(s.body).length]), [["/count", 8], ["/count", 2], ["/search", 2]], "a crowded question was counted spelling by spelling, or its first form was not read");
  assert.equal(b.state, "enumerated", "the search that was already made is lost");
  assert.equal(b.query, `exact ${HAN[0].value} [cl 9]`);
  assert.equal(b.also_asked, undefined, "forms that were not read are recorded as searched");
  assert.deepEqual([b.also_not_read.forms, b.also_not_read.total_hits], [HAN.slice(1).map((f) => f.value), 1600]);
  assert.deepEqual(reply.also_not_read, { [b.qid]: { forms: HAN.slice(1).map((f) => f.value), total_hits: 1600 } }, "the turn is not told what was left");
});

test("when the wider question is refused or fails, the first form is asked as before, and no count is claimed", async () => {
  const plan = compile("clarivate", HAN, ["CN"]);
  const { blocks: [b], sent } = await ask(clarivate, CLARIVATE, plan, (u, body) => (spellingsIn(body).length > 2
    ? { status: 400, body: { message: "too complex" } } : register(() => 0)(u, body)));
  assert.equal(b.state, "enumerated");
  assert.equal(b.error, undefined);
  assert.deepEqual(sent.map((s) => spellingsIn(s.body).length), [8, 2, 2]);
  assert.equal(b.also_not_read.total_hits, null, "a refused question was given a count");
  assert.match(b.also_not_read.reason, /too complex/);
});

const SIGNA_ANSWER = (n) => ({ object: "list", has_more: false, data: [], pagination: { cursor: null, total_count: n, total_count_approximate: false }, search_meta: {} });
const asked = {   // each register's core, its credentials, what one request asks, and an answer of `n` records to it
  clarivate: { core: clarivate, auth: CLARIVATE, of: (s) => spellingsIn(s.body), answer: (count) => (u, body) => {
    const n = count(spellingsIn(body)), office = body.registrationOfficeCodes[0];
    return u.pathname.endsWith("/count") ? { counts: { [office]: n } } : { ids: n ? { [office]: Array.from({ length: n }, (_, i) => `g${i}`) } : {} };
  } },
  corsearch: { core: corsearch, auth: ["session"], of: (s) => [...s.url.searchParams.get("query").matchAll(/=name:`([^`]+)`/g)].map((m) => m[1]),
    answer: (count) => (u) => { const n = count([...u.searchParams.get("query").matchAll(/=name:`([^`]+)`/g)]); return { totalHitCount: n, rows: [] }; } },
  signa: { core: signa, auth: [{ apiKey: "k", base: CLARIVATE[1] }], of: (s) => [s.body.q].flat(), answer: (count) => (_u, body) => SIGNA_ANSWER(count([body.q].flat())) },
};
const sentAs = (id, f) => (id === "clarivate" ? [`*${f.romanization.replaceAll(" ", " ADJ ")}*`, `*${f.romanization.replaceAll(" ", "")}*`] : [f.value]);

test("from every place in a list of fifty, the form's own spelling is in the request each register is sent; over the limit it is named as not read", async () => {
  const forms = many(50), wanted = forms[12], others = forms.filter((f) => f !== wanted);
  for (const [id, r] of Object.entries(asked)) for (let place = 0; place < 50; place++) {
    const order = [...others.slice(0, place), wanted, ...others.slice(place)], plan = compile(id, order, ["CN"]), at = `${id}, place ${place + 1}`;
    const small = await ask(r.core, r.auth, plan, r.answer(() => 0));
    assert.equal(small.sent.length, id === "clarivate" ? 2 : 1, `${at}: requests`);
    for (const s of small.sent) assert.ok(sentAs(id, wanted).every((x) => r.of(s).includes(x)), `${at}: the form's spelling is not in the ${s.path} request`);
    assert.ok([small.blocks[0].query, ...small.blocks[0].also_asked].join(" ").includes(wanted.value), `${at}: it is not recorded as asked`);
    // The same question on a register holding too many records for all the forms together, and none for one alone.
    const large = await ask(r.core, r.auth, plan, r.answer((spellings) => (spellings.length > 2 ? 601 : 0))), [b] = large.blocks;
    assert.equal(large.sent.length, id === "clarivate" ? 3 : 2, `${at}: requests when the answer is too large`);
    assert.ok(sentAs(id, wanted).every((x) => r.of(large.sent[0]).includes(x)), `${at}: the form was not counted with the rest`);
    assert.deepEqual(r.of(large.sent.at(-1)), sentAs(id, order[0]), `${at}: the first form was not asked on its own`);
    assert.deepEqual([b.state, b.also_asked, b.also_not_read.total_hits, b.also_not_read.forms.includes(wanted.value)], ["enumerated", undefined, 601, place > 0], `${at}: read only from the first place, and named as not read from every other`);
  }
});

test("forms counted and not read reach placement as a crowd is given: the count, the spellings, and not read", async () => {
  const shapeOf = (blocks) => buildBandShape(mergeNamedBands([parseNamedBand(JSON.stringify(blocks))]), { targets: ["VELTRIS"], inScopeClasses: ["9"] });
  const plan = compile("clarivate", HAN, ["CN"]);
  const large = await ask(clarivate, CLARIVATE, plan, asked.clarivate.answer((s) => (s.length > 2 ? 1600 : 0)));
  const { shape, md } = shapeOf(large.blocks);
  assert.equal(shape.crowds.length, 1);
  const [c] = shape.crowds, spelled = HAN.map((f) => `${f.value} (${f.romanization}, ${f.romanization.replaceAll(" ", "")})`).join(" OR ");
  assert.deepEqual([c.query, c.total_hits, c.fetched], [`exact ${spelled} [cl 9]`, 1600, 0]);
  assert.match(c.reason, /^counted and not read: 3 other form\(s\) of this script/);
  assert.match(md, /1,600 hit\(s\), 0 fetched\. counted and not read/);
  // Asked and answered: no crowd. Refused: never answered, with no figure.
  assert.deepEqual(shapeOf((await ask(clarivate, CLARIVATE, plan, asked.clarivate.answer(() => 0))).blocks).shape.crowds, []);
  const refused = shapeOf((await ask(clarivate, CLARIVATE, plan, (u, body) => (spellingsIn(body).length > 2 ? { status: 400, body: { message: "too complex" } } : asked.clarivate.answer(() => 0)(u, body)))).blocks);
  assert.deepEqual([refused.shape.crowds[0].total_hits, refused.shape.crowds[0].error], [null, true]);
  assert.match(refused.md, /NEVER ANSWERED/);
  // Where the first form is itself too many, both crowds are given.
  const both = shapeOf((await ask(clarivate, CLARIVATE, plan, asked.clarivate.answer((s) => (s.length > 2 ? 1600 : 700)))).blocks);
  assert.deepEqual(both.shape.crowds.map((x) => x.total_hits), [700, 1600]);
});

test("a question already answered with its forms is not sent again, and one that now carries other forms is", async () => {
  const plan = compile("clarivate", HAN, ["CN"]);
  const first = await ask(clarivate, CLARIVATE, plan, register(() => 0));
  const again = await ask(clarivate, CLARIVATE, plan, register(() => 0), { band: first.blocks });
  assert.equal(again.sent.length, 0, "a held answer was paid for twice");
  const more = await ask(clarivate, CLARIVATE, compile("clarivate", [...HAN, T("里斯沃", "LI SI WO")], ["CN"]), register(() => 0), { band: first.blocks });
  assert.equal(more.sent.length, 2, "an answer to fewer forms was taken for an answer to all of them");
});

test("the registers that take the characters are sent every form as itself, exactly, in one request", async () => {
  const sg = await ask(signa, [{ apiKey: "k", base: CLARIVATE[1] }], compile("signa", CYRILLIC, ["EU"]), () => ({ object: "list", has_more: false, data: [], pagination: { cursor: null, total_count: 0, total_count_approximate: false }, search_meta: {} }));
  assert.equal(sg.sent.length, 1);
  assert.deepEqual(sg.sent[0].body.q, CYRILLIC.map((f) => f.value));
  assert.deepEqual(sg.blocks[0].also_asked, CYRILLIC.slice(1).map((f) => f.value));

  const cs = await ask(corsearch, ["session"], compile("corsearch", many(50), ["CN"]), () => ({ totalHitCount: 0, rows: [] }));
  const names = [...cs.sent[0].url.searchParams.get("query").matchAll(/=name:`([^`]+)`/g)].map((m) => m[1]);
  assert.deepEqual(names, many(50).map((f) => f.value), "not every form went out as an exact name");
  assert.ok(cs.sent[0].url.href.length < 5000, `the request line is ${cs.sent[0].url.href.length} characters`);

  // The widest lists this register's plan can compile, in a script whose letters take six characters each in a URL.
  const letters = [..."абвгдежзиклмнопрстуф"], words = letters.flatMap((a) => letters.slice(0, 5).map((b) => `Вельтрисов${a}${b}`));
  const [q] = questions(compile("euipo", words.map((w) => T(w, "VELTRISOV")), ["EU"], ["EU"]));
  const rsql = euipo.buildRsql({ names: formsOf(q), match_mode: "exact", nice_classes: [9] });
  assert.ok(formsOf(q).length > 10 && encodeURIComponent(rsql).length < 5500, `${formsOf(q).length} forms, ${encodeURIComponent(rsql).length} characters`);
});

// ── WHAT THE RUN RECORDS ─────────────────────────────────────────────────────────────────────────────────────────────

test("a form carried and answered counts as searched; one carried and not read, or never released, does not", () => {
  const plan = compile("clarivate", HAN, ["CN"]), [q] = questions(plan), quoted = [{ task: "x", text: "Sold in China as 星轨." }];
  const receipt = (block) => joinPlanToBands({ ...plan, entries: [q] }, { [AXIS]: block ? [{ qid: q.qid, state: "enumerated", total_hits: 0, records: [], ...block }] : [] }, { released: new Set(block ? [q.qid] : []) });
  const missing = (block) => localNamesNotSearched({ plan, execution: receipt(block), manifest: manifestOf(HAN), answers: quoted, nativeScriptIndex: false }).map((n) => [n.term, n.markets]);
  const others = q.also.map((f) => f.term);
  assert.deepEqual(receipt({ also_asked: others }).executed[0].also_asked, others, "the receipt does not name the forms asked");
  assert.deepEqual(missing({ also_asked: others }), []);
  assert.deepEqual(missing({ also_not_read: { forms: others, total_hits: 900 } }), [["星轨", ["CN"]]]);
  assert.deepEqual(missing(null), [["星轨", ["CN"]]]);
});

// ── A WORKER'S OWN PROPOSALS ─────────────────────────────────────────────────────────────────────────────────────────

async function propose(calls, { id = "clarivate" } = {}) {
  const run = mkdtempSync(join(TMP, "prop-")), band = join(run, "register-units", `${AXIS}-band.json`);
  mkdirSync(dirname(band), { recursive: true });
  mkdirSync(driverDir(run), { recursive: true });
  writeFileSync(driverDir(run, "register-plan.json"), JSON.stringify({ regions: ["CN", "JP", "WO"], nice_classes: ["9"], script_markets: ["CN", "JP"], script_questions_asked: [], entries: [] }));
  const executed = [];
  const out = [];
  for (const proposals of calls) out.push(JSON.parse((await proposeSupplemental({ axis: AXIS, output_path: band, proposals }, { kind: "propose_supplemental", sessionKey: "s" },
    { capabilities: PROVIDER_CAPABILITIES[id], executePlan: async ({ plan_path, qids }) => {
      executed.push(...JSON.parse(readFileSync(plan_path, "utf8")).entries.filter((e) => qids.includes(e.qid)));
      return { type: "text", text: JSON.stringify({ states: {} }) };
    } })).text));
  return { executed, out };
}
const P = (f, more = {}) => ({ predicate: "exact", term: f.value, romanization: f.romanization, nice_classes: [9], rationale: "the mark in another script", ...more });

test("a worker's script proposals in one call are one question per script, whatever their order", async () => {
  const seen = new Set();
  for (const order of orders(HAN.slice(0, 3))) {
    const { executed, out: [r] } = await propose([[...order.map((f) => P(f)), P(KATAKANA[0])]]);
    assert.equal(executed.length, 2, "the proposals added a question");
    seen.add(JSON.stringify(executed.map((e) => [formsOf(e).sort(), e.regions]).sort()));
    assert.deepEqual([r.excluded_script, r.rejected], [undefined, []], "a form was left out, or became an open question");
    assert.deepEqual(Object.values(r.asked_beside).flat().sort(), order.slice(1).map((f) => f.value).sort(), "the reply does not say where the other forms went");
    assert.ok(executed[0].also.every((f) => f.romanizedTerms?.length === 2), "a carried form lost its romanisation");
  }
  assert.equal(seen.size, 1, "the order of the proposals changed what is asked");
});

test("a proposal the mint refuses takes no market's place, and is refused with its reason", async () => {
  const { executed, out: [r] } = await propose([[{ ...P(HAN[0]), romanization: undefined }, P(HAN[1]), P(HAN[2])]]);
  assert.deepEqual(executed.map(formsOf), [[HAN[1].value, HAN[2].value]], "the refused form cost the others their question");
  assert.equal(r.rejected.length, 1);
  assert.match(r.rejected[0].issue, /romanization/);
});

test("a form that asks something else, or arrives after its script was asked, is left out as before", async () => {
  const other = await propose([[P(HAN[0]), P(HAN[1], { nice_classes: [41] })]]);
  assert.deepEqual([other.executed.map(formsOf), other.out[0].excluded_script], [[[HAN[0].value]], [HAN[1].value]], "a form was asked in classes it was not proposed for");
  const later = await propose([[P(HAN[0])], [P(HAN[1])]]);
  assert.deepEqual([later.executed.map(formsOf), later.out[1].excluded_script], [[[HAN[0].value]], [HAN[1].value]]);
});

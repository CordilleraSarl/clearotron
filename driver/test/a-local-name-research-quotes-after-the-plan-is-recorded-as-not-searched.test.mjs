// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A LOCAL NAME THE RUN'S RESEARCH QUOTES AFTER THE PLAN IS FROZEN IS RECORDED AS NOT SEARCHED, AND NOTHING IS ASKED FOR IT.
//
// The plan asks one script question per market before any research runs. An established local name takes it only where
// the variants stage cites evidence for it then; a form the model merely recognises is set aside as "this market already
// has its script question". When research later quotes such a form, the run records it as not searched in the markets
// whose script question went to another form, and that script's row stays under Left open, in the shipped words. The plan
// and the number of questions do not change. Every mark and form here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { driverDir } from "../../shared/driver-dir.mjs";
import { injectScriptScopeCoverage, scriptScopeDisclosure } from "../coverage-rows-run.mjs";
import { LOCAL_NAMES_NOT_SEARCHED_FILE, localNamesNotSearched, recordLocalNamesNotSearched } from "../local-names-not-searched.mjs";
import { leftOpenRows } from "../publish/render.mjs";
import { compileRegisterPlan } from "../register-plan.mjs";
import { PROVIDER_CAPABILITIES } from "../register-capabilities.mjs";
import { ESTABLISHED_WOULD_ADD_REASON, SCRIPT_ALREADY_ASKED_REASON, SCRIPT_NOT_READ_REASON } from "../registration-scripts.mjs";
import { RESEARCH_ANSWERS_FILE } from "../research-answers.mjs";

const PHONETIC = "维尔特里斯", LOCAL = "星轨", KATAKANA = "ヴェルトリス";
const entry = (qid, term, regions = [], extra = {}) => ({ qid, axis: "transliteration-numeric", term, regions, ...extra });
const executed = (...pairs) => ({ executed: pairs.map(([qid, state]) => ({ qid, state, records: [], total_hits: 0 })) });
const PLAN = {
  entries: [entry("q1", PHONETIC, ["CN", "TW", "HK"]), entry("q2", KATAKANA, ["JP"])],
  scripts_set_aside: [{ term: LOCAL, reason: SCRIPT_ALREADY_ASKED_REASON }],
  script_markets: ["US", "CN", "TW", "HK", "JP"],
  script_questions_asked: ["CN:han", "TW:han", "HK:han", "JP:katakana"],
};
const DONE = executed(["q1", "enumerated"], ["q2", "enumerated"]);
const MANIFEST = { variants: [{ value: PHONETIC, romanization: "WEI ER TE LI SI" }, { value: LOCAL, romanization: "XING GUI" }] };
const QUOTED = [{ task: "Who operates the VELTRIS game in China?", text: `The publisher runs a localised mode there under the name ${LOCAL}.` }];
const quiet = () => {};

test("a set-aside form a research answer quotes, and no completed search asked, is not searched in the markets that lost it", () => {
  const got = localNamesNotSearched({ plan: PLAN, execution: DONE, manifest: MANIFEST, answers: QUOTED });
  assert.deepEqual(got, [{ term: LOCAL, scripts: ["han"], markets: ["CN", "TW", "HK"], answers: 1 }]);
  assert.ok(!got[0].markets.includes("JP"), "a market whose question is in another script was named");
});

test("nothing is recorded without a quote, or once a completed search asked the form", () => {
  assert.deepEqual(localNamesNotSearched({ plan: PLAN, execution: DONE, answers: [{ task: "x", text: "Nothing about the mark." }] }), []);
  assert.deepEqual(localNamesNotSearched({ plan: PLAN, execution: DONE, answers: [] }), []);
  const asked = { ...PLAN, entries: [...PLAN.entries, entry("supp:1", LOCAL, ["CN"])] };
  assert.deepEqual(localNamesNotSearched({ plan: asked, execution: executed(["q1", "enumerated"], ["supp:1", "enumerated"]), answers: QUOTED }), []);
  assert.equal(localNamesNotSearched({ plan: asked, execution: executed(["q1", "enumerated"], ["supp:1", "incomplete"]), answers: QUOTED }).length, 1,
    "a search that did not complete was counted as asked");
  const stacked = { ...PLAN, entries: [...PLAN.entries, { qid: "or:1", axis: "transliteration-numeric", terms: ["VELTRIS", LOCAL] }] };
  assert.deepEqual(localNamesNotSearched({ plan: stacked, execution: executed(["or:1", "enumerated"]), answers: QUOTED }), [], "an OR-stack member was not counted");
});

test("on a register that searches by romanisation alone, a completed question with the same romanisation asked the form", () => {
  const sameReading = { ...PLAN, entries: [entry("q1", PHONETIC, ["CN"], { romanizedTerms: ["XING GUI", "XINGGUI"] })] };
  const at = (nativeScriptIndex) => localNamesNotSearched({ plan: sameReading, execution: executed(["q1", "enumerated"]), manifest: MANIFEST, answers: QUOTED, nativeScriptIndex });
  assert.deepEqual(at(false), [], "the romanised question already asked it");
  assert.equal(at(true).length, 1, "a register that indexes the characters was given the romanised question's answer");
  assert.equal(at(null).length, 1, "an undeclared register was assumed to search by romanisation");
});

test("only a form set aside because its market already had its script question is read", () => {
  for (const reason of [SCRIPT_NOT_READ_REASON, ESTABLISHED_WOULD_ADD_REASON]) {
    const plan = { ...PLAN, scripts_set_aside: [{ term: LOCAL, reason, markets: ["CN"] }] };
    assert.deepEqual(localNamesNotSearched({ plan, execution: DONE, answers: QUOTED }), [], reason);
  }
  assert.deepEqual(localNamesNotSearched({ plan: null, execution: null, answers: QUOTED }), [], "no plan on record was read");
});

test("a rationale that calls a form the local name, without established_in, does not move the script question", () => {
  // Recognition is not evidence: the market's question stays with the first form in its script, and the form the model
  // recognised goes out with it, on a register whose request holds both. Elsewhere it is set aside, ready to be recorded
  // if the run's research later quotes it.
  const manifest = { schema_version: 1, mark: "VELTRIS", dominant_element: "VELTRIS", elements: [{ value: "VELTRIS", kind: "distinctive" }],
    variants: [{ value: "VELTRIS", category: "core" },
      { value: PHONETIC, category: "transliteration", romanization: "WEI ER TE LI SI" },
      { value: LOCAL, category: "transliteration", romanization: "XING GUI", rationale: "The game's established local name in China; verify local usage." }],
    incumbent_classes: [], goods_words: ["software"] };
  for (const id of Object.keys(PROVIDER_CAPABILITIES)) {
    const plan = compileRegisterPlan({ manifest, job: { jobKey: "t", classes: ["9"], jurisdictions: ["CN"] }, capabilities: PROVIDER_CAPABILITIES[id], frameMarkets: ["CN"] });
    const han = plan.entries.filter((e) => e.axis === "transliteration-numeric" && /\p{Script=Han}/u.test(String(e.term ?? "")));
    assert.deepEqual(han.map((e) => e.term), [PHONETIC], `${id}: the recognised form took the question`);
    const carries = typeof PROVIDER_CAPABILITIES[id].nativeScriptIndex === "boolean" && PROVIDER_CAPABILITIES[id].offices.translate("CN") != null;
    if (han[0].also) assert.deepEqual([han[0].also.map((f) => f.term), plan.scripts_set_aside], [[LOCAL], undefined], id);
    else assert.deepEqual(plan.scripts_set_aside, [{ term: LOCAL, reason: SCRIPT_ALREADY_ASKED_REASON }], id);
    if (carries) assert.ok(han[0].also, `${id}: the recognised form was left out of the market's one request`);
  }
});

function run({ plan = PLAN, execution = DONE, manifest = MANIFEST, answers = QUOTED } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "local-name-"));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(driverDir(dir, "register-plan.json"), JSON.stringify(plan));
  writeFileSync(driverDir(dir, "plan-execution.json"), JSON.stringify(execution));
  writeFileSync(join(dir, "variant-manifest.json"), JSON.stringify(manifest));
  writeFileSync(driverDir(dir, RESEARCH_ANSWERS_FILE), answers.map((a, i) => JSON.stringify({ ts: `2026-12-05T10:0${i}:00Z`, session: "s", ...a })).join("\n") + "\n");
  const P = { findings: join(dir, "findings.json") };
  writeFileSync(P.findings, JSON.stringify({ schema_version: 2, findings: [], coverage: [{ area: "register / US", state: "confirmed-clean", note: "" }] }, null, 2));
  return { dir, P };
}

test("the record is written once per change, with a run-log row per form, and a later pass that finds the form asked clears it", () => {
  const r = run(), rows = [];
  const log = (_dir, row) => rows.push(row);
  const first = recordLocalNamesNotSearched(r.dir, { note: quiet, runLog: log });
  assert.deepEqual(first.map((n) => n.term), [LOCAL]);
  const file = driverDir(r.dir, LOCAL_NAMES_NOT_SEARCHED_FILE);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).names, first);
  assert.deepEqual(rows, [{ event: "local-name-not-searched", term: LOCAL, markets: ["CN", "TW", "HK"], answers: 1 }]);
  recordLocalNamesNotSearched(r.dir, { note: quiet, runLog: log });
  assert.equal(rows.length, 1, "a second pass logged the same form again");
  const asked = { ...PLAN, entries: [...PLAN.entries, entry("supp:1", LOCAL, ["CN"])] };
  writeFileSync(driverDir(r.dir, "register-plan.json"), JSON.stringify(asked));
  writeFileSync(driverDir(r.dir, "plan-execution.json"), JSON.stringify(executed(["q1", "enumerated"], ["supp:1", "enumerated"])));
  assert.deepEqual(recordLocalNamesNotSearched(r.dir, { note: quiet, runLog: log }), []);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).names, [], "the record still names a form a later search asked");
  const none = run({ answers: [{ task: "x", text: "Nothing about the mark." }] });
  assert.deepEqual(recordLocalNamesNotSearched(none.dir, { note: quiet, runLog: log }), []);
  assert.equal(existsSync(driverDir(none.dir, LOCAL_NAMES_NOT_SEARCHED_FILE)), false, "a run with nothing to record wrote a record");
});

const POLICY_CLEARANCE = { level: "clearance", components: { jxLanes: false } };
const coverageAfter = (r, jurisdictions, opts = {}) => {
  injectScriptScopeCoverage(r.P, r.dir, quiet, { searchPolicy: POLICY_CLEARANCE, job: { jurisdictions }, profile: {}, env: {}, ...opts });
  return JSON.parse(readFileSync(r.P.findings, "utf8")).coverage;
};
const zhRow = (cov) => cov.find((c) => c.area === scriptScopeDisclosure("zh").area);

test("a recorded local name owes its script's row in its markets, in the shipped words, under Left open", () => {
  const localNames = localNamesNotSearched({ plan: PLAN, execution: DONE, manifest: MANIFEST, answers: QUOTED });
  // Territories that alone owe no Chinese-script row: the recorded name's markets owe it.
  assert.equal(zhRow(coverageAfter(run(), ["US"])), undefined, "the fixture already owed the row");
  const r = run();
  const cov = coverageAfter(r, ["US"], { localNames });
  const row = zhRow(cov);
  assert.ok(row, "the recorded local name owed no row");
  assert.equal(row.note, scriptScopeDisclosure("zh").partNote, "not the shipped words for a script searched in part");
  assert.equal(row.state, "coverage-limited");
  assert.ok(leftOpenRows({ coverage: cov }).includes(row), "the row is not under Left open");
  assert.equal(coverageAfter(r, ["US"], { localNames }).length, cov.length, "a second pass duplicated the row");
  // A worldwide scope owed it already, and still owes it once (there, merged with the other scripts searched in part).
  assert.equal(coverageAfter(run(), [], { localNames }).filter((c) => /Chinese-script/.test(c.area)).length, 1);
});

test("the existing rulings stand: an ordered investigation is not offered back, and a switched-off lane is not offered", () => {
  const localNames = localNamesNotSearched({ plan: PLAN, execution: DONE, manifest: MANIFEST, answers: QUOTED });
  const ordered = coverageAfter(run(), ["US"], { localNames, searchPolicy: { level: "clearance", components: { jxLanes: true } } });
  assert.equal(zhRow(ordered), undefined, "an ordered investigation was offered back");
  const off = coverageAfter(run(), ["US"], { localNames, profile: { jxPolicy: { laneDepth: { zh: "off" } } } });
  assert.equal(zhRow(off), undefined, "a lane the account switched off was offered");
  const other = localNamesNotSearched({ plan: { ...PLAN, scripts_set_aside: [{ term: "Вельтрис", reason: SCRIPT_ALREADY_ASKED_REASON }],
    script_questions_asked: ["RU:cyrillic"] }, execution: DONE, answers: [{ task: "x", text: "Sold in Russia as Вельтрис." }] });
  assert.deepEqual(other.map((n) => n.markets), [["RU"]]);
  const cov = coverageAfter(run(), ["US"], { localNames: other });
  assert.equal(cov.length, 1, "a script with no shipped row was given one");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A SCRIPT THE REGISTER SEARCHES REACHED IS REPORTED AS ONLY PARTLY SEARCHED, NEVER AS NOT SEARCHED.
//
// When the native-language investigation does not run, the report adds a row for each script market in scope. It said
// the script's register equivalents were "not searched on this search", whatever the register searches had asked. But
// the plan asks a market's script form without that investigation, and a later search can ask more, so on a run that
// did search those forms the row told the client something false. It now reads the plan and its execution receipt:
// when a completed search asked a form in that script for those markets, the row says the script was only partly
// searched (the owner's words, 2026-12-04). Only a completed search counts. Every mark here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { driverDir } from "../../shared/driver-dir.mjs";
import { NATIVE_LANGUAGE_REMEDY } from "../products.mjs";
import { injectScriptScopeCoverage, laneScriptSearched, mergedScriptScopeRow, scriptScopeDisclosure } from "../coverage-rows-run.mjs";

const POLICY_CLEARANCE = { level: "clearance", components: { jxLanes: false } };
const FINDINGS_DOC = { schema_version: 2, findings: [], coverage: [{ area: "register / US", state: "confirmed-clean", note: "" }] };
const quiet = () => {};
const HAN = "维尔特里斯", KATAKANA = "ヴェルトリス";
const entry = (qid, term, regions = []) => ({ qid, axis: "transliteration-numeric", term, regions });
const executed = (...pairs) => ({ executed: pairs.map(([qid, state]) => ({ qid, state, records: [], total_hits: 0 })) });

function run({ plan = null, execution = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "script-in-part-"));
  mkdirSync(driverDir(dir), { recursive: true });
  if (plan) writeFileSync(driverDir(dir, "register-plan.json"), JSON.stringify(plan));
  if (execution) writeFileSync(driverDir(dir, "plan-execution.json"), JSON.stringify(execution));
  const P = { findings: join(dir, "findings.json") };
  writeFileSync(P.findings, JSON.stringify(FINDINGS_DOC, null, 2));
  return { dir, P };
}
const coverageAfter = (r, jurisdictions) => {
  injectScriptScopeCoverage(r.P, r.dir, quiet, { searchPolicy: POLICY_CLEARANCE, job: { jurisdictions }, profile: {}, env: {} });
  return JSON.parse(readFileSync(r.P.findings, "utf8")).coverage;
};
const PARTLY = `Chinese-script register equivalents were only partly searched on this search — ${NATIVE_LANGUAGE_REMEDY}`;

test("the owner's sentence, as ruled", () => {
  assert.equal(scriptScopeDisclosure("zh").partNote, PARTLY);
});

test("only a completed search, in the lane's script, reaching the lane's markets, counts", () => {
  const plan = { entries: [entry("q1", HAN, ["CN", "WO"]), entry("q2", KATAKANA, ["JP"]), entry("q3", "VELTRIS", [])] };
  assert.equal(laneScriptSearched("zh", plan, executed(["q1", "enumerated"])), true);
  assert.equal(laneScriptSearched("zh", plan, executed(["q1", "incomplete"])), false, "an incomplete search was called made");
  assert.equal(laneScriptSearched("zh", plan, executed()), false, "a planned search was called made");
  assert.equal(laneScriptSearched("zh", plan, executed(["q3", "enumerated"])), false, "a Latin question was counted as the script");
  assert.equal(laneScriptSearched("ja", plan, executed(["q1", "enumerated"])), false, "a question put to China counted for Japan");
  assert.equal(laneScriptSearched("ja", plan, executed(["q2", "enumerated"])), true);
  const everywhere = { entries: [entry("s1", HAN)] };
  assert.equal(laneScriptSearched("zh", everywhere, executed(["s1", "enumerated"])), true, "a question to every office did not reach China");
  assert.equal(laneScriptSearched("zh", null, null), false, "no plan on record was read as a search");
});

test("a run whose completed searches asked a Han form says Chinese-script was only partly searched", () => {
  const r = run({ plan: { entries: [entry("supp:1", HAN, ["CN"])] }, execution: executed(["supp:1", "enumerated"]) });
  const cov = coverageAfter(r, ["CN"]);
  const row = cov.find((c) => c.area === scriptScopeDisclosure("zh").area);
  assert.ok(row, "the Chinese-script row is gone");
  assert.equal(row.note, PARTLY);
  assert.equal(row.state, "coverage-limited", "the row became a verdict clamp");
  assert.equal(coverageAfter(r, ["CN"]).length, cov.length, "a second pass duplicated the row");
});

test("a run that asked no form in the script keeps the row it always had", () => {
  const r = run({ plan: { entries: [entry("q1", HAN, ["CN"])] }, execution: executed(["q1", "incomplete"]) });
  const row = coverageAfter(r, ["CN"]).find((c) => c.area === scriptScopeDisclosure("zh").area);
  assert.equal(row.note, scriptScopeDisclosure("zh").note);
  const bare = run();
  assert.equal(coverageAfter(bare, ["CN"]).find((c) => c.area === scriptScopeDisclosure("zh").area).note, scriptScopeDisclosure("zh").note);
});

test("a script reached in part and one never reached stay two rows, each saying its own fact", () => {
  const r = run({ plan: { entries: [entry("q1", HAN, ["CN"])] }, execution: executed(["q1", "enumerated"]) });
  const cov = coverageAfter(r, ["CN", "JP", "KR"]);
  const partly = cov.find((c) => c.area === scriptScopeDisclosure("zh").area);
  assert.equal(partly?.note, PARTLY, "the Chinese-script row does not say partly searched");
  const rest = cov.find((c) => c.area === mergedScriptScopeRow(["ja", "ko"]).area);
  assert.ok(rest, "the Japanese and Korean lanes lost their row");
  assert.match(rest.note, /not searched on this search/);
  const both = mergedScriptScopeRow(["zh", "ja"], "coverage-limited", { inPart: true });
  assert.equal(both.note, `Chinese-script and Japanese-script register equivalents were only partly searched on this search — ${NATIVE_LANGUAGE_REMEDY}`);
});

test("a search made after the row was written brings it up to date, once", () => {
  const r = run();
  const first = coverageAfter(r, ["CN"]).find((c) => c.area === scriptScopeDisclosure("zh").area);
  assert.match(first.note, /not searched on this search/, "with no search on record the row did not say not searched");
  // A resumed run searched the script afterwards.
  writeFileSync(driverDir(r.dir, "register-plan.json"), JSON.stringify({ entries: [entry("supp:1", HAN, ["CN"])] }));
  writeFileSync(driverDir(r.dir, "plan-execution.json"), JSON.stringify(executed(["supp:1", "enumerated"])));
  const cov = coverageAfter(r, ["CN"]);
  const rows = cov.filter((c) => c.area === scriptScopeDisclosure("zh").area);
  assert.equal(rows.length, 1, "the update wrote a second row");
  assert.equal(rows[0].note, PARTLY, "the stale row still says not searched");
});

test("a merged row written before a later search is rebuilt into what each script now is", () => {
  const r = run();
  const first = coverageAfter(r, ["CN", "JP"]);
  assert.ok(first.some((c) => c.area === mergedScriptScopeRow(["zh", "ja"]).area), "the two scripts did not start as one row");
  // A resumed run searched the Chinese script afterwards, and not the Japanese.
  writeFileSync(driverDir(r.dir, "register-plan.json"), JSON.stringify({ entries: [entry("supp:1", HAN, ["CN"])] }));
  writeFileSync(driverDir(r.dir, "plan-execution.json"), JSON.stringify(executed(["supp:1", "enumerated"])));
  const cov = coverageAfter(r, ["CN", "JP"]);
  assert.equal(cov.some((c) => c.area === mergedScriptScopeRow(["zh", "ja"]).area), false, "the stale merged row survived");
  assert.equal(cov.find((c) => c.area === scriptScopeDisclosure("zh").area)?.note, PARTLY, "the Chinese script was not rebuilt as partly searched");
  assert.match(cov.find((c) => c.area === scriptScopeDisclosure("ja").area)?.note ?? "", /not searched on this search/, "the Japanese script lost its row");
  assert.equal(coverageAfter(r, ["CN", "JP"]).length, cov.length, "a third pass changed the rows again");
});

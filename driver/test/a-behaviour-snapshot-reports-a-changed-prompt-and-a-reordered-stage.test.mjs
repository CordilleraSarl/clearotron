// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// The comparison a change is merged against. The whole-run controls need a changed tree, so they are run by
// hand; this file holds the comparison itself to the same three questions at no cost.
import { test } from "node:test";
import assert from "node:assert/strict";

import { compareRecords, executedLines, owner, SCENARIO_GAPS, stageInputText, stageOrder } from "./snapshot/behaviour-snapshot.mjs";

const RECORD = {
  id: "knockout.claude", terminal: { ok: true },
  stages: [{ stage: "knockout-frame" }, { stage: "knockout-assess" }],
  turns: { "knockout-frame.attempt1": { prompt: "aaa", tools: "ttt", instructions: { "skills/knockout-frame/SKILL.md": "fff" } } },
};
const copy = (x) => JSON.parse(JSON.stringify(x));

test("two identical records have no difference", () => {
  assert.deepEqual(compareRecords(RECORD, copy(RECORD)), []);
});

test("a changed prompt is named by scenario, turn and field", () => {
  const head = copy(RECORD);
  head.turns["knockout-frame.attempt1"].prompt = "bbb";
  assert.deepEqual(compareRecords(RECORD, head), ['knockout.claude/turns/knockout-frame.attempt1/prompt: "aaa" -> "bbb"']);
});

test("a changed instruction file is a difference even when the prompt that names it is not", () => {
  const head = copy(RECORD);
  head.turns["knockout-frame.attempt1"].instructions["skills/knockout-frame/SKILL.md"] = "ggg";
  assert.equal(compareRecords(RECORD, head).length, 1);
});

test("two stages in the other order are a difference", () => {
  const head = copy(RECORD);
  head.stages.reverse();
  assert.equal(compareRecords(RECORD, head).length, 1);
  assert.match(compareRecords(RECORD, head)[0], /^knockout\.claude\/stages: /);
});

// A stage row as the driver writes it, seconds from the run's start; `trigger` is why it was dispatched.
const at = (s) => new Date(Date.UTC(2026, 11, 5, 12, 0, 0) + s * 1000).toISOString();
const ev = (stage, from, to, trigger = "fresh") => ({ event: "stage", stage, trigger, ok: true, attempts: 1, dispatchedAt: at(from), settledAt: at(to) });
const order = (events) => stageOrder(events).map((r) => r.stage);

test("one fan-out's stages compare as a set, whether a waiting card overlapped its siblings or not", () => {
  // Measured 2026-12-05 on repair-before-delivery: the overview and card 1 start together, and card 2 waits for a session.
  const before = [ev("narrative-refutation", 3.31, 3.6), ev("report-overview", 3.64, 3.94), ev("report-card:1", 3.64, 4.01)];
  const after = [ev("synthesis", 4.63, 5.07, "lint-repair"), ev("narrative-refutation", 5.13, 5.53, "post-repair-review"), ev("report-overview", 5.54, 5.95, "stale-repair")];
  const waited = [...before, ev("report-card:2", 4.02, 4.45), ...after];      // starts after both siblings settled
  const overlapped = [...before, ev("report-card:2", 3.9, 4.3), ...after];    // starts while card 1 runs
  assert.deepEqual(order(waited), order(overlapped));
  assert.deepEqual(order(waited), ["narrative-refutation", "report-card:1", "report-card:2", "report-overview",
    "synthesis", "narrative-refutation", "report-overview"]);
  assert.deepEqual(compareRecords({ id: "r", stages: stageOrder(waited) }, { id: "r", stages: stageOrder(overlapped) }), []);
});

test("a fan-out member a repair dispatched again is not in the fan-out, so separate dispatches keep their order", () => {
  const fanOut = [ev("report-overview", 1, 2), ev("report-card:1", 1, 2.5)];
  const repairAfterCards = [...fanOut, ev("report-card:2", 2.6, 3), ev("report-overview", 3.1, 3.5, "stale-repair")];
  const repairBeforeCard = [...fanOut, ev("report-overview", 2.6, 3, "stale-repair"), ev("report-card:2", 3.1, 3.5)];
  assert.notDeepEqual(order(repairAfterCards), order(repairBeforeCard), "a card dispatched after the repair read as part of the fan-out");
  // Two fresh fan-outs back to back are two sets: a card of the second never sorts in among the first.
  const twice = (cardFirst) => [ev("report-overview", 1, 2), ev("report-card:1", 1, 2.5),
    ...(cardFirst ? [ev("report-card:2", 2.6, 3), ev("report-overview", 3.1, 3.5)] : [ev("report-overview", 2.6, 3), ev("report-card:2", 3.1, 3.5)])];
  assert.notDeepEqual(order(twice(true)), order(twice(false)), "a card read as part of a fan-out it was not dispatched in");
  // CONTROL: two stages that are no fan-out, in the other order, still differ.
  assert.notDeepEqual(order([ev("synthesis", 1, 2), ev("narrative-refutation", 2.1, 3)]),
    order([ev("narrative-refutation", 1, 2), ev("synthesis", 2.1, 3)]));
});

test("a line is run only when a range with a positive count covers a character on it", () => {
  const source = "const a = 1;\nif (a) { b(); }\n\nfunction never() {\n  return 2;\n}\n";
  const never = source.indexOf("function never");
  const lines = executedLines(source, [
    { ranges: [{ startOffset: 0, endOffset: source.length, count: 1 }] },
    { ranges: [{ startOffset: never, endOffset: source.length - 1, count: 0 }] },
  ]);
  assert.deepEqual([...lines], [1, 2]);
});

test("every area label is neutral, and an unlisted file says so", () => {
  assert.equal(owner("driver/pipeline.mjs"), "pipeline");
  assert.equal(owner("driver/skills/knockout-frame/SKILL.md"), "engine and instructions");
  assert.equal(owner("driver/steps/correction.mjs"), "pipeline");
  assert.equal(owner("driver/publish/index.mjs"), "record and report");
  assert.equal(owner("driver/run-record.mjs"), "record and report");
  assert.equal(owner("driver/progress.mjs"), "record and report");
  assert.equal(owner(".github/workflows/ci.yml"), "release");
  assert.equal(owner("driver/some-new-module.mjs"), "unassigned");
  assert.ok(Array.isArray(SCENARIO_GAPS) && SCENARIO_GAPS.every((g) => typeof g === "string" && g.length > 0),
    "a scenario not driven is named on the list a comparison prints");
});

test("a stage's input record compares by the inputs it declares, whatever folder ordered their paths", () => {
  // Recorded from two folders of one commit, a Knockout stamp listed a manual inside the checkout before the run's own
  // files in one and after them in the other, because the engine sorts by absolute path (measured 2026-12-03).
  const stamp = (inputs) => JSON.stringify({ label: "knockout-assess#0", ts: "<TS>", inputs }, null, 2);
  const manual = { name: "triage.md", path: "<REPO>/driver/skills/triage.md", sha: "a685d0ac24e9" };
  const plan = { name: "knockout-plan.json", path: "<ROOT>/run/knockout-plan.json", sha: "d1d9eebafd06", proj: "517858e2a928" };
  assert.equal(stageInputText(stamp([manual, plan])), stageInputText(stamp([plan, manual])), "the folder's sort order is a difference");
  assert.equal(stageInputText(stamp([manual, plan])), stageInputText(stamp([{ ...manual, sha: "000000000000" }, plan])), "a raw-byte hash is a difference");
  // A STAMP THAT DECLARES A DIFFERENT INPUT STILL DIFFERS: one input more, or one renamed.
  assert.notEqual(stageInputText(stamp([manual, plan])), stageInputText(stamp([plan])), "a dropped input is not a difference");
  assert.notEqual(stageInputText(stamp([manual, plan])), stageInputText(stamp([manual, { ...plan, path: "<ROOT>/run/other-plan.json" }])), "a renamed input is not a difference");
  assert.equal(stageInputText("not json"), "not json");
});

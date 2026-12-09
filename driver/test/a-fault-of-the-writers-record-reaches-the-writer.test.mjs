// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — routing delivery-check faults to the repair that can write them, on invented asks and steps
//
// A FAULT OF THE WRITER'S RECORD REACHES THE WRITER, AND EVERY REPORT CHECK SAYS WHERE ITS FAULT GOES.
//
// A client's stated ask that joined no answer failed the delivery check as `intake-ask:<n>:register`, named no finding
// and no register, and so went to the overview's repair, which cannot write an `ask_answers` entry: the report was
// delivered without its answers section. The same gap held for two checks of the forward steps. Each now reaches the
// writer, beside the register faults that already did; the verdict's own conditions, which no repair can write, ship
// as their flags; and a check added later cannot fall through to the overview without saying so here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { locateReportFaults, RECORD_OWNED, UNREPAIRABLE, LOCATED_CHECKS } from "../repair-targets.mjs";
import { intakeAskChecks } from "../predelivery-lint.mjs";

const fault = (id, extra = {}) => ({ id, family: "x", surface: "report", pass: false, detail: "an invented detail", ...extra });

test("an ask that joins no answer goes to the writer's record as an ask_answers fault, never to the overview", () => {
  const asks = [{ ask: "Can the invented name be used in Japan?" }, { ask: "Is the invented logo clear in the EU?" }];
  const failing = intakeAskChecks({ reportMd: "an invented report", intakeAsks: asks, askAnswers: [] }).filter((c) => !c.pass);
  assert.deepEqual(failing.map((f) => f.id), ["intake-ask:1:register", "intake-ask:2:register"], "precondition: both asks fail");
  const t = locateReportFaults(failing, {});
  assert.deepEqual(t.record.map((f) => [f.id, f.register]), [["intake-ask:1:register", "ask_answers"], ["intake-ask:2:register", "ask_answers"]]);
  assert.deepEqual([t.overview, t.unlocated, t.flagged], [[], [], []], "an ask the overview cannot answer was sent to it");
  assert.match(t.record[0].detail, /Can the invented name be used in Japan\?/, "the writer is not told which ask");
});

test("an ask the register answers raises no fault, and a run without the register keeps its report-text check", () => {
  const asks = [{ ask: "Can the invented name be used in Japan?" }];
  const joined = intakeAskChecks({ reportMd: "x", intakeAsks: asks, askAnswers: [{ ask: "Can the invented name be used in Japan?", answer: "Yes." }] });
  assert.ok(joined.every((c) => c.pass), "a joined ask failed");
  const legacy = intakeAskChecks({ reportMd: "an invented report", intakeAsks: asks }).filter((c) => !c.pass);
  const t = locateReportFaults(legacy, {});
  assert.deepEqual([t.record.length, t.overview.map((f) => f.id)], [0, ["intake-ask:1:report"]], "the report-text check moved");
});

test("the forward steps' own checks reach the writer's actions register", () => {
  const t = locateReportFaults([fault("action-fits-bound-line"), fault("actions-reachability")], {});
  assert.deepEqual(t.record.map((f) => [f.id, f.register]), [["action-fits-bound-line", "actions"], ["actions-reachability", "actions"]]);
  assert.deepEqual(t.overview, []);
});

test("the register faults that already reached the writer route exactly as before", () => {
  const cites = [{ action: "a1", ordinal: 2, withdrawn: true }];
  const action = fault("action-citations", { register: "actions", cites });
  const coverage = fault("coverage-citations", { register: "coverage", cites: [{ ordinal: 3, withdrawn: true }] });
  const answers = fault("four-answers-ordinals", { register: "four_answers", cites: [{ ordinal: 4, withdrawn: true }] });
  const t = locateReportFaults([action, coverage, answers], {});
  assert.deepEqual(t.record, [action, coverage, answers], "a register fault was changed on its way");
  const card = locateReportFaults([fault("finding-provenance", { ordinal: 2 })], {});
  assert.deepEqual([...card.cards.keys()], [2], "a fault naming its finding left that card");
});

test("the verdict's own conditions ship as their flags; an unlocated prose fault keeps the overview", () => {
  const t = locateReportFaults([fault("client-condition-voice"), fault("client-condition-dropped"), fault("competitor-claim-verification")], {});
  assert.deepEqual(t.flagged.map((f) => f.id), ["client-condition-voice", "client-condition-dropped"]);
  assert.deepEqual([t.overview.map((f) => f.id), t.unlocated.map((f) => f.id)], [["competitor-claim-verification"], ["competitor-claim-verification"]]);
});

// ── EVERY CHECK THAT CAN FAIL ON THE REPORT DECLARES WHERE ITS FAULT GOES ────────────────────────────────────────────
//
// Read from the delivery check's own source: each `check(<id>, <family>, <surface>)` whose surface is the report, "all"
// or a caller's. A fault goes to a card when its check names its finding, to the writer when it names a register or
// RECORD_OWNED gives it one, to the parts that hold it when its check is re-run on each part, to no repair when it is
// structural or UNREPAIRABLE, and otherwise to the overview. The overview is the one place a fault lands by default, so
// each check that goes there is named below with why the overview can hold it. A new check must be placed here.
const OVERVIEW_HOLDS = new Map([
  ["reference-integrity", "a legacy run's ask list is the overview's prose; on a run with the actions register the check is structural"],
  ["overview-citation", "the overview's own prose, read as its writer wrote it"],
  ["registry-arithmetic", "prose, unlocated: it may sit in a card (stops short, see repair-targets.mjs)"],
  ["registry-record-match", "prose, unlocated"],
  ["candidate-self-legacy", "prose, unlocated"],
  ["record-verification-claim", "prose, unlocated"],
  ["competitor-claim-verification", "prose, unlocated"],
  ["coverage-claim-vs-searched", "prose, unlocated"],
  ["owner-screen-negative", "prose, unlocated"],
  ["dead-record-link", "prose, unlocated"],
  ["permission-prose", "prose, unlocated where it names no finding"],
  ["party-fact-sourcing", "prose, unlocated"],
  ["correction-consistency:N", "a withdrawn finding's heading in the overview's prose"],
  ["self-comparison", "the overview's prose where it names no finding"],
  ["overall-tier", "the overview's statement of the overall result"],
  ["intake-ask:N:report", "a run without the ask_answers register: the report's prose answers the ask"],
  ["conditional-text-coherence", "the overview's prose against the verdict"],
]);
// Checks whose own failure names where it goes: its finding's card, or a register of the writer's record. And one the
// check marks structural where it cannot be repaired.
const NAMES_ITS_PART = new Map([
  ["finding-provenance", "names its finding: that card"],
  ["action-citations", "names the actions register"],
  ["coverage-citations", "names the coverage register"],
  ["four-answers-ordinals", "names the four answers' register"],
  ["registry-record-coverage", "structural where the record could not be fetched; otherwise the overview's prose"],
]);
// Checks a caller runs on a surface other than the report, or that never fail; the note says which.
const NOT_ON_THE_REPORT = new Map([
  ["narrative-write-ups", "surface defaults to the narrative"],
  ["reviewer-note-subject", "the findings' internal surface"],
  ["plain-language-vocabulary", "the findings' internal surface"],
  ["plain-language-sentence-length", "the findings' internal surface"],
  ["card-budget-fold", "always passes"],
]);

function reportCheckIds() {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "predelivery-lint.mjs"), "utf8");
  const lines = src.split("\n");
  const found = new Map();
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/\bcheck\(\s*(`[^`]*`|"[^"]*"|[A-Z_]+|id)\s*,\s*[^,]+,\s*("[^"]*"|surface)\s*,/g)) {
      if (!/^"(report|all)"$|^surface$/.test(m[2])) continue;
      const near = lines.slice(i, i + 5).join(" ");
      const structural = /structural = true/.test(near);
      found.set(m[1], { line: i + 1, structural });
    }
  });
  return found;
}
const normalId = (raw) => raw.replace(/^[`"]|[`"]$/g, "").replace(/\$\{i \+ 1\}|\$\{ord\}|\$\{n\}/g, "N").replace(/:\$\{surface\}/, ":report");

test("every check that can fail on the report declares where its fault goes", () => {
  const located = new Set(LOCATED_CHECKS);
  const declared = (id) => located.has(id) || RECORD_OWNED.some(([re]) => re.test(id.replace(/N/g, "1")))
    || UNREPAIRABLE.some((re) => re.test(id)) || OVERVIEW_HOLDS.has(id) || NAMES_ITS_PART.has(id) || NOT_ON_THE_REPORT.has(id);
  const unplaced = [];
  for (const [raw, { structural }] of reportCheckIds()) {
    if (structural) continue;   // structural: ships as a flag, never repaired
    if (!/^[`"]/.test(raw)) continue;   // a check whose id is a variable is placed by the check that names it
    const id = normalId(raw).replace(/\$\{ord \? `:\$\{ord\}` : ""\}/, "");
    if (/\$\{/.test(id)) continue;   // an id composed from parts this reader cannot resolve; its check is placed by prefix
    if (!declared(id)) unplaced.push(id);
  }
  assert.deepEqual(unplaced, [], "these report checks fall through to the overview's repair without saying it can write their fault");
});

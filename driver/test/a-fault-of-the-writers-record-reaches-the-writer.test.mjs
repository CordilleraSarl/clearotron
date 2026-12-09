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
import { locateReportFaults, writersCitationFaults, RECORD_OWNED, UNREPAIRABLE, LOCATED_CHECKS } from "../repair-targets.mjs";
import { intakeAskChecks } from "../predelivery-lint.mjs";
import { repairFollowup } from "../repair-composers.mjs";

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

test("the writer's repair is handed each moved fault with its detail, and told it may send the register", () => {
  // As delivery.mjs hands the writer its record faults: through writersCitationFaults, then the writer's own composer,
  // whose record_synthesis patch merges a register sent alone (a-correction-patches-what-it-carries.test.mjs).
  const ask = intakeAskChecks({ reportMd: "x", intakeAsks: [{ ask: "Can the invented name be used in Japan?" }], askAnswers: [] }).filter((c) => !c.pass);
  const t = locateReportFaults([...ask, fault("action-fits-bound-line", { detail: "an invented condition is too long" })], {});
  const handed = t.record.flatMap((f) => writersCitationFaults(f, (o) => o));
  assert.deepEqual(handed.map((f) => f.id), ["intake-ask:1:register", "action-fits-bound-line"], "a moved fault did not reach the writer");
  const message = repairFollowup("*:lint-repair", { label: "synthesis", file: "narrative.md", toolWritten: { tool: "record_synthesis" },
    failures: handed, findings: "findings.json", narrative: "narrative.md" });
  assert.match(message, /Can the invented name be used in Japan\?[^\n]*emit an ask_answers entry/, "the writer is not told which ask to answer");
  assert.match(message, /an invented condition is too long/);
  assert.match(message, /`findings` carrying any register you corrected/, "the writer is not told it may send the register");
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
// Read from the delivery check's own source: each `check(<id>, <family>, <surface>, <pass>, …)` whose surface is the
// report, "all" or a caller's, and whose pass is not the literal `true`. An id is read as written, through a constant
// it names, or through the `const id = …` of its function; a composed id is read up to its first interpolation, as a
// prefix. A fault goes to a card when its check names its finding, to the writer when it names a register or
// RECORD_OWNED gives it one, to the parts that hold it when its check is re-run on each part, to no repair when it is
// structural or UNREPAIRABLE, and otherwise to the overview. The overview is the one place a fault lands by default,
// so each check that goes there is named below with why. A new check, composed id or not, must be placed here.
const OVERVIEW_HOLDS = new Map([
  ["reference-integrity", "a legacy run's ask list is the overview's prose; on a run with the actions register the check is structural"],
  ["overview-citation", "the overview's own prose, read as its writer wrote it"],
  ["registry-arithmetic", "prose, unlocated (tracker follow-up: the router is not given the records)"],
  ["registry-record-match", "prose, unlocated"],
  ["candidate-self-legacy", "prose, unlocated"],
  ["record-verification-claim", "prose, unlocated"],
  ["competitor-claim-verification", "prose, unlocated"],
  ["coverage-claim-vs-searched", "prose, unlocated"],
  ["owner-screen-negative", "prose, unlocated"],
  ["dead-record-link", "prose, unlocated"],
  ["permission-prose", "names its card where it finds one; otherwise prose, unlocated; structural where its caller says"],
  ["party-fact-sourcing", "prose, unlocated"],
  ["correction-consistency:N", "a withdrawn finding's heading in the overview's prose"],
  ["self-comparison", "the overview's prose where it names no finding"],
  ["overall-tier", "the overview's statement of the overall result"],
  ["intake-ask:N:report", "a run without the ask_answers register: the report's prose answers the ask"],
  ["conditional-text-coherence", "the overview's prose against the verdict"],
]);
// Checks whose own failure names where it goes: its finding's card, or a register of the writer's record.
const NAMES_ITS_PART = new Map([
  ["finding-provenance", "names its finding: that card"],
  ["action-citations", "names the actions register"],
  ["coverage-citations", "names the coverage register"],
  ["four-answers-ordinals", "names the four answers' register"],
  ["registry-record-coverage", "structural where the record could not be fetched; otherwise the overview's prose"],
]);
// Checks whose every failure is structural: it ships as its flag and no repair is sent. The source must say so beside
// the check, or the arm below fails. The four answers' presence is handed to the writer only beside other writer
// faults (delivery.mjs FOUR_ANSWERS_CHECK), which this does not change.
const STRUCTURAL = [
  "correction-consistency:audit:N", "senior-rights-present", "senior-right-coverage", "mark-assessment-present",
  "findings-schema-current", "manageable-category", "legal-practical-split", "one-clause-net", "net-conclusion-form",
  "off-field-ground", "off-field-goods-distance", "four-answers-present", "verdict-actions-coherence", "verdict-actions-stale",
  "statement-tier", "statement-unconditional", "statement-stance", "statement-conditional-form", "only-you-register",
  "actions-register-present",
];
// Checks a caller runs on a surface other than the report, or that never fail; the note says which.
const NOT_ON_THE_REPORT = new Map([
  ["narrative-write-ups", "surface defaults to the narrative"],
  ["reviewer-note-subject", "the findings' internal surface"],
  ["plain-language-vocabulary", "the findings' internal surface"],
  ["plain-language-sentence-length", "the findings' internal surface"],
  ["card-budget-fold", "always passes"],
]);
// A check whose id is a helper's parameter, by the function it sits in; each marks every failure structural.
const HELPER_IDS = new Map([["fourAnswersCoherenceChecks", "its add() helper marks every failure structural"]]);

/** Every check in `src` that can fail on the report: `{ id, prefix, structural, fn }`, or `{ unresolved, fn }`. PURE. */
export function reportChecksIn(src) {
  const consts = new Map([...src.matchAll(/export const ([A-Z_]+) = "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const out = [];
  const re = /(?<!function |\.\.\.)\bcheck\(\s*(`[^`]*`|"[^"]*"|[A-Za-z_]+)\s*,\s*[^,]+,\s*("[^"]*"|[A-Za-z_]+)\s*,(\s*true\s*,)?/g;
  for (const m of src.matchAll(re)) {
    if (m[3]) continue;                                                     // pass is the literal true: never fails
    if (/^"/.test(m[2]) && !/^"(report|all)"$/.test(m[2])) continue;       // a literal surface other than the report
    const before = src.slice(0, m.index);
    const fnAt = Math.max(before.lastIndexOf("function "), 0);
    const fn = (before.slice(fnAt).match(/^function (\w+)/) ?? [])[1] ?? "";
    let raw = m[1];
    if (consts.has(raw)) raw = JSON.stringify(consts.get(raw));
    else if (raw === "id") raw = ([...before.slice(fnAt).matchAll(/const id = (`[^`]*`|"[^"]*")/g)].pop() ?? [])[1] ?? null;
    if (!raw || !/^[`"]/.test(raw)) { out.push({ unresolved: m[1], fn }); continue; }
    let id = raw.slice(1, -1).replace(/\$\{i \+ 1\}|\$\{ord\}|\$\{n\}/g, "N").replace(/:\$\{surface\}/, ":report")
      .replace(/\$\{ord \? `:\$\{ord\}` : ""\}/, "").replace(/\$\{idSuffix\}$/, "");
    const prefix = id.includes("${");
    if (prefix) id = id.slice(0, id.indexOf("${")).replace(/:$/, "");
    out.push({ id, prefix, structural: /structural = true/.test(src.slice(m.index).split("\n").slice(0, 6).join(" ")), fn });
  }
  return out;
}
const located = new Set(LOCATED_CHECKS);
const placed = (id) => located.has(id) || RECORD_OWNED.some(([re]) => re.test(id.replace(/N/g, "1")))
  || UNREPAIRABLE.some((re) => re.test(id)) || OVERVIEW_HOLDS.has(id) || NAMES_ITS_PART.has(id)
  || STRUCTURAL.includes(id) || NOT_ON_THE_REPORT.has(id);
const unplacedIn = (src) => reportChecksIn(src).flatMap((c) => c.unresolved
  ? (HELPER_IDS.has(c.fn) ? [] : [`${c.fn}: ${c.unresolved}`])
  : (placed(c.id) ? [] : [c.id]));
const LINT_SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "predelivery-lint.mjs"), "utf8");

test("every check that can fail on the report declares where its fault goes", () => {
  assert.ok(reportChecksIn(LINT_SRC).length >= 50, "the reader found too few checks to be reading the delivery check");
  assert.deepEqual([...new Set(unplacedIn(LINT_SRC))], [],
    "these report checks fall through to the overview's repair without saying it can write their fault");
});

test("a check declared structural is structural in the source", () => {
  const seen = new Map();
  for (const c of reportChecksIn(LINT_SRC)) if (c.id) seen.set(c.id, (seen.get(c.id) ?? false) || c.structural);
  for (const id of STRUCTURAL) assert.equal(seen.get(id), true, `${id} is declared structural, but its check does not say so`);
});

test("the guard fails on a new check, whether its id is written, composed or a helper's", () => {
  const added = [
    'export function invented() { return [check("an-invented-check", "x", "report", ok, "")]; }',
    'export function inventedTwo(x) { return [check(`an-invented-composed:${x.kind}`, "x", "all", ok, "")]; }',
    'export function inventedThree() { const add = (id, pass) => check(id, "x", "report", pass, ""); add("y", false); }',
    'export function inventedFour() { return [check("an-invented-pass", "x", "report", true, "")]; }',
  ].join("\n");
  assert.deepEqual(unplacedIn(`${LINT_SRC}\n${added}\n`), ["an-invented-check", "an-invented-composed", "inventedThree: id"]);
});

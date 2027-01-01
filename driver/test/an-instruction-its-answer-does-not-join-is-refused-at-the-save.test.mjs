// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the writer's save and the delivery route for the requester's instructions, on invented records
//
// AN INSTRUCTION ITS ANSWER DOES NOT JOIN IS REFUSED AT THE SAVE.
//
// The delivery check joins each instruction frozen at intake to an entry of the answers register, and fails one that
// joins none. The writer's save was built to refuse a record short of answers in the writer's own turn, and never did:
// it read the instruction file as a bare list, and the driver writes an object holding the list, so the save saw no
// instructions. It also counted entries, so a record whose entry for one instruction carried only part of it would
// have passed. The save now reads the file the driver writes and runs the delivery check's own join, and a failed
// instruction at delivery goes to the writer's repair, which can add the answer, and not to the overview's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { acceptSynthesis, rebaseSynthesis, recordSynthesis, synthesisCallPaths } from "../synthesis-record.mjs";
import { intakeAskChecks } from "../predelivery-lint.mjs";
import { locateReportFaults, writersCitationFaults } from "../repair-targets.mjs";
import { synthesisFindings } from "./mock-stage-fixtures.mjs";

const NARRATIVE = {
  spine: "Dominant-element analysis. The shared element carries both marks, and a register would weigh it first. "
    + "The conflicting registration covers the same distinctive element in the filed class, and the goods overlap.",
  verdict: "The identical registration in the searched class drives the read, and the position is adverse on the current filing.",
  coverage: { read: "The instructed registers were enumerated to completeness on the named band." },
};
const ASKS = [
  { ask: "Search the invented Valdmere register for the word element alone.", owner: "synthesis" },
  { ask: "Say whether the stylised lettering of the logo affects the outcome in the Orlund market.", owner: "synthesis" },
  { ask: "List the earliest filing date found for each owner, and leave out owners whose filings have lapsed.", owner: "synthesis" },
];
const ANSWER = "Done on the record the run read.";
const answers = (asks) => asks.map((a) => ({ ask: a.ask, answer: ANSWER }));
// The entry for the third instruction carries only its last clause, which the join cannot reach.
const PARTIAL = [...answers(ASKS.slice(0, 2)), { ask: "Leave out lapsed owners.", answer: ANSWER }];

const dirs = [];
test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
function run(asks = ASKS) {
  const dir = mkdtempSync(join(tmpdir(), "ask-join-"));
  dirs.push(dir);
  mkdirSync(driverDir(dir), { recursive: true });
  // the file as the driver writes it (intake-derivations.mjs): an object holding the list
  if (asks) writeFileSync(driverDir(dir, "intake-asks.json"), JSON.stringify({ ts: "2026-12-30T00:00:00.000Z", asks }, null, 2));
  return dir;
}
const record = (askAnswers) => ({ ...JSON.parse(synthesisFindings(null)), ...(askAnswers ? { ask_answers: askAnswers } : {}) });
const save = (dir, askAnswers) => recordSynthesis(dir, { narrative: NARRATIVE, findings: record(askAnswers) });
const events = (dir, name) => {
  const at = driverDir(dir, "run.jsonl");
  return existsSync(at) ? readFileSync(at, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.event === name) : [];
};

test("the save reads the file the driver writes, and refuses the instruction its answer does not join, naming it", () => {
  const dir = run();
  const r = save(dir, PARTIAL);
  assert.match(String(r.refused), /^synthesis_ask_unanswered:1:of:3 — /, "an answer that carries part of its instruction was accepted");
  assert.ok(String(r.refused).includes(`"${ASKS[2].ask}"`), "the refusal does not give the writer the instruction to answer, verbatim");
  for (const a of ASKS.slice(0, 2)) assert.ok(!String(r.refused).includes(`"${a.ask}"`), "the refusal names an instruction that joined");
});

test("the save holds the record to the delivery check's own join, so what the save passes the delivery check passes", () => {
  for (const given of [PARTIAL, answers(ASKS).slice(0, 2), answers(ASKS)]) {
    const dir = run();
    const r = save(dir, given);
    const atDelivery = intakeAskChecks({ intakeAsks: ASKS, askAnswers: given }).filter((c) => !c.pass);
    assert.equal(r.refused == null, atDelivery.length === 0, `the save and the delivery check disagree on ${atDelivery.length} unjoined`);
  }
});

test("a record that answers every instruction is accepted on the first save", () => {
  const r = save(run(), answers(ASKS));
  assert.equal(r.refused, null, `refused: ${r.refused}`);
});

test("two instructions one entry answers are both answered, and the rendered answers are not miscounted", () => {
  const asks = [
    { ask: "Translate every quoted goods term into plain English.", owner: "synthesis" },
    { ask: "Translate every quoted goods term into plain Spanish as well.", owner: "synthesis" },
    ASKS[0],
  ];
  const given = [{ ask: "Translate every quoted goods term.", answer: ANSWER }, { ask: ASKS[0].ask, answer: ANSWER }];
  assert.equal(intakeAskChecks({ intakeAsks: asks, askAnswers: given }).filter((c) => !c.pass).length, 0, "premise: both join the one entry");
  const r = save(run(asks), given);
  assert.equal(r.refused, null, `a record the delivery check accepts was refused: ${r.refused}`);
});

test("refused once in the run, a repeat is accepted as sent, and the run's record names what it kept", () => {
  const dir = run();
  assert.match(String(save(dir, PARTIAL).refused), /^synthesis_ask_unanswered:/);
  const again = save(dir, PARTIAL);
  assert.equal(again.refused, null, "the repeat was refused again, so the writer's turn could end with no record");
  const kept = events(dir, "asks-unjoined-kept-on-repeat");
  assert.equal(kept.length, 1, "the run's record does not say an unjoined instruction was kept");
  assert.deepEqual(kept[0].asks, ["intake-ask:3:register"]);
});

const savedAnswers = (dir) => JSON.parse(readFileSync(join(dir, "findings.json"), "utf8")).ask_answers ?? [];

test("a patch that sends one answer keeps every answer the record already holds, with no refusal", () => {
  const dir = run();
  assert.equal(save(dir, answers(ASKS)).refused, null);
  const r = recordSynthesis(dir, { findings: { ask_answers: answers(ASKS).slice(2) } });
  assert.equal(r.refused, null, `a patch that left two held answers out was refused: ${r.refused}`);
  assert.deepEqual(savedAnswers(dir).map((a) => a.ask).sort(), ASKS.map((a) => a.ask).sort(), "a held answer was lost");
  assert.deepEqual(events(dir, "held-answers-kept").map((e) => e.asks), [["intake-ask:1:register", "intake-ask:2:register"]]);
});

test("a whole save with no answers register keeps the held one whole", () => {
  const dir = run();
  assert.equal(save(dir, answers(ASKS)).refused, null);
  assert.equal(save(dir, undefined).refused, null);
  assert.equal(intakeAskChecks({ intakeAsks: ASKS, askAnswers: savedAnswers(dir) }).filter((c) => !c.pass).length, 0, "a held answer was lost");
  // and an entry that answers no instruction stays with it
  const other = run();
  assert.match(String(save(other, PARTIAL).refused), /^synthesis_ask_unanswered:/);
  assert.equal(save(other, PARTIAL).refused, null);
  assert.equal(save(other, undefined).refused, null);
  assert.deepEqual(savedAnswers(other).map((a) => a.ask), PARTIAL.map((a) => a.ask), "a save that sent no register changed the held one");
});

test("an answer the save names replaces the held one", () => {
  const dir = run();
  assert.equal(save(dir, answers(ASKS)).refused, null);
  const changed = { ask: ASKS[1].ask, answer: "Weighed again: the lettering changes no read in that market." };
  assert.equal(recordSynthesis(dir, { findings: { ask_answers: [changed] } }).refused, null);
  const now = savedAnswers(dir);
  assert.deepEqual(now.filter((a) => a.ask === ASKS[1].ask).map((a) => a.answer), [changed.answer], "the held answer was kept over the one the save gave");
  assert.equal(now.length, 3);
});

test("a held entry that answers no instruction goes when the save answers its instruction whole", () => {
  const dir = run();
  assert.match(String(save(dir, PARTIAL).refused), /^synthesis_ask_unanswered:1:of:3/);
  assert.equal(save(dir, PARTIAL).refused, null, "premise: the repeat is accepted");
  assert.equal(recordSynthesis(dir, { findings: { ask_answers: [{ ask: ASKS[2].ask, answer: ANSWER }] } }).refused, null);
  const now = savedAnswers(dir);
  assert.ok(!now.some((a) => a.ask === PARTIAL[2].ask), "the fragment stayed beside the whole instruction");
  assert.equal(intakeAskChecks({ intakeAsks: ASKS, askAnswers: now }).filter((c) => !c.pass).length, 0);
});

test("a changed answer that no longer joins is accepted after the one refusal, and the delivery check sends it to the writer", () => {
  const dir = run();
  assert.match(String(save(dir, PARTIAL).refused), /^synthesis_ask_unanswered:/);
  const changed = [...PARTIAL.slice(0, 2), { ask: "Skip the lapsed ones.", answer: ANSWER }];
  assert.equal(save(dir, changed).refused, null, "the changed answer was refused a second time");
  assert.deepEqual(events(dir, "asks-unjoined-kept-on-repeat").at(-1)?.asks, ["intake-ask:3:register"]);
  const atDelivery = intakeAskChecks({ intakeAsks: ASKS, askAnswers: savedAnswers(dir) }).filter((c) => !c.pass);
  assert.deepEqual(atDelivery.map((c) => [c.id, c.register]), [["intake-ask:3:register", "ask_answers"]]);
});

test("a third save after an accepted repeat is judged without a second refusal, and a full one is accepted as it is", () => {
  const dir = run();
  assert.match(String(save(dir, PARTIAL).refused), /^synthesis_ask_unanswered:/);
  assert.equal(save(dir, PARTIAL).refused, null);
  assert.equal(save(dir, PARTIAL).refused, null, "a third save was refused again");
  assert.equal(save(dir, answers(ASKS)).refused, null);
  assert.equal(intakeAskChecks({ intakeAsks: ASKS, askAnswers: savedAnswers(dir) }).filter((c) => !c.pass).length, 0);
  const refusals = readFileSync(synthesisCallPaths(dir).refusals, "utf8").trim().split("\n").filter((l) => l.includes("synthesis_ask_unanswered"));
  assert.equal(refusals.length, 1, "the writer was refused more than once for its instructions");
});

test("an answer in the wrong shape is still refused, after the join", () => {
  const r = save(run(), [...answers(ASKS), { ask: "An extra entry with no answer.", answer: "" }]);
  assert.match(String(r.refused), /^synthesis_ask_answer_shape:3/);
});

test("a run with no instruction file is judged as before", () => {
  assert.equal(save(run(null), undefined).refused, null);
});

test("the driver's rebuilds of a record it already holds take no instruction duty", () => {
  // the review-of-repairs rebuild and the settle's rebase both judge through acceptSynthesis without the writer's duty
  const call = { narrative: NARRATIVE, findings: record(PARTIAL) };
  assert.equal(acceptSynthesis(call, { asks: ASKS }).ok, true, "a rebuild was refused for an instruction no seat can answer there");
  assert.equal(acceptSynthesis(call, { asks: ASKS, asksOwed: true }).ok, false, "premise: the writer's save refuses it");
  const dir = run(null);
  assert.equal(save(dir, PARTIAL).refused, null, "premise: saved before the instructions were frozen");
  writeFileSync(driverDir(dir, "intake-asks.json"), JSON.stringify({ ts: "2026-12-30T00:00:00.000Z", asks: ASKS }));
  const r = rebaseSynthesis(dir, (doc) => ({ ...doc, coverage: doc.coverage.map((c) => ({ ...c, note: "Read again on the rebase." })) }));
  assert.deepEqual([r.ok, r.changed], [true, true], `the settle's rebase was refused: ${r.reason}`);
});

test("at delivery an unjoined instruction goes to the writer's repair, in the check's own words", () => {
  const failed = intakeAskChecks({ intakeAsks: ASKS, askAnswers: PARTIAL }).filter((c) => !c.pass);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].register, "ask_answers");
  const t = locateReportFaults(failed, { cards: [], overview: "The overview's own prose.", stamped: [], findings: [] });
  assert.deepEqual([t.record.map((f) => f.id), t.overview.length, t.unlocated.length], [["intake-ask:3:register"], 0, 0],
    "the fault fell through to the overview, which cannot write the record");
  assert.deepEqual(writersCitationFaults(t.record[0], (o) => o), [failed[0]], "the writer was not handed the check as it stands");
  const joined = intakeAskChecks({ intakeAsks: ASKS, askAnswers: answers(ASKS) });
  assert.ok(joined.every((c) => c.pass && c.register === undefined), "a passing check was given a repair route");
});

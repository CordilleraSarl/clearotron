// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// An answer written against the run's own decision (predelivery-lint.mjs fourAnswersDecisionChecks): a fault of the writer's
// register, routed to the writer's existing repair and flagged if it remains; never a stop, never a token written by code,
// and a missing answer keeps its own rule. Invented answers only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fourAnswersDecisionChecks, FOUR_ANSWERS_DECISION_CHECK, FOUR_ANSWERS_CHECK, runLint } from "../predelivery-lint.mjs";
import { locateReportFaults, writersCitationFaults } from "../repair-targets.mjs";
import { evaluateClientGate } from "../publish/index.mjs";

const answer = (token) => ({ token, read: "an invented reading", ordinals: [] });
const DECIDED = { third_party_rights: answer("moderate"), objection_likelihood: answer("possible"), registrability: answer("registrable-with-conditions"), client_enforceability: answer("moderate") };
const written = (over = {}) => ({ ...DECIDED, ...over });

test("absent either side, nothing is emitted", () => {
  assert.deepEqual(fourAnswersDecisionChecks({ fourAnswers: null, decided: DECIDED }), []);
  assert.deepEqual(fourAnswersDecisionChecks({ fourAnswers: written(), decided: null }), []);
});

test("written as decided, the check passes and asks for nothing", () => {
  const [c] = fourAnswersDecisionChecks({ fourAnswers: written(), decided: DECIDED });
  assert.equal(c.id, FOUR_ANSWERS_DECISION_CHECK); assert.equal(c.pass, true); assert.equal(c.register, undefined);
});

test("a written token other than the decided one is the writer's fault, in its own line, and not structural", () => {
  const [c] = fourAnswersDecisionChecks({ fourAnswers: written({ objection_likelihood: answer("likely"), registrability: answer("obstructed") }), decided: DECIDED });
  assert.equal(c.pass, false); assert.equal(c.surface, "report"); assert.equal(c.register, "four_answers"); assert.notEqual(c.structural, true);
  assert.equal(c.detail, "objection_likelihood: decided possible, written likely; registrability: decided registrable-with-conditions, written obstructed");
  assert.deepEqual(c.answers, ["objection_likelihood: decided possible, written likely", "registrability: decided registrable-with-conditions, written obstructed"]);
});

test("an answer the writer left out is not this fault: the missing-answer rule keeps it", () => {
  const four = written(); delete four.objection_likelihood;
  assert.equal(fourAnswersDecisionChecks({ fourAnswers: four, decided: DECIDED })[0].pass, true);
  const noToken = written({ objection_likelihood: { read: "an invented reading" } });
  assert.equal(fourAnswersDecisionChecks({ fourAnswers: noToken, decided: DECIDED })[0].pass, true);
});

test("an answer the run did not decide is not read", () => {
  const decided = { ...DECIDED }; delete decided.objection_likelihood;
  assert.equal(fourAnswersDecisionChecks({ fourAnswers: written({ objection_likelihood: answer("likely") }), decided })[0].pass, true);
});

test("the delivery check runs it when handed the decided position, and not without it", () => {
  const four = written({ objection_likelihood: answer("likely") });
  const withDecision = runLint({ reportMd: "# Report\n", findings: [], fourAnswers: four, decidedPosition: DECIDED });
  assert.ok(withDecision.failures.some((f) => f.id === FOUR_ANSWERS_DECISION_CHECK));
  const without = runLint({ reportMd: "# Report\n", findings: [], fourAnswers: four });
  assert.ok(!without.checks.some((c) => c.id === FOUR_ANSWERS_DECISION_CHECK));
  assert.ok(!without.failures.some((f) => f.id === FOUR_ANSWERS_DECISION_CHECK));
});

test("the fault is placed with the writer, and handed on as it is", () => {
  const [c] = fourAnswersDecisionChecks({ fourAnswers: written({ objection_likelihood: answer("likely") }), decided: DECIDED });
  const t = locateReportFaults([c], {});
  assert.deepEqual(t.record.map((f) => f.id), [FOUR_ANSWERS_DECISION_CHECK]);
  assert.deepEqual([t.overview.length, t.cards.size, t.stamped.length, t.unlocated.length], [0, 0, 0, 0]);
  assert.deepEqual(writersCitationFaults(c, (o) => o), [c]);
});

test("the fault cannot hold the report: the client gate takes no such id", () => {
  const g = evaluateClientGate({ lintFailingIds: [FOUR_ANSWERS_DECISION_CHECK] });
  assert.deepEqual(g.reasons ?? [], []);
  assert.notEqual(FOUR_ANSWERS_DECISION_CHECK, FOUR_ANSWERS_CHECK);
});

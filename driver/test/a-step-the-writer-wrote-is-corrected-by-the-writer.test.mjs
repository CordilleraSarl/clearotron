// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — the two step checks' route and the repair count, pure and end to end on the mock pipeline, with invented names
//
// A STEP THE WRITER WROTE IS CORRECTED BY THE WRITER, AND A REPAIR THAT WROTE NOTHING IS NOT COUNTED.
//
// Two delivery checks judge the writer's actions register: a step asking the reader for work the search itself covers
// (`actions-reachability`) and a step longer than the clause the verdict statement carries (`action-fits-bound-line`).
// Measured in testing, 2026-12-29: both failed, their rows named no register, so the repair router placed them nowhere
// and sent them to the overview, whose tool has no field for a step. Its repair could change nothing, it made no
// accepted call, and the receipt still listed it as repaired, while both checks were delivered failing.
//
// Now a failing row of either check names the register, so both join the writer's one repair, as a step citing a
// withdrawn finding already did. A repair whose turn wrote nothing is not counted as repaired on any part, and the run
// records that it wrote nothing. The checks a report is delivered with are the ones judged on what it delivers: passing
// where a correction removed the fault, failing where it did not, and failing where nothing was written. A correction the
// writer's own save refuses writes nothing. One that clears the checks only by changing a step's kind is shown to the
// review of the repair with each kind before and after, and one that shortens only a step's text leaves a long clause
// failing, since the clause is what the length check measures. A run with no actions register keeps the route it had:
// there is no register for the writer to correct.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { actionsReachabilityChecks, actionBoundLineChecks } from "../predelivery-lint.mjs";
import { locateReportFaults, writersCitationFaults } from "../repair-targets.mjs";
import { REGISTER_STEPS, OVERLONG_STEP, OVERLONG_CONDITION, RESTATED_STEPS } from "./mock-stage-fixtures.mjs";

const STEP_CHECKS = ["action-fits-bound-line", "actions-reachability"];
const ids = (xs) => (xs ?? []).map((f) => f.id ?? f).sort();

// ── PURE: WHICH ROWS NAME THE REGISTER, AND WHERE THE ROUTER SENDS THEM ─────────────────────────────────────────────
const FINDINGS = [{ ordinal: 1, mark: "NOVAPULSE", disposition: "adversarial" }];
const STEPS = [REGISTER_STEPS["check-the-register"], OVERLONG_STEP].map((text, i) => ({ id: i + 1, kind: "consent", text, ordinals: [1] }));
const both = (actions) => [...actionsReachabilityChecks({ actionsRegister: actions, findings: FINDINGS }), ...actionBoundLineChecks(actions, FINDINGS)];
const OVERVIEW = "---\noverall_caption: One live registration conditions reliance on this mark.\n---\n";

test("a failing row of either step check names the actions register, and a passing row names none", () => {
  assert.ok(OVERLONG_STEP.length > 170, String(OVERLONG_STEP.length));
  const failing = both(STEPS);
  assert.deepEqual(failing.map((c) => [c.id, c.pass, c.register]).sort(), [["action-fits-bound-line", false, "actions"], ["actions-reachability", false, "actions"]]);
  const passing = both(RESTATED_STEPS.map((text, i) => ({ id: i + 1, kind: "consent", text, ordinals: [1] })));
  assert.deepEqual(passing.map((c) => [c.id, c.pass, c.register]).sort(), [["action-fits-bound-line", true, undefined], ["actions-reachability", true, undefined]]);
});

test("both go to the writer's repair, each with its own words, and none to the overview", () => {
  const failing = both(STEPS);
  const out = locateReportFaults(failing, { cards: [], overview: OVERVIEW, stamped: [], findings: FINDINGS });
  assert.deepEqual([ids(out.record), out.overview, out.unlocated], [STEP_CHECKS, [], []]);
  for (const f of out.record) assert.deepEqual(writersCitationFaults(f, (o) => o), [f], f.id);
});

test("a run with no actions register keeps the prose route: the rendered step's fault names no register and goes to the overview", () => {
  const [prose] = actionsReachabilityChecks({ onlyYouText: `### Only you can close these\n- ${REGISTER_STEPS["check-the-register"]}`, actionsRegister: null, findings: [] });
  assert.equal(prose.pass, false);
  assert.equal(prose.register, undefined);
  assert.deepEqual(actionBoundLineChecks(null, []), [], "the clause check has nothing to judge without a register");
  const out = locateReportFaults([prose], { cards: [], overview: OVERVIEW, stamped: [], findings: [] });
  assert.deepEqual([ids(out.overview), out.record], [["actions-reachability"], []]);
});

// ── END TO END ON THE MOCK PIPELINE ──────────────────────────────────────────────────────────────────────────────────
const TEMP_DIRS = [];
after(() => { for (const d of TEMP_DIRS) rmSync(d, { recursive: true, force: true }); });
const HERE = dirname(fileURLToPath(import.meta.url));
pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
process.env.CORSEARCH_SESSION_KEY ||= "test-offline";
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
process.env.CLEAROTRON_REGISTER_GAP_CLAMP ||= "0";
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";
const JOB = {
  id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
  ref: "TMP8441", markName: "PROJECT NOVAPULSE", classes: [9, 41], provider: "corsearch",
};
const ENGINES = {
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: join(HERE, "mock-claude.mjs") },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
const KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_ACTIONS", "MOCK_ACTION_CITES", "MOCK_ACTIONS_REPAIR", "MOCK_FINDINGS_N", "MOCK_RECORD_WITHDRAWS",
  "MOCK_LINT_REPAIR_RECORDS_NOTHING", "MOCK_OVERVIEW_SCOPE_COUNT", "MOCK_CARD_SCOPE_COUNT"];
const ENGINE_KEYS = ["CLEAROTRON_CLAUDE_PATH", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_AI_BILLING", "CODEX_API_KEY"];
const STEPS_SCENARIO = { MOCK_VERDICT: "CONDITIONAL", MOCK_SKEPTIC: "no flags surfaced", MOCK_ACTIONS: "both-faults" };

async function deliver(engine, knobs) {
  const root = mkdtempSync(join(tmpdir(), "clearotron-step-route-"));
  TEMP_DIRS.push(root);
  for (const k of [...KNOBS, ...ENGINE_KEYS]) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", ...knobs })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB });
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const receipt = JSON.parse(readFileSync(driverDir(res.runDir, "predelivery-lint.json"), "utf8"));
  const at = events.findIndex((e) => e.event === "predelivery-lint-failed");
  const later = at < 0 ? [] : events.slice(at);
  const { runId } = JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8"));
  return {
    res, receipt, root, runId,
    failedFirst: at < 0 ? [] : events[at].failures,
    targets: later.find((e) => e.event === "report-repair-targets") ?? null,
    repairs: later.filter((e) => e.event === "stage" && e.trigger === "lint-repair"),
    after: later.filter((e) => e.event === "stage").map((e) => `${e.stage}:${e.trigger}`),
    wroteNothing: later.filter((e) => e.event === "lint-repair-wrote-nothing"),
    delivered: JSON.parse(readFileSync(join(res.runDir, "findings.json"), "utf8")).actions ?? [],
    page: readFileSync(join(root, "pool", runId, "report.html"), "utf8"),
    writerMessage: readdirSync(driverDir(res.runDir)).filter((f) => f.startsWith("synthesis.attempt") && f.includes(".dispatch.txt"))
      .map((f) => readFileSync(driverDir(res.runDir, f), "utf8")).find((m) => m.includes("The deterministic pre-delivery checks found these faults")) ?? null,
    accepted: (name) => JSON.parse(readFileSync(driverDir(res.runDir, "synthesis-calls", name), "utf8")).params.findings,
    writerCalls: readdirSync(driverDir(res.runDir, "synthesis-calls")).filter((f) => /^call-\d+\.json$/.test(f))
      .map((f) => readFileSync(driverDir(res.runDir, "synthesis-calls", f), "utf8")),
    reviewChanges: (() => {
      const m = readdirSync(driverDir(res.runDir)).filter((f) => f.startsWith("narrative-refutation.attempt") && f.includes(".dispatch.txt"))
        .map((f) => readFileSync(driverDir(res.runDir, f), "utf8")).find((x) => x.includes("WHAT THE REPAIR CHANGED"));
      if (!m) return null;
      const from = m.indexOf("WHAT THE REPAIR CHANGED"), to = m.indexOf("WHERE THE EVIDENCE IS", from);
      return m.slice(from, to < 0 ? undefined : to).split("\n").filter((l) => l.startsWith("- "));
    })(),
  };
}
const stages = (repairs) => repairs.map((e) => e.stage);

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: both step faults go to the writer's one repair, which restates the steps, and both checks pass at delivery`, async () => {
    const d = await deliver(engine, { ...STEPS_SCENARIO, MOCK_ACTIONS_REPAIR: "restate" });
    assert.deepEqual(STEP_CHECKS.filter((c) => d.failedFirst.includes(c)), STEP_CHECKS, "the scenario did not fail both checks");
    assert.deepEqual([ids(d.targets?.record), d.targets?.overview, d.targets?.unlocated], [STEP_CHECKS, [], []]);
    assert.deepEqual(stages(d.repairs), ["synthesis"], "the repair did not go to the writer alone");
    assert.ok(d.writerMessage?.includes("commission work this system can run itself") && d.writerMessage.includes("character clause the verdict statement carries"),
      "the writer was not handed both checks' own words");
    assert.ok(d.receipt.repaired.includes("synthesis"));
    assert.deepEqual(STEP_CHECKS.filter((c) => d.receipt.failures.includes(c)), [], "a check still fails after the writer's correction");
    assert.deepEqual(d.delivered.map((a) => a.text), RESTATED_STEPS);
    assert.ok(RESTATED_STEPS.every((t) => d.page.includes(t)) && !d.page.includes(REGISTER_STEPS["check-the-register"]), "the page does not carry the corrected steps");
    // THE WORK AFTER THE FAILURE, as the existing pass does it after any change to the record: the writer's repair, the review
    // of the change, and the overview built again from the record. Nothing is dispatched twice.
    assert.deepEqual(d.after, ["synthesis:lint-repair", "narrative-refutation:post-repair-review", "report-overview:stale-repair"]);
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  test(`${engine}: a correction that writes and removes neither fault is counted, and both checks are delivered failing`, async () => {
    const d = await deliver(engine, { ...STEPS_SCENARIO, MOCK_ACTIONS_REPAIR: "resave" });
    assert.deepEqual(stages(d.repairs), ["synthesis"]);
    assert.ok(d.receipt.repaired.includes("synthesis"), "a repair that wrote was not counted");
    assert.deepEqual(STEP_CHECKS.filter((c) => d.receipt.failures.includes(c)), STEP_CHECKS, "the receipt passes a check whose fault the correction left");
    assert.deepEqual(d.delivered.map((a) => a.text), [REGISTER_STEPS["check-the-register"], OVERLONG_STEP]);
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  test(`${engine}: a writer repair that records nothing is not counted, reviews nothing, and both checks are delivered failing`, async () => {
    const d = await deliver(engine, { ...STEPS_SCENARIO, MOCK_ACTIONS_REPAIR: "restate", MOCK_LINT_REPAIR_RECORDS_NOTHING: "synthesis" });
    assert.deepEqual(d.repairs.map((e) => [e.stage, e.ok, e.outputWritten]), [["synthesis", true, false]], "the turn was not the refused-only shape");
    assert.ok(!d.receipt.repaired.includes("synthesis"), "a repair that wrote nothing was counted as repaired");
    assert.deepEqual(d.wroteNothing.map((e) => [e.stage, ids(e.failures)]), [["synthesis", STEP_CHECKS]]);
    assert.deepEqual(STEP_CHECKS.filter((c) => d.receipt.failures.includes(c)), STEP_CHECKS);
    assert.deepEqual(d.after, ["synthesis:lint-repair"], "a repair that wrote nothing started more work");
    assert.deepEqual(d.accepted("accepted.json"), d.accepted("accepted-before-repair.json"), "the record moved");
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  test(`${engine}: a step fault joins the writer's repair already owed for a step citing a withdrawn finding, in one repair`, async () => {
    const d = await deliver(engine, { ...STEPS_SCENARIO, MOCK_FINDINGS_N: "3", MOCK_RECORD_WITHDRAWS: "3", MOCK_ACTION_CITES: "1,3", MOCK_ACTIONS_REPAIR: "restate" });
    const three = ["action-citations", ...STEP_CHECKS].sort();
    assert.deepEqual(three.filter((c) => d.failedFirst.includes(c)), three, "the scenario did not fail all three checks");
    assert.deepEqual(ids(d.targets?.record), three);
    assert.deepEqual(stages(d.repairs), ["synthesis"], "the faults did not ride the writer's one repair");
    assert.ok(/References: action 1, finding 3 \(withdrawn\); action 2, finding 3 \(withdrawn\)\./.test(d.writerMessage ?? "") && d.writerMessage.includes("commission work this system can run itself")
      && d.writerMessage.includes("character clause the verdict statement carries"), "the one repair was not handed all three faults");
    assert.deepEqual(three.filter((c) => d.receipt.failures.includes(c)), [], "a check still fails after the writer's correction");
    assert.deepEqual(d.delivered.map((a) => [a.text, a.ordinals]), RESTATED_STEPS.map((t) => [t, [1]]));
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  // A correction can clear both step checks by changing what kind of step each is: the checks read condition steps only.
  // That moves a step out of the verdict's conditions, which changes the advice, so the review of the repair is handed
  // each changed step whole, its kind before and after.
  test(`${engine}: a correction that clears both checks only by changing the steps' kinds is listed, kinds included, for the review`, async () => {
    const d = await deliver(engine, { ...STEPS_SCENARIO, MOCK_ACTIONS_REPAIR: "advisory" });
    assert.deepEqual(stages(d.repairs), ["synthesis"]);
    assert.deepEqual(STEP_CHECKS.filter((c) => d.receipt.failures.includes(c)), [], "the checks judge condition steps alone");
    assert.deepEqual(d.delivered.map((a) => [a.text, a.kind]), [[REGISTER_STEPS["check-the-register"], "monitoring"], [OVERLONG_STEP, "filing-routine"]]);
    assert.ok(d.after.includes("narrative-refutation:post-repair-review"), "the change was not reviewed");
    for (const kind of ["monitoring", "filing-routine"])
      assert.ok(d.reviewChanges?.some((l) => l.includes(`"kind":"consent"`) && l.includes(`"kind":"${kind}"`)), `the review was not shown a step moved to ${kind}: ${JSON.stringify(d.reviewChanges)}`);
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  // A correction the writer's own save refuses writes nothing either: here the corrected steps ride a corrections marker
  // given as `true`, a shape the save does not take.
  test(`${engine}: a correction the writer's save refuses is not counted, and both checks are delivered failing`, async () => {
    const d = await deliver(engine, { ...STEPS_SCENARIO, MOCK_ACTIONS_REPAIR: "marker" });
    assert.ok(d.writerCalls.some((c) => c.includes("findings_corrections_invalid")), "the save did not refuse the call");
    assert.deepEqual(d.repairs.map((e) => [e.stage, e.ok, e.outputWritten]), [["synthesis", true, false]]);
    assert.ok(!d.receipt.repaired.includes("synthesis"), "a refused correction was counted as repaired");
    assert.deepEqual(d.wroteNothing.map((e) => e.stage), ["synthesis"]);
    assert.deepEqual(STEP_CHECKS.filter((c) => d.receipt.failures.includes(c)), STEP_CHECKS);
    assert.deepEqual(d.delivered.map((a) => a.text), [REGISTER_STEPS["check-the-register"], OVERLONG_STEP]);
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  // The length check measures a step's open-state clause where it has one, since that is what the statement carries.
  test(`${engine}: a correction that shortens only a step's text leaves its long clause failing the length check`, async () => {
    const d = await deliver(engine, { MOCK_VERDICT: "CONDITIONAL", MOCK_SKEPTIC: "no flags surfaced", MOCK_ACTIONS: "long-condition", MOCK_ACTIONS_REPAIR: "shorten-step" });
    assert.ok(d.failedFirst.includes("action-fits-bound-line") && !d.failedFirst.includes("actions-reachability"), JSON.stringify(d.failedFirst));
    assert.deepEqual(stages(d.repairs), ["synthesis"]);
    assert.ok(d.receipt.repaired.includes("synthesis"), "a repair that wrote was not counted");
    assert.ok(d.receipt.failures.includes("action-fits-bound-line"), "the receipt passes a clause the correction left too long");
    assert.match(d.receipt.checks.find((c) => c.id === "action-fits-bound-line")?.detail ?? "", new RegExp(`action 1 at ${OVERLONG_CONDITION.length}\\b`));
    assert.deepEqual(d.delivered.map((a) => [a.text, a.condition]), [["Obtain consent before filing.", OVERLONG_CONDITION]]);
    assert.equal(d.res.ok, true, JSON.stringify(d.res));
  });

  // The overview's own fault still goes to the overview, and a card's to the card. Neither repair is counted when it records
  // nothing, and the fault is delivered as it stands.
  for (const [part, knobs, check, label] of [
    ["the overview", { MOCK_OVERVIEW_SCOPE_COUNT: "1", MOCK_LINT_REPAIR_RECORDS_NOTHING: "report-overview" }, "scope-numbers-in-prose", "report-overview"],
    ["a card", { MOCK_FINDINGS_N: "2", MOCK_CARD_SCOPE_COUNT: "2", MOCK_LINT_REPAIR_RECORDS_NOTHING: "report-card" }, "scope-numbers-in-prose", "report-card:2"],
  ]) {
    test(`${engine}: a repair of ${part} that records nothing is not counted, and its check is delivered failing`, async () => {
      const d = await deliver(engine, { MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced", ...knobs });
      assert.ok(d.failedFirst.includes(check), "the scenario did not fail its check");
      assert.deepEqual(d.repairs.map((e) => [e.stage, e.ok, e.outputWritten]), [[label, true, false]]);
      assert.ok(!d.receipt.repaired.includes(label), "a repair that wrote nothing was counted as repaired");
      assert.deepEqual(d.wroteNothing.map((e) => e.stage), [label]);
      assert.ok(d.receipt.failures.includes(check), "the receipt passes a check no repair corrected");
      assert.equal(d.res.ok, true, JSON.stringify(d.res));
    });
  }
}

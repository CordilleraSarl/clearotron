// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — the reachability check on invented steps naming a register, and two of them end to end on the mock pipeline
//
// A PERMISSION TO REGISTER IS NOT A REGISTER TO CHECK.
//
// The reachability check flags a step that asks the reader to do work the search itself covers, such as checking a
// register. "Confirm you hold written permission to use and register the mark" asks for a private document no search
// can show: "register" is the verb the permission grants. That step raises no flag, starts no repair, and is delivered
// as the writer wrote it. Every step that asks the reader to check a register, a registry or an office record is
// still flagged, "register" as a noun after "and" or "to" included. Its repair is the writer's, whose actions register
// holds the step: the writer restates it, and the step is delivered restated with the check passing.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { actionsReachabilityChecks } from "../predelivery-lint.mjs";
import { REGISTER_STEPS, RESTATED_STEPS } from "./mock-stage-fixtures.mjs";

// Both readings: the typed register of steps, and the rendered section of a run without one.
const fromRegister = (text) => actionsReachabilityChecks({ actionsRegister: [{ id: 1, kind: "consent", text, ordinals: [] }], findings: [] })[0].pass;
const fromSection = (text) => actionsReachabilityChecks({ onlyYouText: `### Only you can close these\n- ${text}`, actionsRegister: null, findings: [] })[0].pass;
const bothPass = (text) => [fromRegister(text), fromSection(text)];

test("a permission to register raises no flag", () => {
  for (const text of [
    REGISTER_STEPS["permission-to-register"],
    "Confirm you hold written permission to register NOVAPULSE in Japan.",
    "Confirm you hold written permission from Mystery Owner LLC to use or register NOVAPULSE.",
  ]) assert.deepEqual(bothPass(text), [true, true], text);
});

test("a step asking the reader to check a register, a registry or an office record is still flagged", () => {
  for (const text of [
    REGISTER_STEPS["check-the-register"],
    "Check the national register for an earlier NOVAPULSE filing.",
    "Verify the owner and register status of the earlier filing.",
    "Confirm whether Mystery Owner LLC applied to register NOVAPULSE in Japan.",
    "Confirm the permission is recorded in the register.",
    "Confirm the permission to use is entered on the register.",
    "Run a full search of the EUIPO register for NOVAPULSE before filing in the EU.",
    "Verify the registry status of the earlier filing.",
    "Check the USPTO record for the earlier filing.",
  ]) assert.deepEqual(bothPass(text), [false, false], text);
});

test("a legal-judgment ask stays clean", () => {
  assert.deepEqual(bothPass("Confirm whether Mystery Owner LLC's scope is confusingly similar."), [true, true]);
});

// ── END TO END: THE PERMISSION STARTS NO REPAIR AND IS DELIVERED AS WRITTEN; A REGISTER CHECK IS FLAGGED AS BEFORE ────
const TEMP_DIRS = [];
after(() => { for (const d of TEMP_DIRS) rmSync(d, { recursive: true, force: true }); });
const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
const CODEX = join(HERE, "mock-codex.mjs");
chmodSync(CLAUDE, 0o755);
chmodSync(CODEX, 0o755);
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
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: CODEX, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
const RESET = ["CLEAROTRON_CLAUDE_PATH", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_AI_BILLING", "CODEX_API_KEY", "MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_ACTIONS", "MOCK_ACTIONS_REPAIR"];

async function deliver(engine, actions, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), "clearotron-register-step-"));
  TEMP_DIRS.push(root);
  for (const k of RESET) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_VERDICT: "CONDITIONAL", MOCK_SKEPTIC: "no flags surfaced", MOCK_ACTIONS: actions, ...extra })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB });
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const receipt = JSON.parse(readFileSync(driverDir(res.runDir, "predelivery-lint.json"), "utf8"));
  const { runId } = JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8"));
  const page = readFileSync(join(root, "pool", runId, "report.html"), "utf8");
  return { res, events, receipt, page, repairs: events.filter((e) => e.event === "stage" && e.trigger === "lint-repair").map((e) => e.stage) };
}

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a permission to register raises no flag, starts no repair and is delivered as written`, async () => {
    const { res, receipt, page, repairs } = await deliver(engine, "permission-to-register");
    assert.ok(!receipt.failures.includes("actions-reachability"), "the permission was read as a register to check");
    assert.deepEqual(repairs, [], "a repair ran for a step nothing was wrong with");
    assert.ok(page.includes(REGISTER_STEPS["permission-to-register"]), "the delivered page does not carry the step as written");
    assert.equal(res.ok, true, JSON.stringify(res));
  });

  test(`${engine}: a step asking the reader to check the register is still flagged, and the writer's repair corrects it`, async () => {
    const { res, events, receipt, page, repairs } = await deliver(engine, "check-the-register", { MOCK_ACTIONS_REPAIR: "restate" });
    assert.ok(receipt.initialFailures.includes("actions-reachability"), "a register check was no longer flagged");
    const targets = events.find((e) => e.event === "report-repair-targets");
    assert.deepEqual([targets?.record, targets?.overview], [["actions-reachability"], []], "the step's fault was not placed in the writer's record");
    assert.deepEqual(repairs, ["synthesis"], "the repair did not go to the writer alone");
    assert.ok(receipt.repaired.includes("synthesis"), JSON.stringify(receipt.repaired));
    assert.ok(!receipt.failures.includes("actions-reachability"), "the delivery check still finds the step after the writer's correction");
    assert.ok(page.includes(RESTATED_STEPS[0]) && !page.includes(REGISTER_STEPS["check-the-register"]), "the delivered page does not carry the corrected step");
    assert.equal(res.ok, true, JSON.stringify(res));
  });
}

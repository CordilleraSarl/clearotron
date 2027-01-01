// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ATTEMPT RECORDS THE EFFORT ITS SESSION WAS STARTED AT, beside the tier its stage declared.
//
// A stage's thinking tier becomes each program's own effort word when its session is started. A session started at
// another effort than its stage declares still writes a valid answer, so nothing failed, and nothing on the record said
// what the session ran at. Each adapter now reads the effort off the command it launched; the attempt row and the run's
// spine carry it beside the declared tier and say whether the two agree, and an experiment arm returns it.
//
// Driven through the real dispatch and the real adapters, against stand-in programs that log the command they were
// started with, so what the row says is checked against what was launched. The run, its names and its models are invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stage } from "../stage-dispatch.mjs";
import { paths } from "../stages.mjs";
import { driverDir } from "../run-record.mjs";
import { buildCodexArgs, launchedCodexEffort, effortFor as codexEffortFor, openaiAgentEngine } from "../engine/openai-agent.mjs";
import { buildClaudeArgs, launchedClaudeEffort, effortFor as claudeEffortFor, anthropicAgentEngine } from "../engine/anthropic-agent.mjs";
import { attemptEffort, lastLaunch } from "../ladder/attempt-record.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";   // a fixture pins EVERY spelling

const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINES = {
  codex: { env: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-test" },
    log: "MOCK_CODEX_CALL_LOG", effortOf: (argv) => launchedCodexEffort(argv) },
  claude: { env: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: join(HERE, "mock-claude.mjs") },
    log: "MOCK_CLAUDE_CALL_LOG", effortOf: (argv) => launchedClaudeEffort(argv) },
};

function withEnv(env, fn) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; pinEnv(process.env, k, env[k]); }
  return (async () => { try { return await fn(); } finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else pinEnv(process.env, k, saved[k]); } } })();
}

const lastRow = (file, keep = () => true) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter(keep).at(-1) : undefined);

/** One attempt of the rating step on an invented run; the stage's own row, the spine's attempt event and the launched command. */
async function oneAttempt(t, engine, opts = {}) {
  const runDir = mkdtempSync(join(tmpdir(), "effort-record-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  mkdirSync(driverDir(runDir), { recursive: true });
  const log = join(runDir, "calls.jsonl");
  // The writer is never dispatched without the decisions (stage-dispatch.mjs decisionsBeforeDispatch): the invented run hands it some.
  const ctx = { paths: paths(runDir), job: {}, profile: null, run: { slug: "invented", codename: "invented" }, codename: "invented", agent: "mailagent",
    concernDecisions: "THE DECISIONS (invented): none." };
  await withEnv({ ...ENGINES[engine].env, [ENGINES[engine].log]: log }, async () => {
    try { await stage("synthesis", ctx, { force: true, maxRetries: 0, ...opts }); } catch { /* the stand-in writes no findings: the attempt fails, and its row is what is read */ }
  });
  const row = lastRow(driverDir(runDir, "synthesis.jsonl"), (r) => Number.isFinite(r.attempt));
  const event = lastRow(driverDir(runDir, "run.jsonl"), (e) => e.event === "attempt");
  const call = lastRow(log);
  return { runDir, row, event, launchedAt: call ? ENGINES[engine].effortOf(call.argv) : undefined };
}

test("the effort read off a launch is the one the launch sets, on both engines and at every tier", () => {
  for (const thinking of ["off", "low", "medium", "adaptive", "high", "max", undefined]) {
    const codex = buildCodexArgs({ model: "haiku", thinking }).args;
    assert.equal(launchedCodexEffort(codex), codexEffortFor(thinking), `codex at ${thinking}`);
    assert.ok(codex.includes(`model_reasoning_effort=${launchedCodexEffort(codex)}`));
    const claude = buildClaudeArgs({ message: "m", model: "haiku", thinking }).args;
    assert.equal(launchedClaudeEffort(claude), claudeEffortFor(thinking), `claude at ${thinking}`);
    assert.equal(claude[claude.indexOf("--effort") + 1], launchedClaudeEffort(claude));
  }
  assert.equal(launchedCodexEffort(["exec", "-"]), null, "a command that names no effort says none");
  assert.equal(launchedClaudeEffort(["-p"]), null);
});

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a stage dispatched by its tier records the tier it declared, the tier handed over and the effort it was started at`, async (t) => {
    const { row, event, launchedAt } = await oneAttempt(t, engine);
    assert.ok(row, "the attempt wrote no row");
    assert.equal(launchedAt, "high", "the stand-in was not started at the stage's declared tier");
    assert.deepEqual(row.effort, { declared: "high", handed: "high", sent: "high", expected: "high", mismatch: false });
    assert.equal(row.effort.sent, launchedAt, "the row's effort is the one the program was started with");
    assert.deepEqual(event.effort, row.effort, "the run's spine and the stage's log say the same");
  });
}

test("codex: a stage handed a concrete model id is started at another effort than it declared, and its record says so", async (t) => {
  const { row, event, launchedAt } = await oneAttempt(t, "codex", { model: "gpt-invented-1" });
  assert.ok(row, "the attempt wrote no row");
  assert.equal(launchedAt, "medium", "the launch this test exists to see");
  assert.deepEqual(row.effort, { declared: "high", handed: null, sent: "medium", expected: "high", mismatch: true });
  assert.equal(row.effort.sent, launchedAt);
  assert.deepEqual(event.effort, row.effort);
});

test("what nobody observed stays unknown: no launch, no word from the engine, or no declared tier is never a match", () => {
  const sent = { effort: { sent: "high" } };
  assert.deepEqual(attemptEffort(null, { engine: openaiAgentEngine, thinking: "high", declaredThinking: "high" }),
    { declared: "high", handed: "high", sent: null, expected: "high", mismatch: null }, "a turn that never started");
  assert.equal(attemptEffort(sent, { engine: { name: "invented-engine" }, thinking: "high", declaredThinking: "high" }).mismatch, null,
    "an engine with no table of its own");
  assert.equal(attemptEffort(sent, { engine: anthropicAgentEngine, thinking: "high", declaredThinking: null }).mismatch, null,
    "a dispatch that stated no tier");
  assert.equal(attemptEffort(sent, { engine: anthropicAgentEngine, thinking: "high", declaredThinking: "high" }).mismatch, false);
});

test("an experiment arm's result carries what its session was launched with, from its own last attempt row", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "effort-arm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(lastLaunch(dir, "synthesis"), null, "no row is no launch");
  mkdirSync(driverDir(dir), { recursive: true });
  const effort = (sent) => ({ declared: "high", handed: null, sent, expected: "high", mismatch: sent !== "high" });
  writeFileSync(driverDir(dir, "synthesis.jsonl"), [
    { attempt: 1, modelUsed: "gpt-invented-1", modelActual: null, effort: effort("medium") },
    { attempt: 2, modelUsed: "gpt-invented-1", modelActual: "gpt-invented-1", effort: effort("high") },
    { event: "not-an-attempt" },
  ].map((r) => JSON.stringify(r)).join("\n") + "\n");
  assert.deepEqual(lastLaunch(dir, "synthesis"), { model: "gpt-invented-1", modelActual: "gpt-invented-1", effort: effort("high") });
});

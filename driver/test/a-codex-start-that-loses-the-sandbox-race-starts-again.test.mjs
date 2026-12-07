// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A CODEX START THAT LOSES THE SANDBOX'S MOUNT RACE STARTS AGAIN, AT ONCE, INSIDE THE SAME TURN.
//
// Sessions starting side by side in one run folder can fail before their thread exists, because the sandbox of one
// meets the placeholder the other is taking away. Nothing was spent and nothing was written, so the turn makes the
// start again, up to twice, and the stage's ladder never sees it. Any other failure is the turn's own and is not
// retried here. The stand-in fails its first starts the way codex 0.172.0 does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openaiAgentEngine, lostSandboxStart, SANDBOX_START_RETRIES } from "../engine/openai-agent.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";   // a fixture pins EVERY spelling

const HERE = dirname(fileURLToPath(import.meta.url));
const MOCK = join(HERE, "mock-codex.mjs");
const CODEX = { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: MOCK, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-test" };

function withEnv(env, fn) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; pinEnv(process.env, k, env[k]); }
  return (async () => { try { return await fn(); } finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else pinEnv(process.env, k, saved[k]); } } })();
}

/** One turn through the real adapter, whose first `times` starts lose the race; the calls the stand-in saw. */
async function turn(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "codex-race-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "calls.jsonl");
  const r = await withEnv({ ...CODEX, MOCK_CODEX_CALL_LOG: log, ...env }, () =>
    openaiAgentEngine.runTurn({ message: "Reply with the word ok.", model: "haiku", thinking: "low", timeoutSec: 30, runDir: dir, streamFile: join(dir, "_driver", "stream.jsonl") }));
  const calls = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0;
  return { r, calls, dir };
}
const race = (dir, times) => ({ MOCK_CODEX_SANDBOX_RACE: join(dir, "race-count"), MOCK_CODEX_SANDBOX_RACE_TIMES: String(times) });

test("both forms of the race are a lost start, and nothing else is", () => {
  const ev = { threadId: null, turnCompleted: false, usage: null };
  const tmpfs = "Error: thread/start: thread/start failed: … bwrap: Can't mount tmpfs on /newroot/srv/run/.git: No such file or directory (code -32603)";
  const remount = "Error: … bwrap: Can't remount readonly on /newroot/srv/run: Unable to find \"/newroot/srv/run\" in mount table (code -32603)";
  assert.equal(lostSandboxStart({ stderr: tmpfs }, ev), true);
  assert.equal(lostSandboxStart({ stderr: remount }, ev), true);
  assert.equal(lostSandboxStart({ stderr: tmpfs, killed: true }, ev), false, "a turn the watchdog stopped is not a lost start");
  assert.equal(lostSandboxStart({ stderr: tmpfs }, { ...ev, threadId: "t-1" }), false, "a turn whose thread started is not a lost start");
  assert.equal(lostSandboxStart({ stderr: tmpfs }, { ...ev, usage: { input_tokens: 5 } }), false, "a turn that spent tokens is not a lost start");
  assert.equal(lostSandboxStart({ stderr: "bwrap: execvp /opt/codex/bin/helper: No such file or directory" }, ev), false, "a sandbox that cannot run a command is another fault");
  assert.equal(lostSandboxStart({ stderr: "" }, { ...ev, turnFailed: "mock codex turn failure" }), false);
  assert.equal(SANDBOX_START_RETRIES, 2);
});

test("a start that loses the race once is made again, and the turn succeeds with the retry on its record", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "codex-race-count-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { r, calls } = await turn(t, race(dir, 1));
  assert.equal(r.code, 0, `the turn failed: ${r.stderr}`);
  assert.equal(calls, 2, "the start was not made again");
  assert.equal(r.signals.sandboxStartRetries, 1);
  assert.equal(r.json?.status, "ok", "the retried turn's result is not the success the second start reported");
});

test("twice is still inside the turn; a third loss is the turn's failure, with the race's own words", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "codex-race-count-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const two = await turn(t, race(dir, 2));
  assert.equal(two.r.code, 0);
  assert.equal(two.r.signals.sandboxStartRetries, 2);
  const dir3 = mkdtempSync(join(tmpdir(), "codex-race-count-"));
  t.after(() => rmSync(dir3, { recursive: true, force: true }));
  const three = await turn(t, race(dir3, 3));
  assert.notEqual(three.r.code, 0, "a start lost three times was reported as a success");
  assert.equal(three.calls, 3, "more than two starts were made again");
  assert.equal(three.r.signals.sandboxStartRetries, 2);
  assert.match(three.r.stderr, /bwrap: Can't mount tmpfs on \/newroot/);
});

test("a turn that fails for any other reason is not started again here", async (t) => {
  const { r, calls } = await turn(t, { MOCK_CODEX_FAIL: "1" });
  assert.notEqual(r.code, 0);
  assert.equal(calls, 1, "a failure that was not the race was retried inside the turn");
  assert.equal(r.signals.sandboxStartRetries, undefined);
});

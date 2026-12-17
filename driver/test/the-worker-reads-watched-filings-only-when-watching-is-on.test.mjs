// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the worker's loop starting and stopping the watch checks; nothing is read, run or sent
//
// THE WORKER READS WATCHED FILINGS ONLY WHEN WATCHING IS ON, AND STOPS WITH THE LOOP.
//
// `CLEAROTRON_WATCHING=on` starts the watch checks beside the notice pass; unset, an install reads no filing, and an
// upgrade leaves it unset. The loop's arms inject the tick, the sleep and the passes, as the loop's own tests do, so
// no queue is scanned and no office is asked anything.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

pinEnv(process.env, "CLEAROTRON_WORK_DIR", mkdtempSync(join(tmpdir(), "clearotron-watching-")));
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
const { watch } = await import("../runner.mjs");

/** One tick of the loop with everything but the watch checks stood in for. Returns what the checks saw. */
async function oneTick(extra = {}) {
  const seen = { started: 0, stopped: 0 };
  await watch({ ticks: 1, tickMs: 10, sliceMs: 5, run: async () => {}, sleep: async () => {}, stopped: () => false,
    queueWatch: () => null, startDelivering: () => () => {}, startBeating: () => () => {}, heartbeat: () => {},
    startWatching: () => { seen.started += 1; return { stop: () => { seen.stopped += 1; } }; }, ...extra });
  return seen;
}

test("unset, the loop starts no watch checks", async () => {
  delete process.env.CLEAROTRON_WATCHING;
  assert.deepEqual(await oneTick(), { started: 0, stopped: 0 });
});

test("on, the loop starts the checks once and stops them when it ends", async () => {
  process.env.CLEAROTRON_WATCHING = "on";
  try { assert.deepEqual(await oneTick(), { started: 1, stopped: 1 }); }
  finally { delete process.env.CLEAROTRON_WATCHING; }
});

test("any other value is off", async () => {
  for (const v of ["1", "true", "ON", "yes", ""]) {
    process.env.CLEAROTRON_WATCHING = v;
    assert.deepEqual(await oneTick(), { started: 0, stopped: 0 }, `CLEAROTRON_WATCHING=${v}`);
  }
  delete process.env.CLEAROTRON_WATCHING;
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the background watch checks on a stand-in timer and a temporary store; no network
//
// WATCH CHECKS RUN IN THE BACKGROUND, ONE PASS AT A TIME, AND A FAILED PASS DOES NOT STOP THE NEXT.
//
// The timer is handed in, so these arms drive each pass by hand: an overlapping tick is refused, a pass that throws
// is logged and the next one runs, and stopping clears the timer. The EU source reads the clearance settings, and the
// schedule follows each source's own interval.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatchChecks, settingsFromEnv, intervalOf, PASS_EVERY_MS } from "../watch/schedule.mjs";
import { HOUR_MS, DAY_MS } from "../watch/health.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const store = () => { const d = mkdtempSync(join(tmpdir(), "watch-schedule-")); MADE.push(d); return d; };
function timer() {
  const t = { every: null, cleared: false, fn: null };
  return { t, setTimer: (fn, every) => { t.fn = fn; t.every = every; return { unref() {} }; }, clearTimer: () => { t.cleared = true; } };
}

test("one pass at a time: a tick while a pass runs is refused", async () => {
  const { t, setTimer, clearTimer } = timer();
  const s = startWatchChecks({ root: store(), setTimer, clearTimer, loadGrants: () => ({ tenants: {}, people: {} }) });
  assert.equal(t.every, PASS_EVERY_MS);
  const [first, second] = await Promise.all([s.tick(), s.tick()]);
  assert.deepEqual(second, { skipped: "a pass is running" });
  assert.deepEqual([first.read, first.couldNotLook], [0, []], "an empty store is a pass with nothing to read");
  s.stop();
  assert.equal(t.cleared, true);
});

test("a pass that fails is logged, and the next pass runs", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "filings"), "a file where the folder should be");
  const logged = [];
  const { setTimer, clearTimer } = timer();
  const s = startWatchChecks({ root, setTimer, clearTimer, log: (x) => logged.push(x), loadGrants: () => null });
  assert.deepEqual(await s.tick(), { failed: true });
  assert.equal(logged[0].watch, "pass-failed");
  rmSync(join(root, "watching", "filings"));
  assert.equal((await s.tick()).read, 0, "the next pass ran");
});

test("the EU source reads the clearance settings, and each source keeps its own interval", () => {
  assert.deepEqual(settingsFromEnv({ EUIPO_ENVIRONMENT: "production", EUIPO_CLIENT_ID: "invented-id", EUIPO_CLIENT_SECRET: "invented-secret" }),
    { offices: { US: null, EU: null }, "uspto-tsdr": { key: undefined }, euipo: { environment: "production", clientId: "invented-id", clientSecret: "invented-secret" } },
    "each office's switch is unset, so its one source stays on");
  assert.equal(intervalOf({ checks: "hourly" }), HOUR_MS);
  assert.equal(intervalOf({ checks: "daily" }), DAY_MS);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// On Windows every engine turn froze the driver for 0.4 to 1 s, right after the engine program started: writing the
// child's `pid:starttime` record read the start time through a synchronous PowerShell start, measured on a Windows
// runner as the longest event-loop stall in 38 of 40 turns. The record is now written when an asynchronous read
// returns. These arms drive that with an injected slow stamp reader, on any platform:
//   - the record call returns at once, and timers keep firing while the stamp is read;
//   - until the stamp arrives there is no record, which a stop reads as "no immediate stop", as it always has;
//   - when it arrives the record names the child and its stamp, and the stop can verify it;
//   - a turn that ended before its stamp arrived is not written down;
//   - startGovernedChild starts a real child on the Windows path without waiting for the stamp;
//   - one driver process reads one stamp at a time, in the order its turns started, as the synchronous read did, and
//     a turn that ended while it waited starts no read.
// Elsewhere the read stays synchronous: /proc and `ps` take milliseconds.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { recordEngineChild, readEngineChild, engineChildIsLive, engineChildPath } from "../engine/child-record.mjs";
import { startGovernedChild } from "../engine/common.mjs";
import { procStarttime, procStarttimeAsync } from "../claim-liveness.mjs";
import { createWindowsStampReader } from "../../shared/process-table.mjs";

const runDir = () => {
  const d = mkdtempSync(join(tmpdir(), "win-stamp-"));
  mkdirSync(join(d, "_driver"), { recursive: true });
  return d;
};
/** A stamp reader that answers `stamp` after `ms`, as PowerShell does after it has started. */
const slowStamp = (ms, stamp) => () => new Promise((r) => setTimeout(() => r(stamp), ms));

// WHETHER THE DRIVER WAS FREE, measured as the longest stretch without a timer turn. A count of 10 ms ticks reads a
// timer's granularity as much as a block: Windows schedules timers about every 15.6 ms, so a loaded runner fired 17 in
// 400 ms with nothing blocked. A synchronous stamp read held the driver 0.4 to 1 s, one gap far longer than any
// granularity or load leaves.
const FREE_GAP_MS = 200;
function watchTheLoop() {
  const t0 = performance.now();
  let last = t0, longest = 0;
  const timer = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 10);
  timer.unref();
  return { stop() { clearInterval(timer); return Math.round(Math.max(longest, performance.now() - last)); } };
}

test("the record call returns at once on Windows, and the event loop runs while the stamp is read", async () => {
  const dir = runDir();
  let timer = null;
  try {
    const t0 = performance.now();
    const pending = recordEngineChild(dir, 4242, { platform: "win32", starttimeOfAsync: slowStamp(300, "1796600000000") });
    const returnedIn = performance.now() - t0;
    assert.ok(returnedIn < 50, `the call held the turn for ${Math.round(returnedIn)} ms`);
    const loop = watchTheLoop();
    timer = loop;
    await new Promise((r) => setTimeout(r, 150));
    const gap = loop.stop();
    assert.ok(gap < FREE_GAP_MS, `the driver went ${gap} ms without a timer turn while the stamp was read`);
    assert.equal(existsSync(engineChildPath(dir)), false, "a record was written before its stamp existed");
    assert.equal(readEngineChild(dir), null, "a stop before the stamp arrives finds nothing to target, and falls back");
    assert.equal(await pending, true);
    assert.deepEqual(readEngineChild(dir), { pid: 4242, starttime: "1796600000000" });
    assert.equal(engineChildIsLive(readEngineChild(dir), { starttimeOf: () => "1796600000000" }), true, "the stop verifies it as before");
    assert.equal(engineChildIsLive(readEngineChild(dir), { starttimeOf: () => "1796600009999" }), false, "and a reused pid is still refused");
  } finally { timer?.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test("a turn that ended before its stamp arrived is not written down", async () => {
  const dir = runDir();
  try {
    let ended = false;
    const pending = recordEngineChild(dir, 4343, { platform: "win32", starttimeOfAsync: slowStamp(100, "1796600000001"), gone: () => ended });
    ended = true;
    assert.equal(await pending, false);
    assert.equal(existsSync(engineChildPath(dir)), false, "a record names a turn that has already ended");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// A RECORD WITHOUT A STAMP IS NOT WRITTEN. It could not be verified, and a stop reading it told the person who pressed
// it that the turn had already exited, of a turn still running; with no record the stop says no turn is recorded.
test("a stamp that cannot be read writes no record, and a failing reader is never fatal", async () => {
  const dir = runDir();
  try {
    assert.equal(await recordEngineChild(dir, 4444, { platform: "win32", starttimeOfAsync: async () => null }), false);
    assert.equal(existsSync(engineChildPath(dir)), false, "a record with no stamp was written");
    assert.equal(readEngineChild(dir), null, "a stop finds nothing to target, and falls back to the boundary");
    assert.equal(await recordEngineChild(dir, 4545, { platform: "win32", starttimeOfAsync: async () => { throw new Error("powershell.exe not found"); } }), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("off Windows the record stays synchronous", () => {
  const dir = runDir();
  try {
    assert.equal(recordEngineChild(dir, 4646, { platform: "linux", starttimeOf: () => "777" }), true);
    assert.deepEqual(readEngineChild(dir), { pid: 4646, starttime: "777" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("procStarttimeAsync reads the same stamp procStarttime does, through an asynchronous PowerShell", async () => {
  // 2026-09-23T12:00:00Z as Windows prints it (100 ns ticks since 1601), in the row shape the shared parser reads.
  const out = "700|4|134346384000000000|1|node C:\\clearotron\\driver\\runner.mjs --watch";
  const expected = String(Date.parse("2026-09-23T12:00:00Z"));
  assert.equal(await procStarttimeAsync(700, { platform: "win32", runPowerShellAsync: async () => ({ status: 0, stdout: out }) }), expected);
  assert.equal(procStarttime(700, undefined, { platform: "win32", runPowerShell: () => ({ status: 0, stdout: out }) }), expected,
    "the synchronous reader, which verifies the record, read another stamp");
  assert.equal(await procStarttimeAsync(700, { platform: "win32", runPowerShellAsync: async () => ({ status: 1, stdout: "" }) }), null,
    "a PowerShell that failed is no stamp");
  assert.equal(await procStarttimeAsync(701, { platform: "win32", runPowerShellAsync: async () => ({ status: 0, stdout: out }) }), null,
    "another process's stamp was taken for this one");
  assert.equal(await procStarttimeAsync(-1, { platform: "win32" }), null);
});

// THE TURN DOES NOT WAIT FOR ITS STAMP, shown by holding the stamp back until the arm lets it go: a turn that waited could
// not return at all, and a synchronous read would have written the record before it returned. No clock is read here.
// Starting a child on Windows can itself stall a loaded runner for half a second (a measured 536 ms on one run), which
// says nothing about the stamp, so this arm asks the code rather than the runner.
test("startGovernedChild on the Windows path starts the child without waiting for its stamp", async () => {
  const dir = runDir();
  let g = null, release = null, asked = 0;
  const held = new Promise((r) => { release = r; });
  try {
    g = startGovernedChild({
      command: process.execPath, args: ["-e", "setTimeout(() => {}, 30000)"], input: "", runDir: dir,
      platform: "win32", endTree: () => 0, starttimeOfAsync: () => { asked++; return held; },
    });
    assert.ok(g.child, "no child was started");
    assert.equal(existsSync(engineChildPath(dir)), false, "a record was written before its stamp existed: the stamp was read synchronously");
    for (let i = 0; i < 100 && asked === 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(asked, 1, "the turn never asked for its stamp the asynchronous way");
    assert.equal(existsSync(engineChildPath(dir)), false, "a record was written while its stamp was still held back");
    release("1796600000002");
    for (let i = 0; i < 100 && !existsSync(engineChildPath(dir)); i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(readEngineChild(dir), { pid: g.child.pid, starttime: "1796600000002" });
  } finally {
    release?.(null);
    if (g?.child && g.child.exitCode === null) await new Promise((r) => { g.child.once("exit", r); g.child.kill(); });
    rmSync(dir, { recursive: true, force: true });
  }
});

// TURNS STARTED TOGETHER NEVER START SEVERAL POWERSHELLS AT ONCE. They ask one reader; where it cannot run, its one-shot
// reads start one PowerShell at a time, in the order the turns started (shared/process-table.mjs).
test("turns started together, where the reader cannot run, read their stamps one at a time, in the order they started", async () => {
  const dirs = [runDir(), runDir(), runDir()];
  try {
    let inFlight = 0, most = 0;
    const order = [];
    const oneShot = (pid) => new Promise((r) => {
      inFlight++; most = Math.max(most, inFlight); order.push(pid);
      setTimeout(() => { inFlight--; r(`17966000${pid}`); }, 60);
    });
    const reader = createWindowsStampReader({ spawnReader: () => { throw new Error("powershell.exe not found"); }, oneShot });
    const pending = dirs.map((d, i) => recordEngineChild(d, 5100 + i, { platform: "win32", starttimeOfAsync: (pid) => reader.read(pid) }));
    assert.deepEqual(await Promise.all(pending), [true, true, true]);
    assert.equal(most, 1, `${most} PowerShells ran at once in one driver process`);
    assert.deepEqual(order, [5100, 5101, 5102]);
    dirs.forEach((d, i) => assert.deepEqual(readEngineChild(d), { pid: 5100 + i, starttime: `17966000${5100 + i}` }));
  } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
});

test("a turn that has ended by the time its read would start asks nothing", async () => {
  const first = runDir(), second = runDir();
  try {
    const asked = [];
    const reader = (pid) => { asked.push(pid); return new Promise((r) => setTimeout(() => r("1796600000003"), 80)); };
    let secondEnded = false;
    const a = recordEngineChild(first, 5200, { platform: "win32", starttimeOfAsync: reader });
    const b = recordEngineChild(second, 5201, { platform: "win32", starttimeOfAsync: reader, gone: () => secondEnded });
    secondEnded = true;
    assert.deepEqual(await Promise.all([a, b]), [true, false]);
    assert.deepEqual(asked, [5200], "a stamp was asked for a turn that had already ended");
    assert.equal(existsSync(engineChildPath(second)), false);
  } finally { rmSync(first, { recursive: true, force: true }); rmSync(second, { recursive: true, force: true }); }
});

test("a read that fails does not stop the reads after it", async () => {
  const first = runDir(), second = runDir();
  try {
    const a = recordEngineChild(first, 5300, { platform: "win32", starttimeOfAsync: async () => { throw new Error("powershell.exe not found"); } });
    const b = recordEngineChild(second, 5301, { platform: "win32", starttimeOfAsync: async () => "1796600000004" });
    assert.deepEqual(await Promise.all([a, b]), [false, true]);
    assert.deepEqual(readEngineChild(second), { pid: 5301, starttime: "1796600000004" });
  } finally { rmSync(first, { recursive: true, force: true }); rmSync(second, { recursive: true, force: true }); }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE STAMP READER ANSWERS EVERY WINDOWS TURN. A Windows turn's record names its program by pid and start stamp, and
// the stamp is read through PowerShell. Started once per read, PowerShell took long enough on a loaded machine that a
// turn cut off early ended before anything named its program. The reader stays up and answers each read in the time a
// process-list query takes (shared/process-table.mjs).
//
// Most arms here drive the reader with a stand-in that speaks its protocol (helpers/fake-stamp-reader.mjs), so they run
// on any machine: a reply is taken only for its own request, from its own reader, for its own pid; a reader that stops
// answering is replaced; one that cannot run leaves every read to start PowerShell for itself, as before. The arms
// marked Windows run the real reader and the real stop, and are skipped elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";
import { createWindowsStampReader, windowsStampReader, windowsStampReaderScript, oneShotWindowsStamp } from "../../shared/process-table.mjs";
import { procStarttime, procStarttimeAsync } from "../claim-liveness.mjs";
import { readEngineChild, engineChildPath, endEngineChild, engineChildIsLive } from "../engine/child-record.mjs";
import { startGovernedChild } from "../engine/common.mjs";

const FAKE = fileURLToPath(new URL("./helpers/fake-stamp-reader.mjs", import.meta.url));
const WINDOWS = process.platform === "win32";
const fakeReader = (env = {}) => () => spawn(process.execPath, [FAKE], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const live = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } };
const stand = (ms = 30000) => spawn(process.execPath, ["-e", `setTimeout(() => {}, ${ms})`], { stdio: "ignore" });
const end = async (c) => { if (c && c.exitCode === null && c.signalCode === null) await new Promise((r) => { c.once("exit", r); c.kill(); }); };

test("one reader answers many reads at once, each with its own pid's stamp", { skip: WINDOWS && "the stand-in prints this machine's stamps, which on Windows the real reader does" }, async () => {
  const kids = [stand(), stand()];
  const reader = createWindowsStampReader({ spawnReader: fakeReader({ FAKE_STAMP_DELAY_MS: "20" }), oneShot: async () => "one-shot" });
  try {
    const pids = [process.pid, ...kids.map((k) => k.pid)];
    const stamps = await Promise.all(pids.map((p) => reader.read(p)));
    assert.deepEqual(stamps, pids.map((p) => procStarttime(p)), "a read was answered with another pid's stamp");
    assert.equal(reader.stats.started, 1, "each read started a reader of its own");
    assert.equal(reader.stats.fellBack, 0);
  } finally { reader.close(); await Promise.all(kids.map(end)); }
});

test("a reply that comes after its read was given up answers nothing, and the next read starts a new reader", async () => {
  const reader = createWindowsStampReader({ spawnReader: fakeReader({ FAKE_STAMP_DELAY_MS: "800" }), oneShot: async () => "one-shot", timeoutMs: 150 });
  try {
    const first = reader.pid;
    assert.equal(first, null, "a reader was started before anything asked");
    assert.equal(await reader.read(process.pid), "one-shot", "a read the reader did not answer in time was not read the one-shot way");
    assert.equal(reader.pid, null, "the reader that stopped answering was kept");
    await sleep(900);   // past the slow reply, which must not resolve anything now
    const again = reader.read(process.pid);
    assert.notEqual(reader.pid, null);
    assert.equal(await again, "one-shot");
    assert.equal(reader.stats.started, 2, "the next read did not start a new reader");
    assert.equal(reader.stats.answered, 0, "a reply was taken after its read had been given up");
  } finally { reader.close(); }
});

test("a reply that names another pid is not taken as this pid's stamp", async () => {
  const reader = createWindowsStampReader({ spawnReader: fakeReader({ FAKE_STAMP_WRONG_PID: "1" }), oneShot: async () => "one-shot" });
  try {
    assert.equal(await reader.read(process.pid), null, "a row for another process was read as this one's stamp");
  } finally { reader.close(); }
});

test("a reader that cannot run is not started again: every read starts its own PowerShell, as before", async () => {
  const asked = [];
  const reader = createWindowsStampReader({ spawnReader: fakeReader({ FAKE_STAMP_EXIT_NOW: "1" }), oneShot: async (pid) => { asked.push(pid); return `one-shot ${pid}`; } });
  try {
    assert.equal(await reader.read(4242), "one-shot 4242");
    assert.equal(await reader.read(4343), "one-shot 4343");
    assert.deepEqual(asked, [4242, 4343]);
    assert.equal(reader.stats.started, 1, "a reader that could not run was started again for each read");
  } finally { reader.close(); }
});

test("a reader that dies part-way leaves its open read to the one-shot way, and the next read starts a new reader", async () => {
  const reader = createWindowsStampReader({ spawnReader: fakeReader({ FAKE_STAMP_EXIT_ON: "2" }), oneShot: async () => "one-shot" });
  try {
    assert.equal(await reader.read(process.pid), procStarttime(process.pid) ?? null);
    assert.equal(await reader.read(process.pid), "one-shot", "the read the reader died on was lost");
    await reader.read(process.pid);
    assert.equal(reader.stats.started, 2, "a reader that had answered before was not started again");
  } finally { reader.close(); }
});

test("the reader holds nothing open: a process that has nothing left to do exits with its reader up", async () => {
  const src = `import { createWindowsStampReader } from ${JSON.stringify(new URL("../../shared/process-table.mjs", import.meta.url).href)};
    import { spawn } from "node:child_process";
    const r = createWindowsStampReader({ spawnReader: () => spawn(process.execPath, [${JSON.stringify(FAKE)}], { stdio: ["pipe", "pipe", "pipe"] }) });
    await r.read(process.pid);
    process.stdout.write("read " + (r.pid !== null) + "\\n");`;
  const p = spawn(process.execPath, ["--input-type=module", "-e", src], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (d) => { out += d; });
  const code = await Promise.race([new Promise((r) => p.once("exit", (c) => r(c))), sleep(10000).then(() => "still running")]);
  if (code === "still running") p.kill();
  assert.equal(code, 0, "the process stayed up for its reader");
  assert.match(out, /read true/);
});

test("procStarttimeAsync asks the reader it is given, and reads one-shot when a PowerShell runner is injected", async () => {
  const asked = [];
  assert.equal(await procStarttimeAsync(777, { platform: "win32", reader: { read: async (pid) => { asked.push(pid); return "1796600000777"; } } }), "1796600000777");
  assert.deepEqual(asked, [777]);
  assert.equal(await oneShotWindowsStamp(-1), null);
  assert.ok(!windowsStampReaderScript().includes('"'), "the reader's script holds a double quote, which quoting rules could change");
});

// ── WINDOWS: THE REAL READER AND THE REAL STOP ─────────────────────────────────────────────────────────────────────────

test("Windows: the reader's stamp is the stamp the stop verifies, for this process and for a child", { skip: !WINDOWS && "the real reader runs only on Windows" }, async (t) => {
  const reader = windowsStampReader();
  const t0 = performance.now();
  assert.equal(await reader.warm(), true, `the reader did not answer (started ${reader.stats.started}, fell back ${reader.stats.fellBack})`);
  const firstMs = Math.round(performance.now() - t0);
  const kid = stand();
  try {
    const t1 = performance.now();
    const stamp = await reader.read(kid.pid);
    const warmMs = Math.round(performance.now() - t1);
    t.diagnostic(`stamp reader: first read ${firstMs} ms, a read once it is up ${warmMs} ms`);
    assert.equal(await reader.read(process.pid), procStarttime(process.pid), "this process's stamp differs from the one the stop reads");
    assert.equal(stamp, procStarttime(kid.pid), "a child's stamp differs from the one the stop reads");
    assert.equal(reader.stats.fellBack, 0, "a read fell back to starting PowerShell");
  } finally { await end(kid); }
});

test("Windows: under two turns, the reader answers both without stalling the driver, and a stop after the stamps arrive ends its own turn and leaves the other running", { skip: !WINDOWS && "the real reader and the real stop run only on Windows" }, async () => {
  assert.equal(await windowsStampReader().warm(), true, "the reader did not answer");
  const dirs = [mkdtempSync(join(tmpdir(), "stamp-a-")), mkdtempSync(join(tmpdir(), "stamp-b-"))];
  for (const d of dirs) mkdirSync(driverDir(d), { recursive: true });   // a run's record lives in its _driver folder
  const turns = [];
  try {
    for (const runDir of dirs) turns.push(startGovernedChild({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 60000)"], input: "", runDir }));
    // The driver stays free while the reader answers both turns: the longest stretch without a timer turn, from after
    // both programs started (starting a program can stall a loaded runner by itself) until both records exist.
    let last = performance.now(), longest = 0;
    const tick = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 10);
    for (let i = 0; i < 300 && !dirs.every((d) => existsSync(engineChildPath(d))); i++) await sleep(20);
    clearInterval(tick);
    assert.ok(longest < 500, `the driver went ${Math.round(longest)} ms without a timer turn while the reader answered`);
    const [a, b] = dirs.map((d) => readEngineChild(d));
    assert.equal(a?.pid, turns[0].child.pid, "the first turn's record does not name its program");
    assert.equal(b?.pid, turns[1].child.pid, "the second turn's record does not name its program");
    assert.equal(engineChildIsLive(a), true, "the stop cannot verify the record the reader wrote");
    // The stop is the existing one, run as the server that takes a stop runs it, from the record on disk.
    const took = await endEngineChild(a);
    assert.equal(took.ended, true, `the stop did not end its turn: ${JSON.stringify(took)}`);
    assert.equal(live(turns[0].child.pid), false, "the stopped turn's program is still running");
    assert.equal(live(turns[1].child.pid), true, "the stop ended the other turn's program");
    assert.deepEqual(readEngineChild(dirs[1]), b, "the other turn's record changed");
  } finally {
    for (const g of turns) await end(g.child);
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — spawns real process trees shaped like an engine turn and stops them through stop_run
//
// A STOP MEETS A TURN WHOSE START STAMP THE READER IS READING. On Windows a turn's record is written when the stamp
// reader answers (shared/process-table.mjs), so for a moment at the start of a turn nothing is recorded. These arms stop
// turns through the real `stopRun` at each point of that, and read what happened to the actual processes:
//
//   - while the stamp is outstanding there is nothing to target: the stop says so, the cancel stands, and the turn's
//     program runs on until the turn reaches its boundary; once the stamp arrives the record names it;
//   - with two turns running and both stamps in, a stop ends its own turn and its child and leaves the other turn, and
//     the other turn's record, as they were;
//   - a reply that comes after its turn has ended writes nothing, even when the next turn of the same run has started;
//   - a reader that dies with a read outstanding writes no record for a turn that has ended.
//
// The records are written through the Windows path with a stand-in reader that prints this machine's own stamps
// (driver/test/helpers/fake-stamp-reader.mjs), so the stop verifies them exactly as it verifies any record here.
// Harness as stop-now-ends-the-step.test.mjs: CLEAROTRON_WORK_DIR is set BEFORE importing.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";
import { recordEngineChild, readEngineChild, engineChildPath, procPgid } from "../../driver/engine/child-record.mjs";
import { procStarttime } from "../../driver/claim-liveness.mjs";
import { createWindowsStampReader } from "../../shared/process-table.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "stop-stamp-ws-"));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_KILL_ESCALATE_MS", "400");
const { stopRun } = await import("../lib/ops.mjs");

const FAKE = fileURLToPath(new URL("../../driver/test/helpers/fake-stamp-reader.mjs", import.meta.url));
const SKIP = process.platform === "win32" && "the stand-in prints this machine's stamps, and the stop here signals process groups";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readerWith = (env = {}, oneShot = async () => null) => createWindowsStampReader({
  spawnReader: () => spawn(process.execPath, [FAKE], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } }), oneShot });

let n = 0;
function makeRun() {
  const slug = "tmpx-acme";
  const codename = `2026-12-08-stamp-${++n}`;
  const runDir = join(ROOT, "workspace-intake-agent", "studio", "clearance-search", slug, codename);
  mkdirSync(driverDir(runDir), { recursive: true });
  const runId = `${slug}-${codename}`;
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ runId, slug, codename, agent: "intake-agent", state: "running", markName: "ACME" }));
  return { runDir, runId };
}

// Only processes this file started are signalled in cleanup, and only while each is still the process it was.
const started = [];
const still = ({ pid, start }) => start != null && procStarttime(pid) === start;
after(() => { for (const p of started) if (still(p)) try { process.kill(p.pid, "SIGKILL"); } catch { /* gone */ } });

/** A turn shaped like the engine's: a leader leading its own process group, with one child in it. Not recorded. */
async function startTurn() {
  const leaderSrc = `
    const { spawn } = require("node:child_process");
    const c = spawn(process.execPath, ["-e", "process.stdout.write('ready\\\\n'); setInterval(() => {}, 1e6);"], { stdio: ["ignore", "pipe", "ignore"] });
    c.stdout.once("data", () => process.stdout.write(c.pid + "\\n"));
    setInterval(() => {}, 1e6);`;
  const leader = spawn(process.execPath, ["-e", leaderSrc], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
  const childPid = await new Promise((res, rej) => {
    leader.stdout.setEncoding("utf8");
    leader.stdout.once("data", (b) => res(Number(String(b).trim())));
    leader.once("exit", () => rej(new Error("the leader exited before its child was ready")));
  });
  const turn = { leader: { pid: leader.pid, start: procStarttime(leader.pid) }, child: { pid: childPid, start: procStarttime(childPid) }, proc: leader };
  started.push(turn.leader, turn.child);
  assert.equal(procPgid(turn.leader.pid), turn.leader.pid, "premise: the leader does not lead its own group");
  assert.equal(procPgid(turn.child.pid), turn.leader.pid, "premise: the child is not in the leader's group");
  return turn;
}
/** The turn's record, written as Windows writes it: through the reader, and only while the turn has not ended. */
const recordThrough = (reader, runDir, turn, ended = () => false) =>
  recordEngineChild(runDir, turn.leader.pid, { platform: "win32", starttimeOfAsync: (pid) => reader.read(pid), gone: ended });
const endTurn = async (turn) => { if (still(turn.leader)) { try { process.kill(-turn.leader.pid, "SIGKILL"); } catch { /* gone */ } } for (let i = 0; i < 100 && (still(turn.leader) || still(turn.child)); i++) await sleep(20); };

test("a stop while the turn's stamp is outstanding: nothing is targeted, the stop says so, and the program runs on", { skip: SKIP }, async () => {
  const hold = mkdtempSync(join(tmpdir(), "stamp-hold-"));
  const reader = readerWith({ FAKE_STAMP_HOLD_DIR: hold });
  const { runDir, runId } = makeRun();
  const turn = await startTurn();
  try {
    const recorded = recordThrough(reader, runDir, turn);
    await sleep(100);
    assert.equal(readEngineChild(runDir), null, "premise: a record was written before its stamp arrived");
    const s = await stopRun({ runId, immediate: true });
    assert.equal(s.immediate.attempted, false, "a stop with nothing recorded signalled something");
    assert.match(s.immediate.why, /no engine turn is recorded for this run/, "the stop did not say there was nothing to target");
    assert.equal(still(turn.leader), true, "the turn's program was ended with nothing recorded to target");
    assert.equal(still(turn.child), true, "what the turn's program started was ended with nothing recorded to target");
    // The stamp arrives while the turn still runs: from now on the record names the program, as a stop verifies it.
    writeFileSync(join(hold, String(turn.leader.pid)), "");
    assert.equal(await recorded, true);
    assert.deepEqual(readEngineChild(runDir), { pid: turn.leader.pid, starttime: turn.leader.start });
  } finally { reader.close(); await endTurn(turn); }
});

test("under two turns, a stop after both stamps arrive ends its own turn and its child, and leaves the other turn and its record", { skip: SKIP }, async () => {
  const reader = readerWith({ FAKE_STAMP_DELAY_MS: "30" });
  const a = makeRun(), b = makeRun();
  const ta = await startTurn(), tb = await startTurn();
  try {
    let last = performance.now(), longest = 0;
    const tick = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 10);
    const [ra, rb] = await Promise.all([recordThrough(reader, a.runDir, ta), recordThrough(reader, b.runDir, tb)]);
    clearInterval(tick);
    assert.ok(ra && rb, "a turn's record was not written");
    assert.ok(longest < 200, `the driver went ${Math.round(longest)} ms without a timer turn while the reader answered`);
    const before = readEngineChild(b.runDir);
    assert.deepEqual(before, { pid: tb.leader.pid, starttime: tb.leader.start });
    const s = await stopRun({ runId: a.runId, immediate: true });
    assert.equal(s.immediate.ended, true, `the stop did not end its own turn: ${JSON.stringify(s.immediate)}`);
    assert.equal(still(ta.leader), false, "the stopped turn's program is still running");
    assert.equal(still(ta.child), false, "what the stopped turn's program started is still running");
    assert.equal(still(tb.leader), true, "the stop ended the other turn's program");
    assert.equal(still(tb.child), true, "the stop ended what the other turn's program started");
    assert.deepEqual(readEngineChild(b.runDir), before, "the other turn's record changed");
  } finally { reader.close(); await endTurn(ta); await endTurn(tb); }
});

test("a reply that arrives after its turn ended writes nothing, and leaves the next turn's record as it was", { skip: SKIP }, async () => {
  const hold = mkdtempSync(join(tmpdir(), "stamp-hold-"));
  const reader = readerWith({ FAKE_STAMP_HOLD_DIR: hold });
  writeFileSync(join(hold, String(process.pid)), "");
  assert.notEqual(await reader.read(process.pid), null, "premise: the reader is not up");   // up, as the driver starts it
  const { runDir } = makeRun();
  const first = await startTurn();
  let firstEnded = false;
  const late = recordThrough(reader, runDir, first, () => firstEnded);
  await sleep(150);   // the reader has read the first turn's row; only its reply is held
  await endTurn(first);
  firstEnded = true;
  const next = await startTurn();
  try {
    writeFileSync(join(hold, String(next.leader.pid)), "");
    assert.equal(await recordThrough(reader, runDir, next), true);
    const nextRecord = readEngineChild(runDir);
    assert.deepEqual(nextRecord, { pid: next.leader.pid, starttime: next.leader.start });
    writeFileSync(join(hold, String(first.leader.pid)), "");   // the first turn's reply comes now, after its turn ended
    assert.equal(await late, false, "a reply for a turn that had ended wrote a record");
    assert.deepEqual(readEngineChild(runDir), nextRecord, "a late reply changed the next turn's record");
  } finally { reader.close(); await endTurn(next); }
});

test("a reader that dies with a read outstanding writes no record for a turn that has ended", { skip: SKIP }, async () => {
  let ended = false;
  const reader = readerWith({ FAKE_STAMP_EXIT_ON: "1" }, async (pid) => { ended = true; await sleep(20); return procStarttime(pid); });
  const { runDir } = makeRun();
  const turn = await startTurn();
  try {
    // The reader dies on the read; the one-shot read that answers it finds the turn ended by then.
    assert.equal(await recordThrough(reader, runDir, turn, () => ended), false);
    assert.equal(existsSync(engineChildPath(runDir)), false, "a dead reader's read wrote a record for a turn that had ended");
    assert.equal(reader.stats.fellBack, 1, "premise: the read was not answered the one-shot way");
  } finally { reader.close(); await endTurn(turn); }
});

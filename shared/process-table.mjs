// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// process-table.mjs — WHO ELSE IS RUNNING, on a box that may not have /proc.
//
//. Three places asked the operating system "what is running, since when" by
// reading `/proc` directly, and `/proc` is a Linux filesystem: macOS has none. On the first macOS run
// this repository has ever had — the tier had never once executed, see 2099 — all three failed at the
// same seam, in three different shapes:
//
//   • `bin/onboard.mjs` returned `null` and doctor printed "the process table could not be read", so
//     the deployment check that tells a reader they are running an older tree can never work there.
//   • an arm read `readdirSync("/proc")` and died with ENOENT.
//   • `driver/claim-liveness.mjs` read `/proc/<pid>/stat` for a birth stamp — its own concern, and it
//     keeps its own announced degradation.
//
// README.md's "Where it runs" names macOS FIRST. A check that cannot look on a supported platform is
// not a check, so this is one reader with one contract and two implementations behind it.
//
// ── THE CONTRACT, AND THE ONE THING IT REFUSES TO DO ──────────────────────────────────────────────
//
// ── AND WHOSE PROCESSES, WHICH IS THE SECOND HALF OF THE CONTRACT ────────────────────────────────
//
// THE DEFAULT IS THIS USER'S OWN PROCESSES, and a whole-box read is asked for by name. `/proc` shows
// every process on the machine, and a box that runs more than one install is the normal case here: on
// the development box 281 of 327 visible processes belong to other accounts, and among them are another
// account's live services running this same product. Two readers walked all of them.
//
// What that cost, measured on a real deployment rather than reasoned about: `doctor` reported five
// running programs as "executing a different checkout" and advised repointing or restarting them, and
// all five belonged to another account's PRODUCTION install. The advice was addressed to a reader with
// no business touching those processes, about a deployment that was not theirs and was not wrong. A
// check that reads a machine it does not own does not report a fault; it invents one.
//
// So the filter is here, once, rather than at each call site — a new reader gets the safe answer
// without knowing to ask, and the unscoped read is spelled `everyUser: true` where anyone can see it.
//
// `null` means COULD NOT LOOK. An empty array means the box was read and nothing matched. They are
// different answers and this module never collapses them, because the collapse is the whole bug class:
// a scan that cannot run returns nothing, nothing matches the filter, and the caller reports a clean
// machine from an instrument that never started. Every caller here already knows to check for `null`
// (onboard's `readProcs` injection exists for exactly this reason) — the contract is kept so that stays
// true on the platform where the reader is a subprocess rather than a directory listing.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";

/**
 * Every process on this box: `{ pid, cmd, startedAt }`, or `null` when the table could not be read.
 *
 * `cmd` is the full command line, whitespace-normalised. `startedAt` is epoch ms and may be `NaN` when
 * the process went away mid-scan — the callers that care already test it with `Number.isFinite`.
 *
 * `platform` and `runPs` are injected so the two branches can BOTH be driven on one box: without that,
 * every arm for the branch this machine does not take would be written and never executed, which is
 * how a portability fix ships broken on the platform it was written for.
 */
export function processTable({ platform = process.platform, runPs = defaultRunPs,
  runPowerShell = defaultRunPowerShell, everyUser = false, uid = currentUid(), selfPid = process.pid } = {}) {
  const all = platform === "linux" ? fromProc() : platform === "win32" ? fromWindows(runPowerShell) : fromPs(runPs);
  if (all == null) return null;                       // could not look, and that survives the filter
  if (everyUser) return all;
  // WINDOWS HAS NO UID, so "this user's own" is asked of the logon SESSION instead: each user signed in
  // to a machine has their own, and services run in session 0. It is the nearest thing Windows answers
  // without an administrator, and it keeps doctor off another account's programs, which is the second
  // half of the contract above. A listing that does not hold this process cannot say which session is
  // ours, so it is returned whole, as the no-uid case below returns it.
  if (platform === "win32") {
    const me = all.find((p) => p.pid === selfPid);
    return me && me.session != null ? all.filter((p) => p.session === me.session) : all;
  }
  // A box with no uid to compare against (a platform with no getuid) cannot answer "is this mine", and
  // guessing would hand back either everything or nothing. Everything is the honest one: the caller
  // gets what it always got, and the row carries `uid: null` so it can see the question was unanswered.
  if (uid == null) return all;
  return all.filter((p) => p.uid === uid);
}

/** This process's own user, or null where the platform has no such notion. */
export function currentUid() {
  return typeof process.getuid === "function" ? process.getuid() : null;
}

/** Linux: the kernel's own listing. `/proc/<pid>` mtime is the process's start. */
function fromProc() {
  let pids;
  try { pids = readdirSync("/proc").filter((n) => /^\d+$/.test(n)); } catch { return null; }
  const out = [];
  for (const pid of pids) {
    let cmd;
    // A kernel thread has an EMPTY cmdline rather than an unreadable one, and it is a real process —
    // it belongs in the listing with the name the kernel gives it, not dropped as if it did not exist.
    try { cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ").trim(); } catch { continue; }
    let startedAt = NaN;
    let uid = null;
    // ONE stat for both facts: `/proc/<pid>` is owned by the process's user, and its mtime is the
    // process's start. Reading ownership therefore costs nothing that was not already being read.
    try { const st = statSync(`/proc/${pid}`); startedAt = st.mtimeMs; uid = st.uid; }
    catch { /* gone mid-scan */ }
    out.push({ pid: Number(pid), cmd, startedAt, uid });
  }
  return out;
}

/**
 * Everywhere else: `ps`, which is POSIX and is on macOS.
 *
 * `lstart` rather than `start` or `etime`: `start` abbreviates to a time-of-day for anything begun
 * today and to a DATE for anything older, so it cannot be parsed to a moment; `etime` is a duration
 * that changes between two reads of the same process. `lstart` is always the full absolute start time.
 * It is also why the field order is pid, lstart, command and not the other way round — `command` is the
 * only field that can contain arbitrary spaces, so it has to be last for the parse below to be sound.
 */
function fromPs(runPs) {
  const r = runPs();
  if (!r || r.status !== 0 || typeof r.stdout !== "string") return null;
  const out = [];
  for (const line of r.stdout.split("\n")) {
    // lstart is `Mon Sep  1 08:21:53 2026` — a fixed shape, and anchoring on it is what separates the
    // pid from a command line that begins with a number.
    // uid sits between pid and lstart, and lstart's fixed shape is still what separates the numbers
    // from a command line that begins with one.
    const m = /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.*)$/.exec(line);
    if (!m) continue;
    out.push({ pid: Number(m[1]), cmd: m[4].trim(), startedAt: Date.parse(m[3]), uid: Number(m[2]) });
  }
  // A `ps` that exited 0 and printed NOTHING PARSEABLE has not read the box: this process is in that
  // listing, so an empty result is a broken instrument and must not read as an empty machine.
  return out.length ? out : null;
}

// ── WINDOWS: THE SAME CONTRACT, READ THROUGH POWERSHELL ─────────────────────────────────────────────────
//
// Windows has neither /proc nor ps. What it has on every supported version, with no administrator, is
// Windows PowerShell and the process list it reads from the system (Win32_Process). One row per process,
// fields separated by "|", the command line last because it is the only field that can hold a "|".
//
// THE START TIME IS PRINTED AS A NUMBER, never as a date: PowerShell writes dates in the machine's own
// locale, and a parse of that would read one day as another on half the machines it met. `ToFileTimeUtc`
// is the count of 100-nanosecond ticks since 1601, the same on every machine, and `windowsTicksToMs`
// turns it into the epoch milliseconds the rest of this file uses.
//
// The script holds no double quote, so no rule about quoting an argument can change what PowerShell
// receives. The output encoding is asked for inside a try: a machine locked to PowerShell's constrained
// mode refuses that line, and only a command line with non-ASCII characters in it suffers for it.
// One process as one row: the expression both the one-shot listing and the stamp reader below print, so a stamp read
// by either is the stamp the other reads.
const WINDOWS_ROW = "ForEach-Object { $c = $_.CreationDate; "
  + "'{0}|{1}|{2}|{3}|{4}' -f $_.ProcessId, $_.ParentProcessId, $(if ($c) { $c.ToFileTimeUtc() } else { '' }), "
  + "$_.SessionId, ($_.CommandLine -replace '\\s+', ' ') }";
const UTF8_OUT = "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}; ";

export function windowsProcessScript(pid = null) {
  const only = Number.isInteger(pid) && pid > 0 ? ` -Filter 'ProcessId=${pid}'` : "";
  return UTF8_OUT + `Get-CimInstance Win32_Process${only} | ` + WINDOWS_ROW;
}

/** Windows file time (100 ns ticks since 1601-01-01 UTC) to epoch milliseconds; NaN for anything else. */
export function windowsTicksToMs(ticks) {
  const t = String(ticks ?? "").trim();
  if (!/^\d{15,19}$/.test(t)) return NaN;
  return Number((BigInt(t) - 116444736000000000n) / 10000n);
}

/** The rows `windowsProcessScript` printed: `{pid, ppid, startedAt, session, cmd}`. Unparseable lines are skipped. */
export function parseWindowsRows(stdout) {
  const out = [];
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const m = /^(\d+)\|(\d*)\|(\d*)\|(\d*)\|(.*)$/.exec(line.trim());
    if (!m) continue;
    out.push({ pid: Number(m[1]), ppid: m[2] === "" ? null : Number(m[2]), startedAt: windowsTicksToMs(m[3]),
      session: m[4] === "" ? null : Number(m[4]), uid: null, cmd: m[5].trim() });
  }
  return out;
}

/** Windows: every process, or null when PowerShell could not be run or printed nothing it could parse. */
function fromWindows(runPowerShell) {
  const r = runPowerShell(windowsProcessScript());
  if (!r || r.status !== 0 || typeof r.stdout !== "string") return null;
  const out = parseWindowsRows(r.stdout);
  // As for `ps`: this process is in the listing, so an empty parse is an instrument that broke.
  return out.length ? out : null;
}

/**
 * Run one PowerShell script and capture what it prints. `windowsHide` because this is started from the
 * portal and the worker many times an hour, and a console program started by a process without a
 * console of its own opens a window.
 */
const defaultRunPowerShell = (script) =>
  spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });

/**
 * The same PowerShell run, without blocking the caller's event loop: resolves `{ status, stdout }` as
 * `spawnSync` would have returned them, or `{ status: null, stdout: "" }` when it could not start or ran past
 * its 30 s. For a caller that must not stall while PowerShell starts, which takes 0.4 to 1 s (measured 2026-12-05).
 */
const defaultRunPowerShellAsync = (script) => new Promise((resolve) => {
  let child;
  try {
    child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
  } catch { resolve({ status: null, stdout: "" }); return; }
  let stdout = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (d) => { if (stdout.length < 16 * 1024 * 1024) stdout += d; });
  const timer = setTimeout(() => { try { child.kill(); } catch { /* already gone */ } }, 30_000);
  timer.unref?.();
  child.once("error", () => { clearTimeout(timer); resolve({ status: null, stdout: "" }); });
  child.once("close", (status) => { clearTimeout(timer); resolve({ status, stdout }); });
});

// ── WINDOWS: ONE POWERSHELL THAT STAYS UP, FOR THE START STAMP OF EACH ENGINE TURN ────────────────────────────────────
//
// A turn's record names its program by pid and start stamp, and on Windows the stamp is read through PowerShell. Started
// once per read, PowerShell costs 0.4 to 1 s before it answers, and longer on a loaded machine: long enough that a turn
// cut off early ended before its stamp was read, so nothing named the program while it ran. This keeps one PowerShell up
// for the life of the process and asks it, a line per stamp, so only the first read pays the start.
//
// The reader prints the row `windowsProcessScript` prints, behind the request's number, and the row is read by the same
// parser: a stamp from the reader is the stamp a stop verifies against. A reply is taken only for the request whose
// number it carries, from the reader that request was sent to, and for the pid that request named; a number never
// repeats in one process, so a reply that arrives after its request was given up answers nothing.
//
// Where the reader cannot run (a machine that refuses its loop, or no PowerShell at all), it exits without answering, and
// every read from then on starts PowerShell once per read, as before. A reader that stops answering is ended and its
// unanswered reads are read that way; the next read starts a new reader. The script holds no double quote, for the
// reason `windowsProcessScript` gives.
export function windowsStampReaderScript() {
  return UTF8_OUT + "$rd = [Console]::In; $wr = [Console]::Out; "
    + "while ($null -ne ($line = $rd.ReadLine())) { $f = $line.Trim().Split(' '); $p = 0; $row = ''; "
    + "if ($f.Length -ge 2 -and [int]::TryParse($f[1], [ref]$p) -and $p -gt 0) { "
    + "try { $row = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $p) | " + WINDOWS_ROW + " | Select-Object -First 1 } "
    + "catch { $row = '' } }; $wr.WriteLine($f[0] + ':' + $row); $wr.Flush() }";
}

const defaultSpawnStampReader = () =>
  spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", windowsStampReaderScript()],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });

/** One pid's stamp from a PowerShell started for it alone: the read before the reader, and the reader's fallback. */
export async function oneShotWindowsStamp(pid, runPowerShellAsync = defaultRunPowerShellAsync) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const r = await runPowerShellAsync(windowsProcessScript(pid));
    const row = r && r.status === 0 ? parseWindowsRows(r.stdout).find((p) => p.pid === pid) ?? null : null;
    return row && Number.isFinite(row.startedAt) ? String(row.startedAt) : null;
  } catch { return null; }
}

// Request numbers rise across every reader this process starts.
let lastStampRequest = 0;

/**
 * A stamp reader: `read(pid)` resolves the pid's start stamp as `procStarttime` gives it, or null; it never rejects and
 * never blocks the event loop. `warm()` starts the reader and resolves true once it has answered. An idle reader holds
 * the process open for nothing: it and its pipes are unreferenced, and it ends when this process does.
 */
export function createWindowsStampReader({ spawnReader = defaultSpawnStampReader, oneShot = (pid) => oneShotWindowsStamp(pid), timeoutMs = 15_000 } = {}) {
  let child = null, buffer = "", broken = false;
  const pending = new Map();   // request number → { pid, child, resolve, timer }
  const stats = { started: 0, answered: 0, fellBack: 0 };
  // Read the one-shot way, one at a time in the order asked: each starts a PowerShell, and several at once stacked them
  // on a loaded machine while each turn's engine program started.
  let oneShots = Promise.resolve();
  const fallBack = (pid) => {
    stats.fellBack++;
    const next = oneShots.then(() => oneShot(pid)).catch(() => null);
    oneShots = next;
    return next;
  };
  const settle = (id, stamp) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id); clearTimeout(p.timer); p.resolve(stamp);
  };
  // The reads a reader was given and will not answer are read the one-shot way.
  const rescue = (owner) => {
    for (const [id, p] of [...pending]) if (p.child === owner) { pending.delete(id); clearTimeout(p.timer); fallBack(p.pid).then(p.resolve); }
  };
  const retire = (c) => { if (child === c) { child = null; buffer = ""; } try { c.kill(); } catch { /* already gone */ } rescue(c); };
  function start() {
    let c;
    try { c = spawnReader(); } catch { broken = true; return null; }
    if (!c || !c.stdin || !c.stdout) { broken = true; return null; }
    stats.started++;
    let answeredOnce = false;
    c.stdout.setEncoding?.("utf8");
    c.stdout.on("data", (d) => {
      if (child !== c) return;
      buffer += d;
      for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
        const line = buffer.slice(0, nl).replace(/\r$/, "");
        buffer = buffer.slice(nl + 1);
        const m = /^(\d+):(.*)$/.exec(line);
        const p = m ? pending.get(Number(m[1])) : null;
        if (!p || p.child !== c) continue;
        answeredOnce = true; stats.answered++;
        const row = parseWindowsRows(m[2]).find((r) => r.pid === p.pid);
        settle(Number(m[1]), row && Number.isFinite(row.startedAt) ? String(row.startedAt) : null);
      }
    });
    const ended = () => { if (child === c) { child = null; buffer = ""; if (!answeredOnce) broken = true; } rescue(c); };
    c.once("exit", ended);
    c.once("error", ended);
    c.stdin.on("error", () => { /* a reader that has gone; its exit rescues the reads */ });
    c.stderr?.resume?.();
    c.unref?.(); c.stdin.unref?.(); c.stdout.unref?.(); c.stderr?.unref?.();
    child = c; buffer = "";
    return c;
  }
  function read(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return Promise.resolve(null);
    if (broken) return fallBack(pid);
    const c = child ?? start();
    if (!c) return fallBack(pid);
    const id = ++lastStampRequest;
    return new Promise((resolve) => {
      // The read's own timer is what holds the process open while the read is outstanding; it is cleared the moment
      // the read is answered, so an idle reader holds nothing.
      const timer = setTimeout(() => retire(c), timeoutMs);
      pending.set(id, { pid, child: c, resolve, timer });
      try { c.stdin.write(`${id} ${pid}\n`); } catch { retire(c); }
    });
  }
  return {
    read,
    warm: () => read(process.pid).then((stamp) => stamp !== null),
    close: () => { if (child) retire(child); },
    get pid() { return child?.pid ?? null; },
    stats,
  };
}

let sharedStampReader = null;
/** This process's one Windows stamp reader, started on first use. */
export const windowsStampReader = () => (sharedStampReader ??= createWindowsStampReader());

const defaultRunPs = () =>
  spawnSync("ps", ["-Ao", "pid=,uid=,lstart=,command="], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });

export { defaultRunPs, defaultRunPowerShell, defaultRunPowerShellAsync };

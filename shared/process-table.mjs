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
export function windowsProcessScript(pid = null) {
  const only = Number.isInteger(pid) && pid > 0 ? ` -Filter 'ProcessId=${pid}'` : "";
  return "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}; "
    + `Get-CimInstance Win32_Process${only} | ForEach-Object { $c = $_.CreationDate; `
    + "'{0}|{1}|{2}|{3}|{4}' -f $_.ProcessId, $_.ParentProcessId, $(if ($c) { $c.ToFileTimeUtc() } else { '' }), "
    + "$_.SessionId, ($_.CommandLine -replace '\\s+', ' ') }";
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

const defaultRunPs = () =>
  spawnSync("ps", ["-Ao", "pid=,uid=,lstart=,command="], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });

export { defaultRunPs, defaultRunPowerShell, defaultRunPowerShellAsync };

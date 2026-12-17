// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHERE WATCHES AND THEIR FILINGS ARE KEPT, AND HOW A CHANGE TO THEM IS WRITTEN.
//
// Private state, so it lives in the workspace and never in the served pool:
//
//   <workspace>/watching/filings/<hash of office and number>.json        one shared record per filing
//   <workspace>/watching/watches/<hash of company>/<watch id>.json        one record per person's watch
//
// Every change to a filing, or to a watch on it, is a read-modify-write under that filing's lock, and every file is
// replaced whole by a rename, so a reader sees the old record or the new one and two writers never lose each
// other's change. A record that exists but cannot be read is a failure to look, never "no record": read as empty,
// the next check would start the filing over and its history would be lost without a word.

import { createHash } from "node:crypto";
import { mkdirSync, openSync, writeFileSync, closeSync, readFileSync, rmSync, readdirSync, existsSync } from "node:fs";
import { basename, join } from "node:path";
import { atomicWrite } from "../run-record.mjs";

export const WATCHING_DIR = "watching";
export const noticesDir = (root) => join(root, WATCHING_DIR, "notices");
export const receiptFile = (root, id) => join(noticesDir(root), `${id}.json`);
export const deliveryTestFile = (root) => join(root, WATCHING_DIR, "delivery-test.json");

const hash = (s, n = 32) => createHash("sha256").update(s).digest("hex").slice(0, n);

/** A record that exists and cannot be read. */
export class CouldNotLook extends Error {
  constructor(file, cause) { super(`a watch record could not be read: ${file}`); this.name = "CouldNotLook"; this.file = file; this.cause = cause; }
}

export const filingsDir = (root) => join(root, WATCHING_DIR, "filings");
export const filingFile = (root, key) => join(filingsDir(root), `${hash(key)}.json`);
/** The company a watch belongs to: the account, and for the shared Generic account its organisation too. */
export const companyKey = (account, organisation) => `${account}\0${account === "generic" ? (organisation ?? "") : ""}`;
export const watchesDir = (root, account, organisation) => join(root, WATCHING_DIR, "watches", hash(companyKey(account, organisation)));
export const watchFile = (root, w) => join(watchesDir(root, w.account, w.organisation), `${w.id}.json`);

/** The same person following the same filing in the same company is one watch, however the email was typed. */
export const watchIdOf = ({ account, organisation, email, filingKey }) =>
  hash(`${companyKey(account, organisation)}\0${String(email ?? "").trim().toLowerCase()}\0${filingKey}`, 24);

/** The record at `file`: null when there is none, CouldNotLook when there is one that cannot be read. */
export function load(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (e) { throw new CouldNotLook(file, e); }
}

// A portal or connector can restart before the worker. After an off pass, reading lists
// before the worker starts a fresh period could turn old activity into a new notice for
// another follower. A store with no previous period can use its first confirmed read.
// One pending filing must not hide another's activity. An unreadable record can
// appear only by its filename until the worker can read its key.
export function activityPeriod(root, enabled = true) {
  if (enabled !== true) return null;
  try {
    const period = load(join(root, WATCHING_DIR, "activity-period.json"));
    if (period !== null && period.state !== "on") return null;
    if (period?.pending === undefined) return () => true;
    if (!Array.isArray(period.pending)) return null;
    const held = new Set();
    for (const item of period.pending) {
      const key = typeof item?.key === "string" && item.key;
      const name = typeof item?.file === "string" && basename(item.file);
      if (!key && !name) return null;
      if (key) held.add(key);
      if (name) held.add(name);
    }
    return (key) => !held.has(key) && (!held.size || !held.has(basename(filingFile(root, key))));
  } catch (e) {
    if (e instanceof CouldNotLook) return null;
    throw e;
  }
}

export function save(file, record) {
  mkdirSync(join(file, ".."), { recursive: true });
  atomicWrite(file, `${JSON.stringify(record, null, 2)}\n`);
}

/** Every filing record's file. */
export function filingFiles(root) {
  try { return readdirSync(filingsDir(root)).filter((n) => n.endsWith(".json")).map((n) => join(filingsDir(root), n)); }
  catch (e) { if (e.code === "ENOENT") return []; throw e; }
}

function takeLock(file) {
  mkdirSync(join(file, ".."), { recursive: true });
  const lock = `${file}.lock`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lock, "wx");
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      return () => { try { rmSync(lock, { force: true }); } catch { /* already gone */ } };
    } catch {
      // Another writer may still be between open("wx") and writing its pid. An empty or
      // unreadable file proves nothing. Only a definitely dead process gives up its lock.
      let pid;
      try { pid = Number(readFileSync(lock, "utf8").trim()); } catch { continue; }
      if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return null;
      try { process.kill(pid, 0); return null; } catch (e) { if (e.code !== "ESRCH") return null; }
      // Serialize removal as well. Two contenders that read the same stale pid must never
      // let the slower one remove a new owner's lock after the faster one reclaimed it.
      const cleanup = `${lock}.cleanup`;
      let fd;
      try {
        fd = openSync(cleanup, "wx");
        if (Number(readFileSync(lock, "utf8").trim()) === pid) rmSync(lock, { force: true });
      } catch { return null; }
      finally {
        if (fd !== undefined) {
          closeSync(fd);
          try { rmSync(cleanup, { force: true }); } catch { /* already gone */ }
        }
      }
    }
  }
  return null;
}

/**
 * Run `fn` holding the filing's lock, waiting up to `waitMs` for it. Returns fn's result, or `{ busy: true }` when
 * the lock stayed taken.
 */
/**
 * Run `fn` holding the lock on `file`, waiting briefly for it; `{ busy: true }` when it stays taken. For a record two
 * processes write: a notice's receipt is written by the worker's pass and settled by the delivery service's call.
 */
export function withLockSync(file, fn, { waitMs = 2000 } = {}) {
  const until = Date.now() + waitMs;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let release = takeLock(file);
  while (!release && Date.now() < until) { Atomics.wait(pause, 0, 0, 25); release = takeLock(file); }
  if (!release) return { busy: true };
  try { return fn(); } finally { release(); }
}

/** `withLockSync` for work that awaits: the same lock file beside `file`, held across `fn`. */
export async function withLock(file, fn, { waitMs = 10_000, sleep = (t) => new Promise((r) => setTimeout(r, t)) } = {}) {
  const until = Date.now() + waitMs;
  let release = takeLock(file);
  while (!release && Date.now() < until) { await sleep(50); release = takeLock(file); }
  if (!release) return { busy: true };
  try { return await fn(); } finally { release(); }
}

export async function withFilingLock(root, key, fn, { waitMs = 5000, sleep = (t) => new Promise((r) => setTimeout(r, t)) } = {}) {
  const file = filingFile(root, key);
  const until = Date.now() + waitMs;
  let release = takeLock(file);
  while (!release && Date.now() < until) { await sleep(50); release = takeLock(file); }
  if (!release) return { busy: true };
  try { return await fn(file); } finally { release(); }
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE PASS OVER THE FILINGS SOMEBODY FOLLOWS: STOP THE WATCHES WHOSE PERSON LOST ACCESS, THEN READ EACH DUE FILING
// ONCE AND RECORD WHAT THE READ MEANS.
//
// A filing is read outside its lock, so a slow office never holds up a person starting or stopping a watch, and the
// result is recorded under the lock only if no other pass recorded an attempt meanwhile: two passes never record two
// reads of one interval. A filing whose record cannot be read is reported and left as it is, and the others go on: an
// interruption, like an unreadable record, belongs to its filing alone.
//
// EACH OFFICE WITHIN ITS ALLOWANCE (design, 2026-12-16). A pass reads each office through one source, so the EU token is
// fetched once and reused. Where the worker hands in a pacer, each source is read no faster than its spacing
// (limits.mjs). An office's first throttle ends that office's part of the pass: its remaining filings are not read,
// stay due and have no attempt counted, and the other office carries on. Where the throttle named a Retry-After, the
// worker's `holds` keep the office unread until then, across passes. The pass counts the requests each source sent,
// tokens included, and nothing else about them.

import { readFiling } from "./office-read.mjs";
import { afterCheck, isDue, recordActivity } from "./filing-state.mjs";
import { filingFiles, load, save, watchFile, withFilingLock, CouldNotLook } from "./store.mjs";
import { stopWatch } from "./watches.mjs";
import { retryAfterUntil } from "./limits.mjs";

/**
 * `sourceFor(office)` gives each office's source, asked once per office per pass; `intervalFor(source)` its schedule in
 * ms; `mayFollow(watch)` says whether the watch's person may still order a clearance in its company. `pace(sourceId)`,
 * where given, waits out that source's spacing before a read; `holds`, where given, is the worker's Map of source id to
 * the epoch ms before which a throttled source is not read. Returns what the pass did, for the log: `held` counts the
 * filings left due because their office was throttled, and `requests` the requests each source sent. `recorded`
 * includes failed attempts. Count those separately, and for each activity list checked count filings that still
 * have gaps, so a valid status never implies that every list was read. A shared `dueAt` keeps the US queue aligned
 * with its Board lookup. Observation times, pacing and retry limits still use the current clock.
 */
export async function checkPass(root, { sourceFor, intervalFor, mayFollow, now = () => new Date(), pace = null, holds = null, dueAt = null }) {
  const done = { read: 0, recorded: 0, statusFailed: 0, activityUnverified: {}, skipped: 0, off: 0, held: 0,
    couldNotLook: [], stopped: 0, events: [], requests: {} };
  const sources = new Map();
  const sourceOf = (office) => { if (!sources.has(office)) sources.set(office, sourceFor(office)); return sources.get(office); };
  const throttled = new Set();
  const pending = new Map();
  const dueForPass = (filing) => isDue(filing, filing.office === "US" && dueAt ? dueAt : now());
  for (const file of filingFiles(root)) {
    let filing;
    try { filing = load(file); } catch (e) { if (e instanceof CouldNotLook) { done.couldNotLook.push(file); continue; } throw e; }
    if (!filing) continue;

    // Access first: a person who lost it is stopped, sent nothing more, and keeps their history.
    for (const id of Object.keys(filing.followers)) {
      const watch = findWatch(root, filing, id);
      // Only an explicit no stops a watch: "could not look" (null) leaves it running.
      if (watch && (await mayFollow(watch)) === false) { await stopWatch(root, watch, { now: now(), reason: "access-lost" }); done.stopped += 1; }
    }
    try { filing = load(file); } catch { done.couldNotLook.push(file); continue; }
    if (!dueForPass(filing)) continue;

    const source = sourceOf(filing.office);
    // An office switched off in setup is read by nothing: no attempt is counted, so its watchers are not told their
    // checks were interrupted because an administrator chose to stop them.
    if (source?.off) { done.off += 1; continue; }
    // An office that said "too many" is not read again this pass, nor before its Retry-After: the filing stays due and
    // no attempt is counted, so nobody is told a check failed that was never made.
    const sid = source?.id ?? filing.office;
    if (throttled.has(sid) || (holds?.get(sid) ?? 0) > now().getTime()) { await hold(filing, source); continue; }
    if (!source?.batch || !source.available || source.office !== filing.office) {
      await check([filing], source, sid);
      continue;
    }
    const group = pending.get(source) ?? [];
    group.push({ file, attempts: filing.attempts });
    pending.set(source, group);
    if (group.length === source.batch.window) await flush(source, group);
  }
  for (const [source, group] of pending) await flush(source, group);
  for (const s of sources.values()) if (s?.id && typeof s.requestCount === "function") done.requests[s.id] = s.requestCount();
  return done;

  // A watch can stop, or another check can finish, while other filings join the group.
  async function flush(source, group) {
    pending.delete(source);
    const due = [];
    for (const { file, attempts } of group) {
      let current;
      try { current = load(file); } catch { done.couldNotLook.push(file); continue; }
      if (current && current.attempts === attempts && dueForPass(current)) due.push(current);
      else done.skipped += 1;
    }
    if (due.length) await check(due, source, source.id, source.batch);
  }

  // A hold on the status service leaves the filing due. The daily Board feed has its own allowance.
  async function hold(filing, source) {
    done.held += 1;
    const part = await source?.batch?.readBoard?.(filing.number, now);
    if (part) await record({ filing }, source, [part]);
  }

  // Pace each HTTP request once. All reads complete outside the filing locks.
  async function check(group, source, sid, batch = null) {
    const beforeRequest = async () => {
      if (throttled.has(sid)) return false;
      if (pace) await pace(sid);
      return true;
    };
    const onReply = (outcome) => {
      if (outcome.cause !== "throttled" || throttled.has(sid)) return;
      throttled.add(sid);
      const until = retryAfterUntil(outcome.retryAfter, now());
      if (until && holds) holds.set(sid, until);
    };

    const attempted = [];
    const size = batch?.size ?? 1;
    for (let i = 0; i < group.length; i += size) {
      if (!await beforeRequest()) {
        for (const filing of group.slice(i)) await hold(filing, source);
        break;
      }
      const filings = group.slice(i, i + size);
      const requests = filings.map(({ office, number }) => ({ office, number, kind: "application" }));
      let outcomes;
      if (filings.length > 1) {
        try { outcomes = await batch.read(requests, now); } catch { /* unreadable group, still check other sources */ }
      }
      for (const filing of filings) {
        const outcome = filings.length === 1 ? await readFiling(requests[0], { source, now })
          : outcomes?.get(filing.number) ?? { ok: false, kind: "incomplete", source: sid, cause: "unreadable-body" };
        onReply(outcome);
        attempted.push({ filing, outcome, at: now() });
      }
    }
    const parts = await batch?.readActivity(attempted.map((a) => a.filing.number), { beforeRequest, onReply, now });
    for (const attempt of attempted) await record(attempt, source, parts?.get(attempt.filing.number) ?? []);
  }

  async function record({ filing, outcome, at }, source, parts) {
    const key = `${filing.office}:${filing.number}`;
    if (outcome) done.read += 1;
    const r = await withFilingLock(root, key, (f) => {
      const current = load(f);
      if (!current || current.attempts !== filing.attempts) return { skipped: true };
      // Grouped replies cannot update the filing details verified on the last full read.
      if (outcome?.keepDetails && current.lastGood) {
        const { mark, owners, classes } = current.lastGood;
        outcome = { ...outcome, mark, owners, classes, detailsReadAt: current.lastGood.detailsReadAt ?? current.lastGood.readAt };
      }
      const result = outcome ? afterCheck(current, outcome, { now: at, intervalMs: intervalFor(source) }) : { filing: current, newEvents: [] };
      // One failed read leaves its own coverage unverified. Keep the others, with their own observation times.
      if (outcome && !outcome.ok && !source?.activityHeld?.(filing.number)) {
        for (const part of source?.activityParts ?? []) parts.unshift({ source: source.id, part, failed: true, at });
      }
      for (const part of parts) {
        const activity = recordActivity(result.filing, part, { now: part.at });
        result.filing = activity.filing;
        result.newEvents.push(...activity.newEvents);
      }
      save(f, result.filing);
      return result;
    });
    if (r.busy || r.skipped) { done.skipped += 1; return; }
    if (outcome) done.recorded += 1;
    if (outcome && !outcome.ok) done.statusFailed += 1;
    const checked = new Set([...(outcome?.activityExpected ?? []), ...parts.map((p) => p.part)]);
    for (const name of checked) {
      if (r.filing.activity?.[name]?.unverifiedSince) done.activityUnverified[name] = (done.activityUnverified[name] ?? 0) + 1;
    }
    done.events.push(...r.newEvents.map((e) => ({ filing: key, seq: e.seq, kind: e.kind, owed: e.owedTo.length })));
  }
}

/** A follower's watch record. Followers are found through the record of the company each one belongs to. */
function findWatch(root, filing, id) {
  const where = filing.followers[id]?.home;
  return where ? load(watchFile(root, { id, account: where.account, organisation: where.organisation })) : null;
}

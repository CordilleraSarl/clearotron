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
import { afterCheck, isDue } from "./filing-state.mjs";
import { filingFiles, load, save, watchFile, withFilingLock, CouldNotLook } from "./store.mjs";
import { stopWatch } from "./watches.mjs";
import { retryAfterUntil } from "./limits.mjs";

/**
 * `sourceFor(office)` gives each office's source, asked once per office per pass; `intervalFor(source)` its schedule in
 * ms; `mayFollow(watch)` says whether the watch's person may still order a clearance in its company. `pace(sourceId)`,
 * where given, waits out that source's spacing before a read; `holds`, where given, is the worker's Map of source id to
 * the epoch ms before which a throttled source is not read. Returns what the pass did, for the log: `held` counts the
 * filings left due because their office was throttled, and `requests` the requests each source sent.
 */
export async function checkPass(root, { sourceFor, intervalFor, mayFollow, now = () => new Date(), pace = null, holds = null }) {
  const done = { read: 0, recorded: 0, skipped: 0, off: 0, held: 0, couldNotLook: [], stopped: 0, events: [], requests: {} };
  const sources = new Map();
  const sourceOf = (office) => { if (!sources.has(office)) sources.set(office, sourceFor(office)); return sources.get(office); };
  const throttled = new Set();
  for (const file of filingFiles(root)) {
    let filing;
    try { filing = load(file); } catch (e) { if (e instanceof CouldNotLook) { done.couldNotLook.push(file); continue; } throw e; }
    if (!filing) continue;
    const key = `${filing.office}:${filing.number}`;

    // Access first: a person who lost it is stopped, sent nothing more, and keeps their history.
    for (const id of Object.keys(filing.followers)) {
      const watch = findWatch(root, filing, id);
      // Only an explicit no stops a watch: "could not look" (null) leaves it running.
      if (watch && (await mayFollow(watch)) === false) { await stopWatch(root, watch, { now: now(), reason: "access-lost" }); done.stopped += 1; }
    }
    try { filing = load(file); } catch { done.couldNotLook.push(file); continue; }
    if (!isDue(filing, now())) continue;

    const source = sourceOf(filing.office);
    // An office switched off in setup is read by nothing: no attempt is counted, so its watchers are not told their
    // checks were interrupted because an administrator chose to stop them.
    if (source?.off) { done.off += 1; continue; }
    // An office that said "too many" is not read again this pass, nor before its Retry-After: the filing stays due and
    // no attempt is counted, so nobody is told a check failed that was never made.
    const sid = source?.id ?? filing.office;
    if (throttled.has(sid) || (holds?.get(sid) ?? 0) > now().getTime()) { done.held += 1; continue; }
    if (pace) await pace(sid);
    const before = filing.attempts;
    const outcome = await readFiling({ office: filing.office, number: filing.number }, { source, now });
    done.read += 1;
    if (!outcome.ok && outcome.cause === "throttled") {
      throttled.add(sid);
      const until = retryAfterUntil(outcome.retryAfter, now());
      if (until && holds) holds.set(sid, until);
    }
    const r = await withFilingLock(root, key, (f) => {
      const current = load(f);
      if (!current || current.attempts !== before) return { skipped: true };
      const { filing: next, newEvents } = afterCheck(current, outcome, { now: now(), intervalMs: intervalFor(source) });
      save(f, next);
      return { newEvents };
    });
    if (r.busy || r.skipped) { done.skipped += 1; continue; }
    done.recorded += 1;
    done.events.push(...r.newEvents.map((e) => ({ filing: key, seq: e.seq, kind: e.kind, owed: e.owedTo.length })));
  }
  for (const s of sources.values()) if (s?.id && typeof s.requestCount === "function") done.requests[s.id] = s.requestCount();
  return done;
}

/** A follower's watch record. Followers are found through the record of the company each one belongs to. */
function findWatch(root, filing, id) {
  const where = filing.followers[id]?.home;
  return where ? load(watchFile(root, { id, account: where.account, organisation: where.organisation })) : null;
}

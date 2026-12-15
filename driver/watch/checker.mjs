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

import { readFiling } from "./office-read.mjs";
import { afterCheck, isDue } from "./filing-state.mjs";
import { filingFiles, load, save, watchFile, withFilingLock, CouldNotLook } from "./store.mjs";
import { stopWatch } from "./watches.mjs";

/**
 * `sourceFor(office)` gives each office's source; `intervalFor(source)` its schedule in ms; `mayFollow(watch)` says
 * whether the watch's person may still order a clearance in its company; `watchOf(id, filing)` finds a follower's
 * watch record. Returns what the pass did, for the log.
 */
export async function checkPass(root, { sourceFor, intervalFor, mayFollow, now = () => new Date() }) {
  const done = { read: 0, recorded: 0, skipped: 0, off: 0, couldNotLook: [], stopped: 0, events: [] };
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

    const source = sourceFor(filing.office);
    // An office switched off in setup is read by nothing: no attempt is counted, so its watchers are not told their
    // checks were interrupted because an administrator chose to stop them.
    if (source?.off) { done.off += 1; continue; }
    const before = filing.attempts;
    const outcome = await readFiling({ office: filing.office, number: filing.number }, { source, now });
    done.read += 1;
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
  return done;
}

/** A follower's watch record. Followers are found through the record of the company each one belongs to. */
function findWatch(root, filing, id) {
  const where = filing.followers[id]?.home;
  return where ? load(watchFile(root, { id, account: where.account, organisation: where.organisation })) : null;
}

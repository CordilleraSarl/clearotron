// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE FILING'S RECORD, AND WHAT ONE CHECK DOES TO IT. PURE: NO CLOCK, NO DISK, NO NETWORK.
//
// A filing is read once per interval however many people follow it, so its record is shared: the last good read,
// the last attempt, the current interruption, and a numbered list of events. Each person's watch is a follower of
// the record, with the status that person last knew. An event that obliges a notice names the followers it is owed
// to, and is saved in the same write as the read that caused it, so a restart can neither lose a change nor make it
// twice: the next check compares against the read that was saved with it.
//
// Events, each with a `seq` that only grows:
//   change          a status transition. Owed to each follower whose last-known status is not already the new one:
//                   a person who confirmed the filing already at the new status is not told of it as news.
//   interrupted     the filing's checks are interrupted (health.mjs). One per episode, owed to every follower.
//   recovered       the first valid read after an announced interruption, with the gap it closed. Owed to those the
//                   interruption was announced to who still follow.
//   source-changed  the source changed and its codes cannot be compared with the last: no notice; the filing's
//                   history says to check the office record.
//   gap             the checks stopped because the machine did: recorded when it runs again. No notice is owed for
//                   it: a stopped service promised nothing.

import { compareReads } from "./compare.mjs";
import { interruptionOf, HOUR_MS } from "./health.mjs";

export const FILING_VERSION = 1;

/** A new filing record, before its first read. */
export function newFiling({ office, number, source, at }) {
  return { version: FILING_VERSION, office, number, source, createdAt: at, lastGood: null, lastAttempt: null, nextAttemptAt: at,
    attempts: 0, interruption: null, seq: 0, events: [], followers: {} };
}

/** The read as the record keeps it: what a later comparison and a person's view need, nothing more. */
export function keptRead(r) {
  return { office: r.office, applicationNumber: r.applicationNumber, source: r.source, statusKey: r.statusKey, status: r.status,
    mark: r.mark ?? null, owners: r.owners ?? [], classes: r.classes ?? [], readAt: r.readAt, officeRecord: r.officeRecord ?? null,
    history: r.history ?? null, limitations: r.limitations ?? [] };
}

const iso = (t) => (t instanceof Date ? t.toISOString() : t);
const ms = (t) => (t instanceof Date ? t.getTime() : Date.parse(t));

/** The followers a change from one status to another is owed to, and their new last-known status. */
function owe(followers, transitions) {
  const known = Object.fromEntries(Object.entries(followers).map(([id, f]) => [id, f.knownKey]));
  return transitions.map((t) => {
    const owedTo = Object.keys(known).filter((id) => known[id] !== t.to.key).sort();
    for (const id of owedTo) known[id] = t.to.key;
    return { t, owedTo, known: { ...known } };
  });
}

/**
 * The record after one check. `outcome` is office-read.mjs's answer for this attempt; `now` its time; `intervalMs`
 * the source's schedule. Returns `{ filing, newEvents }`. The input is not changed.
 */
export function afterCheck(filing, outcome, { now, intervalMs, graceMs = HOUR_MS }) {
  const f = structuredClone(filing);
  const at = iso(now);
  const newEvents = [];
  const add = (e) => { f.seq += 1; const ev = { seq: f.seq, at, ...e }; f.events.push(ev); newEvents.push(ev); return ev; };

  // A machine that was down left attempts unmade. Said once, when it runs again, after this attempt's read.
  const gapFrom = f.lastAttempt?.at;
  const wasDown = gapFrom && ms(at) - ms(gapFrom) > 2 * intervalMs + graceMs;

  f.attempts += 1;
  f.lastAttempt = { at, kind: outcome.ok ? "ok" : outcome.kind, ...(outcome.ok ? {} : { cause: outcome.cause ?? outcome.reason ?? null }) };
  const throttled = !outcome.ok && outcome.kind === "temporary";
  const wait = throttled ? Math.min(intervalMs, Math.max(60_000, Number(outcome.retryAfter) * 1000 || 10 * 60_000)) : intervalMs;
  f.nextAttemptAt = new Date(ms(at) + wait).toISOString();

  if (outcome.ok) {
    const read = keptRead(outcome);
    const v = compareReads(f.lastGood, read);
    if (v.kind === "changed") {
      for (const { t, owedTo, known } of owe(f.followers, v.transitions)) {
        add({ kind: "change", from: t.from, to: t.to, source: t.source, owedTo });
        for (const id of Object.keys(f.followers)) f.followers[id].knownKey = known[id];
      }
    } else if (v.kind === "source-changed") {
      add({ kind: "source-changed", from: { source: f.lastGood.source, key: f.lastGood.statusKey }, to: { source: read.source, key: read.statusKey }, owedTo: [] });
      for (const id of Object.keys(f.followers)) f.followers[id].knownKey = read.statusKey;
    }
    if (v.kind === "first") for (const id of Object.keys(f.followers)) f.followers[id].knownKey ??= read.statusKey;
    if (v.kind !== "stale") f.lastGood = read;
    if (f.interruption) {
      const owedTo = f.interruption.owedTo.filter((id) => f.followers[id]);
      add({ kind: "recovered", interruption: f.interruption.seq, gap: { from: f.interruption.since, to: at }, owedTo });
      f.interruption = null;
    }
  } else if (!f.interruption) {
    const lastValidAt = f.lastGood?.readAt ?? f.createdAt;
    const h = interruptionOf({ lastValidAt, lastAttempt: f.lastAttempt, now: at, intervalMs, graceMs });
    if (h.interrupted) {
      const owedTo = Object.keys(f.followers).sort();
      const ev = add({ kind: "interrupted", reason: h.reason, since: h.since, lastValidAt, owedTo });
      f.interruption = { seq: ev.seq, since: h.since, reason: h.reason, owedTo };
    }
  }
  if (wasDown) add({ kind: "gap", from: gapFrom, to: at, owedTo: [] });
  return { filing: f, newEvents };
}

/** Is the filing due for its next attempt? Only a filing somebody follows is read. */
export const isDue = (filing, now) => Object.keys(filing.followers).length > 0 && ms(filing.nextAttemptAt) <= ms(iso(now));

/**
 * Add a follower whose last-known status is the record's latest. If the follower's own last-known status differs
 * (a resume across a gap), the difference is one change owed to that follower alone.
 */
export function follow(filing, watchId, { knownKey = null, home = null, now } = {}) {
  const f = structuredClone(filing);
  const latest = f.lastGood?.statusKey ?? null;
  const newEvents = [];
  if (knownKey && latest && knownKey !== latest) {
    f.seq += 1;
    const ev = { seq: f.seq, at: iso(now), kind: "change", from: { key: knownKey }, to: { key: latest, text: f.lastGood.status?.text ?? null, code: f.lastGood.status?.code ?? null, date: f.lastGood.status?.date ?? null },
      source: f.lastGood.source, acrossGap: true, owedTo: [watchId] };
    f.events.push(ev);
    newEvents.push(ev);
  }
  // `home` is the follower's company, for finding its watch record. It is never part of anyone's view.
  f.followers[watchId] = { knownKey: latest, sinceSeq: f.seq, home };
  return { filing: f, newEvents };
}

/** Remove a follower, returning the status it last knew so a resume can compare across the gap. */
export function unfollow(filing, watchId) {
  const f = structuredClone(filing);
  const knownKey = f.followers[watchId]?.knownKey ?? null;
  delete f.followers[watchId];
  if (f.interruption) f.interruption.owedTo = f.interruption.owedTo.filter((id) => id !== watchId);
  return { filing: f, knownKey, atSeq: f.seq };
}

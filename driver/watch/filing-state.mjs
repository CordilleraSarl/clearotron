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
//   activity        new entries in one of the office's lists (activity.mjs), after that list's silent baseline: one
//                   event per list and check, naming each new entry's key, owed to every follower at that moment. No
//                   notice kind exists for it yet, so it is shown in the person's history and sent to nobody.
//
// A read that carries the office's activity is recorded beside the status, in `activity`, one state per list: its
// entries each once, when it was last read whole, and since when it is unverified. A list the source supplies and a
// read lacks, or gives only in part, is unverified from that read until the next whole one: never "nothing new".

import { compareReads } from "./compare.mjs";
import { interruptionOf, HOUR_MS } from "./health.mjs";
import { ACTIVITY_PARTS, TIED_PARTS, activityOf, mergePart, unreadPart, scopeOf, tieOf } from "./activity.mjs";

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
    ...(r.detailsReadAt ? { detailsReadAt: r.detailsReadAt } : {}),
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
    // A stale reply is older than what is kept: its lists say nothing new, and it marks none of them unverified.
    if (v.kind !== "stale") recordParts(f, { source: outcome.source, parts: outcome.activity, expects: outcome.activityExpected }, at, add);
    // A read whose lists were withheld because the worker's own period says this filing still awaits its fresh start
    // marks it to start afresh at its next read with activity on (recordParts). A read made by a process that merely
    // has the switch off marks nothing: the worker's recorded period decides, and its off passes mark every filing.
    if (v.kind !== "stale" && f.activity && outcome.activityWithheld === true) f.activityOff = true;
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

/**
 * Record a read's activity parts on `f`, in place. `parts` is activityOf's answer (or a raw list); `expects` names the
 * parts this source supplies, so one it lacked is unverified rather than unchanged. A part another reader supplies is
 * left alone.
 */
function recordParts(f, { source, parts, expects = [] }, at, add) {
  const read = Array.isArray(parts) ? activityOf({ activity: parts }) ?? [] : [];
  // The first read with activity on after a time off: every list starts a fresh baseline before anything is compared,
  // so nothing that arrived while off is news.
  if (f.activityOff && (read.length || expects?.length)) {
    for (const a of Object.values(f.activity ?? {})) for (const k of FRESH_KEYS) delete a[k];
    delete f.activityOff;
  }
  const names = new Set(read.map((p) => p.part));
  f.activity ??= {};
  for (const p of read) {
    const before = f.events.length;
    const previous = f.activity[p.part];
    const merged = mergePart(previous, p, { at, seq: f.seq + 1, source });
    const { state } = merged;
    f.activity[p.part] = state;
    // A follower joining a running list might start without a complete read. Keep their first
    // real success, even for an empty list: later reads replace lastCompleteAt without an event.
    // A fresh filing baseline supersedes it and a resumed follower starts with a new record.
    if (p.complete) for (const follower of Object.values(f.followers)) {
      if (!(state.baselineAt < follower.since && follower.since <= at)) continue;
      follower.firstCompleteAt ??= {};
      follower.firstCompleteAt[p.part] ??= previous.lastCompleteAt >= follower.since ? previous.lastCompleteAt : at;
    }
    const entryOf = new Map(state.entries.map((e) => [e.key, e]));
    const sameEvent = tieAcross(f, p.part, state, at);
    const fresh = merged.fresh.filter((k) => !sameEvent.has(k)), late = merged.late.filter((k) => !sameEvent.has(k));
    const plain = fresh.filter((k) => !entryOf.get(k)?.correction), fixes = fresh.filter((k) => entryOf.get(k)?.correction);
    const everyone = Object.keys(f.followers).sort();
    if (plain.length && !state.span) add({ kind: "activity", part: p.part, entries: plain, late: late.filter((k) => plain.includes(k)), owedTo: everyone });
    if (plain.length && state.span) {
      // A list read forward: an entry is owed to a follower only when the office dates it on or after the day that
      // follower started; an earlier one is shown to them as what came before, never as news. One event per audience.
      const startDay = (id) => (typeof f.followers[id]?.since === "string" ? f.followers[id].since.slice(0, 10) : null);
      const groups = new Map();
      for (const k of plain) {
        const d = entryOf.get(k)?.date;
        // An undated entry reaches here only in a proceeding already on everyone's record: it cannot be placed before
        // anyone's start, so it is owed to every follower, its date left unknown.
        const owed = everyone.filter((id) => !startDay(id) || !d || d >= startDay(id));
        const g = owed.join("\u0000");
        if (!groups.has(g)) groups.set(g, { owed, keys: [] });
        groups.get(g).keys.push(k);
      }
      for (const { owed, keys } of groups.values()) {
        add({ kind: "activity", part: p.part, entries: keys, late: late.filter((k) => keys.includes(k)), owedTo: owed,
          ...(owed.length < everyone.length ? { shownTo: everyone } : {}) });
      }
    }
    if (fixes.length) {
      // A correction is shown to every follower and owed only to one who was owed an entry it may concern before this
      // read: news of a proceeding they were told about. Nothing it concerns is inferred beyond its scope.
      const scopes = new Set(fixes.map((k) => scopeOf(entryOf.get(k))).filter(Boolean));
      // The history and the Board's list name one proceeding alike, so an entry owed in either counts.
      const told = new Set();
      const lists = new Set([p.part, TIED_PARTS[p.part]].filter(Boolean));
      const anyEntry = (part, k) => (part === p.part ? entryOf.get(k) : f.activity[part]?.entries.find((x) => x.key === k));
      for (const e of f.events.slice(0, before)) {
        if (e.kind !== "activity" || !lists.has(e.part) || e.correction) continue;
        if (e.entries.some((k) => scopes.has(scopeOf(anyEntry(e.part, k) ?? {})))) for (const id of e.owedTo) if (f.followers[id]) told.add(id);
      }
      add({ kind: "activity", part: p.part, correction: true, entries: fixes, late: late.filter((k) => fixes.includes(k)), owedTo: [...told].sort(), shownTo: everyone });
    }
  }
  for (const part of expects ?? []) {
    if (names.has(part) || !ACTIVITY_PARTS.includes(part)) continue;
    f.activity[part] = unreadPart(f.activity[part], { at }) ?? { baselineAt: null, lastReadAt: null, lastCompleteAt: null, unverifiedSince: at, entries: [] };
  }
  if (!Object.keys(f.activity).length) delete f.activity;
}

/**
 * Tie each entry first kept in this read to its twin in the other list, where design's rule ties them: one event seen
 * in the filing's history and in the Board's own list. Both entries and their sources stay; each names the other in
 * `tiedTo`. Returns the keys of this read's entries whose event is already on the record, which are no news.
 */
function tieAcross(f, part, state, at) {
  const other = TIED_PARTS[part] && f.activity?.[TIED_PARTS[part]];
  const known = new Set();
  if (!other) return known;
  const pool = new Map();
  for (const e of other.entries) {
    const t = !e.tiedTo && tieOf(e);
    if (t) { if (!pool.has(t)) pool.set(t, []); pool.get(t).push(e); }
  }
  for (const e of state.entries) {
    if (e.firstSeenAt !== at || e.tiedTo) continue;
    const twin = pool.get(tieOf(e))?.shift();
    if (!twin) continue;
    e.tiedTo = { part: TIED_PARTS[part], key: twin.key };
    twin.tiedTo = { part, key: e.key };
    known.add(e.key);
  }
  return known;
}

/**
 * The record after one read of activity by a reader of its own (the Board's), held under the filing's lock like a
 * check. `read` is `{ source, part, complete, through, entries }` for one part, or `{ source, part, failed: true }`
 * when the reader could not read it. Returns `{ filing, newEvents }`. The input is not changed.
 */
export function recordActivity(filing, read, { now }) {
  const f = structuredClone(filing);
  const at = iso(now);
  const newEvents = [];
  const add = (e) => { f.seq += 1; const ev = { seq: f.seq, at, ...e }; f.events.push(ev); newEvents.push(ev); return ev; };
  const { source, failed, skipped, ...part } = read ?? {};
  // A reader with no day left to read changes nothing: what was verified stays verified, and nothing is unverified.
  if (!ACTIVITY_PARTS.includes(part.part) || skipped === true) return { filing: f, newEvents };
  recordParts(f, { source, parts: failed ? [] : [part], expects: [part.part] }, at, add);
  return { filing: f, newEvents };
}

/**
 * The record when activity is switched on again after a time off: every list starts a fresh, silent baseline, as for
 * a new watch. Its entries stay, so earlier events and starting points still read, but nothing about coverage is
 * carried in: no baseline, no span of days read, no gap, no failure. Nothing that arrived while off becomes news,
 * and the Board's days are asked for from the new start only. The input is not changed.
 */
export function freshBaseline(filing) {
  const f = structuredClone(filing);
  for (const a of Object.values(f.activity ?? {})) for (const k of FRESH_KEYS) delete a[k];
  delete f.activityOff;
  return f;
}
const FRESH_KEYS = Object.freeze(["baselineAt", "span", "missing", "failedSince", "unverifiedSince", "firstReadAt", "lastCompleteAt", "through"]);

/**
 * The record marked to start its lists afresh at the next read made with activity on: what a pass with activity off
 * does to every filing that kept lists, so the mark is there whichever process reads it next. The input is not changed.
 */
export function markActivityOff(filing) {
  if (!filing?.activity || filing.activityOff) return filing;
  return { ...structuredClone(filing), activityOff: true };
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
  f.followers[watchId] = { knownKey: latest, sinceSeq: f.seq, home, since: iso(now) };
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

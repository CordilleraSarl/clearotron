// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE PERSON'S WATCH ON ONE FILING: START, STOP, RESUME, READ, AND WHAT THAT PERSON SEES.
//
// A watch is keyed by company, person and filing, so the same person adding the same filing again finds the watch
// they have, and another person follows it independently. Its start is the first verified status, kept silently:
// nothing is announced for history that came before it. If the office's record changed between the preview a
// person confirmed and the moment they confirm it, nothing is saved and the new evidence is returned to be shown.
//
// A person sees only their own watch: the changes owed to it, and the filing's history while they followed it. A
// shared read never shows that anyone else follows the filing. Stopping ends that person's checks and keeps their
// history; resuming is explicit, and compares the status they last knew with the one now. Who may follow is the
// caller's question (the same permission that orders a clearance in that company), asked again on resume.

import { isDeepStrictEqual } from "node:util";
import { normaliseApplicationNumber, filingKey } from "./application-number.mjs";
import { newFiling, afterCheck, follow, unfollow, freshBaseline } from "./filing-state.mjs";
import { activityPeriod, load, save, watchFile, watchIdOf, withFilingLock, withLockSync, filingFile } from "./store.mjs";
import { activityLine, ACTIVITY_PARTS, personalCoverage, provenRepeats } from "./activity.mjs";
import { statusWording } from "./sources/uspto-tsdr-batch.mjs";

export const WATCH_VERSION = 1;
const MAX_READ_MARKS = 500;

const iso = (t) => (t instanceof Date ? t.toISOString() : t);
const readyForActivity = (root, key, enabled) => activityPeriod(root, enabled)?.(key) === true;
// The filing or its owners can change without a new status. Compare the details the person saw.
const sameEvidence = (a, b) => a.office === b.office && a.applicationNumber === b.applicationNumber
  && a.mark === b.mark && isDeepStrictEqual(a.owners, b.owners)
  && a.statusKey === b.statusKey && a.status?.text === b.status?.text && a.status?.date === b.status?.date;

/** The watch a person would have on a filing, whether or not it exists yet. */
export function watchKey({ account, organisation = null, email }, { office, number }) {
  const n = normaliseApplicationNumber(office, number);
  if (!n.ok) return { ok: false, reason: n.reason, expected: n.expected };
  const key = filingKey(n);
  return { ok: true, office: n.office, number: n.number, filingKey: key, id: watchIdOf({ account, organisation, email, filingKey: key }) };
}

/**
 * Start watching. `who` is `{ account, organisation, email }`; `read` is a fresh office read made at confirmation;
 * `preview` the read the person confirmed. Returns `{ started }`, `{ existing }`, `{ stopped }` (resume it instead),
 * `{ changed }` (the new evidence, nothing saved), `{ refused }` or `{ busy }`.
 */
export async function startWatch(root, who, { preview, read, now, intervalMs,
  // On when the read was made with activity on: it carries lists, or names those its source reads.
  activity = Array.isArray(read?.activity) || Boolean(read?.activityExpected?.length) }) {
  if (!read?.ok) return { refused: read };
  const k = watchKey(who, { office: read.office, number: read.applicationNumber });
  if (!k.ok) return { refused: k };
  if (preview && !sameEvidence(preview, read)) return { changed: read };
  return withFilingLock(root, k.filingKey, (file) => {
    // The period may have changed while confirmation waited for this filing.
    // A pending reset permits a status read only, including for a new follower.
    // The worker's period controls resets. A disabled portal or connector
    // withholds lists from its own user without resetting an active filing.
    const active = readyForActivity(root, k.filingKey, true);
    const ready = activity === true && active;
    const shell = { id: k.id, account: who.account, organisation: who.organisation ?? null };
    const existing = load(watchFile(root, shell));
    if (existing?.state === "active") return { existing: shown(existing, ready) };
    if (existing?.state === "stopped") return { stopped: shown(existing, ready) };
    let filing = load(file) ?? newFiling({ office: k.office, number: k.number, source: read.source, at: iso(now) });
    // A start reads the status and history, never the documents or the Board, so it never postpones the check the
    // filing's other followers are already due: their read of every list stays at its time.
    const due = Object.keys(filing.followers ?? {}).length ? filing.nextAttemptAt : null;
    const observed = ready ? read : { ...read, activity: null, activityExpected: [], activityWithheld: !active };
    ({ filing } = afterCheck(filing, observed, { now, intervalMs }));
    if (due && filing.nextAttemptAt > due) filing.nextAttemptAt = due;
    ({ filing } = follow(filing, k.id, { now, home: { account: who.account, organisation: who.organisation ?? null } }));
    const watch = {
      version: WATCH_VERSION, id: k.id, account: who.account, organisation: who.organisation ?? null,
      email: String(who.email).trim().toLowerCase(), office: k.office, number: k.number, filingKey: k.filingKey,
      // A notice goes only to an address its sign-in verified, and only through the assistant the watch was started
      // through: a local sign-in's address was typed, never proved, and stays in the watch list.
      emailVerified: who.emailVerified === true, agent: who.agent ?? null,
      ...(who.confirmedBy ? { confirmedBy: who.confirmedBy } : {}),
      state: "active", startedAt: iso(now), startKey: filing.lastGood.statusKey, startStatus: filing.lastGood.status ?? null,
      periods: [{ fromSeq: filing.seq, from: iso(now), toSeq: null, to: null }], read: [], knownKeyAtStop: null, stopReason: null,
      // Only a watch started with activity on has a starting point: the lists a filing kept from an earlier time on are
      // never copied into a start made without it.
      startedActivity: ready && !filing.activityOff ? startedActivityOf(filing, iso(now)) : null,
    };
    save(file, filing);
    save(watchFile(root, watch), watch);
    return { started: watch };
  });
}

/**
 * The office's entries on the filing's record when this person's watch started, copied into the watch so nothing read
 * later can change it: each list whole or not, and its entries as the office gave them. Null when no list was kept.
 * Nothing in it says who else follows the filing, since when, or what they were told.
 */
function startedActivityOf(filing, at) {
  if (!filing.activity) return null;
  const parts = {};
  // Every list the activity switch reads for this office is named, a list not yet read as not whole and empty.
  for (const part of ACTIVITY_PARTS.filter((p) => p.startsWith(`${String(filing.office).toLowerCase()}-`))) parts[part] = { complete: false, entries: [] };
  for (const [part, a] of Object.entries(filing.activity)) {
    parts[part] = {
      complete: !a.unverifiedSince && a.lastCompleteAt === at,
      // A history row tied to a Board entry is that entry's line, shown once under the Board.
      entries: a.entries.filter((x) => !(x.tiedTo?.part === "us-board" && part !== "us-board")).map((x) => ({ part, ...activityLine(filing.activity, x) })),
    };
  }
  return { at, parts };
}

/**
 * A watch as a reply gives it. With activity off nothing of the office's lists leaves this module: the saved starting
 * point stays on disk for when activity is on again, and the reply carries none.
 */
const shown = (w, activity) => (w && !activity ? { ...w, startedActivity: null } : w);

/** Stop a person's watch: their checks end, their history stays. `reason` is "requested" or "access-lost". */
export async function stopWatch(root, watch, { now, reason = "requested", activity = true }) {
  const r = await withFilingLock(root, watch.filingKey, (file) => stopLocked(root, file, watch, now, reason));
  return r?.stopped ? { ...r, stopped: shown(r.stopped, readyForActivity(root, watch.filingKey, activity)) } : r;
}

// A delivery claim is synchronous. A recognised denial here must survive a restoration before the next worker pass.
export function stopForLostAccess(root, watch, now) {
  const file = filingFile(root, watch.filingKey);
  return withLockSync(file, () => stopLocked(root, file, watch, now, "access-lost"));
}

// A start includes its own live confirmation. A resume is different: the filing can
// have been checked for someone else while this person was not following it.
function statusCheckedAt(filing, w) {
  const at = filing.lastGood?.readAt ?? null;
  return w.periods.length > 1 && at < w.periods.at(-1).from ? null : at;
}

function stopLocked(root, file, watch, now, reason) {
  const w = load(watchFile(root, watch));
  if (!w || w.state !== "active") return { stopped: w };
  const r = unfollow(load(file), w.id);
  w.state = "stopped";
  w.stopReason = reason;
  w.knownKeyAtStop = r.knownKey;
  w.lastCheckAtStop = statusCheckedAt(r.filing, w);
  w.periods[w.periods.length - 1] = { ...w.periods[w.periods.length - 1], toSeq: r.atSeq, to: iso(now) };
  save(file, r.filing);
  save(watchFile(root, w), w);
  return { stopped: w };
}

/** Resume a stopped watch, explicitly. A status that moved while it was stopped is one change owed to this watch. */
export async function resumeWatch(root, watch, { now, activity = true }) {
  const r = await withFilingLock(root, watch.filingKey, (file) => {
    const w = load(watchFile(root, watch));
    if (!w || w.state !== "stopped") return { resumed: w };
    const r = follow(load(file), w.id, { knownKey: w.knownKeyAtStop, now, home: { account: w.account, organisation: w.organisation } });
    w.state = "active";
    w.stopReason = null;
    w.periods.push({ fromSeq: r.filing.seq - r.newEvents.length, from: iso(now), toSeq: null, to: null });
    save(file, r.filing);
    save(watchFile(root, w), w);
    return { resumed: w, newEvents: r.newEvents };
  });
  const ready = readyForActivity(root, watch.filingKey, activity);
  return r?.resumed ? { ...r, resumed: shown(r.resumed, ready), ...(ready ? {} : { newEvents: (r.newEvents ?? []).filter((e) => e.kind !== "activity") }) } : r;
}

/** Mark one change as read, for this person only. A later change stays unread. */
export async function markRead(root, watch, seq, { activity = true } = {}) {
  return withFilingLock(root, watch.filingKey, (file) => {
    const w = load(watchFile(root, watch));
    // With activity off, an activity event is hidden, so it cannot be marked; a status change still can.
    const ready = readyForActivity(root, watch.filingKey, activity);
    const owed = (load(file)?.events ?? []).some((e) => e.seq === seq && e.owedTo?.includes(w.id) && (ready || e.kind !== "activity"));
    if (!owed) return { marked: false };
    if (!w.read.includes(seq)) w.read = [...w.read, seq].slice(-MAX_READ_MARKS);
    save(watchFile(root, w), w);
    return { marked: true };
  });
}

/** The saved entries an activity event names, in its order, each as the office gave it and with every source it came from. */
function entriesOf(filing, e, startDay, repeats = new Map()) {
  const all = filing.activity?.[e.part]?.entries ?? [];
  const late = new Set(e.late ?? []);
  // Against the day this person's watch began: the office's date only, so an entry dated that day is "on the start
  // day", never placed before or after the start within it.
  return e.entries.map((k) => all.find((x) => x.key === k)).filter(Boolean).map((x) => ({ ...activityLine(filing.activity, x), late: late.has(x.key),
    repeat: repeats.has(x.key), ...(startDay && x.date ? { beforeStart: x.date < startDay, onStartDay: x.date === startDay } : {}) }));
}

/**
 * The starting point of a watch that began before the office's lists were read (activity switched on later): what
 * each list held at its first read, as for a new watch, never dated back to when the watch began. Null when no list
 * has been read.
 */
/**
 * Each list whose first complete read came after this person's start (one the start did not hold whole, or one begun
 * afresh when activity was switched on again): what it held at that read, dated at that read.
 * This is distinct from the original watch start.
 */
export function firstReadActivityOf(filing, w, { activity = true } = {}) {
  if (!activity || filing.activityOff || w.state !== "active") return null;
  // A list whose first complete read came after this person's start: one their start did not hold whole, or one that
  // started afresh when activity was switched on again. A list their start already held, unchanged since, is theirs.
  return firstReadOf(filing, { after: w.periods?.at(-1)?.from ?? w.startedAt });
}

function firstReadOf(filing, { after = null } = {}) {
  if (!filing.activity) return null;
  const parts = {};
  let at = null;
  for (const [part, a] of Object.entries(filing.activity)) {
    // A list's first record is its first complete read, the silent baseline, dated at that read. A list never read
    // whole (a partial observation, or the Board's days, which no read makes whole) has none, and none is claimed.
    const first = a.baselineAt ?? null;
    if (!first || (after && first <= after)) continue;
    if (!at || first < at) at = first;
    parts[part] = {
      at: first,
      complete: true,
      // Never replace an entry as first read with a later Board match, link or reference.
      entries: a.entries.filter((x) => x.firstSeenAt <= first && x.firstSeq === 0 && !x.background)
        .map((x) => ({ part, ...activityLine({}, { ...x, ref: x.sources?.[0]?.ref ?? null, sources: x.sources?.slice(0, 1) ?? [] }) })),
    };
  }
  return at ? { at, parts } : null;
}

function earlierOf(filing, w, mine) {
  const startDay = startOf(w, Infinity);
  const from = (w.periods ?? []).at(-1)?.from;
  if (!filing.activity || !from) return [];
  const inEvents = new Set(mine.filter((e) => e.kind === "activity").flatMap((e) => e.entries));
  const out = [];
  for (const [part, a] of Object.entries(filing.activity)) {
    if (!a.span) continue;
    for (const x of a.entries) {
      if (!x.background || inEvents.has(x.key) || x.firstSeenAt < from) continue;
      // A watch from before lists were read takes their first read as its starting point; it is not shown twice.
      if (x.tiedTo?.part === "us-board" && part !== "us-board") continue;
      out.push({ part, ...activityLine(filing.activity, x), ...(startDay && x.date ? { beforeStart: x.date < startDay, onStartDay: x.date === startDay } : {}) });
    }
  }
  return out;
}

/**
 * A US status as the readers now give it: a wording kept before they read the office's link as its words is shown that
 * way, and one with any other markup is shown without wording. For every status a view shows, the one a watch started
 * from included. Read at each view; the record is not changed.
 */
export function statusShown(office, status) {
  if (office !== "US" || typeof status?.text !== "string") return status;
  return { ...status, text: statusWording(status.text) };
}

/** The day the watch period holding `seq` began, as a calendar day; with no such period, the latest one's. */
function startOf(w, seq) {
  const p = (w.periods ?? []).find((q) => seq > q.fromSeq && (q.toSeq === null || seq <= q.toSeq)) ?? w.periods?.[w.periods.length - 1];
  return typeof p?.from === "string" && /^\d{4}-\d{2}-\d{2}/.test(p.from) ? p.from.slice(0, 10) : null;
}


const within = (w, seq) => w.periods.some((p) => seq > p.fromSeq && (p.toSeq === null || seq <= p.toSeq));

/**
 * What this person sees of the filing: its latest status while they follow it, their last successful check, whether
 * their checks are interrupted, their own history and which of its changes they have not read.
 */
/**
 * What this person sees of the filing. With `activity` false (the rehearsal switch off), nothing of the office's lists
 * reaches the view, as in the first beta: no activity, unread activity, coverage, starting list or earlier record.
 */
export function viewOf(filing, w, { activity = true } = {}) {
  // A filing marked to start its lists afresh shows them as not yet read, until its next read with activity on.
  if (activity && filing.activityOff) filing = { ...filing, activity: freshBaseline(filing).activity };
  if (!activity) {
    const { activity: _a, ...plain } = filing;
    const v = viewOf({ ...plain, events: filing.events.filter((e) => e.kind !== "activity") }, { ...w, startedActivity: null });
    return { ...v, coverage: null, startedActivity: null, earlier: [] };
  }
  const mine = filing.events.filter((e) => e.owedTo?.includes(w.id) || e.shownTo?.includes(w.id) || ((e.kind === "source-changed" || e.kind === "gap") && within(w, e.seq)));
  // Unread is a change or new office activity this person has not read. An interruption or a recovery is shown, and
  // notified, but is no news about the filing and is never counted unread: nothing would be left to read in it.
  // US history a check kept a second time, in the other reader's form, and announced (activity.mjs `provenRepeats`) is
  // shown as it was recorded, flagged `repeat`, but is no news: an event carrying nothing else is a `replay`, never
  // unread. Worked out here at each view, so nothing recorded or sent is changed. An event with one genuine entry stays news.
  const repeats = new Map();
  const repeatsOf = (part) => repeats.get(part) ?? repeats.set(part, provenRepeats(filing.activity?.[part], part)).get(part);
  const replay = (e) => e.kind === "activity" && !e.correction && e.entries?.length > 0 && e.entries.every((k) => repeatsOf(e.part).has(k));
  const unread = mine.filter((e) => (e.kind === "change" || (e.kind === "activity" && !replay(e))) && e.owedTo?.includes(w.id) && !w.read.includes(e.seq)).map((e) => e.seq);
  const active = w.state === "active";
  // Each of the office's lists: when it was last read whole, and since when it is unverified. A list's entries are
  // resolved from the record by the keys an event owed to this person names; the baseline is nobody's news.
  const start = w.periods?.at(-1)?.from ?? w.startedAt;
  const coverage = active && filing.activity
    ? Object.fromEntries(Object.entries(filing.activity).map(([part, a]) => [part, personalCoverage(a, start)]))
    : null;
  return {
    id: w.id, office: w.office, number: w.number, state: w.state,
    status: active ? statusShown(filing.office, filing.lastGood?.status ?? null) : null,
    officeRecord: filing.lastGood?.officeRecord ?? null,
    lastSuccessfulCheck: active ? statusCheckedAt(filing, w) : w.lastCheckAtStop ?? null,
    interrupted: active && !!filing.interruption && filing.interruption.owedTo.includes(w.id),
    // Who else an event was owed or shown to is never part of anyone's view.
    events: mine.map(({ owedTo, shownTo, ...e }) => (e.kind === "activity"
      ? { ...e, owed: owedTo.includes(w.id), replay: replay(e), items: entriesOf(filing, e, startOf(w, e.seq), repeatsOf(e.part)) }
      : e.kind === "change" ? { ...e, from: statusShown(filing.office, e.from), to: statusShown(filing.office, e.to) } : e)),
    unread,
    coverage,
    // What the office's lists held when this watch started: shown under its start, never news and never unread. A
    // watch that began before lists were kept has none, and none is made up for it.
    startedActivity: w.startedActivity ?? null,

    // Entries first seen while this person followed, dated before their start or before verified coverage began, that
    // were nobody's news to them: shown with the office's date, never unread and never sent.
    earlier: active ? earlierOf(filing, w, mine) : [],
  };
}

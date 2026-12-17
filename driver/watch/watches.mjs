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
import { newFiling, afterCheck, follow, unfollow } from "./filing-state.mjs";
import { load, save, watchFile, watchIdOf, withFilingLock, withLockSync, filingFile } from "./store.mjs";

export const WATCH_VERSION = 1;
const MAX_READ_MARKS = 500;

const iso = (t) => (t instanceof Date ? t.toISOString() : t);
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
export async function startWatch(root, who, { preview, read, now, intervalMs }) {
  if (!read?.ok) return { refused: read };
  const k = watchKey(who, { office: read.office, number: read.applicationNumber });
  if (!k.ok) return { refused: k };
  if (preview && !sameEvidence(preview, read)) return { changed: read };
  return withFilingLock(root, k.filingKey, (file) => {
    const shell = { id: k.id, account: who.account, organisation: who.organisation ?? null };
    const existing = load(watchFile(root, shell));
    if (existing?.state === "active") return { existing };
    if (existing?.state === "stopped") return { stopped: existing };
    let filing = load(file) ?? newFiling({ office: k.office, number: k.number, source: read.source, at: iso(now) });
    ({ filing } = afterCheck(filing, read, { now, intervalMs }));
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
    };
    save(file, filing);
    save(watchFile(root, watch), watch);
    return { started: watch };
  });
}

/** Stop a person's watch: their checks end, their history stays. `reason` is "requested" or "access-lost". */
export async function stopWatch(root, watch, { now, reason = "requested" }) {
  return withFilingLock(root, watch.filingKey, (file) => stopLocked(root, file, watch, now, reason));
}

// A delivery claim is synchronous. A recognised denial here must survive a restoration before the next worker pass.
export function stopForLostAccess(root, watch, now) {
  const file = filingFile(root, watch.filingKey);
  return withLockSync(file, () => stopLocked(root, file, watch, now, "access-lost"));
}

function stopLocked(root, file, watch, now, reason) {
  const w = load(watchFile(root, watch));
  if (!w || w.state !== "active") return { stopped: w };
  const r = unfollow(load(file), w.id);
  w.state = "stopped";
  w.stopReason = reason;
  w.knownKeyAtStop = r.knownKey;
  w.lastCheckAtStop = r.filing.lastGood?.readAt ?? null;
  w.periods[w.periods.length - 1] = { ...w.periods[w.periods.length - 1], toSeq: r.atSeq, to: iso(now) };
  save(file, r.filing);
  save(watchFile(root, w), w);
  return { stopped: w };
}

/** Resume a stopped watch, explicitly. A status that moved while it was stopped is one change owed to this watch. */
export async function resumeWatch(root, watch, { now }) {
  return withFilingLock(root, watch.filingKey, (file) => {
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
}

/** Mark one change as read, for this person only. A later change stays unread. */
export async function markRead(root, watch, seq) {
  return withFilingLock(root, watch.filingKey, (file) => {
    const w = load(watchFile(root, watch));
    const owed = (load(file)?.events ?? []).some((e) => e.seq === seq && e.owedTo?.includes(w.id));
    if (!owed) return { marked: false };
    if (!w.read.includes(seq)) w.read = [...w.read, seq].slice(-MAX_READ_MARKS);
    save(watchFile(root, w), w);
    return { marked: true };
  });
}

const within = (w, seq) => w.periods.some((p) => seq > p.fromSeq && (p.toSeq === null || seq <= p.toSeq));

/**
 * What this person sees of the filing: its latest status while they follow it, their last successful check, whether
 * their checks are interrupted, their own history and which of its changes they have not read.
 */
export function viewOf(filing, w) {
  const mine = filing.events.filter((e) => e.owedTo?.includes(w.id) || ((e.kind === "source-changed" || e.kind === "gap") && within(w, e.seq)));
  // Unread is a change this person has not read. An interruption or a recovery is shown, and notified, but is no
  // change of status and is never counted unread: nothing would be left for the person to read in it.
  const unread = mine.filter((e) => e.kind === "change" && e.owedTo?.includes(w.id) && !w.read.includes(e.seq)).map((e) => e.seq);
  const active = w.state === "active";
  return {
    id: w.id, office: w.office, number: w.number, state: w.state,
    status: active ? filing.lastGood?.status ?? null : null,
    officeRecord: filing.lastGood?.officeRecord ?? null,
    lastSuccessfulCheck: active ? filing.lastGood?.readAt ?? null : w.lastCheckAtStop ?? null,
    interrupted: active && !!filing.interruption && filing.interruption.owedTo.includes(w.id),
    events: mine.map(({ owedTo, ...e }) => e),
    unread,
  };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHAT A PERSON DOES WITH THEIR WATCHES, WHICHEVER SURFACE THEY USE: THE PORTAL AND AN ASSISTANT ASK THE SAME THING.
//
// Every action is for `who`, `{ account, organisation, email, emailVerified, agent, admin }`. The surface stamps it from the
// signed-in person after its own permission check, never from a request's body. A watch id is looked for only among
// who's own watches in that company: another person's id, or another company's, is answered exactly as an id that does
// not exist. Reading a watch has no side effect; only `markWatchRead` changes a read marker, and only who's own.

import { join } from "node:path";
import { readdirSync } from "node:fs";
import { activityPeriod, load, watchesDir, filingFile, WATCHING_DIR, CouldNotLook } from "./store.mjs";
import { startWatch, stopWatch, resumeWatch, markRead, viewOf, firstReadActivityOf, watchKey, statusShown } from "./watches.mjs";
import { rehearsalActivityOn } from "./source-catalogue.mjs";
import { activityWords, coverageLines } from "./activity-words.mjs";
import { ACTIVITY_PARTS } from "./activity.mjs";
import { readFiling } from "./office-read.mjs";
import { channelOutcomes, receipts } from "./notices.mjs";
import { installationZone, lastCheckMessage, resumedMessage, sourceLink } from "./notice-packets.mjs";
import { deliverySince } from "./deliver.mjs";
import { HOUR_MS, DAY_MS } from "./health.mjs";

export const LIST_FILTERS = Object.freeze(["all", "unread", "interrupted", "stopped"]);
const WATCH_ID = /^[0-9a-f]{24}$/;
const emailOf = (who) => String(who.email ?? "").trim().toLowerCase();
const tryLoad = (file) => { try { return load(file); } catch (e) { if (e instanceof CouldNotLook) return null; throw e; } };
const intervalOf = (checks) => (checks === "daily" ? DAY_MS : HOUR_MS);

/** who's own watch with this id in who's company, or null: what is not theirs is not there. */
export function ownWatch(root, who, id) {
  if (!WATCH_ID.test(String(id ?? ""))) return null;
  const w = tryLoad(join(watchesDir(root, who.account, who.organisation ?? null), `${id}.json`));
  return w && w.email === emailOf(who) && w.account === who.account ? w : null;
}

/**
 * Filings in this report, for who in the report's company: each row of the list publish saved beside it, as saved, with
 * who's own watch on it matched on office and normalised number, never on a name. A row with no application number, or
 * one the office's reader would not take, offers no watch and says which (`refused`), as the Add step would.
 */
export function reportFilings(root, who, list) {
  return (Array.isArray(list?.rows) ? list.rows : []).map((r) => {
    const row = { office: r.office ?? null, applicationNumber: r.applicationNumber ?? null, registrationNumber: r.registrationNumber ?? null,
      mark: r.mark ?? null, owner: r.owner ?? null, status: r.status ?? null, uri: r.uri ?? null, document: r.document ?? null };
    if (!row.applicationNumber) return { ...row, number: null, watch: null, refused: "no-application-number" };
    const k = watchKey(who, { office: row.office, number: row.applicationNumber });
    if (!k.ok) return { ...row, number: null, watch: null, refused: k.reason };
    const w = ownWatch(root, who, k.id);
    return { ...row, number: k.number, watch: w ? { id: w.id, state: w.state } : null, refused: null };
  });
}

/** Every watch who has in their company, with each one's filing. */
function ownWatches(root, who) {
  let names = [];
  try { names = readdirSync(watchesDir(root, who.account, who.organisation ?? null)).filter((n) => n.endsWith(".json")); } catch { return []; }
  return names.map((n) => ownWatch(root, who, n.slice(0, -5))).filter(Boolean)
    .map((w) => ({ watch: w, filing: tryLoad(filingFile(root, w.filingKey)) })).filter((p) => p.filing);
}

const byEmail = (s) => s.via === null || s.via === "email";
/** Whether an email is what ended in `state`: read from the channels the agent reported where there are any, so the
 *  words never depend on the order they were reported in; otherwise from the one channel an earlier receipt named. */
export const emailIn = (send, state) => (send.channels?.length
  ? send.channels.some((c) => c.via.trim().toLowerCase() === "email" && c.state === state)
  : send.state === state && byEmail(send));

/** What the delivery service last reported for each of a watch's notices, by event: the watch list's send line, and
 *  each channel the agent reported on with its own outcome. */
function sendResults(allReceipts, watch) {
  const byEvent = new Map();
  for (const r of allReceipts) {
    if (!r.watches?.includes(watch.id)) continue;
    const send = { state: r.state, via: r.sent?.via ?? r.attempts?.at(-1)?.via ?? null, at: r.sent?.at ?? r.updatedAt, channels: channelOutcomes(r) };
    // An unconfirmed send names the email only where an email is what is unconfirmed. Any other channel, or none the agent
    // reported (a claim that expired), reads as the notice.
    if (send.state === "uncertain") send.message = (send.channels.length ? emailIn(send, "uncertain") : send.via === "email")
      ? "We can't confirm the email was sent. The change is saved." : "We can't confirm the notice was sent. The change is saved.";
    // One receipt can cover multiple filings. Each filing counts its events from one.
    for (const e of r.events ?? []) if (e.filing === watch.filingKey) byEvent.set(e.seq, send);
  }
  return byEvent;
}

/** The latest change this person was told about: its previous status, for "Previously …". */
const latestChange = (view) => [...view.events].reverse().find((e) => e.kind === "change") ?? null;

function activityEntry(saved, part, late = false, officeRecord = null, options = {}) {
  const { text, code, type, date, dates, proceeding, document, board, ref } = saved;
  const links = new Map();
  for (const link of [saved.link, ...(saved.sources ?? []).map((s) => s.link)].map(sourceLink)) {
    if (link) links.set(link.href, link);
  }
  const fallback = !links.size && sourceLink(officeRecord);
  if (fallback) links.set(fallback.href, fallback);
  const { message, displayLinks } = activityWords({ ...saved, part, late, link: sourceLink(saved.link),
    sources: (saved.sources ?? []).map((s) => ({ link: sourceLink(s.link) })) }, options);
  return { part, text, code, type, date, dates, proceeding, document, board, ref, late, message, displayLinks,
    publishedOn: saved.publishedOn ?? null, publishedLate: saved.publishedLate === true,
    beforeStart: saved.beforeStart === true, onStartDay: saved.onStartDay === true, background: saved.background === true,
    correction: saved.correction === true, repeat: saved.repeat === true, links: [...links.values()] };
}

// Only the copy recorded at this person's start can supply these entries and links. In particular,
// a missing part or an older watch without a snapshot cannot be filled from today's office record.
function startedActivity(snapshot, serial) {
  if (!snapshot) return null;
  const parts = Object.entries(snapshot.parts).map(([part, record]) => [part, {
    complete: record.complete === true, entries: record.entries.map((entry) => activityEntry(entry, part, false, null, { serial })),
  }]);
  return { at: snapshot.at, parts: Object.fromEntries(parts) };
}

// Only a complete first read has a dated record to display under its own source.
function firstReadRecord(snapshot, serial) {
  if (!snapshot) return null;
  const parts = {};
  let at = null;
  for (const [part, record] of Object.entries(snapshot.parts)) {
    // The first observation can be partial. Only a complete read sets the list's baseline.
    const first = record.complete === true ? record.at : null;
    if (!Number.isFinite(Date.parse(first))) continue;
    parts[part] = { at: first, entries: record.entries.map((entry) => activityEntry(entry, part, false, null, { serial })) };
    if (!at || Date.parse(first) < Date.parse(at)) at = first;
  }
  return at ? { at, parts } : null;
}

// Start with the personal events. The filing also holds the back catalogue and entries seen
// while this person was not following. Neither belongs in their history, list or Home row.
function personalActivity(filing, view, timeZone = installationZone()) {
  const indexes = new Map();
  const background = new Map();
  // Two reads can share the same timestamp. Check which entries were already in the saved start.
  const atStart = new Set(view.earlier.length
    ? Object.values(view.startedActivity?.parts ?? {}).flatMap((record) => record.entries.map((entry) => entry.key)) : []);
  const byKey = (part) => {
    if (!indexes.has(part)) {
      const saved = filing.activity?.[part]?.entries ?? [];
      indexes.set(part, new Map(saved.map((entry) => [entry.key, entry])));
    }
    return indexes.get(part);
  };
  const display = (entry, part) => activityEntry(entry, part, entry.late, view.officeRecord, {
    firstSeenAt: byKey(part).get(entry.key)?.firstSeenAt, timeZone, serial: view.number,
  });
  for (const entry of view.earlier) {
    if (!atStart.has(entry.key) && (entry.background || (entry.date && entry.beforeStart))) {
      background.set(entry.key, display(entry, entry.part));
    }
  }
  let latestActivity = null;
  const events = view.events.flatMap((event) => {
    if (event.kind !== "activity") return [event];
    const { seq, part, at } = event;
    const entries = [];
    // The office's history and the Board can report the same entry in either order. The
    // personal view resolves that pair to the Board's words, dates and both sources.
    const items = new Map(event.items.map((item) => [item.key, item]));
    for (const key of new Set(event.entries)) {
      const saved = byKey(part).get(key);
      if (!saved || !(saved.firstSeq > 0) || seq <= 0) continue;
      // One observation can produce separate events for its new lines and its corrections.
      if (saved.firstSeq !== seq && (!at || saved.firstSeenAt !== at)) continue;
      const twin = saved.tiedTo?.part === "us-board" ? saved.tiedTo : null;
      const item = items.get(twin?.key ?? key);
      if (!item) continue;
      const line = display(item, twin?.part ?? part);
      // This person's earlier Board history can first arrive in a later file. Keep that evidence
      // apart from their immutable start and from anything they could have been sent.
      if (line.part === "us-board" && event.owed === false && line.beforeStart) {
        background.set(item.key, line);
        continue;
      }
      if (event.owed !== false) latestActivity = line;
      entries.push(line);
    }
    return entries.length ? [{ seq, part, at, kind: "activity", owed: event.owed !== false, replay: event.replay === true, entries }] : [];
  });
  // Keep undated background after the dated entries. Publication and check days are separate evidence.
  const earlier = [...background.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return { events, latestActivity, earlier };
}

// A successful status read proves nothing about the office's other lists. Keep
// the dates, gaps and failed reader separate, even where a part has no record yet.
// The Board's forward span can have no missing days and still exclude earlier history.
function coverageOf(view, activity, filing, watch, timeZone = installationZone()) {
  if (!activity || view.office !== "US" || view.state !== "active") return null;
  const since = watch.periods?.at(-1)?.from ?? watch.startedAt;
  return Object.fromEntries(ACTIVITY_PARTS.map((part) => {
    const c = view.coverage?.[part];
    const warning = c?.failedSince ? "failed" : c?.missing?.length ? "gap" : c?.unverifiedSince ? "unverified"
      : c?.from ? "limited" : c?.complete ? null : "unchecked";
    const baseline = filing?.activity?.[part]?.baselineAt;
    const start = view.startedActivity?.parts?.[part]?.complete ? view.startedActivity.at : null;
    // A shared baseline counts only inside this period. When it predates the watch, use
    // the person's own complete start or first later success. Older records may prove
    // only the latest read. Never substitute the time the person subscribed.
    const first = filing.followers?.[watch.id]?.firstCompleteAt?.[part];
    const firstCompleteAt = c?.lastCompleteAt && [baseline, start, first, c.lastCompleteAt]
      .find((at) => at && at >= since && (!baseline || at >= baseline) && at <= c.lastCompleteAt);
    const state = { ...c, firstCompleteAt: firstCompleteAt ?? null, complete: warning === null, warning };
    const message = coverageLines(part, state, { timeZone }).join("\n");
    return [part, { ...state, message }];
  }));
}

// The office's date of an entry, for choosing the newest: an undated entry sorts before every dated one.
const officeDay = (entry) => entry?.date ?? "";

/**
 * The one event a row leads with, chosen once here so Home and the Watch list cannot disagree: this person's newest
 * unread change or activity in the order it was detected, or with nothing unread, their newest one already read. An
 * event that only repeats entries already held is never chosen, and inside an activity event only its genuine entries
 * count. They come newest office date first, the newest as `entry` and every one in `entries`: an entry found late
 * keeps its own older date, and the last entry walked can be the oldest in its batch.
 */
function headlineEvent(view, events) {
  const unread = new Set(view.unread);
  const shown = events.flatMap((e) => {
    if (e.kind === "change") return [{ e, entries: [] }];
    if (e.kind !== "activity" || e.owed === false || e.replay === true) return [];
    const entries = e.entries.filter((x) => x.repeat !== true);
    return entries.length ? [{ e, entries }] : [];
  });
  const pick = [...shown].reverse().find(({ e }) => unread.has(e.seq)) ?? shown.at(-1);
  if (!pick) return null;
  const { e } = pick;
  // Newest office date first; entries on one day keep the office's order. Every entry is sent, so a batch that mixes
  // kinds of entry shows them together rather than behind a count.
  const entries = pick.entries.map((x, i) => [x, i]).sort(([a, i], [b, j]) => officeDay(b).localeCompare(officeDay(a)) || i - j).map(([x]) => x);
  const entry = entries[0] ?? null;
  return { seq: e.seq, kind: e.kind, detectedAt: e.at ?? null, read: !unread.has(e.seq),
    date: e.kind === "change" ? e.to?.date ?? null : entry?.date ?? null,
    from: e.kind === "change" ? e.from ?? null : null, to: e.kind === "change" ? e.to ?? null : null,
    entry, entries, more: Math.max(0, entries.length - 1) };
}

/** Unread first, then the most recently detected, then by mark and number: one order for every surface. */
export const rowOrder = (a, b) => (b.unread > 0) - (a.unread > 0)
  || (b.headline?.detectedAt ?? "").localeCompare(a.headline?.detectedAt ?? "")
  || (a.mark ?? "").localeCompare(b.mark ?? "") || a.number.localeCompare(b.number);

function rowOf({ watch, filing }, sends, period) {
  const activity = period?.(watch.filingKey) ?? false;
  const v = viewOf(filing, watch, { activity });
  const { latestActivity, events } = personalActivity(filing, v);
  // A receipt for an activity-only notice must not appear on Home while activity is off.
  // A grouped receipt still belongs to each visible change it covers.
  // A failed or unconfirmed send is one whatever channel the agent used.
  const sent = v.events.map((e) => sends.get(e.seq)).filter(Boolean);
  return {
    id: watch.id, office: watch.office, number: watch.number, mark: filing.lastGood?.mark ?? null, state: watch.state,
    owners: filing.lastGood?.owners ?? [], officeRecord: v.officeRecord ?? null,
    status: v.status, unread: v.unread.length, interrupted: v.interrupted,
    sendFailed: sent.some((s) => s.state === "failed"), sendUnconfirmed: sent.some((s) => s.state === "uncertain"),
    lastSuccessfulCheck: v.lastSuccessfulCheck,
    headline: headlineEvent(v, events),
    // Kept as it was for the assistants that already read it. The screens lead with `headline`.
    latestActivity, coverage: coverageOf(v, !!period, filing, watch) ?? {},
  };
}

/**
 * who's watch list in their company. `filter` is one of LIST_FILTERS: `all` is the active watches. Counts are given for
 * every filter whichever is chosen, as the list's tabs show them.
 */
export function listWatches(root, who, { filter = "all", activity: enabled = rehearsalActivityOn() } = {}) {
  const period = activityPeriod(root, enabled);
  if (!LIST_FILTERS.includes(filter)) filter = "all";
  const all = receipts(root);
  const rows = ownWatches(root, who).map((p) => rowOf(p, sendResults(all, p.watch), period));
  const active = rows.filter((r) => r.state === "active");
  const pick = { all: active, unread: active.filter((r) => r.unread > 0), interrupted: active.filter((r) => r.interrupted), stopped: rows.filter((r) => r.state === "stopped") };
  const counts = Object.fromEntries(LIST_FILTERS.map((f) => [f, pick[f].length]));
  return { counts, filter, items: pick[filter].sort(rowOrder) };
}

/**
 * What Home shows across every company a person may watch in: each active filing with an unread change, an interrupted
 * check or a failed or unconfirmed send, with its company. `email` is the signed-in person's; `mayReach(account, organisation)` says
 * whether they may watch in that company now, asked of each company separately.
 */
export function personSummary(root, email, mayReach, { activity: enabled = rehearsalActivityOn() } = {}) {
  const period = activityPeriod(root, enabled);
  const me = String(email ?? "").trim().toLowerCase();
  const base = join(root, WATCHING_DIR, "watches");
  let dirs = [];
  try { dirs = readdirSync(base); } catch { dirs = []; }
  const all = receipts(root);
  const rows = [];
  for (const d of dirs) {
    let names = [];
    try { names = readdirSync(join(base, d)).filter((n) => n.endsWith(".json")); } catch { continue; }
    for (const n of names) {
      const watch = tryLoad(join(base, d, n));
      if (!watch || watch.email !== me || watch.state !== "active" || !mayReach(watch.account, watch.organisation ?? null)) continue;
      const filing = tryLoad(filingFile(root, watch.filingKey));
      if (filing) rows.push({ ...rowOf({ watch, filing }, sendResults(all, watch), period), account: watch.account, organisation: watch.organisation ?? null });
    }
  }
  const pick = (f) => rows.filter(f).sort(rowOrder);
  return { active: rows.length, unread: pick((r) => r.unread > 0), interrupted: pick((r) => r.interrupted), sendFailed: pick((r) => r.sendFailed),
    sendUnconfirmed: pick((r) => r.sendUnconfirmed) };
}

/** One company's unread changes, interrupted checks and failed or unconfirmed sends. */
export function watchSummary(root, who, { activity = rehearsalActivityOn() } = {}) {
  const { counts, items } = listWatches(root, who, { activity });
  return { counts, unread: items.filter((r) => r.unread > 0), interrupted: items.filter((r) => r.interrupted), sendFailed: items.filter((r) => r.sendFailed),
    sendUnconfirmed: items.filter((r) => r.sendUnconfirmed) };
}

/**
 * One of who's watches in full: the filing as they follow it, their history with each notice's send result, and the
 * details panel. Null when it is not theirs.
 */
export function watchDetail(root, who, id, options) {
  const record = personalWatchRecord(root, who, id, options);
  if (!record) return null;
  const { earlier, ...detail } = record;
  return earlier.length ? record : detail;
}

export function personalWatchRecord(root, who, id, { sourceFor = () => null, timeZone = installationZone(), activity: enabled = rehearsalActivityOn() } = {}) {
  const watch = ownWatch(root, who, id);
  if (!watch) return null;
  const period = activityPeriod(root, enabled);
  const activity = period?.(watch.filingKey) ?? false;
  const filing = tryLoad(filingFile(root, watch.filingKey));
  if (!filing) return null;
  const v = viewOf(filing, watch, { activity });
  const sends = sendResults(receipts(root), watch);
  const source = sourceFor(watch.office);
  const change = latestChange(v);
  const coverage = coverageOf(v, !!period, filing, watch, timeZone);
  const current = watch.periods.at(-1);
  const detailsAt = filing.lastGood?.detailsReadAt;
  const detailsReadAt = detailsAt >= (current?.from ?? watch.startedAt) && (!current?.to || detailsAt <= current.to) ? detailsAt : null;
  const partial = Object.values(coverage ?? {}).some((c) => !c.complete);
  const { events, earlier } = personalActivity(filing, v, timeZone);
  const original = watch.startedAt && v.startedActivity?.at === watch.startedAt && !v.startedActivity.fromFirstRead;
  // A personal restart belongs to this watch alone. Its negative sequence keeps it distinct from
  // filing events, so it can never acquire an unread mark or a delivery receipt.
  const history = events.map((e) => ({ ...e, read: !v.unread.includes(e.seq), send: sends.get(e.seq) ?? null }));
  for (const [i, period] of watch.periods.slice(1).entries()) {
    history.push({ kind: "resumed", seq: -(i + 1), at: period.from, read: true, send: null, message: resumedMessage(period.from, timeZone) });
  }
  history.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return {
    ...v, events, earlier, coverage, detailsReadAt,
    startedActivity: original ? startedActivity(v.startedActivity, v.number) : null,
    firstReadActivity: firstReadRecord(firstReadActivityOf(filing, watch, { activity }), v.number),
    lastSuccessfulCheckMessage: !partial && v.interrupted && v.lastSuccessfulCheck ? lastCheckMessage(v.lastSuccessfulCheck, timeZone) : null,
    mark: filing.lastGood?.mark ?? null, owners: filing.lastGood?.owners ?? [],
    previousStatus: change?.from ?? null, changedAt: change?.to?.date ?? null,
    source: { id: filing.source, label: source?.label ?? null, every: intervalOf(source?.checks), off: Boolean(source?.off),
      message: source?.off ? unavailableMessage(watch.office, who) : null },
    started: { at: watch.startedAt ?? null, status: statusShown(watch.office, watch.startStatus ?? null) },
    history,
    details: { account: watch.account, organisation: watch.organisation, classes: filing.lastGood?.classes ?? [],
      notifications: { address: watch.email, delivering: Boolean(deliverySince(root)) && watch.emailVerified === true } },
  };
}

const unavailableMessage = (office, who) => who.admin
  ? "Change sources and keys in terminal setup."
  : `${office} filings aren't being checked on this installation. Ask your administrator.`;

/** Keep the office's reason for callers that act on it and give both interfaces the same explanation. */
function refusalMessage(read, office, who) {
  if (read.kind === "unsupported-office" || read.reason === "international-registration") return "Only US and EU applications can be watched.";
  if (read.kind === "invalid-number") return read.reason === "registration-number"
    ? "This looks like a registration number. Enter the application number instead."
    : "Enter the application number as the office shows it: 8 digits for the US, up to 9 for the EU.";
  if (read.kind === "absent") return "The office has no application with this number. Check the number and try again.";
  if (read.kind === "unavailable-source" || read.reason === "no-credential") return unavailableMessage(office, who);
  if (read.kind === "denied") return `The office refused this installation's key. Ask your administrator to check the ${office} connection.`;
  if (read.kind === "temporary") return "The office didn't answer just now. Try again in a few minutes.";
  return "The office's answer didn't match this number, so nothing was started. Try again later.";
}

const withoutActivity = (read) => ({ ...read, activity: null, activityExpected: [] });

async function readFor({ office, number }, { sourceFor, now, who = {}, activity = true }) {
  const code = String(office ?? "").trim().toUpperCase();
  const source = sourceFor(code);
  const read = await readFiling({ office: code, number }, { source, now });
  if (read.ok && !activity) return { source, read: withoutActivity(read) };
  return { source, read: read.ok ? read : { ...read, message: refusalMessage(read, code, who) } };
}

/** Read the office's answer without writing a watch. */
export async function findFiling(filing, deps) {
  return (await readFor(filing, deps)).read;
}

// Check the period after the office answers, using the normalised filing from that
// answer. A reset can be pending even when this process has the switch turned on.
async function watchRead(root, who, filing, { sourceFor, now, activity = rehearsalActivityOn() }) {
  const { read, source } = await readFor(filing, { sourceFor, now, who });
  const key = read.ok ? watchKey(who, { office: read.office, number: read.applicationNumber }) : null;
  const ready = key?.ok && activityPeriod(root, activity)?.(key.filingKey) === true;
  return { read: read.ok && !ready ? withoutActivity(read) : read, source, key, activity: ready };
}

/** A preview includes only this person's own existing watch. The start operation checks again under the filing lock. */
export async function previewFor(root, who, filing, deps) {
  const { read, source, key } = await watchRead(root, who, filing, deps);
  const w = key?.ok ? ownWatch(root, who, key.id) : null;
  return { read, watch: w ? { id: w.id, state: w.state } : null,
    source: source ? { label: source.label ?? null, every: intervalOf(source.checks) } : null,
    notifications: { address: who.email, delivering: Boolean(deliverySince(root)) && who.emailVerified } };
}

// Action replies include the saved watch. With activity off, return read marks only for
// visible events, leaving the full set on disk for when checks resume.
function actionReply(root, result, activity) {
  const key = ["existing", "stopped", "resumed"].find((k) => result?.[k]?.read?.length);
  if (!key) return result;
  const watch = result[key];
  if (activityPeriod(root, activity)?.(watch.filingKey)) return result;
  const filing = tryLoad(filingFile(root, watch.filingKey));
  const visible = new Set((filing?.events ?? []).filter((e) => e.kind !== "activity" && e.owedTo?.includes(watch.id)).map((e) => e.seq));
  return { ...result, [key]: { ...watch, read: watch.read.filter((seq) => visible.has(seq)) } };
}

/**
 * Start watching the filing who confirmed. It is read again now; if the office's answer differs from what who
 * confirmed, nothing is saved and the new answer comes back to confirm.
 */
export async function startFor(root, who, { office, number, preview = null }, deps) {
  const { read, source, activity } = await watchRead(root, who, { office, number }, deps);
  if (!read.ok) return { refused: read, message: read.message };
  const result = await startWatch(root, who, { preview, read, activity, now: deps.now(), intervalMs: intervalOf(source?.checks) });
  return actionReply(root, result, activity);
}

/** Stop, resume and mark read: each only on who's own watch, and null when it is not theirs. */
export async function stopFor(root, who, id, { now, activity: enabled = rehearsalActivityOn() }) {
  const w = ownWatch(root, who, id);
  if (!w) return null;
  const activity = activityPeriod(root, enabled)?.(w.filingKey) ?? false;
  const result = await stopWatch(root, w, { now: now(), reason: "requested", activity });
  return actionReply(root, result, activity);
}
export async function resumeFor(root, who, id, { now, activity: enabled = rehearsalActivityOn() }) {
  const w = ownWatch(root, who, id);
  if (!w) return null;
  const activity = activityPeriod(root, enabled)?.(w.filingKey) ?? false;
  const result = actionReply(root, await resumeWatch(root, w, { now: now(), activity }), activity);
  const periods = result.resumed?.periods;
  return periods?.length > 1 ? { ...result, message: resumedMessage(periods.at(-1).from) } : result;
}
export async function markWatchRead(root, who, id, seq, { activity: enabled = rehearsalActivityOn() } = {}) {
  const w = ownWatch(root, who, id);
  if (!w) return null;
  const activity = activityPeriod(root, enabled)?.(w.filingKey) ?? false;
  return markRead(root, w, Number(seq), { activity });
}

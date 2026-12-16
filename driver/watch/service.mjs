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
import { load, watchesDir, filingFile, WATCHING_DIR, CouldNotLook } from "./store.mjs";
import { startWatch, stopWatch, resumeWatch, markRead, viewOf, watchKey } from "./watches.mjs";
import { readFiling } from "./office-read.mjs";
import { receipts } from "./notices.mjs";
import { installationZone, lastCheckMessage, resumedMessage } from "./notice-packets.mjs";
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

/** What the delivery service last reported for each of a watch's notices, by event: the watch list's send line. */
function sendResults(allReceipts, watch) {
  const byEvent = new Map();
  for (const r of allReceipts) {
    if (!r.watches?.includes(watch.id)) continue;
    const send = { state: r.state, via: r.sent?.via ?? r.attempts?.at(-1)?.via ?? null, at: r.sent?.at ?? r.updatedAt };
    if (send.state === "uncertain" && byEmail(send)) send.message = "We can't confirm the email was sent. The change is saved.";
    // One receipt can cover multiple filings. Each filing counts its events from one.
    for (const e of r.events ?? []) if (e.filing === watch.filingKey) byEvent.set(e.seq, send);
  }
  return byEvent;
}

/** The latest change this person was told about: its previous status, for "Previously …". */
const latestChange = (view) => [...view.events].reverse().find((e) => e.kind === "change") ?? null;

function rowOf({ watch, filing }, sends) {
  const v = viewOf(filing, watch);
  const email = [...sends.values()].filter(byEmail);
  return {
    id: watch.id, office: watch.office, number: watch.number, mark: filing.lastGood?.mark ?? null, state: watch.state,
    status: v.status, unread: v.unread.length, interrupted: v.interrupted,
    sendFailed: email.some((s) => s.state === "failed"), sendUnconfirmed: email.some((s) => s.state === "uncertain"),
    lastSuccessfulCheck: v.lastSuccessfulCheck,
  };
}

/**
 * who's watch list in their company. `filter` is one of LIST_FILTERS: `all` is the active watches. Counts are given for
 * every filter whichever is chosen, as the list's tabs show them.
 */
export function listWatches(root, who, { filter = "all" } = {}) {
  if (!LIST_FILTERS.includes(filter)) filter = "all";
  const all = receipts(root);
  const rows = ownWatches(root, who).map((p) => rowOf(p, sendResults(all, p.watch)));
  const active = rows.filter((r) => r.state === "active");
  const pick = { all: active, unread: active.filter((r) => r.unread > 0), interrupted: active.filter((r) => r.interrupted), stopped: rows.filter((r) => r.state === "stopped") };
  const counts = Object.fromEntries(LIST_FILTERS.map((f) => [f, pick[f].length]));
  return { counts, filter, items: pick[filter].sort((a, b) => b.unread - a.unread || (a.mark ?? "").localeCompare(b.mark ?? "") || a.number.localeCompare(b.number)) };
}

/**
 * What Home shows across every company a person may watch in: each active filing with an unread change, an interrupted
 * check or a failed or unconfirmed send, with its company. `email` is the signed-in person's; `mayReach(account, organisation)` says
 * whether they may watch in that company now, asked of each company separately.
 */
export function personSummary(root, email, mayReach) {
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
      if (filing) rows.push({ ...rowOf({ watch, filing }, sendResults(all, watch)), account: watch.account, organisation: watch.organisation ?? null });
    }
  }
  const pick = (f) => rows.filter(f);
  return { active: rows.length, unread: pick((r) => r.unread > 0), interrupted: pick((r) => r.interrupted), sendFailed: pick((r) => r.sendFailed),
    sendUnconfirmed: pick((r) => r.sendUnconfirmed) };
}

/** One company's unread changes, interrupted checks and failed or unconfirmed sends. */
export function watchSummary(root, who) {
  const { counts, items } = listWatches(root, who);
  return { counts, unread: items.filter((r) => r.unread > 0), interrupted: items.filter((r) => r.interrupted), sendFailed: items.filter((r) => r.sendFailed),
    sendUnconfirmed: items.filter((r) => r.sendUnconfirmed) };
}

/**
 * One of who's watches in full: the filing as they follow it, their history with each notice's send result, and the
 * details panel. Null when it is not theirs.
 */
export function watchDetail(root, who, id, { sourceFor = () => null, timeZone = installationZone() } = {}) {
  const watch = ownWatch(root, who, id);
  if (!watch) return null;
  const filing = tryLoad(filingFile(root, watch.filingKey));
  if (!filing) return null;
  const v = viewOf(filing, watch);
  const sends = sendResults(receipts(root), watch);
  const source = sourceFor(watch.office);
  const change = latestChange(v);
  // A personal restart belongs to this watch alone. Its negative sequence keeps it distinct from
  // filing events, so it can never acquire an unread mark or a delivery receipt.
  const history = v.events.map((e) => ({ ...e, read: !v.unread.includes(e.seq), send: sends.get(e.seq) ?? null }));
  for (const [i, period] of watch.periods.slice(1).entries()) {
    history.push({ kind: "resumed", seq: -(i + 1), at: period.from, read: true, send: null, message: resumedMessage(period.from, timeZone) });
  }
  history.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return {
    ...v,
    lastSuccessfulCheckMessage: v.interrupted && v.lastSuccessfulCheck ? lastCheckMessage(v.lastSuccessfulCheck, timeZone) : null,
    mark: filing.lastGood?.mark ?? null, owners: filing.lastGood?.owners ?? [],
    previousStatus: change?.from ?? null, changedAt: change?.to?.date ?? null,
    source: { id: filing.source, label: source?.label ?? null, every: intervalOf(source?.checks), off: Boolean(source?.off),
      message: source?.off ? unavailableMessage(watch.office, who) : null },
    started: { at: watch.startedAt ?? null, status: watch.startStatus ?? null },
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

async function readFor({ office, number }, { sourceFor, now, who = {} }) {
  const code = String(office ?? "").trim().toUpperCase();
  const source = sourceFor(code);
  const read = await readFiling({ office: code, number }, { source, now });
  return { source, read: read.ok ? read : { ...read, message: refusalMessage(read, code, who) } };
}

/** Read the office's answer without writing a watch. */
export async function findFiling(filing, deps) {
  return (await readFor(filing, deps)).read;
}

/** A preview includes only this person's own existing watch. The start operation checks again under the filing lock. */
export async function previewFor(root, who, filing, { sourceFor, now }) {
  const { read, source } = await readFor(filing, { sourceFor, now, who });
  const key = read.ok ? watchKey(who, { office: read.office, number: read.applicationNumber }) : null;
  const w = key?.ok ? ownWatch(root, who, key.id) : null;
  return { read, watch: w ? { id: w.id, state: w.state } : null,
    source: source ? { label: source.label ?? null, every: intervalOf(source.checks) } : null,
    notifications: { address: who.email, delivering: Boolean(deliverySince(root)) && who.emailVerified } };
}

/**
 * Start watching the filing who confirmed. It is read again now; if the office's answer differs from what who
 * confirmed, nothing is saved and the new answer comes back to confirm.
 */
export async function startFor(root, who, { office, number, preview = null }, { sourceFor, now }) {
  const { read, source } = await readFor({ office, number }, { sourceFor, now, who });
  if (!read.ok) return { refused: read, message: read.message };
  return startWatch(root, who, { preview, read, now: now(), intervalMs: intervalOf(source?.checks) });
}

/** Stop, resume and mark read: each only on who's own watch, and null when it is not theirs. */
export async function stopFor(root, who, id, { now }) {
  const w = ownWatch(root, who, id);
  return w ? stopWatch(root, w, { now: now(), reason: "requested" }) : null;
}
export async function resumeFor(root, who, id, { now }) {
  const w = ownWatch(root, who, id);
  if (!w) return null;
  const result = await resumeWatch(root, w, { now: now() });
  const periods = result.resumed?.periods;
  return periods?.length > 1 ? { ...result, message: resumedMessage(periods.at(-1).from) } : result;
}
export async function markWatchRead(root, who, id, seq) {
  const w = ownWatch(root, who, id);
  return w ? markRead(root, w, Number(seq)) : null;
}

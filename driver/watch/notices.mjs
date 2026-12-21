// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE NOTICES A WATCH OWES, AND A RECEIPT FOR EACH THAT SAYS WHAT HAPPENED TO IT.
//
// A saved change and a sent message are two facts, and a person must be able to tell which happened. So each notice
// has a receipt, keyed by the delivery id the existing notice records use, in one of five states:
//
//   saved      in the watch list only: no delivery is set up for this person, or their address is no destination
//   pending    handed to the delivery service's outbox, not yet confirmed
//   sent       confirmed, with the service's message identifier or a written proof of the send
//   failed     the service reported it could not send; kept for a retry
//   uncertain  handed over, and neither confirmed nor refused: reconciled, never sent a second time blindly
//
// A status change goes to one person. Where the courier supports activity, the changes and new office entries
// on a filing can share a packet. Keep the delivery route and the point at which mail became available separate.
// `watch-checks-interrupted` and `watch-checks-resumed`, one per person and company for every filing one episode on one
// source touched. Filings come due on their own clocks, so one rejected key interrupts them over many passes: an
// interruption or recovery notice is held until every filing that person follows on that source has been tried since
// the episode began, or until one interval and one pass have gone by, and then sent once for all of them. An event a
// notice already covers is never put in a second one. A change found on recovery is its own status-changed notice.
//
// Only events after delivery was set up for a person are sent: a new connection does not mail the whole history.
// Marking a change read never cancels its send.

import { activityDigest, holdsClaim } from "./delivery-claims.mjs";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { deliveryId } from "../notice-delivery.mjs";
import { noticesDir, receiptFile, companyKey, load, save, withLockSync, CouldNotLook } from "./store.mjs";
import { HOLD_MS, NOTICE_KINDS, completeEvents, episodeKey } from "./episodes.mjs";

export { noticesDir, receiptFile, HOLD_MS, NOTICE_KINDS };
export const RECEIPT_STATES = Object.freeze(["saved", "pending", "sent", "failed", "uncertain"]);

export const recipientKey = (w) => `${companyKey(w.account, w.organisation)}\u0000${w.email}`;
const ms = (t) => Date.parse(t);

const coveredKey = (recipient, filing, seq) => `${recipientKey(recipient)}\u0000${filing}:${seq}`;

/** The events the receipts already cover, for each person and company: none of them is put in a second notice. */
export function coveredBy(receiptList) {
  const covered = new Set();
  for (const r of receiptList) for (const e of r.events ?? []) covered.add(coveredKey(r.recipient, e.filing, e.seq));
  return covered;
}

// A correction follows the original Board entry. An extension without a proceeding
// number belongs to this filing alone.
function proceedingOf(row, number) {
  if (row?.proceeding) return `number:${row.proceeding}`;
  // The Board gives an extension no proceeding number. Its correction can have
  // only an entry type letter and the extension scope supplied by the reader.
  if (row?.scope != null) return row.scope === `EXT:${number}` ? "extension" : null;
  if (row?.ref?.startsWith("EXT:")) return row.ref.startsWith(`EXT:${number}:`) ? "extension" : null;
  if (row?.type === "EXT" || row?.board === "extension-request" || row?.board === "extension-decision") return "extension";
  return null;
}

function activityFor(filing, watch, event, prior) {
  if (event.part !== "us-board") return event.entries;
  const rows = new Map((filing.activity?.[event.part]?.entries ?? []).map((r) => [r.key, r]));
  if (!event.entries.some((key) => rows.get(key)?.correction)) return event.entries;
  const sent = new Set(), waiting = new Set(), delivered = new Map();
  for (const receipt of prior) {
    if (receipt.kind !== NOTICE_KINDS.activity || !receipt.watches?.includes(watch.id)
        || recipientKey(receipt.recipient) !== recipientKey(watch)) continue;
    for (const item of receipt.events) {
      if (item.filing === watch.filingKey) delivered.set(item.seq, { state: receipt.state, entries: item.entries });
    }
  }
  for (const old of filing.events) {
    if (old.seq >= event.seq || !old.owedTo?.includes(watch.id) || !["us-prosecution", "us-board"].includes(old.part)) continue;
    const receipt = delivered.get(old.seq);
    if (receipt?.state === "saved") continue;
    for (const key of receipt?.entries ?? old.entries) {
      let row = rows.get(key);
      if (old.part === "us-prosecution") {
        // A prior office-history event can have carried the Board's words. Only a
        // confirmed, reciprocal tie identifies the corresponding Board proceeding.
        const history = filing.activity[old.part]?.entries.find((entry) => entry.key === key);
        if (history?.tiedTo?.part !== event.part) continue;
        row = rows.get(history.tiedTo.key);
        if (row?.tiedTo?.part !== old.part || row.tiedTo.key !== key) continue;
      }
      const id = proceedingOf(row, filing.number);
      // An uncertain original may have reached the person. Its correction can stand
      // alone, whereas the original itself must never be repeated on that evidence.
      if (id && !row.correction) (receipt?.state === "sent" || receipt?.state === "uncertain" ? sent : waiting).add(id);
    }
  }
  // An earlier event may still be awaiting its first receipt, a retry, or confirmation.
  // Leave this correction uncovered so its own receipt can only follow that earlier send.
  for (const key of event.entries) {
    const row = rows.get(key), id = proceedingOf(row, filing.number);
    if (row?.correction && waiting.has(id)) return null;
  }
  return event.entries.filter((key) => !rows.get(key)?.correction || sent.has(proceedingOf(rows.get(key), filing.number)));
}

/**
 * The notices owed by `pairs` ([{ filing, watch }]) that no receipt covers yet. PURE. `deliverySince` is when delivery
 * was set up for watch notices (ISO, or null for never): earlier events are owed a place in the watch list only. Only a
 * watch whose sign-in address was verified when it started is sent anything. `now` decides whether a held
 * interruption or recovery notice is complete; without it every notice is complete.
 * Each notice: { id, kind, eventKey, recipient, agent, watches, events, at, deliverable }.
 */
export function owedWatchNotices(pairs, { deliverySince = null, now = null, holdMs = HOLD_MS, covered = new Set(),
  activityNotices = false, prior = [] } = {}) {
  const groups = new Map();
  const activity = new Map();
  const notices = [];
  const nowMs = now == null ? Infinity : ms(now instanceof Date ? now.toISOString() : now);
  const deliverable = (w, at) => Boolean(deliverySince) && ms(at) >= ms(deliverySince) && w.emailVerified === true;
  // When each person last had each of their followed filings on each source tried: a held notice is complete once
  // every one of them has been tried since its episode began.
  const tried = new Map();
  for (const { filing, watch: w } of pairs) {
    if (!filing.followers?.[w.id]) continue;
    const k = `${recipientKey(w)}\u0000${filing.source}`;
    if (!tried.has(k)) tried.set(k, []);
    tried.get(k).push(filing.lastAttempt?.at ? ms(filing.lastAttempt.at) : -Infinity);
  }
  for (const { filing, watch: w } of pairs) {
    const key = `${filing.office}:${filing.number}`;
    const mine = filing.events.filter((e) => e.owedTo?.includes(w.id) && !covered.has(coveredKey(w, key, e.seq)));
    const sendable = new Map(), held = new Set();
    for (const e of mine) {
      if (e.kind !== "activity" || activityNotices !== true || !deliverable(w, e.at)) continue;
      const entries = activityFor(filing, w, e, prior);
      if (!entries) held.add(e.seq);
      else if (entries.length) sendable.set(e.seq, entries);
    }
    // A status subject describes one filing. Set its group before visiting the
    // events, since a document can arrive before the status change.
    const mixed = sendable.size && mine.findLast((e) => e.kind === "change" && deliverable(w, e.at));
    let companion, changed;
    for (const e of mine) {
      if (held.has(e.seq)) continue;
      // Office reads in a pass are deliberately spaced. Group the uncovered events this
      // pass can deliver for this watch, even when the status and documents arrived apart.
      if (e.kind === "activity") {
        // Disabled delivery leaves a permanent saved receipt. Enabling a courier later cannot mail the backlog.
        // A normal status change still uses its existing route when the courier cannot render activity.
        const entries = sendable.get(e.seq);
        const send = Boolean(entries);
        const group = JSON.stringify([recipientKey(w), w.agent ?? null, send, send && mixed ? key : null]);
        if (!activity.has(group)) activity.set(group, { w, at: e.at, send, watches: new Set(), events: [] });
        const g = activity.get(group);
        if (send && mixed) companion = g;
        if (ms(e.at) < ms(g.at)) g.at = e.at;
        g.watches.add(w.id);
        // Freeze the exact subset at first handoff. A retry must not pick up a correction
        // just because another packet was finally confirmed while this one was pending.
        g.events.push({ filing: key, seq: e.seq, ...(entries ? { entries } : {}) });
        continue;
      }
      if (e.kind === "change") {
        const eventKey = `watch-change\u0000${key}\u0000${e.seq}`;
        const status = { id: deliveryId(eventKey, "watcher", recipientKey(w)), kind: NOTICE_KINDS.change, eventKey, recipient: recipientOf(w),
          agent: w.agent ?? null, watches: [w.id], events: [{ filing: key, seq: e.seq }], at: e.at, deliverable: deliverable(w, e.at) };
        notices.push(status);
        if (mixed === e) changed = status;
      } else if (e.kind === "interrupted" || e.kind === "recovered") {
        // One per person, company, kind and source, and for an interruption its reason: one episode, whatever pass
        // each filing's part of it fell in.
        const group = `${recipientKey(w)}\u0000${e.kind}\u0000${filing.source}\u0000${e.kind === "interrupted" ? e.reason : ""}`;
        if (!groups.has(group)) groups.set(group, { w, kind: e.kind, peers: `${recipientKey(w)}\u0000${filing.source}`, at: e.at, watches: [], events: [] });
        const g = groups.get(group);
        if (ms(e.at) < ms(g.at)) g.at = e.at;
        g.watches.push(w.id);
        g.events.push({ filing: key, seq: e.seq });
      }
    }
    if (companion) companion.status = changed;
  }
  for (const g of activity.values()) {
    const events = g.events.sort((a, b) => a.filing.localeCompare(b.filing) || a.seq - b.seq);
    const eventKey = `watch-activity\u0000${episodeKey(events)}`;
    const id = deliveryId(eventKey, "watcher", recipientKey(g.w));
    if (g.status) {
      g.status.activity = { id, events };
      continue;
    }
    notices.push({ id, kind: NOTICE_KINDS.activity, eventKey,
      recipient: recipientOf(g.w), agent: g.w.agent ?? null, watches: [...g.watches].sort(), events, at: g.at, deliverable: g.send });
  }
  for (const g of groups.values()) {
    const events = completeEvents(g, tried.get(g.peers), nowMs, holdMs);
    if (!events) continue;
    const eventKey = `watch-${g.kind}\u0000${episodeKey(events)}`;
    notices.push({ id: deliveryId(eventKey, "watcher", recipientKey(g.w)), kind: NOTICE_KINDS[g.kind], eventKey, recipient: recipientOf(g.w),
      agent: g.w.agent ?? null, watches: [...new Set(g.watches)].sort(), events, at: g.at, deliverable: deliverable(g.w, g.at) });
  }
  return notices.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
}

const recipientOf = (w) => ({ email: w.email, account: w.account, organisation: w.organisation ?? null });

/**
 * Record each owed notice's receipt once, and hand each deliverable one to the delivery service once. A notice with no
 * receipt gets one: `pending` when it is deliverable, `saved` otherwise. The receipt is written before the packet, and
 * marked handed over after it: a crash between the two leaves a pending receipt not yet handed over, which the next
 * pass hands over under the same id. The packet carries that id, so a service that saw it once can tell a repeat.
 * Returns the receipts created, the ids handed over, and the ids whose packet could not be written.
 */
export function recordNotices(root, notices, { now, handOff, packetOf, maySend = () => true, onWithdraw = () => {} }) {
  const created = [], handed = [], notHanded = [];
  const at = now instanceof Date ? now.toISOString() : now;
  for (const n of notices) {
    const file = receiptFile(root, n.id);
    // Under the receipt's lock, so a delivery service settling it meanwhile is never overwritten. A receipt that
    // stays locked is left for the next pass.
    withLockSync(file, () => {
      let r;
      try { r = load(file); } catch (e) { if (e instanceof CouldNotLook) return; throw e; }
      if (!r) {
        r = { version: 1, id: n.id, kind: n.kind, recipient: n.recipient, agent: n.agent ?? null, watches: n.watches, events: n.events, eventAt: n.at,
          ...(n.activity ? { activity: n.activity } : {}),
          state: n.deliverable ? "pending" : "saved", createdAt: at, updatedAt: at, handedOffAt: null, sent: null,
          attempts: n.accessLost ? [{ at, outcome: "withdrawn", via: null, why: "access-lost" }] : [] };
        save(file, r);
        created.push(r);
      }
      if (n.deliverable && r.state === "pending" && !r.handedOffAt) {
        // The last access check runs under the receipt lock after preparing the packet, for retries
        // too. A refusal cancels the send. An unreadable guest list leaves it pending for a later pass.
        let packet;
        try { packet = packetOf(n); } catch { notHanded.push(n.id); return; }
        const access = maySend(r.recipient);
        if (access === false) {
          onWithdraw(r);
          r.state = "saved";
          r.updatedAt = at;
          r.attempts.push({ at, outcome: "withdrawn", via: null, why: "access-lost" });
          save(file, r);
          return;
        }
        if (access !== true) { notHanded.push(n.id); return; }
        try { handOff(n.id, packet); } catch { notHanded.push(n.id); return; }
        if (r.kind === NOTICE_KINDS.activity) r.activityDigest = activityDigest({ title: packet.title, filings: packet.filings });
        if (r.activity) {
          if (packet.activity) r.activity.digest = activityDigest(packet.activity);
          else r.activity.disabled = true;
        }
        r.handedOffAt = at;
        r.updatedAt = at;
        save(file, r);
        handed.push(n.id);
      }
    });
  }
  return { created, handed, notHanded };
}

// ONE NOTICE, SEVERAL CHANNELS. The agent holding a notice's claim chooses how to reach the person, and may use more
// than one channel. Each channel's outcome is its own attempt, with its own evidence. The notice's state follows from
// its channels under the current claim: sent once any is sent; uncertain once any is uncertain and none is sent; failed,
// and so offered again, only when every channel failed. A later report never moves it back down that order, so a
// failure on one channel can never put a notice that went out, or might have, in front of a collector again.
//
// After a failure the notice may be claimed again at once, so a holder that has also sent on another channel reports
// both in one call (`outcomes`). After `sent` or `uncertain` nobody else can claim it, and the holder may add a channel
// it reports later. Under a new claim the channels start afresh; `attempts` keeps every one.
export const OUTCOMES = Object.freeze(["sent", "failed", "uncertain"]);
export const CHANNEL_MAX = 16;
const RANK = { failed: 1, uncertain: 2, sent: 3 };
const channelKey = (via) => String(via ?? "").trim().toLowerCase();

/** What each channel reported under the current claim, by channel key ("" for a report that named none). A receipt
 *  written before channels were kept reads its one outcome as the channel it named. */
function underClaim(r) {
  if (r.underClaim) return { ...r.underClaim };
  const last = r.attempts?.at(-1);
  return r.state === "sent" ? { [channelKey(r.sent?.via)]: "sent" }
    : (r.state === "failed" || r.state === "uncertain") && last && !last.why ? { [channelKey(last.via)]: r.state } : {};
}
/** An uncertainty the engine recorded itself (an expired claim, a packet that left the outbox unconfirmed) names no
 *  channel, and stands for every channel the agent has not reported. */
const engineUncertain = (r) => r.state === "uncertain" && Boolean(r.attempts?.at(-1)?.why);

/**
 * Settle a receipt from what the delivery service reported, for one channel (`outcome`, `via`) or several in one call
 * (`outcomes: [{ via, outcome, messageId, attestation }]`). `sent` needs a message identifier or a written proof; a
 * bare acknowledgement is refused. Several outcomes are recorded together or not at all. Returns `{ settled,
 * alreadySent, recorded }`, `{ refused }`, `{ unknown }` or `{ busy }`, held under the receipt's lock.
 */
export function settleNotice(root, id, opts) {
  const file = receiptFile(root, id);
  const out = withLockSync(file, () => settleLocked(file, id, opts));
  return out?.busy ? { busy: id } : out;
}

const NO_PROOF = "a send is confirmed only with a message identifier or a written proof of the send";

function settleLocked(file, id, { outcome, messageId = null, attestation = null, via = null, outcomes = null, now = new Date(), caller, removePacket }) {
  const r = load(file);
  if (!r) return { unknown: id };
  const at = now instanceof Date ? now.toISOString() : now;
  const reports = outcomes ?? [{ outcome, messageId, attestation, via }];
  if (!Array.isArray(reports) || !reports.length) return { refused: "outcomes lists at least one channel" };
  const keys = new Set();
  for (const x of reports) {
    if (!OUTCOMES.includes(x?.outcome)) return { refused: `unknown outcome: ${x?.outcome}` };
    if (x.outcome === "sent" && !String(x.messageId ?? "").trim() && !String(x.attestation ?? "").trim()) return { refused: NO_PROOF };
    if (outcomes) {
      if (!channelKey(x.via) || String(x.via).trim().length > 100) return { refused: "each outcome names its channel in via, at most 100 characters" };
      if (keys.has(channelKey(x.via))) return { refused: "each channel is reported once in a call" };
      keys.add(channelKey(x.via));
    }
  }
  const held = holdsClaim(file, r, { caller, now, removePacket });
  if (held) return held;
  const cur = underClaim(r);
  const before = r.state;
  const unsure = engineUncertain(r);
  const writes = [];
  let repeats = 0, alreadySent = 0;
  // After its claim expired, the holder may still confirm the send it made. A report that proves a send records every
  // channel the agent had not reported, its failures included, together: the notice then reads sent, so nothing reopens.
  // A failure alone is still refused, and a channel the agent reported before stays as reported.
  const provesSend = unsure && reports.some((x) => x.outcome === "sent");
  for (const x of reports) {
    const k = channelKey(x.via);
    if (provesSend && k && !Object.hasOwn(cur, k)) { writes.push(x); continue; }
    // The engine's own uncertainty covers every channel the agent has not reported; a report naming no channel
    // stands for the notice as a whole.
    const prev = cur[k] ?? (unsure ? "uncertain" : !k && before !== "pending" ? before : undefined);
    if (prev === "sent") { alreadySent++; continue; }
    if (prev === "failed" || prev === "uncertain") {
      if (prev === x.outcome) { repeats++; continue; }
      if (prev !== "uncertain" || x.outcome !== "sent") return { refused: "the delivery attempt has ended" };
    } else if (before === "failed") return { refused: "the delivery attempt has ended" };
    writes.push(x);
  }
  if (!writes.length) return alreadySent && !repeats ? { settled: r, alreadySent: true, recorded: [] } : { settled: r, recorded: [] };
  if (new Set([...Object.keys(cur), ...writes.map((x) => channelKey(x.via))]).size > CHANNEL_MAX)
    return { refused: `at most ${CHANNEL_MAX} channels for one notice` };
  for (const x of writes) {
    const via = x.via == null ? null : String(x.via).trim() || null;
    const proof = x.outcome === "sent" ? { messageId: String(x.messageId ?? "").trim() || null, attestation: String(x.attestation ?? "").trim() || null } : null;
    r.attempts = [...r.attempts, { at, outcome: x.outcome, via, ...(proof ?? {}) }];
    cur[channelKey(via)] = x.outcome;
    if (proof && !r.sent) r.sent = { at, via, ...proof };
  }
  r.underClaim = cur;
  // The notice's state never moves down: sent, then uncertain, then failed.
  const top = Math.max(RANK[before] ?? 0, ...Object.values(cur).map((o) => RANK[o] ?? 0));
  r.state = Object.keys(RANK).find((s) => RANK[s] === top) ?? before;
  r.updatedAt = at;
  save(file, r);
  return { settled: r, recorded: writes.map((x) => ({ via: x.via == null ? null : String(x.via).trim(), outcome: x.outcome })) };
}

/** Each channel the agent reported on, with its latest outcome and when, in the order first reported, read from the
 *  receipt's attempts. The engine's own entries (an expired claim, a withdrawal) are not a channel. PURE. */
export function channelOutcomes(r) {
  const out = new Map();
  for (const a of r?.attempts ?? []) {
    if (a.why || !OUTCOMES.includes(a.outcome) || !channelKey(a.via)) continue;
    const k = channelKey(a.via);
    out.set(k, { via: out.get(k)?.via ?? a.via, state: a.outcome, at: a.at });
  }
  return [...out.values()];
}

/** Only actual outbox packets have independent claims. */
export function packetReceipts(root) {
  let names = [];
  try { names = readdirSync(noticesDir(root)).filter((n) => n.endsWith(".json")); } catch { return []; }
  return names.map((n) => { try { return load(join(noticesDir(root), n)); } catch { return null; } }).filter(Boolean);
}

// Keep both sets of events under one lock. A status-only sender cannot confirm
// activity, including on an uncertain submission or a replay of earlier proof.
export function receipts(root) {
  return packetReceipts(root).flatMap((r) => {
    if (!r.activity) return [r];
    const included = r.claim?.activityDeliveryId === r.activity.id;
    const waiting = r.state === "pending" && !r.claim && !r.activity.disabled;
    return [r, { id: r.activity.id, partOf: r.id, kind: NOTICE_KINDS.activity, events: r.activity.events,
      recipient: r.recipient, watches: r.watches, agent: r.agent, updatedAt: r.updatedAt,
      state: included || waiting ? r.state : "saved", sent: included ? r.sent : null, attempts: included ? r.attempts : [] }];
  });
}

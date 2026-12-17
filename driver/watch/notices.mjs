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
// Three kinds, the names the outbox carries: `watch-status-changed`, one per change and person;
// `watch-checks-interrupted` and `watch-checks-resumed`, one per person and company for every filing one episode on one
// source touched. Filings come due on their own clocks, so one rejected key interrupts them over many passes: an
// interruption or recovery notice is held until every filing that person follows on that source has been tried since
// the episode began, or until one interval and one pass have gone by, and then sent once for all of them. An event a
// notice already covers is never put in a second one. A change found on recovery is its own status-changed notice.
//
// Only events after delivery was set up for a person are sent: a new connection does not mail the whole history.
// Marking a change read never cancels its send.

import { checkClaim } from "./delivery-claims.mjs";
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

/**
 * The notices owed by `pairs` ([{ filing, watch }]) that no receipt covers yet. PURE. `deliverySince` is when delivery
 * was set up for watch notices (ISO, or null for never): earlier events are owed a place in the watch list only. Only a
 * watch whose sign-in address was verified when it started is sent anything. `now` decides whether a held
 * interruption or recovery notice is complete; without it every notice is complete.
 * Each notice: { id, kind, eventKey, recipient, agent, watches, events, at, deliverable }.
 */
export function owedWatchNotices(pairs, { deliverySince = null, now = null, holdMs = HOLD_MS, covered = new Set() } = {}) {
  const groups = new Map();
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
    for (const e of filing.events) {
      if (!e.owedTo?.includes(w.id) || covered.has(coveredKey(w, key, e.seq))) continue;
      if (e.kind === "change") {
        const eventKey = `watch-change\u0000${key}\u0000${e.seq}`;
        notices.push({ id: deliveryId(eventKey, "watcher", recipientKey(w)), kind: NOTICE_KINDS.change, eventKey, recipient: recipientOf(w),
          agent: w.agent ?? null, watches: [w.id], events: [{ filing: key, seq: e.seq }], at: e.at, deliverable: deliverable(w, e.at) });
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
        r.handedOffAt = at;
        r.updatedAt = at;
        save(file, r);
        handed.push(n.id);
      }
    });
  }
  return { created, handed, notHanded };
}

/**
 * Settle a receipt from what the delivery service reported. `sent` needs a message identifier or a written proof;
 * a bare acknowledgement is refused. Returns `{ settled }`, `{ refused }`, `{ unknown }` or `{ busy }`, held under the
 * receipt's lock.
 */
export function settleNotice(root, id, opts) {
  const file = receiptFile(root, id);
  const out = withLockSync(file, () => settleLocked(file, id, opts));
  return out?.busy ? { busy: id } : out;
}

function settleLocked(file, id, { outcome, messageId = null, attestation = null, via = null, now = new Date(), caller, removePacket }) {
  const r = load(file);
  if (!r) return { unknown: id };
  const at = now instanceof Date ? now.toISOString() : now;
  const result = checkClaim(file, r, { caller, now, outcome, removePacket });
  if (result) return result;
  if (outcome === "sent") {
    if (!String(messageId ?? "").trim() && !String(attestation ?? "").trim()) return { refused: "a send is confirmed only with a message identifier or a written proof of the send" };
    r.state = "sent";
    r.sent = { at, via, messageId: messageId || null, attestation: attestation || null };
  } else if (outcome === "failed" || outcome === "uncertain") {
    r.state = outcome;
  } else return { refused: `unknown outcome: ${outcome}` };
  r.attempts = [...r.attempts, { at, outcome, via }];
  r.updatedAt = at;
  save(file, r);
  return { settled: r };
}

/** Every receipt, for the watch list's per-change delivery line and the operator's list of unresolved sends. */
export function receipts(root) {
  let names = [];
  try { names = readdirSync(noticesDir(root)).filter((n) => n.endsWith(".json")); } catch { return []; }
  return names.map((n) => { try { return load(join(noticesDir(root), n)); } catch { return null; } }).filter(Boolean);
}

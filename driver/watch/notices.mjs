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
// `watch-checks-interrupted` and `watch-checks-resumed`, one per person and company for all the filings an episode
// touched in one pass, so forty filings behind one rejected key make one message. A change found on recovery is its
// own status-changed notice.
//
// Only events after delivery was set up for a person are sent: a new connection does not mail the whole history.
// Marking a change read never cancels its send.

import { join } from "node:path";
import { readdirSync } from "node:fs";
import { deliveryId } from "../notice-delivery.mjs";
import { WATCHING_DIR, companyKey, load, save, CouldNotLook } from "./store.mjs";

export const NOTICE_KINDS = Object.freeze({ change: "watch-status-changed", interrupted: "watch-checks-interrupted", recovered: "watch-checks-resumed" });
export const RECEIPT_STATES = Object.freeze(["saved", "pending", "sent", "failed", "uncertain"]);

export const noticesDir = (root) => join(root, WATCHING_DIR, "notices");
export const receiptFile = (root, id) => join(noticesDir(root), `${id}.json`);

const recipientKey = (w) => `${companyKey(w.account, w.organisation)}\u0000${w.email}`;
const ms = (t) => Date.parse(t);

/**
 * The notices owed by `pairs` ([{ filing, watch }]), before any receipt is looked at. PURE. `deliverySince` is when
 * delivery was set up for watch notices (ISO, or null for never): earlier events are owed a place in the watch list only.
 * Each notice: { id, kind, eventKey, recipient, watches, events, at, deliverable }.
 */
export function owedWatchNotices(pairs, { deliverySince = null } = {}) {
  const byPerson = new Map();
  const notices = [];
  const deliverable = (w, at) => Boolean(deliverySince) && ms(at) >= ms(deliverySince) && w.emailVerified !== false;
  for (const { filing, watch: w } of pairs) {
    const key = `${filing.office}:${filing.number}`;
    for (const e of filing.events) {
      if (!e.owedTo?.includes(w.id)) continue;
      if (e.kind === "change") {
        const eventKey = `watch-change\u0000${key}\u0000${e.seq}`;
        notices.push({ id: deliveryId(eventKey, "watcher", recipientKey(w)), kind: NOTICE_KINDS.change, eventKey, recipient: recipientOf(w),
          watches: [w.id], events: [{ filing: key, seq: e.seq }], at: e.at, deliverable: deliverable(w, e.at) });
      } else if (e.kind === "interrupted" || e.kind === "recovered") {
        // One per person, company, kind and pass: the events one pass made share their time.
        const group = `${recipientKey(w)}\u0000${e.kind}\u0000${e.at}`;
        if (!byPerson.has(group)) byPerson.set(group, { w, kind: e.kind, at: e.at, watches: [], events: [] });
        const g = byPerson.get(group);
        g.watches.push(w.id);
        g.events.push({ filing: key, seq: e.seq });
      }
    }
  }
  for (const g of byPerson.values()) {
    const events = [...g.events].sort((a, b) => (a.filing < b.filing ? -1 : a.filing > b.filing ? 1 : a.seq - b.seq));
    const eventKey = `watch-${g.kind}\u0000${events.map((x) => `${x.filing}:${x.seq}`).join(",")}`;
    notices.push({ id: deliveryId(eventKey, "watcher", recipientKey(g.w)), kind: NOTICE_KINDS[g.kind], eventKey, recipient: recipientOf(g.w),
      watches: [...new Set(g.watches)].sort(), events, at: g.at, deliverable: deliverable(g.w, g.at) });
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
export function recordNotices(root, notices, { now, handOff, packetOf }) {
  const created = [], handed = [], notHanded = [];
  const at = now instanceof Date ? now.toISOString() : now;
  for (const n of notices) {
    const file = receiptFile(root, n.id);
    let r;
    try { r = load(file); } catch (e) { if (e instanceof CouldNotLook) continue; throw e; }
    if (!r) {
      r = { version: 1, id: n.id, kind: n.kind, recipient: n.recipient, watches: n.watches, events: n.events, eventAt: n.at,
        state: n.deliverable ? "pending" : "saved", createdAt: at, updatedAt: at, handedOffAt: null, sent: null, attempts: [] };
      save(file, r);
      created.push(r);
    }
    if (r.state === "pending" && !r.handedOffAt) {
      // A packet that could not be written stays pending, not handed over, and the next pass tries it again.
      try { handOff(n.id, packetOf(n)); } catch { notHanded.push(n.id); continue; }
      r.handedOffAt = at;
      r.updatedAt = at;
      save(file, r);
      handed.push(n.id);
    }
  }
  return { created, handed, notHanded };
}

/**
 * Settle a receipt from what the delivery service reported. `sent` needs a message identifier or a written proof;
 * a bare acknowledgement is refused. Returns `{ settled }`, `{ refused }` or `{ unknown }`.
 */
export function settleNotice(root, id, { outcome, messageId = null, attestation = null, via = null, now }) {
  const file = receiptFile(root, id);
  const r = load(file);
  if (!r) return { unknown: id };
  const at = now instanceof Date ? now.toISOString() : now;
  if (r.state === "sent") return { settled: r, alreadySent: true };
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

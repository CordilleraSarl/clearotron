// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AFTER EACH PASS: RECORD WHAT EVERY WATCH IS OWED, AND HAND WHAT MAY BE SENT TO THE DELIVERY SERVICE'S OUTBOX.
//
// Watch notices go out the way every other notice does: as a packet in the outbox the installation's delivery
// service already reads. Delivery counts from the moment it was
// set up for watch notices, recorded in `<workspace>/watching/delivery.json` as `{ since }`; until that record exists
// every notice is saved in the watch list and nothing is handed over, so an installation whose delivery service does
// not know these notices yet is never sent one.

import { claimExpired, expireClaim, expireTestClaim } from "./delivery-claims.mjs";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { WATCHING_DIR, load, save, filingFile, watchFile, withLockSync, CouldNotLook } from "./store.mjs";
import { owedWatchNotices, recordNotices, receipts, packetReceipts, receiptFile, coveredBy, NOTICE_KINDS } from "./notices.mjs";
import { statusChangedPacket, activityPacket, episodePacket, installationZone } from "./notice-packets.mjs";
import { outboxName } from "./packet-names.mjs";
import { recordOperatorChecks } from "./episodes.mjs";

export { WATCH_PACKETS, OUTBOX_SUFFIX, outboxName, WATCH_PACKET } from "./packet-names.mjs";

/** When delivery was set up for watch notices, or null: then everything stays in the watch list. */
export function deliverySince(root) {
  try { const r = load(join(root, WATCHING_DIR, "delivery.json")); return typeof r?.since === "string" ? r.since : null; }
  catch { return null; }
}

/** Every watch with its filing's record. A record that cannot be read is left out, and counted. */
export function watchPairs(root) {
  const base = join(root, WATCHING_DIR, "watches");
  const pairs = [];
  let unreadable = 0;
  let companies = [];
  try { companies = readdirSync(base); } catch { return { pairs, unreadable }; }
  for (const c of companies) {
    let files = [];
    try { files = readdirSync(join(base, c)).filter((n) => n.endsWith(".json")); } catch { continue; }
    for (const f of files) {
      try {
        const watch = load(join(base, c, f));
        const filing = watch && load(filingFile(root, watch.filingKey));
        if (watch && filing) pairs.push({ filing, watch });
      } catch (e) { if (e instanceof CouldNotLook) unreadable += 1; else throw e; }
    }
  }
  return { pairs, unreadable };
}

/**
 * One notice pass. `handOff(name, packet)` writes a packet to the outbox and returns its path, or null when it could
 * not; a packet that was not written is not marked handed over, and the next pass tries again. `companyName(watch)`
 * gives the company a notice names; `openWatch(watch)` the link to the watch, or null. Every packet carries the
 * company and organisation it belongs to, which a courier's access is judged by, and the assistant it is for: the one
 * the watch was started through, else `defaultAgent`, as a clearance's notice carries the agent its order came through.
 */
export function noticePass(root, { now, handOff, outboxHas = () => true, removePacket = () => {}, companyName = (w) => w.account, openWatch = () => null, timeZone = installationZone(),
  defaultAgent = null, since = deliverySince(root), mayFollow = () => true, maySend = mayFollow, activityNotices = false }) {
  const { pairs, unreadable } = watchPairs(root);
  const withdrawn = withdrawUnreachable(root, { now, removePacket, mayFollow });
  const uncertain = reconcileReceipts(root, { now, outboxHas, removePacket });
  expireTestClaim(root, now, removePacket);
  const existing = receipts(root);
  if (activityNotices !== true) {
    // Keep an outstanding claim stable. Until a courier claims a packet, or
    // after a rejection, a status can still go alone. Activity stays saved.
    // Keep an unwritten activity packet for the normal handoff retry after
    // reactivation. Only the parent of a mixed notice has its own receipt file.
    const canWithdraw = (r) => r && !r.partOf &&
      ((r.kind === NOTICE_KINDS.activity && r.handedOffAt) || (r.activity && !r.activity.disabled)) &&
      ((r.state === "pending" && !r.claim) || r.state === "failed");
    for (const r of existing.filter(canWithdraw)) {
      const file = receiptFile(root, r.id);
      withLockSync(file, () => {
        const cur = load(file);
        if (!canWithdraw(cur)) return;
        if (cur.kind === NOTICE_KINDS.activity) {
          save(file, { ...cur, state: "saved", updatedAt: new Date(now).toISOString() });
          removePacket(outboxName(cur));
          withdrawn.push(cur.id);
        } else {
          save(file, { ...cur, activity: { ...cur.activity, disabled: true } });
        }
      });
    }
  }
  // A fresh read by someone else can put a change in the filing before this pass checks access.
  // Check stopped watches too: a person who stopped by choice is still owed earlier changes while
  // authorised. If the grants cannot be read, leave the events and retries for a later pass.
  const allowed = [], revoked = [];
  for (const pair of pairs) {
    const access = lostAccess(pair.watch) ? false : mayFollow(pair.watch);
    if (access === true) allowed.push(pair);
    if (access === false) revoked.push(pair);
  }
  const covered = coveredBy(existing);
  const owed = owedWatchNotices(allowed, { deliverySince: since, now, covered, activityNotices, prior: existing });
  // Save revoked events immediately, including incomplete groups. Their receipts prevent a later
  // restoration of access from sending them or folding them into another episode.
  const cancelled = owedWatchNotices(revoked, { deliverySince: null, covered }).map((n) => ({ ...n, accessLost: true }));
  const byWatch = new Map(allowed.map((p) => [p.watch.id, p]));
  // A notice whose packet could not be written is retried from its own receipt: its events are covered, so it is
  // never owed again, and only this hands it over.
  const retry = existing.filter((r) => !r.partOf && r.state === "pending" && !r.handedOffAt && (r.kind !== NOTICE_KINDS.activity || activityNotices === true)
    && r.watches?.length && r.watches.every((id) => byWatch.has(id)))
    .map((r) => ({ id: r.id, kind: r.kind, recipient: r.recipient, agent: r.agent ?? null, watches: r.watches, events: r.events, activity: r.activity, at: r.eventAt, deliverable: true }));
  const notices = [...owed, ...cancelled, ...retry];
  const byFiling = new Map(pairs.map((p) => [`${p.filing.office}:${p.filing.number}`, p.filing]));
  const routing = (n) => ({ account: n.recipient.account, organisation: n.recipient.organisation ?? null, agent: n.agent ?? defaultAgent });
  const itemsOf = (events) => events.map(({ filing: key, seq, entries }) => {
    const filing = byFiling.get(key);
    const entry = filing.events.find((e) => e.seq === seq);
    if (!entries) return { filing, entry };
    const saved = new Set(entry.entries);
    if (entries.some((key) => !saved.has(key))) throw new Error("Missing activity evidence");
    return { filing, entry: { ...entry, entries } };
  });
  const activityOf = (n, events, company) => {
    const items = itemsOf(events);
    const watches = new Map(n.watches.map((id) => {
      const w = byWatch.get(id).watch;
      return [w.filingKey, w];
    }));
    for (const item of items) {
      const w = watches.get(`${item.filing.office}:${item.filing.number}`);
      if (!w || !item.entry?.owedTo?.includes(w.id)) throw new Error("Activity not owed to this watch");
      item.openWatch = openWatch(w);
      const period = w.periods?.find((p) => item.entry.seq > p.fromSeq && (p.toSeq === null || item.entry.seq <= p.toSeq));
      item.startDay = period?.from?.slice(0, 10) ?? null;
      item.coverageStart = w.periods?.at(-1)?.from ?? w.startedAt;
    }
    return activityPacket({ notice: n, items, company, timeZone });
  };
  const packetOf = (n) => {
    const { watch } = byWatch.get(n.watches[0]);
    const company = companyName(watch);
    if (n.kind === NOTICE_KINDS.change) {
      const [{ filing, entry }] = itemsOf(n.events);
      const status = statusChangedPacket({ notice: n, filing, entry, company, links: { openWatch: openWatch(watch) }, timeZone });
      if (n.activity && !n.activity.disabled && activityNotices === true && status.title) {
        try {
          const extra = activityOf(n, [...n.events, ...n.activity.events], company);
          if (extra.filings.length === 1 && extra.title === status.title)
            status.activity = { deliveryId: n.activity.id, filings: extra.filings };
        } catch { /* Missing activity evidence cannot suppress a known status. */ }
      }
      return { ...routing(n), ...status };
    }
    if (n.kind === NOTICE_KINDS.activity) return { ...routing(n), ...activityOf(n, n.events, company) };
    return { ...routing(n), ...episodePacket({ notice: n, items: itemsOf(n.events), company, timeZone }) };
  };
  const handed = recordNotices(root, notices, { now, packetOf, maySend,
    onWithdraw: (r) => { removePacket(outboxName(r)); withdrawn.push(r.id); },
    handOff: (id, packet) => {
      if (!handOff(outboxName({ id, kind: packet.kind }), packet)) throw new Error(`the outbox packet for notice ${id} was not written`);
    } });
  // The installation's check record is independent of whether any person can receive a message.
  recordOperatorChecks(root, pairs, now);
  return { owed: owed.length + cancelled.length, withdrawn: withdrawn.length, uncertain: uncertain.length, created: handed.created.length, handedOver: handed.handed.length, notHanded: handed.notHanded.length, unreadable };
}

/**
 * A notice handed to the outbox whose packet has left it with no send confirmed was taken by something that did not
 * settle it: an acknowledgement, a set-aside after repeated failed wakes, or a hand. Whether it reached the person is
 * unknown, so it becomes `uncertain`, which the operator sees, and is never handed over a second time blindly.
 * `outboxHas(name)` says whether the packet is still waiting. Returns the ids marked.
 */
export function reconcileReceipts(root, { now, outboxHas, removePacket = () => {} }) {
  const at = now instanceof Date ? now.toISOString() : now;
  const marked = [];
  for (const r of packetReceipts(root)) {
    if (r.state !== "pending" || !r.handedOffAt || (!claimExpired(r, now) && outboxHas(outboxName(r)))) continue;
    const file = receiptFile(root, r.id);
    withLockSync(file, () => {
      const cur = load(file);
      if (cur?.state !== "pending" || !cur.handedOffAt) return;
      if (expireClaim(file, cur, now, removePacket)) { marked.push(cur.id); return; }
      if (outboxHas(outboxName(cur))) return;
      save(file, { ...cur, state: "uncertain", updatedAt: at, attempts: [...cur.attempts, { at, outcome: "uncertain", via: null, why: "left-the-outbox-unconfirmed" }] });
      marked.push(cur.id);
    });
  }
  return marked;
}

/**
 * Access is checked again before a notice is sent or retried. A notice not yet confirmed (pending, or failed and kept
 * for a retry) whose recipient lost access to the company is withdrawn: its packet
 * leaves the outbox, and its receipt goes back to the watch list, with the reason recorded. A watch its person stopped
 * keeps the notices it was owed before the stop. `removePacket(name)` takes a packet out of the outbox.
 */
export function withdrawUnreachable(root, { now, removePacket, mayFollow = () => true }) {
  const at = now instanceof Date ? now.toISOString() : now;
  const withdrawn = [];
  for (const r of packetReceipts(root)) {
    if (r.state !== "pending" && r.state !== "failed") continue;
    const home = { account: r.recipient?.account, organisation: r.recipient?.organisation ?? null };
    const watches = (r.watches ?? []).map((id) => { try { return load(watchFile(root, { id, ...home })); } catch { return null; } });
    if (!watches.some(lostAccess) && mayFollow(r.recipient) !== false) continue;
    const file = receiptFile(root, r.id);
    withLockSync(file, () => {
      const cur = load(file);
      if (cur?.state !== "pending" && cur?.state !== "failed") return;
      removePacket(outboxName(cur));
      save(file, { ...cur, state: "saved", updatedAt: at, attempts: [...cur.attempts, { at, outcome: "withdrawn", via: null, why: "access-lost" }] });
      withdrawn.push(cur.id);
    });
  }
  return withdrawn;
}

const lostAccess = (w) => w?.state === "stopped" && w.stopReason === "access-lost";

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AFTER EACH PASS: RECORD WHAT EVERY WATCH IS OWED, AND HAND WHAT MAY BE SENT TO THE DELIVERY SERVICE'S OUTBOX.
//
// Watch notices go out the way every other notice does: as a packet in the outbox the installation's delivery
// service already reads, under the three names that service learns for them. Delivery counts from the moment it was
// set up for watch notices, recorded in `<workspace>/watching/delivery.json` as `{ since }`; until that record exists
// every notice is saved in the watch list and nothing is handed over, so an installation whose delivery service does
// not know these notices yet is never sent one.

import { join } from "node:path";
import { readdirSync } from "node:fs";
import { WATCHING_DIR, load, save, filingFile, watchFile, withLockSync, CouldNotLook } from "./store.mjs";
import { owedWatchNotices, recordNotices, receipts, receiptFile, coveredBy, NOTICE_KINDS } from "./notices.mjs";
import { statusChangedPacket, episodePacket } from "./notice-packets.mjs";

/** The three packets a watch writes to the outbox, each kind with the name its file ends in before `.pending`. */
export const WATCH_PACKETS = Object.freeze([
  Object.freeze({ kind: "watch-status-changed", suffix: "status-changed" }),
  Object.freeze({ kind: "watch-checks-interrupted", suffix: "checks-interrupted" }),
  Object.freeze({ kind: "watch-checks-resumed", suffix: "checks-resumed" }),
  // An administrator's test message (delivery-test.mjs): settled like a notice, and the only thing that starts notices.
  Object.freeze({ kind: "watch-delivery-test", suffix: "delivery-test" }),
]);
export const OUTBOX_SUFFIX = Object.freeze(Object.fromEntries(WATCH_PACKETS.map((p) => [p.kind, p.suffix])));
export const outboxName = (notice) => `watch-${notice.id}.${OUTBOX_SUFFIX[notice.kind]}`;
/** A watch notice's outbox file, as `list_outbox_events` names it. */
export const WATCH_PACKET = /^watch-[0-9a-f]{24}\.(status-changed|checks-interrupted|checks-resumed|delivery-test)\.pending$/;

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
export function noticePass(root, { now, handOff, outboxHas = () => true, removePacket = () => {}, companyName = (w) => w.account, openWatch = () => null, timeZone = "UTC",
  defaultAgent = null, since = deliverySince(root) }) {
  const { pairs, unreadable } = watchPairs(root);
  const withdrawn = withdrawUnreachable(root, { now, removePacket });
  const uncertain = reconcileReceipts(root, { now, outboxHas });
  const existing = receipts(root);
  const owed = owedWatchNotices(pairs, { deliverySince: since, now, covered: coveredBy(existing) });
  const byWatch = new Map(pairs.map((p) => [p.watch.id, p]));
  // A notice whose packet could not be written is retried from its own receipt: its events are covered, so it is
  // never owed again, and only this hands it over.
  const retry = existing.filter((r) => r.state === "pending" && !r.handedOffAt && byWatch.has(r.watches?.[0]))
    .map((r) => ({ id: r.id, kind: r.kind, recipient: r.recipient, agent: r.agent ?? null, watches: r.watches, events: r.events, at: r.eventAt, deliverable: true }));
  const notices = [...owed, ...retry];
  const byFiling = new Map(pairs.map((p) => [`${p.filing.office}:${p.filing.number}`, p.filing]));
  const routing = (n) => ({ account: n.recipient.account, organisation: n.recipient.organisation ?? null, agent: n.agent ?? defaultAgent });
  const packetOf = (n) => {
    const { watch } = byWatch.get(n.watches[0]);
    if (n.kind === NOTICE_KINDS.change) {
      const filing = byFiling.get(n.events[0].filing);
      const entry = filing.events.find((e) => e.seq === n.events[0].seq);
      return { kind: n.kind, ...routing(n), ...statusChangedPacket({ notice: n, filing, entry, company: companyName(watch), links: { openWatch: openWatch(watch) }, timeZone }) };
    }
    const items = n.events.map(({ filing: key, seq }) => { const filing = byFiling.get(key); return { filing, entry: filing.events.find((e) => e.seq === seq) }; });
    return { kind: n.kind, ...routing(n), ...episodePacket({ notice: n, items, company: companyName(watch), timeZone }) };
  };
  const handed = recordNotices(root, notices, { now, packetOf, handOff: (id, packet) => {
    const n = notices.find((x) => x.id === id);
    if (!handOff(outboxName(n), packet)) throw new Error(`the outbox packet for notice ${id} was not written`);
  } });
  return { owed: owed.length, withdrawn: withdrawn.length, uncertain: uncertain.length, created: handed.created.length, handedOver: handed.handed.length, notHanded: handed.notHanded.length, unreadable };
}

/**
 * A notice handed to the outbox whose packet has left it with no send confirmed was taken by something that did not
 * settle it: an acknowledgement, a set-aside after repeated failed wakes, or a hand. Whether it reached the person is
 * unknown, so it becomes `uncertain`, which the operator sees, and is never handed over a second time blindly.
 * `outboxHas(name)` says whether the packet is still waiting. Returns the ids marked.
 */
export function reconcileReceipts(root, { now, outboxHas }) {
  const at = now instanceof Date ? now.toISOString() : now;
  const marked = [];
  for (const r of receipts(root)) {
    if (r.state !== "pending" || !r.handedOffAt || outboxHas(outboxName(r))) continue;
    const file = receiptFile(root, r.id);
    withLockSync(file, () => {
      const cur = load(file);
      if (cur?.state !== "pending" || !cur.handedOffAt || outboxHas(outboxName(cur))) return;
      save(file, { ...cur, state: "uncertain", updatedAt: at, attempts: [...cur.attempts, { at, outcome: "uncertain", via: null, why: "left-the-outbox-unconfirmed" }] });
      marked.push(cur.id);
    });
  }
  return marked;
}

/**
 * Access is checked again before a notice is sent or retried. A notice not yet confirmed (pending, or failed and kept
 * for a retry) whose every watch was stopped because its person lost access to the company is withdrawn: its packet
 * leaves the outbox, and its receipt goes back to the watch list, with the reason recorded. A watch its person stopped
 * keeps the notices it was owed before the stop. `removePacket(name)` takes a packet out of the outbox.
 */
export function withdrawUnreachable(root, { now, removePacket }) {
  const at = now instanceof Date ? now.toISOString() : now;
  const withdrawn = [];
  for (const r of receipts(root)) {
    if (r.state !== "pending" && r.state !== "failed") continue;
    const home = { account: r.recipient?.account, organisation: r.recipient?.organisation ?? null };
    const watches = (r.watches ?? []).map((id) => { try { return load(watchFile(root, { id, ...home })); } catch { return null; } });
    if (!watches.length || !watches.every((w) => w?.state === "stopped" && w.stopReason === "access-lost")) continue;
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

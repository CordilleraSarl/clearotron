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
import { WATCHING_DIR, load, filingFile, CouldNotLook } from "./store.mjs";
import { owedWatchNotices, recordNotices, NOTICE_KINDS } from "./notices.mjs";
import { statusChangedPacket, episodePacket } from "./notice-packets.mjs";

/** The outbox file each notice kind is written as, before `.pending`. */
export const OUTBOX_SUFFIX = Object.freeze({
  [NOTICE_KINDS.change]: "status-changed", [NOTICE_KINDS.interrupted]: "checks-interrupted", [NOTICE_KINDS.recovered]: "checks-resumed",
});
export const outboxName = (notice) => `watch-${notice.id}.${OUTBOX_SUFFIX[notice.kind]}`;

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
 * gives the company a notice names; `openWatch(watch)` the link to the watch, or null.
 */
export function noticePass(root, { now, handOff, companyName = (w) => w.account, openWatch = () => null, timeZone = "UTC", since = deliverySince(root) }) {
  const { pairs, unreadable } = watchPairs(root);
  const notices = owedWatchNotices(pairs, { deliverySince: since });
  const byWatch = new Map(pairs.map((p) => [p.watch.id, p]));
  const byFiling = new Map(pairs.map((p) => [`${p.filing.office}:${p.filing.number}`, p.filing]));
  const packetOf = (n) => {
    const { watch } = byWatch.get(n.watches[0]);
    if (n.kind === NOTICE_KINDS.change) {
      const filing = byFiling.get(n.events[0].filing);
      const event = filing.events.find((e) => e.seq === n.events[0].seq);
      return { kind: n.kind, ...statusChangedPacket({ notice: n, filing, event, company: companyName(watch), links: { openWatch: openWatch(watch) }, timeZone }) };
    }
    const items = n.events.map(({ filing: key, seq }) => { const filing = byFiling.get(key); return { filing, event: filing.events.find((e) => e.seq === seq) }; });
    return { kind: n.kind, ...episodePacket({ notice: n, items, company: companyName(watch), timeZone }) };
  };
  const handed = recordNotices(root, notices, { now, packetOf, handOff: (id, packet) => {
    const n = notices.find((x) => x.id === id);
    if (!handOff(outboxName(n), packet)) throw new Error(`the outbox packet for notice ${id} was not written`);
  } });
  return { owed: notices.length, created: handed.created.length, handedOver: handed.handed.length, notHanded: handed.notHanded.length, unreadable };
}

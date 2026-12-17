// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A person's notices and the installation's notices wait for the same evidence and order their events identically.
// The operator sees one count across companies. The notice route and status read this record without loading readers.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { WATCHING_DIR, load, save, withLockSync } from "./store.mjs";

export const NOTICE_KINDS = Object.freeze({ change: "watch-status-changed", activity: "watch-activity",
  interrupted: "watch-checks-interrupted", recovered: "watch-checks-resumed" });
export const HOLD_MS = 65 * 60_000;   // one hourly interval and one pass

export function completeEvents(group, tried = [], nowMs, holdMs = HOLD_MS) {
  const began = Date.parse(group.at);
  if (!(nowMs >= began + holdMs || tried.every((t) => t >= began))) return null;
  return [...group.events].sort((a, b) => (a.filing < b.filing ? -1 : a.filing > b.filing ? 1 : a.seq - b.seq));
}
export const episodeKey = (events) => events.map((x) => `${x.filing}:${x.seq}`).join(",");

const checksFile = (root) => join(root, WATCHING_DIR, "operator-checks.json");
const hash = (key) => createHash("sha256").update(key).digest("hex");
const eventId = (filing, seq) => hash(`${filing}:${seq}`);
const earlier = (a, b) => Date.parse(a) < Date.parse(b) ? a : b;

// A restart can leave several interruptions in the history before a notice pass reads it.
// A new failure after recovery cannot enlarge the earlier count, even for the same source and reason.
function interruptionGroups(pending, resumed) {
  const groups = [], latest = new Map();
  for (const { filing, office, source, interruption } of pending.sort((a, b) => Date.parse(a.interruption.at) - Date.parse(b.interruption.at))) {
    const { at, reason, seq, since = at } = interruption;
    const key = `${source}\u0000${reason}`;
    let g = latest.get(key);
    if (!g || g.until <= Date.parse(at) || g.filings.has(filing)) {
      g = { office, source, reason, at, since, until: -Infinity, filings: new Set(), events: [] };
      latest.set(key, g);
      groups.push(g);
    }
    g.since = earlier(g.since, since);
    const end = resumed.get(eventId(filing, seq));
    g.until = Math.max(g.until, end ? Date.parse(end) : Infinity);
    g.filings.add(filing);
    g.events.push({ filing, seq });
  }
  return groups;
}

/** Freeze the membership of a complete episode. Later passes can only close it or add a new episode.
 * The filing's recovery names the interruption's sequence number. Wait for every member to recover,
 * even when a different filing at the same office already has a good read.
 */
export function recordOperatorChecks(root, pairs, now) {
  if (!pairs.length) return;
  const filings = new Map(pairs.map(({ filing: f }) => [`${f.office}:${f.number}`, f]));
  const file = checksFile(root);
  withLockSync(file, () => {
    const episodes = load(file)?.episodes ?? [];
    const covered = new Set(episodes.flatMap((e) => e.members));
    const tried = new Map(), pending = [], resumed = new Map();
    for (const [filing, f] of filings) {
      const { office, source } = f;
      if (Object.keys(f.followers ?? {}).length) {
        if (!tried.has(source)) tried.set(source, []);
        tried.get(source).push(f.lastAttempt?.at ? Date.parse(f.lastAttempt.at) : -Infinity);
      }
      for (const e of f.events) {
        if (e.kind === "recovered") resumed.set(eventId(filing, e.interruption), e.at);
        if (e.kind !== "interrupted" || !e.owedTo?.length || covered.has(eventId(filing, e.seq))) continue;
        pending.push({ filing, office, source, interruption: e });
      }
    }
    let changed = false;
    for (const g of interruptionGroups(pending, resumed)) {
      const events = completeEvents(g, tried.get(g.source), new Date(now).getTime());
      if (!events) continue;
      const { office, source, reason, at, since } = g;
      const key = hash(`${source}\u0000${reason}\u0000${episodeKey(events)}`);
      episodes.push({ key, office, source, reason, at, since, members: events.map((e) => eventId(e.filing, e.seq)), resumedAt: null });
      changed = true;
    }
    for (const e of episodes) {
      if (e.resumedAt || !e.members.every((id) => resumed.has(id))) continue;
      e.resumedAt = e.members.map((id) => resumed.get(id)).reduce((a, b) => Date.parse(a) > Date.parse(b) ? a : b);
      changed = true;
    }
    if (changed) save(file, { episodes });
  });
}

/** Only this projection leaves the watch records. The member hashes stay in the workspace. */
export function operatorChecks(root) {
  const episodes = load(checksFile(root))?.episodes ?? [];
  return episodes.map(({ key, at, office, source, reason, since, resumedAt, members }) =>
    ({ key, at, office, source, reason, since, resumedAt, filings: members.length }));
}

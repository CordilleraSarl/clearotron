// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE BACKGROUND CHECKS: A PASS EVERY FEW MINUTES, EACH FILING READ WHEN ITS OWN SOURCE'S INTERVAL COMES DUE.
//
// The pass runs inside the worker, beside the notice pass, independently of any clearance however long it runs.
// Passes never overlap in one process, and a pass that fails is logged and the next one runs. Each pass reads the
// guest list afresh, so a person who lost access is stopped at the next pass, not at the next restart.
//
// The EU source reads the EUIPO settings clearances already use; the US source, the installation's TSDR key.
//
// THE ACTIVITY REHEARSAL (readiness.mjs). Only under the worker's internal rehearsal capability does a pass read more
// than each filing's status and history: the US status in groups, each group's documents, and the Board's daily files
// for the days each filing still needs (board-pass.mjs), and only then are activity notices saved. Without it, a pass
// is what it was. The capability never turns a receiver on: a saved activity notice is delivered by nothing here.

import { checkPass } from "./checker.mjs";
import { pacer, boardTransportFor } from "./limits.mjs";
import { watchSourceFor } from "./sources.mjs";
import { OFFICE_SETTINGS, settingsFromEnv } from "./source-catalogue.mjs";
import { followerAccess, grantsForPass } from "./access.mjs";
import { HOUR_MS, DAY_MS } from "./health.mjs";
import { noticePass, watchPairs, withdrawUnreachable } from "./deliver.mjs";
import { recipientKey } from "./notices.mjs";
import { stopWatch } from "./watches.mjs";
import { writeOutboxPacket } from "../outbox.mjs";
import { config } from "../driver.config.mjs";
import { loadProfiles } from "../profiles.mjs";
import { organisationName } from "../portal-access.mjs";
import { existsSync, rmSync } from "node:fs";
import { documentPartsOf } from "./sources/uspto-tsdr-documents.mjs";
import { boardForPass, boardStartDay, boardStartFile, pruneBoardDays } from "./board-pass.mjs";
import { watchReadiness } from "./readiness.mjs";
import { ttabDailyFeed } from "./sources/uspto-ttab-daily.mjs";
import { API_KEY_ENV as ODP_KEY_SETTING } from "../../providers/uspto-local/src/sync.js";
import { activityPeriod, filingFile, filingFiles, load, save, withFilingLock, WATCHING_DIR } from "./store.mjs";
import { isDue, markActivityOff } from "./filing-state.mjs";
import { basename, join } from "node:path";

export const PASS_EVERY_MS = 5 * 60_000;

/**
 * What a notice calls a watch's company: the company's own name in the profile store, or for an organisation's Generic
 * the organisation's name on the guest list; the key only where neither is known, as the portal shows it. Read once
 * per pass. `profiles` is a Map by key and `grants` the guest list; either may be missing.
 */
export function companyNamesFrom({ profiles = null, grants = null } = {}) {
  return (w) => {
    if (w.account === "generic") return w.organisation ? organisationName(grants, w.organisation) : w.account;
    const name = profiles?.get?.(w.account)?.name;
    return typeof name === "string" && name ? name : w.account;
  };
}

/** The watch's own page in the portal, from the public address report links use; none where it is not set. */
export const openWatchFrom = (origin) => (w) => (origin ? `${String(origin).replace(/\/$/, "")}/portal/watch/${encodeURIComponent(w.id)}` : null);
const safely = (fn) => { try { return fn(); } catch { return null; } };

// THE ACTIVITY PERIOD. A marker in the watch store says whether activity is on, and since when. Every pass with the
// switch off marks each filing that kept lists to start them afresh at its next read with activity on (filing-state.mjs),
// retrying any it could not reach, and lets go of the day Board checks began. So whichever process reads a filing first
// once activity is on again, its lists start a fresh, silent baseline and nothing from the time off is news.
//
// The pass that finds the marker off, an actual switch from off to on, marks every filing not yet marked. One it cannot
// reach (its lock held, its record unreadable) stays pending: each later pass tries it again first, and until it is
// marked it is read with its lists withheld, which marks it as surely. A store with no marker yet is no switch at all.
const periodFile = (root) => join(root, WATCHING_DIR, "activity-period.json");
const periodOf = (root) => { try { return load(periodFile(root)); } catch { return { state: "unknown" }; } };

/**
 * Mark every filing in `files` (or every filing) that kept lists. Returns those it could not reach, each as its file and,
 * where its record could be read, its key: a record that cannot be read is retried by its file.
 */
async function markOff(root, files, waitMs) {
  const missed = [];
  for (const file of files ?? filingFiles(root)) {
    let f;
    try { f = load(file); } catch { missed.push({ file }); continue; }
    if (!f?.activity || f.activityOff) continue;
    const key = `${f.office}:${f.number}`;
    let r;
    try {
      r = await withFilingLock(root, key, (path) => { const cur = load(path); if (cur?.activity && !cur.activityOff) save(path, markActivityOff(cur)); return { ok: true }; }, { waitMs });
    } catch { r = null; }
    if (!r?.ok) missed.push({ file, key });
  }
  return missed;
}

async function closeActivityPeriod(root, at, waitMs) {
  const p = periodOf(root);
  if (p?.state !== "off") {
    rmSync(boardStartFile(root), { force: true });
    save(periodFile(root), { version: 3, state: "off", since: at.toISOString() });
  }
  await markOff(root, null, waitMs);
}

/**
 * Whether a filing is still to be marked in this period, as `(key) => boolean`: never, unless an actual switch-on could
 * not reach every filing. A filing is matched by its key, or by its file where its record could not be read, so one
 * repaired during the pass is matched all the same.
 */
async function openActivityPeriod(root, at, waitMs) {
  const p = periodOf(root);
  let pending;
  if (p?.state === "on" && activityPeriod(root)) {
    if (!p.pending?.length) return pendingResets(root);
    // Resolve saved names against this store, even if its directory has moved.
    const names = new Set();
    for (const item of p.pending) {
      if (typeof item.file === "string") names.add(basename(item.file));
      if (typeof item.key === "string") names.add(basename(filingFile(root, item.key)));
    }
    pending = await markOff(root, filingFiles(root).filter((file) => names.has(basename(file))), waitMs);
    save(periodFile(root), { ...p, pending });
  } else {
    // Only a genuinely new store may trust existing baselines without a reset.
    const switchedOn = p !== null;
    if (switchedOn) rmSync(boardStartFile(root), { force: true });
    pending = switchedOn ? await markOff(root, null, waitMs) : [];
    save(periodFile(root), { version: 3, state: "on", since: at.toISOString(), pending });
  }
  return pendingResets(root);
}

/** The marker's pending filings as `(key) => boolean`, matched by key, or by file where a record could not be read. */
export function pendingResets(root) {
  const ready = activityPeriod(root);
  return (key) => !ready?.(key);
}

/** A source whose reads of `pending` filings withhold their lists: each such read marks its filing as a read with activity off does. */
export function withholding(source, isPending) {
  if (!source) return source;
  const held = (number) => isPending(`${source.office}:${number}`);
  const out = { ...source, activityHeld: held,
    recordsOf: (body) => { const r = source.recordsOf(body); return Array.isArray(r) ? r.map((x) => (held(x.applicationNumber) ? { ...x, activity: null, activityOff: true } : x)) : r; } };
  if (source.batch) {
    out.batch = { ...source.batch,
      read: async (...a) => { const m = await source.batch.read(...a); for (const [n, o] of m) if (held(n) && o?.ok) m.set(n, { ...o, activity: null, activityExpected: [], activityWithheld: true }); return m; },
      // A pending filing's documents and Board days are not asked for, nor recorded, whichever way the pass reaches them.
      readActivity: async (numbers, ...a) => {
        const m = await source.batch.readActivity(numbers.filter((n) => !held(n)), ...a);
        for (const n of numbers) if (held(n)) m.set(n, []);
        return m;
      },
      ...(source.batch.readBoard ? { readBoard: async (number, ...a) => (held(number) ? null : source.batch.readBoard(number, ...a)) } : {}) };
  }
  return out;
}

/** A source's schedule: hourly for an office read directly, daily for a source that says so. */
export const intervalOf = (source) => (source?.checks === "daily" ? DAY_MS : HOUR_MS);

// Each source's settings and each office's switch are read where setup reads them (source-catalogue.mjs).
export { OFFICE_SETTINGS, settingsFromEnv };

/**
 * Start the background checks over the watch records under `root`. Every dependency can be handed in; `tick` runs
 * one pass now, followed by its notice pass. Returns `{ tick, stop }`.
 */
export function startWatchChecks({ root, env = process.env, every = PASS_EVERY_MS, now = () => new Date(), sourceFor = null,
  loadGrants = undefined, handOff = writeOutboxPacket, outboxHas = (name) => existsSync(join(config.outboxDir, `${name}.pending`)),
  removePacket = (name) => rmSync(join(config.outboxDir, `${name}.pending`), { force: true }),
  // The pass's own guest list is handed in, so a notice names an organisation from the list the pass checked access on.
  names = (grants) => companyNamesFrom({ profiles: safely(() => loadProfiles()), grants }),
  openWatch = openWatchFrom(config.poolUrl), setTimer = setInterval, clearTimer = clearInterval, log = () => {},
  // How the pass waits between two reads of one office (limits.mjs): handed in so a test runs on an invented clock.
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  // What each source sends its requests through (its `send`), and the Board's daily feed for one pass: by default the
  // published feed, with the Open Data Portal key the register download uses, its requests paced on their own
  // (limits.mjs). Handed in so a rehearsal answers every request from invented replies at the boundary. `rehearsal`
  // overrides the switch; left out, each pass reads it, with every other setting, afresh.
  transport = {}, rehearsal = undefined,
  // How long marking a filing for a fresh start waits for its lock before leaving it pending for the next pass.
  resetWaitMs = 5_000,
  boardFeedFor = ({ env: e, send }) => ttabDailyFeed({ apiKey: e[ODP_KEY_SETTING], send, dir: join(root, WATCHING_DIR, "board-days") }) } = {}) {
  let running = false;
  // Which parts a pass could run, logged once after the first pass: setting names and yes or no, never a value.
  let toldReadiness = false;
  // EACH OFFICE WITHIN ITS ALLOWANCE, kept for as long as this worker runs: the spacing between reads of one office,
  // and the time before which an office that answered with a Retry-After is not read. Both live in this process only;
  // a restart starts them afresh, and a person's find, in the portal's or the connector's process, is paced by neither.
  const pace = pacer({ now, sleep });
  const holds = new Map();
  // One pass's sources, from the settings as they are now. Under the rehearsal, the US source reads in groups, with
  // documents and the Board's days; the feed is asked nothing until a US filing in the pass needs its Board list.
  const sourcesForPass = async (requests) => {
    const settings = settingsFromEnv(env);
    const on = rehearsal ?? settings.activity === true;
    if (sourceFor) return { sources: sourceFor, on, feed: null };
    if (!on) return { sources: (office) => watchSourceFor(office, { settings, transport }), on, feed: null };
    // Each time activity is switched on, every list starts afresh (the activity period).
    const pending = await openActivityPeriod(root, now(), resetWaitMs);
    const feed = boardFeedFor({ env, send: boardTransportFor({ send: transport.send ?? globalThis.fetch, pace, holds, now, requests }) });
    // The day Board checks began is recorded only by a pass that can read the Board, its key set; old day summaries
    // are let go.
    // The status groups and the shared Board request must agree on which US filings are due,
    // even if another filing becomes due while earlier replies are still arriving.
    const dueAt = new Date(now());
    const startDay = feed && String(env[ODP_KEY_SETTING] ?? "").trim() ? boardStartDay(root, dueAt) : null;
    if (feed) pruneBoardDays(join(root, WATCHING_DIR, "board-days"), dueAt);
    const usDue = () => filingFiles(root).map((file) => { try { return load(file); } catch { return null; } })
      .filter((f) => f?.office === "US" && isDue(f, dueAt) && !pending(`US:${f.number}`));
    const boardFor = boardForPass({ feed, filings: usDue, filingOf: (serial) => load(filingFile(root, `US:${serial}`)), startDay, now: () => dueAt });
    const activitySettings = { ...settings, activity: true };
    return { on, feed, dueAt, sources: (office) => withholding(watchSourceFor(office, { settings: activitySettings,
      transport: office === "US" ? { ...transport, batch: true, documentPartsOf, boardFor } : transport }), pending) };
  };
  const tick = async () => {
    if (running) return { skipped: "a pass is running" };
    running = true;
    try {
      const mayFollow = followerAccess(grantsForPass(loadGrants));
      const requests = {};
      const pass = await sourcesForPass(requests);
      if (!pass.on && !sourceFor) await closeActivityPeriod(root, now(), resetWaitMs);
      const done = await checkPass(root, { sourceFor: pass.sources, intervalFor: intervalOf, mayFollow, now, pace, holds, dueAt: pass.dueAt });
      Object.assign(done.requests, requests);
      // Office reads can take long enough for access to change. Re-read for the waiting packets and
      // names, then check each recipient again immediately before writing their packet.
      const grants = grantsForPass(loadGrants);
      const revoked = new Set();
      const allowed = (recipient, current) => {
        const key = recipientKey(recipient);
        if (revoked.has(key)) return false;
        const access = followerAccess(current)(recipient);
        if (access === false) revoked.add(key);
        return access;
      };
      let notices;
      try {
        notices = noticePass(root, { now: now(), handOff, outboxHas, removePacket, defaultAgent: config.defaultAgent,
          mayFollow: (w) => allowed(w, grants), maySend: (r) => allowed(r, grantsForPass(loadGrants)),
          companyName: names(grants), openWatch, activityNotices: pass.on });
      } finally {
        // A refusal seen during delivery stops this person's watches in this company, even if the
        // grants change back before the next check. Only an explicit resume can restart them.
        if (revoked.size) {
          for (const { watch } of watchPairs(root).pairs) {
            if (watch.state !== "active" || !revoked.has(recipientKey(watch))) continue;
            const result = await stopWatch(root, watch, { now: now(), reason: "access-lost" });
            if (result.stopped?.stopReason === "access-lost") done.stopped += 1;
          }
          // A last-moment refusal can also invalidate an older packet still waiting for this person.
          const removed = withdrawUnreachable(root, { now: now(), removePacket, mayFollow: (r) => !revoked.has(recipientKey(r)) });
          if (notices) notices.withdrawn += removed.length;
        }
      }
      log({ watch: "pass", ...done, events: done.events.length });
      log({ watch: "notices", ...notices });
      if (!toldReadiness) { toldReadiness = true; log({ watch: "readiness", ...watchReadiness(env, { boardReader: Boolean(pass.feed) }) }); }
      return { ...done, notices };
    } catch (e) {
      log({ watch: "pass-failed", error: String(e?.message ?? e).slice(0, 200) });
      return { failed: true };
    } finally {
      running = false;
    }
  };
  const timer = setTimer(tick, every);
  timer?.unref?.();
  return { tick, stop: () => clearTimer(timer) };
}

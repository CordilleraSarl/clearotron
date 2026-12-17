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
import { filingFile, filingFiles, load, save, withFilingLock, WATCHING_DIR } from "./store.mjs";
import { isDue, freshBaseline } from "./filing-state.mjs";
import { join } from "node:path";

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

// THE ACTIVITY PERIOD. A marker in the watch store says whether activity is on, and since when. A pass with the switch
// off marks it off, and lets go of the day Board checks began. Only a pass that finds it marked off, an actual switch
// from off to on, gives every filing a fresh baseline (filing-state.mjs), so nothing that arrived while off is told as
// news and coverage restarts. A store with no marker yet (a fresh store, or the first worker start with activity on)
// is no switch: baselines made already, by a person's find and confirmation, stay.
const periodFile = (root) => join(root, WATCHING_DIR, "activity-period.json");
const periodOf = (root) => { try { return load(periodFile(root)); } catch { return null; } };
const activityPeriodOpen = (root) => periodOf(root)?.state === "on";
function closeActivityPeriod(root, at) {
  if (periodOf(root)?.state === "off") return;
  rmSync(boardStartFile(root), { force: true });
  save(periodFile(root), { version: 2, state: "off", since: at.toISOString() });
}
async function openActivityPeriod(root, at) {
  const switchedOn = periodOf(root)?.state === "off";
  if (switchedOn) rmSync(boardStartFile(root), { force: true });
  for (const file of switchedOn ? filingFiles(root) : []) {
    let f;
    try { f = load(file); } catch { continue; }
    if (!f?.activity) continue;
    await withFilingLock(root, `${f.office}:${f.number}`, (path) => { const cur = load(path); if (cur?.activity) save(path, freshBaseline(cur)); });
  }
  save(periodFile(root), { version: 2, state: "on", since: at.toISOString() });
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
    // Each time activity is switched on, every list starts afresh (activityPeriod).
    if (!activityPeriodOpen(root)) await openActivityPeriod(root, now());
    const feed = boardFeedFor({ env, send: boardTransportFor({ send: transport.send ?? globalThis.fetch, pace, holds, now, requests }) });
    // The day Board checks began is recorded only by a pass that can read the Board, its key set; old day summaries
    // are let go.
    const startDay = feed && String(env[ODP_KEY_SETTING] ?? "").trim() ? boardStartDay(root, now()) : null;
    if (feed) pruneBoardDays(join(root, WATCHING_DIR, "board-days"), now());
    const usDue = () => filingFiles(root).map((file) => { try { return load(file); } catch { return null; } })
      .filter((f) => f?.office === "US" && isDue(f, now()));
    const boardFor = boardForPass({ feed, filings: usDue, filingOf: (serial) => load(filingFile(root, `US:${serial}`)), startDay, now });
    const activitySettings = { ...settings, activity: true };
    return { on, feed, sources: (office) => watchSourceFor(office, { settings: activitySettings,
      transport: office === "US" ? { ...transport, batch: true, documentPartsOf, boardFor } : transport }) };
  };
  const tick = async () => {
    if (running) return { skipped: "a pass is running" };
    running = true;
    try {
      const mayFollow = followerAccess(grantsForPass(loadGrants));
      const requests = {};
      const pass = await sourcesForPass(requests);
      if (!pass.on) closeActivityPeriod(root, now());
      const done = await checkPass(root, { sourceFor: pass.sources, intervalFor: intervalOf, mayFollow, now, pace, holds });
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

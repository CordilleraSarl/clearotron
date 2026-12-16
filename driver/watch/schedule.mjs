// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE BACKGROUND CHECKS: A PASS EVERY FEW MINUTES, EACH FILING READ WHEN ITS OWN SOURCE'S INTERVAL COMES DUE.
//
// The pass runs inside the worker, beside the notice pass, independently of any clearance however long it runs.
// Passes never overlap in one process, and a pass that fails is logged and the next one runs. Each pass reads the
// guest list afresh, so a person who lost access is stopped at the next pass, not at the next restart.
//
// The EU source reads the EUIPO settings clearances already use. The US source has no settings here until its live
// read settles its address and key, so it refuses, and it is unavailable to watches in any case until proved.

import { checkPass } from "./checker.mjs";
import { pacer } from "./limits.mjs";
import { watchSourceFor } from "./sources.mjs";
import { OFFICE_SETTINGS, settingsFromEnv } from "./source-catalogue.mjs";
import { followerAccess, grantsForPass } from "./access.mjs";
import { HOUR_MS, DAY_MS } from "./health.mjs";
import { noticePass } from "./deliver.mjs";
import { writeOutboxPacket } from "../outbox.mjs";
import { config } from "../driver.config.mjs";
import { loadProfiles } from "../profiles.mjs";
import { organisationName } from "../portal-access.mjs";
import { existsSync, rmSync } from "node:fs";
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
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let running = false;
  const sources = sourceFor ?? ((office) => watchSourceFor(office, { settings: settingsFromEnv(env) }));
  // EACH OFFICE WITHIN ITS ALLOWANCE, kept for as long as this worker runs: the spacing between reads of one office,
  // and the time before which an office that answered with a Retry-After is not read. Both live in this process only;
  // a restart starts them afresh, and a person's find, in the portal's or the connector's process, is paced by neither.
  const pace = pacer({ now, sleep });
  const holds = new Map();
  const tick = async () => {
    if (running) return { skipped: "a pass is running" };
    running = true;
    try {
      const mayFollow = followerAccess(grantsForPass(loadGrants));
      const done = await checkPass(root, { sourceFor: sources, intervalFor: intervalOf, mayFollow, now, pace, holds });
      log({ watch: "pass", ...done, events: done.events.length });
      // Office reads can take long enough for access to change. Re-read for the waiting packets and
      // names, then check each recipient again immediately before writing their packet.
      const grants = grantsForPass(loadGrants);
      const notices = noticePass(root, { now: now(), handOff, outboxHas, removePacket, defaultAgent: config.defaultAgent,
        mayFollow: followerAccess(grants), maySend: (recipient) => followerAccess(grantsForPass(loadGrants))(recipient),
        companyName: names(grants), openWatch });
      log({ watch: "notices", ...notices });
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

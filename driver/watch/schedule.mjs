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
import { watchSourceFor } from "./sources.mjs";
import { followerAccess, grantsForPass } from "./access.mjs";
import { HOUR_MS, DAY_MS } from "./health.mjs";
import { noticePass } from "./deliver.mjs";
import { writeOutboxPacket } from "../outbox.mjs";
import { config } from "../driver.config.mjs";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

export const PASS_EVERY_MS = 5 * 60_000;

/** A source's schedule: hourly for an office read directly, daily for a source that says so. */
export const intervalOf = (source) => (source?.checks === "daily" ? DAY_MS : HOUR_MS);

/** Each source's settings from the environment. */
export function settingsFromEnv(env = process.env) {
  return { euipo: { environment: env.EUIPO_ENVIRONMENT, clientId: env.EUIPO_CLIENT_ID, clientSecret: env.EUIPO_CLIENT_SECRET } };
}

/**
 * Start the background checks over the watch records under `root`. Every dependency can be handed in; `tick` runs
 * one pass now, followed by its notice pass. Returns `{ tick, stop }`.
 */
export function startWatchChecks({ root, env = process.env, every = PASS_EVERY_MS, now = () => new Date(), sourceFor = null,
  loadGrants = undefined, handOff = writeOutboxPacket, outboxHas = (name) => existsSync(join(config.outboxDir, `${name}.pending`)),
  removePacket = (name) => rmSync(join(config.outboxDir, `${name}.pending`), { force: true }), setTimer = setInterval, clearTimer = clearInterval, log = () => {} } = {}) {
  let running = false;
  const sources = sourceFor ?? ((office) => watchSourceFor(office, { settings: settingsFromEnv(env) }));
  const tick = async () => {
    if (running) return { skipped: "a pass is running" };
    running = true;
    try {
      const done = await checkPass(root, { sourceFor: sources, intervalFor: intervalOf, mayFollow: followerAccess(grantsForPass(loadGrants)), now });
      log({ watch: "pass", ...done, events: done.events.length });
      // What the pass found is owed now: each receipt recorded, and what may be sent handed to the outbox.
      const notices = noticePass(root, { now: now(), handOff, outboxHas, removePacket, defaultAgent: config.defaultAgent });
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

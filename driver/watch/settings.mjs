// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHAT INSTALLATION SETTINGS SHOWS OF WATCHING: each office's source and its health, and where notification setup
// stands. Read only; sources and keys change in terminal setup, and the delivery test is delivery-test.mjs.
//
// A source's health, in the board's order of what matters: `not-set-up` (a setting it needs is missing), `untested`
// (everything is set, but the source is unproved or has not yet read a filing on this installation), `interrupted`
// (active filings whose checks are interrupted, counted), `connected` (it has read a filing here).

import { watchPairs } from "./deliver.mjs";
import { FIXED_SOURCE } from "./sources.mjs";
import { deliveryStatus } from "./delivery-test.mjs";
import { HOUR_MS, DAY_MS } from "./health.mjs";

export const SOURCE_STATES = Object.freeze(["not-set-up", "untested", "interrupted", "connected"]);

/** Each office's source with its health, and notification setup. `sourceFor(office)` is the worker's own lookup. */
export function installationWatchSettings(root, { sourceFor }) {
  const interrupted = {};
  const readHere = {};
  for (const { filing, watch } of watchPairs(root).pairs) {
    if (filing.lastGood) readHere[watch.office] = true;
    if (watch.state !== "active" || !filing.interruption?.owedTo?.includes(watch.id)) continue;
    (interrupted[watch.office] ??= new Set()).add(watch.filingKey);
  }
  const sources = Object.keys(FIXED_SOURCE).map((office) => {
    const s = sourceFor(office);
    const count = interrupted[office]?.size ?? 0;
    const state = !s?.configured ? "not-set-up" : !s.available ? "untested" : count > 0 ? "interrupted" : readHere[office] ? "connected" : "untested";
    // `off` is the office switched off in setup, shown as Off where the source would be named.
    return { office, off: Boolean(s?.off), label: s?.off ? null : (s?.label ?? null), every: s?.checks === "daily" ? DAY_MS : HOUR_MS, state, interrupted: count };
  });
  return { sources, delivery: deliveryStatus(root) };
}

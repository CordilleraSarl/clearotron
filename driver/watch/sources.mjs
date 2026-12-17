// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHICH SOURCE READS EACH OFFICE FOR A WATCH: the catalogue (source-catalogue.mjs) with each source's reader attached.

import { euipoWatchSource } from "./sources/euipo.mjs";
import { usptoTsdrWatchSource } from "./sources/uspto-tsdr.mjs";
import { SOURCE_CATALOGUE, FIXED_SOURCE, sourceStateOf } from "./source-catalogue.mjs";

export { FIXED_SOURCE };
const MAKERS = Object.freeze({ "uspto-tsdr": usptoTsdrWatchSource, euipo: euipoWatchSource });
export const WATCH_SOURCES = Object.freeze(Object.fromEntries(Object.entries(SOURCE_CATALOGUE)
  .map(([id, meta]) => [id, Object.freeze({ ...meta, make: MAKERS[id] })])));

/**
 * The source that reads `office` for a watch, with `available` false and a reason while it is unproved. `settings`
 * holds each source's own settings by id; `transport` is passed to the source (tests hand in invented replies).
 * Null for an office no source reads.
 */
export function watchSourceFor(office, { settings = {}, transport = {} } = {}) {
  const state = sourceStateOf(office, settings);
  if (!state) return null;
  const { configured: _c, proved: _p, ...meta } = state;
  // AN OFFICE SWITCHED OFF IN SETUP is read by nothing, even where its key is there for clearances: a find says so, and
  // a pass skips a filing already watched there until it is switched on again.
  if (state.off) return { ...meta, configured: false, fetchOne: async () => ({ refused: { kind: "unavailable-source", reason: "off" } }), recordsOf: () => [] };
  const source = MAKERS[state.id](settings[state.id] ?? {}, transport);
  // Without the activity switch a read carries the status alone, as in the first beta: its records lose their lists
  // and the source names none, so nothing is recorded, shown or sent about them.
  if (settings.activity !== true) {
    const { batch: _b, ...plain } = source;
    return { ...plain, ...meta, configured: state.configured, activityParts: [],
      recordsOf: (body) => { const r = source.recordsOf(body); return Array.isArray(r) ? r.map(({ activity: _a, ...x }) => x) : r; } };
  }
  return { ...source, ...meta, configured: state.configured };
}

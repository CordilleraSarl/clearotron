// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHICH SOURCE READS EACH OFFICE FOR A WATCH, AND WHETHER IT IS PROVED.
//
// Until the administrator chooses a source per office, each office has one fixed source: the office itself. A
// source is offered to watches only once a live read of one public filing has been compared with the office's own
// page, field by field. Until then it stays unavailable, and an unproved source never holds up a proved one.
//
// `proved` changes in this file, by hand, in the change that records the live proof. Nothing at run time sets it.

import { euipoWatchSource } from "./sources/euipo.mjs";
import { usptoTsdrWatchSource } from "./sources/uspto-tsdr.mjs";

// `label` is the name a screen shows beside the check frequency ("USPTO · Hourly").
export const WATCH_SOURCES = Object.freeze({
// `configured` says whether the settings a source needs are all there, without reading anything: a source with none
// is "Not set up", and one with all of them but no live proof is "Untested".
  "uspto-tsdr": Object.freeze({ id: "uspto-tsdr", office: "US", name: "USPTO TSDR", label: "USPTO", checks: "hourly", proved: false, make: usptoTsdrWatchSource,
    configured: (cfg) => Boolean(cfg.caseUrl && cfg.keyHeader && cfg.key) }),
  euipo: Object.freeze({ id: "euipo", office: "EU", name: "EUIPO", label: "EUIPO", checks: "hourly", proved: false, make: euipoWatchSource,
    configured: (cfg) => Boolean(cfg.clientId && cfg.clientSecret) }),
});

/** One source per office until the administrator's own choice exists. */
export const FIXED_SOURCE = Object.freeze({ US: "uspto-tsdr", EU: "euipo" });

/**
 * The source that reads `office` for a watch, with `available` false and a reason while it is unproved. `settings`
 * holds each source's own settings by id; `transport` is passed to the source (tests hand in invented replies).
 * Null for an office no source reads.
 */
export function watchSourceFor(office, { settings = {}, transport = {} } = {}) {
  const meta = WATCH_SOURCES[FIXED_SOURCE[String(office ?? "").toUpperCase()]];
  if (!meta) return null;
  const source = meta.make(settings[meta.id] ?? {}, transport);
  return { ...source, name: meta.name, label: meta.label, checks: meta.checks, configured: meta.configured(settings[meta.id] ?? {}),
    available: meta.proved, unavailableReason: meta.proved ? null : "not-proved" };
}

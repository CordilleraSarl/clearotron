// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WATCH SOURCES AS A CATALOGUE: WHICH SOURCE READS EACH OFFICE, WHAT IT NEEDS, AND WHETHER IT IS PROVED.
//
// Nothing here reads an office or loads a source's code, so terminal setup can plan from it before anything else is
// loaded (setup.mjs); sources.mjs attaches each source's reader. Until the administrator chooses among several sources,
// each office has one fixed source: the office itself. A source is offered to watches only once a live read of one
// public filing has been compared with the office's own page, field by field. Until then it stays unavailable.
//
// `proved` changes in this file, by hand, in the change that records the live proof. Nothing at run time sets it.

// `label` is the name a screen shows beside the check frequency ("USPTO · Hourly"). `configured` says whether the
// settings a source needs are all there, without reading anything: a source with any missing is "Not set up", and one
// with all of them is "Untested" until it has read a filing on this installation (settings.mjs).
export const SOURCE_CATALOGUE = Object.freeze({
  // PROVED, 2026-12-16: one live read of USPTO's own documented example through the reader, with a TSDR key, compared
  // with the office's public page field by field. Number, mark, owner, class, status wording and status date agreed;
  // the page shows no status code. The reply is ST.96 and its events are not status history, so the read says
  // `latest-status-only`.
  "uspto-tsdr": Object.freeze({ id: "uspto-tsdr", office: "US", name: "USPTO TSDR", label: "USPTO", checks: "hourly", proved: true,
    // Its one setting is the installation's TSDR key; the address and the header are USPTO's, fixed in the source.
    configured: (cfg) => Boolean(String(cfg.key ?? "").trim()) }),
  // PROVED, 2026-12-16: one live read of a public application through the reader, in two requests (a token and the
  // record), compared with the office's page field by field. Number, mark, owner, classes and status agreed; the status
  // date is the date the current status was published (for a registration, its publication, days after the registration
  // date). The record carries no history, and the read says so (`latest-status-only`).
  euipo: Object.freeze({ id: "euipo", office: "EU", name: "EUIPO", label: "EUIPO", checks: "hourly", proved: true,
    // Production only: the source refuses EUIPO's sandbox, so a credential for it is not this source's setting.
    configured: (cfg) => Boolean(cfg.clientId && cfg.clientSecret && String(cfg.environment ?? "").trim() === "production") }),
});

/** One source per office until the administrator's own choice exists. */
export const FIXED_SOURCE = Object.freeze({ US: "uspto-tsdr", EU: "euipo" });

/** Each office's switch, as setup writes it: the source's id, or `off`. Unset leaves the office's one source on. */
export const OFFICE_SETTINGS = Object.freeze({ US: "CLEAROTRON_WATCH_US_SOURCE", EU: "CLEAROTRON_WATCH_EU_SOURCE" });

/** The US source's key: a TSDR key of its own, never the bulk register download's `USPTO_API_KEY`. */
export const TSDR_KEY_SETTING = "CLEAROTRON_WATCH_TSDR_KEY";

/**
 * The internal switch for the rehearsal of activity checks, `on` or off. Nothing writes it and no screen shows it. Off,
 * every source reads what the first beta read, for a preview, a confirmation and a scheduled check alike: no office
 * entries, documents or Board days are recorded, so no person's view or notice carries any.
 */
export const REHEARSAL_ACTIVITY_SETTING = "CLEAROTRON_WATCH_REHEARSAL_ACTIVITY";
export const rehearsalActivityOn = (env = process.env) => String(env?.[REHEARSAL_ACTIVITY_SETTING] ?? "").trim() === "on";

/** Each source's settings from the environment, each office's switch, and whether activity is read. */
export function settingsFromEnv(env = process.env) {
  const offices = Object.fromEntries(Object.entries(OFFICE_SETTINGS).map(([office, name]) => [office, String(env[name] ?? "").trim() || null]));
  return { offices, ...(rehearsalActivityOn(env) ? { activity: true } : {}), "uspto-tsdr": { key: env[TSDR_KEY_SETTING] },
    euipo: { environment: env.EUIPO_ENVIRONMENT, clientId: env.EUIPO_CLIENT_ID, clientSecret: env.EUIPO_CLIENT_SECRET } };
}

/**
 * What an office's source is, from settings alone: its catalogue entry, whether the office is switched off, whether
 * its settings are there, and whether it is available to watches. Null for an office no source reads.
 */
export function sourceStateOf(office, settings = {}) {
  const key = String(office ?? "").toUpperCase();
  const meta = SOURCE_CATALOGUE[FIXED_SOURCE[key]];
  if (!meta) return null;
  if (settings.offices?.[key] === "off") return { ...meta, office: key, off: true, configured: false, available: false, unavailableReason: "off" };
  return { ...meta, office: key, off: false, configured: meta.configured(settings[meta.id] ?? {}),
    available: meta.proved, unavailableReason: meta.proved ? null : "not-proved" };
}

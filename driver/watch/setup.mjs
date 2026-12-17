// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// SETUP FOR WATCHING: WHAT TERMINAL SETUP OFFERS, AND WHAT EACH ANSWER WRITES. Planning only: bin/onboard.mjs asks the
// questions and writes the settings; nothing here reads an office or spends on a connection.
//
// 1. AN UPGRADE CHANGES NOTHING. An installation that never chose watching is offered Clearances only first, and that
//    answer writes nothing at all. Watching is on only where someone chose it.
// 2. EVERY NAME WRITTEN IS ONE THE WORKER READS: `CLEAROTRON_WATCHING` (runner.mjs) and each office's switch
//    (source-catalogue.mjs OFFICE_SETTINGS, read by the worker through schedule.mjs). A name nothing read would leave the setting unset with no error anywhere.
// 3. A SOURCE WITH EVERY SETTING IS SHOWN UNTESTED: setup reads no office, so it cannot know this installation's key
//    works, and a metered connection is not tested by spending in setup. The worker's first good read makes it
//    Connected (settings.mjs). One with a setting missing is Not set up, and the plan names what it needs.
// 4. CLEARANCE SETTINGS ARE LEFT ALONE. Choosing or removing watching touches only the names above, so clearance
//    settings and every watch's history stay as they are.

// Only the catalogue: nothing that reads an office or loads a source's code is loaded with setup.
import { FIXED_SOURCE, OFFICE_SETTINGS, SOURCE_CATALOGUE, TSDR_KEY_SETTING, settingsFromEnv, sourceStateOf } from "./source-catalogue.mjs";

/** The board's first question and its three answers, in the board's words. */
export const SERVICES_QUESTION = "What do you want to set up?";
export const SERVICE_CHOICES = Object.freeze([
  Object.freeze({ id: "clearances-and-watching", label: "Clearances and watching", detail: "Run searches and follow filings.", clearances: true, watching: true }),
  Object.freeze({ id: "clearances-only", label: "Clearances only", detail: "You can add watching later.", clearances: true, watching: false }),
  Object.freeze({ id: "watching-only", label: "Watching only", detail: "Start with a US or EU office connection.", clearances: false, watching: true }),
]);

/** The settings each source needs, which setup asks for where they are missing. Null: none can be set up yet. */
export const SOURCE_NEEDS = Object.freeze({
  euipo: Object.freeze(["EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"]),
  "uspto-tsdr": Object.freeze([TSDR_KEY_SETTING]),
});

/** The step line setup prints before it asks for the US source's key, in the approved words. */
export const US_KEY_STEP = "Use a TSDR key for US status checks.";

/** The line under the Watch sources table when every office is switched off, in the approved words. */
export const NO_OFFICE_LINE = "Choose at least one office to watch.";

/**
 * Setup's closing summary for watching: each office's row and its source, as the Watch sources table shows them
 * ("US watches USPTO · Hourly · EU watches Off"), or "" where watching is off, for the summary's "not set" form.
 */
export function watchingSummary(env = {}) {
  if (!isOn(env)) return "";
  const settings = settingsFromEnv(env);
  return Object.keys(OFFICE_SETTINGS).map((office) => {
    const s = sourceStateOf(office, settings);
    return `${OFFICE_ROWS[office]} ${sourceCell(s.off ? { state: "off" } : { label: s.label, checks: s.checks })}`;
  }).join(" · ");
}

/** The board's name for each office's row in the Watch sources table. */
export const OFFICE_ROWS = Object.freeze({ US: "US watches", EU: "EU watches" });

const every = (checks) => (checks === "daily" ? "Daily" : "Hourly");
/** What the table shows for one office: its source and how often it checks, or Off. */
export const sourceCell = (entry) => (entry.state === "off" ? "Off" : `${entry.label} · ${every(entry.checks)}`);

/** What setup offers for one office: its one source, or Off. */
export function officeOptions(office) {
  const meta = SOURCE_CATALOGUE[FIXED_SOURCE[office]];
  return [{ label: `${meta.label} · ${every(meta.checks)}`, value: meta.id }, { label: "Off", value: "off" }];
}

const isOn = (env) => String(env.CLEAROTRON_WATCHING ?? "").trim() === "on";

/** The answer setup offers first: watching where it is on, otherwise Clearances only, so an upgrade keeps it off. */
export function servicesOffered(env = {}) {
  return isOn(env) ? "clearances-and-watching" : "clearances-only";
}

/**
 * What one run of setup writes for watching. `service` is a SERVICE_CHOICES id; `offices` maps an office to its
 * source's id or `off`, defaulting to what the installation has, then to the office's one source; `env` is what the
 * installation already has. Returns `{ set, clearanceSteps, sources }` (`set` holds only watching's own names), or
 * `{ refused }` for an unknown answer, an unknown source, or every office off.
 */
export function watchSetupPlan({ service, offices = {}, env = {} }) {
  const choice = SERVICE_CHOICES.find((c) => c.id === service);
  if (!choice) return { refused: "unknown-service" };
  if (!choice.watching) return { set: isOn(env) ? { CLEAROTRON_WATCHING: "off" } : {}, clearanceSteps: true, sources: [] };
  const set = { CLEAROTRON_WATCHING: "on" };
  for (const [office, name] of Object.entries(OFFICE_SETTINGS)) {
    const value = String(offices[office] ?? env[name] ?? FIXED_SOURCE[office]).trim();
    if (value !== "off" && value !== FIXED_SOURCE[office]) return { refused: "unknown-source", office, value };
    set[name] = value;
  }
  if (Object.values(OFFICE_SETTINGS).every((name) => set[name] === "off")) return { refused: "no-office" };
  const settings = settingsFromEnv({ ...env, ...set });
  const sources = Object.keys(OFFICE_SETTINGS).map((office) => {
    const s = sourceStateOf(office, settings);
    if (s.off) return { office, source: null, state: "off", needs: [] };
    const needs = SOURCE_NEEDS[s.id];
    return { office, source: s.id, label: s.label, checks: s.checks,
      state: !s.configured ? "not-set-up" : "untested",
      needs: needs === null ? null : needs.filter((k) => !String(env[k] ?? "").trim()) };
  });
  return { set, clearanceSteps: choice.clearances, sources };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// use-period-block.mjs — WHETHER EACH REGISTRATION IS STILL INSIDE ITS OWNER'S PERIOD TO START USING IT, as a block in the
// messages that rate and review on both levels, and the run's record of it (use-period.mjs computes; this reads the run).
//
// A clearance: one group per placement row, its registrations' office and registration date read from the named band the
// row was placed from. A Knockout: one group per name, from the filings held for it. The reference date is the order's own
// date where the run kept it, else the start of the run that served the order (use-period.mjs). Each clearance dispatch
// writes the run's record, use-period.json.
import { readFileSync, writeFileSync } from "node:fs";
import { referenceDate, usePeriod, usePeriodBlock } from "./use-period.mjs";

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const idOf = (x) => one(typeof x === "string" ? x : x?.record_id ?? x?.recordId ?? x?.id ?? x?.uri);

/** A clearance's groups: one per placement row, each registration's period. Reads the run's files. */
export function clearanceUsePeriodGroups(P) {
  const band = new Map((readJsonOr(P.registerNamedBand)?.enumerated ?? []).map((e) => [one(e?.record_id).toLowerCase(), e]));
  const reference = referenceDate(P.runDir);
  return (readJsonOr(P.placementModel)?.placements ?? []).map((row) => ({
    label: `Row "${one(row?.mark)}"${one(row?.owner) ? ` (${one(row.owner)})` : ""}`,
    periods: (Array.isArray(row?.records) ? row.records : []).map(idOf).filter(Boolean).map((id) => {
      const e = band.get(id.toLowerCase());
      return usePeriod({ recordId: id, office: e?.office ?? null, registrationDate: e?.registration_date ?? null }, reference);
    }),
  }));
}

/** The block for a clearance stage, written to the run's record as it is built. */
export function usePeriodExtra(ctx, { stage }) {
  const P = ctx.paths;
  const groups = clearanceUsePeriodGroups(P);
  if (groups.some((g) => g.periods.length) && P.usePeriod) {
    try { writeFileSync(P.usePeriod, JSON.stringify({ schema: 1, level: "clearance", stage, reference: referenceDate(P.runDir), groups }, null, 1)); } catch { /* the block still rides */ }
  }
  return usePeriodBlock(groups);
}

/** A Knockout's groups: one per name, from the filings held for it (register-records.json). names: null for every name. */
export function knockoutUsePeriodGroups(recordsDoc, runDir, names = null) {
  const want = names ? new Set(names.map((n) => one(n).toLowerCase())) : null;
  const reference = referenceDate(runDir);
  return (recordsDoc?.marks ?? []).filter((m) => !want || want.has(one(m?.name).toLowerCase())).map((m) => ({
    label: `Name "${one(m?.name)}"`,
    periods: (Array.isArray(m?.records) ? m.records : []).filter((r) => idOf(r)).map((r) => usePeriod({ recordId: idOf(r), office: r?.territory ?? null, registrationDate: r?.registrationDate ?? null }, reference)),
  }));
}

/** The Knockout block for a group of names, read from the run. */
export function knockoutUsePeriodBlock(K, names = null) {
  if (!K?.registerRecords) return "";
  return usePeriodBlock(knockoutUsePeriodGroups(readJsonOr(K.registerRecords), K.runDir, names));
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// use-period.mjs — WHETHER EACH REGISTRATION IS STILL INSIDE ITS OWNER'S PERIOD TO START USING IT, computed from its dates
// and its office's period (use-periods.json), for the stages that rate and review on either level.
//
// A registration inside that period has full force though nothing is on sale; past it, with no use found, the owner's
// position is weaker. That reading is the model's, with the owner's use beside it (owner-use.mjs), and local counsel's to
// confirm. This computes dates and a status, and says nothing of what they mean.
//
// THE STATUS: `inside` or `ended` where the office's period runs from the registration date the record gives; otherwise
// `not computed`, with the reason: the office is not listed (there is never a default length), its period runs from
// another date, or the record holds no registration date. A renewal is never read as use and never restarts the period:
// only the registration date is read.
//
// THE REFERENCE DATE is the date the order was placed, where the run kept its order with that date; else the start of the
// run that served the order, from that run's own log. Either way the block says which. A replay of a saved run reads the
// original run's order and log, never its own clock.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "./run-record.mjs";
import { readAcceptedOrder } from "./accepted-order.mjs";

export const USE_PERIOD_STATUSES = Object.freeze(["inside", "ended", "not computed"]);
// The heading is design's draft wording, character for character.
export const USE_PERIOD_HEADING = "Whether each registration is still inside its owner's period to start using it, computed from its dates and the office's period. A renewal is not use. Local counsel confirms the period.";
export const USE_PERIOD_FILE = "use-period.json";

const TABLE_FILE = join(dirname(fileURLToPath(import.meta.url)), "use-periods.json");
let TABLE = null;
/** The table of periods by office code (use-periods.json). */
export const periodTable = () => (TABLE ??= JSON.parse(readFileSync(TABLE_FILE, "utf8")).offices);

const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
/** A record id's office: the code after /mark/ (`/mark/em/0001` → `em`), else the record's own. PURE. */
export const officeOf = (recordId, fallback = null) => String(recordId ?? "").split("/").filter(Boolean)[1]?.toLowerCase() || (fallback ? String(fallback).toLowerCase() : null);
const dateOnly = (d) => { const m = String(d ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
/** A date plus whole years, on the calendar: 29 February lands on 28 February in a year that has none. PURE. */
export function addYears(date, years) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${String(y + years).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * One registration's period. PURE but for the table.
 * @param {{recordId: string, office?: string|null, registrationDate?: string|null}} reg
 * @param {{date: string|null, which: string}} reference
 */
export function usePeriod(reg, reference, table = periodTable()) {
  const office = officeOf(reg.recordId, reg.office);
  const entry = office ? table[office] ?? null : null;
  const base = { record: one(reg.recordId), office, registered: dateOnly(reg.registrationDate), years: entry?.years ?? null,
    statute: entry?.statute ?? null, source: entry?.source ?? null, ends: null, reference: reference?.date ?? null, reference_is: reference?.which ?? null };
  const not = (why) => ({ ...base, status: "not computed", why });
  if (!entry) return not("period not listed");
  if (entry.not_computed) return not(entry.not_computed);
  if (entry.runs_from !== "registration" || !Number.isInteger(entry.years)) return not("the period does not run from the registration date");
  if (!base.registered) return not("not registered");
  if (!base.reference) return not("no reference date");
  const ends = addYears(base.registered, entry.years);
  return { ...base, ends, status: base.reference < ends ? "inside" : "ended" };
}

/** The reference date: the order's own date where the run kept it, else the start of the run that served the order. */
export function referenceDate(runDir) {
  const placed = dateOnly(readAcceptedOrder(runDir)?.enqueuedAt);
  if (placed) return { date: placed, which: "the date the order was placed" };
  try {
    for (const line of readFileSync(paths(runDir).run, "utf8").split("\n")) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      const d = dateOnly(row?.ts ?? row?.at);
      if (d) return { date: d, which: "the start of the run that served the order" };
    }
  } catch { /* no log */ }
  return { date: null, which: "none: the run's log holds no start" };
}

/** One registration's line: data only. PURE. */
export function usePeriodLine(p) {
  if (p.status === "not computed") return `- ${p.record} (${p.office ?? "office unknown"}): not computed: ${p.why}`;
  return `- ${p.record} (${p.office}): registered ${p.registered}; period ${p.years} years (${p.statute}), ends ${p.ends}; reference date ${p.reference} (${p.reference_is}): ${p.status}`;
}

/**
 * The block: the heading, then per group (a placement row, or a name's filings) each computed registration on its own
 * line and the rest counted by reason, so an order of hundreds of registrations in unlisted offices stays readable.
 * groups: [{ label, periods }]. Returns "" where no group holds a registration. PURE.
 */
export function usePeriodBlock(groups) {
  const out = [];
  for (const g of groups ?? []) {
    const ps = g?.periods ?? [];
    if (!ps.length) continue;
    out.push(`${g.label}:`);
    for (const p of ps.filter((x) => x.status !== "not computed")) out.push(usePeriodLine(p));
    const why = new Map();
    for (const p of ps.filter((x) => x.status === "not computed")) {
      const k = p.why;
      if (!why.has(k)) why.set(k, new Map());
      const offices = why.get(k);
      offices.set(p.office ?? "unknown", (offices.get(p.office ?? "unknown") ?? 0) + 1);
    }
    for (const [k, offices] of why) {
      const n = [...offices.values()].reduce((a, b) => a + b, 0);
      out.push(`- ${n} registration(s) not computed: ${k} (${[...offices].map(([o, c]) => `${o} ${c}`).join(", ")})`);
    }
  }
  return out.length ? [USE_PERIOD_HEADING, ...out].join("\n") : "";
}

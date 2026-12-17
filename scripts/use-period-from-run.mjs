#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// use-period-from-run.mjs — whether each registration handed to rating is still inside its owner's period to start using
// it, computed from a saved run, offline.
//
//   node scripts/use-period-from-run.mjs --run <saved run directory> [--json <file>]
//
// The same computation the pipeline hands the stages (driver/use-period.mjs): a clearance's placement rows, their dates
// from the named band; a Knockout's held filings. The reference date is the order's own date where the run kept it, else
// the start of the run that served the order, so a run read months later reads its own date. Prints the counts per status, by office; never a mark or
// a name. --json writes the groups. Exits 2 on a directory that is not a run.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";
import { USE_PERIOD_STATUSES, referenceDate } from "../driver/use-period.mjs";
import { clearanceUsePeriodGroups, knockoutUsePeriodGroups } from "../driver/use-period-block.mjs";
import { koPaths } from "../driver/stages-knockout.mjs";
import { paths } from "../driver/run-record.mjs";

/** The groups for a saved run, and its level. Reads files only. */
export function usePeriodFromRun(runDir) {
  const P = paths(runDir);
  if (existsSync(join(runDir, "knockout-findings.json")) && !existsSync(P.findings)) {
    let doc = null;
    try { doc = JSON.parse(readFileSync(koPaths(runDir).registerRecords, "utf8")); } catch { doc = null; }
    return { level: "knockout", groups: knockoutUsePeriodGroups(doc, runDir) };
  }
  if (!existsSync(P.placementModel)) return null;
  return { level: "clearance", groups: clearanceUsePeriodGroups(P) };
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : null; };
  const runDir = arg("--run");
  if (!runDir) { console.error("usage: use-period-from-run.mjs --run <saved run directory> [--json <file>]"); process.exit(2); }
  const got = usePeriodFromRun(runDir);
  if (!got) { console.error("use-period-from-run: not a saved run (no placements.json, and not a Knockout)"); process.exit(2); }
  const periods = got.groups.flatMap((g) => g.periods);
  const byOffice = new Map();
  for (const p of periods) {
    const k = p.office ?? "unknown";
    if (!byOffice.has(k)) byOffice.set(k, Object.fromEntries(USE_PERIOD_STATUSES.map((s) => [s, 0])));
    byOffice.get(k)[p.status]++;
  }
  const total = Object.fromEntries(USE_PERIOD_STATUSES.map((s) => [s, periods.filter((p) => p.status === s).length]));
  const ref = referenceDate(runDir);
  console.log(`use-period-from-run: ${got.level}, ${periods.length} registration(s), reference date ${ref.date ?? "none"}: ${USE_PERIOD_STATUSES.map((s) => `${s} ${total[s]}`).join("; ")}`);
  for (const [o, c] of [...byOffice].sort((a, b) => (b[1].inside + b[1].ended) - (a[1].inside + a[1].ended) || a[0].localeCompare(b[0]))) {
    if (c.inside + c.ended) console.log(`  ${o}: inside ${c.inside}, ended ${c.ended}, not computed ${c["not computed"]}`);
  }
  const why = new Map();
  for (const p of periods.filter((x) => x.status === "not computed")) why.set(p.why, (why.get(p.why) ?? 0) + 1);
  for (const [w, n] of why) console.log(`  not computed, ${w}: ${n}`);
  if (arg("--json")) writeFileSync(arg("--json"), JSON.stringify({ schema: 1, level: got.level, reference: ref, groups: got.groups }, null, 1));
}

if (isEntrypoint(import.meta.url)) main();

#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// owner-checks-from-run.mjs — the owners a saved clearance's placement step named for a check, counted; and, only when
// told to, asked.
//
//   node scripts/owner-checks-from-run.mjs --run <saved run directory>          counts only; sends nothing
//   node scripts/owner-checks-from-run.mjs --run <saved run directory> --ask    asks them, and writes the run's record
//
// Without --ask it reads placements.json and prints how many rows the step named, the owners and distinct questions they
// come to, and the named rows whose record states no owner. Nothing is sent. That is the count to give before any
// question is asked.
//
// --ask DOES SEND THEM, each one a paid question: on the run's own service and tier, as the pipeline asks them before the
// writer (driver/clearance-owner-checks.mjs), and writes _driver/owner-checks.json beside the run's other records, so a
// replay that runs the writer as a single stage reads the answers. It asks only what the run holds no answer to.
// Prints counts only, never a name. Exits 2 on a directory that is not a clearance run.
import { existsSync, readFileSync } from "node:fs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";
import { askNamedOwners, namedOwnerCounts } from "../driver/clearance-owner-checks.mjs";
import { paths } from "../driver/run-record.mjs";

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

async function main() {
  const argv = process.argv.slice(2);
  const arg = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : null; };
  const runDir = arg("--run");
  if (!runDir) { console.error("usage: owner-checks-from-run.mjs --run <saved run directory> [--ask]"); process.exit(2); }
  const P = paths(runDir);
  if (!existsSync(P.placementModel)) { console.error("owner-checks-from-run: not a clearance run (no placements.json)"); process.exit(2); }
  const c = namedOwnerCounts(readJsonOr(P.placementModel), readJsonOr(P.registerNamedBand));
  console.log(`owner-checks-from-run: ${c.rows_named} row(s) named, ${c.owners} owner(s), ${c.questions} distinct question(s); ${c.rows_without_owner} named row(s) state no owner`);
  if (!argv.includes("--ask")) return;
  const rec = await askNamedOwners(runDir);
  if (!rec) { console.error("owner-checks-from-run: the checks did not run; the run log says why"); process.exit(1); }
  const n = (f) => rec.checks.filter(f).length;
  console.log(`  asked: ${n((x) => x.ok)} answered, ${n((x) => !x.ok && !x.notRun)} unanswered, ${n((x) => x.notRun)} not sent; recorded in the run's _driver/owner-checks.json`);
}

if (isEntrypoint(import.meta.url)) main();

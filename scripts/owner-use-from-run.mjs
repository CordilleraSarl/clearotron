#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// owner-use-from-run.mjs — what each owner does with its mark, filled from a saved run, offline.
//
//   node scripts/owner-use-from-run.mjs --run <saved run directory> [--json <file>]
//
// The same shape the pipeline writes (driver/owner-use.mjs), from what the run kept, with no network call:
//   · a clearance: the owner of every placement row; an owner the placement step named has the check asked for it before
//     the writer; otherwise an owner is looked up where the run kept a research answer whose question names it, or
//     recorded a research call that did not answer; where the writer's own use check names it; every other owner reads
//     `not looked for`;
//   · a Knockout: every owner of a held filing, with the owner lookup the run made for it.
// Prints the counts per status, and never a name. On a clearance it also prints the checks asked before the writer apart
// from the writer's own use checks: how many owners were named, asked and answered, and how many use checks the writer
// still made. --json writes the records. Exits 2 on a directory that is not a run.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";
import { OWNER_USE_STATUSES, clearanceOwnerUse, ownerUseDocument } from "../driver/owner-use.mjs";
import { failedResearchCalls, ownerChecksBeforeRating, writersUseChecks } from "../driver/owner-use-block.mjs";
import { runResearchAnswers } from "../driver/research-answers.mjs";
import { koPaths, ownerUseRecords } from "../driver/stages-knockout.mjs";
import { paths } from "../driver/run-record.mjs";

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** The records for a saved run, and its level. Reads files only. */
export function ownerUseFromRun(runDir) {
  const P = paths(runDir);
  if (existsSync(join(runDir, "knockout-findings.json")) && !existsSync(P.findings)) {
    return { level: "knockout", records: ownerUseRecords(koPaths(runDir)) };
  }
  if (!existsSync(P.placementModel)) return null;
  // Preset is not kept beside an answer; the call log's record of the same question supplies it where it has one.
  const presetOf = new Map();
  for (const line of (existsSync(P.readingLog) ? readFileSync(P.readingLog, "utf8").split("\n") : [])) {
    try { const r = JSON.parse(line); if (r?.tool === "perplexity_research" && r?.args?.task) presetOf.set(r.args.task, r.args.preset ?? null); } catch { /* not a row */ }
  }
  const before = ownerChecksBeforeRating(P);
  const useChecks = writersUseChecks(P.findings);
  const kept = readJsonOr(P.ownerChecks);
  return {
    level: "clearance",
    records: clearanceOwnerUse({
      rows: readJsonOr(P.placementModel)?.placements ?? [],
      answers: runResearchAnswers(runDir).map((a) => ({ ...a, preset: presetOf.get(a.task) ?? null })),
      failed: failedResearchCalls(P.readingLog),
      useChecks,
      ...before,
    }),
    // The checks asked before the writer, kept apart from the writer's own: step 4 reads whether the writer still asks.
    beforeRating: kept ? {
      asked_to_name: kept.asked_to_name === true, named: before.checks.length,
      sent: before.checks.filter((c) => !c.notRun).length, answered: before.checks.filter((c) => c.ok).length,
      not_sent: before.checks.filter((c) => c.notRun).length,
    } : null,
    writersUseChecks: useChecks.length,
  };
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : null; };
  const runDir = arg("--run");
  if (!runDir) { console.error("usage: owner-use-from-run.mjs --run <saved run directory> [--json <file>]"); process.exit(2); }
  const got = ownerUseFromRun(runDir);
  if (!got) { console.error("owner-use-from-run: not a saved run (no placements.json, and not a Knockout)"); process.exit(2); }
  const counts = Object.fromEntries(OWNER_USE_STATUSES.map((s) => [s, got.records.filter((r) => r.status === s).length]));
  console.log(`owner-use-from-run: ${got.level}, ${got.records.length} owner(s): ${OWNER_USE_STATUSES.map((s) => `${s} ${counts[s]}`).join("; ")}`);
  if (got.level === "clearance") {
    const b = got.beforeRating;
    console.log(`  before the writer: ${b ? `${b.asked_to_name ? "placement was asked to name owners" : "placement was not asked to name owners"}; ${b.named} named, ${b.sent} sent, ${b.answered} answered, ${b.not_sent} not sent` : "no owner checks kept (the run predates them)"}; the writer's own use checks: ${got.writersUseChecks}`);
  }
  if (arg("--json")) writeFileSync(arg("--json"), JSON.stringify(ownerUseDocument(got.records, { level: got.level }), null, 1));
}

if (isEntrypoint(import.meta.url)) main();

#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// name-forms.mjs — label the registrations that are the name in another form (driver/name-forms.mjs) from a saved run
// folder, offline and READ-ONLY: the same labels a run writes to `_driver/name-forms.json` with its band, so a run that
// finished before the labels existed, or a test of the rating text on saved runs, reads what a new run would. It NEVER
// writes to the run folder and makes no network call.
//
//   node scripts/name-forms.mjs --run <run dir> [--out <file>]
//   node scripts/name-forms.mjs --tally --run <run dir> [--run <run dir> ...]
//
// --out    write the labels' JSON there (one run only). Without it, the JSON is printed.
// --tally  per run, how many registrations carry each label. Counts only: no mark, no record id is printed, and each run
//          is named by its place among the --run arguments, since a run's path can carry the mark.
import { writeFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { FORM_LABELS } from "../driver/name-forms.mjs";
import { nameFormsFromRun } from "../driver/name-forms-block.mjs";

const argv = process.argv.slice(2);
const all = (flag) => argv.flatMap((a, i) => (a === flag && argv[i + 1] != null ? [argv[i + 1]] : []));
const die = (msg) => { process.stderr.write(`name-forms: ${msg}\n`); process.exit(2); };

const runs = all("--run");
if (!runs.length) die("--run <run dir> is required");

if (argv.includes("--tally")) {
  for (const [i, r] of runs.entries()) {
    let line;
    try {
      const doc = nameFormsFromRun(r);
      const labels = Object.fromEntries(FORM_LABELS.map((l) => [l, 0]));
      for (const x of Object.values(doc.records)) for (const l of Object.values(x.forms)) labels[l.label] += 1;
      line = { run: i + 1, state: doc.state, manifest: doc.manifest ?? null, forms: doc.forms.length, labelled: Object.keys(doc.records).length, labels };
    } catch (e) { line = { run: i + 1, error: String(e?.message ?? e).slice(0, 200).split(r).join("<run>") }; }
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
  process.exit(0);
}

if (runs.length > 1) die("one --run at a time, except with --tally");
const runDir = resolve(runs[0]);
const json = `${JSON.stringify(nameFormsFromRun(runDir), null, 2)}\n`;
const out = all("--out")[0] ?? null;
if (!out) { process.stdout.write(json); process.exit(0); }
const rel = relative(runDir, resolve(out));
if (!rel.startsWith("..") && !isAbsolute(rel)) die("--out is inside the run folder; a saved run is evidence and is never written to");
writeFileSync(resolve(out), json);

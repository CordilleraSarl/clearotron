#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// word-crowding.mjs — build the per-word counts fact (driver/word-crowding.mjs) from a saved run folder, offline and
// READ-ONLY: the same fact a run writes to `_driver/word-crowding.json` before its writer's dispatch, so a run that finished
// before the fact existed, or a test of the rating text on saved runs, reads what a new run would. It NEVER writes to the
// run folder and makes no network call.
//
//   node scripts/word-crowding.mjs --run <run dir> [--name <name> ...] [--out <file>] [--block]
//   node scripts/word-crowding.mjs --gap --run <run dir> [--run <run dir> ...]
//
// --name   a name to build the fact for (repeatable), as a Knockout's names; default: the order's title and the plan's
//          classes. A Knockout name takes the classes it was counted in.
// --out    write the fact's JSON there (one run only). Without it, the JSON is printed.
// --block  print the block the writer and the reviewer read, instead of the JSON.
// --gap    per run, for each column, how many word-and-office pairs have a count of their own and how many read `not
//          counted` (an office the order searched with no count for that word), and how many word cells read `not counted`
//          or hold only a count over the offices together. Counts only: no word, no mark, no question id is printed, and
//          each run is named by its place among the --run arguments, since a run's path can carry the mark.
import { writeFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { COLUMNS, wordCrowdingFromRun } from "../driver/word-crowding.mjs";
import { wordCrowdingBlock } from "../driver/word-crowding-block.mjs";

const argv = process.argv.slice(2);
const all = (flag) => argv.flatMap((a, i) => (a === flag && argv[i + 1] != null ? [argv[i + 1]] : []));
const one = (flag) => all(flag)[0] ?? null;
const die = (msg) => { process.stderr.write(`word-crowding: ${msg}\n`); process.exit(2); };

const runs = all("--run");
if (!runs.length) die("--run <run dir> is required");
const names = all("--name");
const out = one("--out");

/** The offices one cell has a count of its own for: an exhausted enumeration's whole reach, else the offices listed. */
function officesCounted(cell) {
  const out = new Set();
  for (const c of cell?.counts ?? []) {
    if (c.what === "records" && c.exact && Array.isArray(c.covered)) for (const o of c.covered) out.add(o);
    for (const o of c.offices ?? []) if (c.exact || c.what === "register") out.add(o.office);
  }
  return out;
}

/** The cells of one run's fact, tallied: no word leaves this function. */
function gapOf(doc) {
  const t = { state: doc.state, names: doc.names.length, words: 0, officesSearched: 0 };
  for (const c of COLUMNS) {
    t[c] = { counted: 0, notCounted: 0 };
    if (c !== "marketplace") Object.assign(t[c], { officesTogetherOnly: 0, pairsCounted: 0, pairsNotCounted: 0 });
  }
  for (const n of doc.names) {
    const searched = new Set(n.offices ?? []);
    t.officesSearched = Math.max(t.officesSearched, searched.size);
    for (const w of n.words) {
      t.words += 1;
      for (const c of COLUMNS) {
        const cell = w[c];
        if (cell?.counts?.length) {
          t[c].counted += 1;
          if (c !== "marketplace" && cell.counts.every((x) => x.together)) t[c].officesTogetherOnly += 1;
        } else t[c].notCounted += 1;
        if (c === "marketplace") continue;
        const have = officesCounted(cell);
        const counted = [...searched].filter((o) => have.has(o)).length;
        t[c].pairsCounted += counted;
        t[c].pairsNotCounted += searched.size - counted;
      }
    }
  }
  return t;
}

if (argv.includes("--gap")) {
  for (const [i, r] of runs.entries()) {
    let line;
    try { line = { run: i + 1, ...gapOf(wordCrowdingFromRun(r)) }; } catch (e) { line = { run: i + 1, error: String(e?.message ?? e).slice(0, 200).split(r).join("<run>") }; }
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
  process.exit(0);
}

if (runs.length > 1) die("one --run at a time, except with --gap");
const runDir = resolve(runs[0]);
const doc = wordCrowdingFromRun(runDir, names.length ? names.map((name) => ({ name, classes: null })) : null);
if (argv.includes("--block")) { process.stdout.write(`${wordCrowdingBlock(doc)}\n`); process.exit(0); }
const json = `${JSON.stringify(doc, null, 2)}\n`;
if (!out) { process.stdout.write(json); process.exit(0); }
const target = resolve(out);
const rel = relative(runDir, target);
if (!rel.startsWith("..") && !isAbsolute(rel)) die("--out is inside the run folder; a saved run is evidence and is never written to");
writeFileSync(target, json);

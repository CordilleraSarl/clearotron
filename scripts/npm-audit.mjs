// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// npm-audit.mjs — `npm audit` over what an install ships, with the advisories this project has looked at and recorded.
//
//   node scripts/npm-audit.mjs                 runs `npm audit --omit=dev --json` and judges it
//   node scripts/npm-audit.mjs --json <file>   judges a saved audit instead
//
// It fails, as `npm audit --omit=dev --audit-level=moderate` did, on any advisory at moderate or above that nobody has
// recorded. An advisory is recorded in scripts/audit-exceptions.json with the reason it does not reach this product and
// a date to look again. A recorded advisory still fails the check once that date has passed, and a record that no
// longer matches anything the audit reports fails it too, so an exception never outlives the advisory it was for.
//
// A package flagged only because something it depends on is flagged (npm lists both) is answered by the advisory at the
// bottom of that chain: recording that one advisory clears every package it reaches.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const EXCEPTIONS_FILE = join(HERE, 'audit-exceptions.json');
const LEVELS = ['info', 'low', 'moderate', 'high', 'critical'];
const atLeast = (severity, floor) => LEVELS.indexOf(String(severity)) >= LEVELS.indexOf(floor);

/** The advisory ids (GHSA-…) behind one flagged package, following npm's "flagged through another package" links. */
export function advisoriesBehind(vulns, name, seen = new Set()) {
  if (seen.has(name)) return [];
  seen.add(name);
  const out = [];
  for (const via of vulns?.[name]?.via ?? []) {
    if (typeof via === 'string') out.push(...advisoriesBehind(vulns, via, seen));
    else out.push({ id: String(via.url ?? '').match(/GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i)?.[0] ?? `npm-${via.source}`, severity: via.severity, title: via.title, package: via.name ?? name });
  }
  return out;
}

/**
 * Judge an `npm audit --json` result against the recorded exceptions on `today` (YYYY-MM-DD). Returns the problems,
 * each one line; an empty list passes.
 */
export function judgeAudit(audit, exceptions, { floor = 'moderate', today = new Date().toISOString().slice(0, 10) } = {}) {
  const vulns = audit?.vulnerabilities ?? {};
  const byId = new Map((exceptions ?? []).map((e) => [e.advisory, e]));
  const problems = [], used = new Set();
  for (const name of Object.keys(vulns).sort()) {
    if (!atLeast(vulns[name].severity, floor)) continue;
    const behind = advisoriesBehind(vulns, name).filter((a) => atLeast(a.severity, floor));
    if (!behind.length) { problems.push(`${name}: flagged ${vulns[name].severity} with no advisory npm names`); continue; }
    for (const a of behind) {
      const e = byId.get(a.id);
      if (!e) { problems.push(`${name}: ${a.id} (${a.severity}) "${a.title}" in ${a.package} is not recorded`); continue; }
      used.add(a.id);
      if (!(e.until >= today)) problems.push(`${name}: the record for ${a.id} was to be looked at again by ${e.until}`);
    }
  }
  for (const e of exceptions ?? []) {
    if (!e.advisory || !e.package || !e.reason || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.until ?? ''))) problems.push(`a record needs advisory, package, reason and until (YYYY-MM-DD): ${JSON.stringify(e)}`);
    else if (!used.has(e.advisory)) problems.push(`${e.advisory} is recorded but the audit no longer reports it: remove its record`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--json');
  let raw;
  if (at > 0) raw = readFileSync(process.argv[at + 1], 'utf8');
  else {
    const r = spawnSync('npm', ['audit', '--omit=dev', '--json'], { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
    raw = r.stdout;
    if (!raw?.trim()) { console.error(`npm-audit: npm audit printed nothing (exit ${r.status}): ${String(r.stderr).trim().slice(0, 400)}`); process.exit(2); }
  }
  let audit;
  try { audit = JSON.parse(raw); } catch { console.error('npm-audit: npm audit did not answer in JSON — a registry outage fails this check; run it again rather than skip it'); process.exit(2); }
  if (audit.error) { console.error(`npm-audit: npm audit could not look: ${audit.error.summary ?? JSON.stringify(audit.error)}`); process.exit(2); }
  const exceptions = JSON.parse(readFileSync(EXCEPTIONS_FILE, 'utf8')).exceptions ?? [];
  const problems = judgeAudit(audit, exceptions);
  const total = audit.metadata?.vulnerabilities?.total ?? Object.keys(audit.vulnerabilities ?? {}).length;
  if (problems.length) {
    console.error(`npm-audit: ${problems.length} problem(s) in what an install ships:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`npm-audit: ${total} flagged package(s), every advisory at moderate or above recorded in scripts/audit-exceptions.json and in date`);
}

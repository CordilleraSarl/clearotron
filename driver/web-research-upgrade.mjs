// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// web-research-upgrade.mjs — the web-research setting an installation upgraded from before it existed is given, once,
// by `clearotron start` and, on an installation whose services are started by their units, by the worker before it
// claims its first order (design, 2026-11-29: a packaged deploy restarts units and never runs start).
//
// An installation that names no web-research service has chosen none, and its clearances are refused until it chooses
// (web-research.mjs). One upgraded from before the setting existed did choose, in effect: every clearance it ran
// searched the web with Perplexity, the only service there was. So the upgrade writes that service once, as a setting the
// operator can read and change, and says it did. It is never inferred from a key: a key is set on installations that
// never searched, and missing on ones that did.
//
// THE EVIDENCE IS THE INSTALLATION'S OWN RECORD OF RESEARCH THAT RAN, run by run, live and archived:
//   · a research question or grid the Perplexity research server answered, from the run's call log, a replay excluded;
//   · a Knockout's web sweep that Perplexity completed, from the run's sweep ledger.
// What does not count: a key; an order refused before it ran, which searched nothing; a Knockout whose web half was
// skipped or failed; a fixture or an injected sweep; a demo, whose runs live in their own folder and never in an
// installation's workspace.
//
// WHERE THE RECORD CANNOT SETTLE IT, NOTHING IS WRITTEN and setup asks: a run that searched with its own AI program's
// web search, or recorded that no service was chosen, says the installation's service was not always Perplexity, and an
// installation with no research on record has nothing to carry forward.
import { existsSync, readFileSync } from "node:fs";
import { mergeEnvFile } from "../shared/env-file-merge.mjs";
import { writeSecretFile } from "../shared/secret-file.mjs";
import { settingIn, settingsFilesOf } from "./web-research-files.mjs";
import { readRunChoices } from "./engine/run-choices.mjs";
import { questionRecordsPath, searchRecordsPath } from "./engine/mcp/own-search.mjs";
import { walkRuns } from "./portal-runs.mjs";
import { researchCall } from "./research-records.mjs";
import { paths } from "./run-record.mjs";
import { WEB_RESEARCH_SETTING } from "./web-research-names.mjs";

const rows = (file) => {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return []; }
  return text.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
};

/**
 * What one run's records say about the service its web research ran on: "other" for research on, or a record of,
 * anything but Perplexity; "perplexity" for research Perplexity completed and nothing else; null for no research on
 * record. IMPURE (reads).
 */
export function researchOnRecord(runDir) {
  const rec = readRunChoices(runDir);
  if ((rec.state === "recorded" && Object.hasOwn(rec, "research") && rec.research !== "perplexity")
    || [searchRecordsPath(runDir), questionRecordsPath(runDir)].some((f) => existsSync(f))) return "other";
  const P = paths(runDir);
  const ran = rows(P.readingLog).some((row) => {
    const call = researchCall(row);
    return call?.known === true && call.ok === true && call.replay === false && call.service === "perplexity";
  }) || rows(P.knockoutSweep).some((row) => row?.ok === true && row?.executor === "perplexity");
  return ran ? "perplexity" : null;
}

/**
 * The setting to write once on an upgraded installation, from its runs' records: `{ add: { CLEAROTRON_WEB_RESEARCH:
 * "perplexity" }, runs }` where research ran on Perplexity and nothing else is on record, else `{ add: null, why }`, `why`
 * one of "chosen" (the installation names a service, valid or not: its choice stands), "mixed" (a run's research was not
 * Perplexity's), "none" (no research on record). `runDirs` are every run's folder. PURE but for the reads.
 */
export function webResearchToAdd(env, runDirs) {
  if (String(env?.[WEB_RESEARCH_SETTING] ?? "").trim() !== "") return { add: null, why: "chosen" };
  let runs = 0;
  for (const dir of runDirs) {
    const on = researchOnRecord(dir);
    if (on === "other") return { add: null, why: "mixed" };
    if (on === "perplexity") runs++;
  }
  return runs ? { add: { [WEB_RESEARCH_SETTING]: "perplexity" }, runs } : { add: null, why: "none" };
}

/** Every run's folder under an installation's workspace, live and archived. IMPURE (reads). */
export function installationRunDirs(workspaceRoot) {
  return walkRuns({ workspaceRoot, archive: true, orders: false }).runs.map((r) => r.dir);
}

const UPGRADE_NOTES = Object.freeze({ [WEB_RESEARCH_SETTING]: "who runs a search's web research, own or perplexity; written once from this installation's own runs. Change it in setup." });

/**
 * THE WORKER'S ONE-TIME UPGRADE, before it claims an order: the same evidence `clearotron start` reads, applied where
 * this process's settings are kept, add-only. `how` is driver/how-it-runs.mjs's answer for this process.
 *
 *   · a value in the environment, or in either settings file, is the operator's and wins: one found only in a file is
 *     carried into this process, never inferred over (setup writes the command line's file, which a packaged deploy
 *     never carries into the units' one);
 *   · a demo, and a child of a foreground start (which applied it already), write nothing;
 *   · where the record settles it, the line is written into each file, the units' first. A blank `NAME=` line is filled,
 *     not left to read as present. The setting is taken in this process only when the units' file was written, so
 *     what this process runs on is what its next start reads;
 *   · a failed write is reported per file, never swallowed: the caller logs it, and the run door then refuses as for
 *     an installation that chose none, so nothing runs on a choice that is not on disk.
 *
 * Returns `{ state }`: "chosen" (with `from`), "demo", "start", "unsettled" (with `why`, as webResearchToAdd's),
 * "unwritable" (nothing here can name the file), or "written" | "partial" | "failed" (with `files`, each `{ file, ok,
 * code? }`, and `runs`). Mutates `env` only as described. IMPURE (reads, writes).
 */
export function applyWebResearchUpgrade({ env = process.env, workspaceRoot = null, how = null, cliFile, runDirs = null,
  read = (f) => readFileSync(f, "utf8"), write = writeSecretFile } = {}) {
  if (String(env?.CLEAROTRON_DEMO ?? "").trim() === "1") return { state: "demo" };
  if (String(env?.[WEB_RESEARCH_SETTING] ?? "").trim()) return { state: "chosen", from: "environment" };
  if (how?.kind === "start") return { state: "start" };
  const files = settingsFilesOf(how, cliFile === undefined ? {} : { cliFile });
  for (const file of files) {
    let v = null;
    try { v = settingIn(file, { read }); } catch (e) { return { state: "failed", files: [{ file, ok: false, code: e?.code ?? "unreadable" }], runs: 0 }; }
    if (v) { env[WEB_RESEARCH_SETTING] = v; return { state: "chosen", from: file }; }
  }
  const decision = webResearchToAdd(env, runDirs ?? (workspaceRoot ? installationRunDirs(workspaceRoot) : []));
  if (!decision.add) return { state: "unsettled", why: decision.why };
  if (!files.length) return { state: "unwritable", kind: how?.kind ?? null, runs: decision.runs };
  const results = files.map((file) => {
    try {
      let text = "";
      try { text = read(file); } catch (e) { if (e?.code !== "ENOENT") throw e; }
      // `refresh` replaces a blank line in place; a line with a value never reaches here (the loop above returned).
      const merged = mergeEnvFile(text, decision.add, { by: "the worker, once (driver/web-research-upgrade.mjs)", notes: UPGRADE_NOTES, refresh: [WEB_RESEARCH_SETTING] });
      write(file, merged.text);
      return { file, ok: true };
    } catch (e) { return { file, ok: false, code: e?.code ?? String(e?.message ?? e).slice(0, 80) }; }
  });
  if (results[0]?.ok) env[WEB_RESEARCH_SETTING] = decision.add[WEB_RESEARCH_SETTING];
  return { state: results.every((r) => r.ok) ? "written" : results[0]?.ok ? "partial" : "failed", files: results, runs: decision.runs };
}

/** The operator's log line for an upgrade's outcome, or null when there is nothing to say. Names files, never values. PURE. */
export function upgradeLogLine(r) {
  const files = (r?.files ?? []).map((f) => f.ok ? f.file : `${f.file} (not written: ${f.code})`).join(", ");
  switch (r?.state) {
    case "written": return `[web-research] this installation's runs show web research on Perplexity only (${r.runs}); ${WEB_RESEARCH_SETTING}=perplexity written once to ${files}`;
    case "partial": return `[web-research] ${WEB_RESEARCH_SETTING}=perplexity written to ${files}; doctor and setup read the file not written, so add the line there too`;
    case "failed": return `[web-research] ${WEB_RESEARCH_SETTING}=perplexity could not be written: ${files}. Nothing runs until it is: add the line where this installation's services read their settings`;
    case "unwritable": return `[web-research] this installation's runs show web research on Perplexity only (${r.runs}), and this process cannot name the file its settings come from (${r.kind ?? "unknown"}); add ${WEB_RESEARCH_SETTING}=perplexity there`;
    case "unsettled": return `[web-research] ${WEB_RESEARCH_SETTING} is not set, and this installation's runs cannot settle it (${r.why}); choose a service in setup`;
    default: return null;
  }
}

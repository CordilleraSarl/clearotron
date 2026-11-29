// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// web-research-files.mjs — where this process's web-research setting is kept, and what the files say.
//
// A packaged installation keeps its configuration in two files: the one its services' units read (`~/.env`), and the
// command line's own (`~/.config/clearotron/.env`), which setup and doctor read. Setup writes the second, and a
// packaged deploy never carries a line from it to the first. A process started by a unit sees only the first, in its
// environment, from when it started. So "is a service chosen" is asked of the environment and then of both files:
//
//   · the worker's one-time upgrade (web-research-upgrade.mjs) writes into these files, the units' first, and must
//     never infer a service over one an operator chose in either;
//   · the portal and doctor read the setting through `withWebResearchFromFiles`, so they agree with the worker the
//     moment it writes, not only after a restart.
//
// READS ONLY. A blank line (`CLEAROTRON_WEB_RESEARCH=`) is no choice, as it is to the run door.
import { existsSync, readFileSync } from "node:fs";
import { parseEnvFile } from "../shared/env-file-merge.mjs";
import { activeEnvPath } from "../shared/env-local.mjs";
import { howItRuns } from "./how-it-runs.mjs";
import { WEB_RESEARCH_SETTING } from "./web-research-names.mjs";

/**
 * The settings files this process's configuration lives in, in the order a write takes them: the file its units read,
 * then the command line's own when that is a different file that exists. `how` is driver/how-it-runs.mjs's answer.
 * Empty when nothing here can name the file (a system unit, a unit naming no one file) and for a child of a foreground
 * `clearotron start`, which reads the file that start read and wrote. PURE but for `exists`.
 */
export function settingsFilesOf(how, { cliFile = activeEnvPath(), exists = existsSync } = {}) {
  const files = [];
  if (how?.kind === "launcher" || how?.kind === "units") {
    files.push(how.file);
    const cli = how.launcherFile ?? cliFile;
    if (cli && cli !== how.file && exists(cli)) files.push(cli);
  } else if (how?.kind === "hand" && how.file) files.push(how.file);
  return [...new Set(files.filter(Boolean))];
}

/**
 * The setting's value in one settings file: the value, "" for a blank line, null for no line or no file. A file that
 * exists and cannot be read throws, so a caller never takes an unreadable file for an empty one. IMPURE (reads).
 */
export function settingIn(file, { read = (f) => readFileSync(f, "utf8") } = {}) {
  let text;
  try { text = read(file); } catch (e) { if (e?.code === "ENOENT") return null; throw e; }
  const v = parseEnvFile(text)[WEB_RESEARCH_SETTING];
  return v == null ? null : String(v).trim();
}

/**
 * `env`, with the web-research setting taken from this process's settings files when its own environment has none:
 * the first file, in `settingsFilesOf`'s order, that holds a value. A process started before the worker wrote the line
 * reads it here as the worker does. `env` is never changed; a new object comes back. IMPURE (reads).
 */
export function withWebResearchFromFiles(env = process.env, { how = null, cliFile, read } = {}) {
  if (String(env?.[WEB_RESEARCH_SETTING] ?? "").trim()) return env;
  for (const file of settingsFilesOf(how ?? howItRuns({ env }), cliFile === undefined ? {} : { cliFile })) {
    let v = null;
    try { v = settingIn(file, read ? { read } : {}); } catch { v = null; }
    if (v) return { ...env, [WEB_RESEARCH_SETTING]: v };
  }
  return env;
}

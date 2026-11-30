// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN UPGRADED INSTALLATION WHOSE SERVICES ARE STARTED BY THEIR UNITS IS GIVEN ITS WEB-RESEARCH SETTING ONCE, BY THE
// WORKER, BEFORE IT CLAIMS AN ORDER (web-research-upgrade.mjs `applyWebResearchUpgrade`; design, 2026-11-29).
//
// A packaged deploy restarts the units and never runs `clearotron start`, which was the only other place the setting
// was given; an install left without it refuses every search. The worker reads the same evidence start reads, and:
//   · a choice in the environment, or in either settings file, stands, and one found only in a file is carried in;
//   · where the record settles it, the line goes into the units' file and then the command line's, add-only, a blank
//     line filled; the worker takes it only when the units' file was written; each file's outcome is reported;
//   · a demo, a child of a foreground start, a record that cannot settle it, and a process that cannot name its file
//     write nothing, and the last two say why.
// The files are real files in a temporary folder; the runs are invented, as are their names.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyWebResearchUpgrade, upgradeLogLine } from "../web-research-upgrade.mjs";
import { settingIn, settingsFilesOf, withWebResearchFromFiles } from "../web-research-files.mjs";
import { WEB_RESEARCH_SETTING } from "../web-research-names.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) { try { chmodSync(d, 0o700); } catch {} rmSync(d, { recursive: true, force: true }); } });
const box = () => { const d = mkdtempSync(join(tmpdir(), "web-research-worker-")); TEMP.push(d); return d; };

/** A run folder whose call log holds a question the Perplexity research server answered: the upgrade's evidence. */
function perplexityRun(root, n) {
  const dir = join(root, `run-${n}`);
  mkdirSync(join(dir, "_driver"), { recursive: true });
  writeFileSync(join(dir, "status.json"), JSON.stringify({ state: "delivered", codename: `probe-${n}` }));
  writeFileSync(join(dir, "_driver", "reading-log.jsonl"), JSON.stringify({ tool: "perplexity_research", args: { task: "who uses the name" }, ok: true }) + "\n");
  return dir;
}
/** An installation: the units' file, the command line's, and two runs on Perplexity. */
function install({ units = "CLEAROTRON_DATABASE=signa\n", cli = "CLEAROTRON_DATABASE=signa\n" } = {}) {
  const home = box();
  const unitsFile = join(home, ".env"), cliFile = join(home, ".config", "clearotron", ".env");
  mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
  if (units !== null) writeFileSync(unitsFile, units, { mode: 0o600 });
  if (cli !== null) writeFileSync(cliFile, cli, { mode: 0o600 });
  const runs = [perplexityRun(home, 1), perplexityRun(home, 2)];
  return { home, unitsFile, cliFile, runs, how: { kind: "units", file: unitsFile, units: ["clearotron-worker.service"] } };
}
const lineIn = (file) => settingIn(file);

test("an unset installation whose runs show Perplexity alone is written the line once, the units' file first, and takes it", () => {
  const i = install();
  const env = {};
  const r = applyWebResearchUpgrade({ env, how: i.how, cliFile: i.cliFile, runDirs: i.runs });
  assert.equal(r.state, "written");
  assert.deepEqual(r.files.map((f) => [f.file, f.ok]), [[i.unitsFile, true], [i.cliFile, true]], "the units' file first, then the command line's");
  assert.equal(r.runs, 2);
  for (const f of [i.unitsFile, i.cliFile]) {
    assert.equal(lineIn(f), "perplexity", f);
    assert.match(readFileSync(f, "utf8"), /^CLEAROTRON_DATABASE=signa$/m, "another setting was changed");
    // Windows keeps no POSIX mode: the file there carries its folder's access list, which this write does not change.
    if (process.platform !== "win32") assert.equal(statSync(f).mode & 0o777, 0o600, "a file holding secrets left its mode");
  }
  assert.equal(env[WEB_RESEARCH_SETTING], "perplexity", "the worker did not take what it wrote");
  assert.match(upgradeLogLine(r), /written once to .*\.env/);
  // ONCE: started again, it finds the line and writes nothing.
  const again = applyWebResearchUpgrade({ env: {}, how: i.how, cliFile: i.cliFile, runDirs: i.runs });
  assert.deepEqual([again.state, again.from], ["chosen", i.unitsFile]);
});

test("a choice the operator made stands: in the environment, or in either file, and one found only in a file is carried in", () => {
  const fromEnv = install();
  assert.deepEqual(applyWebResearchUpgrade({ env: { [WEB_RESEARCH_SETTING]: "own" }, how: fromEnv.how, cliFile: fromEnv.cliFile, runDirs: fromEnv.runs }),
    { state: "chosen", from: "environment" });
  assert.equal(lineIn(fromEnv.unitsFile), null, "a choice in the environment was overwritten in a file");
  // Setup writes the command line's file, and a packaged deploy never carries the line into the units': the worker sees
  // nothing in its environment, and must not infer Perplexity over the operator's `own`.
  const setupChose = install({ cli: "CLEAROTRON_DATABASE=signa\nCLEAROTRON_WEB_RESEARCH=own\n" });
  const env = {};
  assert.deepEqual(applyWebResearchUpgrade({ env, how: setupChose.how, cliFile: setupChose.cliFile, runDirs: setupChose.runs }),
    { state: "chosen", from: setupChose.cliFile });
  assert.equal(env[WEB_RESEARCH_SETTING], "own", "the operator's choice was not carried into the worker");
  assert.equal(lineIn(setupChose.unitsFile), null, "the worker wrote over a choice it found");
  // A value that names no service is the operator's too: the door refuses it by name, and nothing is inferred over it.
  const mistyped = install({ units: "CLEAROTRON_WEB_RESEARCH=googel\n" });
  assert.equal(applyWebResearchUpgrade({ env: {}, how: mistyped.how, cliFile: mistyped.cliFile, runDirs: mistyped.runs }).state, "chosen");
  assert.equal(lineIn(mistyped.unitsFile), "googel");
});

test("a blank line is no choice: it is filled in place, not left to read as present", () => {
  const i = install({ units: "CLEAROTRON_DATABASE=signa\nCLEAROTRON_WEB_RESEARCH=\n" });
  const r = applyWebResearchUpgrade({ env: {}, how: i.how, cliFile: i.cliFile, runDirs: i.runs });
  assert.equal(r.state, "written");
  const text = readFileSync(i.unitsFile, "utf8");
  assert.equal(text.match(/^CLEAROTRON_WEB_RESEARCH=/gm).length, 1, "the file holds two assignments of one name");
  assert.equal(lineIn(i.unitsFile), "perplexity");
});

test("a write that fails is reported per file; the worker takes the line only when the units' file holds it", () => {
  const refused = (target) => (file, text) => { if (file === target) { const e = new Error("refused"); e.code = "EACCES"; throw e; } writeFileSync(file, text, { mode: 0o600 }); };
  const partial = install();
  const envP = {};
  const p = applyWebResearchUpgrade({ env: envP, how: partial.how, cliFile: partial.cliFile, runDirs: partial.runs, write: refused(partial.cliFile) });
  assert.equal(p.state, "partial");
  assert.deepEqual(p.files.map((f) => [f.ok, f.code ?? null]), [[true, null], [false, "EACCES"]]);
  assert.equal(envP[WEB_RESEARCH_SETTING], "perplexity", "the units' file holds it, so the next start reads it and this one should too");
  assert.match(upgradeLogLine(p), /add the line there too/);
  const failed = install();
  const envF = {};
  const f = applyWebResearchUpgrade({ env: envF, how: failed.how, cliFile: failed.cliFile, runDirs: failed.runs, write: refused(failed.unitsFile) });
  assert.equal(f.state, "failed");
  assert.equal(envF[WEB_RESEARCH_SETTING], undefined, "the worker ran on a choice that is not on disk");
  assert.match(upgradeLogLine(f), /could not be written: .*EACCES/);
});

test("what writes nothing, and says why: a demo, a foreground start's child, an unsettled record, a file nobody can name", () => {
  const i = install();
  assert.equal(applyWebResearchUpgrade({ env: { CLEAROTRON_DEMO: "1" }, how: i.how, cliFile: i.cliFile, runDirs: i.runs }).state, "demo");
  assert.equal(applyWebResearchUpgrade({ env: {}, how: { kind: "start" }, cliFile: i.cliFile, runDirs: i.runs }).state, "start");
  const none = applyWebResearchUpgrade({ env: {}, how: i.how, cliFile: i.cliFile, runDirs: [] });
  assert.deepEqual(none, { state: "unsettled", why: "none" });
  assert.match(upgradeLogLine(none), /cannot settle it \(none\); choose a service in setup/);
  const service = applyWebResearchUpgrade({ env: {}, how: { kind: "service" }, cliFile: i.cliFile, runDirs: i.runs });
  assert.equal(service.state, "unwritable");
  assert.match(upgradeLogLine(service), /cannot name the file .*add CLEAROTRON_WEB_RESEARCH=perplexity there/);
  for (const f of [i.unitsFile, i.cliFile]) assert.equal(lineIn(f), null, `${f} was written`);
});

test("the files a process's settings live in, by how it runs, and the setting read from them", () => {
  const i = install();
  assert.deepEqual(settingsFilesOf(i.how, { cliFile: i.cliFile }), [i.unitsFile, i.cliFile]);
  assert.deepEqual(settingsFilesOf({ kind: "launcher", file: i.unitsFile, launcherFile: i.cliFile }, { cliFile: "/elsewhere" }), [i.unitsFile, i.cliFile]);
  assert.deepEqual(settingsFilesOf({ kind: "units", file: i.unitsFile }, { cliFile: join(i.home, "absent.env") }), [i.unitsFile], "a command-line file that does not exist is not one");
  assert.deepEqual(settingsFilesOf({ kind: "hand", file: i.cliFile }), [i.cliFile]);
  for (const kind of ["service", "start"]) assert.deepEqual(settingsFilesOf({ kind }, { cliFile: i.cliFile }), [], kind);
  // A process started before the worker wrote the line reads it from the file, as the worker does.
  writeFileSync(i.cliFile, "CLEAROTRON_WEB_RESEARCH=perplexity\n");
  const env = { OTHER: "1" };
  const read = withWebResearchFromFiles(env, { how: i.how, cliFile: i.cliFile });
  assert.equal(read[WEB_RESEARCH_SETTING], "perplexity");
  assert.equal(env[WEB_RESEARCH_SETTING], undefined, "the caller's environment was changed");
  assert.equal(withWebResearchFromFiles({ [WEB_RESEARCH_SETTING]: "own" }, { how: i.how, cliFile: i.cliFile })[WEB_RESEARCH_SETTING], "own", "the environment's own value lost to a file");
});

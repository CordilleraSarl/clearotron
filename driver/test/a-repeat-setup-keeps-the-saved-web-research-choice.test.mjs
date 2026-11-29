// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REPEAT SETUP THAT TAKES THE DEFAULT KEEPS THE SAVED WEB-RESEARCH CHOICE, A ROUTE WITH NO SEARCH OF ITS OWN IS
// OFFERED ONLY WHAT IT CAN RUN, AND A CHANGE REACHES THE WORKER (bin/onboard.mjs `webResearchMenu`, `workerSettings`,
// `carryResearchChoice`, and doctor's reading of the choice).
//
// Setup does not load its settings file into its own environment, so a menu read from this run's answers and the
// environment alone never saw the saved choice: setup run again on an API key put Perplexity first over a saved `own`,
// and on a subscription put own search first over a saved `perplexity`, and Enter replaced either. The menu now reads
// this run's answers, then what the worker would run with, then the environment.
//
// Setup writes the command line's settings file, and a worker started by its units reads the units' file first. Where
// that file already holds a line for the choice, setup now changes that one line too, so a deliberate change reaches
// the worker, and doctor names the choice the worker runs on.
//
// Each test runs setup's web-research step twice or more against a temporary install: the menu built from the files on
// disk, the answer a reader gives (Enter is the default), and the file written by setup's own composer. The AI and its
// billing are answers given in the same run, as the wizard asks them first. The interactive wizard itself is not run:
// its AI check is a model call. Every name is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { carryResearchChoice, composeEnvBody, menuScreen, readEnvFile, webResearchMenu, workerSettings } from "../../bin/onboard.mjs";
import { handRunEnv } from "./drive-env.mjs";
import { settingIn, withWebResearchFromFiles } from "../web-research-files.mjs";
import { parseEnvFile } from "../../shared/env-file-merge.mjs";
import { SETUP_ESTIMATE, SETUP_NO_NATIVE_SEARCH, SETUP_RESEARCH_OPTIONS, SETUP_RESEARCH_QUESTION, WEB_RESEARCH_SETTING } from "../web-research-names.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { BACKGROUND_UNITS } = await import("../../bin/start.mjs");
const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });

const OWN_LABEL = SETUP_RESEARCH_OPTIONS.find((o) => o.service === "own").label;
const CLAUDE = { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: "/bin/true" };
const ON_A_KEY = { ...CLAUDE, CLEAROTRON_AI_BILLING: "api-key", ANTHROPIC_API_KEY: "placeholder-not-a-key" };
const ON_A_PLAN = { ...CLAUDE, CLEAROTRON_AI_BILLING: "subscription" };

/** A temporary install: the command line's settings file, and, when `units` is given, the worker's unit and its file. */
function install({ cli = null, units = null } = {}) {
  const home = mkdtempSync(join(tmpdir(), "repeat-setup-"));
  TEMP.push(home);
  const cliFile = join(home, ".config", "clearotron", ".env");
  mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
  if (cli !== null) writeFileSync(cliFile, cli, { mode: 0o600 });
  const unitsFile = join(home, ".env");
  if (units !== null) {
    // The product's own background units, as shipped: each reads `%h/.env`.
    const unitDir = join(home, ".config", "systemd", "user");
    mkdirSync(unitDir, { recursive: true });
    for (const u of BACKGROUND_UNITS) writeFileSync(join(unitDir, u), readFileSync(join(ROOT, "driver", "systemd", u), "utf8"));
    writeFileSync(unitsFile, units, { mode: 0o600 });
  }
  return { home, cliFile, unitsFile };
}

/**
 * Setup's web-research step, once: the menu from what is on disk, the reader's answer (`answer` is the 1-based number
 * typed, or null for Enter), and the file setup writes. This command's own environment is empty, so nothing from the
 * shell running the suite reaches the menu.
 */
function setupStep(i, answers, answer = null) {
  const menu = webResearchMenu({ answers, saved: workerSettings({ home: i.home, cliFile: i.cliFile }), env: {} });
  const screen = [...(menu.notice ? [menu.notice] : []), ...menuScreen(SETUP_RESEARCH_QUESTION, menu.options, 0, menu.after)].join("\n");
  const pick = menu.options[answer == null ? 0 : answer - 1];
  const candidate = { ...answers, [WEB_RESEARCH_SETTING]: pick.service };
  writeFileSync(i.cliFile, composeEnvBody(candidate, existsSync(i.cliFile) ? readEnvFile(i.cliFile, { home: i.home }) : {}), { mode: 0o600 });
  const carried = carryResearchChoice(pick.service, { home: i.home, written: i.cliFile });
  return { menu, screen, written: settingIn(i.cliFile), carried };
}
/** What a worker started by its units now would run on: the units' file as its environment, then the worker's reader. */
const workerRuns = (i) => withWebResearchFromFiles(parseEnvFile(readFileSync(i.unitsFile, "utf8")),
  { how: { kind: "units", file: i.unitsFile }, cliFile: i.cliFile })[WEB_RESEARCH_SETTING];
/** The real `doctor`, against the temporary install, from a shell that carries none of the suite's settings. */
function doctor(i) {
  const r = spawnSync(process.execPath, [join(ROOT, "bin", "clearotron.mjs"), "doctor"], { cwd: ROOT, encoding: "utf8", timeout: 120_000,
    env: handRunEnv({ PATH: "/usr/bin:/bin", HOME: i.home, USERPROFILE: i.home, CLEAROTRON_DOCTOR_ASSUME_PINNED: "1" }, {}) });
  if (r.error || r.signal) throw new Error(`doctor did not come back (signal=${r.signal} error=${r.error?.message})`);
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  assert.match(out, /Research provider/, `doctor never reached its research section:\n${out.slice(0, 900)}`);
  return out;
}
const offered = (menu) => menu.options.map((o) => o.service);

test("own search saved, setup run again on an API key: Enter keeps own search", () => {
  const i = install();
  const first = setupStep(i, ON_A_KEY);
  assert.deepEqual(offered(first.menu), ["perplexity", "own"], "nothing saved yet, on an API key: Perplexity first");
  assert.equal(setupStep(i, ON_A_KEY, 2).written, "own", "the reader's deliberate choice was not written");
  const again = setupStep(i, ON_A_KEY);
  assert.deepEqual(offered(again.menu), ["own", "perplexity"], "the saved choice is not the default");
  assert.equal(again.written, "own", "taking the default replaced the saved choice");
  assert.equal(setupStep(i, ON_A_KEY).written, "own", "a third run moved it");
});

test("Perplexity saved, setup run again on a subscription: Enter keeps Perplexity", () => {
  const i = install();
  const first = setupStep(i, ON_A_PLAN);
  assert.deepEqual(offered(first.menu), ["own", "perplexity"], "nothing saved yet, on a subscription: own search first");
  assert.equal(setupStep(i, ON_A_PLAN, 2).written, "perplexity", "the reader's deliberate choice was not written");
  const again = setupStep(i, ON_A_PLAN);
  assert.deepEqual(offered(again.menu), ["perplexity", "own"], "the saved choice is not the default");
  assert.equal(again.written, "perplexity", "taking the default replaced the saved choice");
});

test("a deliberate change is written, and the next setup keeps the new choice", () => {
  const i = install({ cli: "CLEAROTRON_DATABASE=free-tier\nCLEAROTRON_WEB_RESEARCH=own\n" });
  const change = setupStep(i, ON_A_PLAN, 2);
  assert.deepEqual(offered(change.menu), ["own", "perplexity"]);
  assert.equal(change.written, "perplexity");
  assert.match(readFileSync(i.cliFile, "utf8"), /^CLEAROTRON_DATABASE=free-tier$/m, "a setting setup does not manage was lost");
  assert.equal(readFileSync(i.cliFile, "utf8").match(/^CLEAROTRON_WEB_RESEARCH=/gm).length, 1, "the file holds two choices");
  const back = setupStep(i, ON_A_KEY, 2);
  assert.deepEqual(offered(back.menu), ["perplexity", "own"]);
  assert.equal(back.written, "own");
  assert.equal(setupStep(i, ON_A_KEY).written, "own");
});

test("on an install whose worker runs from its units, the menu shows what the worker runs", () => {
  // The choice is in the units' file only (the worker's one-time upgrade can leave it there): setup still finds it.
  const unitsOnly = install({ cli: "CLEAROTRON_DATABASE=free-tier\n", units: "CLEAROTRON_DATABASE=free-tier\nCLEAROTRON_WEB_RESEARCH=own\n" });
  const r = setupStep(unitsOnly, ON_A_KEY);
  assert.deepEqual(offered(r.menu), ["own", "perplexity"], "the choice the worker runs on was not the default");
  assert.equal(r.written, "own");
  // A blank line in the units' file is no choice there; the command line's file then answers, as it does for the worker.
  const blank = install({ cli: "CLEAROTRON_WEB_RESEARCH=perplexity\n", units: "CLEAROTRON_WEB_RESEARCH=\n" });
  assert.deepEqual(offered(setupStep(blank, ON_A_PLAN).menu), ["perplexity", "own"]);
  // Where the two files disagree, the worker runs on the units' file, and so does the default.
  const split = install({ cli: "CLEAROTRON_WEB_RESEARCH=own\n", units: "CLEAROTRON_WEB_RESEARCH=perplexity\n" });
  assert.equal(workerRuns(split), "perplexity");
  assert.equal(setupStep(split, ON_A_KEY).menu.options[0].service, "perplexity", "the menu and the worker disagree");
});

test("a route with no search of its own is offered Perplexity alone, told why, and shown no estimate for own search", () => {
  const bedrock = { ...CLAUDE, CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_BEDROCK: "1" };
  for (const [what, i, answers] of [
    ["nothing saved", install(), bedrock],
    ["own search saved, then the route moved", install({ cli: "CLEAROTRON_WEB_RESEARCH=own\n" }), bedrock],
    // The cloud is in the saved file and not among this run's answers: the worker's route still has no search.
    ["the cloud only in the saved file", install({ cli: "CLAUDE_CODE_USE_BEDROCK=1\n" }), { ...CLAUDE, CLEAROTRON_AI_BILLING: "cloud" }],
  ]) {
    const r = setupStep(i, answers);
    assert.deepEqual(offered(r.menu), ["perplexity"], what);
    assert.equal(r.menu.notice, SETUP_NO_NATIVE_SEARCH, what);
    assert.ok(!r.screen.includes(OWN_LABEL), `${what}: own search was offered`);
    for (const est of [SETUP_ESTIMATE.ownPlan("Claude"), SETUP_ESTIMATE.ownBilled("Claude")])
      assert.ok(!r.screen.includes(est), `${what}: an estimate was shown for own search`);
    assert.ok(r.screen.includes(SETUP_ESTIMATE.perplexity), `${what}: Perplexity's estimate is missing`);
    assert.equal(r.written, "perplexity", what);
  }
  // A route that has its own search is offered both, and says nothing about it.
  assert.equal(setupStep(install(), ON_A_PLAN).menu.notice, null);
});

// The units' file of an install upgraded by the worker: its settings, then the line the worker's upgrade wrote.
const UNITS_TEXT = (service) => "CLEAROTRON_DATABASE=free-tier\nEUIPO_CLIENT_ID=placeholder\nEUIPO_CLIENT_SECRET=placeholder\n"
  + "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_AI_BILLING=api-key\nANTHROPIC_API_KEY=placeholder-not-a-key\nPERPLEXITY_API_KEY=placeholder-not-a-key\n"
  + `\n# Added by the worker, once (driver/web-research-upgrade.mjs).\nCLEAROTRON_WEB_RESEARCH=${service}\nPORTAL_OPS_TOKEN=placeholder\n`;

test("on a units-run install whose units' file holds the line, a change in setup reaches the worker, both ways, and doctor says so", () => {
  const i = install({ cli: UNITS_TEXT("perplexity"), units: UNITS_TEXT("perplexity") });
  for (const [to, from] of [["own", "perplexity"], ["perplexity", "own"]]) {
    const before = readFileSync(i.unitsFile, "utf8");
    const r = setupStep(i, ON_A_KEY, 2);
    assert.equal(r.menu.options[0].service, from, `${to}: the default was not the choice the worker runs on`);
    assert.equal(r.written, to);
    assert.deepEqual(r.carried, [{ file: i.unitsFile, ok: true, from, to }], `${to}: the units' file was not changed, or not reported`);
    assert.equal(readFileSync(i.unitsFile, "utf8"), before.replace(`CLEAROTRON_WEB_RESEARCH=${from}`, `CLEAROTRON_WEB_RESEARCH=${to}`),
      `${to}: something other than the one line changed in the units' file`);
    assert.equal(statSync(i.unitsFile).mode & 0o777, 0o600, "a file holding secrets left its mode");
    assert.equal(workerRuns(i), to, `${to}: the worker still runs on the old choice`);
    const out = doctor(i);
    assert.match(out, new RegExp(`CLEAROTRON_WEB_RESEARCH=${to} \\(the units' environment\\)`), `${to}: doctor does not name the new choice:\n${out}`);
    assert.doesNotMatch(out, /refused until[^\n]*CLEAROTRON_WEB_RESEARCH/, out);
    // Run again, taking the default: the new choice stands, and no file is touched.
    const again = setupStep(i, ON_A_KEY);
    assert.deepEqual([again.written, again.carried], [to, []], `${to}: a repeat setup moved it or wrote the units' file`);
  }
});

test("setup changes a units' file line only where it names something else, and says when it could not", () => {
  // No line there: the worker reads setup's file after it, so the units' file is left as it is, and doctor names the
  // choice from the file setup wrote rather than refusing a search for it.
  const noLine = install({ cli: UNITS_TEXT("perplexity").replace(/^CLEAROTRON_WEB_RESEARCH=.*\n/m, ""), units: UNITS_TEXT("x").replace(/^CLEAROTRON_WEB_RESEARCH=.*\n/m, "") });
  const before = readFileSync(noLine.unitsFile, "utf8");
  assert.deepEqual(setupStep(noLine, ON_A_KEY, 2).carried, []);
  assert.equal(readFileSync(noLine.unitsFile, "utf8"), before, "a units' file with no line was written");
  assert.equal(workerRuns(noLine), "own");
  const out = doctor(noLine);
  assert.match(out, /CLEAROTRON_WEB_RESEARCH=own \(~\/\.config\/clearotron\/\.env\)/, out);
  assert.doesNotMatch(out, /refused until[^\n]*CLEAROTRON_WEB_RESEARCH/, `doctor refused a search for a choice the worker runs on:\n${out}`);
  // A blank line is no choice, and it is filled, so every reader sees the one choice.
  const blank = install({ cli: "CLEAROTRON_WEB_RESEARCH=perplexity\n", units: "CLEAROTRON_WEB_RESEARCH=\nCLEAROTRON_DATABASE=free-tier\n" });
  assert.deepEqual(setupStep(blank, ON_A_PLAN, 2).carried.map((c) => [c.ok, c.from, c.to]), [[true, "", "own"]]);
  assert.equal(readFileSync(blank.unitsFile, "utf8"), "CLEAROTRON_WEB_RESEARCH=own\nCLEAROTRON_DATABASE=free-tier\n");
  // A write the file refuses is reported, never thrown, and the file keeps what it had.
  const refused = install({ units: "CLEAROTRON_WEB_RESEARCH=perplexity\n" });
  const r = carryResearchChoice("own", { home: refused.home, written: refused.cliFile,
    write: () => { const e = new Error("refused"); e.code = "EACCES"; throw e; } });
  assert.deepEqual(r, [{ file: refused.unitsFile, ok: false, from: "perplexity", to: "own", code: "EACCES" }]);
  assert.equal(settingIn(refused.unitsFile), "perplexity");
  // An install with no units: nothing but setup's own file is written.
  assert.deepEqual(carryResearchChoice("own", { home: install().home, written: "/nowhere" }), []);
});

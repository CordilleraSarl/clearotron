// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REPEAT SETUP THAT TAKES THE DEFAULT KEEPS THE SAVED WEB-RESEARCH CHOICE, AND A ROUTE WITH NO SEARCH OF ITS OWN IS
// OFFERED ONLY WHAT IT CAN RUN (bin/onboard.mjs `webResearchMenu`, `workerSettings`).
//
// Setup does not load its settings file into its own environment, so a menu read from this run's answers and the
// environment alone never saw the saved choice: setup run again on an API key put Perplexity first over a saved `own`,
// and on a subscription put own search first over a saved `perplexity`, and Enter replaced either. The menu now reads
// this run's answers, then what the worker would run with, then the environment.
//
// Each test runs setup's web-research step twice or more against a temporary install: the menu built from the files on
// disk, the answer a reader gives (Enter is the default), and the file written by setup's own composer. The AI and its
// billing are answers given in the same run, as the wizard asks them first. The interactive wizard itself is not run:
// its AI check is a model call. Every name is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composeEnvBody, menuScreen, readEnvFile, webResearchMenu, workerSettings } from "../../bin/onboard.mjs";
import { settingIn, withWebResearchFromFiles } from "../web-research-files.mjs";
import { parseEnvFile } from "../../shared/env-file-merge.mjs";
import { SETUP_ESTIMATE, SETUP_NO_NATIVE_SEARCH, SETUP_RESEARCH_OPTIONS, SETUP_RESEARCH_QUESTION, WEB_RESEARCH_SETTING } from "../web-research-names.mjs";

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
    mkdirSync(join(home, ".config", "systemd", "user"), { recursive: true });
    writeFileSync(join(home, ".config", "systemd", "user", "clearotron-worker.service"),
      "[Service]\nEnvironmentFile=%h/.env\nExecStart=/usr/bin/node runner.mjs\n");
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
  return { menu, screen, written: settingIn(i.cliFile) };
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
  const worker = withWebResearchFromFiles(parseEnvFile(readFileSync(split.unitsFile, "utf8")),
    { how: { kind: "units", file: split.unitsFile }, cliFile: split.cliFile })[WEB_RESEARCH_SETTING];
  assert.equal(worker, "perplexity");
  assert.equal(setupStep(split, ON_A_KEY).menu.options[0].service, worker, "the menu and the worker disagree");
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

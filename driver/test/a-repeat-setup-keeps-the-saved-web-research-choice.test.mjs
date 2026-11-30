// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// SETUP'S WEB-RESEARCH STEP IS A CONFIRMATION IN THE OWNER'S WORDS, A REPEAT SETUP THAT TAKES ITS DEFAULT KEEPS THE
// SAVED CHOICE, AND A CHANGE REACHES THE WORKER (bin/onboard.mjs `webResearchStep`, `researchKeyStep`, `workerSettings`,
// `carryResearchChoice`, and doctor's reading of the choice).
//
// The step, in the owner's words (approved 2026-11-30): the AI chosen in setup is the only one named. Where it has its own web
// search, that is the default and one question adds Perplexity, default no; on a cloud route without one, the route is
// named, Perplexity is the service, and the same question adds its key now, default yes. No estimate is shown.
//
// Setup does not load its settings file into its own environment, so a step read from this run's answers and the
// environment alone never saw the saved choice, and Enter replaced it. The step reads this run's answers, then what the
// worker would run with, then the environment: with Perplexity saved, the question's default is yes.
//
// Setup writes the command line's settings file, and a worker started by its units reads the units' file first. Where
// that file already holds a line for the choice, setup changes that one line too, so a deliberate change reaches the
// worker, and doctor names the choice the worker runs on.
//
// Each test runs setup's web-research step twice or more against a temporary install: the step built from the files on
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
import { carryResearchChoice, composeEnvBody, readEnvFile, researchKeyStep, webResearchStep, workerSettings } from "../../bin/onboard.mjs";
import { handRunEnv } from "./drive-env.mjs";
import { settingIn, withWebResearchFromFiles } from "../web-research-files.mjs";
import { parseEnvFile } from "../../shared/env-file-merge.mjs";
import { WEB_RESEARCH_SETTING } from "../web-research-names.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { BACKGROUND_UNITS } = await import("../../bin/start.mjs");
const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });

const CLAUDE = { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: "/bin/true" };
const ON_A_KEY = { ...CLAUDE, CLEAROTRON_AI_BILLING: "api-key", ANTHROPIC_API_KEY: "placeholder-not-a-key" };
const ON_A_PLAN = { ...CLAUDE, CLEAROTRON_AI_BILLING: "subscription" };
const CODEX_ON_A_PLAN = { CLEAROTRON_AI: "openai-agent", CLEAROTRON_AI_BILLING: "subscription" };

/** A temporary install: the command line's settings file, and, when `units` is given, the shipped units and their file. */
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
 * Setup's web-research step, once: the step from what is on disk, the reader's answer to the question (`answer` is
 * "y" or "n", or null for Enter), and the files setup writes. `screen` is the step's lines and the question as setup
 * prints them. This command's own environment is empty, so nothing from the shell running the suite reaches the step.
 */
function setupStep(i, answers, answer = null) {
  const step = webResearchStep({ answers, saved: workerSettings({ home: i.home, cliFile: i.cliFile }), env: {} });
  const yes = answer == null ? step.perplexityByDefault : answer === "y";
  const service = !step.ask ? null : yes || !step.own ? "perplexity" : "own";
  const screen = step.ask ? [...step.lines, `${step.question} ${step.perplexityByDefault ? "[Y/n]" : "[y/N]"}`].join("\n") : "";
  const candidate = service ? { ...answers, [WEB_RESEARCH_SETTING]: service } : { ...answers };
  writeFileSync(i.cliFile, composeEnvBody(candidate, existsSync(i.cliFile) ? readEnvFile(i.cliFile, { home: i.home }) : {}), { mode: 0o600 });
  const carried = carryResearchChoice(service, { home: i.home, written: i.cliFile });
  return { step, screen, written: settingIn(i.cliFile), carried };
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

// The owner's words, as they print, written out here so a change to any character fails.
const OWN_SCREEN = (ai) => `Clearotron does common law web research. You have configured ${ai}, so by default it uses ${ai}'s own web search.
Clearotron also supports Perplexity deep research. Tests show it is faster, cheaper and deeper than ${ai}'s built-in web search. It needs a Perplexity API key, which you can add now or later.
Add Perplexity deep research now? [y/N]`;
const NO_OWN_SCREEN = (ai, route) => `Clearotron does common law web research. ${ai}'s own web search is not available through ${route}, so Clearotron uses Perplexity deep research. It needs a Perplexity API key, which you can add now or later. No clearance can start without it.
Add Perplexity deep research now? [Y/n]`;

test("the step is the owner's words, naming only the AI chosen in setup, and Enter keeps its own search", () => {
  for (const [ai, answers, other] of [["Claude", ON_A_PLAN, "Codex"], ["Claude", ON_A_KEY, "Codex"], ["Codex", CODEX_ON_A_PLAN, "Claude"]]) {
    const r = setupStep(install(), answers);
    assert.equal(r.screen, OWN_SCREEN(ai), ai);
    assert.ok(!r.screen.includes(other), `${ai}: the other AI was named`);
    assert.doesNotMatch(r.screen, /\$|estimate|\bplan\b/i, `${ai}: a cost estimate or a plan was mentioned`);
    assert.equal(r.written, "own", `${ai}: Enter did not keep the AI's own search`);
  }
});

test("own search saved: Enter keeps it, on a subscription and on an API key", () => {
  for (const answers of [ON_A_PLAN, ON_A_KEY]) {
    const i = install();
    assert.equal(setupStep(i, answers).written, "own");
    const again = setupStep(i, answers);
    assert.equal(again.step.perplexityByDefault, false);
    assert.equal(again.written, "own", "taking the default replaced the saved choice");
  }
});

test("Perplexity saved: the question's default is yes, and Enter keeps Perplexity, on a subscription and on an API key", () => {
  for (const answers of [ON_A_PLAN, ON_A_KEY]) {
    const i = install();
    assert.equal(setupStep(i, answers, "y").written, "perplexity", "the reader's yes was not written");
    const again = setupStep(i, answers);
    assert.equal(again.step.perplexityByDefault, true, "the saved choice is not the default");
    assert.match(again.screen, /\nAdd Perplexity deep research now\? \[Y\/n\]$/);
    assert.equal(again.written, "perplexity", "taking the default replaced the saved choice");
  }
});

test("a deliberate change is written either way, and the next setup keeps it", () => {
  const i = install({ cli: "CLEAROTRON_DATABASE=free-tier\nCLEAROTRON_WEB_RESEARCH=own\n" });
  assert.equal(setupStep(i, ON_A_PLAN, "y").written, "perplexity");
  assert.match(readFileSync(i.cliFile, "utf8"), /^CLEAROTRON_DATABASE=free-tier$/m, "a setting setup does not manage was lost");
  assert.equal(readFileSync(i.cliFile, "utf8").match(/^CLEAROTRON_WEB_RESEARCH=/gm).length, 1, "the file holds two choices");
  assert.equal(setupStep(i, ON_A_PLAN).written, "perplexity");
  assert.equal(setupStep(i, ON_A_KEY, "n").written, "own");
  assert.equal(setupStep(i, ON_A_KEY).written, "own");
});

test("on an install whose worker runs from its units, the default is what the worker runs", () => {
  // The choice is in the units' file only (the worker's one-time upgrade can leave it there): setup still finds it.
  const unitsOnly = install({ cli: "CLEAROTRON_DATABASE=free-tier\n", units: "CLEAROTRON_DATABASE=free-tier\nCLEAROTRON_WEB_RESEARCH=perplexity\n" });
  const r = setupStep(unitsOnly, ON_A_PLAN);
  assert.equal(r.step.perplexityByDefault, true, "the choice the worker runs on was not the default");
  assert.equal(r.written, "perplexity");
  // A blank line in the units' file is no choice there; the command line's file then answers, as it does for the worker.
  const blank = install({ cli: "CLEAROTRON_WEB_RESEARCH=perplexity\n", units: "CLEAROTRON_WEB_RESEARCH=\n" });
  assert.equal(setupStep(blank, ON_A_PLAN).step.perplexityByDefault, true);
  // Where the two files disagree, the worker runs on the units' file, and so does the default.
  const split = install({ cli: "CLEAROTRON_WEB_RESEARCH=perplexity\n", units: "CLEAROTRON_WEB_RESEARCH=own\n" });
  assert.equal(workerRuns(split), "own");
  assert.equal(setupStep(split, ON_A_KEY).step.perplexityByDefault, false, "the step and the worker disagree");
});

test("a cloud route with no search of its own names the route, is Perplexity whatever the answer, and asks to add its key", () => {
  for (const [route, switches] of [["Amazon Bedrock", { CLAUDE_CODE_USE_BEDROCK: "1" }], ["Google Vertex", { CLAUDE_CODE_USE_VERTEX: "1" }],
    ["Microsoft Foundry", { CLAUDE_CODE_USE_FOUNDRY: "1" }], ["a gateway", { ANTHROPIC_BASE_URL: "https://gateway.example.invalid" }]]) {
    const cloud = { ...CLAUDE, CLEAROTRON_AI_BILLING: "cloud", ...switches };
    for (const [what, i, answers, answer] of [
      ["nothing saved, Enter", install(), cloud, null],
      ["nothing saved, no", install(), cloud, "n"],
      ["own search saved, then the route moved", install({ cli: "CLEAROTRON_WEB_RESEARCH=own\n" }), cloud, null],
      // The cloud is in the saved file and not among this run's answers: the worker's route still has no search.
      ["the cloud only in the saved file", install({ cli: Object.entries(switches).map(([k, v]) => `${k}=${v}\n`).join("") }),
        { ...CLAUDE, CLEAROTRON_AI_BILLING: "cloud" }, null],
    ]) {
      const r = setupStep(i, answers, answer);
      assert.equal(r.screen, NO_OWN_SCREEN("Claude", route), `${route}, ${what}`);
      assert.equal(r.written, "perplexity", `${route}, ${what}`);
    }
  }
  // With no AI chosen there is no AI to name and no route to judge: nothing is asked, and nothing saved is changed.
  const none = install({ cli: "CLEAROTRON_WEB_RESEARCH=own\n" });
  const r = setupStep(none, {});
  assert.deepEqual([r.step.ask, r.screen, r.written], [false, "", "own"]);
});

test("after the question, the Perplexity key is asked for once, skipped or kept as the answer says", () => {
  // Added now: asked for next, unless one is saved, which its own question may replace.
  assert.equal(researchKeyStep({ own: true, yes: true, keySaved: false }), "ask");
  assert.equal(researchKeyStep({ own: false, yes: true, keySaved: false }), "ask");
  assert.equal(researchKeyStep({ own: true, yes: true, keySaved: true }), null);
  // Declined where own search is the other answer: no key is needed.
  assert.equal(researchKeyStep({ own: true, yes: false, keySaved: false }), null);
  // Declined where Perplexity is the only service: not asked again; the skip line, or the saved key kept.
  assert.equal(researchKeyStep({ own: false, yes: false, keySaved: false }), "skip");
  assert.equal(researchKeyStep({ own: false, yes: false, keySaved: true }), "keep");
});

/** Why the units-run arms cannot hold on Windows: they install systemd user units, whose `%h/.env` is a Linux path, and
 *  no Windows machine runs these units (setup changes no units' file there, because it finds none). */
const NO_UNITS = process.platform === "win32"
  && "systemd user units: their `%h/.env` is a Linux path, and no Windows machine runs these units";

// The units' file of an install upgraded by the worker: its settings, then the line the worker's upgrade wrote.
const UNITS_TEXT = (service) => "CLEAROTRON_DATABASE=free-tier\nEUIPO_CLIENT_ID=placeholder\nEUIPO_CLIENT_SECRET=placeholder\n"
  + "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_AI_BILLING=api-key\nANTHROPIC_API_KEY=placeholder-not-a-key\nPERPLEXITY_API_KEY=placeholder-not-a-key\n"
  + `\n# Added by the worker, once (driver/web-research-upgrade.mjs).\nCLEAROTRON_WEB_RESEARCH=${service}\nPORTAL_OPS_TOKEN=placeholder\n`;

test("on a units-run install whose units' file holds the line, a change in setup reaches the worker, both ways, and doctor says so", { skip: NO_UNITS }, () => {
  const i = install({ cli: UNITS_TEXT("perplexity"), units: UNITS_TEXT("perplexity") });
  for (const [answer, to, from] of [["n", "own", "perplexity"], ["y", "perplexity", "own"]]) {
    const before = readFileSync(i.unitsFile, "utf8");
    const r = setupStep(i, ON_A_KEY, answer);
    assert.equal(r.step.perplexityByDefault, from === "perplexity", `${to}: the default was not the choice the worker runs on`);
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

test("setup changes a units' file line only where it names something else, and says when it could not", { skip: NO_UNITS }, () => {
  // No line there: the worker reads setup's file after it, so the units' file is left as it is, and doctor names the
  // choice from the file setup wrote rather than refusing a search for it.
  const noLine = install({ cli: UNITS_TEXT("perplexity").replace(/^CLEAROTRON_WEB_RESEARCH=.*\n/m, ""), units: UNITS_TEXT("x").replace(/^CLEAROTRON_WEB_RESEARCH=.*\n/m, "") });
  const before = readFileSync(noLine.unitsFile, "utf8");
  assert.deepEqual(setupStep(noLine, ON_A_KEY).carried, []);
  assert.equal(readFileSync(noLine.unitsFile, "utf8"), before, "a units' file with no line was written");
  assert.equal(workerRuns(noLine), "own");
  const out = doctor(noLine);
  assert.match(out, /CLEAROTRON_WEB_RESEARCH=own \(~\/\.config\/clearotron\/\.env\)/, out);
  assert.doesNotMatch(out, /refused until[^\n]*CLEAROTRON_WEB_RESEARCH/, `doctor refused a search for a choice the worker runs on:\n${out}`);
  // A blank line is no choice, and it is filled, so every reader sees the one choice.
  const blank = install({ cli: "CLEAROTRON_WEB_RESEARCH=perplexity\n", units: "CLEAROTRON_WEB_RESEARCH=\nCLEAROTRON_DATABASE=free-tier\n" });
  assert.deepEqual(setupStep(blank, ON_A_PLAN, "n").carried.map((c) => [c.ok, c.from, c.to]), [[true, "", "own"]]);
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

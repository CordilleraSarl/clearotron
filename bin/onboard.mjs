#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// clearotron install / clearotron doctor — one install, from nothing to a first real run.
//
//   npx clearotron install                    the wizard: one decision at a time, Enter takes the default
//   npx clearotron doctor                     report what this machine is configured for, and make one real engine call when an engine is configured
//   npx clearotron doctor --probe-providers   …and spend one cheap paired call proving each register lane
//   npx clearotron doctor --probe-connector   …and ask your own door whether an assistant could sign in
//
// DESIGN RULES THIS FILE IS HELD TO
//
// One decision at a time, never a form. A form asks for six values before telling you whether the first
// one was right, and the person filling it in has no way to find out except to run the engine and read a
// stack trace. Each answer here is taken, checked, and reported before the next question is asked.
//
// Validate BEFORE persisting, through the doors the engine itself uses. A wizard that writes a `.env`
// and wishes you luck has moved the failure from setup — where a person is sitting there, willing to fix
// it — to the first run, where it costs model spend and reads as a provider fault. The EUIPO credential
// is checked by asking EUIPO for a token (providers/euipo `resolveConfig` + `getAccessToken`), the
// Perplexity key by one minimal call, the ENGINE by one cheap turn through the adapter's own spawn path
// (driver/engine/probe.mjs), and the whole candidate environment by the driver's own
// `preflightCredentials`. Nothing is written until they pass.
//
// The engine is CHOSEN, and it is chosen from the driver's own registry. This file used to resolve
// `claude` and write `CLEAROTRON_AI=anthropic-agent` unconditionally while the driver shipped a second
// adapter, so a reader who runs codex had no supported path through setup. The menu is built from
// `ENGINE_BINARIES`, which is also what the run-door preflight reads, so the two cannot disagree. An
// executable file is not a working engine: setup will not write a `CLEAROTRON_AI` it could not exercise,
// and the menu carries an explicit row for configuring no engine at all — `npm run example` needs none.
//
// Never print a secret. Ambient credentials are offered BY NAME. A masked prefix is not a compromise:
// on several of these the prefix is the discriminating part.
//
// Explicit data-plane paths, and NOTHING here quotes a default. What an unset variable does is asked of
// driver/driver.config.mjs's getters at the moment it is printed (`defaultWith` below). is what the
// other way costs: removed `CLEAROTRON_REPORTS_DIR`'s default outright and moved `CLEAROTRON_WORK_DIR`'s
// off the integrator platform's folder, and this file went on describing both of the old ones — so
// `--check` told a first-time reader to expect a pool default that no longer exists, in the exact wording
// was raised to delete. Nothing failed, because a quoted default cannot disagree with anything.
// The wizard still writes every path explicitly under $HOME/trademark/, so a laptop install cannot end up
// pointed at somebody's production pool whatever the getters say.
//
// It does not touch billing modes. Which auth an engine turn runs under is a spend decision, not a
// setup decision, and this file has no business making it.
//
// ONE KNOWN SHARP EDGE, worked around here rather than patched
// `preflightCredentials(env)` takes a candidate env, but the PROVIDER it checks against comes from
// `activeProvider()` → `REGISTER_PROVIDER`, a module-level const frozen at driver.config.mjs's first
// import from the REAL process.env (REGISTER_PROVIDER declared in driver.config.mjs). Pass a candidate
// naming euipo while
// the operator's shell has corsearch set, and it checks CORSEARCH_SESSION_KEY and passes for the wrong
// reason. So the candidate provider is written into process.env, driver.config.mjs is imported through a
// CACHE-BUSTED specifier so its module-level const is evaluated afresh, and process.env is restored
// afterwards. Without the cache-bust it works exactly once per process and is wrong every time after —
// which is worse than not working, because the wrong answer is a pass. The signature is misleading;
// the fix belongs in driver.config.mjs, not in this wizard.

import { spawnSync, execFileSync } from "node:child_process";   // — the wizard installs the engine when asked, and only when asked;
                                                                // execFileSync is doctor's read-only `systemctl show`
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";   // read the process table here; moved that to shared/process-table.mjs
import { homedir, userInfo } from "node:os";
import { invocationPrefix, installRoute, reachableCommand } from "../shared/invocation.mjs";   // — one rule for how the reader invokes us
import { nodeFloorVerdict } from "../shared/node-floor.mjs";   // — the floor is package.json engines, not a constant here
import { invocationForm } from "../shared/invocation.mjs";   // — and WHY that form
// One sentence about a page that is not ours, from the module that owns how a reader invokes us — NOT
// from bin/start.mjs, which is where it used to live. A command importing a command closes a loop that
// hangs at run time rather than failing at build: this file has a top-level await, so start.mjs asking
// for it back mid-evaluation never resolves and the wizard installs nothing. The import-cycle guard
// names that pair; the sentence now lives where both commands can read it.
import { foreignPageHint } from "../shared/invocation.mjs";
import { standFrom } from "../shared/invocation.mjs";   // is this tree one npm replaces?
import { installShim } from "../shared/verb-shim.mjs";   // — the verb goes on PATH
import { relocationPlan, channelPackage, ownVersion, permanentPrefix } from "../shared/permanent-install.mjs";   // — and the program out of npx's cache
import { isWsl } from "../shared/wsl.mjs";   // — one answer to "is this WSL", shared with the connect lines
import { styleFor, banner } from "../shared/tty-style.mjs";   // — weight where the meaning is
import { bracketAsciiCells, BRAND } from "../shared/brand.mjs";      // F18 — the mark, from the geometry the SVG already uses
// THE REFUSALS ABOUT THE SIGN-IN ADDRESS ITSELF, shared with `bin/start.mjs`. Two copies would be a
// wizard that accepts an address the launcher then sends back.
import { join, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { delimiter } from "node:path";
import { Writable } from "node:stream";
import { looksLikeAKey, yesNoEchoOf } from "../shared/yes-no-echo.mjs";   // a yes/no question echoes only a yes/no answer

import { envLocalPath, activeEnvPath, loadEnvLocal, LEGACY_ENV_LOCAL_LOCATION } from "../shared/env-local.mjs";
import { writeSecretFile } from "../shared/secret-file.mjs";   // one atomic write for every file holding credentials
import { bundleFreshness, newestMtimeUnder, distGateInTree, gitStanding } from "../shared/bundle-freshness.mjs";
import {
  USPTO_ARCHIVE_GB, USPTO_INDEX_GB, USPTO_INGEST_GB_PER_HOUR, USPTO_DAILY_TOPUP_MB,
  usptoBuildHours, usptoProvisionGB,
} from "../shared/uspto-index-size.mjs";
// The engine registry, read rather than duplicated. driver.config.mjs imports node builtins only and
// does nothing at import time, so this is inert — the ONE sharp edge it carries (a module-level
// REGISTER_PROVIDER frozen at first import) is the one `preflightCandidate` below already cache-busts
// around, and it is cache-busted whether or not this static import happened first.
import { config, ENGINE_BINARIES, DEFAULT_ENGINE_ID, RESEARCH_PROVIDERS, SERP_PROVIDERS, resolveEngineProgram, ON_A_WINDOWS_DRIVE,
  enginesFolder, engineInstallArgs, engineInstallCommand, olderThanFloor } from "../driver/driver.config.mjs";
import { resolveAuthMode, CLOUD_SWITCH, CLOUD_SETTINGS, CLOUD_SECRETS, cloudsSwitchedOn } from "../driver/engine/auth.mjs";
import { isInsideCheckout } from "../shared/inside-checkout.mjs";   // — one copy of the rule, and it is testable
import { packagedBuild as sharedPackagedBuild } from "../shared/packaged-build.mjs";   // — one reader of build-info.json, reachable from the driver
import { processTable } from "../shared/process-table.mjs";   // — /proc is not the only box
import { hasSep } from "../shared/path-seps.mjs";   // a Windows path is written with "\"
import { npmInvocation } from "../shared/npm-cli.mjs";   // npm without a shell, which Windows needs
import { programsFromAnotherCheckout } from "../shared/checkout-move.mjs";
import { entrypointOf } from "../driver/systemd/install-census.mjs";         // one ExecStart parser
import { overlayReport, renderOverlayReport } from "../shared/doctrine-overlay.mjs";   // — the doctor reports the overlay
import { whereSavesGo, storeCommitRefusal, storeInRepo, storeOutsideRepoMessage, resolveStoreRepoRoot } from "../shared/store-in-repo.mjs";   // — doctor says where a portal save goes once it is committed, and why saved searches are off
import { engineInventory, engineMode, ENGINE_MODES } from "../driver/config-inventory.mjs";   //
import { probeEngineTurn, probeFailureText, PROBE_TIMEOUT_SEC, engineEnvKeys, namingProgram } from "../driver/engine/probe.mjs";
import { probeCliVersion } from "../driver/engine/cli-version.mjs";
import { SERVICES_QUESTION, SERVICE_CHOICES, OFFICE_ROWS, servicesOffered, watchSetupPlan, sourceCell, officeOptions, US_KEY_STEP, NO_OFFICE_LINE, watchingSummary } from "../driver/watch/setup.mjs";   // loads nothing that reads an office   // the engine question reads each program's version the way a run records it

// THE PROVING SENTENCES NAME NO MODEL. They printed the driver's tier word, which is an Anthropic model's
// name, on both engines, so a codex user was told setup was about to spend on a model family they do not
// use. "Its cheapest model" is true of either engine and brands neither.
export const probingLine = (engineId) =>
  `Probing ${engineId} with one turn on its cheapest model (this SPENDS; ${PROBE_TIMEOUT_SEC}s ceiling)…`;
/** How each answer to the pay question is said afterwards, keyed by the billing word that answer's id is. */
export const PAYS_WITH = Object.freeze({ subscription: "your subscription", "api-key": "your API key", cloud: "your cloud account" });
export const proveQuestion = ({ product, billing }) =>
  `Prove ${product} on ${PAYS_WITH[billing]} now with one turn on its cheapest model (a few tokens, ${PROBE_TIMEOUT_SEC}s ceiling)?`;
/**
 * What setup says just before it asks to prove the engine. Answering no saves nothing and asks whether to go
 * on without an AI, so the reader is told before answering that the AI is saved only once the turn works. On a
 * subscription it also says what a turn costs when the program is not signed in yet, nothing, and that the
 * sign-in follows (signInHandOff); under a key or a cloud account there is no sign-in to follow.
 */
export const proofPreamble = ({ product, billing }) => [
  "A file that exists is not an engine that works — so setup tries one before writing anything.",
  `It takes a few seconds, and setup saves ${product} as your AI only once this turn works.`,
  ...(billing === "subscription"
    ? [`If ${product} is not signed in yet, the turn costs nothing, and setup then shows how to sign in.`] : []),
];

// HOW CLAUDE IS PAID FOR, IN THE OWNER'S WORDS (2026-09-14): one question, three answers, the third a cloud
// account. Codex keeps the question it had: a cloud account bills Claude only, and the resolver refuses
// `cloud` on Codex, so offering it there would offer an answer that cannot run.
export const CLAUDE_PAY_QUESTION = "How is Claude paid for on this machine?";
const CLAUDE_PAY_ANSWERS = Object.freeze([
  { id: "subscription", label: "A Claude subscription (Pro, Max or Team): you sign in once" },
  { id: "api-key", label: "An Anthropic API key: pay per use, paste the key" },
  { id: "cloud", label: "Through your Google, Microsoft or Amazon cloud account: pay per use on that cloud's bill" },
]);
// SETUP'S FIRST QUESTION, IN THE OWNER'S WORDS (2026-09-15). It asked which program does the reasoning,
// which is how this code thinks of an engine and not how a reader choosing one does.
export const ENGINE_QUESTION = "Which AI should run your searches?";
/**
 * What setup says under the engine question's rows, about the question after it. Every answer
 * `payQuestion` offers, for any engine, is named here, and the cloud answer as Claude's alone, so on a
 * machine that has only Codex it still reads true. The chooser prints it after the rows and before the
 * prompt, so it is the last thing read before answering.
 */
export const PAY_PREAMBLE = Object.freeze([
  "  Next, setup asks how you pay for it: a subscription you sign in with, an API key,",
  "  or, for Claude, your own cloud account.",
]);
/**
 * What setup says when no engine is chosen, by the menu's last row or by any route out of the engine step
 * (sayNoEngine): what still works, what does not, and what to do about it, in one sentence.
 */
export const NO_AI_CHOSEN = "No AI chosen. The demo works without one; a real search needs one, so run setup again when you're ready.";
/**
 * The screen setup's chooser prints for one question: the question, one numbered line per answer with the
 * default marked, and any lines that belong under the answers (`after`). A function of its arguments alone,
 * so the screen a reader sees can be asserted whole.
 */
export function menuScreen(question, options, def = 0, after = []) {
  return ["", `  ${question}`,
    ...options.map((o, i) => `    ${i + 1}) ${o.label}${i === def ? "   (default)" : ""}`),
    ...(after.length ? ["", ...after] : [])];
}
/**
 * What a worker started now would run with, as far as the saved settings say: its unit's environment when its unit is
 * installed (what the unit's `EnvironmentFile=` and `Environment=` lines give it), then the command line's settings
 * file. Each name takes the first non-blank value in that order. The web-research choice is read by the worker's own
 * reader (web-research-files.mjs), so this and the worker cannot disagree about what is saved. `home` and `cliFile` are
 * named so a test drives a temporary install and never this machine's. IMPURE (reads).
 */
export function workerSettings({ home = homedir(), cliFile = READ_ENV_PATH(), unit = "clearotron-worker.service" } = {}) {
  const unitText = readIfPresent(join(home, ".config", "systemd", "user", unit));
  const dropIns = unitText == null ? [] : readDropIns(unit, { home });
  const fromUnit = unitText == null ? {}
    : unitEnvironment({ units: [{ name: unit, text: unitText, dropIns }], readEnvFile: readIfPresent, home }).env;
  const files = unitText == null ? null : environmentFilesOf(unitText, home, dropIns);
  const how = files?.length === 1 ? { kind: "units", file: files[0] } : { kind: "hand", file: cliFile };
  const saved = { ...readEnvFile(cliFile, { home }) };
  for (const [k, v] of Object.entries(fromUnit)) if (String(v ?? "").trim()) saved[k] = v;
  const research = String(withWebResearchFromFiles(fromUnit, { how, cliFile })[WEB_RESEARCH_SETTING] ?? "").trim();
  if (research) saved[WEB_RESEARCH_SETTING] = research;
  else delete saved[WEB_RESEARCH_SETTING];
  return saved;
}

/**
 * Setup's web-research choice, carried into the settings files a units-run worker reads that already hold a line for
 * it (design, 2026-11-29: one effective choice across worker, setup, doctor and portal, and one that can be changed
 * later). Setup writes the command line's file (`written`), and a worker started by its units reads its units' file
 * first, so a line there would outlive every later choice. Only that line is changed, in place, and only where it names
 * something else, a blank line included; a file with no line is left alone, because the worker reads setup's file after
 * it. Returns each file changed or refused, `{ file, ok, from, to, code? }`. `home` is named so a test drives a
 * temporary install. IMPURE (reads, writes).
 */
export function carryResearchChoice(service, { home = homedir(), written = ENV_PATH, unit = "clearotron-worker.service",
  read = (f) => readFileSync(f, "utf8"), write = writeSecretFile } = {}) {
  const to = String(service ?? "").trim();
  const unitText = readIfPresent(join(home, ".config", "systemd", "user", unit));
  if (!to || unitText == null) return [];
  const out = [];
  for (const file of new Set(environmentFilesOf(unitText, home, readDropIns(unit, { home, read })) ?? [])) {
    if (file === written) continue;
    let from = null;
    try {
      from = settingIn(file, { read });
      if (from === null || from === to) continue;
      // `refresh` replaces the line where it stands. Its rule keeps it to values the code mints, so that a reader's
      // own value is never overwritten; this one is the reader's own answer, given in this run, replacing their last.
      write(file, mergeEnvFile(read(file), { [WEB_RESEARCH_SETTING]: to }, { by: "setup", refresh: [WEB_RESEARCH_SETTING] }).text);
      out.push({ file, ok: true, from, to });
    } catch (e) { out.push({ file, ok: false, from, to, code: e?.code ?? String(e?.message ?? e).slice(0, 80) }); }
  }
  return out;
}

/**
 * Watching's settings, carried into the settings files a units-run worker reads that already hold a line for them, as the
 * web-research choice is (carryResearchChoice): the worker, the portal and both connectors read their units' file before
 * setup's, so an earlier answer left in a line there would outlive this one. Only a line that is there and names
 * something else changes, in place; a file with no line, or no file, is left alone, since setup's file is read after it.
 * Returns each file changed or refused, `{ file, ok, code? }`. No value is returned. `home` is named so a test drives a
 * temporary install. IMPURE (reads, writes).
 */
export function carryWatchSettings(values, { home = homedir(), written = ENV_PATH, unit = "clearotron-worker.service",
  read = (f) => readFileSync(f, "utf8"), write = writeSecretFile } = {}) {
  const wanted = Object.entries(values ?? {}).filter(([, v]) => v != null && String(v).trim() !== "");
  const unitText = readIfPresent(join(home, ".config", "systemd", "user", unit));
  if (!wanted.length || unitText == null) return [];
  const out = [];
  for (const file of new Set(environmentFilesOf(unitText, home, readDropIns(unit, { home, read })) ?? [])) {
    if (file === written) continue;
    let text;
    try { text = read(file); } catch (e) { if (e?.code === "ENOENT") continue; out.push({ file, ok: false, code: e?.code ?? "unreadable" }); continue; }
    const lines = parseEnvFile(text);
    const change = Object.fromEntries(wanted.filter(([k, v]) => k in lines && String(lines[k]).trim() !== String(v)));
    if (!Object.keys(change).length) continue;
    try {
      write(file, mergeEnvFile(text, change, { by: "setup", refresh: Object.keys(change) }).text);
      out.push({ file, ok: true });
    } catch (e) { out.push({ file, ok: false, code: e?.code ?? String(e?.message ?? e).slice(0, 80) }); }
  }
  return out;
}

/**
 * A Perplexity key the reader gave in this run, carried to the worker that will use it (design, 2026-11-30). Setup writes
 * the command line's file, and a units-run worker takes its key from its units: a file its units read overrides the
 * unit's own `Environment=` lines, as systemd applies them (unit-environment.mjs). Without this, a worker that had no
 * key refused every search on Perplexity after the restart, and one that had another key went on using that account.
 *
 * - A key line in a file the units read takes the new key, in place; nothing else in the file changes.
 * - With no line anywhere, the one file the units read gains the line.
 * - A key the units set themselves, in the unit's `Environment=` or in one of its drop-ins (where `systemctl --user edit`
 *   puts the operator's own lines), is the operator's: it is not overwritten, and no line is added that would override it.
 * - A drop-in that names a settings file of its own, or cannot be read, leaves what the units read unknown: nothing is
 *   written, and the change is not reported ready.
 *
 * Then the units' key is read again as the worker will read it. Returns `{ files, units, differs }`: each file changed
 * or refused (`{ file, ok, code? }`), the unit file, and whether the worker's key still differs from the one given.
 * No value is ever returned or printed. `home` is named so a test drives a temporary install. IMPURE (reads, writes).
 */
export function carryResearchKey(key, { home = homedir(), written = ENV_PATH, unit = "clearotron-worker.service",
  read = (f) => readFileSync(f, "utf8"), write = writeSecretFile,
  dropInRoots = defaultDropInRoots(home) } = {}) {
  const NAME = "PERPLEXITY_API_KEY";
  const to = String(key ?? "").trim();
  const unitFile = join(home, ".config", "systemd", "user", unit);
  const own = readIfPresent(unitFile);
  if (!to || own == null) return { files: [], units: unitFile, differs: false };
  const readOr = (f) => { try { return read(f); } catch { return null; } };
  // systemd reads `Environment = x` as `Environment=x`; the reader below takes the second form only.
  const plain = (t) => String(t).replace(/^[ \t]*(Environment(?:File)?)[ \t]*=[ \t]*/gm, "$1=");
  const dropIns = readDropIns(unit, { home, roots: dropInRoots, read }).map((d) => ({ f: d.path, text: d.text }));
  const unknown = dropIns.find((d) => d.text == null || /^EnvironmentFile=/m.test(plain(d.text)));
  if (unknown) return { files: [], units: unitFile, differs: true, where: unknown.f };
  const unitText = [own, ...dropIns.map((d) => d.text)].map(plain).join("\n");
  const keyOf = (texts) => unitEnvironment({ units: [{ name: unit, text: unitText }], home,
    readEnvFile: (f) => (texts.has(f) ? texts.get(f) : readOr(f)) });
  const files = environmentFilesOf(unitText, home);
  if (files == null) return { files: [], units: unitFile, differs: true, where: unitFile };   // what the units read cannot be named
  const inline = unitEnvironment({ units: [{ name: unit, text: unitText }], home, readEnvFile: () => "" }).env[NAME];
  const changed = new Map();
  const out = [];
  const holding = files.filter((f) => parseEnvFile(readOr(f) ?? "")[NAME] != null);
  const targets = holding.length ? holding : (String(inline ?? "").trim() || files.length !== 1 ? [] : files);
  for (const file of targets) {
    if (file === written) continue;   // setup has just written it
    try {
      const text = readOr(file) ?? "";
      const had = parseEnvFile(text)[NAME];
      if (had != null && String(had).trim() === to) continue;
      // `refresh` is kept to values the code mints, so a reader's own value is never overwritten; this one is the
      // reader's own, given in this run, replacing their last. A file with no line gains the bare line: the comment
      // `mergeEnvFile` puts above an added line says it is generated afresh, which a key is not.
      const next = had != null
        ? mergeEnvFile(text, { [NAME]: to }, { by: "setup", refresh: [NAME] }).text
        : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${NAME}=${to}\n`;
      write(file, next);
      changed.set(file, next);
      out.push({ file, ok: true });
    } catch (e) { out.push({ file, ok: false, code: e?.code ?? String(e?.message ?? e).slice(0, 80) }); }
  }
  const after = keyOf(changed);
  const differs = !after.known || String(after.env[NAME] ?? "").trim() !== to;
  // The file to name when they differ: one setup could not write, else the drop-in or the unit holding the operator's key.
  const setsKey = (t) => unitEnvironment({ units: [{ name: unit, text: plain(t) }], home, readEnvFile: () => "" }).env[NAME] != null;
  const keyHome = [...dropIns].reverse().find((d) => setsKey(d.text))?.f ?? unitFile;
  return { files: out, units: unitFile, differs, where: out.find((r) => !r.ok)?.file ?? keyHome };
}

/**
 * Setup's web-research step, a confirmation, in the owner's words (approved 2026-11-30). The AI chosen in setup is the
 * only one named. On a route where it has its own web search, that search is the default and one question offers Perplexity,
 * default no; on a cloud route without one, Perplexity is the service, the route is named, and the same question asks
 * whether to add its key now, default yes. Each setting is read from this run's answers first, then from what is saved
 * (workerSettings), then from this command's environment, so a repeat setup that takes the default keeps the saved
 * choice: with Perplexity saved, the question's default is yes. With no AI chosen nothing is asked or chosen. PURE.
 * Returns `{ ask, lines, question, own, perplexityByDefault }`; `own` is whether the AI's own search is the other answer.
 */
export function webResearchStep({ answers = {}, saved = {}, env = {} } = {}) {
  const value = (name) => [answers[name], saved[name], env[name]].map((v) => String(v ?? "").trim()).find(Boolean) ?? "";
  const ai = value("CLEAROTRON_AI");
  const eng = ENGINE_BINARIES[ai];
  if (!eng) return { ask: false, lines: [] };
  const own = webResearchCapability({ service: "own", engine: ai, env: { ...env, ...saved, ...answers } });
  const program = own.search ?? (ai === "openai-agent" ? "Codex" : "Claude");
  if (!own.ok) {
    const route = SETUP_RESEARCH_ROUTES[own.cloud];
    return { ask: true, own: false, perplexityByDefault: true, question: SETUP_RESEARCH_QUESTION,
      lines: route ? SETUP_RESEARCH_NO_OWN(program, route) : [SETUP_NO_NATIVE_SEARCH] };
  }
  return { ask: true, own: true, lines: SETUP_RESEARCH_OWN(program), question: SETUP_RESEARCH_QUESTION,
    perplexityByDefault: value(WEB_RESEARCH_SETTING).toLowerCase() === "perplexity" };
}

/**
 * What setup's credentials step does with the Perplexity key after the web-research question: "ask" for it next (added
 * now, none saved), "skip" it with the skip line or "keep" the saved one (declined on a route where Perplexity is the
 * only service), or null to ask its own question (own search needs no key; a saved key may be replaced). PURE.
 */
export function researchKeyStep({ own, yes, keySaved }) {
  if (yes) return keySaved ? null : "ask";
  return own ? null : keySaved ? "keep" : "skip";
}

/** The pay question setup asks for an engine, and its answers; each answer's id is a billing word. */
export function payQuestion({ engineId, eng, bin }) {
  if (engineId === "anthropic-agent") return { question: CLAUDE_PAY_QUESTION, answers: CLAUDE_PAY_ANSWERS };
  return {
    question: `How is ${eng.product ?? engineId} paid for on this machine?`,
    answers: [
      { id: "subscription", label: `Subscription — ${namingProgram(eng.subscriptionHow, eng, bin)}` },
      { id: "api-key", label: `API key — metered per token, from ${eng.apiKeyEnv}` },
    ],
  };
}

// THE THREE CLOUDS, what each is called where a reader sees it, and the least setup asks for each. The rest
// is a sign-in the machine already has (gcloud's, Azure's, AWS's), which the program finds by itself. Every
// name asked for is on auth.mjs's CLOUD_SETTINGS, so the proof turn and doctor carry it.
export const CLOUD_CHOICES = Object.freeze([
  { id: "vertex", label: "Google Cloud (Vertex AI)", account: "your Google Cloud account (Vertex AI)",
    note: "It uses the Google sign-in on this machine: gcloud's, or the service-account key GOOGLE_APPLICATION_CREDENTIALS names.",
    asks: [
      { env: "ANTHROPIC_VERTEX_PROJECT_ID", q: "Google Cloud project id:" },
      { env: "CLOUD_ML_REGION", q: "Region your Claude quota is in:", def: "global" },
    ] },
  { id: "foundry", label: "Microsoft Azure (Foundry)", account: "your Microsoft Azure account (Foundry)",
    note: "Foundry calls each model by the name of its deployment, so give the names you deployed them under.",
    asks: [
      { env: "ANTHROPIC_FOUNDRY_RESOURCE", q: "Foundry resource name:" },
      { env: "ANTHROPIC_FOUNDRY_API_KEY", q: "Its key:", secret: true, skippable: true, skipped: "No key: the Azure sign-in on this machine is used." },
      // SKIPPING IS SAFE ONLY UNDER ONE CONDITION, and the line says which. With no pin the program asks
      // Foundry for a deployment named after the model, which resolves only if the reader deployed it under
      // exactly that name; otherwise every turn of that tier is refused (the proof turn catches it).
      { env: "ANTHROPIC_DEFAULT_OPUS_MODEL", q: "Your Opus deployment name:", skippable: true,
        skipped: "Not set: the program asks for a deployment named after the model, which works only if you deployed it under that name." },
      { env: "ANTHROPIC_DEFAULT_SONNET_MODEL", q: "Your Sonnet deployment name:", skippable: true,
        skipped: "Not set: the program asks for a deployment named after the model, which works only if you deployed it under that name." },
      { env: "ANTHROPIC_DEFAULT_HAIKU_MODEL", q: "Your Haiku deployment name:", skippable: true,
        skipped: "Not set: the program asks for a deployment named after the model, which works only if you deployed it under that name." },
    ] },
  // AMAZON IS OFFERED AND MARKED, because nobody has run Claude through a Bedrock account with it yet. The
  // mark is on the menu row only: doctor's account wording (`account`) names the account, not our testing.
  { id: "bedrock", label: "Amazon Bedrock (not yet tested)", account: "your Amazon Bedrock account",
    note: "It uses the AWS credentials on this machine: a profile, an instance role or the standard AWS variables.",
    asks: [
      { env: "AWS_REGION", q: "AWS region your Claude models are enabled in:" },
    ] },
]);

/**
 * The settings a cloud answer writes, as a run reads them: the billing word, that cloud's switch, and each
 * answer given. A blank answer writes nothing, so the program falls back to what the machine has. Pure, so a
 * test can drive it through the resolver.
 */
export function cloudSettings(cloud, answers = {}) {
  const out = { CLEAROTRON_AI_BILLING: "cloud", [CLOUD_SWITCH[cloud]]: "1" };
  for (const [k, v] of Object.entries(answers)) {
    const t = String(v ?? "").trim();
    if (t) out[k] = t;
  }
  return out;
}

/** A cloud setting as setup shows it after writing it: a secret (auth.mjs's CLOUD_SECRETS) as set, never its value. */
export const shownSetting = (k, v) => `${k}=${CLOUD_SECRETS.includes(k) ? "…" : v}`;

/** The billing check that could not resolve how the engine is paid for (design, 2026-11-27). */
export const billingUnresolved = (prefix = invocationPrefix()) =>
  `Clearotron couldn’t determine how this engine is paid for. Run ${prefix}clearotron install to check its billing settings.`;

/** Whose bill a cloud billing mode charges, as doctor says it. */
export const cloudAccount = (cloud) =>
  cloud === "gateway" ? "the gateway at ANTHROPIC_BASE_URL" : (CLOUD_CHOICES.find((c) => c.id === cloud)?.account ?? `the ${cloud} account`);

/**
 * The engine section's billing line, as `{kind, text}` with `kind` one of ok, info, problem. `resolve` is the run's
 * own resolver; a test hands it one that throws.
 */
export function billingLine(eng, env, { resolve = resolveAuthMode } = {}) {
  let auth;
  try { auth = resolve({ engineName: eng, env }); }
  // A word that is not a billing mode is quoted by the run door, and a key pasted there by mistake is
  // that word: said by name here, as the order-time reason says it. Anything else the resolver threw is the
  // machine's own words, so the check fails in the product's (design, 2026-11-27).
  catch (e) { return { kind: "problem", text: e?.billingRefusal ? billingRefusalWords(String(e.message)) : billingUnresolved() }; }
  // THE MODE RESOLVED, so the line says it even when what it is charged against cannot be named.
  if (auth.mode === "unknown") return { kind: "info", text: `billing: no policy for ${eng} — this engine declares no sign-in modes` };
  if (auth.mode === "cloud") return { kind: "ok", text: `billing: cloud — charged per use ${auth.cloud === "gateway" ? "through" : "to"} ${cloudAccount(auth.cloud)}` };
  const keyName = ENGINE_BINARIES[eng]?.apiKeyEnv;
  return { kind: "ok", text: `billing: ${auth.mode}${auth.apiBilled ? (keyName ? ` — charged per token against ${keyName}` : "") : " — charged to the signed-in subscription, not per token"}` };
}

/** What a completed probe turn says served it, as the program reported; null when it named nothing. */
export const servedLine = (v) => (v?.served || v?.provider)
  ? `served by ${v.served ?? "a model the program did not name"}${v.provider ? `; the program names its provider "${v.provider}"` : ""}.`
  : null;
import { runRequiredNames, missingRequirements, billingRefusalWords, whatIsMissing, rowsToName, cannotSearchYet, REGISTER_ENV, ENGINE_ENV } from "../driver/run-requirements.mjs";   // the order-time gate's own question, asked here rather than restated
import { pinEnv, envFrom } from "../shared/env-aliases.mjs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";   // — one entry-point test, all spellings
// one synopsis reader for every verb that prints one.
import { usageBlock } from "../shared/usage-block.mjs";
import { registerKeysDir } from "../driver/register-keys.mjs";   // where organisations' own register keys are kept, for doctor to name
import { invoke } from "../shared/invocation.mjs";   // — name a command the reader can actually type
import { parseEnvFile } from "../shared/env-file-merge.mjs";   // — ONE KEY=value reader, taken from a leaf: the unit renderer re-exports this same function, and it is a COMMAND, so importing it from here would put a command in this binary's graph
import { mergeEnvFile } from "../shared/env-file-merge.mjs";   // — the one in-place line writer, for the web-research line setup carries into the units' file
import { unitEnvironment, unitValue, couldNotDetermine, environmentFilesOf } from "../driver/unit-environment.mjs";
import { readDropIns, dropInRoots as defaultDropInRoots } from "../driver/unit-drop-ins.mjs";   // a unit's drop-ins are part of it   // — F34: claim about the UNITS only from the units' own environment
import { DEPLOYMENT_BOXES } from "../shared/deployment-box.mjs";   // the allowlist, imported — never a second copy that drifts

/**
 * A file's text, or null when it is not there or cannot be read.
 *
 * null is "could not look", and every caller here must keep it distinct from "" — an unreadable unit
 * file that reads as an empty one is precisely how doctor came to report two faults that did not exist.
 */
function readIfPresent(path) {
  try { return readFileSync(path, "utf8"); } catch { return null; }
}

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
// A PACKAGED INSTALL IS NOT A CHECKOUT. doctor says which one it is talking to, and names only commands
// that run there: npm's scripts and a checkout's tree are not where a package's reader stands.
const PACKAGED = installRoute(REPO) === "packaged";
const THIS_TREE = PACKAGED ? "the installed package" : "this checkout";
// The example job, by the path it has in THIS install, so the printed command runs from any directory.
const EXAMPLE_JOB = join(REPO, "examples", "job.knockout.json");
const ENV_PATH = envLocalPath({ repoRoot: REPO });   // resolved, never composed: one resolver, so moving this file later is one line
// WHAT IS READ IS NOT ALWAYS WHERE THE NEXT WRITE GOES. An install configured before the move still
// has its file at the old path, and the loader still reads it — so every READ here asks
// the same resolver the loader asks, or this command reports "no configuration" over a file every other
// command is applying. Writes stay on ENV_PATH: a writer that followed the file backwards would keep an
// install in the directory npm replaces forever.
const READ_ENV_PATH = () => activeEnvPath({ repoRoot: REPO });

const argv = process.argv.slice(2);
const has = (n) => argv.includes(n);
const CHECK_ONLY = has("--check");
// THE ENGINE IS PROVEN BY A REAL TURN EVERY TIME (owner ruling, 2026-11-25). It was opt-in, and a production
// install whose sign-in had stopped renewing passed `doctor` for three weeks because its engine program still
// said it was signed in. `--probe-engine`, the flag that used to ask for the turn, is still accepted and changes
// nothing.
// issue 1871 — the same opt-in shape, for the credentials that had no proof at all. Never implied by
// a plain --check: this SPENDS, and on two of the register adapters the count IS a billable search.
const PROBE_PROVIDERS = has("--probe-providers");
// the same opt-in shape again, and this one WRITES: every registration it gets
// accepted CREATES an OAuth client on the operator's account. `doctor` promises in INSTALL.md that it
// writes nothing, and that promise is why a reader runs it on a production box without thinking. So
// this is never implied, it says what it is about to create before it creates it, and it reports what
// it left behind.
const PROBE_CONNECTOR = has("--probe-connector");

// ── output ───────────────────────────────────────────────────────────────────────────────────────────
// WEIGHT WHERE THE MEANING IS (ruling 2026-08-31). Every line here used to
// be the same weight, which is why the passphrase and the coverage reason both disappeared into their
// surroundings — two defects on that issue that are formatting defects wearing other clothes.
//
// APPLIED AT THE FOUR HELPERS, not at their call sites. Several hundred lines already say `ok(...)` and
// `warn(...)`, and each one has ALREADY made the judgement this needs — that it is a completed step, or
// a refusal, or an aside. Re-deciding that per call site would be several hundred chances to disagree
// with the marker already printed beside it; here the tick and its colour cannot come apart.
//
// `styleFor` is identity off a terminal, so none of this reaches a log or CI — see shared/tty-style.mjs
// for why that is the default rather than a special case.
const style = styleFor({ stream: process.stdout });
const say = (s = "") => console.log(s);
const ok = (s) => say(`  ${style.ok("✓")} ${s}`);
const info = (s) => say(`  ${style.dim("·")} ${style.dim(s)}`);
const warn = (s) => say(`  ${style.warn("!")} ${s}`);
const problems = [];
const problem = (s) => { problems.push(s); say(`  ${style.err("✗")} ${style.err(s)}`); };
// A THIRD STATE, because there were only two and the install that cannot run fell between them.
// `--check` separates an ABSENCE (a fresh machine: reported, exit 0) from a MISCONFIGURATION (something
// set wrongly: exit 1), and onboard-wizard.test.mjs holds that contract. But an absence that stops every
// search was reported with `warn` and then summarised as "Nothing wrong with what is configured" — the
// body honest, the verdict contradicting it. `blocking` prints as a warning and is counted by the
// VERDICT only: the exit status keeps the contract, and the closing line stops claiming nothing is
// wrong while something that stops the product stands above it.
const blockers = [];
const blocking = (s) => { blockers.push(s); say(`  ${style.warn("!")} ${s}`); };
// ── A FOURTH STATE, AND THE COMPOSITE EXIT CONTRACT IT COMPLETES ────────────────────────────────────
//
// `inertSetting` is for configuration the operator SET that the build does not read: a retired
// spelling left behind by an upgrade, and anything else of that shape. It needed
// its own state because neither existing one is honest about it.
//
//   `warn`     prints `!` and keeps rc 0 — but rc 0 is the exact reading that let thirteen ignored
//              settings sit on the production box through an upgrade, with doctor saying nothing was
//              wrong. The whole point of the issue is that rc must move.
//   `problem`  moves rc — but prints `✗` and is counted as a MISconfiguration. Nothing is misconfigured
//              here: the box is running correctly, on defaults, while the operator believes otherwise.
//              Calling that broken sends them looking for a fault that does not exist.
//
// So: prints `!` like the warning it is, counts toward rc like the problem it is.
//
// ── THE CONTRACT, STATED ONCE BECAUSE TWO ISSUES IN ONE BUNDLE BOTH CHANGE IT ───────────────────────
//
// rc 1 means: SOMETHING THE OPERATOR SET IS NOT DOING WHAT THEY THINK IT IS DOING.
//   · `problem`      — set wrongly. A credential present but unusable is this: the
//                      file exists, doctor called it enrolled, and the report then disclosed an outage
//                      that never happened.
//   · `inertSetting` — set, and not read at all.
// rc 0 means: nothing set is being ignored or misapplied. An ABSENCE stays rc 0 — a fresh machine is
// not a broken one, and `blocking` exists so an absence that stops the product is still said out loud.
//
// Written here rather than at either call site: 168 and 173 landed in one bundle, and two separate
// answers to "when does doctor exit non-zero" is how the next reader gets a contradiction instead of a
// contract.
const inert = [];
const inertSetting = (s) => { inert.push(s); say(`  ${style.warn("!")} ${s}`); };
// A FAILED CHECK SAYS WHAT FAILED, NOT WHAT THE MACHINE SAID (design, 2026-11-27). Doctor's output is user-facing even in
// the administrator's own terminal: a failed check names the file, setting or service and the next action, and never
// prints an exception's message, an error code or a program's own output. Nothing turns that text back on: the file,
// setting or service the line names is where a local diagnosis starts.
// A FILE THE PERSON MUST EDIT, AS THEY WOULD TYPE IT (design, 2026-11-27): under their home, from `~`; anywhere else, as
// it is, because they have to find it.
const shownPath = (p, home = homedir()) => {
  const r = p ? relative(home, p) : "";
  return r && !r.startsWith("..") && !isAbsolute(r) ? `~${sep}${r}` : p;
};
// EXPLANATORY PROSE, WRAPPED AT THE INDENT IT IS PRINTED AT ( — F17). Owner:
// "the formatting is still quite bad — line after line". The specific bug is the wrap: paragraphs were
// hand-broken at a fixed width and handed to the terminal, so on anything narrower than the author's
// window a sentence wraps to COLUMN 0 and loses the indent that was carrying the structure. The
// ✓/·/! lines never had this problem because they are one line each; the long paragraphs — the ones a
// reader most needs to follow — are exactly the ones that lost their shape.
//
// Takes the text as words, not as pre-broken lines, because a helper that re-wraps someone else's line
// breaks inherits their width. Callers pass sentences; this decides where they end.
const PROSE_INDENT = "  ";
/** The width to wrap to: the terminal's, capped so a very wide window does not produce unreadable
 *  measure, and floored so a very narrow one degrades rather than breaking every word. */
export const proseWidth = (columns = process.stdout.columns) =>
  Math.max(40, Math.min(96, Number(columns) || 80)) - PROSE_INDENT.length;

/** Pure, and exported for that reason: the wrapping is the thing under test, and driving it through a
 *  pty to read it back would test the terminal as much as the code. Returns lines WITHOUT the indent so
 *  the caller owns placement — a helper that both wraps and indents cannot be asked "how wide is this". */
export function wrapProse(text, width) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const w = Math.max(1, Number(width) || proseWidth());
  const out = [];
  let line = "";
  for (const word of words) {
    if (line && line.length + 1 + word.length > w) { out.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}
const prose = (...parts) => { for (const l of wrapProse(parts.join(" "), proseWidth())) say(`${PROSE_INDENT}${l}`); };

/**
 * The .env body: what setup collected, plus every key already in the file that setup does not manage.
 *
 * — F12. This composed the file from `candidate` alone and renamed over the
 * target, so running `install` AFTER `start` DELETED the three values start had written —
 * PORTAL_SECRET, PORTAL_LOCAL_USER and TRADEMARK_MCP_TOKEN_SECRET. The next start re-minted
 * PORTAL_SECRET to a different value, and every signed-in session was invalidated with nothing said
 * anywhere: no error, no warning, just everyone logged out and no reason on the screen.
 *
 * INSTALL.md states the rule for the other direction already — start "appends, never rewrites: that
 * file also holds the credentials `npx clearotron install` collected". It binds both writers or it
 * binds neither, and only one of them was obeying it.
 *
 * A .env.bak was taken, which is why nothing was lost forever — but a backup is a thing a reader has to
 * know to look for, and the failure gives them no reason to look.
 *
 * Pure and exported so the carry can be asserted directly: the defect is what the FILE ends up holding,
 * and driving a wizard through a pty to read a file back tests the pty as much as the rule.
 *
 * @param {Record<string,string>} candidate what setup collected — always wins
 * @param {Record<string,string>} existing  the file as it stands
 * @param {{ packaged?: boolean }} [how]     whether this is a package install, for the header's command
 */
/**
 * ── IS THE PORTAL BUNDLE THE ONE ITS SOURCES WOULD BUILD? — ─────────────────
 *
 * `git pull` CANNOT UPDATE `portal-ui/dist` ON THE PUBLIC TREE, because the cut withholds it: the
 * bundle is untracked there and must be built by hand. So a pull that changes `portal-ui/src` leaves
 * the built bundle behind, the portal serves the old UI, and every surface says it is fine —
 * `/portal/health` has exactly two states for `ui`, present and absent, and there is no third for
 * present-and-older-than-its-sources. The operator ran the documented upgrade, it exited 0, nothing
 * warned, and the screen they serve is from before it.
 *
 * ✕ mtimes ARE NOT SAFE EVERYWHERE, WHICH IS WHY THIS DISCRIMINATES THE ROUTE FIRST. The issue proposes
 * "two mtimes and the product already knows both paths", and that is right on exactly one of the three
 * routes. Measured on this tree, all three states are distinguishable and only one of them is
 * comparable:
 *
 *   src ABSENT              the tarball. `package.json`'s `files` ships `portal-ui/dist/` and NOT
 *                           `portal-ui/src`, so there is nothing to compare against — and npm normalises
 *                           mtimes when it extracts, so comparing anyway would report a false stale on a
 *                           correct install. Nothing is claimed here on purpose.
 *   dist TRACKED, AND THE GATE IS IN THIS TREE   `portal-ui/dist` is committed and CI
 *                           rebuilds it and fails on any byte of difference, so freshness is already
 *                           enforced by a stronger check than a timestamp. And git does not preserve
 *                           mtimes: a checkout stamps whatever it wrote with the time it wrote it, so a
 *                           branch switch that touches one src file makes it "newer" than a dist that is
 *                           byte-perfect. Comparing here would be noise over a guarantee.
 *   dist TRACKED, NO GATE   ✕ AND THIS ROW IS WHY TRACKED-NESS IS NOT THE TEST. An earlier cut of this
 *                           read "tracked" as "guaranteed" and said so to the reader. Measured on the
 *                           exported tree: `.gitignore` ships a comment saying dist is committed on
 *                           purpose and does NOT ignore it, the cut withholds dist itself, and there is
 *                           no `.github/workflows` at all. So a public reader who builds the bundle and
 *                           runs `git add -A` — the ordinary thing — makes it tracked, and this cell
 *                           would have told them CI was checking it against its sources when nothing
 *                           was. That is worse than the silence this issue was opened about: it is the
 *                           same staleness, now with a tick over it. The guarantee comes from THE GATE,
 *                           so the gate is what is measured, by its own refusal text rather than by the
 *                           presence of a file that might be somebody else's workflow.
 *   NOT A GIT CHECKOUT      an extracted archive or a copied tree. `git pull` is the whole mechanism of
 *                           this defect and there is none here, so nothing can have gone stale by it —
 *                           and with no git there is no way to tell a copied dist from a built one.
 *                           Found by building the fixture: a hermetic root symlinks the real tree's
 *                           portal-ui and has no `.git`, so the comparison ran against a checkout whose
 *                           mtimes are all its checkout time in arbitrary order, and the arm would have
 *                           flipped verdict between runs. The flake was the measurement telling us the
 *                           comparison did not belong there.
 *   dist UNTRACKED IN A CHECKOUT, src present   the public source route, and the one this issue is
 *                           about. git never writes an untracked file, so dist's mtime really is when
 *                           it was built, and src's really is when the pull wrote it. Both are local
 *                           wall-clock events and the comparison means what it says.
 *
 * ✕ AND THE FIX IS NOT A HASH BAKED INTO THE BUNDLE. `shared/product-identity.mjs` states why in its own
 * words — a build-time define is circular against a committed dist, "and the tempting fix at that point
 * is to weaken the freshness check, which is worse than having no About page." Everything below is
 * outside the bundle.
 *
 * PURE. The three routes are drivable without building a portal.
 *
 * @returns {"no-sources"|"unbuilt"|"unversioned"|"guarded"|"tracked-unguarded"|"unmeasured"|"current"|"stale"}
 */
// `bundleFreshness` and its three readers moved to `shared/bundle-freshness.mjs` when `/portal/health`
// became a second caller: health answered `ui: "built", ok: true` over a tree this
// command refuses at rc 1, because the two surfaces each had their own idea of what a usable bundle is.
// One definition, both readers, so they cannot disagree again.

/**
 * The five directories the wizard creates for the data plane, relative to the base it asks for.
 * One list, so the check below and step 7 that creates them cannot drift about what a wizard run leaves.
 */
export const DATA_DIRS = Object.freeze({
  CLEAROTRON_REPORTS_DIR: "pool", CLEAROTRON_WORK_DIR: "workspace", CLEAROTRON_QUEUE_DIR: "queue",
  CLEAROTRON_OUTBOX_DIR: "outbox", CLEAROTRON_RUN_LOCK_DIR: "locks",
});

/**
 * ── DID AN UPGRADE EAT THE CONFIGURATION? — ─────────────────────────────────
 *
 * A MISSING `.env` USED TO BE ONE STATE AND IT IS TWO. On a fresh machine it means "not set up yet",
 * which is a fine thing to be and doctor says so at rc 0. On a PACKAGED install it also means something
 * else entirely: the wizard ran, wrote `.env` into `<project>/node_modules/clearotron`, and a later
 * `npm install` replaced that tree the way npm is entitled to — so a working install became an
 * unconfigured one during a documented upgrade that exited 0 and warned about nothing. The operator's
 * reports, workspaces and queues are all still there. Only the file naming them is gone, and the two
 * states print the same line.
 *
 * THE EXIT CONTRACT IS WHY THIS NEEDED A DISCRIMINATOR RATHER THAN A LOUDER MESSAGE. `--check`
 * separates an ABSENCE (reported, rc 0) from a MISCONFIGURATION (rc 1) — see the arm of that name in
 * driver/test/onboard-wizard.test.mjs. Making every missing `.env` rc 1 would fail a fresh machine for
 * being fresh, which is the contract's whole subject. What is reported here is not an absence: the
 * install is HALF present, and half an install is a misconfiguration by any reading. So this is
 * `problem()` and rc 1, deliberately, and the neighbouring stale-shim branch is the precedent.
 *
 * THE EVIDENCE IS THE DATA DIRECTORIES, and all five of them. The wizard creates them together in one
 * loop, so the full set is the signature of a completed run; any one of them alone could be somebody's
 * unrelated `~/trademark/pool`. A developer's checkout is excluded twice over — by the packaged test,
 * and because a source tree is not what `npm install` replaces.
 *
 * KNOWN LIMIT, STATED RATHER THAN HIDDEN: an operator who gave the wizard a base directory that is not
 * the default is not detected, because with `.env` gone there is nothing left that names their choice.
 * They get the old absence line. That is a miss, never a false alarm, and closing it means reading the
 * rendered systemd units — a bigger change than this issue asked for.
 *
 * PURE, every input injected, so both halves of the discriminator are drivable without a global install.
 */
export function configurationLostToUpgrade({
  envPath, installDir, env = process.env, home = homedir(), exists = existsSync,
} = {}) {
  if (exists(envPath)) return null;
  // Not packaged — a git checkout is not a tree npm replaces, and `standFrom` returns it unchanged.
  if (standFrom(installDir) === installDir) return null;
  // The ENVIRONMENT STILL CARRYING THE CONFIGURATION IS NOT THIS FAULT. A shell or a service file that
  // sets these is a configured install with no `.env`, which is a supported shape and says nothing about
  // an upgrade. Only when nothing else supplies them is the missing file the reason the install is down.
  if (Object.keys(DATA_DIRS).some((k) => String(env?.[k] ?? "").trim())) return null;
  const base = join(home, "trademark");
  const dirs = Object.values(DATA_DIRS).map((sub) => join(base, sub));
  return dirs.every((d) => exists(d)) ? { base, dirs, installDir } : null;
}

/**
 * Why setup keeps a reader's configuration outside the program's own files, said for how the program was
 * installed. A checkout takes updates with `git pull`; a package has no git, and an update replaces it whole.
 */
export const configOutsideWhy = (packaged) => (packaged
  ? "Your customers and any instructions you override live here, outside the installed package, so an "
    + "update can replace the package without touching them."
  : "Your customers and any instructions you override live here, outside the checkout — which is what "
    + "lets you take updates with `git pull` instead of merging into files you never meant to own.");
/** What setup says when the folder a reader named sits inside the program's own files, said the same way. */
export const configInsideRefusal = (packaged, path, repo) => (packaged
  ? [`${path} is INSIDE the installed package (${repo}).`,
    "An update replaces the package and everything in it. Choose a path outside the installed package."]
  : [`${path} is INSIDE the checkout (${repo}).`,
    "Everything you write there becomes a local modification to our files: `git pull` conflicts,",
    "and `git status` that is never clean. Choose a path outside the checkout."]);
/**
 * What setup says about custom instructions in the configuration step, for the configuration folder `cfg`:
 * none are set, and how to add one later. Setup writes no CLEAROTRON_INSTRUCTIONS_DIR; the reason is beside
 * the line that prints this.
 */
export const customInstructionsNone = (cfg) => "Custom instructions: none, so CLEAROTRON_INSTRUCTIONS_DIR stays unset "
  + "and the product's own instruction files are used. To override one later, put your copy in "
  + `${join(cfg, "skills")}, commit it in ${cfg}, and set CLEAROTRON_INSTRUCTIONS_DIR to that folder. `
  + "A run cannot identify an uncommitted folder, and says so rather than guessing.";
/** What setup says about the configuration folder it leaves empty: an empty one is a working install. */
export const EMPTY_CONFIG_FOLDER = "Left empty, and an empty folder is a working install: searches use the "
  + "product's own instruction files and its Generic defaults, each until you add your own. Your own customers "
  + "are added here; the demo's sample customers never appear among them.";
/** The line setup prints once it has created the configuration folder `cfg` and the folder beneath it. */
export const configFoldersMade = (cfg) => `configuration directories created under ${cfg} (empty: the product's `
  + "own instruction files and its Generic defaults apply, each until you add your own)";
/** What setup says at its last check when no register is chosen: what it skips, what follows, and what to do. */
export const REGISTER_CHECK_SKIPPED =
  "Skipping the register credential check: no register is chosen. Every search refuses until one is set. Re-run setup when you have a credential.";
/** What setup says when the register's credentials pass that check: the register, and the settings it checked. */
export const registerCheckPassed = (register, settings) =>
  `the register credential check passed for "${register}" — checked ${settings}`;
/** What it says instead when the settings are present but the index they name is not built yet: doctor's own
 *  clause, so setup's tick and the warning above it agree that nothing was proved. */
export const registerCheckPresenceOnly = (settings) =>
  `${settings} present — presence only; add --probe-providers to prove it retrieves`;

export function composeEnvBody(candidate, existing = {}, { packaged = PACKAGED } = {}) {
  // Setup's own answers win: the reader just typed them, and this run is the newer statement.
  const carried = Object.entries(existing).filter(([k]) => !(k in candidate));
  return [
    // NAMED FOR HOW THE PROGRAM WAS INSTALLED: a package has no npm scripts. And no .gitignore is claimed,
    // because the file is written to the reader's own settings folder (envLocalPath), outside the program.
    `# Written by \`${packaged ? "clearotron install" : "npm run setup"}\`. Environment variables always win over this file.`,
    "# It holds credentials: keep it at mode 600, and out of git.",
    "",
    // — VALIDATE under the names the engine reads, WRITE the names an installer should now see.
    // Without this a fresh `npm run setup` emits a .env full of deprecated spellings and the very next
    // run warns about the file the wizard just wrote. Safe as a straight key map because `candidate`
    // never holds both halves of a collapsed pair: the engine section probes ONE engine and records
    // only that engine's binary variable.
    ...Object.entries(candidate).map(([k, v]) => `${k}=${v}`),
    ...(carried.length ? [
      "",
      "# Kept from the existing file. Setup did not collect these and does not manage them —",
      "# `clearotron start` writes its own secrets here, and rewriting the file without them",
      "# signs every logged-in user out with no error anywhere.",
      ...carried.map(([k, v]) => `${k}=${v}`),
    ] : []),
    "",
  ].join("\n");
}

/** A stage of setup, so a reader knows where they are and how much is left. */
const section = (title) => say(`\n${style.head(title)}`);

// ── credential registry ──────────────────────────────────────────────────────────────────────────────
// The register providers, in the order the wizard offers them: free first, because that is the tier the
// reader can actually reach today. `credentials` is what preflightCredentials will demand.
// item 11 — Signa had NO signup array while EUIPO had a five-step walkthrough, so a reader who
// picked the recommended provider was asked for a key with no hint where to get one. Two steps is the
// whole of it, and that it is self-serve is the reason ADR-0001 recommends it.
// — F16. This said "the vendor's site" and never named it, for the register the
// product RECOMMENDS. The owner picked it and had to go looking: "I should not have to google for signa
// and find it (and they are hard to find)." The product knew the domain the whole time — it is in the
// architecture docs and in the adapter's own source — just not in either place the person being asked
// for a key would look. EUIPO's array opens with its URL and is the shape this now matches.
// — WHAT THE FREE US REGISTER ACTUALLY COSTS, in the place a newcomer meets it.
//
// This said "on the order of a gigabyte, and it takes a while". Telling an adopter the steady-state
// size and calling the rest "a while" is the number that makes the decision look small: the one-off
// cost lands on their hardware and their bandwidth, and it is the thing they need before they start,
// not after.
//
// — the figures moved, because a build was finally run to the end and read. The download is what
// it always was; the ingest is slower than the early sample suggested and the finished index is far
// LARGER than the "gigabyte" this file was written to correct. Every one of them now comes from
// shared/uspto-index-size.mjs, which is also what INSTALL.md is tested against, so this list cannot
// drift from the document again.
//
// The EU half needs none of it, and that is said first — the free tier is reachable today without this.

// item 1 — THE DOWNLOAD IS NOW SOMETHING THE WIZARD CAN START, SO CONSENT IS NOW REAL.
//
// Item 2 put the honest numbers in front of the reader. It did not create a gate, because the wizard
// had nothing to gate: it printed `npm run sync:uspto` and walked away, and a consent prompt in front of
// a command someone runs later is theatre. This is the missing half — the wizard offers to start the
// build, in the background, and therefore has to ask properly.
//
// "Properly" is doing the work here, and it is the whole of the requirement: *never start the download
// without an explicit yes that names the download size.* The ordinary `confirm()` takes Enter as the
// default, which is right for every other question in this file and wrong for this one — an adopter
// tapping through the wizard would start a 41.5 GB pull and a nine-hour build having read nothing. So
// this path has its own affirmative, it defaults to NO, and Enter is not an answer to it.
//
// moved the figures out of this file. They are one measured build's, they are what INSTALL.md is
// tested against, and the size the prompt names is now the same object as the size the document
// promises rather than a copy of it.

/**
 * What the wizard should do about a USPTO index path that is not there yet.
 *
 * Pure, so the decision can be driven without a terminal. `freeBytes: null` means the check could not
 * run — which is NOT a pass. An unmeasurable disk is reported and the offer still stands, because the
 * sync script runs the same check for real before it downloads a byte; what must never happen is this
 * function reporting "room is fine" over a number nobody read.
 */
export function usptoSyncPlan({ dbPath, exists, freeBytes }) {
  if (!dbPath) return { offer: false, reason: "no index path was given, so there is nothing to build" };
  if (exists) return { offer: false, reason: "the index already exists" };
  //: this charged the whole download again (`+ 4`), on the assumption that a byte of archive
  // becomes a byte of index. A finished build says it becomes 0.24 of one, so the wizard was quoting
  // 46 GB at a reader whose build needs 17 — and the sync script, which owns the real refusal, now
  // computes from the same place this does rather than from a second guess that drifted.
  const needGB = usptoProvisionGB();
  const freeGB = typeof freeBytes === "number" ? freeBytes / 1e9 : null;
  return {
    offer: true,
    reason: "the index does not exist yet",
    downloadGB: USPTO_ARCHIVE_GB,
    hours: usptoBuildHours(),
    needGB,
    freeGB,
    // Short of room is not a refusal here — the sync script owns that call and measures it against the
    // real pending file list. This is a warning the reader gets BEFORE committing six hours to it.
    roomWarning: freeGB === null
      ? "free space could not be measured here — the build checks it properly before downloading anything"
      : (freeGB < needGB
        ? `only ${freeGB.toFixed(1)} GB free where the index would live; this wants about ${needGB} GB `
          + `while the archives and the index coexist. The build refuses rather than leaving a partial index.`
        : null),
  };
}

/** The exact consent question. Split out so a test can assert the number is IN it — a prompt that has
 *  drifted away from naming the download is the failure this whole item exists to prevent. */
export function usptoConsentPrompt(plan) {
  return `Start it now? This downloads about ${plan.downloadGB} GB and builds for roughly `
    + `${plan.hours} hours in the background. Type "yes" to start`;
}

/**
 * Whether a register's setting is asked with its answer masked. Every credential is; the local US index's
 * path is not. It is a place on this machine, and masking it hid nothing: setup confirmed it as
 * "received — N characters" and printed it on the next line anyway. A yes/no before it does not take a
 * pasted path as the answer either, which would say a key was received.
 */
export const askedMasked = (spec, key) => key !== spec?.uspToLocalKey;

/** Only an explicit affirmative. Empty input is NOT consent, and neither is "y". */
export const isExplicitYes = (answer) => String(answer ?? "").trim().toLowerCase() === "yes";

/**
 * The argv and spawn options for the background build. Returned rather than executed so the shape can
 * be asserted: detached, its own session, output to a log, and the parent not waiting on it.
 */
export function backgroundSyncSpec({ repo, dbPath, logFd, apiKey = null }) {
  return {
    command: process.execPath,
    args: [join(repo, "bin", "uspto-sync.mjs"), "--db", dbPath],
    // The download key setup was just given reaches the build, which runs before any .env is written.
    options: { cwd: repo, detached: true, stdio: ["ignore", logFd, logFd], ...(apiKey ? { env: { ...process.env, USPTO_API_KEY: apiKey } } : {}) },
  };
}

/** The question setup asks for the US index's download key, before it offers to build the index. */
export const usptoApiKeyQuestion = (prefix = invocationPrefix()) => "USPTO_API_KEY — free from the USPTO; getting one needs an ID.me identity check. "
  + `The US index can't be downloaded without it. Press Enter to skip and build it later with \`${prefix}clearotron sync\`.`;

/**
 * Offer to build the US index now, in the background, and take a real yes for it.
 *
 * The wizard's own printers and prompt are passed IN rather than closed over. That is not ceremony: the
 * decision half above is pure and testable, and without this seam the half that actually spawns a
 * six-hour job would be reachable only through a terminal — so the branch that matters (a reader who
 * pressed Enter, and a build that must therefore NOT be running) would be asserted nowhere.
 *
 * `deps.spawn` and `deps.statfs` are injectable for the same reason. Defaults are the real ones.
 */
export async function offerUsptoSync(dbPath, io, deps = {}) {
  // `euHalf` false on a register with no EU half, which then hears nothing about the EU register.
  const { ask, say = () => {}, ok = () => {}, info = () => {}, warn = () => {}, problem = () => {}, euHalf = true, apiKey = null } = io;
  // NO DOWNLOAD KEY, NO OFFER. The build downloads with USPTO_API_KEY: the key setup was given, or else the
  // one it finds itself, in the environment it inherits or the settings file it reads as a CLI entry. With
  // none, a yes started a build that stopped at its first listing while the wizard said it was building.
  // The key question just before this told the reader how to build the index later, so nothing more is said.
  const env = deps.env ?? { ...readEnvFile(ENV_PATH), ...process.env };
  if (!present(apiKey) && !present(env.USPTO_API_KEY)) return { started: false, reason: "no download key" };
  let freeBytes = null;
  try {
    const statfs = deps.statfs ?? (await import("node:fs/promises")).statfs;
    const fsInfo = await statfs(dirname(resolve(dbPath)));
    freeBytes = fsInfo.bavail * fsInfo.bsize;
  } catch { /* an unmeasurable disk is reported by the plan, never read as room */ }

  const plan = usptoSyncPlan({ dbPath, exists: existsSync(dbPath), freeBytes });
  if (!plan.offer) return { started: false, reason: plan.reason };

  say("");
  if (euHalf) info("The EU register works as soon as setup finishes — none of this blocks it.");
  info(`The US half needs the index built first: about ${plan.downloadGB} GB downloaded and roughly `
    + `${plan.hours} hours of ingest, once.`);
  if (plan.roomWarning) warn(plan.roomWarning);
  info("It is resumable — an interrupted build picks up where it stopped.");

  const answer = await ask(`  ${usptoConsentPrompt(plan)}: `);
  if (!isExplicitYes(answer)) {
    info(`Not started. Build it whenever you like with:  ${invocationPrefix()}clearotron sync --db ${dbPath}`);
    return { started: false, reason: "declined" };
  }

  const logPath = join(dirname(resolve(dbPath)), "uspto-sync.log");
  try {
    mkdirSync(dirname(resolve(dbPath)), { recursive: true });
    const openFile = deps.openSync ?? (await import("node:fs")).openSync;
    const spawnFn = deps.spawn ?? (await import("node:child_process")).spawn;
    const fd = openFile(logPath, "a");
    const spec = backgroundSyncSpec({ repo: REPO, dbPath, logFd: fd, apiKey });
    const child = spawnFn(spec.command, spec.args, spec.options);
    // Detach for real: without unref() the wizard's own exit waits on a six-hour build.
    child.unref();
    ok(`Building in the background (pid ${child.pid}).`);
    info(`Progress:  tail -f ${logPath}`);
    info("It reports each file as it downloads and ingests, and prints the disk it needs before it starts.");
    info("If it refuses on disk, nothing has been downloaded — point --db somewhere with room and re-run.");
    info(euHalf ? "Until it finishes, US coverage is DISCLOSED as a deferred gap. The EU half is unaffected."
      : "Until it finishes, US coverage is DISCLOSED as a deferred gap.");
    return { started: true, pid: child.pid, logPath };
  } catch (e) {
    // A failed spawn is a finding, not a silent skip: the reader has just said yes to a six-hour build
    // and must not be left believing one is running.
    problem(`could not start the build: ${e.message}`);
    info(`Start it by hand with:  ${invocationPrefix()}clearotron sync --db ${dbPath}`);
    return { started: false, reason: "spawn-failed", error: e.message };
  }
}

// item 11 — ADR-0001's ladder, in the order that decision rules: recommended, then free, then
// sales-gated. It used to open with the free tier, and a test asserted that it must — an assertion that
// argued a case the ADR had already answered. The reasoning is in ADR-0001 and in providers/README.md,
// which is the canonical statement; this list carries no competing recommendation of its own.
// ── THE REGISTER SELECTION TABLE MOVED TO `shared/register-selection.mjs` ───────────────────────────
//
// Re-exported here under the name every existing reader uses — this file's own call sites read
// `PROVIDERS`, and so does the run-requirements arm. It moved because the runner's intake wall and the
// intake doors need it and neither is a CLI: a static import from `driver/` into this file closes the
// load-time cycle that makes `clearotron doctor` exit 13 after printing most of a report. The vendor
// sign-up steps travelled with it — they are facts about the register, and this wizard is one reader of
// them rather than their owner. That module's header carries the reasoning.
export { PROVIDERS } from "../shared/register-selection.mjs";
import { PROVIDERS } from "../shared/register-selection.mjs";
import { SETUP_NO_NATIVE_SEARCH, SETUP_RESEARCH_NO_OWN, SETUP_RESEARCH_OWN, SETUP_RESEARCH_QUESTION, SETUP_RESEARCH_ROUTES, WEB_RESEARCH_ADMIN_SENTENCE, WEB_RESEARCH_SERVICES, WEB_RESEARCH_SETTING } from "../driver/web-research-names.mjs";   // — who runs a search's web research, the owner's words for none, and setup's step
import { settingIn, withWebResearchFromFiles } from "../driver/web-research-files.mjs";   // — the worker's own reader of a saved web-research choice
import { webResearchCapability } from "../driver/web-research-install.mjs";   // — whether the chosen AI's route carries a web search of its own

// Every credential this wizard may find lying around, so ambient detection knows what it is looking at.
// EXPORTED since: it is also the answer to "which credential names does this product
// own", which a gatherer filtering a production name list has to know. Derived from the provider specs
// rather than typed, so a new provider joins both answers at once.
export const AMBIENT_KEYS = [
  ...PROVIDERS.flatMap((p) => [...p.credentials, ...(p.optionalCredentials ?? [])]),
  // No case-law entry: ADR-0003 rules that setup is an OAuth flow, not a variable, so there is no token
  // for the wizard to find lying around. Offering to adopt one taught a new install to set something
  // that configures nothing.
  "PERPLEXITY_API_KEY", "SERPAPI_API_KEY",
  // The US index's download key, asked before the index build is offered.
  "USPTO_API_KEY",
];

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────────
const present = (v) => typeof v === "string" && v.trim() !== "";

/**
 * Ask who signs in, and what their organisation is called.
 *
 * ── THE ADDRESS IS NOT ASKED (ruling, 2026-09-10) ──────────────────────────────────────────────────
 *
 * It was, for a while. `clearotron start` took an address from `--user`, from `PORTAL_LOCAL_USER`, or
 * from the local account as `<account>@localhost`, and an outside install reached a state nobody chose
 * that way: an assistant filled a documentation address into the environment file on the operator's
 * behalf. On a local install the question buys nothing the local-account form does not give, so it is
 * gone: the address is `<account>@localhost`, used without a question and shown once, in the summary's
 * "signs in as" line. Anyone behind a login system changes it in the grants file.
 *
 * AN ADDRESS THE SETTINGS FILE ALREADY HOLDS IS KEPT. A re-run of setup must not sign out the person an
 * earlier run enrolled: their passphrase and their grants entry are both keyed on that address.
 *
 * WHAT IT NO LONGER DECIDES. The part after its `@` used to decide who was an administrator: everyone at
 * that domain was staff. That rule is deleted, with the question about granting the domain and the
 * setting it wrote. The address is the first person on the install — Run, Manage, access to everything —
 * written as their own entry in the grants file by `clearotron start` (`installerGrants`), and it admits
 * nobody else whatever its domain.
 *
 * THE TWO REFUSALS ABOUT THE ADDRESS ITSELF are `clearotron start`'s (shared/staff-domain.mjs): not a
 * single email address, and a public or reserved domain. The wizard no longer takes an address to refuse.
 *
 * THE ORGANISATION'S NAME, the one question this step asks, and required. It is the organisation the install
 * starts with and the label the portal shows for it; `clearotron start` files it in the grants file the
 * first time that file holds none, and it is renamed there. WRITTEN QUOTED, because the loader reads
 * `.env` with Node's `parseEnv`, which ends an unquoted value at `#` and trims it — measured: "Café #1
 * Sàrl" written bare comes back "Café". Quoted it survives whole, except a double quote, which ends the
 * value, so a name holding one is sent back.
 *
 * THE ADDRESS IS THE LOCAL ACCOUNT AND NOTHING ELSE — not the git author, not the hostname, not a shell
 * variable: the one source that cannot name a second person.
 *
 * `io` IS INJECTED for the reason `offerUsptoSync`'s is: the branches that matter are the answers that
 * must be sent back, and closed over a terminal they are asserted nowhere. Returns the `.env` keys to
 * write and nothing else.
 */
export async function askSignIn(io, { localAccount = "user", existing = null } = {}) {
  const { askValue, ok = () => {}, problem = () => {} } = io;
  // Returned rather than left to the writer to carry, so the address in force is written whichever file
  // it was read from.
  const address = String(existing ?? "").trim() || `${localAccount}@localhost`;
  for (;;) {
    const name = String(await askValue("Your organisation's name:") ?? "").trim();
    if (!name) {
      problem("A name is needed here: it is the organisation this install starts with. It can be renamed later.");
      continue;
    }
    if (name.includes('"')) {
      problem(`${name} holds a double quote, and the settings file cannot keep one — it ends the value. Leave it out.`);
      continue;
    }
    ok(`${name} — your organisation. \`clearotron start\` files it in the grants file, where it can be renamed.`);
    return { PORTAL_LOCAL_USER: address, CLEAROTRON_ORGANISATION_NAME: `"${name}"` };
  }
}

/**
 * Doctor's line for each AI program setup installed, for a machine where no AI is chosen: a reader who declined
 * setup's trial turn has a program and no AI, and the guides say doctor prints its path (measured in a stranger
 * walk of a beta, 2026-11-10: it printed none). Claude's program signs in by being run; Codex's by its `login`.
 * `resolve` is driver.config.mjs's resolveEngineProgram, a parameter so the lines can be driven. PURE given it.
 */
export function installedProgramLines(env = process.env, { resolve: find = resolveEngineProgram } = {}) {
  const lines = [];
  for (const [id, eng] of Object.entries(ENGINE_BINARIES)) {
    const r = find(id, { env });
    if (r?.source !== "installed" || !r.resolved) continue;
    const own = /^run `[^`]+`$/.test(String(eng.signIn ?? ""));
    const signIn = own
      ? `R${namingProgram(eng.signIn, eng, { source: "installed", path: r.resolved }).slice(1)} once in a terminal to sign in.`
      : "Run it once in a terminal to sign in.";
    lines.push(`${eng.product}'s program, installed by setup: ${r.resolved}. ${signIn}`);
  }
  return lines;
}

/**
 * An engine binary, resolved the way the engine resolves it — and the trap that resolution carries.
 *
 * Was `resolveClaudeBin`. The body never had anything claude-specific in it; the NAME was the last place
 * this file still assumed one engine, and a name that lies is how the second adapter stayed invisible.
 */
export function resolveEngineBin(bin, { env = process.env, wsl = null, onWindowsDrive = null, engine = null, enginesDir = undefined,
  platform = process.platform } = {}) {
  // A VIEW OVER THE DRIVER'S ONE RESOLVER (driver.config.mjs resolveEngineProgram), which every other
  // reader asks too: the run door, the inventory the portal reads, and both adapters. This used to be a
  // second PATH walk of its own, and it was the only one that knew to pass over a Windows copy under WSL;
  // that skip now lives in the one resolver, so the run door and this command cannot disagree about it.
  //
  // `bin` is the candidate the wizard wants checked, a path or a bare name, and it is asked under the
  // engine's own setting, so "the setting names this" and "this is what the engine would find" are one
  // question. The engine's fallback word is the default, so `claude` asks PATH and then the copy
  // Clearotron installed. `wsl` and `onWindowsDrive` stay injectable: /mnt/c cannot be created on a
  // Linux runner without root, so an arm that could only supply a PATH could never drive the skip.
  const id = engine ?? Object.keys(ENGINE_BINARIES).find((k) => ENGINE_BINARIES[k].fallback === bin) ?? DEFAULT_ENGINE_ID;
  const spec = ENGINE_BINARIES[id];
  const r = resolveEngineProgram(id, { env: { ...env, [spec.env]: bin }, wsl, onWindowsDrive, enginesDir, platform });
  const found = { source: r.source, version: r.version, rejected: r.rejected, skipped: r.skipped, windowsShim: r.windowsShim };
  // A RELATIVE path is the trap for both adapters: stage subprocesses run with cwd set to the RUN
  // DIRECTORY (driver/engine/common.mjs resolveSpawnCwd), so it resolves against a directory that did not
  // exist at setup time. Reported with its absolute form from here, which is what the wizard then uses.
  if (r.relative) { const abs = resolve(bin); return { path: abs, executable: isExec(abs), relative: true, ...found }; }
  // A PATH SOMEBODY TYPED IS NOT OVERRULED, only reported: the resolver never falls through from it.
  if (!r.resolved && r.explicit && hasSep(bin, platform)) return { path: resolve(bin), executable: false, relative: false, ...found };
  return { path: r.resolved, executable: Boolean(r.resolved), relative: false, ...found };
}

/** A path on a Windows drive as WSL mounts it: the driver's one definition. */
export { ON_A_WINDOWS_DRIVE };

/**
 * An engine instruction rewritten to name the copy Clearotron installed, which is not on PATH. One copy of
 * it, in engine/probe.mjs, because the probe's sign-in advice names that copy too; re-exported here.
 */
export { namingProgram };

/**
 * A failed proof turn's first line, as setup prints it: the probe's verdict with the AI named the way setup's
 * own questions name it (`product`: "Claude" or "Codex"), not by its setting's value, `anthropic-agent` or
 * `openai-agent`. Only that word changes, whichever way the turn failed. The probe keeps its own words for
 * `doctor --probe-engine` and for a run's check before it starts, which both report the setting. PURE.
 */
export function proofFailureLine(v, product) {
  const id = String(v?.engine ?? "");
  const headline = String(v?.headline ?? "");
  return probeFailureText({ ...v, headline: id && product ? headline.replace(id, () => product) : headline });
}

/**
 * What setup says after a failed proof turn about the step it cannot take for the reader, by how the turn
 * is paid for (`billing`, the billing word). On a subscription that is the sign-in, naming the copy that runs,
 * and the route for a machine with no browser; `captureToken` says whether that route's token is offered for
 * pasting. Under an API key or a cloud account there is nothing to sign in to, and the verdict above names
 * what to check, so it says how to change what the turn ran on instead. A sign-in the subscription uses
 * would not be used under either, so no token is offered there.
 */
export function signInHandOff(eng, bin, billing, { turnRan = true } = {}) {
  if (billing === "cloud") return { lines: ["if you fixed the cloud's sign-in on this machine, answer yes below; to change the answers "
    + "above, answer no and pick the engine again."], captureToken: false };
  if (billing === "api-key") return { lines: ["to give a different key, answer no below and pick the engine again."], captureToken: false };
  // SETUP IS STILL WAITING IN THIS TERMINAL, so the commands are run in a second one. Said of the commands,
  // not as "sign in": these lines follow every failed turn, a spent quota as much as a sign-out. And the yes
  // it asks for is the retry's, named. On Claude a token question follows the retry, and it wants a no after a
  // browser sign-in.
  // AFTER A DECLINE NO TURN HAS RUN, so the question is the turn "now", not "again" (measured in a stranger walk of a
  // beta, 2026-11-10: the reader was asked to run again a turn they had just declined).
  const lines = ["setup waits in this terminal, so run the commands below in a second one:",
    `if it is signed out: ${namingProgram(eng.signIn, eng, bin)}, then answer yes to "${turnRan ? "Run the turn again" : "Run the turn now"}".`];
  // Codex's headless sign-in runs HERE, so it names the copy that runs here. Claude's token can be made on
  // any machine, so its command keeps the bare word, and this machine's copy is named beside it.
  if (eng.headless) {
    lines.push(`on a machine you cannot complete a sign-in on: run \`${eng.headless.tokenEnv ? eng.headless.cmd : namingProgram(eng.headless.cmd, eng, bin)}\``
      + `${eng.headless.tokenEnv ? ` (from any machine you can sign in on${bin?.source === "installed" ? `; on this one the program is ${bin.path}` : ""})` : " here"}.`);
  }
  return { lines, captureToken: Boolean(eng.headless?.tokenEnv) };
}

/**
 * What setup's proof turn is handed: the environment it runs in, with the program setting pinned to the
 * absolute path of the copy found, so the turn runs exactly that copy; and that copy as setup found it, so
 * the probe's advice names it as what it is. Pinned by path, the copy setup installed reads to the probe as
 * a path the reader set, and a failed turn told the reader to run a bare `claude` or `codex login`, which
 * that copy does not answer to, above lines naming the copy itself.
 *
 * THE CLOUD SETTINGS IN THE SETTINGS FILE RIDE WITH IT, as a run reads them. `settings` is what the file a
 * search reads holds now (settingsInForce, below). The turn was built from the shell and the answers alone, so
 * on an Amazon machine whose keys live only in that file it ran without them and failed while searches
 * worked. Only the names on auth.mjs's CLOUD_SETTINGS are taken, in a run's order: a name the shell holds wins
 * over the file, even when it is empty, because that is what the loader does (shared/env-local.mjs,
 * loadEnvLocal); an answer given in setup wins over both, because it is written over the file.
 */
export function proofTurn({ engineId, eng, bin, authEnv = {}, env = process.env, settings = {} }) {
  const fromFile = Object.fromEntries(CLOUD_SETTINGS.filter((k) => settings[k] !== undefined).map((k) => [k, settings[k]]));
  return { env: { ...fromFile, ...env, CLEAROTRON_AI: engineId, [eng.env]: bin.path, ...authEnv },
    program: { source: bin.source ?? null, path: bin.path } };
}

/**
 * What the settings file a search reads holds now: the file the loader resolves (activeEnvPath), which is
 * the one at the old location on an install configured before the move, and not always the one setup writes.
 *
 * THE PROOF TURN READS THIS, NOT THE FILE SETUP WRITES. It read `ENV_PATH`, so on an install still configured
 * at the old location the keys every search and doctor were using never reached setup's test turn. The write
 * stays on `ENV_PATH` (see READ_ENV_PATH), and it carries only that file's lines: on such an install the file
 * setup writes starts without the old one's, which a run then reads instead. That is the write's behaviour,
 * not this read's. `repoRoot` and `home` are here so a test can drive an install at the old location without
 * touching this checkout or the home it runs in.
 */
export function settingsInForce({ repoRoot = REPO, home = homedir() } = {}) {
  return readEnvFile(activeEnvPath({ repoRoot, home }), { home });
}

/**
 * What setup writes into an engine's program setting for the copy it just proved: the absolute path of a
 * copy found on PATH or given by path, because a service's PATH is not the shell's, and for the copy
 * Clearotron installed the engine's own fallback word, which means exactly what unset means.
 *
 * WRITTEN, NOT LEFT OUT. The installed copy's path must never be written: it would become the explicit
 * setting, and a copy the reader installs on this machine later would never be used. Leaving the setting
 * out of the file is not enough either. Setup never reads the file it rewrites (it is on the NO_DOTFILE
 * list), and composeEnvBody keeps every setting it did not collect, so a path an earlier setup wrote would
 * survive the rewrite, and the run door, which never overrules a named path, would refuse every run on a
 * program that has since gone. The fallback word replaces it.
 */
export function engineProgramSetting(eng, bin) {
  return bin?.source === "installed" ? eng.fallback : bin.path;
}

/**
 * Why no copy of an engine's program can run, in one clause, for a wizard line that would otherwise
 * report an absence: each copy found and refused with its reason, the setting that names a program that
 * is not there, or that there is none. The vendor's placeholder is a copy that IS installed and cannot
 * run, and its fix is a reinstall, not the vendor install this step offers next.
 */
export function unusableEngineWords(eng, bin, setting = "") {
  const set = String(setting ?? "").trim();
  const named = set && set !== eng.fallback ? `${eng.env}="${set}"` : "";
  if (bin?.rejected?.length) return `${named ? `${named} → ` : ""}${bin.rejected.map((x) => `${x.path} is ${x.why}`).join("; ")}`;
  if (named) return `${named} names nothing on PATH that can run`;
  return `no \`${eng.fallback}\` on PATH, and Clearotron has not installed one`;
}

/** Whether this is a Linux running under Windows: the one answer, from shared/wsl.mjs. */
export { isWsl };

/**
 * What to say about candidates passed over because they sit on a Windows drive — or `null` when none
 * were. Plural because a reader can have both a shim and a wrapper on PATH.
 */
export function windowsShimNote(skipped, bin) {
  if (!skipped?.length) return null;
  return `ignored ${skipped.length === 1 ? "a `" + bin + "` on a Windows drive" : skipped.length + " `" + bin + "` binaries on Windows drives"} `
    + `(${skipped.join(", ")}): WSL appends the Windows PATH to this one, and a Windows build cannot run a `
    + `stage here — it fails the proof turn as "not signed in" while holding a credential this side never `
    + `wrote. Install it inside the Linux distribution instead.`;
}
const isExec = (p) => { try { accessSync(p, constants.X_OK); return statSync(p).isFile(); } catch { return false; } };

/** That running services read what setup writes only when they start. One sentence, printed by doctor's demo advice and by setup when it changes the units' file. */
const RESTART_AFTER_SETUP = "If Clearotron's services are already running, restart them afterwards: they read the settings setup writes "
  + "when they start, and the portal reports what the engine saw when it last started.";
/** Said under start's own two lines naming a key the units keep elsewhere (the owner's approval of 2026-11-30). */
export const KEY_KEPT_ELSEWHERE = "To use the key you entered, change it in that file, then restart Clearotron's services.";

/**
 * How to leave demo mode. The first line is the same everywhere; the second differs by whether the
 * machine has a background form. Windows has none, so there it names closing the window and starting
 * again, where elsewhere it names restarting the services and the file background services read.
 *
 * IT NAMES SETUP, WHICH DOES THE WORK NOW. This used to say to install the CLI by hand with
 * `npm install -g`, then run `claude` to sign in, and to restart the engine service so it re-read its PATH.
 * Setup offers to install the program itself, into a folder that is not on PATH, so the bare `claude` it
 * named was a command the reader's shell does not have; and a run finds that copy without re-reading PATH.
 * What a restart is still for is the settings setup writes: a running service reads them when it starts,
 * and the portal reports what the engine saw then. No sign-in command is named here: no copy can run in
 * demo mode, so none can be named, and setup names the one that signs in the copy it proves. `command` is
 * the setup command as the reader can type it from here.
 *
 * WITH NO AI CHOSEN, `engSpec` is null and the first line names no one AI's program: setup asks which AI
 * to use before it offers to install anything, so naming the code's default AI's vendor described a
 * program the reader may never pick.
 */
export function leaveDemoAdvice(engSpec, { platform = process.platform, command = reachableCommand("install"),
  startCommand = reachableCommand("start") } = {}) {
  const first = engSpec
    ? `To leave demo: run \`${command}\`. It offers to install ${engSpec.vendor}'s CLI if this machine has none, `
      + "asks how it is paid for, and proves it with one turn; if the CLI is not signed in, it names the command that signs it in."
    : `To leave demo: run \`${command}\`. It asks which AI to use, offers to install that AI's program if this machine has none, `
      + "asks how it is paid for, and proves it with one turn; if the program is not signed in, it names the command that signs it in.";
  // WINDOWS HAS NO BACKGROUND FORM, so the second line there names the one restart it has: the window.
  if (platform === "win32") {
    return [first, "If Clearotron is already running, close its window and start it again: it reads the settings setup writes when it starts."];
  }
  // BACKGROUND SERVICES ARE THE EXCEPTION to "restart them": they read `~/.env`, where setup changes only the web-research
  // line it already holds (carryResearchChoice), and `start --background` only adds lines to it (see programDisagreement
  // below, which says the same).
  return [
    first,
    `${RESTART_AFTER_SETUP} Background services `
      + `read \`~/.env\` instead, and \`${startCommand} --background\` adds to it only the `
      + "lines it lacks, so change there any setting it already has.",
  ];
}

/**
 * What doctor says when the engine's capture and this machine disagree about whether the engine's program
 * can be found. `capture` and `live` are the comparison's words, "found" or "not found" (flag-snapshot.mjs,
 * postureDisagreement); `command` is the setup command as the reader can type it from here; `hosted` says
 * whether the services are systemd units, `setting` names the engine's program setting, and `file` is the
 * settings file the services read (doctor's serviceEnvFile).
 *
 * THE CAPTURE IS WRITTEN WHEN THE SERVICES START and at no other time: by `clearotron start`, whose children
 * they are, and by the worker unit's ExecStartPost. So the sentence opens with what they recorded then, and
 * "not found" means a restart makes them look again.
 *
 * A PROGRAM THIS MACHINE FINDS AND THEY STILL DO NOT is not on the PATH they run with, and what gets it to
 * them depends on which file they read. Without units they are the children of `clearotron start`, which reads
 * Clearotron's settings file when it starts, so setup is the remedy: it writes the full path of the program
 * this shell finds there, or, when this shell finds none, offers to install a copy, which is found without
 * PATH (resolveEngineProgram: the path setting, then PATH, then that copy). It does NOT install over a program
 * it finds, so the install is not promised on its own. Units read `~/.env` instead, which setup does not
 * write and `clearotron start --background` only adds names to, so there the remedy is the setting in that file.
 *
 * This used to tell the reader to restart the engine service so it re-read its PATH, or to install the CLI
 * where the service could see it: words from before setup installed the program, given for both directions,
 * and one of them is a machine the services found the program on.
 */
export function programDisagreement({ capture, live }, { command = reachableCommand("install"), hosted = false,
  setting = null, file = null } = {}) {
  const head = `When the services last started they recorded the engine program as ${capture}; this machine `
    + `reads it as ${live}. A NEW search will refuse while that is true.`;
  if (capture === "not found") {
    const remedy = hosted
      ? `set ${setting ?? "the engine's program setting"} to its full path in ${file ?? "the file they read"}, `
        + "which they read when they start, then restart them."
      : `run \`${command}\`: it writes the full path of the program this shell finds into Clearotron's settings, `
        + "or offers to install a copy found without PATH if this shell finds none. Then restart them.";
    return `${head} Restart them so they look again. If they still cannot find it, it is not on the PATH they `
      + `run with: ${remedy}`;
  }
  return `${head} If the program was removed, run \`${command}\` to install it again (the copy setup installs is `
    + "found without PATH), then restart the services so they look again.";
}

/**
 * What an engine's install takes on disk, and how to take it back: the line setup's install offer says
 * right after it names the folder, and before it asks. A reader deciding whether to let a program onto
 * their machine is owed its size and its way off, and neither was said. The size is the registry's
 * measured figure (driver.config.mjs, `installMB`), kept beside the package it measures rather than in
 * this file. The removal is the folder, because the install is an npm project inside it and puts nothing
 * on PATH.
 */
export function installSizeLine(eng) {
  return `${Number.isFinite(eng?.installMB) ? `It takes about ${eng.installMB} MB. ` : ""}To remove it, delete that folder. `
    + "npm also keeps a copy of the download in its cache, `~/.npm/_cacache`; `npm cache clean --force` empties it.";
}

/**
 * Whether a login shell will put `dir` on the PATH: some profile this user's shells read names it.
 *
 * Setup promised "open a new login shell, and plain `clearotron start` works". That is Ubuntu's stock
 * `~/.profile` for an ordinary user, which adds `~/.local/bin` once it exists. It is not root's in a fresh
 * container, measured on ubuntu:24.04 by an outside install, and it is not macOS's default zsh. So the
 * promise is made only when a profile names the directory. A profile that adds it some other way reads as
 * "no", which costs a reader one line of advice and never sends them to a shell that will not find it.
 */
const LOGIN_PROFILES = [".profile", ".bash_profile", ".bash_login", ".bashrc", ".zprofile", ".zshenv", ".zshrc", ".zlogin"];
export function aLoginShellAdds(dir, { home = homedir(), read = (p) => readFileSync(p, "utf8") } = {}) {
  const d = String(dir ?? "");
  if (!d) return false;
  const rel = home && d.startsWith(`${home}/`) ? d.slice(home.length + 1) : null;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = new RegExp(`(^|[^\\w.-])(${esc(d)}${rel ? `|(\\$HOME|\\$\\{HOME\\}|~)/${esc(rel)}` : ""})(?![\\w.-])`);
  for (const f of LOGIN_PROFILES) {
    let text;
    try { text = read(join(home, f)); } catch { continue; }
    // A COMMENTED-OUT LINE ADDS NOTHING, and a disabled PATH line is an ordinary state for a profile.
    if (String(text ?? "").split("\n").some((l) => !/^\s*#/.test(l) && names.test(l))) return true;
  }
  return false;
}

/**
 * The engine menu, built from the driver's registry so the wizard cannot offer an adapter that does not
 * exist — or hide one that does. Same guarantee the register-provider list has.
 *
 * The last row is deliberately NOT an engine, and that is what makes the refusal above workable: a
 * reader whose CLI is signed out, or who only wants the demo, has a stated route through setup that does
 * not end in a `.env` naming an engine nobody proved. `id: null` is that row, "None for now"; what still
 * works without an engine is said after that choice (sayNoEngine), not crammed into the row. Anything
 * asserting this list against the adapter registry must drop it first.
 *
 * EACH ROW NAMES THE AI AND ITS MAKER AND SAYS WHAT SETUP FOUND, in the words the owner approved on
 * 2026-09-15 (foundWords). `found` is engineMenuState's answer; without it the rows carry the names alone.
 */
export function engineOptions(found = {}) {
  // The AI and its MAKER, not `label`: the labels are mechanism sentences (`claude -p`, `codex exec`) and
  // the menu is the first question a lawyer reads. The mechanism still appears in the confirmation lines
  // after a choice, where it belongs.
  const rows = Object.entries(ENGINE_BINARIES).map(([id, s]) => ({ id, name: `${s.product}, by ${s.vendor}`, state: foundWords(s, found[id]) }));
  const width = Math.max(...rows.map((r) => r.name.length));
  return [
    ...rows.map(({ id, name, state }) => ({ id, label: state ? `${name.padEnd(width)}   ${state}` : name })),
    { id: null, label: "None for now" },
  ];
}

/**
 * The engine menu's default row: the AI the reader picked on an earlier pass, or row 0 on the first. A reader
 * whose turn failed on one AI and who went back to the menu met row 0 under Enter, which is a change of AI they
 * had not chosen. Remembering the pick saves nothing: the proof turn still decides what is written.
 */
export function engineMenuDefault(options, lastPick = null, found = {}) {
  const at = lastPick ? options.findIndex((o) => o.id === lastPick) : -1;
  if (at >= 0) return at;
  // THE ONE ENGINE FOUND USABLE, when exactly one is: a copy that runs and is not below the floor. A copy
  // below the floor, or a setting pointing at a copy that is not there, is not found. Both or neither: row 0.
  const usable = Object.entries(ENGINE_BINARIES)
    .filter(([id, e]) => found[id]?.executable && !found[id]?.relative && olderThanFloor(found[id]?.version, e.floor) !== true)
    .map(([id]) => id);
  const only = usable.length === 1 ? options.findIndex((o) => o.id === usable[0]) : -1;
  return only < 0 ? 0 : only;
}

// A COPY REFUSED AS THE VENDOR'S PLACEHOLDER, told apart by the resolver's own reason for refusing it
// (driver.config.mjs engineCandidate). setup-asks-which-ai-runs-your-searches.test.mjs creates a real
// placeholder and reads the row, so a reworded reason turns that test red instead of this row wrong.
const isPlaceholder = (x) => /^the placeholder /.test(String(x?.why ?? ""));

/** An engine's program setting when it names a program; "" when it is unset or the default word. */
function namedSetting(eng, setting) {
  const set = String(setting ?? "").trim();
  return set && set !== eng.fallback ? set : "";
}

/**
 * Why no copy of an engine's program can run, as one of three kinds, or null when nothing was refused and
 * no setting names a program. The menu row and the line after a pick both ask this, so they cannot
 * disagree. THE PLACEHOLDER COMES FIRST, even where a setting names it: that copy is there, so "isn't
 * there" would be false, and what mends it is a working copy.
 */
function programProblem(bin, named) {
  const placeholder = bin?.rejected?.find(isPlaceholder);
  if (placeholder) return { kind: "incomplete", path: placeholder.path };
  if (named || bin?.relative) return { kind: "setting" };
  if (bin?.rejected?.length) return { kind: "refused", path: bin.rejected[0].path };
  return null;
}

// WHAT A COPY BELOW THE FLOOR DOES TO THE MODELS WAS MEASURED ON CLAUDE ALONE (2026-09-22): it refuses the
// newest model of a tier and serves the one before. Codex's floor records no such measurement, so an old
// Codex is named by its version, the floor and the fix, and nothing is said about which model it runs.
export const floorRefusesNewestModel = (eng) => Boolean(eng?.package) && eng.package === ENGINE_BINARIES["anthropic-agent"]?.package;

/**
 * What doctor and setup say after the version of a copy below the floor: what it costs, where that was
 * measured, and the fix. ONE COPY FOR BOTH SCREENS, so the two cannot drift apart again (ruling 285).
 *
 * The fix follows where the copy came from. A copy Clearotron installed moves with `update`. Any other
 * copy wins over one setup installs, by design, so installing another does not replace it: the fix is
 * to update it, or to name a newer one in the engine's setting.
 */
export function belowFloorTail(eng, bin) {
  const cost = floorRefusesNewestModel(eng) ? `The newest ${eng.product} models need a newer version. Searches run on an older model instead, or stop at the first step if they name the newest one exactly. ` : "";
  const fix = bin?.source === "installed" ? `Update it with \`${invoke("update")}\`.` : `Update it, or set ${eng.env} to a newer copy.`;
  return cost + fix;
}

/**
 * What setup found of one engine's program, as its menu row says it; "" when nothing was looked for. A copy
 * that cannot run is a problem, not an absence, and installing another is not always the fix, so the row
 * says which problem and that choosing it shows the fix. Setup offers an install only where the engine has
 * a package to install.
 */
export function foundWords(eng, bin) {
  if (!bin) return "";
  if (bin.executable && !bin.relative) {
    // A COPY THAT RUNS IS NOT NECESSARILY ONE THIS BUILD CAN USE. Below the floor the program refuses
    // the newest model of a tier and serves the one before it, so the row cannot say "found" and leave
    // it there; it says which problem, and choosing the engine shows the fix, as the other problems do.
    if (olderThanFloor(bin.version, eng.floor) === true)
      return `problem: the copy of ${eng.product} here is version ${bin.version}; Clearotron needs ${eng.floor} or newer — choose it to see the fix`;
    return bin.version ? `found on this computer (version ${bin.version})` : "found on this computer";
  }
  const p = programProblem(bin, bin.explicit);
  if (p?.kind === "incomplete") return `problem: the copy of ${eng.product} here is incomplete and won't run — choose it to see the fix`;
  if (p?.kind === "setting") return `problem: this computer is set to use a copy of ${eng.product} that isn't there — choose it to see the fix`;
  if (p?.kind === "refused") return `problem: the copy of ${eng.product} here won't run — choose it to see the fix`;
  return eng.package ? "not on this computer — setup can install it" : "not on this computer";
}

/**
 * What setup says once an engine whose copy cannot run is chosen, in the words approved with its row. The
 * path in the setting case is the one the setting names, as it names it. A copy refused for another reason,
 * or nothing found and nothing named, has no approved sentence and keeps unusableEngineWords' clause.
 * NO SETTING IS NAMED HERE: the one line that names it is ownCopyLine, said if the install is declined.
 */
export function cannotRunLine(eng, bin, setting = "") {
  const set = namedSetting(eng, setting);
  // ANSWERED BEFORE THE REST, because a copy below the floor RUNS: it is executable, nothing rejected
  // it, and every clause below is about a copy that cannot start. Left to them it would fall through to
  // the general clause and be described as unusable, which sends the reader to look for a broken
  // install they do not have. The fix here is a version, not a repair.
  if (bin?.executable && !bin?.relative && olderThanFloor(bin.version, eng.floor) === true)
    return `${eng.product} on this computer is version ${bin.version}. Clearotron needs ${eng.floor} or newer. ${belowFloorTail(eng, bin)}`;
  const p = programProblem(bin, set);
  if (p?.kind === "incomplete") return `The copy of ${eng.product} at ${p.path} is incomplete: its installation stopped before the program was added. Setup can install a working copy.`;
  if (p?.kind === "setting") return `This computer is set to use ${eng.product} at ${set}, and nothing there can run. Setup can install ${eng.product} and use that instead.`;
  return `${unusableEngineWords(eng, bin, setting)}.`;
}

/** What setup says when its install offer is declined with a setting in force: how to use one's own copy. */
export function ownCopyLine(eng) {
  return `To use your own copy of ${eng.product} instead, change ${eng.env} to its full path, or give that path at the next question.`;
}

/**
 * What this machine has of each engine's program, for the engine question: resolved the way a run
 * resolves it (the explicit path setting, then PATH, then the copy setup installed), and the version of
 * whatever was found. The copy setup installed says its version in its own package.json, and so does one
 * npm put on PATH; anything else is asked with `--version`, the same short, time-limited call a run makes
 * to record the tool that served it (driver/engine/cli-version.mjs). That call starts no session and
 * needs no network; one that fails or times out leaves the version null, and the row then says "found
 * on this computer". `readVersion` is injectable so a test can drive the unreadable branch.
 *
 * SHORTER THAN A RUN'S CALL, AND ONLY A VERSION IS SHOWN. The question waits on these calls, one program
 * after another, before it prints, and a run's five-second limit let two programs that hang hold the
 * screen for ten; two seconds is a judgement, ample for these programs to print a version and short
 * enough to wait on. The answers are kept apart from the run's own record of the tool, so a call cut
 * short here is not what a run reads. And a program that answers in prose, which a run records as said,
 * put its whole first line in the menu row; the row shows a version only when the answer is shaped like
 * one, and otherwise says "found on this computer".
 *
 * A SETTING IN FORCE IS ASKED THE WAY THE LINE AFTER A PICK ASKS IT (namedSetting): trimmed, and the
 * engine's default word counts as unset, as the resolver counts it. A setting of spaces alone made the
 * row say the setting named a copy that isn't there while the resolver and that line treated it as unset.
 */
const MENU_VERSION_TIMEOUT_MS = 2000;
const MENU_VERSIONS = new Map();
const menuVersion = (p) => probeCliVersion(p, { timeoutMs: MENU_VERSION_TIMEOUT_MS, cache: MENU_VERSIONS }).version;
export function engineMenuState({ env = process.env, enginesDir = undefined, readVersion = menuVersion } = {}) {
  const out = {};
  for (const [id, e] of Object.entries(ENGINE_BINARIES)) {
    const set = env[e.env];
    const bin = resolveEngineBin(set || e.fallback, { env, engine: id, enginesDir });
    const usable = bin.executable && !bin.relative;
    let version = bin.version;
    if (usable && !version) {
      try { version = readVersion(bin.path) ?? null; } catch { version = null; }
      if (!/^\d+\.\d+/.test(String(version ?? ""))) version = null;
    }
    out[id] = { ...bin, version, explicit: Boolean(namedSetting(e, set)) };
  }
  return out;
}

/**
 * What `<repo>/.env` would give a run, read THROUGH THE ENGINE'S OWN LOADER.
 *
 * Not a second parser. `shared/env-local.mjs` is what actually applies the file at every CLI
 * entry, using `node:util` parseEnv; a hand-rolled regex here would disagree with it on quoting and
 * escapes, and `--check` would then report a value the engine does not read — an answer that is wrong
 * and confident, which is the whole class of defect this command exists to catch.
 *
 * Called with a THROWAWAY env object and a silent note, so it reports without applying anything and
 * without printing the loader's own stderr line. Importing the module is inert here: its side-effect
 * load is gated on `process.argv[1]` being one of CLI_ENTRIES, and bin/onboard.mjs is not one — it
 * WRITES the file, and a wizard that had already loaded the .env it is about to replace would be
 * reporting the old file's values as the new ones.
 */
export function readEnvFile(path, { home = homedir() } = {}) {
  return readEnvFileAndVerdict(path, { home }).env;
}

/**
 * readEnvFile, and whether the file is there and could not be read: the loader's own verdict on the same read, so
 * doctor never asks a second reader whether the file it read was readable.
 */
function readEnvFileAndVerdict(path, { home = homedir() } = {}) {
  if (!existsSync(path)) return { env: {}, unreadable: false };
  const env = {};
  // NAMED, NOT INFERRED. This passed `repoRoot: dirname(path)` and relied on the
  // loader's resolution happening to land back on the same directory. It did — through the LEGACY
  // fallback, and only while the reader had no `~/.config/clearotron/.env` of their own. With one, this
  // function returned THAT file's contents for any path it was given, including a temporary fixture.
  //
  // `home` IS INJECTED SO THIS FUNCTION CAN BE DRIVEN, and it earns its place by a second miss rather
  // than the first. The arm written for the fix above tested the LOADER — it passed `file` and asserted
  // the loader honoured it, and never called this function at all. So the caller could go back to
  // inferring a directory and that arm stayed green, which is the same gap one level out: a guard whose
  // name promises something it does not reach. With `home` here, an arm can plant a home that HAS a
  // settings file, ask THIS function for a different one, and fail on any machine if the inference
  // returns. It is not a knob — no caller passes it.
  const read = loadEnvLocal({ env, file: path, home, note: () => {} });
  return { env, unreadable: read?.reason === "unreadable" };
}

/** preflightCredentials, made to actually check the provider the candidate names. See the header. */
export async function preflightCandidate(candidate) {
  // step 4 — SAVE AND RESTORE MUST SPEAK THE SAME LANGUAGE. Converting the reads in this pair
  // and leaving the writes saved one spelling and restored another, which is a leak of the candidate's
  // provider into the caller's environment. `pinEnv` writes every spelling and deletes every spelling
  // when handed `undefined`, so the pair cannot come apart again. Both names stay literal here so the
  // injected-read scanner still sees them.
  // One reader for every spelling, rather than this pair by hand — the pair was right about the problem
  // and could only ever cover the spellings whoever wrote it happened to remember.
  const saved = envFrom(process.env, "CLEAROTRON_DATABASE");
  pinEnv(process.env, "CLEAROTRON_DATABASE", candidate.CLEAROTRON_DATABASE);
  try {
    // Cache-busted, and that is not a nicety. `REGISTER_PROVIDER` is frozen at the module's FIRST
    // evaluation, so a cached copy answers with whatever provider the first import saw — which makes a
    // second call in the same process, or any process that already imported driver.config, check the
    // wrong provider and pass for the wrong reason. Same trick driver/test/pipeline-mock-harness.mjs uses
    // on pipeline.mjs, for the same frozen-at-import reason.
    const bust = `${Date.now()}-${process.hrtime.bigint()}`;
    const { preflightCredentials } = await import(`${pathToFileURL(join(REPO, "driver", "driver.config.mjs")).href}?bust=${bust}`);
    return { ok: true, result: preflightCredentials(candidate) };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  } finally {
    pinEnv(process.env, "CLEAROTRON_DATABASE", saved);   // undefined means UNSET, and deletes the key
  }
}

/** Ask EUIPO for a token. This is the check that makes "refuses to persist a bad secret" true. */
export async function validateEuipo({ clientId, clientSecret, environment }) {
  try {
    const { resolveConfig } = await import(pathToFileURL(join(REPO, "providers", "euipo", "src", "core.js")).href);
    const { getAccessToken } = await import(pathToFileURL(join(REPO, "providers", "euipo", "src", "euipo-client.js")).href);
    await getAccessToken(resolveConfig({ clientId, clientSecret, environment }), { force: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

/** One minimal Perplexity call. Costs a request, so it is never made without being asked for. */
export async function validatePerplexity(apiKey) {
  try {
    const { buildRequestBody, callAgentAPI } = await import(pathToFileURL(join(REPO, "providers", "perplexity", "src", "core.js")).href);
    await callAgentAPI(apiKey, buildRequestBody({ task: "Reply with the single word: ok.", preset: "fast-search" }), { retries: 0 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

// ── what an UNSET variable actually does, asked rather than quoted ────────────────────────────
//
// Every sentence this file prints about a default is derived through here. `config`'s data-plane entries
// are GETTERS evaluated at access time, so the answer is whatever driver/driver.config.mjs does today —
// including refusing, which is `CLEAROTRON_REPORTS_DIR`'s answer since and is returned as `refusal` rather
// than thrown. The ambient value is removed for the duration and put straight back, because the question
// is what happens with the variable UNSET and the operator's own shell may well have it set; reading the
// getter as-is would report their configured path as though it were the built-in default.
//
// Returns exactly one of `{ value }` or `{ refusal }`.
function defaultWith(name, read) {
  const had = Object.hasOwn(process.env, name);
  const saved = process.env[name];
  delete process.env[name];
  try { return { value: read() }; }
  catch (e) { return { refusal: String(e?.message ?? e) }; }
  finally { if (had) process.env[name] = saved; }
}

// ── --check ──────────────────────────────────────────────────────────────────────────────────────────
// Reports. Changes no setting of this install, ever.
//
// It calls one thing outside this machine: the engine, for one cheap turn, every time, because an engine
// program's own word that it is signed in was not true (owner ruling, 2026-11-25). The turn may renew the
// engine's own sign-in file and leave the program's session log, which is why this says "changes no setting"
// and no longer "writes nothing". Every other call is opt-in, by its own flag.
//
// Exit 0 when everything PRESENT is coherent, 1 when something present is WRONG, 2 when it could not
// look. An absence is reported loudly and is not, on its own, a failure — a fresh clone has configured
// nothing yet, and that is what `npm run setup` is for.
/**
 * — HOW FAR BEHIND IS THIS DEPLOYMENT? One `git rev-list --count`, reported beside the rest.
 *
 * A test box sat on a day-old commit for a full day while main advanced more than a dozen merges, and
 * four rounds re-measured a build nobody had asked them to measure. Nothing was wrong with any of them:
 * every round stamped its own commit honestly. What did not exist was any surface that said "this
 * deployment is N commits behind" — `doctor` reported what the machine is CONFIGURED for and never
 * whether it is CURRENT.
 *
 * THE THREE ANSWERS ARE THREE ANSWERS, and that is the whole point. "Up to date", "N behind" and "I
 * could not look" are different facts, and a check that prints the first for the third is the failure
 * this repository keeps finding in other clothes. No upstream, no git, a fetch that never ran — each
 * says so in its own words.
 *
 * It does NOT fetch. A doctor that reaches the network is a doctor that hangs on a box with no route
 * out, and the count is against the last fetch either way — which is stated rather than implied.
 */
/**
 * The values that decide WHICH DOOR is served and WHO it admits.
 *
 * Deliberately small. A report listing every difference between two env files would be noise on a box
 * where they differ BY DESIGN — the checkout's file is the hand-run configuration, the units' file is
 * the server's, and they are supposed to disagree about paths, ports and secrets.
 */
export const DOOR_KEYS = Object.freeze([
  "PORTAL_AUTH_MODE", "CLEAROTRON_OIDC_AUDIENCE", "CF_ACCESS_TEAM",
  "TRADEMARK_MCP_AUTH_MODE", "TRADEMARK_MCP_AUTH_DISABLED",
]);

/**
 * Door values that DISAGREE between the checkout's `.env` and the units' `%h/.env`.
 *
 * NOT "a second file exists" — that is the ordinary case on a server box and was what an earlier reading
 * of this issue asked for. The finding is that the two files name a DIFFERENT DOOR.
 *
 * A KEY IN ONE AND ABSENT FROM THE OTHER IS NOT A DIVERGENCE. Absence means "this file does not decide
 * that", and systemd's EnvironmentFile only overrides keys it actually sets — so reporting those would
 * flag every correctly-split pair of files on every box.
 */
export function doorDivergence({ repoText = null, homeText = null, keys = DOOR_KEYS } = {}) {
  if (repoText == null || homeText == null) return [];
  const a = parseEnvFile(repoText), b = parseEnvFile(homeText);
  return keys.filter((k) => a[k] != null && b[k] != null && a[k] !== b[k])
    .map((k) => ({ key: k, checkout: a[k], units: b[k] }));
}

/**
 * The commit a packaged install was built from, or null in a checkout (where git is the answer).
 *
 * Read from `build-info.json`, which `prepack` writes and the archive carries. It is NEVER committed —
 * a stale committed copy would name the wrong code with total confidence, which is worse than the
 * silence it replaces.
 *
 * THE READER ITSELF LIVES IN `shared/packaged-build.mjs`. `driver/engine-build.mjs`
 * needs the same answer and cannot import this file — the wizard's graph (readline, the engine probe,
 * driver.config) has no business in the closure of a module that runs on every publish. This stays as
 * the wrapper that supplies THIS install's repo root, so every existing caller and its arms are
 * unchanged.
 */
export function packagedBuild(repo = REPO, read = null) { return sharedPackagedBuild(repo, read); }

export function deploymentCurrency({ repo = REPO, run = null, env = process.env } = {}) {
  // ── — A PINNED CHECKOUT HAS NOTHING TO BE BEHIND ─────────────────────────────
  //
  // A CI workspace is not a deployment. `actions/checkout` puts a branch tracking `origin/main` at the
  // sha under test, so the moment another merge lands while the job queues, this reports "1 commit(s)
  // behind" — correctly — and every `--check` arm asserting exit 0 fails together. Measured
  // 2026-08-26: main read RED twice, eight arms each time, and both failures reported exactly 1, with
  // exactly one commit landing between the run starting and the arm executing. The green one between
  // them had none. The verdict was decided by queue position, and it fires hardest when the queue is
  // longest — which is when a red main blocks the most people.
  //
  // WHAT THIS IS NOT: a way to make the check quiet. It answers a different question in its own words,
  // exactly as `no-upstream` does — "you pinned this, so currency is not a question here" — and it must
  // be asked for explicitly. Without it a checkout behind its upstream still reports behind and still
  // fails, which is the guard was raised for and there is an arm holding it.
  if (String(env.CLEAROTRON_DOCTOR_ASSUME_PINNED ?? "").trim())
    return { state: "pinned", detail: "this checkout is pinned, so currency is not a question here" };
  const git = run ?? ((args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" }));
  const inside = git(["rev-parse", "--is-inside-work-tree"]);
  if (inside.status !== 0) return { state: "not-a-checkout", detail: "this install is not a git checkout" };
  const upstream = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (upstream.status !== 0) return { state: "no-upstream", detail: "this branch tracks no remote" };
  const counted = git(["rev-list", "--count", "HEAD..@{u}"]);
  if (counted.status !== 0) return { state: "unknown", detail: (counted.stderr || "").trim().split("\n")[0] || "git could not count" };
  const behind = Number(String(counted.stdout ?? "").trim());
  if (!Number.isFinite(behind)) return { state: "unknown", detail: "git returned no number" };
  return { state: behind === 0 ? "current" : "behind", behind, upstream: upstream.stdout.trim() };
}

/**
 * — CHECKOUT CURRENT, PROCESSES ON AN OLDER TREE. Its own named state, because it is its own fact.
 *
 * `git pull` + `npm ci` moves the FILES. A long-lived service keeps executing the tree it started with
 * until something restarts it, so a box can be honestly "up to date" and still be answering from code
 * that no longer exists on disk. That is this issue's invisibility in a third form: nothing is broken,
 * nothing is stale on paper, and the running answer comes from somewhere nobody can see.
 *
 * IT REPORTS, IT DOES NOT RESTART. Which services a deployment runs, and which supervisor owns them, is
 * an open question elsewhere; a verb that restarts what it guesses is a verb that decides it. So this
 * NAMES the processes and the command, and leaves the act to whoever owns the box — the difference
 * between an operator who has not been told and one who has.
 *
 * The comparison is deliberately crude and therefore hard to break: a process whose command line runs
 * something inside this checkout, started BEFORE the branch ref last moved. No systemd, no unit list,
 * no assumption about who supervises what.
 */
export function programsOnAnOlderTree({ repo = REPO, pulledAt = null, readProcs = null } = {}) {
  let movedAt = pulledAt;
  if (movedAt === null) {
    const gitDir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: repo, encoding: "utf8" });
    if (gitDir.status !== 0) return { state: "unknown", detail: "not a git checkout", programs: [] };
    const head = spawnSync("git", ["symbolic-ref", "--quiet", "HEAD"], { cwd: repo, encoding: "utf8" });
    const refPath = head.status === 0
      ? join(gitDir.stdout.trim(), head.stdout.trim())
      : join(gitDir.stdout.trim(), "HEAD");
    try { movedAt = statSync(existsSync(refPath) ? refPath : join(gitDir.stdout.trim(), "HEAD")).mtimeMs; }
    catch (e) { return { state: "unknown", detail: `could not read when the branch last moved: ${e.code ?? e.message}`, programs: [] }; }
  }
  // A FUNCTION, not a list, and that is not a style choice. Taking a list made `null` mean two things —
  // "caller supplied nothing" and "the scan could not look" — and the second silently became the first,
  // reporting a clean tree from an instrument that had not run. Injecting the READER keeps the two
  // apart: not supplied uses the real scan, and a scan that fails returns null and is reported as such.
  const found = (readProcs ?? readOwnProcesses)(repo);
  if (found === null) return { state: "unknown", detail: "could not read the process table", programs: [] };
  const older = found.filter((p) => Number.isFinite(p.startedAt) && p.startedAt < movedAt)
    .map((p) => ({ ...p, program: programIn(p.cmd, repo) }));
  return { state: older.length ? "older-tree" : "current", programs: older, movedAt };
}

/**
 * The program a process runs from `repo`, as its path inside the checkout (`driver/portal-service.mjs`), or null where
 * the command line names the checkout and no file in it. Its arguments are never part of it: a reader needs the
 * program to restart, and a command line can carry anything its caller passed (design, 2026-11-27). PURE.
 */
export function programIn(cmd, repo) {
  const line = String(cmd ?? "");
  const root = String(repo ?? "").replace(/[\\/]+$/, "");
  if (!root) return null;
  for (let at = line.indexOf(root); at >= 0; at = line.indexOf(root, at + 1)) {
    const rest = line.slice(at + root.length);
    if (!/^[\\/]/.test(rest)) continue;
    const path = rest.slice(1).match(/^[^\s"']*/)[0];
    if (path) return path.replaceAll("\\", "/");
  }
  return null;
}

/**
 * Processes whose command line runs something inside `repo`, with their start times. `null` = could not look.
 *
 *. This read `/proc` directly, so on macOS it returned `null` every time and
 * doctor's deployment section said "the process table could not be read" to every reader on the
 * platform README.md names first. The listing now comes from `shared/process-table.mjs`, which has a
 * `ps` implementation behind the same contract — including the part that matters here, that `null`
 * means the instrument did not run and is never an empty machine.
 *
 * Exported, and the listing is a seam, because that `null` propagation is the whole safety property and
 * was unfalsifiable while both were private: `programsOnAnOlderTree`'s `readProcs` injection replaces
 * this function wholesale, so an arm could not reach the branch inside it. A guard nothing can fail is
 * not a guard.
 */
export function readOwnProcesses(repo, { table = processTable() } = {}) {
  if (table === null) return null;
  return table
    .filter((p) => p.cmd.includes(repo) && p.pid !== process.pid)     // the doctor is not an older tree
    .map((p) => ({ pid: p.pid, startedAt: p.startedAt, cmd: p.cmd.slice(0, 120) }));
}

// The closing line of a check whose engine probe ran a test turn: the turn's AI program writes its own files
// under ~/.claude and ~/.cache, so "Nothing was written" was true of this command and not of the turn.
const TURN_KEPT_ITS_FILES = "Clearotron wrote nothing; the AI program's test turn keeps its own files.";
/**
 * What setup says when it is cancelled, after "setup: ". It said "Nothing was written." every time, and by
 * then it may have installed its own copy under the reader's home (`copy`, from npx), the AI's program into
 * the engines folder (`engine`), or both, and a test turn may have left the AI program's own files
 * (`turnRan`). The settings file is only ever written at the end, so that part stays true, and the line
 * says what does stay. "Nothing was written." is kept for the cancel where it is still true.
 */
export function cancelledLine(left = {}) {
  return `cancelled. ${whatSetupLeft(left) ?? "Nothing was written."}`;
}

/**
 * What setup has already put on the machine when it stops early, or null when that is nothing. A cancel says it,
 * and so do the two refusals after the engine step, which said "Nothing has been written." whatever had run.
 */
export function whatSetupLeft({ copy = null, engine = null, turnRan = false } = {}) {
  if (!copy && !engine) return turnRan ? TURN_KEPT_ITS_FILES : null;
  const stays = copy && engine
    ? `clearotron ${copy.version} stays installed in ${copy.prefix}, and ${engine.vendor}'s CLI in ${engine.dir}.`
    : copy ? `clearotron ${copy.version} stays installed in ${copy.prefix}.`
      : `${engine.vendor}'s CLI stays installed in ${engine.dir}.`;
  return `No settings were written. ${stays}${turnRan ? " The AI program's test turn keeps its own files." : ""}`;
}

/**
 * What `doctor` prints, one function per section, called in the order they print. What more than one
 * section reads is read once, by readCheckContext, before any of them.
 */
export async function runCheck() {
  say("\n  Trademark clearance engine — configuration check\n");
  const ctx = await readCheckContext();
  const { leadIsTheRefusal, refusal, turnLeads } = await sayOpening(ctx);

  // NO `repo:` LINE (design, 2026-11-27): the folder this command runs from is an incidental path, never a thing to act
  // on. A path is printed where the reader edits, creates or fixes it.

  await sayDeployment(ctx);
  await sayNode();
  await sayEngine({ ...ctx, turnLeads });
  await sayHowToRun();
  await sayEnvFile(ctx);
  await sayConfigurationStore(ctx);
  await sayCustomInstructions(ctx);
  await sayRegister(ctx);
  // "Research provider" is printed second, right after the opening (sayResearch).

  // "Will a search run?" keeps this place when the opening was the refusal's own sentence, which says the
  // same thing without the names; in every other state it is the opening (sayWillASearchRun).
  if (leadIsTheRefusal) ctx.sayWillASearchRun();
  await sayCaseLaw();
  await sayPortalBundle();
  await sayPortalTriggerKey(ctx);
  await sayPortalSignIn(ctx);
  await sayProvenProviders(ctx);
  await sayFileLocations(ctx);
  await sayBackgroundUnits(ctx);
  await sayStartButtonPath(ctx);
  await sayClientConnector(ctx);
  return sayVerdict(ctx.turnRan(), refusal);
}

/** What more than one section of the check reads, read once. `turnRan` is asked after the last section. */
async function readCheckContext() {
  // Whether the engine probe's turn started the AI program (TURN_KEPT_ITS_FILES); one refused first did not.
  let probeTurnRan = false;

  // ── ONE READING OF THE UNITS' ENVIRONMENT, FOR EVERY SECTION THAT CLAIMS ANYTHING ABOUT THEM ─────
  //
  // F34: two sections asserted facts about the units while reading the operator's shell, and both of
  // their reported problems were false on a correctly-running install. Resolving this once is
  // deliberate — a second reader would drift from this one exactly as the composer and the checker did
  // in F41, and the drift is invisible because both sides keep passing their own arms.
  //
  // HOISTED TO THE TOP OF runCheck, from just above the Engine section, so that the FIRST section —
  // Deployment — can name the box from the file the units load. A box line sourced from this command's
  // own shell would be the defect it is there to catch: the shell and the units' file can disagree,
  // and it is the units' value that decides what the running service thinks it is.
  // A SETTINGS FILE THAT IS THERE AND CANNOT BE READ IS A FAILED CHECK, NEVER A FILE OF UNSET SETTINGS (design,
  // 2026-11-27). It was ticked, every setting in it then read as unset, and the install was told it had chosen nothing,
  // exit 0. So the file that failed is named, nothing in it is reported absent, and a setting this command's own
  // environment carries is still read: it never came from the file.
  const settingsPath = READ_ENV_PATH();
  const { env: fileEnv, unreadable: settingsFileUnread } = readEnvFileAndVerdict(settingsPath);
  const settingsUnread = settingsFileUnread
    ? `${shownPath(settingsPath)} could not be read, so none of its settings were read. Make it readable by the user `
      + `the services run as, then run \`${invoke("doctor")}\` again.`
    : null;
  /** A setting this command cannot judge absent: the settings file was not read and the environment does not carry it. */
  const unjudged = (k) => Boolean(settingsUnread) && !present(process.env[k]);
  const unitDir = join(homedir(), ".config", "systemd", "user");
  const { BACKGROUND_UNITS, startPaths } = await import(pathToFileURL(join(REPO, "bin", "start.mjs")).href);
  const hosted = BACKGROUND_UNITS.some((u) => existsSync(join(unitDir, u)));
  const unitEnv = hosted
    ? unitEnvironment({
        units: BACKGROUND_UNITS.map((u) => ({ name: u, text: readIfPresent(join(unitDir, u)), dropIns: readDropIns(u, { home: homedir() }) })),
        readEnvFile: readIfPresent,
        // These are USER units under ~/.config/systemd/user, so systemd's %h is this home.
        home: homedir() })
    : null;

  // Read the file up here rather than at the `.env` heading below: the opening is the first that needs
  // `effective()`, and which ENGINE is configured decides which binary variable to check. Reading
  // is not applying — see readEnvFile's header.
  // `fileEnv` is read at the top of runCheck now — the Deployment section needs it to name the box on a
  // box that runs no units, and a `const` used above its declaration is a dead-zone crash, not a
  // fallback. It reached here as one on the first draft of that section: harmless on a hosted box,
  // where the ternary never evaluates this branch, and fatal on every install without units.
  // Environment wins over the file (the loader contract), so report the effective value and say which
  // source it came from — a value read from the wrong place is the whole class of bug here.
  // ── CHECK 1 — THE CHECKER READS EVERY SPELLING THE ENGINE ACCEPTS ─────────────────────────
  //
  // This read `process.env[k]` and `fileEnv[k]` for the LITERAL key, while the writer below maps every
  // key and writes the CLEAROTRON_* name. So on an install THIS WIZARD had
  // just configured correctly, `--check` reported every renamed variable as NOT SET, and told the
  // operator to go and set the old name — the one the engine is moving away from.
  //
  // Batch 1 recorded this trap in the opposite direction ("validating under names the engine reads while
  // writing names that would warn"). It survived its own fix in mirror image, which is why carries
  // the write-point check forward as a standing requirement rather than a one-off.
  //
  // CURRENT SPELLING FIRST, then the retired ones — the same order `applyEnvAliases` resolves in, so the
  // checker cannot disagree with the engine about which value wins when an operator has both set during
  // the migration. `from` names the spelling that answered, so an operator running on an old name can
  // see that they are, instead of being told everything is fine.
  //
  // `from` NAMES THE SOURCE, NOT THE SPELLING, and the first cut of this got that wrong. It appended
  // the answering spelling so "an operator on an old name can see that they are" — but `applyEnvAliases`
  // runs ungated at load and populates the CURRENT name from the old one, so the current spelling always
  // answers first and the label always named it. On a box configured entirely under retired names it
  // therefore reported the new spelling as the one that had answered: not merely uninformative, but the
  // opposite of what happened. The evidence it wanted is destroyed before this function can see it.
  //
  // THAT OPERATOR IS NO LONGER TOLD ANYTHING, and this note used to claim otherwise. It described a
  // deprecation notice `applyEnvAliases` printed at load, from the translation itself. There is no
  // translation and no notice: the owner ruled both out on 2026-08-26 (no migration, no legacy support,
  // and — asked directly — no check for the old names either), because a box reaches this code through
  // the install and the boxes that predated the rename are rebuilt rather than upgraded. The 2026-09-04
  // global rename extended that to the whole namespace. An old name is a line in a file nothing reads,
  // and the paragraph above describes a configuration that no longer occurs.
  const effective = (k, names = [k]) => {
    for (const name of names) {
      if (present(process.env[name])) return { v: process.env[name], from: "environment", name };
      if (present(fileEnv[name])) return { v: fileEnv[name], from: ".env", name };
    }
    return null;
  };

  // ── ONE READING OF THE UNITS' ENVIRONMENT, FOR EVERY SECTION THAT CLAIMS ANYTHING ABOUT THEM ─────
  //
  // F34: two sections asserted facts about the units while reading the operator's shell, and both of
  // their reported problems were false on a correctly-running install. Resolving this once, here, is
  // deliberate — a second reader would drift from this one exactly as the composer and the checker did
  // in F41, and the drift is invisible because both sides keep passing their own arms.
  // The reading itself was hoisted AGAIN, to the top of runCheck, so the Deployment section can name
  // the box from the file the units load. `unitDir`, `hosted`, `unitEnv` and `startPaths` are all in
  // scope from there; nothing between here and there consumed them, which is why the move is safe.

  // ── AND THE DOOR SECTION IS THE THIRD SUCH SECTION ──────────────────────────────────────────────
  //
  // The reading above was hoisted here from further down for this. It used to be resolved BELOW the
  // door check, so the one section making the loudest claim about the running service — "NOBODY can
  // use this portal" — was the one section that could not consult it.
  //
  // MEASURED 2026-09-06 on a healthy packaged install: `doctor` printed that ✗ and exited 1 on a box
  // where the local user signs in and `GET /portal/api/me` returned `{"role":"staff"}`. The units' file
  // carried `PORTAL_STAFF_DOMAINS=localhost` (a staff-domain rule, since deleted), the identity was
  // `<user>@localhost`, and the running service admitted it as staff. This command read the CLI's own
  // `.env`, where neither that name nor `PORTAL_AUTH_MODE` appeared — so the check was not ignoring the
  // auth mode, it never saw it. What admits a person now is their entry in the grants file, and the
  // units' file is still the only place that names which grants file.
  //
  // The disclosure was already here and one severity too quiet: a `·` saying "what THIS environment
  // implies, not what the running service serves", directly above a `✗` phrased in the present
  // indicative about the live box. A caveat does not repair a false claim standing beside it.
  //
  // SO THE VALUES COME FROM THE FILE THE SERVICE READS when this box is hosted, and the source is named
  // beside the verdict rather than left to a caveat. Not an exemption for `PORTAL_AUTH_MODE=local`,
  // which was the fix originally filed: that variable is absent from the file this command was reading,
  // so exempting on it would have changed nothing at all.
  const serviceEnvLabel = hosted ? "the units' environment" : "your environment file";
  const serviceEnvFile = hosted ? join(homedir(), ".env") : READ_ENV_PATH();
  // A HOSTED BOX WHOSE UNIT ENVIRONMENT COULD NOT BE READ ANSWERS `null`, NEVER `fileEnv`. Falling back
  // to the CLI's file there would reproduce this defect exactly, and silently — `unitEnvironment`
  // already distinguishes a failure to look, and the door check below refuses to claim a lockout on one.
  // With no units the services are the children of `clearotron start` and read the same settings file, so a file that
  // could not be read leaves what they read unknown, exactly as unreadable units do.
  const serviceKnown = hosted ? unitEnv?.known === true : !settingsUnread;
  const serviceFileEnv = hosted ? (unitEnv?.known === true ? unitEnv.env : null) : (settingsUnread ? null : fileEnv);
  const effectiveForService = (k, names = [k]) => {
    for (const name of names) {
      if (present(process.env[name])) return { v: process.env[name], from: "environment", name };
      if (serviceFileEnv && present(serviceFileEnv[name])) return { v: serviceFileEnv[name], from: serviceEnvLabel, name };
    }
    return null;
  };
  // WHAT THE SERVICES THEMSELVES READ, for the two judgements that decide whether a search runs: how they
  // pay, and "Will a search run?". On a machine with units, that is their file and nothing else: they run
  // with CLEAROTRON_NO_ENV_FILE=1, so doctor's shell never reaches them. Layered as effectiveForService
  // layers it, a cloud switch this shell exported for its own use was judged the services' own, and doctor
  // reported "a search is refused" on services that ran; a billing word here asked them for a key they did
  // not need. With no units, the services are the children of `clearotron start` and inherit its shell, so
  // effectiveForService is the true answer there.
  const servicesRead = (k) => (!hosted ? effectiveForService(k)
    : serviceFileEnv && present(serviceFileEnv[k]) ? { v: serviceFileEnv[k], from: serviceEnvLabel, name: k } : null);
  // THE WEB-RESEARCH CHOICE AS THE WORKER READS IT. On a machine with units the worker takes it from the units' file,
  // and from the command line's when the units' has none (web-research-files.mjs), so it is read here by the worker's
  // own reader: read from the units' file alone, doctor reported a search refused for a choice the worker ran on.
  const researchChoice = (() => {
    const read = servicesRead(WEB_RESEARCH_SETTING);
    if (read) return { v: String(read.v).trim(), from: read.from };
    if (!hosted || !serviceFileEnv) return null;
    const v = String(withWebResearchFromFiles({}, { how: { kind: "units", file: serviceEnvFile }, cliFile: settingsPath })[WEB_RESEARCH_SETTING] ?? "").trim();
    return v ? { v, from: shownPath(settingsPath) } : null;
  })();

  // ON A MACHINE WITH UNITS THIS SECTION DESCRIBES THE SERVICES: which AI, which program, how they pay. They read their
  // own file and search their own PATH (servicesRead, above), so a shell that chose another AI says nothing about them,
  // and a file that cannot be read is a failure to look, never a reason to answer from this shell. With no units, the
  // services are the children of `clearotron start`, and this command's configuration is theirs.
  const engineRead = (k, names = [k]) => (hosted ? servicesRead(k) : effective(k, names));
  /** The environment a stage's program would see: `keys` as engineRead reads them, and on a machine with units, the units' PATH and none of this shell's values for those keys. */
  const engineEnvOf = (keys = []) => {
    const env = { ...process.env };
    const unitsPath = hosted ? unitValue(unitEnv, "PATH").value : null;
    if (unitsPath) env.PATH = unitsPath;
    for (const k of keys) {
      if (hosted) delete env[k];
      const e = engineRead(k);
      if (e) env[k] = e.v;
    }
    return env;
  };
  const engSel = engineRead("CLEAROTRON_AI");
  const engineId = String(engSel?.v ?? DEFAULT_ENGINE_ID).trim().toLowerCase();
  const engSpec = ENGINE_BINARIES[engineId];

  // ONE READER FOR THE REGISTER AND THE RESEARCH KEY, the services' own. Only a machine with units has a
  // second environment to read; with no units, the services are started from this command's own file, and
  // `effective` has always read and labelled exactly that.
  const serviceValue = hosted ? effectiveForService : effective;

  // ── WHAT THE OPENING NEEDS FROM THE ENGINE SECTION, READ BEFORE IT ─────────────────────────────────
  //
  // The opening runs the turn on the copy that resolves. Both are read here, once, and the Engine section still
  // prints every line about them. `engineJudged` is that section's own condition: it judges nothing when
  // the units' environment cannot be read, or when CLEAROTRON_AI names no engine this driver ships.
  const engineJudged = serviceKnown && !(engSel && !engSpec);
  // WITH NO AI CHOSEN THERE IS NO ENGINE TO JUDGE. `engineId` falls back to the code's default, and the
  // default is not a choice: every search is refused until one is made (run-requirements.mjs, the engine row
  // of `runRequirements`). Everything this section read off that default described an AI nobody chose: a
  // machine with only Codex was told no `claude` was on its PATH, a ticked billing line named the default's
  // subscription, and --probe-engine spent a turn proving the default and called the install ready. Measured
  // on a fresh install of 0.5.1-beta.0, 2026-11-07. So the program, the probe and the billing are read
  // only for an AI that is chosen, and a machine with none is in demo mode: nothing it has chosen can run.
  const engineChosen = engineJudged && !!engSel;
  // — through `effective`, so the engine binary is found under whichever spelling is set. Read
  // literally, this reported a configured binary as missing on any install the wizard had written.
  const binEff = engineChosen ? engineRead(engSpec.env, [engSpec.env]) : null;
  // The engine's own fallback word is the default spelled out (resolveEngineProgram), so a setting of
  // `claude` is not a configuration that can be wrong: it asks PATH, then the copy Clearotron installed.
  const binSet = engineChosen && !!binEff && String(binEff.v).trim() !== engSpec.fallback;
  const binSetting = engineChosen ? (binEff?.v || engSpec.fallback) : null;
  const bin = engineChosen ? resolveEngineBin(binSetting, { engine: engineId, env: engineEnvOf() }) : null;
  // How the mode is read, and why its environment is normalised first, is the Engine section's note
  // WHICH MODE THIS INSTALL IS IN.
  const invEnv = engineChosen
    ? engineEnvOf(["CLEAROTRON_AI", ...Object.values(ENGINE_BINARIES).flatMap((x) => [x.env, x.authEnv, x.apiKeyEnv])].filter(Boolean))
    : null;
  const installMode = !engineJudged ? null : engineChosen ? engineMode(engineInventory(invEnv)) : ENGINE_MODES.DEMO;
  // THE COMMAND THE READER CAN TYPE FROM HERE, as the demo line names its own. A bare `clearotron` is not
  // on PATH for an install run from npx, and now that the engine program comes with the install this is
  // the line most installs see first. The opening prints it when it leads and the Engine section prints
  // it otherwise; null where that section would print the demo lines instead.

  // ONE TURN, WHEREVER IT RUNS. The engine as a RUN would see it (engineEnvOf). Only the engine-selection
  // keys — the probe must bill exactly the way this machine bills and moves no other variable. The auth
  // variables ride this list for the same reason CLEAROTRON_AI does: without them the probe bills the way
  // the AMBIENT environment says rather than the way this .env says, and "proven" would name a way of
  // paying that no run takes.
  //
  // THE CREDENTIALS RIDE IT TOO, and did not. This was a second copy of the list `applyEngineEnv`
  // applies, and it had dropped the API key and the headless token — so a token kept only in this
  // install's .env never reached the probe, which then reported the engine signed out while the same
  // token exported into the shell proved it. `engineEnvKeys` is the probe's own list: the copy that is
  // filled is now the copy that is applied.
  const runTurn = async () => {
    const v = await probeEngineTurn({ env: engineEnvOf(engineEnvKeys()) });
    probeTurnRan = v.ok || v.basis !== "config";
    return v;
  };
  /** What a turn's verdict prints, wherever the turn ran. */
  const sayTurn = (v) => {
    if (v.ok) {
      ok(`${engineId} completed a turn — binary, credential and model access all work`);
      const served = servedLine(v);
      if (served) info(served);
      // The ONLY route to READY. Everything else in this block reads the filesystem, and a signed-out
      // CLI passes every filesystem test there is — which is why this line is here and not above.
      ok("MODE: engine ready — proven by the turn just spent, not inferred from a file being executable.");
    }
    else {
      problem(probeFailureText(v));
    }
  };

  // ── WILL A SEARCH RUN? — THE ORDER-TIME GATE'S OWN QUESTION, OF THE ENVIRONMENT A RUN WILL HAVE ──
  //
  // Every section reads one requirement from YOUR shell and this command's .env. A search is refused by
  // a different reader: `orderTimeRefusal`, at order time, against the runner's environment — a
  // background unit's, on a machine that has them. So this command could pass an install the run then
  // refused: it found `claude` on this shell's PATH while the unit, which has no such PATH, was refused
  // for an engine path it had never been given. Asking the gate's own authority of the units' environment
  // is what makes an install this command passes one that can run. `blocking`, not `problem`: an install
  // that is not configured yet is unfinished rather than broken, and the exit status keeps that contract.
  //
  // ASKED ONCE, BEFORE ANYTHING ELSE IS PRINTED, because the opening is its answer. `atOrder` is null
  // when the units' environment could not be read; sayWillASearchRun prints the section wherever it goes.
  const tables = { registers: PROVIDERS, engines: ENGINE_BINARIES, defaultEngine: DEFAULT_ENGINE_ID, resolveEngine: resolveEngineProgram };
  const atOrder = (() => {
    if (!serviceKnown) return null;
    // UNTIL NOTHING NEW IS NAMED: which names a run needs depends on values read in the pass before. The
    // register and the engine name their credentials, their program and the billing word; a billing word of
    // `cloud` names the cloud switches and the gateway address; a switch found becomes the blocking row, and
    // the cloud's other settings are named only where the view already holds them. Two passes stopped before
    // the billing word was read, so a machine that pays through a cloud account was checked as a subscription
    // one and its missing switch went unreported. It stops at the first pass that finds no new value: the names
    // asked for depend only on the values found, so the next pass would ask for the names this one just read.
    const view = {};
    // Read as the services read it (servicesRead): a value in this shell never reaches a unit.
    const fill = (names) => { for (const n of names) { const e = servicesRead(n); if (e) view[n] = e.v; } };
    fill([REGISTER_ENV, ENGINE_ENV]);
    if (researchChoice) view[WEB_RESEARCH_SETTING] = researchChoice.v;
    let before;
    do { before = Object.keys(view).length; fill(runRequiredNames(view, tables)); } while (Object.keys(view).length > before);
    // AND THE PATH THE SERVICES SEARCH, so the engine's program is looked for where a run looks for it.
    // The view held the settings and no PATH, so a `claude` on the services' PATH, with no path setting and
    // no copy installed by setup, was reported as a search refused while the run found it and ran. On a
    // machine with units that PATH is the units' own (every unit sets it, with `%h` for the home, which the
    // unit reader expands); never this shell's, which the units do not inherit. With no units, the
    // services are the children of `clearotron start`, which inherit the PATH of the shell it runs in.
    const servicesPath = hosted ? unitValue(unitEnv, "PATH").value : process.env.PATH;
    if (servicesPath) view.PATH = servicesPath;
    return missingRequirements(view, tables).atOrder;
  })();
  const sayWillASearchRun = () => {
    say("\n  Will a search run?");
    if (!serviceKnown) {
      info("the units' environment could not be read, so what a search would be refused for is NOT checked here — a failure to look is not a clean result");
    } else if (atOrder.length) {
      const named = rowsToName(atOrder);
      blocking(`a search is refused until ${named.length === 1 ? "this is" : "these are"} set in ${serviceEnvLabel}: ${named.map((r) => r.name).join(", ")}`);
      for (const r of named) info(`  ${r.name} — ${r.why}`);
    } else ok(`nothing a search is refused for at order time is missing from ${serviceEnvLabel}`);
  };
  const sayResearch = () => {
    if (!hosted && !serviceKnown) return;   // the settings file the services read could not be read; the opening says so
    say("\n  Research provider");
    // The same reader as the register, for the same reason: this is a key the services use.
    const px = serviceKnown ? serviceValue("PERPLEXITY_API_KEY") : null;
    if (serviceKnown && researchChoice)
      (WEB_RESEARCH_SERVICES.includes(researchChoice.v.toLowerCase()) ? ok : info)(`${WEB_RESEARCH_SETTING}=${researchChoice.v} (${researchChoice.from})`);
    if (!serviceKnown) info("the units' environment could not be read, so whether the services hold PERPLEXITY_API_KEY is not judged here — a failure to look, not a finding");
    else if (!px && researchChoice?.v.toLowerCase() === "own") info("PERPLEXITY_API_KEY is not set — not needed while web research is the AI's own search");
    else if (px) ok(`PERPLEXITY_API_KEY present (${px.from}) — presence only; add --probe-providers to prove it answers`);
    else info(`PERPLEXITY_API_KEY is not set — ${RESEARCH_PROVIDERS.perplexity.absentMeans}`);
  };
  return { fileEnv, settingsPath, settingsUnread, unjudged, unitDir, startPaths, hosted, unitEnv, effective, serviceEnvLabel, serviceEnvFile, serviceKnown,
    serviceFileEnv, effectiveForService, servicesRead, engineEnvOf, engSel, engineId, engSpec, serviceValue,
    engineChosen, binSet, binSetting, bin, invEnv, installMode, runTurn, sayTurn, atOrder,
    sayWillASearchRun, sayResearch, turnRan: () => probeTurnRan };
}

async function sayOpening({ hosted, serviceKnown, settingsUnread, engineId, engineChosen, bin, runTurn, sayTurn, atOrder,
  sayWillASearchRun, sayResearch }) {
  // ── THE OPENING: WHETHER A SEARCH CAN RUN, WHAT STOPS IT, AND THE NEXT ACTION ─────────────────────
  //
  // A newcomer reads this command from the top, and the top was its path and its build: the answer to
  // "can this install search" sat halfway down, a screen away from the command that changes it (measured
  // on a packaged install, 2026-11-06: line 52 of 100). So the answer comes first, and every section
  // below keeps every line it had.
  //
  // ON A MACHINE WITH NO UNITS WHOSE SEARCH IS REFUSED, the opening is the refusal the portal gives the
  // person who runs the install, from the same composer (cannotSearchYet), with the command as it is
  // typed from here. A machine with units is not told that: its services read `~/.env`, which setup does
  // not write, so running setup alone would not reach them. A refusal with no words for what is missing
  // has no such sentence, and opens as every other state does.
  //
  // EVERY OTHER STATE OPENS WITH "Will a search run?" ITSELF, then, on an install that can search, the turn
  // that answers whether its engine is signed in. The turn
  // is announced before it spends anything, and above the heading: a line that starts a section would end
  // "Will a search run?" for any reader that splits this output at its headings.
  //
  // "Research provider" comes second in every state: it is the one setting that stops three of the four
  // searches and that the order-time answer does not cover.
  const missingWords = serviceKnown && atOrder.length ? whatIsMissing(atOrder) : "";
  const leadIsTheRefusal = !hosted && missingWords !== "";
  const turnLeads = serviceKnown && atOrder.length === 0 && engineChosen && bin.executable && !bin.relative;
  // ONE LINE, AS EVERY LINE BELOW IS, and the terminal wraps it. Wrapped here at spaces, it broke the command
  // apart wherever the install's path made a long word: `cd <path> && npx clearotron install` on three lines.
  //
  // AND IT SAYS TO RUN `start` AGAIN ONLY WHILE ONE RUNS THAT SETUP REACHES. A foreground `clearotron start` reads
  // its settings file when it starts, so after setup it must be run again; with none running, setup is the whole
  // remedy. A demo's start reads no install's settings, and a start whose record names no settings file read
  // none, so setup does not reach either. The record is the one `clearotron status` reads; `start` writes `envFile`.
  const { readRunning } = await import(pathToFileURL(join(REPO, "shared", "running-start.mjs")).href);
  const startRunning = leadIsTheRefusal && readRunning().some((r) => !r.demo && typeof r.envFile === "string" && r.envFile !== "");
  // A SETTINGS FILE THE SERVICES READ AND THIS COMMAND COULD NOT is the opening, and the verdict's first line: until it
  // is read, what a search needs is not known either way.
  const refusal = !hosted && settingsUnread ? settingsUnread
    : leadIsTheRefusal ? cannotSearchYet(missingWords, invoke("install"), startRunning ? { kind: "start" } : null) : null;
  if (refusal) say(`  ${refusal}`);
  else {
    let turn = null;
    if (turnLeads) {
      say(`  ${probingLine(engineId)}`);
      turn = await runTurn();
    }
    sayWillASearchRun();
    if (turn) sayTurn(turn);
  }
  sayResearch();
  return { leadIsTheRefusal, refusal, turnLeads };
}

async function sayDeployment({ fileEnv, hosted, unitEnv }) {
  // — CURRENT, not just configured. Printed first among the sections about this install's build,
  // because a stale deployment makes every line below it a report about the wrong build. The opening
  // and the research key come before it, because a newcomer's first question is whether a search runs.
  say("\n  Deployment");
  const cur = deploymentCurrency();
  if (cur.state === "current") ok(`up to date with ${cur.upstream} as of the last fetch`);
  else if (cur.state === "behind") {
    problem(`${cur.behind} commit(s) behind ${cur.upstream} as of the last fetch — run \`${invoke("update")}\``);
  } else if (cur.state === "no-upstream") info("this branch tracks no remote, so there is nothing to be behind");
  // SAYS IT WAS TOLD. A reader must be able to see the assumption in the output rather than infer it
  // from a silence — a doctor that quietly answers a question it was handed is the shape this whole
  // surface exists to refuse.
  else if (cur.state === "pinned") info("pinned checkout (CLEAROTRON_DOCTOR_ASSUME_PINNED), so there is nothing to be behind");
  else if (cur.state === "not-a-checkout") {
    // A PACKAGED INSTALL CAN STILL NAME ITS CODE. `not-a-checkout` is the permanent
    // state of every registry install, and "this run's code cannot be named" is not something a customer
    // install should say forever. `prepack` stamps the commit into `build-info.json` and it ships, so the
    // commit is readable here — but it is read from a FILE THE ARCHIVE CARRIES, not from a live checkout,
    // and those are not the same evidence. The line says which one it had, because a reader who cannot
    // tell them apart cannot tell a stamped archive from a verified tree.
    const packed = packagedBuild();
    if (packed) info(`packaged install of ${packed.commit.slice(0, 8)} (v${packed.version}), named from the `
      + "archive's own build-info.json rather than from a checkout — currency is not a question this can answer");
    else info("not a git checkout, so currency is not a question this can answer");
  }
  else warn("could not tell whether this deployment is current");
  if (cur.state !== "not-a-checkout" && cur.state !== "no-upstream" && cur.state !== "pinned") {
    info("this does not fetch — the count is against the last fetch, not against the remote right now");
  }

  // ── WHICH BOX THIS IS, NAMED OUT LOUD ───────────────────────────────────────────────────────────
  //
  // `CLEAROTRON_BOX` is how a deployment names itself; `shared/deployment-box.mjs` says it is never
  // inferred from the account, the checkout or the port, because all three correlate with the answer
  // and none of them IS the answer. But nothing here printed it, so an unset or misspelled value left
  // doctor exiting 0 and ending "Nothing wrong with what is configured" — the one check that would
  // catch a deployment lying about itself was the one check that did not report.
  //
  // FOUR STATES, NOT THREE. Set, unset and unrecognised are the three the requirement names. The
  // fourth is a hosted box whose unit environment COULD NOT BE READ, and calling that "unset" would
  // claim the file says nothing when it was never read — absence reported as a finding, in the section
  // whose entire job is to make the box visible. `couldNotDetermine` already exists for exactly this
  // and is what the token and URL checks below use.
  //
  // THE VALUE COMES FROM THE FILE THE UNITS LOAD, never from this command's shell, and the two can
  // disagree: an operator with CLEAROTRON_BOX exported in their own environment would otherwise read
  // their own shell back and call it the deployment's identity. The shell is reported only when it
  // CONTRADICTS the file, because that disagreement is itself a finding.
  //
  // The allowlist is imported rather than re-typed. Two inline copies agree on the day they are
  // written and drift afterwards, which is the reason that module exists at all.
  const boxSource = hosted ? "the units' environment" : "your environment file";
  const boxFileEnv = hosted ? (unitEnv?.known === true ? unitEnv.env : null) : fileEnv;
  if (hosted && unitEnv?.known !== true) {
    warn(couldNotDetermine("CLEAROTRON_BOX", unitEnv));
  } else {
    const raw = (boxFileEnv?.CLEAROTRON_BOX ?? "").trim();
    // THE ACCEPTED NAMES ARE NEVER PRINTED. They are the names of the deployments this build was made for,
    // and the line offered them to a newcomer to name their own machine after (measured on a fresh install
    // of a beta, 2026-11-03). An install without units says nothing of an unset name: nothing there reads
    // it. Installed units are told, because the services read it, and `start --background` installs the
    // same units a hosted deployment runs, from the same renderer, so nothing here can tell the two apart.
    if (!raw) {
      // AN ABSENCE IS NOT A MISCONFIGURATION, and this command already separates the two — a machine
      // nobody has configured yet has no name, legitimately, and `--check` on one exits 0 by contract.
      // Reported so it is visible rather than silent, which is the whole requirement. At `·`, in plain
      // words, because the reader most likely to see it is a newcomer after `start --background`, who
      // has nothing to set: a `!` there said the rest of the report could not be trusted and gave them
      // nothing to do (measured on a fresh install of a beta, 2026-11-04). Raising it to `✗` made every
      // unconfigured machine fail its own acceptance arm.
      if (hosted) info(`no CLEAROTRON_BOX in ${boxSource}. Only Clearotron's own servers set it, to name `
        + "themselves; an install of your own leaves it unset");
    } else if (!DEPLOYMENT_BOXES.includes(raw)) {
      problem(`CLEAROTRON_BOX is "${raw}" in ${boxSource}, which is not a box this build knows. `
        + `An unrecognised name reads as NO box everywhere it is `
        + "consulted, which is quieter than a wrong one and just as wrong");
    } else {
      ok(`this box names itself "${raw}", from ${boxSource}`);
      const shell = (process.env.CLEAROTRON_BOX ?? "").trim();
      if (shell && shell !== raw) {
        warn(`your shell says CLEAROTRON_BOX="${shell}", which disagrees with ${boxSource}. The running `
          + "service goes by the file; your own commands go by the shell, so the two would report "
          + "different boxes for the same machine");
      }
    }
  }

  // ── THE TWO FILES MAY DISAGREE ABOUT THE DOOR ────────────────────────────────
  //
  // They are disjoint by design and are SUPPOSED to differ about paths, ports and secrets. What must
  // never differ is the door: a box whose two files name different auth modes, or different audiences,
  // has a sign-in pointing at the wrong tenant depending on which process answered — and that fails as a
  // SUCCESSFUL LOGIN rather than as an error, which is why it is said here rather than left to whoever
  // compares the files by eye.
  const diverged = (() => {
    try {
      return doorDivergence({
        repoText: readFileSync(READ_ENV_PATH(), "utf8"),
        homeText: readFileSync(join(homedir(), ".env"), "utf8"),
      });
    } catch { return []; }   // one file absent is the ordinary case and says nothing
  })();
  for (const d of diverged)
    warn(`${d.key} differs between ${ENV_PATH} (${d.checkout}) and ${join(homedir(), ".env")} `
      + `(${d.units}). Those two files configure different processes, and the second is what the `
      + "services run with — so the door a caller meets depends on which one answered.");
  // — a current checkout is not a current deployment. Reported separately because it is a
  // separate fact, and because "up to date" beside a service running last week's code is a lie of
  // omission rather than a wrong number.
  const running = programsOnAnOlderTree();
  if (running.state === "older-tree") {
    warn(`${running.programs.length} running program(s) started before this checkout last moved — they are `
      + "executing the previous tree until restarted:");
    // The program to restart, never its arguments (design, 2026-11-27).
    for (const pr of running.programs.slice(0, 6)) say(`      pid ${pr.pid}${pr.program ? `  ${pr.program}` : ""}`);
    if (running.programs.length > 6) say(`      … and ${running.programs.length - 6} more`);
    say("      Restart whatever supervises them; this command does not, because which supervisor owns");
    say("      them is a property of your deployment and not of this checkout.");
  } else if (running.state === "unknown") {
    // A PACKAGED INSTALL HAS NO TREE TO BE BEHIND. npm replaces the whole package on an update, so this
    // question belongs to a checkout, and on a package it is a `!` nothing can ever clear.
    if (PACKAGED) info("running programs against a checkout's tree: not applicable to a packaged install");
    else warn("could not tell whether running programs are on the current tree");
  }

  // ── AND THE MORE DANGEROUS ANSWER: A DIFFERENT TREE, NOT AN OLDER ONE ──────────────────────────────
  //
  // The block above asks whether a process predates this checkout's last move. This asks whether it is
  // executing a DIFFERENT checkout entirely, which is what `clearotron connect` used to cause silently
  // by writing CLEAROTRON_CHECKOUT_DIR from whatever tree it was run in. Such a process keeps serving
  // until it restarts and then cannot start at all — and deleting the tree it runs from does the same,
  // irrecoverably. Both surface at the next reboot, long after the cause.
  const userUnitDir = join(homedir(), ".config", "systemd", "user");
  const entrypoints = (() => {
    try {
      return readdirSync(userUnitDir).filter((f) => f.startsWith("clearotron-") && f.endsWith(".service"))
        .map((f) => entrypointOf(readFileSync(join(userUnitDir, f), "utf8")).rel).filter(Boolean);
    } catch { return []; }
  })();
  const configuredTree = (() => {
    // THE FILE THE UNITS LOAD, not this checkout — the whole point is that the two can disagree.
    try { return parseEnvFile(readFileSync(join(homedir(), ".env"), "utf8")).CLEAROTRON_CHECKOUT_DIR ?? ""; }
    catch { return ""; }
  })();
  const elsewhere = programsFromAnotherCheckout({ table: processTable(), checkoutDir: configuredTree, entrypoints });
  if (elsewhere.state === "elsewhere") {
    warn(`${elsewhere.programs.length} running program(s) are executing a DIFFERENT checkout than the one `
      + `this install names (${configuredTree}). These are this account's own programs — another `
      + `account's install is not read and is never advised on. They keep working until they restart and then cannot `
      + "start at all; deleting the tree they run from has the same effect and no restart recovers it:");
    for (const pr of elsewhere.programs.slice(0, 6)) say(`      pid ${pr.pid}  ${pr.tree}`);
    if (elsewhere.programs.length > 6) say(`      … and ${elsewhere.programs.length - 6} more`);
    say("      Either point the install back at the tree they run from, or restart them onto this one.");
  } else if (elsewhere.state === "unknown") {
    if (PACKAGED && !configuredTree) info("running programs on a different checkout: not applicable to a packaged install");
    else warn(`could not tell whether running programs are on a different checkout: ${elsewhere.detail}`);
  } else if (elsewhere.state === "unplaced") {
    // PRINTED, because the alternative is silence that reads as a clean answer. Nothing here was placed
    // on a tree, which is not the same as everything being on the right one, and the reader is the only
    // one who can tell which of the two it is.
    say(`      running programs on a different checkout: ${elsewhere.detail}.`);
  }
}

async function sayNode() {
  say("\n  Node");
  const nodeV = nodeFloorVerdict();
  if (nodeV.ok) ok(`node ${nodeV.current}`);
  else problem(`node ${nodeV.current} — this engine needs ${nodeV.required} or newer; node:sqlite is not a built-in module before then`);
}

async function sayEngine({ hosted, serviceEnvFile, serviceKnown, servicesRead, engineEnvOf, engSel, engineId,
  engSpec, binSet, binSetting, bin, invEnv, installMode, runTurn, sayTurn, turnLeads }) {
  // With no units, the services read the settings file this command could not, so only the AI this command's own
  // environment chooses is known (it wins over the file); the rest is not, and the opening says why.
  if (!hosted && !serviceKnown) {
    if (!engSel) return;
    say("\n  Engine");
    if (!engSpec) problem(`CLEAROTRON_AI="${engSel.v}" (${engSel.from}) is not an engine this driver ships — one of: `
      + `${Object.keys(ENGINE_BINARIES).join(", ")}. The run refuses on this by itself (gateway.selectEngine); `
      + "nothing can be checked here until it names an adapter.");
    else ok(`${engineId} (${engSel.from}) — ${engSpec.label}`);
    return;
  }
  say("\n  Engine");
  // This block used to read CLEAROTRON_CLAUDE_PATH unconditionally, under the heading "Engine binary", on a
  // box that may be running codex — so it reported the wrong variable and could pass for the wrong
  // reason. Which engine is configured comes first now, and the binary is checked through THAT engine's
  // variable.
  // The mode of a machine that cannot start a search, said by both branches below that reach it.
  // NOTHING IS LIVE WHILE NOTHING RUNS: the line said the example report and the connection were "live right now" on a
  // machine running nothing (measured in a stranger walk of a beta, 2026-11-10). It names the command that shows them.
  const demoModeLine = () => "MODE: demo — new searches are unavailable. "
    + `\`${reachableCommand("demo")}\` shows the example report, its audit trail and the assistant connection, and needs no engine.`;
  if (!serviceKnown) {
    info("the units' environment could not be read, so which AI the services run is not judged here — a failure to look, not a finding");
  } else if (engSel && !engSpec) {
    problem(`CLEAROTRON_AI="${engSel.v}" (${engSel.from}) is not an engine this driver ships — one of: `
      + `${Object.keys(ENGINE_BINARIES).join(", ")}. The run refuses on this by itself (gateway.selectEngine); `
      + "nothing can be checked here until it names an adapter.");
  } else if (!engSel) {
    // WHAT THE ORDER-TIME CHECK SAYS, NOT WHAT THE CODE FALLS BACK TO. Every search is refused while the
    // services lack this (run-requirements.mjs, `runRequirements`, the engine row), whatever the default
    // below checks. Naming that default here read as "nothing to do", a few lines above "Will a search
    // run?" listing this very setting (measured on a fresh install of a beta, 2026-11-04). Asked of the
    // services' own reading (servicesRead), as that section asks it: on a machine with units, their file
    // may hold the value this command's file does not, and then no search is refused over it.
    const noAiChosen = !servicesRead("CLEAROTRON_AI");
    if (noAiChosen) info(`CLEAROTRON_AI is not set, so no AI is chosen, `
      + `and a search is refused until one is. \`${invoke("install")}\` asks which AI to use.`);
    if (noAiChosen) for (const line of installedProgramLines()) info(line);
    else info(`CLEAROTRON_AI is not set — the code default is ${DEFAULT_ENGINE_ID}, and one engine serves every stage of every run on this machine`);
    // AND NOTHING BELOW IT IS READ OFF THE DEFAULT (engineChosen, above the opening): no program, no payment
    // and no turn, which would all describe an AI nobody chose. The machine is in demo mode, and the way out
    // is the demo's own advice. With no AI chosen it names no one AI's program; where the services hold an
    // AI this command's file does not, it keeps the words it had.
    info(demoModeLine());
    for (const line of leaveDemoAdvice(noAiChosen ? null : engSpec)) info(line);
    // With no AI chosen it says why it did not prove one, where it used to print nothing at all.
    if (noAiChosen) info(`not probed — no AI is chosen. \`${invoke("install")}\` asks which AI to use.`);
  } else {
    ok(`${engineId} (${engSel.from}) — ${engSpec.label}`);

    // The line between an ABSENCE and a MISCONFIGURATION. Nothing set and no binary on PATH is a fresh
    // machine — reported, not failed. A variable that names something wrong is a configuration that
    // will fail at run time, and this is the cheap place to learn it. The program (`bin`) is resolved above
    // the opening, which needs it; this section still says everything about it.
    // WHICH COPY, AND ITS VERSION, because the machine's own install and the one Clearotron installed
    // are both legitimate and behave differently: the first updates itself, the second moves with
    // `clearotron update`. The version comes from the copy's own package.json when npm installed it.
    //
    // AND IS ASKED FOR WHEN THERE IS NONE TO READ, which is the ordinary case for a copy the machine
    // installed by another route — a vendor's native installer leaves no package.json. Doctor used to
    // stop there and print "version not read", which was honest and made the floor comparison below
    // unanswerable on the route most machines take: this command could not tell an operator whether
    // their own copy was new enough for the models a run asks for, which is the whole of what it was
    // asked to check.
    //
    // It is the same short call setup's engine menu already makes (menuVersion): `--version`, two
    // seconds, no session and no network. Doctor's one engine call is the only provider call it makes and the only
    // spend; nothing else on this machine is barred from being asked its own version.
    const versionOf = (b) => {
      if (b.version) return b.version;
      if (!b.executable || b.relative || !b.path) return null;
      try { return menuVersion(b.path) ?? null; } catch { return null; }
    };
    const seen = versionOf(bin);
    const copyWords = (b) => `${b.source === "installed" ? "the copy Clearotron installed"
      : b.source === "explicit" ? `set in ${engSpec.env}` : "on PATH"}${seen ? `, version ${seen}` : ", version not read"}`;
    // ── AND WHETHER THAT COPY IS NEW ENOUGH FOR THE MODELS IT WILL BE ASKED FOR ──────────────────
    //
    // The floor governed the copy setup INSTALLS and nothing else, and a copy already on the machine
    // wins over that one — so the route most machines actually take was the unchecked one. A program
    // below the floor does not fail: it refuses the newest model of a tier and serves the previous one,
    // and the search still finishes and the report still arrives. This is the cheap place to learn it.
    //
    // Three outcomes, because the comparison is three-valued: older, not older, and could not be
    // compared. The last is said rather than passed over — doctor's own contract is that a failure to
    // look is not a clean result — and it is the ordinary state for a copy the machine installed by
    // another route, where there is no package.json to read and doctor spawns nothing to ask.
    if (bin.executable && !bin.relative && olderThanFloor(seen, engSpec.floor) === true)
      problem(`${bin.path} — ${copyWords(bin)}. Clearotron needs ${engSpec.floor} or newer. ${belowFloorTail(engSpec, bin)}`);
    else if (bin.executable && !bin.relative) {
      ok(`${bin.path} — ${copyWords(bin)}`);
      if (olderThanFloor(seen, engSpec.floor) === null)
        info(`  Its version could not be checked against the ${engSpec.floor} Clearotron needs.`);
    }
    // A copy that is there and cannot run is a broken install, not an absence: the vendor's placeholder
    // left by an install that skipped its step, most often. Named with the reason and the fix.
    else if (!binSet && bin.rejected?.length) problem(`no usable \`${engSpec.fallback}\`: ${bin.rejected.map((x) => `${x.path} is ${x.why}`).join("; ")}`);
    // The FACT only. It used to carry "install it for a real run (`npm run example` needs no engine)",
    // which is the absence framing was filed about — and it now says half of what the MODE line
    // below says, in worse words. One statement of a state, in the place that states states.
    else if (!binSet) info(`no \`${engSpec.fallback}\` on PATH, and Clearotron has not installed one`);
    // Relative is reported BEFORE not-executable. A relative path that also does not resolve from the
    // current directory would otherwise be reported as a missing file, sending the reader to check the
    // file — and the file is usually fine. The relativity is the defect.
    else if (bin.relative) problem(`${engSpec.env}="${binSetting}" is RELATIVE — stage subprocesses run with cwd set to the run directory, so it will not resolve there. Use an absolute path (${bin.path} from here)`);
    else if (!bin.path) problem(`${engSpec.env}="${binSetting}" resolves to nothing on PATH`);
    // The resolver's reason, not a fixed phrase: the vendor's placeholder IS an executable file, and "not an
    // executable file" sent the reader to check a permission that was fine.
    else problem(`${engSpec.env}="${binSetting}" → ${bin.path} is ${bin.rejected?.[0]?.why ?? "not an executable file"}`);
    // SAID AFTER THE CHAIN ABOVE, AND OUTSIDE IT. This block is one if/else-if ladder, so a statement
    // placed between two of its clauses re-parents every clause below onto the new `if` — measured:
    // it made doctor report an executable mock binary as "not an executable file", because the ladder's
    // tail became the else of THIS condition. Said whether or not a binary was found: under WSL a
    // Windows build on the appended PATH is passed over, and if a Linux one was found the reader still
    // needs to know which of the two they have, while if none was, "no binary" over a machine whose own
    // `which` prints one is a refusal nobody can act on.
    const shimNote = windowsShimNote(bin.skipped, engSpec.fallback);
    if (shimNote) info(shimNote);

    // ── — WHICH MODE THIS INSTALL IS IN, said as a mode rather than as a list of absences ──────
    //
    // Everything above reports what is or is not resolvable. A first-time reader cannot tell a
    // DELIBERATE limited mode from a botched install by reading that, and the lines they meet on a
    // clean box — "install it for a real run", "a real run will refuse" — describe only what they do
    // not have. `npm start` seeds an example report into the pool, so the no-engine state is a product
    // someone can use: a portal with a finished clearance in it, its audit trail, and MCP. Everything
    // works except starting a NEW run.
    //
    // ASKED OF engineInventory, WHICH IS THE ONE COMPUTATION. This block used to be the only place the
    // state was worked out, and flag-snapshot.mjs worked it out again from the same table — two copies
    // of one answer, which is the shape was filed about, one level up from where it landed. The
    // diagnostics above stay: the inventory collapses absent / not-executable / relative / win32 into a
    // single bit on purpose, and which one it is is exactly what a reader needs from THIS command.
    //
    // THE ENV IS NORMALISED FIRST, and that is not a formality. `preflightEngineBinary` reads
    // `env[spec.env]` — the CURRENT spelling only — and this file is deliberately not a CLI entry, so
    // the alias layer has not run here. Handed raw process.env it would miss a binary configured
    // under the legacy name and report DEMO on a box that has an engine.
    //
    // `invEnv` and `installMode` are read that way above the opening, which needs the mode for its sign-in line.
    if (installMode === ENGINE_MODES.DEMO) {
      info(demoModeLine());
      // NAMES THE COMMAND, AND THE RESTART. The settings page says both now, and a doctor that named
      // the program but not how to install it — or that left out the restart, which is what actually
      // unsticks a reader who has just installed it — would be the third opinion this issue exists to
      // remove. Same words on all three surfaces, taken from the same table.
      // THE WAY OUT IS NOT THE SAME ON EVERY PLATFORM, and on the one where it differs the standard
      // advice is a loop: a Windows reader is told to install a CLI they may already have, and then to
      // restart a service — neither of which can change the answer, because the refusal is about the
      // platform rather than the binary. Naming WSL2 is the only instruction that ends this state.
      for (const line of leaveDemoAdvice(engSpec)) info(line);
    }

    // AND WHETHER THE ENGINE AGREES, which is a different question from the one above and the reason an
    // outside user gave up on this product. This command reads its OWN environment; the portal's New
    // clearance screen reads what the engine recorded when it last started. Both were right and they
    // said opposite things, so a reader who checked the confident-looking one first was told the engine
    // was fine while no search would start. Reported here in the same words the configuration page uses,
    // because a doctor that cannot see a contradiction the product ships with is the wrong doctor.
    try {
      const { readFlagSnapshot, postureDisagreement } = await import("../driver/flag-snapshot.mjs");
      // THE READ-SIDE ACCESSOR, because this is a read: `config.poolRoot` throws on a box with no pool
      // configured, and `readFlagSnapshot(null)` already answers "no capture" for exactly that case.
      const snap = readFlagSnapshot(config.poolRootOrNull);
      const rows = snap
        ? postureDisagreement(snap, { flags: {}, engine: engineInventory(invEnv) })
        : null;
      // NULL IS NOT AGREEMENT and neither is an empty pool — a box with no capture has nothing to
      // disagree with, and saying so beats printing a clean bill nobody measured.
      const clash = (rows ?? []).find((r) => r.what === "engine program");
      if (clash) problem(programDisagreement(clash, { hosted, setting: engSpec?.env, file: serviceEnvFile }));
    } catch (e) {
      // WHAT ACTUALLY REACHES THIS CATCH, established by driving it rather than by reading it.
      //
      // Not a box with no pool: `poolRootOrNull` answers null and `readFlagSnapshot(null)` answers null,
      // neither throwing. And NOT an unreadable capture either — `readFlagSnapshot` has its own try and
      // returns null for a corrupt file, so a damaged capture is already indistinguishable from an absent
      // one by the time this code sees it. That is worth knowing and is not this change's to fix.
      //
      // So this catch covers an import that has broken or an unexpected throw out of the comparison —
      // the check having stopped running. A doctor silent about its own failure is the defect the rest of
      // this change is about, an absence rendered as a clean bill, so it says so. A caution rather than a
      // problem: the engine may be perfectly fine and it is this check that is broken.
      info(`Could not compare this machine against what the engine last recorded. `
        + `That comparison is what catches a settings page reading healthy while a search will not start, `
        + `so this run has not checked it either way.`);
    }

    // item 5 — WHICH BILLING LANE, reported rather than left to be inferred from a variable's
    // absence. `--check` named the engine and its binary and never said how the box pays, so the two
    // states that matter — metered per token, or drawn against a subscription — were indistinguishable
    // in the one command a reader runs to find out what they have configured.
    //
    // Asked of `resolveAuthMode`, not of the raw variable, because the default is the answer for most
    // boxes and a reader needs the RESOLVED lane. Its refusal (api-key mode with no key) is reported
    // here as the problem it is: that .env cannot run a stage, and finding out at `--check` is the
    // entire point of the command.
    try {
      // The same construction as the probe env below, from the same list: the environment as a RUN would
      // see it, with the .env's values overlaid for the keys an engine spawn is made of. The cloud's names
      // are on it, because with the billing word read from the file and a cloud's switch left to the shell,
      // a cloud file that runs would read as refused.
      const envForResolve = engineEnvOf(engineEnvKeys());
      const line = billingLine(engineId, envForResolve);
      const here = { say: { ok, info, problem }[line.kind], text: line.text };
      // A TICK IS A CLAIM ABOUT SOMETHING THAT RESOLVED. Measured on a clean container with no reasoning
      // CLI and no settings file: the Engine block said demo mode, no program on PATH, nothing to probe —
      // and this line still printed a green tick for a billing mode. `billingOf` answers from the default
      // when nothing is set, and the default is not a fact about this machine.
      //
      // So where no engine program resolves, the same words are INFORMATION rather than a tick. Nothing
      // is wrong, which is why it is not a warning either: the rest of that run reads honestly, and this
      // was the only line claiming a verdict it had not reached.
      const engineResolved = !!(bin?.path && bin.executable && !bin.relative);
      (engineResolved || here.say === problem ? here.say : info)(here.text);
    } catch {
      problem(billingUnresolved());
    }

    // An executable file is not a working engine, and this command says so rather than implying
    // otherwise by staying silent.
    if (installMode === ENGINE_MODES.DEMO) {
      // — DEMO HAS NOTHING TO PROVE. With nothing to spawn, "there is no usable binary to probe" would
      // tell the reader nothing they were not just told.
      info("nothing to probe in demo mode — the sign-in question arrives once a binary does.");
    } else if (!bin.executable || bin.relative) {
      info("not probed — there is no usable binary to probe. Fix the line above first.");
    } else if (!turnLeads) {
      // The turn runs here unless it ran for the opening; runTurn and sayTurn are the same either way.
      say(`\n  ${probingLine(engineId)}`);
      sayTurn(await runTurn());
    }
  }
}

async function sayHowToRun() {
  // ── HOW THIS READER REACHES US, before anything below tells them to type something (issue 1916) ──
  //
  // Every advice line in this report composes through invocationPrefix(), and until this issue that
  // helper could only choose between two spellings, both of which resolve only from inside the install
  // directory. Doctor is the surface where that bites hardest: it is what somebody runs when something
  // is already wrong, from wherever they happen to be.
  //
  // An absent shim is reported, not passed over. It is the state in which every command below names a
  // directory, and a reader who does not know that reads the `cd …` as clutter rather than as the
  // instruction it is.
  say("\n  How to run this");
  {
    const form = invocationForm();
    if (form.staleInterpreter) {
      // A TICK OVER AN UNCHECKED CLAIM IS THE FAILURE. The shim records the interpreter it was written
      // with; an nvm upgrade removes that path and the shim then dies in /bin/sh, which is exactly the
      // not-our-error this issue exists to stop. Doctor is the surface that must not say "works from
      // anywhere" over it.
      problem(`${form.shim} names an interpreter that is gone: ${form.staleInterpreter}`);
      info(`it will fail with a shell error, not ours — re-run \`${invoke("install")}\` to rewrite it`);
    } else if (form.form === "bare") ok(`\`clearotron\` is on your PATH (${form.shim}) — every command below works from anywhere`);
    else if (form.form === "shim-path" && form.shadowedBy) {
      warn(`a different \`clearotron\` is earlier on your PATH: ${form.shadowedBy}`);
      info(`this install's own is ${form.shim} — the commands below name it in full, so they reach THIS install`);
    } else if (form.form === "shim-path") {
      warn(`${form.dir} is not on this shell's PATH, so the bare \`clearotron\` will not resolve here`);
      info(`add it with: export PATH="${form.dir}:$PATH"${aLoginShellAdds(form.dir) ? "  — or open a new login shell" : ""}`);
    } else if (form.form === "npx-pinned") {
      info(`this is running from npm's npx cache, so the commands below name this version through npx (\`${form.prefix.trim()}\`), `
        + `which works from any directory and after npm cleans its cache; \`${invoke("install")}\` puts \`clearotron\` on your PATH`);
    } else if (form.shimKind === "ours-other-install") {
      warn(`${form.shim} is a shim for a DIFFERENT install (${form.otherInstall})`);
      info(`re-run \`${invoke("install")}\` to point the bare name at this one`);
    } else if (form.shimKind === "foreign") {
      warn(`${form.shim} exists and was not written by this product — the bare name is not ours here`);
    } else {
      info(`no \`clearotron\` on your PATH — re-run \`${invoke("install")}\` to put one there`);
    }
  }
}

async function sayEnvFile({ settingsUnread }) {
  say("\n  .env");
  if (settingsUnread) { problem(settingsUnread); return; }
  // ── THE FILE MOVED, SO ASK THE SAME QUESTION THE LOADER ASKS ─────────────────────────────────────
  //
  // `.env` now resolves to `~/.config/clearotron/.env`, and an install configured before that ruling has
  // it at the old path, where the loader still reads it. Doctor reporting "no .env" over a file every
  // command is reading would be the same defect this bundle fixes on the portal's health route: two
  // surfaces, one tree, opposite answers.
  const LEGACY_ENV_PATH = envLocalPath({ repoRoot: REPO, location: LEGACY_ENV_LOCAL_LOCATION });
  if (!existsSync(ENV_PATH) && LEGACY_ENV_PATH !== ENV_PATH && existsSync(LEGACY_ENV_PATH)) {
    // A WARNING, NOT A REFUSAL. This install works: the loader reads the old file and says so on every
    // command. What it is, is one `npm install` away from losing its credentials — actionable in one
    // move, so it is said loudly and rc stays 0, which is what rc 1 would cost every operator who
    // configured an install before today.
    warn(`your configuration is still at ${LEGACY_ENV_PATH}, which is read but no longer written`);
    info(`npm owns that directory and replaces it on an upgrade, credentials included. Move the file to `
      + `${ENV_PATH} — same contents — and nothing else changes.`);
    const mode = statSync(LEGACY_ENV_PATH).mode & 0o777;
    if (mode & 0o077) warn(`mode ${mode.toString(8)} — it holds credentials; 600 is the mode for that`);
  } else if (!existsSync(ENV_PATH)) {
    const lost = configurationLostToUpgrade({ envPath: ENV_PATH, installDir: resolve(REPO) });
    if (lost) {
      problem(`no .env at ${ENV_PATH}, and this install's data directories are all present under ${lost.base}`);
      info("an `npm install` in this project replaced the package tree and took the configuration with it — "
        + "npm owns that directory and makes no promise about files written into it. Nothing in "
        + `${lost.base} was touched: the reports, workspaces and queues are all still there.`);
      info(`it cannot happen again: configuration is written to ${ENV_PATH} now, which no upgrade replaces`);
      info(`re-run \`${invoke("install")}\` to write a new .env — it will ask the same questions, and the `
        + "answers that name those directories are the paths above");
    } else info(`none at ${ENV_PATH} — run: ${invoke("install")}`);
  } else {
    ok(`${shownPath(ENV_PATH)}`);
    const mode = statSync(ENV_PATH).mode & 0o777;
    if (mode & 0o077) warn(`mode ${mode.toString(8)} — it holds credentials; 600 is the mode for that`);
  }
}

async function sayConfigurationStore({ startPaths, hosted, unitEnv, effective, serviceEnvLabel, serviceEnvFile,
  serviceKnown, serviceFileEnv, effectiveForService, unjudged }) {
  // — WHERE CONFIGURATION RESOLVES FROM, and whether that is inside the checkout.
  //
  // Unset is a REPORTABLE STATE, not silence: unset means this install is running our bundled demo
  // customers and our doctrine, which is a fine way to start and a bad thing to discover later from a
  // clearance that used a framework the reader did not choose. Inside-the-checkout is worse than unset
  // and is called a problem, because it is the state whose cost only arrives at the next `git pull`.
  // Nothing in this section is known on a box with no units while every setting it reads sits in an unread file.
  if (!hosted && ["CLEAROTRON_CUSTOMERS_DIR", "CLEAROTRON_INSTRUCTIONS_DIR", "PROFILE_REPO_ROOT", "CLEAROTRON_RECIPES_DIR"].every(unjudged)) return;
  say("\n  Configuration store");
  {
    const inCheckout = (p) => isInsideCheckout(p, REPO);
    for (const [name, what] of [
      ["CLEAROTRON_CUSTOMERS_DIR", `customers resolve to the bundled demo roster IN ${THIS_TREE}`],
      ["CLEAROTRON_INSTRUCTIONS_DIR", `searches follow the product's own instructions, from ${THIS_TREE}`],
      ["PROFILE_REPO_ROOT", `the portal's profile editor commits INTO ${THIS_TREE}`],
    ]) {
      // — WHICH NAME THE READER IS TOLD IS NOT ONE QUESTION, IT IS TWO.
      //
      // "not set" is advice: it tells someone what to go and write, so it must name the CURRENT
      // spelling — the one §3 rules wins. Telling them to set a retired name is how a fresh install
      // ends up configured in a vocabulary that is on its way out.
      //
      // Every other line here reports what they ALREADY set, so it must name the spelling THEY used —
      // `e.name`, the one `effective` actually found. A reader who set the retired name and is told
      // about the current one cannot find the line they wrote; a reader who set the current name and is
      // told about the retired one goes looking for a variable they never touched. That second case is
      // the one measured, and it is why this is not a blanket rename.
      const e = effective(name);
      if (!e) { if (!unjudged(name)) info(`${name} is not set — ${what}`); continue; }
      if (!existsSync(e.v)) problem(`${e.name}=${e.v} (${e.from}) does not exist — this is a hard error at run time, not a fallback`);
      else if (inCheckout(e.v)) problem(`${e.name}=${e.v} (${e.from}) is INSIDE the checkout — edits here become local modifications to our files, and \`git pull\` will conflict`);
      else ok(`${e.name}=${e.v} (${e.from})`);
    }

    // ── AND WHAT THAT ACTUALLY RESOLVES TO, from the resolver the RUN uses ────
    //
    // The lines above report the VARIABLES. This reports the RESOLUTION, and it comes from
    // `profileStoreResolution()` in profiles.mjs — the same function that stamps every run's
    // `profile-store` journal line — so doctor and a run cannot disagree about where profiles come
    // from. Two readers, one derivation; a second implementation here would be a report that agrees
    // with itself.
    //
    // WHAT THIS CANNOT TELL YOU, said plainly because the incident turned on exactly this: doctor
    // reports THIS process's environment, and the process that executes runs is the supervisor. Those
    // were different for a day — the enqueue side had the store directories and the drain side had
    // none, every customer silently resolved to the bundled demo roster, and no operator running this
    // command by hand would have seen it. The authority for what a RUN used is that run's own
    // `profile-store` line, not this one.
    // With no units, where the store's setting is in a settings file that could not be read, which store this resolves
    // is not known. With units, the services' answer comes from their own file and still stands.
    if (hosted || !unjudged("CLEAROTRON_CUSTOMERS_DIR")) try {
      const mod = await import(`../driver/profiles.mjs?doctor=${Date.now()}`);
      const r = mod.profileStoreResolution();
      // The bundled roster's folder is part of the product, not a place to act on, so it is named, not shown.
      const where = r.situation === "bundled-fallback" ? "profiles resolve from THE BUNDLED DEMO ROSTER" : `profiles resolve from ${r.store}`;
      // ── ON A HOSTED BOX THE SERVICES' ANSWER COMES FIRST ────────────────────────────────────────────
      //
      // One run of this command reported the SAME variable as both set and unset, and concluded a
      // production box was a demo install:
      //
      //   ✓ CLEAROTRON_CUSTOMERS_DIR=$HOME/trademark/config/profiles (.env)
      //   · profiles resolve from …/node_modules/clearotron/driver/profiles — THE BUNDLED DEMO ROSTER,
      //     because CLEAROTRON_CUSTOMERS_DIR is unset.
      //
      // Both lines were honest about their own source and neither said what it was. The first reads this
      // command's env file; the second reads THIS PROCESS's resolution, and a CLI is started by a login
      // shell that carries none of the units' `EnvironmentFile`. The deployment was correct and served
      // the configured roster throughout.
      //
      // THE UNITS' ENV IS NOT PASSED INTO `profileStoreResolution`, deliberately. `PROFILES_OVERLAY_DIR`
      // is captured when profiles.mjs LOADS, so handing it the units' value would set `live` with no
      // `inForce` behind it — the `env-arrived-late` branch, whose remedy is "export it before the
      // process starts". True of this shell and precisely wrong as advice for a box whose units already
      // do. A second wrong answer is not an improvement on the first.
      //
      // So the two questions are answered separately and each is labelled: what the SERVICES resolve,
      // read from the file they load, and what THIS process resolved, which is a fact about a CLI.
      const svcCustomers = effectiveForService("CLEAROTRON_CUSTOMERS_DIR");
      if (hosted && serviceKnown) {
        if (svcCustomers?.v) {
          ok(`the services resolve profiles from ${svcCustomers.v} (${svcCustomers.from})`);
        } else {
          info(`the services resolve profiles from the bundled roster — CLEAROTRON_CUSTOMERS_DIR is not in `
            + `${serviceEnvFile}. Legitimate on a generic-defaults install, and what a misconfigured `
            + `deployment also looks like`);
        }
        // NAMED AS A CLI FACT, not printed as a verdict about the box. It is worth printing at all
        // because a reader debugging `clearotron run` by hand IS this process.
        info(`this command's own process ${where} — a CLI is not started by the units' EnvironmentFile, so `
          + "that differs by design and is not what a run uses");
      } else if (!hosted && svcCustomers?.from === serviceEnvLabel) {
        // NAMED IN THE ENV FILE ALONE, ON AN INSTALL WITH NO UNITS. `clearotron start` loads that file and
        // its services inherit the store; this command does not load it, so its own process fell back to
        // the bundled roster and printed that as the answer, one line below a ✓ for the same variable.
        ok(`the services resolve profiles from ${svcCustomers.v} (${svcCustomers.from})`);
        info(`this command's own process ${where} — it does not load ${serviceEnvFile}, so that differs by `
          + `design and is not what \`${invoke("start")}\` hands the services`);
      } else {
        if (r.situation === "overlay" && !r.findings.length) ok(`${where} — the configured store`);
        else if (r.situation === "bundled-fallback") info(`${where}, because CLEAROTRON_CUSTOMERS_DIR is unset. Legitimate on a generic-defaults install; a fallback either way, and it is what a misconfigured deployment also looks like`);
        else if (r.situation === "env-arrived-late") problem(`CLEAROTRON_CUSTOMERS_DIR is set in this environment but was not set when the profile module loaded, so it is NOT in force — ${where}. Export it before the process starts`);
        else problem(`${where} — ${r.detail}`);
      }
      if (hosted && !serviceKnown)
        info(`the units are installed but their environment could not be read (${unitEnv?.why ?? "no reason given"}) — `
          + "what the services resolve is not judged here, and the line above is this process's own answer");
      info("a search records which profiles it used in its own log — this command reports what the "
        + (hosted ? "units' file says, which the running services read at their own start"
          : `environment you are typing in and your environment file say, which \`${invoke("start")}\` reads at its own start`));
      // ── AND WHO IS ACTUALLY IN IT ─────────────────────────────────────────
      //
      // The line above names the STORE. An operator who has just configured one wants to know their
      // overlay took effect, and a path does not answer that — `brandowner add` even ends by telling
      // them "doctor will now resolve <key>", which until now doctor could not confirm.
      //
      // FROM THE SAME MODULE INSTANCE as the resolution above, deliberately: a second import would be a
      // second answer to "which store", and the whole point of this block is that there is one.
      //
      // A ROSTER THAT WILL NOT LOAD IS A FINDING, NOT A BLANK. loadProfiles throws for the WHOLE roster
      // on a cross-profile conflict — two brand owners claiming one domain — so the failure that most
      // needs reporting is exactly the one that produces no list. Reported by name; never as "none".
      try {
        const roster = mod.loadProfiles({ force: true });
        const keys = [...roster.keys()].sort();
        const demo = keys.filter((k) => roster.get(k)?.demoData === true);
        // `generic` is the universal fallback the module requires by name, not a brand owner somebody
        // onboarded — counting it would tell an operator with an empty store that they have one.
        //
        // A DEMO ACCOUNT IS NOT AN ONBOARDED OWNER EITHER, and until this line it was counted as one. A
        // fresh install used to ship the demo account into every roster, so `doctor` reported "1 brand
        // owner(s) resolve here: demo-brand-owner (DEMO DATA)" on a machine where nobody had onboarded
        // anything — and never named `generic`, which is the account that actually rates a run there.
        // The reader is told they have a customer and not told what they are running on. Both halves
        // wrong from one list.
        //
        // SINCE 2026-09-08 A FRESH INSTALL RESOLVES `generic` ALONE (ruling): nobody should have to
        // clean demo material out of an environment they just created. So the demo branch below no longer
        // fires on a plain install — it fires inside the demo, which asks for its own account. It is kept
        // rather than deleted because it is still reachable, and a reader who meets the demo account
        // there is owed the same two facts: it is fiction, and a real clearance under it is refused at
        // the admission wall.
        //
        // Three states, told apart, because they mean three different things to whoever is reading:
        // an onboarded roster, the house default alone, and the house default beside what the demo
        // brought with it.
        const owners = keys.filter((k) => k !== "generic" && !demo.includes(k));
        if (!owners.length) {
          const base = "`generic` is the account this install rates under — the house default, and the "
            + "only one a clean install has";
          if (demo.length) {
            info(`${base}. The demo brought one with it, marked DEMO DATA: ${demo.join(", ")} — fiction `
              + "rather than an account anybody onboarded, and a real clearance under one is refused");
          } else {
            info(`${base}. An empty store is a working install on Generic defaults; it is also what a `
              + "store pointed at the wrong directory looks like");
          }
        } else {
          const line = `${owners.length} brand owner(s) resolve here: ${owners.join(", ")}`;
          if (demo.length) info(`${line}. The demo brought one with it, marked DEMO DATA: ${demo.join(", ")} — not counted above, and a real clearance under one is refused`);
          else ok(line);
        }
        try {
          const projects = mod.loadProjects({ force: true, profiles: roster });
          // `projectKey`, with no fallback. A `?? o.key` here is dead — the loader has no `key` on a
          // project — and a dead fallback that prints "undefined" hides the defect it pretends to cover.
          const names = [...projects.values()].map((o) => `${o.customerKey}/${o.projectKey}`).sort();
          if (names.length) ok(`${names.length} project(s): ${names.join(", ")}`);
          else info("no projects resolve here — the store has no `projects/` tree, which is a complete install unless you added one");
        } catch (e) {
          problem(`the project overlays did not load — a project `
            + `under an unknown brand owner stops the whole tree, so this is not "no projects"`);
        }
      } catch (e) {
        problem(`the roster did not load — this is a refusal to `
          + `load, not an empty store, and every customer resolution fails until it is fixed`);
      }
      // ── CRITERION 3 OF — DO THE TWO SURFACES SERVE ONE STORE? ────────────────
      //
      // The block above reports where the RUN roster resolves from. This asks the same question of the
      // SETTINGS surface — Brand profile, Projects, Custom searches — and reports a disagreement rather
      // than leaving it to be discovered by a client. It was discovered by a client: every brand owner
      // added the documented way met "These settings are not available to you" while their clearance ran
      // fine under the same framework, because the surface read a second directory nothing configured.
      //
      // AFTER 1923 THESE AGREE BY CONSTRUCTION, which is exactly why the check is worth keeping: it is
      // the regression arm for the whole class. Anything that reintroduces a second source — a resurrected
      // PROFILE_DIR, a bundled directory that moves under one caller and not the other — shows up here as
      // a named disagreement instead of as a tenancy refusal a reader will read as a permissions problem.
      try {
        const cs = await import(`../shared/customer-store.mjs?doctor=${Date.now()}`);
        // ── ONE ENVIRONMENT ON BOTH SIDES, AND THE LINE SAYS WHICH ────────────────────────────────────
        //
        // This compared a surface resolved from THIS PROCESS's environment against a roster resolved
        // from this process's module load — so on a hosted box it certified agreement between two
        // readings neither of which was the deployment's. The `✓` endorsed the wrong half of a report
        // that had just contradicted itself.
        const storeEnv = hosted && serviceKnown && serviceFileEnv ? serviceFileEnv : process.env;
        const surface = cs.customerStoreDir({ env: storeEnv, bundledDir: mod.profilesStoreDir });
        const rosterDir = hosted && serviceKnown
          ? cs.customerStoreDir({ env: storeEnv, bundledDir: mod.profilesStoreDir }).dir
          : r.store;
        const split = cs.customerStoreDivergence({ surfaceDir: surface.dir, rosterDir });
        if (split) {
          problem(`the settings surface and the run roster serve DIFFERENT customer stores — settings: `
            + `${split.surface}, runs: ${split.roster}. A brand owner in one and not the other is refused `
            + `by the surface with a tenancy message, which reads as a permissions problem and is not one.`);
        } else {
          // ── WHAT THIS ✓ CERTIFIES, AND WHAT IT CANNOT ──────────────────────────────────────────────
          //
          // Both sides derive from `CLEAROTRON_CUSTOMERS_DIR`, which is what 1923 settled — so this
          // cannot catch two environments disagreeing, and reading it as "production is configured"
          // is how a green here sat above a line calling the same box a demo install.
          //
          // What it CAN catch is a second source in the CODE: a resurrected PROFILE_DIR, a bundled
          // directory that moves under one caller and not the other. That is the regression it is for,
          // and the sentence now says so instead of implying the larger claim.
          //
          // WITH NO UNITS, THE STORE NAMED IS THE SERVICES'. They are `start`'s children and get the variable
          // from the environment file, which this process does not load. Named from this process alone, the
          // line ticked the bundled roster two lines below the one naming the configured store (measured in a
          // stranger walk of a beta, 2026-11-10). The comparison above stays on this process, where both
          // readers really ran; one variable means it holds for the services' value as well.
          const named = !hosted && svcCustomers?.from === serviceEnvLabel
            ? { dir: svcCustomers.v, from: serviceEnvFile }
            : { dir: surface.dir, from: hosted && serviceKnown ? serviceEnvFile : "this command's environment" };
          ok(`the settings surface and the run roster resolve to one store (${named.dir}), read from `
            + `${named.from} — they share a `
            + "variable, so this catches a second store appearing in the code, not two environments disagreeing");
        }
      } catch (e) {
        info("could not compare the settings surface's store with the roster's — a failure to look, not a finding");
      }
    } catch (e) {
      info("could not resolve the profile store from here — read a run's `profile-store` line instead");
    }

    // ── AND WHERE A SAVE GOES ONCE IT IS COMMITTED ─────────────────────────────────────────────────────
    //
    // A save through the portal commits into the store's repository and stops there. Whether it then
    // leaves this machine is a property of that repository, answered by `whereSavesGo` beside the
    // committer, which carries the measurement: a store inside a checkout that tracks a remote branch has
    // its saves published by the next person who syncs or pushes that checkout.
    //
    // `warn`, NEVER `problem`, and the exit contract near the top of this file is why. rc 1 means
    // something the operator set is not doing what they think it is. A store in a repository they push is
    // doing exactly what it was set up to do; the danger is somebody else's ordinary git work in the same
    // checkout, which this command cannot see. So the line says it, says when it is fine, and leaves the
    // exit status alone.
    //
    // THE SERVICES' STORE on a hosted box, for the reason the roster lines above give. When their
    // environment could not be read nothing is judged here, and the lines above already said so.
    {
      const storeSet = hosted ? (serviceKnown ? effectiveForService("CLEAROTRON_CUSTOMERS_DIR") : null) : effective("CLEAROTRON_CUSTOMERS_DIR");
      const storeDir = storeSet?.v || null;
      if (storeDir && existsSync(storeDir)) {
        const w = whereSavesGo(storeDir);
        if (w.state === "publishes") {
          const waiting = w.ahead > 0 ? `, and ${w.ahead} commit(s) made there have not been pushed yet` : "";
          const how = w.via && w.via !== "tracking"
            ? `whose branch ${w.branch} tracks no remote branch, but a bare \`git push\` there sends it to ${w.upstream} (${w.via})`
            : `whose branch ${w.branch} tracks ${w.upstream}`;
          warn(`saves to ${storeDir} are committed in ${w.root}, ${how} — `
            + `whoever next syncs or pushes that checkout publishes them${waiting}. Fine if you publish this store `
            + "on purpose; if other work happens in that checkout, give the store a repository of its own with no remote");
        } else if (w.state === "stays-here") {
          ok(`saves to ${storeDir} are committed in ${w.root}, `
            + (w.branch ? `whose branch ${w.branch} tracks no remote branch` : "which is not on a branch")
            + " — nothing carries them off this machine unless someone pushes them by name");
        } else if (w.state === "not-a-repository") {
          // NOT MADE YET IS NOT A REFUSAL. With no units, `start` makes its configuration directory a git
          // repository the first time it runs (bin/start.mjs, the `git init` of `paths.configStore`), and
          // setup's default puts the store inside it. Before then this warned a newcomer that saves were
          // refused (measured on a fresh install of a beta, 2026-11-04). "The first time" is start's own
          // test, no grants file and no repository yet; a store anywhere else is never made one by start.
          const handed = hosted ? null : startPaths({ env: { ...(serviceFileEnv ?? {}), ...process.env } });
          if (handed && isInsideCheckout(storeDir, handed.configStore)
              && !existsSync(handed.grants) && !existsSync(join(handed.configStore, ".git"))) {
            info(`saves to ${storeDir} are recorded from the first \`${invoke("start")}\`, which makes `
              + `${handed.configStore} a git repository`);
          } else {
            warn(`${storeDir} is not inside a git repository, so a save through the portal is refused rather than `
              + "recorded until it is");
          }
        } else {
          info(`could not ask git where saves to ${storeDir} go — a failure to look, not a finding`);
        }
      }
    }
  }

  // — SAVED SEARCHES, JUDGED BY THE RULE THE PORTAL APPLIES WHEN IT STARTS. The portal switches them off,
  // and answers every saved-search route "not found", when the store is unset or sits outside the
  // repository its saves are committed in. Its boot log said so and nothing an operator runs did, so an
  // install whose Custom searches could never load passed this command. Same resolver, same containment
  // check, read from the services' environment for the reason the roster lines give; when that could not
  // be read, the lines above already said so and nothing is judged here. A store that is configured but
  // holds a file that cannot be read fails every company's saved searches, in the portal and the
  // connector alike, so that is read here too.
  //
  // WITH NO UNITS, THE SERVICES ARE `clearotron start`'s CHILDREN, and it hands every one of them a store
  // whether or not the env file names it. So "off" is only ever true of a hosted box. This read the env
  // file alone, and on a local install started before `start` wrote the store there, it told a portal
  // that was listing saved searches that they were off.
  if (hosted ? serviceKnown : !unjudged("CLEAROTRON_RECIPES_DIR")) {
    // Layered as effectiveForService layers it — this command's environment over the services' file — so
    // the repository root is read from the same place the store directory is.
    let storeEnv = { ...(serviceFileEnv ?? {}), ...process.env };
    let recipesSet = effectiveForService("CLEAROTRON_RECIPES_DIR");
    let handedBy = "";
    if (!hosted && !recipesSet?.v) {
      const handed = startPaths({ env: storeEnv });
      recipesSet = { v: handed.recipes, from: "clearotron start", name: "CLEAROTRON_RECIPES_DIR" };
      storeEnv = { ...storeEnv, RECIPE_REPO_ROOT: handed.configStore };
      handedBy = ` — where \`${invoke("start")}\` puts them`;
    }
    const recipesDir = recipesSet?.v || null;
    if (!recipesDir) {
      info("saved searches are off: CLEAROTRON_RECIPES_DIR is not set, so Custom searches in the portal and the "
        + "connector offer none. Name a directory inside a git repository to switch them on");
    } else if (handedBy && !existsSync(join(storeEnv.RECIPE_REPO_ROOT, ".git"))) {
      // NOT CREATED YET IS NOT UNREADABLE. The store does not exist until the first start makes it, and
      // reading it now would report a missing directory as a broken one.
      info(`saved searches switch on at the first \`${invoke("start")}\`, which creates their store in ${recipesDir}`);
    } else {
      const resolved = resolveStoreRepoRoot({ names: ["RECIPE_REPO_ROOT", "PROFILE_REPO_ROOT"], fallback: REPO, env: storeEnv });
      const reach = storeInRepo(recipesDir, resolved.root);
      if (!reach.ok) {
        warn(`saved searches are OFF: ${storeOutsideRepoMessage({ storeVar: "CLEAROTRON_RECIPES_DIR", storeDir: reach.store, repoVar: "RECIPE_REPO_ROOT", repoRoot: reach.repo })} `
          + `The repository came from ${resolved.from}. Until this is fixed the portal answers every saved-search request as not found`);
      } else {
        const { loadRecipes } = await import("../driver/search-policy.mjs");
        let unreadable = null;
        try { loadRecipes({ dir: recipesDir, force: true }); } catch (e) { unreadable = String(e?.message ?? e).split("\n")[0]; }
        if (unreadable) {
          warn(`saved searches cannot be read from ${shownPath(recipesDir)}. Every company's saved searches fail `
            + "to load, in the portal and the connector, until it is fixed");
        } else ok(`saved searches are read from ${recipesDir}${handedBy}, and saves are committed in ${reach.repo}`);
      }
    }
  }
}

async function sayCustomInstructions({ hosted, unitEnv, serviceKnown, effectiveForService, unjudged }) {
  // — WHICH DOCTRINE FILES THIS INSTALL OVERRIDES, AND WHETHER OURS HAVE MOVED UNDER THEM.
  //
  // The report itself shipped in and worked, reachable only as `npm run doctrine-report` — a name
  // a self-hoster has no reason to type, in no documented flow. So the mechanism existed and the thing
  // the issue asked for did not: `clearotron doctor` had zero references to doctrine or overlay, and
  // the criterion names `doctor`. A component that is built and never wired passes every existence
  // check and delivers nothing.
  //
  // Doctrine files are prompt payload — driver/skills/README.md is explicit that an edit for brevity
  // changes what a clearance concludes. A user running silently stale doctrine is getting different
  // answers than they think, and an overridden file that is merely out of date fails no test. This is
  // the only thing that tells them.
  //
  // REPORTS, NEVER JUDGES: nothing here sets `problem()`. Drift is information for the reader, not a
  // fault in their install, and a doctor that called their own overrides broken would be wrong.
  // With no units, whether this install overrides any instructions is not known while the file that would name the
  // folder is unread. With units, the services' folder is read from their own file, below.
  if (!hosted && unjudged("CLEAROTRON_INSTRUCTIONS_DIR")) return;
  say("\n  Custom instructions");
  // WITH NO UNITS, THE FOLDER IS THE ONE `clearotron start` HANDS THE SERVICES: this command's environment over the
  // settings file. This process does not load that file, so reading its own resolution reported a folder named there as
  // "none configured", and a folder it could not read along with it (measured 2026-11-27). On a machine with units this
  // process's own folder is reported, and the services' is the line below.
  const overlayRoot = hosted ? config.skillsOverlayDir : (effectiveForService("CLEAROTRON_INSTRUCTIONS_DIR")?.v || null);
  try {
    const report = overlayReport({ baseRoot: config.skillsBaseDir, overlayRoot });
    for (const line of renderOverlayReport(report, { indent: "" })) say(`  ${line}`);
    // ── AND THE SERVICES MAY HAVE ONE THIS PROCESS CANNOT SEE ───────────────────────────────────────
    //
    // `config.skillsOverlayDir` resolves from this process's environment. On a production box that
    // printed "none configured — this install overrides nothing" while CLEAROTRON_INSTRUCTIONS_DIR was
    // set in the units' file and the overlay was in active use. Same cause as the profiles section
    // above, in a section that reads as a fact about the deployment.
    //
    // ADDITIVE, not a replacement: the report above is still what this process sees, which is the right
    // answer for somebody running the engine by hand. This line is what the services see.
    const svcDoctrine = effectiveForService("CLEAROTRON_INSTRUCTIONS_DIR");
    if (hosted && serviceKnown && svcDoctrine?.v && svcDoctrine.v !== config.skillsOverlayDir) {
      info(`the services read custom instructions this process does not: ${svcDoctrine.v} `
        + `(${svcDoctrine.from}). The lines above are this command's own environment — a CLI is not `
        + "started by the units' EnvironmentFile, so \"none configured\" here is not a statement about "
        + "the deployment");
    } else if (hosted && !serviceKnown) {
      info(`the units are installed but their environment could not be read (${unitEnv?.why ?? "no reason given"}) — `
        + "whether the services read an overlay is not judged here");
    }
    if (report.ok && report.overlayConfigured)
      say(`\n  Full detail: ${PACKAGED ? `node ${join(REPO, "scripts", "doctrine-report.mjs")}` : "npm run doctrine-report"}`);
  } catch (e) {
    // An unreadable overlay THROWS by design (config.resolveSkillPath refuses rather than falling back
    // to the product's copy). Surfaced here rather than allowed to abort the whole check: the doctor's
    // job is to report every section, and a section that kills the run tells the reader least.
    problem("the custom instructions could not be read");
    // A FOLDER THAT IS THERE AND CANNOT BE READ, said as what it is (design, 2026-11-27): the setting names it.
    let folderUnreadable = false;
    if (overlayRoot && existsSync(overlayRoot)) {
      try { accessSync(overlayRoot, constants.R_OK | constants.X_OK); } catch { folderUnreadable = true; }
    }
    if (folderUnreadable) info("CLEAROTRON_INSTRUCTIONS_DIR names a folder this user cannot read.");
  }
}

async function sayRegister({ hosted, unitEnv, serviceKnown, serviceValue }) {
  // With no units, the services read the settings file this command could not: nothing here is known, and the
  // opening says why.
  if (!hosted && !serviceKnown) return;
  say("\n  Register provider");
  // WHAT THE SERVICES WILL SEARCH, READ AS THE ORDER-TIME CHECK BELOW READS IT. This section asked the
  // shell and this command's .env, so in a fresh terminal on a hosted box it told a working install that
  // no register was selected, one screen above "nothing a search is refused for is missing from the units'
  // environment": one install, two answers, and the fix it named was already set. effectiveForService is
  // the reader that check asks, so the two lines cannot disagree; where it cannot read the units, this
  // says it could not look rather than reporting the register absent. That reader is `serviceValue`, above
  // the opening, which shares it with the research section.
  const prov = serviceKnown ? serviceValue("CLEAROTRON_DATABASE") : null;
  // AN INSTALLATION WHOSE ORGANISATIONS EACH HAVE A REGISTER OF THEIR OWN needs none of its own: install's register question
  // can be skipped. It is still unfinished for any organisation never assigned one, and says which.
  const grantsForCheck = serviceKnown ? serviceValue("CLEAROTRON_ACCESS_FILE")?.v ?? null : null;
  const { organisationRegisters } = await import("../driver/organisation-registers-report.mjs");
  const orgReport = organisationRegisters({ grantsPath: grantsForCheck, installRegister: prov?.v ?? null });
  const orgsWithOwn = orgReport.rows.filter((r) => r.how === "own key" || r.how === "assigned");
  if (!serviceKnown) {
    info(`the units are installed but their environment could not be read (${unitEnv?.why ?? "no reason given"}) — `
      + "which register the services search, and whether its keys are set, is not judged here: a failure to look, not a finding");
  }
  else
  // `blocking`, not `warn` and not `problem`. The exit status is a CONTRACT — an absence reports and
  // exits 0, a misconfiguration exits 1, and onboard-wizard.test.mjs holds it — so this cannot become a
  // `problem` however much it stops the reader: an install that has not chosen a register yet is
  // unfinished, not broken, and `install` is allowed to end that way. But plain `warn` was how the
  // closing line came to say "Nothing wrong with what is configured" above a sentence reading "every
  // search refuses until one is". `blocking` prints the same `!` and is named in the verdict, so the
  // reader who reads only the last line is told what the reader who read every line was told.
  if (!prov && orgsWithOwn.length && orgsWithOwn.length === orgReport.rows.length) {
    info(`no installation register is set (CLEAROTRON_DATABASE): every organisation searches its own, listed below, and an organisation added without one is refused until it is assigned one`);
  }
  else if (!prov) {
    blocking(`no register is selected — CLEAROTRON_DATABASE is not set and there is NO default, so every search refuses until one is`);
    info(`  set it to one of: ${PROVIDERS.map((p) => p.id).join(", ")} — any one of them is enough, and none needs another`);
    info(`  re-run \`${invoke("install")}\` to set it`);
  }
  else {
    const spec = PROVIDERS.find((p) => p.id === prov.v);
    if (!spec) problem(`CLEAROTRON_DATABASE="${prov.v}" (${prov.from}) names no adapter — one of: ${PROVIDERS.map((p) => p.id).join(", ")}`);
    else {
      ok(`${spec.id} — ${spec.label} (${prov.from})`);
      // A PATH IS NOT AN INDEX. The local US index setting holds the path of a database that `sync` builds, so a
      // path naming no file was ticked as present over nothing, while setup had already said the index does not
      // exist. Said here with setup's own line, as an absence: the install is unfinished, not misconfigured, so
      // the verdict names it and the exit status keeps its contract. ONLY A PATH THAT IS NOT THERE: a built index
      // in a folder this login cannot enter answers EACCES, which `existsSync` reads as false too, and telling
      // that reader to build it again would send them into hours of download for an index they already have.
      const unbuiltIndex = (k, c) => {
        if (k !== spec.uspToLocalKey) return false;
        try { statSync(c.v); return false; } catch (e) { return e?.code === "ENOENT"; }
      };
      const sayUnbuiltIndex = (c) => blocking(`${c.v} does not exist yet — build it with: ${invocationPrefix()}clearotron sync`);
      for (const k of spec.credentials) {
        const c = serviceValue(k);
        // issue 1871 — SET, not WORKING, and the line now says which. An operator reads a tick as "this
        // works"; this one is equally true of a valid key, an expired key, a key scoped to the wrong
        // account and forty characters of nonsense. --probe-providers is what settles it.
        if (c && unbuiltIndex(k, c)) sayUnbuiltIndex(c);
        else if (c) ok(`${k} present (${c.from}) — presence only; add --probe-providers to prove it retrieves`);
        else problem(`${k} is required by ${spec.id} and is not set — a run cannot verify a registry citation without it`);
      }
      // An absent OPTIONAL credential narrows the search; it does not stop it. Reported as information
      // and never as a problem, but never silently either: the reader has to know which offices this
      // box will not reach before they read a report that says nothing was found there.
      for (const k of spec.optionalCredentials ?? []) {
        const c = serviceValue(k);
        if (c && unbuiltIndex(k, c)) sayUnbuiltIndex(c);
        else if (c) ok(`${k} present (${c.from}) — presence only; add --probe-providers to prove it retrieves`);
        else info(`${k} is NOT set — ${spec.id} will run without it and DISCLOSE the offices it cannot reach as deferred coverage. Set it to search them.`);
      }
    }
  }
  // EACH ORGANISATION'S REGISTER, by organisation and register name: the one it was assigned, its own key's, or the
  // installation's for one never assigned. Never a key. Read from the grants file the services read and this account's
  // key store; where either cannot be read, said as a failure to look.
  {
    if (grantsForCheck) {
      const report = orgReport;
      say("\n  Organisations' registers");
      if (report.couldNotLook) info(`could not read ${report.couldNotLook}: which register each organisation searches is not judged here`);
      else if (!report.rows.length) info("no organisations: every search uses the installation's register");
      for (const r of report.rows) {
        if (r.how === "refused") problem(`${r.name} (${r.organisation}) — assigned ${r.label} and holds no key of its own for it, so its searches are refused; add its key with \`${invoke("register")} ${r.organisation} --key ${r.register}\``);
        else ok(`${r.name} (${r.organisation}) — ${r.label}, ${r.how === "own key" ? "on its own key" : r.how === "assigned" ? "assigned" : "the installation's"}`);
      }
      if (report.rows.length) info(`${report.ownKeys} of ${report.rows.length} organisations hold their own register key, read from ${registerKeysDir()}, this login's store: the services read the store of the account that runs them`);
    }
  }
}

async function sayCaseLaw() {
  // ── — THE LANES A PRODUCT DECLARES IT NEEDS, BEFORE A REPORT NAMES THEM ──
  //
  // The owner ran a Full country search on his own install and the finished report told him, after two
  // and a half hours and real spend, that case law had not been reached. He looked for the source
  // afterwards: "Legal data hunter MCP was NOWHERE in setup - and it was NOWHERE in the global config
  // (showing connection) neither was it flagged when selecting the report in the new clearance screen."
  //
  // This is the screen a reader checks BEFORE spending, so this is where it belongs. The rows come from
  // `caseLawInventory`, derived from the list that actually decides what the engine spawns, so a source
  // added to the build reaches this screen the same day rather than the day somebody remembers it.
  //
  // A FILE READ, NEVER A PROBE. The doctor does not reach the network — a doctor that fetches is a
  // doctor that hangs on a box with no route — so this reports ENROLMENT, and says plainly that a
  // source which is enrolled can still fail at run time. The owner's own report says `CONNECTION_CLOSED`
  // on exactly that case.
  say("\n  Case law and other capabilities");
  {
    const { caseLawInventory } = await import("../driver/config-inventory.mjs");
    const rows = caseLawInventory(process.env);
    const caseLaw = rows.filter((r) => r.key === "caselaw");
    const { PRODUCTS } = await import("../driver/products.mjs");
    // NAMED FROM THE DECLARATION, not typed: the product that needs this is whichever one says so.
    const needs = PRODUCTS.filter((pr) => pr.caseLaw).map((pr) => pr.name);
    for (const r of caseLaw) {
      // ── AN ABSENCE IS NOT A MISCONFIGURATION, and `--check` must exit 0 on one ──────────────────
      //
      // The doctor's own contract: a fresh machine with nothing set up is REPORTED and exits 0; a
      // configuration that will fail at run time is what exits non-zero. A case-law source nobody has
      // signed in to yet is the first of those — it is the normal state of a new install, and every
      // other search is unaffected — so it is a `warn`, which says it out loud and leaves the exit code
      // alone. Nothing here can be misconfigured: there is no variable to get wrong.
      //
      // ── AND A PRESENT-BUT-BROKEN CREDENTIAL IS NEITHER ─────────────────────────────────────────
      //
      // It is a MISCONFIGURATION: the operator enrolled, the file is there, and it cannot work. That
      // exits non-zero under this command's contract, and it must not be filed under the absence rule
      // above — a zero-byte file used to read `✓ enrolled` at rc 0, and the report downstream then
      // disclosed an outage that never happened. `unreadable` is a could-not-look and gets its own
      // line: not enrolled, not broken, not silently either.
      if (r.credential?.state === "unusable") problem(`${r.providerLabel} — ${r.remedy}`);
      else if (r.credential?.state === "unreadable") warn(`${r.providerLabel} — ${r.remedy}`);
      else if (r.configured && !r.remedy) ok(`${r.providerLabel} — ${r.enrolment === "oauth" ? "enrolled" : "part of this build, nothing to set up"}`);
      else if (r.configured || !r.known) info(`${r.providerLabel} — ${r.remedy}`);
      else warn(`${r.providerLabel} — ${r.remedy}`);
    }
    // KEYED ON THE ROWS THAT CAN BE ENROLLED. EUR-Lex is part of the build and always reads as
    // configured, so "any configured case-law row" would report every box as ready — including the one
    // this section was written for.
    if (caseLaw.some((r) => r.enrolment === "oauth" && r.configured)) {
      info("enrolled is not reachable: a source that is set up can still fail during a run, and the report "
        + "discloses that rather than reporting no adverse case law");
    } else if (needs.length) {
      warn(`No case-law source is enrolled, so ${needs.join(" and ")} — the ${needs.length === 1 ? "one product" : "products"} `
        + "that declares it needs case law — will run and disclose the gap instead of reasoning against precedent");
    }
    for (const r of rows.filter((r) => r.key !== "caselaw")) {
      info(`${r.providerLabel} — ${r.remedy ?? (r.configured ? "configured" : "not set up")}`);
    }
  }
}

async function sayPortalBundle() {
  // ── issue 1891 — WHICH DOOR GUARDS THE PORTAL, AND IS IT CONFIGURED ────────────────────────────
  //
  // Neither screen said anything about the portal's front door. A stranger install lands in `local` and
  // stops, so a deployment MEANT to sit behind an identity proxy looks exactly like one that is not —
  // and the way that failure presents is a client reaching a passphrase box the operator never expected
  // to be there. The door is not a credential, so it sat in the gap between the credential rows and the
  // config rows and neither claimed it.
  //
  // `authView` is the one describer, shared with the portal's own config page: it normalises the mode
  // the way the SERVICE does (an unset mode is the fronted default, `cf-access` resolves to
  // `auth-proxy`), so this screen cannot disagree with the door it reports on.
  //
  // NAMES ONLY, NEVER VALUES. `proxyValues` carries presence, and the issuer's value — which this page
  // could print, and the portal's own config view does — is deliberately not printed here: `doctor` goes
  // to a terminal, into a paste, into an issue.
  // THE ONE CONDITION THAT STOPS THE PORTAL RENDERING, and `doctor` said nothing about it at all
  // (found in review). `portal-ui/dist` is committed, so an absent bundle means a bad checkout on
  // a deployment and an unbuilt tree on a source clone; the service already answers 503 and says so in
  // its boot log, but a reader who runs `doctor` BEFORE `start` — which is the order every document
  // gives — had no way to learn it. The product's OWN predicate decides rather than a second existence
  // check written here: `makeStaticHandler(...).present()` is the question the service asks, so the two
  // cannot drift into disagreeing about what "present" means.
  say("\n  Portal bundle");
  try {
    const { makeStaticHandler } = await import("../driver/portal-static.mjs");
    const distDir = join(REPO, "portal-ui", "dist");
    const srcDir = join(REPO, "portal-ui", "src");
    const distPresent = makeStaticHandler({ distDir }).present();
    // PRESENT WAS NEVER THE WHOLE QUESTION. See bundleFreshness for why the
    // route is decided before any timestamp is read, and why only one of the three routes may be judged
    // on one. The presence half still comes from the service's own predicate rather than a second
    // existence check written here, so the two cannot drift about what "present" means.
    const standing = gitStanding("portal-ui/dist", REPO);
    const verdict = bundleFreshness({
      srcPresent: existsSync(srcDir),
      distPresent,
      isGitCheckout: standing.isGitCheckout,
      distTracked: standing.tracked,
      distGated: distGateInTree(REPO),
      distMtime: distPresent ? newestMtimeUnder(distDir) : 0,
      newestSrcMtime: newestMtimeUnder(srcDir),
    });
    if (verdict === "stale") {
      // A MISCONFIGURATION, NOT AN ABSENCE, and rc 1 for the same reason the .env branch above gives:
      // nothing is missing here. What is present is WRONG, the product will serve it without complaint,
      // and the reader has no other surface that would tell them — /portal/health reads "built".
      problem("the bundle at portal-ui/dist is OLDER than the sources it was built from (portal-ui/src)");
      info("`git pull` cannot update it — the bundle is not tracked here, so an upgrade moves the sources "
        + "and leaves the build behind, and /portal serves the previous screen and reports itself healthy");
      info("rebuild it: `npm run build:ui`");
    } else if (verdict === "unbuilt") {
      blocking(`no UI bundle at portal-ui/dist — /portal answers 503 until one is built. Build it: \`npm run build:ui\``);
    } else if (verdict === "no-sources") {
      // The tarball. The bundle ships inside it and portal-ui/src does not, so there is nothing to be
      // stale against and an upgrade replaces both together. Said, rather than left as a silent pass.
      ok(`portal-ui/dist is present — this is a packaged install, so the bundle ships with the sources it was built from`);
    } else if (verdict === "tracked-unguarded") {
      // Reported, rc 0: nothing is misconfigured and nothing is known to be stale. What is missing is the
      // check, and a reader who committed the bundle has every reason to believe committing was enough.
      blocking(`portal-ui/dist is committed here, but nothing in this tree rebuilds it to check it still matches portal-ui/src`);
      info("a pull that changes the sources will not show up here — rebuild after one: `npm run build:ui`");
    } else if (verdict === "unmeasured") {
      blocking(`portal-ui/dist is present, but its age could not be read against portal-ui/src — whether it is current is unknown`);
      info("if /portal is serving a screen you do not recognise, rebuild before looking further: `npm run build:ui`");
    } else if (verdict === "unversioned") {
      ok(`portal-ui/dist is present — this tree is not a git checkout, so no pull can have left it behind`);
    } else if (verdict === "guarded") {
      ok(`portal-ui/dist is present and tracked here — CI rebuilds it and fails on any difference, so it matches portal-ui/src`);
    } else {
      ok(`portal-ui/dist is present and newer than portal-ui/src — /portal has the current screen to serve`);
    }
  } catch (e) {
    // A could-not-look, and it is NOT a pass: the reader learns nothing about whether the portal can
    // render, which is the same position they were in before this section existed.
    blocking("the portal bundle could not be read, so whether /portal can render is unknown");
  }
}

async function sayPortalTriggerKey({ hosted, serviceKnown, effectiveForService }) {
  // ── THE TRIGGER KEY, AND THE DEADLINE NOBODY WAS COUNTING ────────────────────────────────────────
  //
  // A `--background` install stores the portal's trigger key in `~/.env`, the file the units load, and
  // it is minted with a thirty-day life. Nothing counted it down. Thirty days after an install, on a
  // server nobody has touched, every Start stops — and the portal reports the refusal as an upstream
  // fault, which reads like a broken engine rather than an expired key card. `doctor` printed nothing
  // about it at all: no line, no expiry, rc 0.
  //
  // READ FROM `~/.env` BY NAME, because that file is deliberately not the one this command loads. The
  // CLI reads its own `.env`; the units read theirs; the two are disjoint, so `process.env` here would
  // answer about the wrong file and, on a foreground install, about nothing at all.
  //
  // NAMES AND DATES, NEVER THE TOKEN. This output goes to a terminal, into a paste, into an issue.
  say("\n  Portal trigger key");
  {
    const homeEnvPath = join(homedir(), ".env");
    const stored = existsSync(homeEnvPath) ? (readEnvFile(homeEnvPath).PORTAL_OPS_TOKEN ?? "") : "";
    if (!stored) {
      // NOT A PROBLEM, and not a tick either. A foreground install has no stored key by design — the
      // launcher hands it to the children in memory. Saying which case this is beats silence, which is
      // what the reader used to get whether or not they had one.
      info(`none in ${homeEnvPath} — this install runs in the foreground, where the key is minted per start and never stored`);
    } else {
      const { opsTokenPosture } = await import("../driver/portal-service.mjs");
      const posture = opsTokenPosture(stored);
      if (!posture.readable) {
        problem(`the trigger key in ${homeEnvPath} cannot be read as one — the portal will refuse every Start with "invalid access key: malformed token"`);
        info(`re-mint it by running the launcher again: ${invoke("start --background")}`);
      } else if (posture.expired) {
        problem(`the trigger key expired ${posture.expiresAt} — every Start is refused, and the portal reports it as an upstream fault`);
        info(`re-mint it by running the launcher again: ${invoke("start --background")}`);
      } else if (posture.expiresAt === null) {
        // An unreadable deadline is not a good one. `implausibleExp` separates a broken claim from none.
        blocking(`the trigger key in ${homeEnvPath} carries ${posture.implausibleExp ? "an expiry that makes no sense" : "no expiry"}, so how long it has cannot be read`);
      } else if (posture.daysLeft <= 7) {
        // REFUSED NEAR IT, not only after. A key with days left is a booked outage: the reader who runs
        // `doctor` this week can re-mint it in one command; the one who finds out at expiry is reading
        // an engine fault that is not one.
        problem(`the trigger key expires in ${posture.daysLeft} day(s), on ${posture.expiresAt}`);
        info(`re-mint it now, before it lapses: ${invoke("start --background")}`);
      } else {
        ok(`the trigger key is good for ${posture.daysLeft} more day(s), until ${posture.expiresAt}`);
      }

      // ── AND WHICH COMPANIES IT CAN START ────────────────────────────────────────────────────────
      //
      // THE THIRD SURFACE, WHICH WAS NEVER WIRED. `triggerCapWarning` exists so the create command, the
      // portal's boot log and this command cannot say three different things about one gap — its own
      // comment says "three call sites" — and it had two. The command whose entire job is to report what
      // a machine is configured for said nothing at all about a cap that decides which companies can be
      // started. Three is true now, rather than aspirational.
      //
      // IT IS `info`, DELIBERATELY, AND THE SENTENCE IS WHY. The portal re-takes its engine credential at
      // the start of every call, so a stale cap refuses nothing on the ordinary path; the gap bites only
      // when it CANNOT re-mint. A `problem` here would exit non-zero on installs whose portal re-mints
      // perfectly well, which is a green install turned red for a refusal that will not happen — and it
      // would contradict the very sentence it prints. The level is worth revisiting the day the fallback
      // stops being the exception.
      //
      // THE ROSTER IS THE SERVICES', not this process's. A CLI is not started by the units'
      // EnvironmentFile, and the two answers disagreeing IS a defect this box has produced: a door
      // resolving the bundled demo roster while the configured store held one more company. Comparing
      // the units' token against a roster the units never see would report a gap that is not there, or
      // miss one that is. Which store was read is said, every time.
      if (posture.readable && posture.accountCapped) {
        const svcStore = (hosted && serviceKnown) ? (effectiveForService("CLEAROTRON_CUSTOMERS_DIR")?.v || null) : null;
        let roster = null, why = null;
        try {
          const { loadProfiles } = await import(`../driver/profiles.mjs?doctorcap=${Date.now()}`);
          const { rosterAsItStands } = await import("../driver/company-bundle.mjs");
          roster = [...rosterAsItStands(svcStore ?? undefined, loadProfiles).keys()];
        } catch (e) { why = String(e?.message ?? e); }

        // AN EMPTY ROSTER IS NOT A COVERED ONE. `rosterAsItStands` answers an empty Map for a store with
        // no `generic.json`, and an empty roster leaves NOTHING uncovered — a tick over a could-not-look,
        // which is the one answer this command must never give.
        // ALREADY SAID ONCE, AND ONCE IS ENOUGH. A store that refuses to load is reported as a problem by
        // the roster check a few sections up, in its own words and with its own remedy. Repeating it here
        // as a second blocker put one fact on the screen three times — the problem, this line, and this
        // line again in the closing summary — which is how a reader learns to skim the section. Measured
        // by driving both, with an uncapped token as the control so the duplicate could be told from the
        // original. What this line adds is the CONSEQUENCE FOR THE CAP, which the roster check does not
        // know about, so it says that and defers.
        if (why) {
          info("whether the trigger key covers them cannot be checked until the roster above loads — not "
            + "confirmed, and not refused");
        } else if (!roster.length) {
          blocking(`the trigger key names a company cap, and no companies could be read from `
            + `${svcStore ?? "the store this process resolves"} — so nothing here says whether the cap fits`);
        } else {
          const { triggerCapGap, triggerCapWarning } = await import("../driver/trigger-cap.mjs");
          const gap = triggerCapGap({ accounts: posture.accounts, roster });
          if (gap.uncovered.length) info(triggerCapWarning(gap));
          else ok(`the trigger key covers all ${roster.length} company(ies) in `
            + `${svcStore ?? "the store this process resolves"}`);
        }
      }
    }
  }
}

async function sayPortalSignIn({ startPaths, hosted, unitEnv, serviceEnvFile, serviceKnown, effectiveForService }) {
  if (!hosted && !serviceKnown) return;   // the settings file the services read could not be read; the opening says so
  say("\n  Portal sign-in");
  {
    const { authView } = await import("../driver/portal-config-view.mjs");
    // A BOX WITH NO UNITS RUNS THE PORTAL `clearotron start` LAUNCHES, as the line below says, and start
    // hands that portal `PORTAL_AUTH_MODE=local` and refuses any other declared mode (bin/start.mjs). So on
    // such a box the door is start's, not the bare service's fronted default. Reading the bare default told
    // a fresh home that the portal would refuse to start and that nobody could use it; `start` then came
    // up on the local sign-in and created the grants file (measured on a published beta, 2026-09-11).
    const startLaunched = !hosted;
    const declaredAuth = String(effectiveForService("PORTAL_AUTH_MODE")?.v ?? "").trim();
    const door = authView({
      mode: startLaunched ? "local" : declaredAuth,
      oidcIssuer: effectiveForService("PORTAL_OIDC_ISSUER")?.v ?? "",
      team: effectiveForService("CF_ACCESS_TEAM")?.v ?? "",
      jwksUrl: effectiveForService("PORTAL_JWKS_URL")?.v ?? "",
      emailClaim: effectiveForService("PORTAL_EMAIL_CLAIM")?.v ?? "",
      authHeader: effectiveForService("PORTAL_AUTH_HEADER")?.v ?? "",
    });
    const typed = declaredAuth ? `PORTAL_AUTH_MODE=${declaredAuth}`
      : startLaunched ? "PORTAL_AUTH_MODE is unset, and `start` runs the local sign-in" : "PORTAL_AUTH_MODE is unset";
    if (startLaunched && declaredAuth && declaredAuth.toLowerCase() !== "local")
      problem(`${typed}: \`${reachableCommand("start")}\` refuses it, because start is the local install `
        + "and runs the local sign-in; that mode belongs to a hosted deployment's units");
    // NOT A TICK, AND THAT IS THE POINT. This reads the environment THIS command is
    // typed in. `bin/start.mjs` INJECTS `PORTAL_AUTH_MODE: "local"` into the portal's own environment,
    // and a systemd unit's EnvironmentFile can name a third thing — so a green tick here was a
    // confident claim about a door the running service may not be serving. Measured on the test
    // machine, in the wording doctor used at the time: it said `auth-proxy door (PORTAL_AUTH_MODE is
    // unset)` with a tick while the machine served cf-access, and said `local passphrase door` with a
    // tick while it still served cf-access. Both green, neither the door a caller meets. Those two
    // lines read differently now; what they claimed is the point, not how they were worded.
    //
    // The reading is still worth printing — it is what a hand-run process here would use, and it is
    // what `clearotron start` would launch from. It is stated as that, and the sentence below says
    // where the running answer lives.
    // NAMED, NOT CAVEATED. This used to disclaim itself — "what THIS environment
    // implies, not what the running service serves" — directly above a ✗ that asserted a lockout on the
    // live box. The values now come from the file the service actually loads, so the line says which
    // file that was and the verdicts below stand on it.
    info(hosted
      ? `read from ${serviceEnvFile} — the file the units load, which is what the running service sees`
      : `read from ${serviceEnvFile} — this box has no units installed, so a portal here is one `
        + `\`${invocationPrefix()}clearotron start\` launches from this file`);
    if (!serviceKnown)
      info(`the units are installed but their environment could not be read (${unitEnv?.why ?? "no reason given"}) — `
        + "the door verdicts below are withheld rather than guessed, because a failure to look is not a finding");
    if (door.shape === "local") {
      // WHO THAT ONE USER IS, in the owner's words (2026-09-19), resolved as `start` resolves it.
      const oneUser = String(effectiveForService("PORTAL_LOCAL_USER")?.v || `${userInfo().username}@localhost`).trim().toLowerCase();
      say(`  · Portal sign-in: one user, ${oneUser}, by passphrase.`);
      say(`  · local passphrase door (${typed}) — one operator, one passphrase, no identity provider`);
      info(`a lost passphrase is recoverable: ${invocationPrefix()}clearotron passphrase --reset`);
    } else if (door.shape === "fronted") {
      say(`  · Sign-in: handled by a proxy in front (${typed}) — identity is proved by whatever sits in front, and this process trusts it`);
      for (const v of door.proxyValues) {
        if (v.present) ok(`  ${v.name} present`);
        else info(`  ${v.name} not set`);
      }
      if (door.missing.length) {
        info(`the service REFUSES to start on a fronted mode with neither ${door.missing.join(" nor ")} — set one`);
      }
    } else {
      info(`PORTAL_AUTH_MODE=${door.declared} is not a mode this product knows (local, auth-proxy) — the portal will not start`);
    }
    info("what each door proves, and what an unset guest list means: docs/SECURITY.md");

    // ── CAN ANYBODY ACTUALLY USE IT? ────────────────────────────────────────
    //
    // The door is only half the question. The owner signed into the test portal and every action
    // refused — submitting a search, saving a custom search, loading the Generic defaults — because his
    // identity held no access in the grants file. Three symptoms, one cause, and the product KNEW:
    // portal-service logs a warning at boot naming the identity and the remedy. It was invisible to
    // everyone who needed it, because the operator was in a browser and whoever restarted the service
    // checked ports, not the log.
    //
    // ASKED OF `makePrincipal`, the function the door itself uses, for every address the grants file
    // names — so this cannot drift from the refusal it predicts. A person is admitted by their own entry
    // and nothing else: an entry under `people` with access to everything admits with no tenant row at
    // all, and an entry holding only switches admits nobody, so counting rows in either section would be
    // a second opinion about who holds access, which is how a report comes to disagree with the thing it
    // reports on.
    //
    // OFFLINE, and that is what makes it worth having here: if the grants file admits no address, then
    // NO identity can hold access — whoever signs in, whatever the door. That is knowable from the
    // filesystem, so `--check` can answer it without calling anybody, which is this command's whole
    // contract.
    try {
      const { makePrincipal } = await import("../driver/portal-access.mjs");
      // ASKED OF THE SERVICE'S OWN ENVIRONMENT. Reading this command's file here is what produced a hard
      // ✗ claiming nobody could use a portal that was admitting its operator on every request.
      // ON A BOX `start` RUNS, an unset grants file is the one start creates on its first run, admitting
      // the person who started it (`paths.grants` in bin/start.mjs). Before that run it does not exist,
      // which is a first start still to come, not a portal nobody can use.
      const namedGrants = effectiveForService("CLEAROTRON_ACCESS_FILE")?.v ?? "";
      const startGrants = startLaunched && !namedGrants ? startPaths({ env: {} }).grants : null;
      const beforeFirstStart = Boolean(startGrants) && !existsSync(startGrants);
      const grantsFile = namedGrants || (beforeFirstStart ? "" : startGrants ?? "");
      let grants = null, unreadable = null;
      if (grantsFile) {
        try { grants = JSON.parse(readFileSync(grantsFile, "utf8")); }
        catch (e) { unreadable = String(e?.message ?? e).slice(0, 120); }
      }
      const named = new Set([...Object.keys(grants?.people ?? {}),
        ...Object.values(grants?.tenants ?? {}).flatMap((t) => Object.keys(t?.users ?? {}))]);
      const admitted = [...named].filter((address) => makePrincipal({ email: address, grants }));

      // A FAILURE TO LOOK IS NOT A LOCKOUT. On a hosted box whose unit environment
      // could not be read, every name above resolves empty — which is indistinguishable from a box that
      // has genuinely configured nothing, and would print the loudest ✗ in this command on no evidence.
      if (beforeFirstStart) {
        info(`no grants file yet: the first \`${reachableCommand("start")}\` creates ${startGrants} and gives the person `
          + "who runs it access to everything");
      } else if (!serviceKnown) {
        info("who may use this portal is not judged here: the units' environment could not be read, so a "
          + "grants file configured there would be invisible to this check");
      } else if (unreadable) {
        problem(`the guest list at ${shownPath(grantsFile)} could not be read — the portal refuses `
          + `every request while that is true, and this is a failure to look rather than an empty list`);
      } else if (!admitted.length) {
        // PRESENT-AND-WRONG vs ABSENT. A configured portal that grants nobody is wrong: every page
        // refuses and the symptom reads as a broken login. A box that has configured neither is a
        // fresh install, which is loud but not a failure — the same rule the rest of this command uses.
        const configured = Boolean(grantsFile) || Boolean(effectiveForService("PORTAL_AUTH_MODE")?.v);
        const sentence = `NOBODY can use this portal, per ${serviceEnvFile}: the grants file gives nobody access`
          + `${grantsFile ? ` (${grantsFile})` : " (CLEAROTRON_ACCESS_FILE is unset)"}. `
          + "Any identity that signs in is refused at the door on every page, which reads as a broken "
          + `login rather than as missing access. Fix with \`${invocationPrefix()}clearotron grant add\`, `
          + `or give the person who installed an entry under "people" in that file, with "everything": true.`;
        if (configured) problem(sentence); else info(sentence);
      } else {
        ok(`somebody can use this portal — ${admitted.length} address(es) in the grants file have access`);
        // AND THE ONE IDENTITY THIS BOX SIGNS IN, when the local door is what this environment implies.
        // NAMES the address because it is this operator's own, on their own box, in a report they asked
        // for — the same address `clearotron start` prints back at them.
        const localUser = effectiveForService("PORTAL_LOCAL_USER")?.v ?? "";
        if (door.shape === "local" && localUser) {
          if (makePrincipal({ email: localUser, grants })) ok(`  and ${localUser} is one of them`);
          else problem(`  but ${localUser} — the identity this box's local sign-in produces — has no access in `
            + `${grantsFile}, so it signs in and is then refused on every page. Give it an entry under "people" there.`);
        }
      }
    } catch (e) {
      info("could not judge who may use the portal — a failure to look, not a finding");
    }
  }
}

async function sayProvenProviders({ effective }) {
  // ── issue 1871 — PROVE THE REGISTER LANE, or say plainly that presence is all this knows ────────
  //
  // Everything above about a credential is a fact about a FILE. `✓ CLARIVATE_API_KEY present` is equally
  // true of a valid key, an expired key, a key scoped to the wrong account and forty characters of
  // nonsense. The engine has had a real proof since issue 772 and its line says so out loud — "proven by
  // the turn just spent". This is that sentence applied to the other credentials a clearance depends on.
  //
  // OPT-IN, ALWAYS. It SPENDS, and on the `cheap` adapters the count IS an ordinary billable search, so
  // a paired control is two metered calls. What it will spend is printed BEFORE it spends it, read from
  // the provider's own capability rather than a number typed here.
  if (PROBE_PROVIDERS) {
    say("\n  Register lane — proven, not inferred");
    // THE PROBE ASKS WITH WHAT THE SECTION ABOVE PRINTED. That section reads the environment first and
    // this install's env file behind it, and says which: `signa (.env)`. This process does not apply the
    // file — `doctor` is not a CLI entry in shared/env-local.mjs, because reading is not applying — so the
    // probe took its provider from a module constant fixed from the shell alone, and its key from the
    // shell at call time. A provider or key kept only in the file, which is where setup writes them,
    // came back "not set" or "absent" directly under the line that had just printed it. Measured
    // 2026-09-10 on a fresh install.
    //
    // So the provider is resolved from the same reading, and the provider's own variables, the ones the
    // section above lists, are placed in this process for the probe and put back after it: the adapter
    // reads them from the environment when it is called. Nothing else moves.
    const placed = [];
    try {
      const [{ activeProvider }, { makeLaneProbe, probeSpend, DEFAULT_CONTROLS, loadProviderCapabilities }] = await Promise.all([
        import(pathToFileURL(join(REPO, "driver", "driver.config.mjs")).href),
        import(pathToFileURL(join(REPO, "providers", "_shared", "lane-probe.mjs")).href),
      ]);
      const chosen = effective("CLEAROTRON_DATABASE");
      const adapter = activeProvider(chosen ? { CLEAROTRON_DATABASE: chosen.v } : null);
      const spec = PROVIDERS.find((p) => p.id === adapter?.id);
      const names = spec ? [...spec.credentials, ...(spec.optionalCredentials ?? [])]
        : [adapter?.credEnv, ...(adapter?.credEnvAlso ?? [])].filter(Boolean);
      for (const k of ["CLEAROTRON_DATABASE", ...names]) {
        const e = effective(k);
        if (e?.from !== ".env") continue;   // unset, or the environment already carries it
        placed.push([k, Object.hasOwn(process.env, k), process.env[k]]);
        process.env[k] = e.v;
      }
      // NOT `adapter.capabilities` — that is null on every adapter, and reading it announced a LOCAL
      // index as a billable search. The declaration lives in the provider's own module. (issue 1871)
      const caps = await loadProviderCapabilities(REPO, adapter?.id);
      const spend = probeSpend(caps);
      say(`  Probing ${adapter?.id ?? "the register lane"} with a paired control `
        + `(${spend.calls} call(s); ${spend.metered === null ? "cost UNKNOWN — capability unreadable"
            : spend.metered ? "BILLABLE — the count rides a real search here" : "not billable"})…`);
      if (typeof adapter?.countHits !== "function") {
        info(`${adapter?.id ?? "this provider"} exposes no countHits — nothing here can prove it. `
           + "That is an absent capability, not a bad credential.");
      } else {
        const r = await makeLaneProbe({ countHits: (q, ctx) => adapter.countHits(q, ctx), capabilities: caps })(
          {}, { agentId: "doctor", sessionKey: "doctor-probe", recordLog: null });
        if (r.state === "proven") {
          ok(`${adapter.id} RETRIEVES — ${r.reason}`);
          if (r.caveat) warn(r.caveat);
        } else if (r.state === "cannot-prove") {
          // NEVER a problem(): nothing was asked and refused. Reporting it as a failure sends an
          // operator to rotate a credential that is fine — the defect issues 1864 and 1874 both closed.
          info(`${adapter.id} CANNOT be proven this way — ${r.reason}`);
        } else {
          problem(`${adapter.id} did NOT retrieve — ${r.reason}`);
          info(`the control mark is ${DEFAULT_CONTROLS.positive.mark}: ${DEFAULT_CONTROLS.positive.why}`);
        }
      }
    } catch (e) {
      // A probe that could not run says so. It is not evidence about the credential either way.
      info("the register lane could not be probed");
    } finally {
      // EVERY ONE PUT BACK, including those that were absent: the sections below read this process's
      // environment, and must not report a value from the file as though the shell had set it.
      for (const [k, had, v] of placed) { if (had) process.env[k] = v; else delete process.env[k]; }
    }

    const pxKey = effective("PERPLEXITY_API_KEY");
    if (pxKey) {
      say("\n  Research provider — proven, not inferred");
      say("  Spending one cheap search…");
      const v = await validatePerplexity(pxKey.v);
      if (v.ok) ok("PERPLEXITY_API_KEY ANSWERED a real request — the credential works");
      else problem("PERPLEXITY_API_KEY did not answer");
    }
  }
}

async function sayFileLocations({ hosted, effective, serviceValue, unjudged }) {
  // On a box with no units, every setting this section reads may sit in a settings file that could not be read; when the
  // environment carries none of them, nothing here is known. (Units name the notice route in their own file.)
  if (!hosted && ["CLEAROTRON_REPORTS_DIR", "CLEAROTRON_WORK_DIR", "CLEAROTRON_QUEUE_DIR", "CLEAROTRON_NOTICE_URL"].every(unjudged)) return;
  say("\n  Where files are stored");
  // Each entry is a FUNCTION, called only on the branch that prints it, so a getter is read at access
  // time and never captured as a constant here. The reader of this command is deciding what to
  // provision; a default quoted from memory is the one thing that can send them to the wrong path and
  // then meet them with a refusal that contradicts what setup just said.
  for (const [k, describeUnset] of [
    // The pool REFUSES when unset, and that refusal is the exact text the reader meets on their first
    // run — it names the variable, says there is no default, and says what the old one cost. Printed
    // whole rather than summarised: a summary is a second copy, and a second copy is what drifted.
    ["CLEAROTRON_REPORTS_DIR", (name) => {
      const d = defaultWith(name, () => config.poolRoot);
      return d.refusal ?? `${name} is not set — the published-reports folder falls back to ${d.value}`;
    }],
    ["CLEAROTRON_WORK_DIR", (name) => {
      const d = defaultWith(name, () => config.workspaceRoot);
      return d.refusal ?? `${name} is not set — run directories go to ${d.value}`;
    }],
    // `clearotron start` hands its children <base>/queue (bin/start.mjs), so the unset queue has an answer.
    ["CLEAROTRON_QUEUE_DIR", (name) => `${name} is not set — \`${invocationPrefix()}clearotron start\` uses ~/trademark/queue`],
  ]) {
    const e = effective(k);
    // — the name in every one of these lines is the spelling that ANSWERED, or the current one
    // when nothing did. Naming `k` regardless would tell an operator to set a retired variable, and
    // would report a value found under the new name as though it had been found under the old.
    if (!e) { if (!unjudged(k)) info(describeUnset(k)); continue; }
    if (!existsSync(e.v)) warn(`${e.name}=${e.v} (${e.from}) does not exist yet`);
    else ok(`${e.name}=${e.v} (${e.from})`);
  }
  // Where failure notices go: the route the worker itself reads, in the words approved for doctor.
  const { noticeRoute, noticeRouteLine } = await import(pathToFileURL(join(REPO, "driver", "notice-route.mjs")).href);
  const read = serviceValue ?? effective;
  const route = noticeRoute(Object.fromEntries(["CLEAROTRON_NOTICE_URL", "CLEAROTRON_NOTICE_AUDIENCES", "CLEAROTRON_NOTICE_DEDUPE"]
    .map((k) => [k, read(k)?.v]).filter(([, v]) => v != null)));
  const line = noticeRouteLine(route);
  if (hosted || !unjudged("CLEAROTRON_NOTICE_URL")) ({ ok, info, warn })[line.level](line.text);
}

async function sayBackgroundUnits({ hosted }) {
  // ── THE CLIENT CONNECTOR, AND WHETHER ISSUED KEYS ARE STILL GOOD ──────────
  //
  // The status surface the ruling names: "status should say whether a key is still valid". Stopping
  // the door revokes nothing — a key outlives every teardown until it expires or its id is denylisted —
  // so a doctor that reported the unit and stayed silent about the keys would bless exactly the state

  // LINGERING, WHICH NOTHING ELSE CHECKS ( — F9). `--background` installs USER units,
  // and a user manager without lingering is torn down at logout: the units stop with the session and
  // NOTHING is written anywhere — no unit failure, no journal line, no port. The box reads healthy right
  // up until nobody is logged in. `start --background` refuses when the manager is unreachable, but a
  // manager reachable in THIS session says nothing about whether it survives the session, which is
  // exactly the gap. Only asked when the units exist: on a foreground install there is nothing to
  // outlive a logout, and the line would be noise on every fresh box.
  if (hosted) {
    const who = userInfo().username;
    say("\n  Background units");
    let linger = null, lingerWhy = null;
    try {
      // stderr captured, for the reason the client-door probe below carries in full.
      const out = execFileSync("loginctl", ["show-user", who, "-p", "Linger"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      linger = /Linger=yes/i.test(out);
    } catch (e) {
      lingerWhy = String(e?.stderr ?? "").trim().split("\n")[0] || e?.message || "loginctl could not be run";
    }
    if (linger === true) ok(`lingering is on for ${who} — the units survive logout`);
    else if (linger === false)
      blocking(`the background units are installed but lingering is OFF for ${who}. systemd tears this `
        + "account's user manager down at logout, so the units stop with nothing written anywhere — no "
        + `unit failure and no journal line. As root:  loginctl enable-linger ${who}`);
    else {
      warn(`could not tell whether lingering is on for ${who}. That is this command `
        + "failing to look, not a report that it is off.");
    }
  }
}

async function sayStartButtonPath({ hosted, unitEnv }) {
  say("\n  Start-button path");
  try {
    const { triggerLaneVerdict, laneProbeUrl, HOSTED, SUPERVISED } = await import(pathToFileURL(join(REPO, "shared", "trigger-lane.mjs")).href);
    // POSTURE FROM THE BOX, NOT FROM A FLAG. Units installed means the units serve, and the units read
    // %h/.env — so an absent value there is the incident. No units means `start` supervises and derives
    // the value at runtime, where reading this process's environment says nothing either way.
    // WHAT THE UNITS HOLD, NOT WHAT THIS SHELL HOLDS (F34). On a hosted box these are different sets by
    // construction — the units read %h/.env with CLEAROTRON_NO_ENV_FILE=1, which severs inheritance on
    // purpose — so reading process.env and asserting about "the units" is not a near-miss. It is what
    // told the owner a working install returns 502 on every clearance, minutes after `--background` had
    // written the value it said was missing.
    //
    // Off the hosted path the operator's environment is the honest thing to read: `start` derives the
    // value at runtime and hands it to the portal it supervises, so there are no units to ask.
    const seen = hosted
      ? unitValue(unitEnv, "PORTAL_MCP_URL")
      : { state: String(process.env.PORTAL_MCP_URL ?? "").trim() ? "set" : "unset",
          value: String(process.env.PORTAL_MCP_URL ?? "").trim() || null };
    const url = seen.value;
    // THE SAME QUESTION AS THE LINE ABOVE, AND IT WAS ASKED OF THE WRONG PLACE.
    // `PORTAL_MCP_URL` is read from the units when they exist; `PORTAL_OPS_TOKEN` was read from
    // `process.env` unconditionally, three lines apart. On the hosted path `start --background` writes
    // the token into the file the units load and does not export it into anybody's shell, so a reader
    // running `doctor` afterwards was told the Start button fails at the door while the door answered
    // 200 — the same shape as F34, which is what this module exists for.
    //
    // Three-valued on purpose: `unknown` is not `unset`. The VALUE is never printed and never leaves
    // this scope — only its state does — because a unit Environment block carries live credentials.
    const tokenSeen = hosted
      ? unitValue(unitEnv, "PORTAL_OPS_TOKEN")
      : { state: String(process.env.PORTAL_OPS_TOKEN ?? "").trim() ? "set" : "unset",
          value: String(process.env.PORTAL_OPS_TOKEN ?? "").trim() || null, why: null };
    const opsToken = tokenSeen.value ?? "";
    const hasToken = tokenSeen.state === "set";
    // A could-not-look is reported as one. Without this line the verdict below renders `unknown` as an
    // absence and names a defect that may not exist.
    if (tokenSeen.state === "unknown") blocking(couldNotDetermine("PORTAL_OPS_TOKEN", unitEnv));
    // BOTH DIRECTIONS (owner, 2026-09-02). A lane that starts and cannot stop is not a working lane.
    // The posture reader is the portal's own, so this cannot drift from what the portal decides the
    // Stop control's availability on — one reader, two surfaces.
    let verbs = null;
    try {
      const { opsTokenPosture } = await import(pathToFileURL(join(REPO, "driver", "portal-service.mjs")).href);
      verbs = opsTokenPosture(opsToken).verbs;
    } catch { /* unreadable posture leaves verbs null, which reads as full ops — see the verdict */ }
    let probe = null;
    if (String(url ?? "").trim()) {
      try {
        const res = await fetch(laneProbeUrl(url), { method: "GET", signal: AbortSignal.timeout(2500), redirect: "manual" });
        // The door speaks MCP, not HTTP GET: a 4xx from it is a door answering. Only 5xx — or nothing
        // at all — is the state the 502 came from.
        // THE CHALLENGE FORM TRAVELS WITH THE STATUS ( — F57). `headers.get`
        // returns null when the header is absent — a looked-and-none answer, not a did-not-look — and
        // the readers separate those, so a probe that omits the field reads as never-looked rather
        // than silently as "no challenge".
        // AND SO DOES THE REFUSAL'S OWN SENTENCE, for the same reason one line up: absence and
        // did-not-look are different answers. A proxy-fronted door and a key door both refuse with 401
        // and no challenge header, so the body is what separates them — doctor must read it too, or it
        // would answer this question differently from the portal off the same shared verdict.
        let body = null;
        if (res.status === 401) { try { body = (await res.text()).slice(0, 400); } catch { body = null; } }
        probe = { ok: res.status < 500, status: res.status, error: null,
          challenge: res.headers.get("www-authenticate"), body };
      } catch (e) { probe = { ok: false, status: null, error: String(e?.cause?.code ?? e?.name ?? e?.message ?? e) }; }
    }
    // THE PREFIX TRAVELS WITH THE MESSAGE. Doctor's own guard runs every command
    // doctor prints, from a directory that is not the install — so a bare `clearotron start` in a
    // warning is command-not-found in the terminal the reader is sitting in. It caught exactly that.
    // COULD NOT LOOK IS NOT A FAULT. If the units are installed but their environment could not be
    // resolved, the honest answer is that this command cannot tell — reporting "not set" here would be
    // the original defect with a different cause, and it would still send an operator chasing a fault
    // that may not exist. It is a warning, so it is visible, and it is not counted as a problem.
    if (seen.state === "unknown") {
      warn(couldNotDetermine("PORTAL_MCP_URL", unitEnv));
    } else {
      const lane = triggerLaneVerdict({ url, hasToken, verbs, posture: hosted ? HOSTED : SUPERVISED, probe,
        invoke: invocationPrefix() });
      if (lane.state === "pass") ok(lane.message);
      else if (lane.state === "fail") problem(lane.message);
      else info(lane.message);
    }
  } catch { warn("the submit lane could not be read"); }
}

async function sayClientConnector({ unitDir, startPaths, hosted, unitEnv, effective, serviceFileEnv,
  effectiveForService, serviceKnown }) {
  // With no units, the door reads the settings file this command could not, so its port, lists, log and address are
  // not known; the opening says why.
  if (!hosted && !serviceKnown) return;
  say("\n  Client connector");
  // THE REVOCATION LIST, REPORTED (found in review). `isRevoked` used to read an unreadable denylist as
  // "not revoked", so a named-but-absent file made every revocation silently ineffective: measured on a
  // default install, a revoked key completed a full handshake with nothing logged. It now refuses every
  // key (shared/scope.mjs), and this is where the reader learns why.
  {
    const { defaultDenylistPath } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
    const named = effective("TRADEMARK_MCP_TOKEN_DENYLIST")?.v;
    const dl = named || defaultDenylistPath(homedir());
    try {
      const n = readFileSync(dl, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).length;
      ok(`revocation list readable at ${dl} — ${n} revoked key id(s)`);
    } catch (e) {
      // THE DEFAULT LIST, NOT WRITTEN YET, IS NOTHING REVOKED. That is the key check's own rule
      // (shared/scope.mjs, `isRevoked`): every revocation creates the file it writes to, so its absence is
      // the proof. With no units the first `start` creates it, and before then this warned a newcomer that
      // revoking would silently do nothing (measured on a fresh install of a beta, 2026-11-04). "Before
      // then" is start's own first-run test, as for the store above: no grants file and no repository yet.
      // Once start has run it hands its door this path BY NAME, and a named list the key check cannot read
      // refuses every key; so does a list the settings name, or one on a machine with units. Those are
      // still the fault below.
      const handed = hosted ? null : startPaths({ env: { ...(serviceFileEnv ?? {}), ...process.env } });
      if (!named && handed && e?.code === "ENOENT"
          && !existsSync(handed.grants) && !existsSync(join(handed.configStore, ".git"))) {
        info(`no revocation list yet at ${dl}: no key has been revoked. The first \`${invoke("start")}\` creates it.`);
      } else {
        // NOT `warn`. The door refuses every key while its list cannot be read, so every assistant connected
        // to it stops, and this sentence is the door's own (mcp-server/lib/http-handler.mjs).
        blocking(`the revocation list at ${shownPath(dl)} cannot be read — this install cannot `
          + "check whether keys have been revoked, so it is refusing all of them. "
          + `Run \`${invoke("start")}\` — it creates the list.`);
      }
    }
  }
  // ── IS THIS DOOR'S ACCESS LOG BEING WRITTEN, AND WHERE? ───────────────────────────────────────────
  //
  // A client's assistant can list runs, read reports and pull artifacts through this door. The record of
  // what a key did is the only way to answer a client, a lawyer or an incident review afterwards, and a
  // log nobody can find is a log nobody checks.
  //
  // THE OVERRIDE IS READ FROM THE UNIT, NOT FROM THIS PROCESS. `TRADEMARK_MCP_AUDIT_LOG` decides where
  // the writer appends, and the writer is the service — so this command's own environment is not the
  // answer and using it would produce a confident report about a file the door never touches. Where the
  // two disagree, that disagreement is the finding and is said out loud rather than resolved silently.
  //
  // WITH NO OVERRIDE THERE ARE TWO CANDIDATES, and which one the writer picked depends on what existed
  // when IT started — a legacy path is kept if it is already there, so that a compliance trail is not
  // split in two by a moved default. `auditPaths()` is the module's own reader for exactly this and is
  // called rather than re-derived; re-deriving that branch here is the defect its source warns about.
  try {
    const { auditPaths: auditCandidates } = await import(pathToFileURL(join(REPO, "mcp-server", "lib", "audit.mjs")).href);
    const seen = hosted ? unitValue(unitEnv, "TRADEMARK_MCP_AUDIT_LOG") : { state: "unset", value: null };
    if (seen.state === "unknown") {
      info(couldNotDetermine("TRADEMARK_MCP_AUDIT_LOG", unitEnv) + " The access log's location cannot be named.");
    } else {
      const mine = String(process.env.TRADEMARK_MCP_AUDIT_LOG ?? "").trim();
      if (seen.state === "unset" && mine) {
        warn(`this shell sets TRADEMARK_MCP_AUDIT_LOG and the units do not, so the door is NOT writing where `
          + `this command would look. The door's log is at its default; ${mine} is this shell's answer only.`);
      }
      const paths = seen.state === "set" ? [seen.value] : auditCandidates();
      let wrote = null;
      for (const p of paths) {
        try { const s = statSync(p); if (s.size > 0) { wrote = p; break; } } catch { /* not this one */ }
      }
      if (wrote) {
        // WHAT WAS READ, AND NOTHING MORE. This said "is being written" from any non-empty file — a claim
        // about activity made from a file's size, printed over a log whose only line was a test's
        // (measured 2026-09-19). Reworded as the owner ruled, 2026-09-19.
        ok(`the client door's access log has entries: ${wrote}`);
      } else {
        // NOT-YET-WRITTEN IS NOT UNWRITABLE. A door nobody has called through has no log, and saying it
        // is broken would be the same lie as calling an unreachable unit inactive.
        //
        // NAME THE ONE THE WRITER WOULD PICK, WHICH IS NOT SIMPLY THE FIRST. With no override there are
        // two candidates and the older is kept only when it is ALREADY THERE, so that a compliance trail
        // is not split by a moved default. Naming the older one unconditionally would print the
        // integrator platform's folder at setup on installs that have no such file — a folder this engine
        // does not require and whose mention was deliberately removed from this command. Where it does
        // exist it IS the log and is named, because that is then the true answer.
        const existing = paths.find((c) => { try { statSync(c); return true; } catch { return false; } });
        const willUse = existing ?? paths[paths.length - 1];
        const dir = dirname(willUse);
        let writable = null;
        try { accessSync(dir, constants.W_OK); writable = true; } catch (e) { writable = e?.code === "ENOENT" ? null : false; }
        if (writable === false) {
          blocking(`the client door's access log cannot be written: ${dir} is not writable by this user. `
            + "Every call through this door would go unrecorded, and an absent record reads as nothing happened.");
        } else if (writable === null) {
          info(`no access log yet at ${willUse} and its directory does not exist — the door creates it on the `
            + "first call. Nothing has come through it, or nothing has since the path last changed.");
        } else {
          info(`no access log yet at ${willUse}, and its directory is writable — nothing has come through `
            + "this door yet. The first call creates it.");
        }
      }
    }
  } catch (e) {
    info("could not check the client door's access log — this is a report "
      + "that this command could not look, not that the log is missing.");
  }

  try {
    const { clientDoorState: doorState, describeDoorState, connectKeyReport, CLIENT_DOOR_UNIT: doorUnit } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
    const { loadGrants: readGrantsFile, isRevoked: revokedCheck } = await import(pathToFileURL(join(REPO, "shared", "scope.mjs")).href);
    // ── CONFIGURED IS NOT RUNNING, AND THIS IS THE SURFACE IT WAS MEASURED ON ──
    //
    // `describeDoorState` was written for exactly this block and then never called from it: the split
    // it encodes sat in `shared/client-door.mjs` with no caller in `bin/` or `driver/`, while doctor
    // went on printing the three sentences the split replaces. The defect testing measured is one of
    // them — a `connect` that died at `daemon-reload` had already written the fence and placed both
    // units, and doctor said "the client door is on" over a unit that was inactive with nothing on its
    // port. Every angle read as configured, because configured is all anything asked.
    //
    // `active` IS MEASURED HERE, and null when it could not be. `systemctl --user show` writes nothing,
    // which is doctor's contract, and a box with no session bus — the very shell that produced the
    // measured defect — throws and leaves the answer null. NULL IS NOT FALSE: reporting a door as down
    // because systemd could not be reached is the same lie in the other direction, and the four-state
    // description exists to say "nobody asked" out loud rather than pick a colour.
    let doorActive = null, doorActiveState = null, doorSubState = null, doorRestarts = 0;
    let doorAskFailed = null;
    try {
      // STDERR IS CAPTURED, NOT INHERITED. On a box with no user session bus — a fresh install, before
      // anyone has logged in properly — systemctl writes "Failed to connect to bus: No medium found"
      // to its own stderr, and with stderr inherited that sentence landed in the middle of this report
      // in systemd's voice, under a heading, explaining nothing to the reader it reached. The null
      // below was already the right answer; the leak was the whole defect.
      const out = execFileSync("systemctl", ["--user", "show", doorUnit, "-p", "ActiveState", "-p", "SubState", "-p", "NRestarts"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const f = Object.fromEntries(out.trim().split("\n").map((l) => l.split("=")));
      // BOTH FIELDS, the same pair `clearotron status` and `connect`'s health probe read. `ActiveState`
      // alone calls a Type=simple unit active the instant it forks, so a door that exits on its first
      // line answers "active" for about a second.
      doorActive = f.ActiveState === "active" && f.SubState === "running";
      // THE PAIR TRAVELS TOO. Collapsed to a boolean, a crash loop and a
      // never-started unit print the same sentence, and they have different next steps.
      doorActiveState = f.ActiveState ?? null;
      doorSubState = f.SubState ?? null;
      doorRestarts = Number.isFinite(Number(f.NRestarts)) ? Number(f.NRestarts) : 0;
    } catch (e) {
      // Stays null — nobody could ask, which is the third answer. The reason is kept so it can be said
      // in this command's voice where it matters, rather than printed raw where it does not.
      doorAskFailed = String(e?.stderr ?? "").trim().split("\n")[0] || e?.message || "systemctl could not be run";
    }
    // ONLY WHEN THE ANSWER WOULD HAVE MATTERED. If the unit is not installed, its activity is not a
    // question the reader has, and a could-not-look line about it would be noise on every fresh box.
    if (doorAskFailed && existsSync(join(unitDir, doorUnit))) {
      warn(`could not ask systemd whether ${doorUnit} is running. That is this command `
        + "failing to look, not a report that the door is down.");
    }
    // THE RESTART COUNT IS HISTORY, AND THIS IS WHERE IT IS WORTH READING. It
    // used to be printed by `start --background`, where it can only ever be zero: that path either
    // installs the units fresh or refreshes them, and an explicit `systemctl restart` sets the counter
    // to 0. MEASURED ON systemd 255.4-1ubuntu8.17, and the version travels with the claim on purpose:
    // that reset is not documented contract, and the note which lived here first — "only `reset-failed`
    // clears it" — was an unmeasured premise repeated until it was believed. Doctor is the command a
    // reader runs on a box they did NOT just restart, so a
    // count above zero here is real: the door has died at least once and systemd brought it back.
    //
    // `info`, NOT a problem and not a blocker. It decides nothing — a door failing NOW reads
    // `activating/auto-restart` and is reported by the state description below. This is the line that
    // stops a reader concluding "it is fine" from a green door that has been quietly restarting, and
    // it names the command that clears the count WITHOUT touching the running process.
    if (doorRestarts > 0 && doorActive)
      info(`${doorUnit} has restarted ${doorRestarts} time(s) since it was loaded — history, not a fault: `
        + `it is running now. \`journalctl --user -u ${doorUnit} -n 50\` shows why it went down; `
        + `\`systemctl --user reset-failed ${doorUnit}\` clears the count without restarting it.`);
    // THE UNITS' ENVIRONMENT, NOT THIS SHELL'S (F34) — the second of the two false problems. On a
    // hosted box the door's fence flag lives in the file the units load; reading it here from
    // process.env reported a fully-configured door as half-configured, while the running service's own
    // log said account access was ON.
    const doorEnvKnown = !hosted || unitEnv?.known === true;
    const doorEnv = hosted && unitEnv?.known === true ? unitEnv.env : process.env;
    if (!doorEnvKnown) warn(couldNotDetermine("CLIENT_MCP_ACCOUNT_ACCESS", unitEnv));
    // THE PORT AND ITS ALLOW-LIST ARE ONE SETTING, AND NOTHING SAID SO (found in an operator pass).
    //  `start` derives CLIENT_MCP_ALLOWED_HOSTS from the port it resolved, so moving the
    // port THROUGH start works. Moving it in the env file the units load does not: the door binds the
    // new port and then answers "403 Invalid Host header" on every request, because the allow-list still
    // names the old one. A door that is up, listening, and refuses everything is the worst of the three
    // states to debug, and nothing surfaced the mismatch.
    {
      const { clientDoorPort: portOf, allowedHosts: hostsFor } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
      const declared = String(effective("CLIENT_MCP_ALLOWED_HOSTS")?.v ?? "").trim();
      if (declared) {
        const port = portOf(doorEnv);
        const wanted = hostsFor(port, doorEnv).split(",");
        // ONE ENTRY IS ENOUGH: the list may legitimately carry a public hostname as well, so this asks
        // whether the loopback pair for THIS port is in it, not whether the strings are equal.
        const covers = wanted.filter((h) => h.startsWith("127.0.0.1:") || h.startsWith("localhost:"))
          .some((h) => declared.split(",").map((x) => x.trim()).includes(h));
        if (!covers)
          blocking(`CLIENT_MCP_ALLOWED_HOSTS does not name port ${port}, which is where the client door binds. `
            + "The door will start and answer 403 Invalid Host header on every request. These two are one "
            + `setting: move the port and the list together — for this port it needs 127.0.0.1:${port} and localhost:${port}.`);
      }
    }

    // IS ANYTHING ANSWERING? (found in review) The unit file is evidence about the
    // background shape only. A foreground `clearotron start` runs the door as its own child with no unit
    // at all, and this section then told a reader whose door was listening that it "is not set up here",
    // pointing them at the command they had just run. One loopback connect settles it, and null stays
    // null — a probe that could not be made is not a door that is absent.
    let doorListening = null;
    try {
      const { clientDoorPort: portOf } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
      const { createConnection } = await import("node:net");
      doorListening = await new Promise((resolve) => {
        const sock = createConnection({ host: "127.0.0.1", port: portOf(doorEnv), timeout: 700 });
        const done = (v) => { sock.destroy(); resolve(v); };
        sock.once("connect", () => done(true));
        sock.once("timeout", () => done(null));      // no answer in time is not proof of absence
        sock.once("error", (e) => done(e.code === "ECONNREFUSED" ? false : null));
      });
    } catch { /* stays null — nobody could ask */ }
    // WHOSE LISTENER. Only this install's own evidence counts: its unit running (which binds this very
    // port), or a live start of this install whose record names the port. Anything else on the port is
    // somebody's process, and on a shared box usually another account's door.
    let doorOwnListener = null;
    if (doorListening === true) {
      if (doorActive === true) doorOwnListener = true;
      else {
        try {
          const { clientDoorPort: portOf } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
          const { readRunning } = await import(pathToFileURL(join(REPO, "shared", "running-start.mjs")).href);
          if (readRunning().some((r) => r?.ports?.client === portOf(doorEnv))) doorOwnListener = true;
        } catch { /* stays null — an unread record is not a claim either way */ }
      }
    }
    const door = doorState({ env: doorEnv, unitDir, exists: existsSync, active: doorActive,
      listening: doorListening, ownListener: doorOwnListener, activeState: doorActiveState, subState: doorSubState });
    // EVERY COMMAND THROUGH `invoke`. Doctor's own guard runs every command doctor
    // prints from a directory that is not the install; a literal `clearotron start` in that text is
    // `command not found` for a reader with no shim, and the guard caught exactly that the moment this
    // function acquired its first caller.
    const said = describeDoorState(door, { unit: doorUnit, closeCmd: invoke("disconnect"),
      startCmd: invoke("start"), connectCmd: invoke("connect") });
    if (said.level === "ok") ok(said.text);
    else if (said.level === "problem") problem(said.text);
    else info(said.text);
    let grantsForKeys = null;
    try { grantsForKeys = readGrantsFile(); } catch { warn("issued-key records unreadable"); }
    const report = connectKeyReport(grantsForKeys ?? {}, { revoked: (jti) => revokedCheck(jti) });
    if (!report.rows.length) info("no issued connect key is on record (keys minted before records were kept do not appear here)");
    for (const r of report.rows) {
      const line = `connect key ${r.jti} (${r.sub ?? "unknown identity"}) — ${r.state}`
        + (r.expires ? `, expires ${r.expires.slice(0, 10)}` : "");
      if (r.state === "valid") ok(line);
      else info(line);
    }
    // No "revocation list not configured" problem any more: with TRADEMARK_MCP_TOKEN_DENYLIST unset, every
    // door reads the install's default list (isRevoked, shared/scope.mjs), which is where disconnect writes.
    // THE PUBLISHED ADDRESS, AND WHETHER IT ANSWERS (acceptance 2). Reported here
    // rather than beside the unit, because the unit running and the address being reachable are
    // different facts and the second is the one a client depends on.
    const { clientDoorReachability, carriesUserOrPassword } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
    // FROM THE FILE THE UNITS LOAD, NOT THE SHELL THIS COMMAND WAS TYPED IN (the same family,
    // met again here). On a hosted box the published address lives in the units' environment,
    // and reading `process.env` reported "no client connector address is published — that is correct
    // for a local install" about a deployment that publishes one. Every verdict below rests on this
    // value, including the audience comparison, so a wrong reading here is not one wrong line.
    const published = effectiveForService("CLEAROTRON_CLIENT_MCP_URL")?.v ?? null;
    // A SHORT, CHEAP ASK, and a failure to reach IS the finding rather than a failure to look — the
    // property under test is reachability itself. What would be dishonest is calling an address green
    // because nothing asked, which is why `probe` stays null when there is nothing to ask about.
    // An address with a user or a password in it is not asked: an assistant's client refuses it before connecting, and
    // the check below says so (design, 2026-11-27).
    let probe = null;
    if (String(published ?? "").trim() && !carriesUserOrPassword(published)) {
      try {
        const ctl = AbortSignal.timeout(2500);
        const res = await fetch(published, { method: "GET", signal: ctl, redirect: "manual" });
        // ANY ANSWER AT ALL IS REACHABILITY. This door speaks MCP, not HTTP GET, so a 405 or a 400 from
        // it is a door answering; only a 5xx says something in front of it is broken. Demanding 200
        // would red a correctly-configured deployment.
        // THE CHALLENGE FORM TRAVELS WITH THE STATUS ( — F57). `headers.get`
        // returns null when the header is absent — a looked-and-none answer, not a did-not-look — and
        // the readers separate those, so a probe that omits the field reads as never-looked rather
        // than silently as "no challenge".
        // THE REDIRECT TARGET TRAVELS WITH IT. This request is already made with
        // `redirect: "manual"`, so the Location an unauthenticated caller is handed is right here —
        // and it is where Cloudflare Access puts the audience. Reading it from THIS response rather
        // than asking a second time keeps `doctor` to one request per address, and keeps both answers
        // about the same moment.
        probe = { ok: res.status < 500, status: res.status, error: null,
          challenge: res.headers.get("www-authenticate"), location: res.headers.get("location") };
      } catch (e) { probe = { ok: false, status: null, error: String(e?.cause?.code ?? e?.name ?? e?.message ?? e) }; }
    }
    const reach = clientDoorReachability({ url: published, probe });
    if (reach.state === "pass") ok(reach.message);
    else if (reach.state === "fail") problem(reach.message);
    else info(reach.message);

    // ── AND IS IT THE AUDIENCE THIS INSTALL CHECKS AGAINST? ───────────────────────────────────────
    //
    // The other half of the recreation trap, and the half with no symptom of its own. Deleting and
    // recreating an Access application changes the audience; the existing warning fires on the
    // CHALLENGE being wrong, so on a box where somebody recreated the application and then fixed the
    // sign-in, everything above reads healthy and the stale audience stays invisible until a real
    // request is rejected.
    //
    // No new credential and no provider API: the audience is in the redirect handed to a caller with
    // no session at all, which is the request just made.
    {
      const { readAudience, audienceVerdict } = await import(pathToFileURL(join(REPO, "shared", "access-audience.mjs")).href);
      const configuredAud = effectiveForService("CLEAROTRON_OIDC_AUDIENCE")?.v ?? "";
      const read = readAudience(probe ?? { error: "the published address was never asked" });
      // NOTHING IS CLAIMED ABOUT A BOX THAT USES NO EDGE. With no audience configured AND no Access
      // challenge in front of the address, there is no question here — a local install is not a
      // misconfigured hosted one, and saying so every time is how a reader learns to skim this.
      // AN ADDRESS NOBODY ASKED IS NOT AN EDGE THAT COULD NOT BE REACHED: with nothing published, or an address the check
      // above refused without asking, the stand-in read is "unreachable", and on a local install that said "the edge
      // could not be reached" about an edge it does not have (measured on a stranger's install, 2026-11-28).
      if (configuredAud || (probe && read.kind !== "not-fronted")) {
        const v = audienceVerdict({ configured: configuredAud, read });
        if (v.ok) ok(v.message);
        // A COULD-NOT-LOOK IS SAID, NOT RAISED. The line above has already reported the address as
        // unreachable; repeating it as a second failure teaches the reader that this section
        // double-counts. It still states what was NOT established, which is the whole job.
        else if (v.kind === "could-not-look") info(v.message);
        // NO ACCESS IN FRONT OF THE CLIENT DOOR IS A POSTURE, NOT A FAULT (ruling 2026-09-08).
        //
        // This is the CLIENT connector's address, and how a client reaches it is the client's decision:
        // "client access sitting behind OAuth is totally up to a client — plenty might just run it token
        // based on their own laptop." A door answering with its own Bearer challenge and no Access front
        // is a supported shape, not a misconfiguration, so raising it made `doctor` exit 1 on a healthy
        // deployment and taught its reader to skim the one command that must never be skimmed.
        //
        // It is still SAID rather than dropped, and it still states what was not established: an
        // audience that was never compared is not an audience that agreed. What changed is that the
        // sentence no longer calls a client's own arrangement a finding about this install.
        //
        // Scoped deliberately to `not-fronted` on THIS address. A configured audience that DISAGREES
        // with the one the edge issues is still a fault, and the portal and ops surfaces are untouched —
        // they are checked elsewhere and Access in front of them is not optional.
        else if (v.kind === "not-fronted") {
          info(`nothing is fronting this hostname with Access — ${read.why}. That is this client door's `
            + "posture rather than a fault: a client may reach it with its own token and no Access in "
            + "front, which is a supported shape. The configured audience was not compared against this "
            + "address, so nothing here says the two agree.");
        }
        else problem(v.message);
      }
    }

    // ── CAN AN ASSISTANT ACTUALLY SIGN IN? (opt-in) ───────────────────────────────────────────────
    //
    // The check above reads the CHALLENGE FORM, which is the first of two provider settings that decide
    // this. The second — whether the vendor's own redirect address may register — has no symptom a
    // reader can interpret: the connector fails after the browser opens, which looks like a different
    // bug. It cannot be read; it has to be asked, and asking CREATES a client. So it is opt-in, it
    // announces the side effect first, and its control runs before any vendor.
    if (PROBE_CONNECTOR && String(published ?? "").trim()) {
      const { registrationEndpointFrom, probeRegistration, describeRegistration } =
        await import(pathToFileURL(join(REPO, "shared", "connector-signin-probe.mjs")).href);
      say("");
      say("  --probe-connector: asking this door's sign-in whether each assistant vendor could register.");
      say("  Each attempt that SUCCEEDS creates a throwaway OAuth client on your account, which you may");
      say("  delete afterwards. Nothing else in this command writes anything.");
      let disco = { error: "not asked" };
      try {
        const wk = new URL("/.well-known/oauth-authorization-server", published);
        const res = await fetch(wk, { signal: AbortSignal.timeout(5000), redirect: "manual" });
        disco = { status: res.status, document: res.status === 200 ? await res.json().catch(() => null) : null };
      } catch (e) { disco = { error: String(e?.cause?.code ?? e?.name ?? e?.message ?? e) }; }
      const found = registrationEndpointFrom(disco);
      if (!found.endpoint) {
        // COULD-NOT-LOOK AND WILL-NOT-REGISTER ARE DIFFERENT ANSWERS, and `looked` is what separates
        // them: one is a blind spot to report, the other is a fact about the provider.
        (found.looked ? info : warn)(`sign-in registration: ${found.why}`);
      } else {
        const post = async (url, body) => {
          try {
            const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
            return { status: r.status, error: null };
          } catch (e) { return { status: null, error: String(e?.cause?.code ?? e?.name ?? e?.message ?? e) }; }
        };
        const result = await probeRegistration({ post, endpoint: found.endpoint });
        for (const line of describeRegistration(result, { host: new URL(published).host })) {
          if (line.state === "pass") ok(line.text);
          else if (line.state === "fail") problem(line.text);
          else warn(line.text);
        }
        const made = result.vendors.filter((v) => v.accepted).length + (result.looked ? 1 : 0);
        if (made) info(`${made} throwaway OAuth client(s) were created by this probe, including the control.`);
      }
    }
  } catch { warn("the client-connector state could not be read"); }
}

function sayVerdict(probeTurnRan, refusal = null) {
  say("");
  // A BLOCKER THAT STOPS EVERY SEARCH IS SAID FIRST IN THE VERDICT TOO, WITH ITS FIX. The exit status stays the
  // contract below, so a reader who reads only the end is the one this is for. Where the opening was the
  // refusal's own sentence, the verdict opens with the same sentence, which names what is missing and the
  // command that sets it. On a machine with background units, "Will a search run?" is the opening, its blocking
  // row names the file to set, and it is already the first row of the list below.
  if (refusal) say(`  ${refusal}\n`);
  // NAMED, NOT COUNTED, AND NAMED FIRST — before the problem count and independently of it. Listing
  // blockers only when `problems` is empty would reproduce this command's original defect one level up:
  // an install with one misconfiguration AND no register would print the count, exit 1, and never
  // mention that nothing can search. Both are true at once, so both are said.
  if (blockers.length) {
    say(`  This install cannot do everything yet:`);
    for (const b of blockers) say(`    · ${b}`);
    say("");
  }
  if (problems.length || inert.length) {
    const parts = [];
    if (problems.length) parts.push(`${problems.length} problem(s)`);
    // NAMED SEPARATELY, NOT FOLDED INTO THE PROBLEM COUNT. An ignored setting and a broken one need
    // different actions from the reader — edit a file versus fix a credential — and a single number
    // covering both sends them to the wrong one.
    if (inert.length) parts.push(`${inert.length} setting(s) being ignored`);
    say(`  ${parts.join(" and ")}. ${probeTurnRan ? TURN_KEPT_ITS_FILES : "Nothing was written — this command only reads."}\n`);
    return 1;
  }
  // The exit status stays 0: an unfinished install is not a broken one, and `--check` separates an
  // absence from a misconfiguration. What changed is that the closing line no longer says nothing is
  // wrong while something that stops the product stands above it.
  if (blockers.length) {
    say(`  Nothing is MISconfigured — fix those and nothing else here needs changing. ${probeTurnRan ? TURN_KEPT_ITS_FILES : "Nothing was written."}\n`);
    return 0;
  }
  say(`  Nothing wrong with what is configured. ${probeTurnRan ? TURN_KEPT_ITS_FILES : "Nothing was written."}\n`);
  return 0;
}

// ── CLI gate ─────────────────────────────────────────────────────────────────────────────────────────
// Everything above is importable: the helpers are what the tests exercise directly, and importing this
// file must not start a wizard. Same gate driver/dev-portal.mjs uses.
// SETUP'S ONE READLINE KEEPS NO HISTORY. Readline remembers recent answers for the up-arrow, and a key
// typed at a masked prompt, or pasted at a yes/no one, is an answer like any other: an up-arrow at the
// next question brought it back in full, showed it and submitted it. Setup never needs an earlier answer
// back. Exported so the test drives the options this file uses; above the call below, which reads it.
export const SETUP_READLINE = Object.freeze({ terminal: true, historySize: 0 });

/**
 * What setup says when it cannot move out of npx's cache, and the install that lasts, ON THIS CHANNEL.
 * `npm install -g clearotron` installs the stable, so on a beta it named the other channel.
 */
export function stuckInNpxCacheNote(skip, pkg = channelPackage()) {
  return [
    `\n  Note: this is running from npm's temporary npx cache and cannot be moved out of it here (${skip}).`,
    `  It will stop working when npm cleans that cache. \`npm install -g ${pkg}\` installs it permanently.\n`,
  ];
}

if (!isEntrypoint(import.meta.url)) {
  // imported, not run — do nothing else
} else {
await runCli();
}

async function runCli() {
if (has("--help") || has("-h")) {
  // The usage block is lines 2..N of this file, and N is DERIVED — read to the first line that is not
  // a comment. It used to be a hand-counted slice, "widened by one when --probe-engine was added", and
  // its own comment said a slice that drifts off the block prints half a synopsis with nothing to say
  // so. Nothing pinned the number, so the next flag would have silently truncated it. (issue 1871)
  console.log(usageBlock(readFileSync(fileURLToPath(import.meta.url), "utf8")));
  process.exit(0);
}

if (CHECK_ONLY) process.exit(await runCheck());

// ── the wizard ───────────────────────────────────────────────────────────────────────────────────────
if (!input.isTTY) {
  console.error("\nsetup: this is an interactive wizard and stdin is not a terminal.\n"
    + `Run it in a terminal, or use \`${invoke("doctor")}\` to see what is configured.\n`);
  process.exit(2);
}

// ── OUT OF NPX'S CACHE, BEFORE ANYTHING IS WRITTEN ─────────────────────────────────────────────────────
//
// Run from npx, this program lives in npm's cache, and everything below would be wired to a directory npm
// deletes: the launcher, and the connect line an assistant is registered with. So the install first puts
// this same version somewhere permanent (shared/permanent-install.mjs) and runs itself from there. Nothing
// has been written yet, so a failure here costs nothing, and it stops rather than carrying on: an install
// finished from the cache is the defect, not a fallback.
const move = relocationPlan();
if (move && !move.skip && process.env.CLEAROTRON_RELOCATED !== "1") {
  say(`\n  This is running from npm's temporary npx cache. Installing clearotron ${move.version} to ${move.prefix}`);
  say("  first, so the launcher and your assistants keep working after npm cleans that cache or you update.\n");
  // The npm that launched this, when npm says which: no second npm is guessed at.
  const npmCli = process.env.npm_execpath;
  const r = npmCli && existsSync(npmCli)
    ? spawnSync(process.execPath, [npmCli, ...move.npmArgs], { stdio: "inherit" })
    : spawnSync("npm", move.npmArgs, { stdio: "inherit" });
  if (r.status !== 0 || !existsSync(move.entry)) {
    console.error(`\n  Could not install clearotron to ${move.prefix}${r.error ? ` (${r.error.message})` : ""}. Nothing was installed, and nothing of yours was changed.`);
    console.error(`  Run \`npm install --global --prefix ${move.prefix} clearotron@${move.version}\`, then \`${join(move.prefix, "bin", "clearotron")} install\`.\n`);
    process.exit(1);
  }
  // THE REST OF THE INSTALL RUNS FROM THE PERMANENT COPY, with npm's marks of an npx arrival taken off, so
  // it prints the commands of the install it now is.
  const env = { ...process.env, CLEAROTRON_RELOCATED: "1" };
  for (const k of ["npm_command", "npm_lifecycle_event", "npm_execpath"]) delete env[k];
  const moved = spawnSync(process.execPath, [move.entry, "install", ...process.argv.slice(2)], { stdio: "inherit", env });
  process.exit(moved.status ?? 1);
}
if (move?.skip) for (const line of stuckInNpxCacheNote(move.skip)) console.error(line);

// A credential typed at a prompt is echoed by the terminal and then sits in scrollback, in tmux history,
// in whatever the reader pastes into a bug report. So the echo is muted while a secret is being typed:
// the output stream readline writes through drops everything while `muted` is set.
let muted = false;
// AND WHILE A YES/NO QUESTION IS OPEN, only what can still become its answer is echoed
// (shared/yes-no-echo.mjs), so a key pasted there is never shown. `rl` is read only while one is open.
let yesNo = false;
const maskedOutput = new Writable({
  write(chunk, enc, cb) {
    if (!muted) {
      const out = yesNo ? yesNoEchoOf(String(chunk), { line: rl.line, prompt: rl.getPrompt() }) : chunk;
      if (out.length) output.write(out, yesNo ? undefined : enc);
    }
    cb();
  },
});
const rl = createInterface({ input, output: maskedOutput, ...SETUP_READLINE });
const askRaw = async (q) => (await rl.question(q)).trim();
const askSecretRaw = async (q) => {
  output.write(q);
  muted = true;
  try { return (await rl.question("")).trim(); } finally { muted = false; output.write("\n"); }
};
// A YES/NO READ: the echo is filtered for exactly as long as the question is open (see maskedOutput).
const askYesNo = async (q) => { yesNo = true; try { return (await rl.question(q)).trim(); } finally { yesNo = false; } };
/**
 * Yes/no with an explicit default. Enter takes the default; nothing else is guessed at, except a key.
 *
 * A question that offers to take a key (`key: true`) accepts one pasted as the answer. The echo has
 * already kept it off the screen, and asking for it a second time would only invite a second paste.
 * Every other yes/no question still says "Please answer y or n." to anything that is not one.
 */
const confirmOrKey = async (q, def = true, { key = true, what = "key" } = {}) => {
  for (;;) {
    const raw = await askYesNo(`  ${q} ${def ? "[Y/n]" : "[y/N]"} `);
    const a = raw.toLowerCase();
    if (a === "") return { yes: def, value: null };
    if (["y", "yes"].includes(a)) return { yes: true, value: null };
    if (["n", "no"].includes(a)) return { yes: false, value: null };
    if (key && looksLikeAKey(raw)) {
      info(`that looks like the ${what} itself, so it is taken as the answer. It was not shown.`);
      info(`received — ${raw.length} characters`);
      return { yes: true, value: raw };
    }
    say("  Please answer y or n.");
  }
};
const confirm = async (q, def = true) => (await confirmOrKey(q, def, { key: false })).yes;
/**
 * — `skippable` IS THE WHOLE ANSWER TO "WHICH PROMPTS MAY BE LEFT EMPTY", DECIDED ONCE.
 *
 * The header promises "Enter takes the default in brackets". A prompt with no default and no way out
 * breaks that promise silently: empty re-prompts forever, and the reader has no screen-level reason to
 * believe anything but Ctrl-C will end it. So a prompt a reader can REACH WITHOUT HAVING CHOSEN to
 * supply that value is marked skippable, says so IN ITS BRACKETS where the header sent them looking,
 * and returns null. Every caller then has to decide what an absent value costs and say it — which is
 * the point: `skipped` is not optional decoration, it is the sentence the reader needs.
 *
 * Deliberately NOT skippable: a prompt the reader chose their way into — the binary path they asked to
 * give, the API key they picked the metered lane for, the optional credential they answered yes to.
 * Those already have an Enter-escape one question earlier, and marking them too would teach that every
 * prompt is optional when the register credential genuinely is not.
 */
const askValue = async (q, { def = "", secret = false, skippable = false, skipped = null } = {}) => {
  for (;;) {
    // — F20, mechanical fix 2. "later" reads as a deferral the product will
    // chase, and nothing does: there is no step that comes back for this. One place, so every skippable
    // prompt in the wizard changes together — which is the point, since the finding was that four
    // consecutive prompts each defensible alone taught the reader that the wording carries no signal.
    const hint = def ? ` [${def}]` : (skippable ? " [Enter to skip]" : "");
    const prompt = `  ${q}${hint} `;
    const a = secret ? await askSecretRaw(prompt) : await askRaw(prompt);
    const v = a || def;
    if (present(v)) {
      // A masked prompt CONFIRMS what it received: the reader cannot see what they typed, and a paste
      // that half-landed looks identical to one that worked. The LENGTH is that confirmation now, and
      // the last four characters are gone.
      //
      // THE TAIL WAS FOUR LIVE CHARACTERS OF A KEY ON STDOUT, on every run. The vendor-dashboard
      // convention it copied is a page you are already signed in to, read once; this is a line that
      // outlives the moment in a script's output, a CI job, a tee'd install or an assistant's
      // transcript — ours had to be masked by hand.
      //
      // NOT GATED ON A TERMINAL, which is what the passphrase does. That gate is right there and wrong
      // here: the leak path this closes includes an assistant driving the terminal, and a session like
      // that has a pty, so `isTTY` is true and the tail would still land in the transcript. A gate that
      // passes in the case you are defending against is not a defence.
      //
      // Length alone still catches the paste this line exists to catch: a truncated paste is a
      // different number of characters, and that is the failure the reader cannot otherwise see.
      if (secret) info(`received — ${v.length} characters`);
      return v;
    }
    if (skippable) { if (skipped) info(skipped); return null; }
    say("  A value is needed here.");
  }
};
/**
 * What "no engine" means, said in ONE place. — the menu's last row and the loop's escape both
 * land here, and two copies would drift the moment one of them was reworded.
 */
const sayNoEngine = () => {
  info(NO_AI_CHOSEN);
};
const choose = async (q, options, def = 0, after = []) => {
  for (const line of menuScreen(q, options, def, after)) say(line);
  for (;;) {
    const a = await askRaw(`  1-${options.length} [${def + 1}] `);
    const n = a === "" ? def + 1 : Number(a);
    if (Number.isInteger(n) && n >= 1 && n <= options.length) return options[n - 1];
    say(`  Pick a number from 1 to ${options.length}.`);
  }
};

const candidate = {};
let aborted = null;
// WHAT SETUP HAS ALREADY PUT ON THE MACHINE, for the line a cancel prints (cancelledLine). Run from npx, the
// copy this process runs from was installed by the process that started it, under the same prefix.
const installedCopy = process.env.CLEAROTRON_RELOCATED === "1" ? { version: ownVersion(), prefix: permanentPrefix() } : null;
let installedEngine = null;
let setupTurnRan = false;
const leftSoFar = () => ({ copy: installedCopy, engine: installedEngine, turnRan: setupTurnRan });
try {
  say("\n  Trademark clearance engine — setup\n");
  say("  One question at a time. Enter takes the default in brackets.");
  // "No setting", not "Nothing": by the end of a cancelled setup its own copy, the AI's program and a test
  // turn's files may be on the machine (cancelledLine), and only the settings wait for the checks.
  say("  No setting is written until each credential you give has been checked, except a paid register key: checking it would cost you, so it is written on your word.\n");

  // ── BEFORE YOU START, derived from what the product declares it needs ──────
  //
  // The wizard used to ask for each credential only at the moment it needed it, so a reader learned
  // what to prepare by failing the question — the owner's own first run, in his words. The list below
  // is DERIVED: the engines from ENGINE_BINARIES, the search vendors from the same adapter tables the
  // prompts loop over, each wearing its own table row's where-to-get line. A hand-kept copy here would
  // be the SERPAPI defect again, one screen earlier. Everything but the organisation's name is skippable.
  // THE BANNER — once, on entry, named (ruling 2026-08-31). Not on every
  // command: a banner every verb prints is how a product becomes tiresome to use twice. It sits here
  // rather than at the top of main() so that `--check`, which writes nothing and is run repeatedly,
  // does not wear it either.
  say("");
  say(banner({ title: "Clearotron setup", subtitle: "one pass, and everything here but your organisation's name is skippable", style,
               mark: bracketAsciiCells(), columns: process.stdout.columns }));
  say("");
  // ── WHAT THIS INSTALLATION RUNS: clearances, watching, or both (driver/watch/setup.mjs) ─────────────
  // Asked first, as the design asks it, so Watching only meets no question about an AI or a register. An
  // installation that never chose watching is offered Clearances only, and that answer changes nothing.
  const savedSettings = existsSync(ENV_PATH) ? readEnvFile(ENV_PATH) : {};
  const services = await choose(SERVICES_QUESTION, SERVICE_CHOICES.map((c) => ({ ...c, label: `${c.label} — ${c.detail}` })),
    Math.max(0, SERVICE_CHOICES.findIndex((c) => c.id === servicesOffered(savedSettings))));
  // The register chosen in the clearance steps, read again after them; Watching only chooses none.
  let spec = null;
  let registerSelected = false;
  if (services.clearances) {
  say(`  ${style.bold("Before you start")} — what this setup can take, so nothing here surprises you:`);
  // `product`, not `label`: the labels are engineer sentences carrying flag names, and a question a
  // lawyer reads may not (the first rule). The AI by the name the engine question gives it.
  say(`    · Which AI runs the searches (${Object.values(ENGINE_BINARIES).map((e) => e.product).join(" or ")}),`);
  say("      and how it is paid for: a subscription you sign in with, an API key, or, for Claude,");
  say("      your own cloud account.");
  say("    · Your trademark register vendor's credential, if you have one (a register can be chosen later).");
  for (const table of [RESEARCH_PROVIDERS, SERP_PROVIDERS]) {
    for (const a of Object.values(table)) {
      say(`    · A ${a.label} key${a.obtain ? ` — ${a.obtain}` : ""}.`);
    }
  }
  say("  Every one can be skipped and added later; each skip states what stays off until you do.\n");
  }

  // 1 ── Node
  say("  Node");
  const nodeV = nodeFloorVerdict();
  if (!nodeV.ok) {
    problem(`node ${nodeV.current} — this engine needs ${nodeV.required} or newer. Upgrade Node and run setup again.`);
    aborted = "node";
    throw new Error("node floor");
  }
  ok(`node ${nodeV.current}`);

  // THE CLEARANCE STEPS — the AI, the register and the search credentials — for an installation that runs clearances.
  // Left unindented so the steps read as they did; the block closes before the data folders, which every install needs.
  if (services.clearances) {
  // 2 ── the engine: which one, which binary, and PROOF that it can run a turn
  //
  // This step used to resolve `claude` and nothing else, then write CLEAROTRON_AI=anthropic-agent five
  // steps later without ever asking. The driver has shipped a second adapter the whole time.
  say("\n  Engine");
  say("  Clearotron runs each step of a search as a short, unattended session of an AI. One AI serves");
  say("  every search on this computer, so it is not chosen per search.");
  let lastPick = null;   // the AI picked on the pass before this one (engineMenuDefault)
  engine: for (;;) {
    // ── THE STATE FIRST, THE QUESTIONS OFF IT ──────────────────────────────
    //
    // The wizard used to ask which engine and how it bills, and only then discover the box could not
    // complete a sign-in — headless over SSH, the owner's own dead end. What is detectable is said
    // before anything is asked, ON THE QUESTION'S OWN ROWS: each says what setup found of that program
    // (foundWords). A block above the question used to say it a second time, with each program's path,
    // where it was found and any API key already set; the path is said once a program is chosen, and a
    // key already set is said at the pay question, where it makes the key the default and is either
    // adopted or named as unused. A sign-in token already set, which that block named and never adopted,
    // is no longer said before the proof turn, which is still handed it with the rest of the shell
    // (proofTurn). Sign-in state itself is deliberately NOT guessed — the proof turn is the
    // only honest answer to it, and a guessed "signed in" that the turn then contradicts costs more than
    // no claim. Resolved once per pass, so a reader who mends something and comes back sees it mended.
    const found = engineMenuState();
    const options = engineOptions(found);
    const pick = await choose(ENGINE_QUESTION, options, engineMenuDefault(options, lastPick, found), PAY_PREAMBLE);
    if (!pick.id) { sayNoEngine(); break; }
    lastPick = pick.id;
    const eng = ENGINE_BINARIES[pick.id];

    let bin = resolveEngineBin(process.env[eng.env] || eng.fallback, { engine: pick.id });
    // Under WSL the Windows build on the appended PATH has been passed over. Said before the install
    // offer below, because otherwise a reader whose Linux install is genuinely missing is asked to
    // install a binary their own `which` already prints — and would decline for the wrong reason.
    const shimNote = windowsShimNote(bin.skipped, eng.fallback);
    if (shimNote) info(shimNote);
    if (!(bin.executable && !bin.relative) && eng.package) {
      // ── SETUP INSTALLS THE ONE PROGRAM THIS ENGINE RUNS ─────────────────────────────────────────────
      //
      // Signing in is a browser round-trip nobody here can perform for someone. Installing the program
      // is not, and the whole sequence (install, hand off to the vendor's own login, prove it with a
      // turn) is work this file already does either side of the gap.
      //
      // NOTHING IS BUNDLED INTO THE PACKAGE. Installing every engine for everyone, before anyone has
      // chosen one, downloaded both programs, and on npm 10 every platform's binaries too. So the program
      // is installed here, for the engine just picked and this platform only, into the engines folder
      // Clearotron owns under the reader's home (driver.config.mjs enginesFolder). That folder needs no
      // root, so there is one route and no prefix to probe, and it is not on PATH, so a copy this machine
      // installs itself later is still found first.
      //
      // THE COMMAND IS SHOWN IN FULL AND THE DEFAULT IS NO. It runs as this user and installs
      // THIRD-PARTY SOFTWARE governed by that vendor's terms rather than by this repository's licence
      // (README §Licence, INSTALL §1), so a reader has to be able to read it before answering. It is an
      // npm install, never the vendor's `curl … | bash`, because a piped remote script cannot be read
      // before it runs, and it is spawned as argv, never through a shell.
      warn(cannotRunLine(eng, bin, process.env[eng.env]));
      say(`    ${eng.label}`);
      say("");
      say(`    ${eng.vendor}'s CLI is ${eng.licence}. Installing it accepts ${eng.vendor}'s`);
      say("    terms, not this product's licence, and this product redistributes no part of it.");
      const dir = enginesFolder();
      say(`    It goes into ${dir}, for this user and this platform only, and not`);
      say("    onto PATH, so a copy this machine installs itself later is used first.");
      say(`    ${installSizeLine(eng)}`);
      say("");
      if (await confirm(`Run \`${engineInstallCommand(eng, dir)}\` now?`, false)) {
        say(`  $ ${engineInstallCommand(eng, dir)}`);
        const npm = npmInvocation(engineInstallArgs(eng, dir));
        const r = spawnSync(npm.command, npm.args, { stdio: "inherit" });
        // THE EXIT CODE IS NOT THE ANSWER, and this is the issue's own rule. An install that exits 0 may
        // have left the vendor's placeholder (npm told to skip install scripts), and one that exits
        // non-zero may still have left a usable program. So what decides is the same resolution the
        // ENGINE resolves with, and after that, a turn.
        if (r.error) problem(`could not run it: ${r.error.message}`);
        else if (r.status !== 0) warn(`that command exited ${r.status ?? "on a signal"} — checking anyway, since its exit code is not what settles this.`);
        bin = resolveEngineBin(eng.fallback, { engine: pick.id });
        if (bin.source === "installed") installedEngine = { vendor: eng.vendor, dir };
        if (bin.executable && !bin.relative) { if (bin.source === "installed") ok(`installed: ${bin.path}`); }
        else warn(cannotRunLine(eng, bin, ""));
        // RESOLVED WITH THE ENGINE'S DEFAULT WORD, NOT THE SETTING IN FORCE. The line above the offer promised
        // to install the program "and use that instead", and it is said only when a setting names a copy that
        // cannot run. A setting that names a program never falls through to the copy setup installed, so
        // resolving with it here found nothing, whatever npm had put in place, and setup asked for a path.
        // The default word is what a run reads once the proof turn passes (engineProgramSetting writes it for
        // the copy setup installed), and it replaces the setting in the file setup writes. So what is found
        // here is what a run will use: the machine's own copy on PATH if it has one, and otherwise the copy
        // just installed, and "installed" is said only of the latter. A failure is said without the
        // setting's name, which only the declined branch below says.
      } else if (namedSetting(eng, process.env[eng.env])) info(ownCopyLine(eng));
    }
    if (!(bin.executable && !bin.relative)) {
      warn(`no usable \`${eng.fallback}\` binary.`);
      say(`    ${eng.label}. Install it, or point at one.`);
      if (!await confirm(`Give the path to a \`${eng.fallback}\` binary now?`, false)) {
        // ── — A LOOP MUST NOT RETURN TO A MENU NOTHING HAS CHANGED ────────────────────────────
        //
        // This `continue` used to be unconditional, and it is the whole defect. Both escapes above
        // default to NO, so a reader taking the header at its word — "Enter takes the default in
        // brackets" — declined the install, declined the path, and landed back on a menu whose own
        // default is the engine that just failed. Nothing differs between iterations, so it never
        // ends. Measured under a PTY on a bare surface: fourteen identical cycles in forty Enters,
        // killed at the cap, never reaching the register step.
        //
        // THE WAY OUT ALREADY EXISTED and was invisible from the screen: the menu's last row. So this
        // offers it rather than moving the menu's default onto it. Moving the default would also move
        // WHICH ENGINE Enter selects on a box that has the second binary and not the first — a vendor
        // the reader did not choose, and a proof turn spent on it, which is not this defect's to
        // decide. `onboard-wizard.test.mjs` fixes row 0 as the production default for that reason.
        if (await confirm("Continue with no engine configured?", true)) { sayNoEngine(); break engine; }
        continue;
      }
      const p = await askValue("Absolute path:");
      bin = resolveEngineBin(p, { engine: pick.id });
      if (bin.relative) warn("that path is relative. Stage subprocesses run with cwd set to the run directory, so it will not resolve — using the absolute form.");
      if (!bin.executable) { problem(`${bin.path ?? resolve(p)} is ${bin.rejected?.[0]?.why ?? "not an executable file"}.`); continue; }
    }
    ok(`found ${bin.path}${bin.source === "installed" ? `, the copy Clearotron installed${bin.version ? ` (${bin.version})` : ""}` : ""}`);
    // THE MENU ROW SAID "choose it to see the fix", AND THIS IS WHERE IT IS SHOWN. A copy below the floor
    // runs, so neither branch above is taken for it, and setup used to print "found" and carry on with the
    // row's promise unkept. It still carries on — an operator may have a reason to sit below the floor — but
    // not before saying so. The version is the one the menu already asked for (cached), or the package's.
    {
      let seenVersion = bin.version ?? null;
      if (!seenVersion) { try { seenVersion = menuVersion(bin.path) ?? null; } catch { seenVersion = null; } }
      if (olderThanFloor(seenVersion, eng.floor) === true) warn(cannotRunLine(eng, { ...bin, version: seenVersion }, process.env[eng.env]));
    }
    // THE TERMS SENTENCE TRAVELS WITH THE PROGRAM, NOT WITH THE INSTALL OFFER. It was said only when this
    // step offered to install the CLI, and a copy Clearotron installed on an earlier run skips that offer, so it is
    // said here too. Using it, rather than installing it, is what accepts the vendor's terms.
    if (bin.source === "installed") {
      say(`    ${eng.vendor}'s CLI is ${eng.licence}. Using it accepts ${eng.vendor}'s`);
      say("    terms, not this product's licence, and this product redistributes no part of it.");
    }

    // ── item 5 — HOW THIS BOX PAYS, asked BEFORE the proof ────────────────────────────────────
    //
    // The wizard used to skip this entirely, and the shape of that miss is why the question sits HERE
    // rather than after the probe. `resolveAuthMode` defaults to `subscription`, and
    // `anthropic-agent.mjs` deletes ANTHROPIC_API_KEY from the stage subprocess under any other mode —
    // so a reader who did the natural thing, exported a key and ran setup, got a probe against a
    // signed-out CLI, a failure that named the binary, and no route to the lane they were paying for.
    //
    // ASKED BEFORE, SO "PROVEN" MEANS PROVEN FOR THIS LANE. `probeEngineTurn` calls `resolveAuthMode`
    // on purpose — it is the door the gateway opens at the top of runStage — so the mode has to be in
    // the probe's environment or the turn proves a billing lane the run will not use. On codex it also
    // reaches that adapter's own auth.json refusal, which is how the subscription half gets proven too:
    // subscription is not the free-of-preconditions option there, it needs `codex login` to have run.
    //
    // The key name comes from ENGINE_BINARIES, never from a literal here: openai's is CODEX_API_KEY and
    // adopting OPENAI_API_KEY instead would write a .env that `auth.mjs` refuses — the same defect this
    // item exists to remove, wearing the other engine.
    const ambientKeyPresent = present(process.env[eng.apiKeyEnv]);
    // A cloud switched on in this shell is the reader's own setup saying how Claude is paid, so it makes the
    // cloud answer the default, as a key in the environment makes the key answer the default.
    const ambientClouds = pick.id === "anthropic-agent" ? cloudsSwitchedOn(process.env) : [];
    const ambientCloud = ambientClouds.length === 1 ? CLOUD_CHOICES.findIndex((c) => c.id === ambientClouds[0]) : -1;
    const pay = payQuestion({ engineId: pick.id, eng, bin });
    const authPick = await choose(pay.question, pay.answers, ambientCloud >= 0 ? 2 : ambientKeyPresent ? 1 : 0);
    let apiKey = null;
    // A cloud answer's settings: the billing word, the cloud's switch and each answer given. They are the
    // probe's environment below and, once it passes, lines in the .env, so a run bills the account proved.
    let cloudEnv = null;
    if (authPick.id === "api-key") {
      if (ambientKeyPresent) {
        apiKey = process.env[eng.apiKeyEnv];
        info(`${eng.apiKeyEnv} is already in your environment — adopting it, so the .env this writes carries the key the test turn uses.`);
      } else {
        apiKey = await askValue(`${eng.apiKeyEnv}:`, { secret: true });
      }
    } else if (authPick.id === "cloud") {
      const cloud = await choose("Which cloud account pays?", CLOUD_CHOICES, Math.max(ambientCloud, 0));
      info(cloud.note);
      const answers = {};
      for (const a of cloud.asks) {
        // A value already in this shell is the default, except a secret: that is adopted and named, and never
        // shown in a prompt.
        const have = process.env[a.env];
        if (a.secret && present(have)) { answers[a.env] = have; info(`${a.env} is already in your environment — adopting it.`); continue; }
        answers[a.env] = await askValue(a.q, { def: present(have) ? have : (a.def ?? ""), secret: a.secret === true, skippable: a.skippable === true, skipped: a.skipped ?? null });
      }
      cloudEnv = cloudSettings(cloud.id, answers);
    }
    if (authPick.id !== "api-key" && ambientKeyPresent) {
      // Not a warning: it is the resolved behaviour, stated once, because the opposite guess is the
      // expensive one. The adapter strips the key under subscription and under cloud, so the probe below
      // really does exercise that lane and the key sitting in the environment changes nothing.
      info(`${eng.apiKeyEnv} is set in your environment and will NOT be used — ${authPick.id} mode strips it from every stage.`);
    }
    const authEnv = cloudEnv ?? { [eng.authEnv]: authPick.id, ...(apiKey ? { [eng.apiKeyEnv]: apiKey } : {}) };

    // THE PROOF. An executable file is not a working engine: a signed-out CLI, an expired credential, an
    // unreachable tier and a spent quota all pass every check above and surface as a stage failure after
    // the run has started. So setup will not write an engine it has not exercised — and the menu's last
    // row exists so that refusal always has somewhere to go.
    say("");
    // — the three lines this replaces were not understood by the reader they were written for.
    // They named `.env` and "stage failure" and "wearing the shape of a model
    // fault" at a reader who is about to answer yes or no, and every one of those is our vocabulary.
    //
    // THE CHECK IS UNCHANGED AND THE REFUSAL IS UNCHANGED. He valued both, and the issue puts them out
    // of scope explicitly — what was wrong was the sentence around them, so only the sentence moved.
    // proofPreamble says what a reader needs to decide with: what the turn costs, and that answering no
    // saves nothing.
    for (const line of proofPreamble({ product: eng.product, billing: authPick.id })) info(line);
    if (!await confirm(proveQuestion({ product: eng.product, billing: authPick.id }), true)) {
      // A SUBSCRIPTION STILL NEEDS ITS SIGN-IN, whether or not the reader wanted the turn: a decline used to end
      // with no sign-in command at all, though the guide says setup shows one. These are the lines a failed turn
      // prints, in the same words, and the question they name by its words follows them, default no. Under a key
      // or a cloud account there is no sign-in to show.
      let provedAfterAll = false;
      if (authPick.id === "subscription") {
        for (const line of signInHandOff(eng, bin, authPick.id, { turnRan: false }).lines) info(line);
        provedAfterAll = await confirm("Signed in? Run the turn now", false);
      }
      // A WAY ON WITHOUT AN AI, BEFORE THE MENU. A declined proof went straight back to the menu, so a reader
      // taking every default went round the same setup again. The question the no-program path already asks
      // offers the way on; no returns to the menu, with this pick its default, and only that answer says so.
      if (!provedAfterAll) {
        if (await confirm("Continue with no engine configured?", true)) { sayNoEngine(); break engine; }
        info("Not proven, so not written. Pick again — the last row configures no engine at all.");
        continue;
      }
    }
    // A TOKEN PASTED BELOW IS SAVED ONLY WITH THE TURN IT PROVED. It was written into the settings as it was
    // pasted, so a reader whose turn still failed, and who then went on without an AI, had it saved unproved.
    let pastedToken = null;
    for (;;) {
      say("  Running one turn…");
      // Read on every try, so a setting the reader fixes in the file between tries is the one the next turn uses.
      const v = await probeEngineTurn(proofTurn({ engineId: pick.id, eng, bin, authEnv, settings: settingsInForce() }));
      // A turn refused before it started the program left no files of the program's own (readCheckContext's runTurn).
      if (v.ok || v.basis !== "config") setupTurnRan = true;
      if (v.ok) {
        ok(`${eng.product} completed a turn on ${PAYS_WITH[authPick.id]} — binary, credential, billing mode and model access all work.`);
        const served = servedLine(v);
        if (served) info(served);
        candidate.CLEAROTRON_AI = pick.id;
        if (pastedToken !== null) candidate[eng.headless.tokenEnv] = pastedToken;
        // ALWAYS WRITTEN, and for the copy Clearotron installed it is the engine's default word: see
        // engineProgramSetting for why leaving it out was not enough.
        candidate[eng.env] = engineProgramSetting(eng, bin);
        candidate[eng.authEnv] = authPick.id;
        if (apiKey) candidate[eng.apiKeyEnv] = apiKey;
        // A cloud answer writes the settings the turn above ran on, every one, so a run bills that account.
        const cloudLines = Object.entries(cloudEnv ?? {}).filter(([k]) => k !== eng.authEnv);
        for (const [k, val] of cloudLines) candidate[k] = val;
        info(`CLEAROTRON_AI=${pick.id}`);
        info(`${eng.authEnv}=${authPick.id} — how the turn above was paid for.`);
        if (apiKey) info(`${eng.apiKeyEnv}=… — adopted, so a run bills the way you just proved.`);
        for (const [k, val] of cloudLines) info(shownSetting(k, val));
        if (bin.source === "installed") info(`${eng.env}=${eng.fallback} — the engine's default: this machine's own \`${eng.fallback}\` once it has one, and the copy Clearotron installed until then.`);
        else info(`${eng.env}=${bin.path} — the absolute form, because a service's PATH is not your shell's.`);
        break engine;
      }
      problem(proofFailureLine(v, eng.product));
      // THE ENGINE'S OWN OUTPUT IS NOT SHOWN (design, 2026-11-28). The verdict above names the outcome and its remedy in
      // the product's words; the program's last lines are the machine's, and they no longer follow it here.
      // — THE HAND-OFF. Signing in is the one step of this sequence nobody here can perform for
      // someone, so the wizard names the command, waits, and re-probes rather than ending at a
      // description of what is wrong. The text comes from ENGINE_BINARIES so the two adapters cannot
      // drift into one set of instructions. BY HOW THE TURN IS PAID FOR (signInHandOff): the sign-in is a
      // subscription's step, and on a cloud or under a key the verdict above has named what to check.
      const handOff = signInHandOff(eng, bin, authPick.id);
      for (const line of handOff.lines) info(line);
      // — found in review, and the same trap closed one prompt over. The default
      // was YES, so Enter re-ran a probe that CANNOT succeed until the reader has signed in somewhere
      // else — and the wizard's own header tells them Enter is the safe key. Driven with Enter it went
      // 19 attempts, no cap and no escape, in a wizard whose header says everything here is skippable.
      //
      // Enter now declines, and the question after it is the one the no-program path asks, whose Enter
      // goes on with no AI: a reader taking every default no longer goes round the menu again. No returns
      // to the engine menu with this AI its default, and that line says what going on without one costs.
      if (!await confirm("Fixed it? Run the turn again", false)) {
        if (await confirm("Continue with no engine configured?", true)) { sayNoEngine(); break engine; }
        info("Not proven, so not written. Back to the engine menu — its last row configures no engine: "
          + "the demo and a replayed report still work, and a real clearance refuses by name until one is set.");
        continue engine;
      }
      // ── THE HEADLESS ENDING ────────────────────────────────────────────────
      //
      // On a box with no browser the interactive sign-in cannot complete, and the documented route had
      // no documented ending: `claude setup-token` walks the sign-in on ANY machine and prints a token
      // this box can hold — but its name appeared nowhere in this repository, so a reader over SSH was
      // told to sign in interactively and left there. The token is captured BY PASTE: the vendor's
      // stream layout is not ours to guess at, and a paste works whatever it prints where. Codex's
      // headless ending writes its own auth file and there is nothing to capture — the command is
      // named, and the re-probe is the proof either way.
      //
      // ASKED AFTER THE RETRY'S YES, NOT BEFORE IT. The hand-off above asks for that yes by name, and a reader
      // who had signed in in the browser met this question first, which wants a no from them. The turn has not
      // run again yet, so a token pasted here is still the one it proves.
      if (handOff.captureToken) {
        // A TOKEN PASTED AT THE YES/NO IS THE ANSWER (confirmOrKey): taken, never shown, not asked for twice.
        const answer = await confirmOrKey(`Did that give you a token to paste? Capture it into ${eng.headless.tokenEnv} now`, false, { what: "token" });
        const tok = answer.value ?? (answer.yes
          ? await askValue(`${eng.headless.tokenEnv}:`, { secret: true, skippable: true, skipped: "Nothing captured." }) : null);
        if (tok !== null) {
          pastedToken = tok;
          authEnv[eng.headless.tokenEnv] = tok;   // the re-probe below must prove the sign-in WITH it
          info(`${eng.headless.tokenEnv} captured — the turn below proves it before anything is written.`);
        }
      }
    }
  }

  // 3 ── ambient keys, one at a time, by name only
  const ambient = AMBIENT_KEYS.filter((k) => present(process.env[k]));
  if (ambient.length) {
    say("\n  Credentials already in your environment");
    say("  These are set in the shell you started setup from. Setup shows the NAME only — never the value.");
    say("  Approve them one at a time; nothing is adopted by default.\n");
    for (const k of ambient) {
      if (await confirm(`Use ${k} from your environment?`, true)) { candidate[k] = process.env[k]; ok(`${k} adopted`); }
      else info(`${k} skipped`);
    }
  }

  // 4 ── register provider
  say("\n  Register provider");
  // "(default)" below is the answer Enter picks, so the line says what the engine does with none: it refuses.
  say("  This decides which register gets searched, and which vendor gets billed. Every search refuses");
  say("  until one is set.");
  // THE INSTALLATION'S REGISTER IS THE DEFAULT, not the only one (ruled 2026-12-17): an
  // organisation can be given its own register and key later, and this one serves every organisation that is not.
  say(`  It is the default: an organisation can be given its own register and key later (\`${invoke("register")}\`),`);
  say("  and this one serves every organisation that is not.");
  // THE LAST ROW IS NOT A REGISTER, as on the AI question, and with the same words. Leaving the register
  // unset was reachable only by picking a vendor and skipping its credential, so a reader who meant "none
  // yet" had to pretend to choose one. Choosing it takes the branch a skipped credential reaches below.
  const provider = await choose("Which register?", [...PROVIDERS.map((p) => ({ label: `${p.label} — ${p.cost}`, spec: p })), { label: "None for now", spec: null }], 0);
  spec = provider.spec;
  if (spec) {
    say(`\n  ${spec.label}: covers ${spec.covers}`);
    for (const w of spec.warnings ?? []) warn(w);
    if (spec.signup && !spec.credentials.every((k) => present(candidate[k]))) {
      say("\n  How to get a credential:");
      for (const l of spec.signup) say(`    ${l}`);
      say("");
    }
  }
  // ── — INSTALL MAY FINISH WITH NO REGISTER. Ruling, 2026-08-26 ──────────────────────
  //
  // Every row of PROVIDERS declares required credentials, and this prompt had no way out, so a reader
  // with no vendor account could not reach the closing screen at all. The menu's "None for now" row is
  // the chosen way here; a skipped credential is the other.
  //
  // A REGISTER IS ALL-OR-NOTHING, WHICH IS WHY ONE SKIP ABANDONS THE WHOLE SELECTION. Half a credential
  // pair is not a working register; writing CLEAROTRON_DATABASE beside it would name an adapter that
  // cannot answer, and a run would fail on the missing key rather than on the honest fact that nobody
  // picked a register. So the selection is written only once every required credential is in hand.
  //
  // NOTHING DOWNSTREAM NEEDED CHANGING, and that is the owner's point rather than luck: CLEAROTRON_DATABASE
  // is single-valued with no default, a run already refuses by name when it is unset
  // (driver.config.mjs), and the Installation settings page already says a register is needed.
  // One register per install, any one of them sufficient, none a precondition for another.
  registerSelected = spec != null;
  // What THIS step collected, so abandoning the selection can take it back. Measured: a register with
  // two required credentials — `euipo`, `free-tier` — let a reader supply the first and skip the second,
  // and the first was written to the .env with no CLEAROTRON_DATABASE beside it. `candidate` is
  // serialised wholesale at the write step, so anything left in it ships. A credential for a register
  // nobody selected is a secret persisted for a decision that was reversed.
  const collectedHere = [];
  for (const k of spec?.credentials ?? []) {
    if (present(candidate[k])) { ok(`${k} already adopted from your environment`); continue; }
    // THE FREE TIER'S US HALF STANDS ON ITS OWN, so a skipped EUIPO credential there is not the end of the
    // register: the reader is offered the US-only row below, and is told nothing is selected only if they
    // decline it.
    const freeTier = spec.id === "free-tier";
    const v = await askValue(`${k}:`, { secret: askedMasked(spec, k), skippable: true,
      skipped: freeTier ? undefined : `${k} not set, so ${spec.id} cannot be configured — this install will have NO register selected.` });
    if (v === null) { registerSelected = false; break; }
    candidate[k] = v;
    collectedHere.push(k);
  }
  if (!registerSelected && spec?.id === "free-tier") {
    for (const k of collectedHere.splice(0)) delete candidate[k];
    const usOnly = PROVIDERS.find((p) => p.id === "uspto-local");
    const next = await choose("Which register?", [{ label: `${usOnly.label} — ${usOnly.cost}`, spec: usOnly }, { label: "None for now", spec: null }], 0);
    if (next.spec) {
      spec = next.spec;
      say(`\n  ${spec.label}: covers ${spec.covers}`);
      registerSelected = true;
      for (const k of spec.credentials) {
        if (present(candidate[k])) { ok(`${k} already adopted from your environment`); continue; }
        const v = await askValue(`${k}:`, { secret: askedMasked(spec, k), skippable: true,
          skipped: `${k} not set, so ${spec.id} cannot be configured — this install will have NO register selected.` });
        if (v === null) { registerSelected = false; break; }
        candidate[k] = v;
        collectedHere.push(k);
      }
    }
  }
  if (!registerSelected) {
    // ONLY what this step collected. A credential ADOPTED from the environment was approved by name at
    // the "Credentials already in your environment" step, BEFORE any register was chosen — it is not
    // this selection's to discard, and it will still be there for whichever register is picked later.
    for (const k of collectedHere) delete candidate[k];
    if (collectedHere.length) info(`${collectedHere.join(" and ")} discarded — not written for a register that was not selected.`);
    say("");
    info("No register is selected, and nothing register-related will be written.");
    info(`Every search refuses until one is set — \`${invoke("doctor")}\` says so on every run, and the`);
    info("  Installation settings page says it too. Re-run setup when you have a credential.");
  }
  for (const k of registerSelected ? (spec.optionalCredentials ?? []) : []) {
    if (present(candidate[k])) { ok(`${k} already adopted from your environment`); continue; }
    info(`${k} is optional. Without it, the offices it serves are DISCLOSED as deferred coverage rather`);
    info("  than searched — the run still works and still tells the truth about what it did not reach.");
    // A VALUE PASTED AT THE YES/NO IS THE ANSWER (confirmOrKey), as at every question that leads to a secret.
    const answer = await confirmOrKey(`Set ${k} now?`, false, { key: askedMasked(spec, k) });
    if (answer.value) candidate[k] = answer.value;
    else if (answer.yes) candidate[k] = await askValue(`${k}:`, { secret: askedMasked(spec, k) });
    else info(`Skipped. Build the index later with: ${invocationPrefix()}clearotron sync`);
  }
  if (registerSelected) {
    // WRITTEN HERE, not at the menu. Before this was set the moment a row was picked, so a reader
    // who could not supply the key still got CLEAROTRON_DATABASE naming an adapter with no credential.
    candidate.CLEAROTRON_DATABASE = spec.id;
    for (const [k, v] of Object.entries(spec.extra ?? {})) {
      candidate[k] = v;
      info(`${k}=${v} (the sandbox is a separate deployment holding a different corpus — production is the one that searches real marks)`);
    }
  }

  // 5 ── validate the register credential BEFORE anything is written
  // Skipped entirely when no register is selected: there is no credential to validate, and asking EUIPO
  // for a token with an undefined client id would refuse and abort a setup that is doing what it was
  // told to do.
  // Driven by what the SPEC declares, not by its id: `free-tier` composes EUIPO and the USPTO index, so
  // an id-shaped branch would silently skip the token check for the composite — the free tier most
  // readers will pick.
  if (registerSelected && spec.validateEuipo) {
    say("\n  Checking the EUIPO credential by asking EUIPO for a token…");
    const v = await validateEuipo({ clientId: candidate.EUIPO_CLIENT_ID, clientSecret: candidate.EUIPO_CLIENT_SECRET, environment: candidate.EUIPO_ENVIRONMENT });
    if (v.ok) ok("EUIPO issued a token — the credential works.");
    else {
      problem(`EUIPO refused: ${v.error}`);
      say(`\n  ${whatSetupLeft(leftSoFar()) ?? "Nothing has been written."} Re-run setup with a working credential.`);
      aborted = "euipo";
      throw new Error("euipo");
    }
  }
  if (registerSelected && spec.uspToLocalKey && present(candidate[spec.uspToLocalKey])) {
    const db = candidate[spec.uspToLocalKey];
    if (existsSync(db)) ok(`${db} exists`);
    else {
      warn(`${db} does not exist yet — build it with: ${invocationPrefix()}clearotron sync`);
      if (!await confirm("Keep this path anyway?", true)) { aborted = "uspto"; throw new Error("uspto"); }
      if (!present(candidate.USPTO_API_KEY)) {
        const key = await askValue(usptoApiKeyQuestion(), { secret: true, skippable: true });
        if (key) { candidate.USPTO_API_KEY = key; collectedHere.push("USPTO_API_KEY"); }
      }
      await offerUsptoSync(db, { ask: askRaw, say, ok, info, warn, problem, euHalf: spec.euHalf !== false, apiKey: candidate.USPTO_API_KEY ?? null });
    }
  }
  if (registerSelected && !spec.validateEuipo && !spec.uspToLocalKey) {
    // — decided: validate the register provider quickly where that is cheap, and where it is not,
    // set the fallback so a check that cannot be made says in ONE LINE why it
    // cannot be checked AND what happens if it is wrong. The first half was already here; the second was
    // not, so a reader was told about our billing scruple and nothing about their own risk.
    //
    // EUIPO IS CHECKED and this branch is the one that cannot be — see `spec.validateEuipo` above. The
    // asymmetry the owner noticed is real and this is the honest account of it, not a defence of it.
    info(`${spec.label} is a paid vendor. Setup does not test it: a probe call against a metered subscription is a charge you did not ask for.`);
    info("If the key is wrong you will find out on your first real search — it refuses at the register");
    info(`step, before anything is spent, and names ${spec.credentials.join(" and ")}. Nothing is delivered half-done.`);
  }

  // 5b ── WHO RUNS THE WEB RESEARCH (design, 2026-11-29: setup establishes it; no search runs without it, and a key alone
  // chooses nothing). A confirmation in the owner's words (webResearchStep): the chosen AI's own search unless the
  // reader adds Perplexity, read from this run's answers, then what the worker would run with (workerSettings), then
  // this command's environment, so a repeat setup that takes the default keeps the saved choice. On a cloud route
  // without its own search, Perplexity is the service and the question is whether to add its key now.
  // Step 6's Perplexity key: "ask" for it next; "skip" it, or "keep" the saved one, when declined here; null: its own question.
  let researchKey = null;
  {
    const saved = workerSettings();
    const step = webResearchStep({ answers: candidate, saved, env: process.env });
    if (step.ask) {
      say("");
      for (const line of step.lines) say(`  ${line}`);
      // A key pasted at the question is taken as the yes it means, and not shown, as at every question that leads to one.
      const answer = await confirmOrKey(step.question, step.perplexityByDefault);
      if (answer.value) candidate.PERPLEXITY_API_KEY = answer.value;
      candidate[WEB_RESEARCH_SETTING] = answer.yes || !step.own ? "perplexity" : "own";
      researchKey = researchKeyStep({ own: step.own, yes: answer.yes, keySaved: present(saved.PERPLEXITY_API_KEY) });
    }
  }

  // 6 ── research and web-search credentials, DERIVED from the driver's own tables
  //
  // The last hand-kept list here never mentioned SERPAPI_API_KEY, so a reader who completed setup
  // exactly as designed had every marketplace grid cell gap — the wizard and driver.config.mjs
  // disagreed, and the reader met the difference on their first report. The loop below cannot: an
  // adapter appears here the day it is wired, wearing the consequence and where-to-get lines its own
  // table row carries. A live check runs where one exists, keyed on the credential's name.
  say("\n  Search credentials");
  const liveChecks = { PERPLEXITY_API_KEY: validatePerplexity };
  for (const [tableLabel, table] of [["research", RESEARCH_PROVIDERS], ["the Chinese marketplace search", SERP_PROVIDERS]]) {
    for (const adapter of Object.values(table)) {
      const name = adapter.credEnv;
      if (table === RESEARCH_PROVIDERS && candidate[WEB_RESEARCH_SETTING] === "own") continue;   // own search needs no key
      say("");
      say(`  ${adapter.label} — used for ${tableLabel}.`);
      say(`  Without it: ${adapter.absentMeans ?? "that lane refuses or degrades, and the report says so"}.`);
      if (adapter.obtain) say(`  Where to get one: ${adapter.obtain}.`);
      if (!present(candidate[name])) {
        const skippedLine = `Skipped. You can add ${name} later; until then: ${adapter.absentMeans ?? "the lane stays off"}.`;
        // A KEY PASTED AT THE YES/NO IS THE ANSWER (confirmOrKey): taken, never shown, not asked for twice.
        // YES FOR RESEARCH, NO FOR THE CHINESE MARKETPLACE SEARCH: without the research key three clearance searches
        // refuse; the marketplace key serves only the China-region native-language lanes.
        if (name === "PERPLEXITY_API_KEY" && (researchKey === "skip" || researchKey === "keep")) {   // declined at step 5b
          if (researchKey === "skip") info(skippedLine);
        }
        else if (!(name === "PERPLEXITY_API_KEY" && researchKey === "ask")) {
          const answer = await confirmOrKey(`Enter a ${adapter.label} API key now?`, table !== SERP_PROVIDERS);
          if (answer.value) candidate[name] = answer.value;
          else if (answer.yes) {
            const v = await askValue(`${adapter.label} key:`, { secret: true, skippable: true, skipped: skippedLine });
            if (v !== null) candidate[name] = v;
          } else info(skippedLine);
        } else {
          // Perplexity was added at step 5b's question and no key is saved: asked for once, now.
          const v = await askValue(`${adapter.label} key:`, { secret: true, skippable: true, skipped: skippedLine });
          if (v !== null) candidate[name] = v;
        }
      }
      const check = liveChecks[name];
      if (check && present(candidate[name])) {
        // Approval-gated: this is a real request against the reader's account.
        if (await confirm(`Check the key with one minimal request against ${adapter.label}?`, true)) {
          say("  Checking…");
          const v = await check(candidate[name]);
          if (v.ok) ok(`${adapter.label} accepted the key.`);
          else {
            problem(`${adapter.label} refused: ${v.error}`);
            if (!await confirm("Keep the key anyway?", false)) { aborted = "search-credential"; throw new Error("search-credential"); }
          }
        } else info("Not checked — a wrong key will surface on the first run instead.");
      } else if (!check && present(candidate[name])) {
        info(`Presence recorded — this vendor has no free probe wired, so a wrong key surfaces on the first run.`);
      }
    }
  }

  }   // the clearance steps

  // ── WATCH SOURCES: one source per office, or Off (driver/watch/setup.mjs) ─────────────────────────────
  // Nothing here reads an office: a source with every setting stays Untested until the worker's first live read
  // proves it. The EU source uses the EUIPO credential clearances use, asked for here only where it is missing and
  // checked the way the register step checks it. Every other answer writes only watching's own settings.
  let watchWrites = {};
  if (services.watching) {
    const offices = {};
    let plan = watchSetupPlan({ service: services.id, env: { ...savedSettings, ...candidate } });
    for (;;) {
      // The board's table under its heading, then its two buttons as the menu.
      const table = (plan.sources ?? []).map((x) => `    ${OFFICE_ROWS[x.office]}  ${sourceCell(x)}`);
      // Every office switched off is refused, and the line under the table says what to do about it.
      const under = plan.refused === "no-office" ? [`    ${NO_OFFICE_LINE}`] : [];
      const next = await choose(["Watch sources", ...table, ...under].join("\n"), [{ label: "Continue" }, { label: "Change watch sources" }], 0);
      if (next.label === "Continue" && !plan.refused) break;
      for (const office of Object.keys(OFFICE_ROWS)) {
        const options = officeOptions(office);
        const now = plan.sources?.find((x) => x.office === office);
        offices[office] = (await choose(OFFICE_ROWS[office], options, now?.state === "off" ? 1 : 0)).value;
      }
      const tried = watchSetupPlan({ service: services.id, offices, env: { ...savedSettings, ...candidate } });
      if (!tried.refused) plan = tried;
      else plan = { ...plan, refused: tried.refused, sources: Object.keys(OFFICE_ROWS).map((office) => ({ office, state: "off" })) };
    }
    // The US source's one setting, its own TSDR key, asked masked where it is missing. Nothing reads the office here: the
    // source stays Untested until the worker's first read with it.
    const us = plan.sources.find((s) => s.office === "US");
    for (const k of us?.needs ?? []) {
      say(`\n  ${US_KEY_STEP}`);
      // No register's entry describes this source, so askedMasked is given none and masks the key: the safe side.
      const spec = null;
      const v = await askValue(`${k}:`, { secret: askedMasked(spec, k), skippable: true });
      if (v !== null) candidate[k] = v;
    }
    const eu = plan.sources.find((s) => s.office === "EU");
    const collected = [];
    {
      // The EUIPO register's own entry, so each credential is asked and masked exactly as the register step asks it.
      const spec = PROVIDERS.find((p) => p.id === "euipo");
      for (const k of eu?.needs ?? []) {
        const v = await askValue(`${k}:`, { secret: askedMasked(spec, k), skippable: true });
        if (v === null) break;
        candidate[k] = v;
        collected.push(k);
      }
      // Only a whole credential is checked and kept: one skipped half-way is discarded, as the register step discards it.
      if (collected.length < (eu?.needs?.length ?? 0)) for (const k of collected.splice(0)) delete candidate[k];
      // The register's own fixed setting, as the register step writes it: the EU source reads production alone, and a
      // credential is checked against the environment it will be used in.
      if (eu && eu.state !== "off" && !present({ ...savedSettings, ...candidate }.EUIPO_ENVIRONMENT)) Object.assign(candidate, spec.extra);
    }
    if (collected.length) {
      say("\n  Checking the EUIPO credential by asking EUIPO for a token…");
      const v = await validateEuipo({ clientId: candidate.EUIPO_CLIENT_ID, clientSecret: candidate.EUIPO_CLIENT_SECRET, environment: candidate.EUIPO_ENVIRONMENT });
      if (v.ok) ok("EUIPO issued a token — the credential works.");
      else {
        problem(`EUIPO refused: ${v.error}`);
        say(`\n  ${whatSetupLeft(leftSoFar()) ?? "Nothing has been written."} Re-run setup with a working credential.`);
        aborted = "euipo";
        throw new Error("euipo");
      }
    }
    watchWrites = plan.set;
  } else watchWrites = watchSetupPlan({ service: services.id, env: savedSettings }).set;
  // Written by name, so every reader of what setup writes sees these three; the plan holds no other (setup.mjs).
  if (watchWrites.CLEAROTRON_WATCHING !== undefined) candidate.CLEAROTRON_WATCHING = watchWrites.CLEAROTRON_WATCHING;
  if (watchWrites.CLEAROTRON_WATCH_US_SOURCE !== undefined) candidate.CLEAROTRON_WATCH_US_SOURCE = watchWrites.CLEAROTRON_WATCH_US_SOURCE;
  if (watchWrites.CLEAROTRON_WATCH_EU_SOURCE !== undefined) candidate.CLEAROTRON_WATCH_EU_SOURCE = watchWrites.CLEAROTRON_WATCH_EU_SOURCE;

  // 7 ── data-plane paths, explicit, never the code default
  say("\n  Where this install keeps its data");
  // Which sentence the reader gets is DECIDED by the getter, not chosen by whoever last edited this line
  //. No default ⇒ say so and say what unset costs them; a default ⇒ name the real one. Either way
  // the answer moves when driver.config.mjs moves, which is the only reason it was wrong before.
  const poolDefault = defaultWith("CLEAROTRON_REPORTS_DIR", () => config.poolRoot);
  // — F20. This led with the RISK and explained its own missing default at
  // length. Both halves were true and well written, and that was the trouble: it taught the reader to
  // expect that much explanation everywhere, so two prompts later, where there was none, the owner
  // stopped. Leads with what is being asked now; the safety point that made it long is kept, one line
  // shorter, and still decided by the getter rather than by whoever last edited this text.
  const baseDefault = join(homedir(), "trademark");
  prose("Reports, run workspaces, queues and locks all live under one directory.");
  if (poolDefault.refusal) {
    prose(`Enter accepts ${baseDefault}. There is no built-in default for the reports folder — left unset a run`,
          "refuses and names it rather than guessing — so setup gives it a real path under your home,",
          "and this install publishes only where you own the disk.");
  } else {
    prose(`Enter accepts ${baseDefault}. Left to the built-in default, published reports would go to`,
          `${poolDefault.value} — on a deployed server that is somebody's real client archive.`);
  }
  const base = await askValue("Base directory:", { def: baseDefault });
  candidate.CLEAROTRON_REPORTS_DIR = join(base, "pool");
  candidate.CLEAROTRON_WORK_DIR = join(base, "workspace");
  candidate.CLEAROTRON_QUEUE_DIR = join(base, "queue");
  candidate.CLEAROTRON_OUTBOX_DIR = join(base, "outbox");
  candidate.CLEAROTRON_RUN_LOCK_DIR = join(base, "locks");
  for (const k of ["CLEAROTRON_REPORTS_DIR", "CLEAROTRON_WORK_DIR", "CLEAROTRON_QUEUE_DIR", "CLEAROTRON_OUTBOX_DIR", "CLEAROTRON_RUN_LOCK_DIR"]) ok(`${k}=${candidate[k]}`);

  // 7a ── AND HOW A REPORT IS LINKED TO, which nothing in the install asked before
  //
  // Nothing required `CLEAROTRON_REPORTS_URL`, so a packaged install completed, ran, and DELIVERED
  // carrying "no report URL (pool URL unset)". The report is produced; the links into it are not. An
  // operator who was never asked cannot know they answered wrong, and the first time anyone finds out is
  // a client opening a notification with nothing to click.
  //
  // ASKED, NOT REQUIRED. A local install with no web front is a real shape and must not be blocked by a
  // question about one — so empty is a legitimate answer, and the consequence of it is said out loud
  // rather than discovered later.
  // THE PROMPT THAT STOPPED THE OWNER ( — F19), rewritten to F20's template: what is
  // being asked for in the reader's words, one line on what it is for, one line on the default or what
  // skipping costs. Everything in the old text was true and none of it answered "what happens to me if
  // I press Enter", which is the only question an installer has at a prompt. Its heading named an
  // internal concept, its consequence sat mid-paragraph and in the negative, and it never answered the
  // question he actually asked — why is there no default — whose honest answer is one clause.
  say("\n  The link in delivery notifications");
  prose("When a run finishes, whoever ordered it gets a notification. This is the web address the link",
        "in it points to. No default — it is your public hostname, and only you know it.");
  prose("Skip it and runs still deliver; the notification just carries no link.");
  // SKIPPABLE, because "(empty for none)" was a promise the prompt could not keep. `{ def: "" }` makes
  // Enter yield the empty string, `present("")` is false, and askValue loops with "A value is needed
  // here." — so a reader taking the header at its word ("Enter takes the default in brackets") on the
  // one prompt that advertises empty as an answer could not leave it. Driven on the merged tree:
  // 60 enters, killed at the cap, every cycle this prompt. Same defect class as the
  // engine-menu loop, arriving one commit after it was fixed, in a prompt this branch's own sibling
  // added.
  //
  // The escape goes in the BRACKETS and the consequence in `skipped`, matching the two prompts that
  // already take this mode — the question no longer carries "(empty for none)" because the bracket now
  // says it, and a prompt that says it twice in two different wordings is how the two drift apart.
  const reportsUrl = await askValue("Public base URL for the reports folder:", {
    skippable: true,
    skipped: "CLEAROTRON_REPORTS_URL left unset — runs will deliver, and their notifications will carry no link",
  });
  if (reportsUrl !== null) {
    const trimmed = reportsUrl.trim();
    candidate.CLEAROTRON_REPORTS_URL = trimmed;
    ok(`CLEAROTRON_REPORTS_URL=${trimmed}`);
  }

  // 7a-bis ── THE ADDRESS CLIENTS REACH THE CONNECTOR AT (ruling 2026-09-03, Q2)
  //
  // *"The installer asks once, at install, on the box. It is a deployment setting, never a per-person
  // one. Changing it later is editing that one setting and restarting."*
  //
  // ONE QUESTION AND ONE VARIABLE. `CLEAROTRON_CLIENT_MCP_URL` is what the Use-your-AI page, a report's
  // Ask-your-AI control and `doctor` all read; nothing in the tree wrote it before this prompt, which is
  // why a reader who connected successfully still met "not set up" on every surface.
  //
  // A LOCAL INSTALL SKIPS IT, and skipping means writing NOTHING. the deployment env example ships the
  // row empty and every advertising surface fails closed on it being empty — so a placeholder host
  // would defeat that guard and hand a client a dead address while the box reported itself configured
  // (docs/architecture/04-configuration-reference.md is explicit about this). Empty is the honest state
  // of a laptop, and the page's empty state is the correct answer for one.
  //
  // WHY THE ADDRESS IS NEEDED AT ALL, in the reader's terms rather than ours: an assistant reaches this
  // connector from its maker's servers, even one whose app is running on the reader's own machine. That
  // is the fact the whole ruling turns on (§3), and it is why a loopback address is not offered here as
  // a convenience.
  // — F20. Five lines that led with a networking concept and buried the
  // consequence at the end. Its explanation of WHY an assistant reaches the box from a vendor's cloud is
  // genuinely useful and is a document, not a prompt — it lives in mcp-server/CONNECT.md, and the prompt
  // carries one line and a pointer.
  say("\n  Optional: the public connector address");
  prose("An assistant connects from its maker's servers, not from your machine, so this has to be an",
        "address on the public internet, over https.");
  prose("No default — it is your hostname. Skip it and this stays a local install: everything works here, and the Connect your AI page says so rather than handing out an address that fails.");
  prose("The usual shape, and why: mcp-server/CONNECT.md.");
  const { clientDoorReachability } = await import(pathToFileURL(join(REPO, "shared", "client-door.mjs")).href);
  for (;;) {
    const clientUrl = await askValue("Public connector address:", {
      skippable: true,
      skipped: "CLEAROTRON_CLIENT_MCP_URL left unset — the Connect your AI page and a report's Ask AI control will show their empty state, which is correct for a local install",
    });
    if (clientUrl === null) break;
    const trimmed = clientUrl.trim();
    // JUDGED BY THE PRODUCT'S OWN READER, never by a second URL rule written here. `clientDoorReachability`
    // is what `doctor` reports through, so a value this prompt accepts cannot be one doctor calls a fault.
    // Reachability itself is NOT asked here — the tunnel may not be up while the wizard runs, and an
    // unprobed half is not a passed half; doctor is where that question belongs.
    const verdict = clientDoorReachability({ url: trimmed });
    if (verdict.state === "fail") {
      problem(verdict.message);
      say("  Enter an https address, or press Enter to leave it unset.");
      continue;
    }
    candidate.CLEAROTRON_CLIENT_MCP_URL = trimmed;
    ok(`CLEAROTRON_CLIENT_MCP_URL=${trimmed}`);
    say("  `clearotron doctor` will tell you whether it actually answers — being set is not being");
    say("  reachable, and every surface that advertises the connector renders from it being set.");
    break;
  }
  // (CLEAROTRON_AI was assigned here, unconditionally, in a step about disk paths. It is a decision now,
  // taken in step 2 where the engine is discussed, and only after the engine has completed a turn.)

  // 7b ── THIS INSTALL'S OWN CONFIGURATION, and the whole point is WHERE it defaults to
  //
  // Until this step the wizard asked only about DATA and never once about configuration, so a first-time
  // user customised a customer profile or a doctrine file inside their clone — because that is where the
  // engine looked when nothing said otherwise — and their first `git pull` was a merge conflict in files
  // they did not know were ours. INSTALL §6 recorded the portal committing profile edits INTO the
  // checkout for the same reason.
  //
  // Defaulted BESIDE the data directory rather than under the repository. That is the entire fix: the
  // split the engine is designed for only holds if the default lands on the right side of it.
  // — F20. This had a default and never said what accepting it MEANT, which is
  // the one thing the template requires of a prompt that offers one. A reader pressing Enter here was
  // making a decision about where their customer data lives without being told they had made it.
  const cfgDefault = join(base, "config");
  say("\n  Where this install keeps its own configuration");
  prose(configOutsideWhy(PACKAGED));
  prose(`Enter accepts ${cfgDefault}, and your customers are written there.`);
  const cfg = await askValue("Configuration directory:", { def: cfgDefault });

  // A store inside the checkout is the exact defect this step exists to prevent, so it is refused here
  // rather than warned about later. resolve() on both sides, and a separator on the prefix, so
  // `<repo>-notes` is not mistaken for a path inside `<repo>`.
  const cfgAbs = resolve(cfg);
  if (isInsideCheckout(cfg, REPO)) {
    const [inside, ...why] = configInsideRefusal(PACKAGED, cfgAbs, resolve(REPO));
    problem(inside);
    for (const line of why) say(`  ${line}`);
    aborted = "config-inside-checkout";
    throw new Error("config-inside-checkout");
  }

  // — THE WIZARD WRITES THE CURRENT SPELLINGS INTO THE USER'S.env, not the retired ones. This is
  // the half that outlives the session: a printed name is read once, a written one is the configuration
  // that reader keeps. Written retired, it works today through the compat window and stops working the
  // day that window closes, on a machine nobody is watching.
  candidate["CLEAROTRON_CUSTOMERS_DIR"] = join(cfg, "profiles");
  candidate.PROFILE_REPO_ROOT = cfg;   // no alias row — this name is current
  for (const k of ["CLEAROTRON_CUSTOMERS_DIR", "PROFILE_REPO_ROOT"]) ok(`${k}=${candidate[k]}`);
  // A REPOSITORY ALREADY THERE IS ASKED NOW, while the operator is still here, whether it can record a
  // save: one this account cannot use refuses the first company created in the portal. Said here, with
  // the command, rather than discovered on that first company. A missing git identity is not asked
  // about, because every save supplies the product's own committer.
  if (existsSync(join(cfgAbs, ".git"))) {
    const cannot = storeCommitRefusal(cfgAbs);
    if (cannot) warn(`${cannot.message}. Until then, creating a company in the portal is refused.`);
  }

  // CLEAROTRON_INSTRUCTIONS_DIR IS DELIBERATELY NOT WRITTEN (found in review).
  //
  // Setup used to point it at `<cfg>/skills` and create that directory empty. `clearotron start` then
  // makes `<cfg>` a git repository for saved searches — so the doctrine store ends up INSIDE a checkout
  // that tracks no file under it, and `preflightSkillsStore` classifies exactly that as `blocked`:
  // "doctrine store COULD NOT BE IDENTIFIED ... could-not-determine is not a pass". Every run on every
  // install where the wizard had been run carried that line, for the whole life of the install.
  //
  // Measured on this tree rather than reasoned about: unset classifies `pass`, an empty directory
  // outside a repository classifies `pass`, and an empty directory inside one classifies `blocked`. So
  // the variable was the cause and unset is the cure — which is also the documented supported mode:
  // doctrine resolves to the product's own files and doctor calls that "a normal, supported state".
  //
  // Note for whoever adds an overlay later: it needs this name set, which is why the line below says so
  // rather than leaving a reader to discover that files they dropped in are being ignored.
  info(customInstructionsNone(cfg));

  // DELIBERATELY NOT SEEDED, and this reverses what the issue asked for. Copying the house `generic.json`
  // in would make the store a working install — but since an EMPTY store already is one: profiles
  // resolve overlay-over-base, so every bundled profile shows through until the user overrides it by name.
  // A seeded copy would instead be an override of a file nobody chose to override, frozen at install time,
  // drifting from ours silently — which is precisely the failure exists to report on. The empty
  // store is not a missing step; it is the one that keeps `git pull` meaningful.
  // PRECISELY what shows through, because the last wording said "bundled customers" and the loader
  // says otherwise: the demo roster never layers into a deployment (a typo'd key must not resolve to
  // our fixtures), generic.json falls through BY NAME, and doctrine resolves file-by-file.
  prose(EMPTY_CONFIG_FOLDER);

  // 7c ── YOUR ORGANISATION, AND WHO SIGNS IN
  //
  // The name is the install's first organisation. The address is not asked: it is the local account, or
  // the one the settings file in force already holds, and the summary below shows it once. The whole
  // reasoning, including the domain rule this step no longer writes, is on `askSignIn` above.
  section("Your organisation");
  const localAccount = (() => {
    try { return userInfo().username || "user"; } catch { return "user"; }
  })();
  const signInKept = readEnvFile(READ_ENV_PATH()).PORTAL_LOCAL_USER ?? null;
  // ONE CALL SITE. The loop itself lives in `askSignIn` so that the branches that matter — a name that is
  // missing, or one the settings file cannot keep — are reachable without a terminal. The same seam and
  // the same reason as `offerUsptoSync`.
  Object.assign(candidate, await askSignIn({ askValue, ok, problem }, { localAccount, existing: signInKept }));

  // 8 ── the engine's own preflight over the whole candidate
  //
  // — THIS STEP CHECKS THE REGISTER PROVIDER AND NOTHING ELSE. `preflightCandidate` pins
  // CLEAROTRON_DATABASE and calls the driver's `preflightCredentials`, which refuses by name when no
  // provider is named. That refusal is correct at a RUN door and it is untouched here. But it also sat
  // at the END of setup, so an install that had deliberately selected no register — which the owner
  // ruled on 2026-08-26 that setup must allow — aborted on its last step with "Nothing has been
  // written", after the reader had answered every question.
  //
  // So the check is skipped when there is nothing for it to check, and said out loud rather than
  // silently passed over. A reader who is told a preflight ran and passed, when it never ran, learns
  // to trust a line that means nothing.
  if (registerSelected) {
    say("\n  Running the register credential check over these values…");
    const pf = await preflightCandidate(candidate);
    // A DATABASE PATH THAT DOES NOT EXIST YET PROVES NOTHING. The check reads the setting's presence, and the
    // warning above already said the index is not built, so the tick says presence and not "passed".
    const unbuilt = spec?.uspToLocalKey && present(candidate[spec.uspToLocalKey]) && !existsSync(candidate[spec.uspToLocalKey]);
    if (pf.ok) ok(unbuilt ? registerCheckPresenceOnly(pf.result.checked.join(" + ")) : registerCheckPassed(pf.result.provider, pf.result.checked.join(" + ")));
    else {
      problem(pf.error);
      say(`\n  ${whatSetupLeft(leftSoFar()) ?? "Nothing has been written."}`);
      aborted = "preflight";
      throw new Error("preflight");
    }
  } else if (services.clearances) {
    say("");
    prose(REGISTER_CHECK_SKIPPED);
  }

  // 9 ── write, atomically
  say("\n  Writing configuration");
  // THE DIRECTORY MAY NOT EXIST, and on a fresh machine it does not. `.env` now lives under
  // `~/.config/clearotron/`, which nothing else creates — and the failure without
  // this line lands on the temporary file below, so it reads as a permissions problem writing `.env`
  // rather than a missing folder. Mode 700: the file inside is 600 and holds credentials, so a
  // world-readable directory around it advertises that it is there.
  if (existsSync(ENV_PATH)) {
    copyFileSync(ENV_PATH, `${ENV_PATH}.bak`);
    chmodSync(`${ENV_PATH}.bak`, 0o600);
    ok(`existing .env backed up to ${ENV_PATH}.bak`);
  }
  const body = composeEnvBody(candidate, existsSync(ENV_PATH) ? readEnvFile(ENV_PATH) : {});
  // Atomic: a half-written .env is a file the loader reads and the engine believes. Write beside the
  // target (same filesystem, so rename is atomic), fix the mode BEFORE it is visible under its real
  // name, then rename over.
  writeSecretFile(ENV_PATH, body);
  ok(`${ENV_PATH} (mode 600)`);
  // A units-run worker reads its units' file first: a choice changed here reaches it there too (carryResearchChoice).
  // Every line here is one setup or the worker already prints: the file as setup names each it writes, a refusal as
  // the worker's upgrade names one, and the restart sentence doctor gives.
  // A Perplexity key given in this run reaches it too (carryResearchKey). Where the worker would still use another key,
  // the change is not ready: start's own lines name the file and the setting, and setup says what to do there, in place
  // of the restart sentence. No value is printed.
  const carried = carryResearchChoice(candidate[WEB_RESEARCH_SETTING]);
  const carriedKey = carryResearchKey(candidate.PERPLEXITY_API_KEY);
  // Watching's own settings reach the units' file the same way: only a line already there that names something else.
  const carriedWatch = carryWatchSettings({ CLEAROTRON_WATCHING: candidate.CLEAROTRON_WATCHING,
    CLEAROTRON_WATCH_US_SOURCE: candidate.CLEAROTRON_WATCH_US_SOURCE, CLEAROTRON_WATCH_EU_SOURCE: candidate.CLEAROTRON_WATCH_EU_SOURCE });
  const shown = new Set();
  for (const c of [...carried, ...carriedKey.files, ...carriedWatch]) {
    if (c.ok) { if (!shown.has(c.file)) ok(`${c.file} (mode 600)`); shown.add(c.file); }
    else warn(`${c.file} (not written: ${c.code})`);
  }
  if (carriedKey.differs) {
    const { keptSettingsNotice } = await import(pathToFileURL(join(REPO, "bin", "start.mjs")).href);
    for (const line of keptSettingsNotice(["PERPLEXITY_API_KEY"], { homeEnv: carriedKey.where }).slice(0, 2)) say(line);
    say(`    ${KEY_KEPT_ELSEWHERE}`);
  } else if (shown.size) info(RESTART_AFTER_SETUP);

  for (const k of ["CLEAROTRON_REPORTS_DIR", "CLEAROTRON_WORK_DIR", "CLEAROTRON_QUEUE_DIR", "CLEAROTRON_OUTBOX_DIR", "CLEAROTRON_RUN_LOCK_DIR"]) mkdirSync(candidate[k], { recursive: true });
  ok(`data directories created under ${base}`);
  // — CREATED EMPTY, ON PURPOSE. The directories must exist because a configured-but-unreadable
  // store is a hard error on both sides (driver/profiles.mjs and config.resolveSkillPath both throw
  // rather than fall back, so a permissions fault can never silently swap a customer's framework for the
  // Generic default). Nothing is written INTO them — see the note at step 7b.
  for (const k of ["CLEAROTRON_CUSTOMERS_DIR"]) mkdirSync(candidate[k], { recursive: true });
  // AND THE SKILLS FOLDER THE NOTE AT 7b TELLS THE READER TO USE, created and NOT configured.
  // CLEAROTRON_INSTRUCTIONS_DIR stays unset, so the engine uses the product's own instructions, and the
  // portal reads an empty folder the same way: it overrides nothing. It is here so that the place an
  // override goes exists, and so the line below is true of both folders it describes.
  mkdirSync(join(cfg, "skills"), { recursive: true });
  ok(configFoldersMade(cfg));

  // 9a ── PUT THE VERB ON THIS OPERATOR'S PATH
  //
  // The owner was given a command, typed it from his home directory, and got npm's error rather than
  // ours: `npx` resolves a local package by walking UP from the current directory, so every command
  // this product prints worked only where the reader happened to be standing. Ruling 2026-08-26:
  // put the verb on PATH, as a per-user shim — `npm link` wants write access to `/usr` and refuses
  // without root, which is why stopped at teaching the product to print `npx`.
  //
  // IT RUNS BEFORE THE CLOSING SCREEN BECAUSE THE SCREEN ASKS THE FILESYSTEM WHAT TO PRINT. Written
  // after, the three commands below would name a shim that did not exist when they were composed, and
  // the last screen a stranger reads would advertise the one form this issue is about.
  //
  // A SHIM THAT CANNOT BE WRITTEN IS A WARNING, NEVER AN ABORT. Everything the install came to do is
  // already on disk by this line; the verb on PATH is a convenience, and refusing a finished install
  // over a convenience would turn a working install into no install at all.
  say("\n  Putting the `clearotron` verb on your PATH");
  const shim = installShim();
  if (shim.ok) {
    ok(`${shim.path}${shim.replacing ? ` (replaced a shim for ${shim.replacing})` : ""}`);
  } else if (shim.reason === "occupied") {
    // NOT OVERWRITTEN, DELIBERATELY. Somebody else's `clearotron` on this operator's PATH is a fact
    // about their machine; replacing it silently would hijack a name we do not own.
    warn(`${shim.path} exists and was not written by this product — leaving it alone.`);
    info("the commands below name this install explicitly, so they work either way.");
  } else {
    warn(`could not put the verb on your PATH (${shim.reason}: ${shim.detail}).`);
    info("the commands below name this install explicitly, so they work either way.");
  }

  // 10 ── three next commands, and THE PRODUCT IS FIRST
  //
  // — this screen used to end a successful configuration by offering `npm run example` and a
  // raw `node driver/pipeline.mjs --job …`, and never named the product at all. A reader who had just
  // finished configuring the thing was pointed at the two commands that are not it.
  //
  // They are `clearotron` verbs now for a second reason as well: from an INSTALLED package there is
  // no `npm run example` to type — no package.json, no scripts block — so the old advice was not
  // merely misordered there, it was unrunnable.
  // ONE COMMAND, AND WHAT TO EXPECT FROM IT (the owner's point 10). This screen
  // offered three, each with a sentence, and a reader who has just answered a page of questions is
  // being asked to make one more choice at the moment they most want to be told what to do. Three
  // equally-weighted options is not generosity; it is the decision handed back.
  //
  // `start` is the one, because it is the product — the other two were already ordered behind it for
  // that reason (when this screen offered `npm run example` and a raw pipeline invocation and
  // named the product nowhere). They keep their place as an afterthought line rather than an option.
  // THE COMMAND LINE STAYS A PLAIN LITERAL, DELIBERATELY. onboard-wizard.test.mjs reads this screen
  // STATICALLY — it extracts every say() literal and asserts which command leads — and that guard is
  // the only thing standing between this screen and the defect coming back. Wrapping the command in
  // style.bold() puts a nested template literal inside the say(), the extractor stops matching, and the
  // corpus goes empty. Its own comment records the previous generation of exactly this: the arms went
  // vacuous the moment these lines became template literals.
  //
  // So the weight goes on the heading and on the dimming around it, and the command is the one
  // undimmed line in the block — which is the contrast that matters anyway. Styling the command itself
  // would have bought a shade of emphasis at the price of a guard that can read the screen.
  // — F21. The wizard ended by handing the reader a next command and never said
  // it had FINISHED, or what state it had left the box in. The header invites skipping — "everything
  // here is skippable" — and the owner took it up, repeatedly; a reader who has skipped several answers
  // then has no way to tell what they ended up with except by re-reading their own answers upward.
  //
  // NO COMMAND APPEARS IN THIS BLOCK, deliberately. The arm below this screen extracts say() literals
  // and asserts which command LEADS; a command named here would lead instead, and the guard that has
  // twice caught this screen regressing would start reporting the wrong thing.
  const stateLine = (label, value, absent) => `${value ? "set" : "not set"} — ${label}: ${value || absent}`;
  // WHERE FAILURE NOTICES GO, as the worker will read it: the environment over the file setup has just written, in the
  // words doctor uses. Setup asks nothing about a route; it only says which one the install has (design, 2026-11-29).
  const { noticeRoute, noticeRouteSummary } = await import(pathToFileURL(join(REPO, "driver", "notice-route.mjs")).href);
  const written = readEnvFile(ENV_PATH);
  const notices = noticeRouteSummary(noticeRoute(Object.fromEntries(["CLEAROTRON_NOTICE_URL", "CLEAROTRON_NOTICE_AUDIENCES", "CLEAROTRON_NOTICE_DEDUPE"]
    .map((k) => [k, present(process.env[k]) ? process.env[k] : written[k]]).filter(([, v]) => present(v)))));
  // The AI by the name the engine question gives it; none unless one passed its proof turn.
  const aiChosen = ENGINE_BINARIES[candidate.CLEAROTRON_AI]?.product ?? "";
  // "NOTHING HERE NEEDS RUNNING AGAIN" ONLY WITH AN AI AND A REGISTER CHOSEN. Without either, setup
  // has already told the reader to run it again (NO_AI_CHOSEN, and the warning under a missing register).
  say(`\n  ${style.bold("Setup finished.")}${aiChosen && registerSelected ? " Nothing here needs running again." : ""}\n`);
  say("  What this install has now:");
  for (const line of [
    // THE ONE PLACE THE ADDRESS IS SHOWN (ruling, 2026-09-10): setup no longer asks for it.
    stateLine("signs in as", candidate.PORTAL_LOCAL_USER, "the local account"),
    stateLine("AI", aiChosen, "none chosen; the demo works without one, and a real search needs one"),
    stateLine("register", candidate.CLEAROTRON_DATABASE, "no register, so every search refuses until one is chosen"),
    // Who runs it, and for Perplexity whether its key is here: a skipped key is an answer the reader cannot reconstruct.
    stateLine("web research", ((svc) => svc === "perplexity" && present(candidate.PERPLEXITY_API_KEY) ? "perplexity, a key" : svc)(String(candidate[WEB_RESEARCH_SETTING] ?? "").trim()), WEB_RESEARCH_ADMIN_SENTENCE),
    // Each office's source as the Watch sources table shows it, or the approved "You can add watching later."
    stateLine("watching", watchingSummary({ ...savedSettings, ...candidate }), SERVICE_CHOICES.find((c) => c.id === "clearances-only").detail),
    stateLine("data directory", candidate.CLEAROTRON_REPORTS_DIR, "unset"),
    stateLine("configuration store", candidate.CLEAROTRON_CUSTOMERS_DIR, "the bundled demo roster"),
    stateLine("notification links", candidate.CLEAROTRON_REPORTS_URL, "notifications carry no link into the report"),
    `${notices.set ? "set" : "not set"} — failure notices: ${notices.text}`,
    stateLine("client connector", candidate.CLEAROTRON_CLIENT_MCP_URL, "local install; the Connect your AI page shows its empty state"),
  ]) say(`    ${line}`);

  say(`\n  ${style.bold("Start here:")}\n`);
  say(`    ${invocationPrefix()}clearotron start\n`);
  say("      Starts the portal, the engine door, the client door and the worker, and prints one address to");
  say("      open in your browser. That address is the product: you order a clearance from it and read the");
  say("      report there.\n");
  // THE ONE SENTENCE A READER NEEDS BEFORE THEY OPEN THAT ADDRESS, and setup was the only one of the
  // three commands that never said it. A port can be free where the product runs and taken where the
  // BROWSER runs — a forwarding listener outside this environment answers 127.0.0.1 first — and the
  // page that opens is then somebody else's, with nothing on screen saying so. It is printed here
  // rather than beside an address because setup starts nothing and has no address to print: the reader
  // meets it moments before the command that does. Composed by the same function `start` and `demo`
  // use, with no number, so the three commands cannot drift into three answers.
  for (const line of foreignPageHint("start")) say(`      ${line}`);
  say("");
  // A FIRST REAL CLEARANCE IS SUGGESTED ONLY WHERE ONE CAN RUN. With no register chosen, the line suggesting
  // `run` sat a few lines above the warning that `run` will refuse at its door.
  // …and the EU job only where the register reaches the EU. It is a knockout search, as the Quickstart's first run
  // is: the multi-country job this line named before takes hours, where a knockout proves the install in minutes.
  if (registerSelected && spec?.euHalf !== false) {
    say(`  ${style.dim(`Also: \`${invocationPrefix()}clearotron demo\` replays a finished report with no keys and no model calls;`)}`);
    say(`  ${style.dim(`\`${invocationPrefix()}clearotron run --job ${/\s/.test(EXAMPLE_JOB) ? `"${EXAMPLE_JOB}"` : EXAMPLE_JOB}\` runs a first real clearance on the EU register.`)}`);
  } else say(`  ${style.dim(`Also: \`${invocationPrefix()}clearotron demo\` replays a finished report with no keys and no model calls.`)}`);
  // THE OLD WAY IS A CHECKOUT'S. A package has no npm scripts where its reader stands.
  if (!PACKAGED) say(`  ${style.dim("Each still works the old way too — `npm start`, `node driver/pipeline.mjs`.")}`);
  say("");

  // WHY THOSE LINES LOOK THE WAY THEY DO, when they are not the bare verb.
  //
  // A login profile adds `~/.local/bin` to PATH only if the directory existed when the shell started,
  // so the shim written seconds ago is usually absent from THIS terminal's PATH and arrives at the next
  // login. That is the ordinary case, not a fault, and the absolute path above is the only one of the
  // three forms that is true in the terminal the reader is sitting in. Saying nothing would leave a
  // stranger reading a long path with no idea it becomes a short one tomorrow.
  //
  // Same shape as the engine-binary advice further up: name the directory, say what to add.
  const form = invocationForm();
  if (form.form === "shim-path" && form.shadowedBy) {
    say(`  A different \`clearotron\` is earlier on your PATH (${form.shadowedBy}), so the commands above`);
    say(`  name this install's own at ${form.shim} rather than trusting the bare name.\n`);
  } else if (form.form === "shim-path") {
    say(`  \`clearotron\` is now installed at ${form.shim}, and ${form.dir} is not on this shell's`);
    say("  PATH yet — most login profiles add it only if it existed when the shell started. So:\n");
    say(`    export PATH="${form.dir}:$PATH"     # this terminal, now`);
    if (aLoginShellAdds(form.dir)) say("      …or open a new login shell, and plain `clearotron start` works from anywhere.\n");
    else say("");
  } else if (form.form === "in-place") {
    say("  There is no `clearotron` on your PATH, so the commands above name the directory to run them");
    say("  from. Re-run the install to put the verb on your PATH.\n");
  }
  // — THE LAST SCREEN A STRANGER READS MUST NOT RECOMMEND A COMMAND THAT WILL REFUSE.
  //
  // Setup may now finish with no register, and the clearance run offered on the "Also" line is a real
  // one: it refuses at the door until CLEAROTRON_DATABASE is set. Printing it unqualified sends a
  // reader who followed every instruction to a refusal with no idea it was expected — the exact shape
  // of failure this issue was filed about, moved one screen later. `demo` and `start` are unaffected
  // and stay recommended, which is why this names them rather than a blanket warning.
  //
  // NAMED, NOT NUMBERED. This said "the third command above" and pointed at a
  // numbered list that no longer exists — the screen now leads with one command and demotes the other
  // two. A positional reference into copy somebody else will rewrite is a stale pointer waiting to
  // happen, and it went stale in the same commit that cut the list.
  // ── — CASE LAW IS NAMED ONCE, AND NOTHING IS COLLECTED ────────────────────
  //
  // ADR-0003 settles that setup must not offer to adopt an ambient case-law key: it is an OAuth flow,
  // not a variable, and offering to adopt one taught a new install to set something that configures
  // nothing. That reasoning is kept and this obeys it — nothing is asked, nothing is read, nothing is
  // written. What the ADR does not forbid is a SENTENCE, and its absence is why the owner met the lane
  // for the first time in a finished report, two and a half hours and real spend later.
  //
  // Printed only when nothing is enrolled, because on a box that has it there is nothing to say. Named
  // from the product's own declaration rather than typed, so it stays true if the offering changes.
  {
    const { caseLawInventory } = await import("../driver/config-inventory.mjs");
    const { PRODUCTS } = await import("../driver/products.mjs");
    const enrollable = caseLawInventory(process.env).filter((r) => r.enrolment === "oauth");
    const needs = PRODUCTS.filter((pr) => pr.caseLaw).map((pr) => pr.name);
    if (services.clearances && needs.length && !enrollable.some((r) => r.configured)) {
      say("\n  Case law");
      say(`  ${needs.join(" and ")} reasons against case law and oppositions. No case-law source is`);
      say("  enrolled on this install, so that search will run and its report will state the gap rather than");
      say("  telling you what the courts have decided. Nothing here can set it up: it is a one-time OAuth");
      say("  sign-in, described in providers/oauth-mcp-bridge/README.md, and every other search is");
      say(`  unaffected. \`${invocationPrefix()}clearotron doctor\` reports it at any time.\n`);
    }
  }

  // NO AI, SAID AS PLAINLY AS NO REGISTER, with the one command that adds one. Enter at every prompt ends here,
  // because installing a vendor's program is never the default. Said only where clearances were set up: an installation
  // that runs watching alone was asked for neither, and needs neither.
  if (services.clearances) {
  if (!aiChosen) {
    warn(`no AI is chosen, so \`${invocationPrefix()}clearotron run\` will refuse at its door.`);
    say(`    Set it by re-running \`${invocationPrefix()}clearotron install\`.\n`);
  }
  if (!registerSelected) {
    warn(`no register is selected, so \`${invocationPrefix()}clearotron run\` will refuse at its door.`);
    say(`    \`${invocationPrefix()}clearotron demo\` and \`${invocationPrefix()}clearotron start\` work now. A real`);
    say("    clearance needs one register — any one is enough, and none requires another:");
    say(`      ${PROVIDERS.map((p) => p.id).join(", ")}`);
    say(`    Set it by re-running \`${invocationPrefix()}clearotron install\`.`);
    say(`    \`${invocationPrefix()}clearotron doctor\` says which state this install is in, at any time.\n`);
  }
  }   // where clearances were set up
} catch (e) {
  if (!aborted) {
    muted = false;
    // Ctrl-C, Ctrl-D or a closed stdin lands here. It is not a crash and must not read like one. No setting
    // has been written before the single atomic rename at the end, but setup's own copy, the AI's program
    // and a test turn's files may already be on the machine, and the line names each one that is.
    const msg = /Ctrl\+[CD]|closed|aborted/i.test(String(e?.message ?? e))
      ? cancelledLine(leftSoFar())
      : String(e?.message ?? e);
    console.error(`\nsetup: ${msg}\n`);
    rl.close();
    process.exit(2);
  }
} finally {
  muted = false;
  rl.close();
}
process.exit(aborted ? 1 : 0);
}

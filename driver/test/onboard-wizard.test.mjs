// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// bin/onboard.mjs — `clearotron install` and `clearotron doctor` (still `npm run setup` too).
//
// The wizard's promise is that nothing is persisted until it has been checked against the real service, except a
// paid register key, which is written on the reader's word because checking it would cost them.
// These tests hold the parts of that promise a machine can hold offline: the check writes nothing, an
// absence and a misconfiguration are told apart, the provider preflight cannot be fooled by whatever the
// operator's shell happens to have set, and the door the EUIPO credential is validated through refuses a
// bad secret. The live end of it — driving the wizard against EUIPO with a wrong secret and watching it
// leave no .env behind — is evidence for the issue, not something to make CI dial a register for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync, statSync, rmSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { wrapProse, proseWidth, composeEnvBody } from "../../bin/onboard.mjs";
import { preflightSkillsStore } from "../skills-store-provenance.mjs";
import { RESEARCH_PROVIDERS, SERP_PROVIDERS } from "../driver.config.mjs";
import { resolveEngineBin, readEnvFile, preflightCandidate, PROVIDERS, engineOptions,
  usptoSyncPlan, usptoConsentPrompt, isExplicitYes, backgroundSyncSpec,
  offerUsptoSync, deploymentCurrency, namingProgram, engineProgramSetting, unusableEngineWords,
  installSizeLine, engineMenuState, PAY_PREAMBLE, payQuestion, proofTurn } from "../../bin/onboard.mjs";
import { probeEngineTurn, STOPPED_EARLY } from "../engine/probe.mjs";
import { VERBS } from "../../bin/clearotron.mjs";
import { USPTO_ARCHIVE_GB, USPTO_INGEST_GB_PER_HOUR, usptoBuildHours } from "../../shared/uspto-index-size.mjs";
import { config, KNOWN_REGISTER_PROVIDERS, ENGINE_BINARIES, resolveEngineProgram } from "../driver.config.mjs";
// A PROGRAM VERSION THESE ARMS MEAN AS "FINE", taken from the engine's own floor rather than written
// out: doctor and setup now report a copy below the floor as too old, so a literal here would turn every
// healthy-install arm red the next time the floor moves, for a reason that is about the fixture.
const CURRENT_PROGRAM = ENGINE_BINARIES["anthropic-agent"].floor;
import { loadEnvLocal } from "../../shared/env-local.mjs";
import { nonEmpty } from "../../shared/vacuous-pass.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";   // — a fixture pins EVERY spelling

import { doctorRepoRoot } from "./helpers/portal-bundle.mjs";


const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
// The CLI arms run from a root with no `.git`, so the checkout's portal bundle, stale or not, is not a
// question they meet: they are not about the bundle (see helpers/portal-bundle.mjs).
const ONBOARD = join(doctorRepoRoot(), "bin", "onboard.mjs");
// The root the CLI runs from, and so the one whose `.env` it reads and must not conjure.
const CLI_ROOT = dirname(dirname(ONBOARD));

/**
 * A directory containing exactly one entry: a `node` symlink to the interpreter running this suite.
 *
 * This exists so `run()` can offer a hermetic PATH that still resolves `node`. Pointing PATH at
 * `dirname(process.execPath)` looks equivalent and is not: that directory is wherever this machine
 * installs node, which on a devcontainer or an npm-global prefix is also wherever it installs `claude`.
 */
const NODE_BIN = mkdtempSync(join(tmpdir(), "onboard-node-"));
symlinkSync(process.execPath, join(NODE_BIN, "node"));

/**
 * An empty engines folder, for `run()` to hand the engine resolver as the place to find the copy
 * Clearotron installed. A developer's own engines folder may hold a REAL engine program, and the
 * resolver's last step finds it without PATH, so a hermetic PATH alone does not mean "no engine on this
 * machine".
 */
const NO_ENGINES = mkdtempSync(join(tmpdir(), "onboard-no-engines-"));

/**
 * The file name a fixture program needs to be FOUND on PATH. Windows finds a program there only under an
 * extension it starts itself (driver.config.mjs, windowsProgramIn), so the extensionless name is passed
 * over; the fixtures named with this are found and never run, so their body does not matter.
 */
const onPathName = (name) => (process.platform === "win32" ? `${name}.exe` : name);

/** Why the arms that ASK a program found on PATH for its version cannot hold on Windows. */
const NO_SCRIPT_ON_PATH = process.platform === "win32"
  && "a `#!` script on PATH answering `--version`: the fake programs here are extensionless shell scripts, Windows "
   + "finds a program on PATH only under an extension it starts, and it cannot run a `#!` script";

/** A program that runs, says nothing and exits 1, at a path to set in the engine's setting. Windows starts
 *  no `#!` script, and a JavaScript program is started there through Node (engine/engine-spawn.mjs). */
function muteProgram(dir) {
  if (process.platform !== "win32") {
    const p = join(dir, "claude");
    writeFileSync(p, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    return p;
  }
  const p = join(dir, "claude.mjs");
  writeFileSync(p, "process.exit(1);\n");
  return p;
}

/** Run the CLI with the ambient environment stripped — the shell this test runs in has real credentials. */
function run(args, env = {}) {
  try {
    const out = execFileSync(process.execPath, [ONBOARD, ...args], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      // PATH is hermetic ON PURPOSE — it strips ambient credentials so a developer's own signed-in
      // engine cannot make this suite pass. But it must still resolve `node`, because the probe spawns
      // mock-claude.mjs through its `#!/usr/bin/env node` shebang and `env` searches the CHILD's PATH.
      // /usr/bin/node exists on this VM and on a dev box, so a hermetic /usr/bin:/bin resolved there and
      // the gap was invisible; a hosted runner has node ONLY in the toolcache setup-node exports, so
      // `env` failed, the probe correctly reported a startup-class engine death, and --check exited 1.
      //
      // item 1 — IT PINNED NODE BY ADMITTING NODE'S WHOLE DIRECTORY, WHICH IS NOT HERMETIC.
      // The previous line led with `dirname(process.execPath)`, and on any machine that installs CLIs
      // beside node — a devcontainer, a Codex sandbox, Claude Code on the web, an npm-global prefix —
      // that directory also holds `claude`. So the one test that asserts what `--check` says when there
      // is NO engine on PATH found one, and "--check separates an ABSENCE from a MISCONFIGURATION"
      // failed on exactly the population INSTALL.md §2 is written for. The hermeticity this comment
      // claims was being undone by the line it is attached to.
      //
      // NODE_BIN is a directory holding one symlink named `node`. The exact interpreter running this
      // suite stays resolvable on any machine — which is what the paragraph above needs — and nothing
      // that happens to be installed alongside it comes with it.
      //
      // — THIS SUITE'S CHECKOUT IS PINNED, AND SAYING SO IS NOT SILENCING ANYTHING.
      // The wizard's freshness check compares HEAD to origin/main. On CI the workspace is a branch
      // tracking origin/main parked at the sha under test, so the moment another merge lands while the
      // job queues it is genuinely one behind — and eight `--check` arms asserting exit 0 fail
      // together. Measured 2026-08-26: main read RED twice on exactly that, both reporting exactly 1,
      // with exactly one commit landing between the run starting and the arm executing; the green run
      // between them had none. The verdict was decided by queue position.
      //
      // The arms here are about what `--check` SAYS and WRITES, never about how current the machine
      // they run on happens to be. So they declare the checkout pinned — the same answer the check
      // already gives a branch with no upstream — and the arm below proves the check still fails a real
      // deployment that is behind. `env` spreads last, so a test that wants the real reader can unset it.
      //
      // ── — CLEAROTRON_NO_ENV_FILE AND INVOCATION_ID CANNOT REACH THIS CHILD ─────
      //
      // This environment is COMPOSED, not inherited, and one arm below depends on that: "--check reads
      // a .env" writes `<repo>/.env` and requires the wizard to read it. Either of those two variables
      // would make `shared/env-local.mjs` skip the file and hand the command BUILT-IN DEFAULTS with no
      // error — the suite runner sets the first for every child, and the second is inherited by any
      // descendant of a systemd unit, which on a hosted CI runner includes the job.
      // Neither is spread here, so neither arrives. Recorded rather than left to be re-derived, and
      // measured: this file passes with both set in the parent.
      env: {
        HOME: env.HOME ?? tmpdir(), USERPROFILE: env.USERPROFILE ?? env.HOME ?? tmpdir(), PATH: [NODE_BIN, "/usr/bin", "/bin"].join(":"),
        CLEAROTRON_DOCTOR_ASSUME_PINNED: "1", CLEAROTRON_ENGINES_DIR: NO_ENGINES, ...env,
      },
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? -1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}

/**
 * The arms about Claude's program choose Claude. Doctor reads an AI's program, its billing and its turn only for
 * the AI that is chosen: with none chosen, the default is nobody's choice and every search is refused until
 * one is (doctor-reads-only-the-ai-that-is-chosen.test.mjs).
 */
const CLAUDE_CHOSEN = Object.freeze({ CLEAROTRON_AI: "anthropic-agent" });

/** Every tracked file's path + mtime + size, so "it wrote nothing" is an assertion and not a hope. */
function treeStamp(root) {
  const stamp = {};
  const walk = (d) => {
    for (const e of nonEmpty(readdirSync(d, { withFileTypes: true }), "readdirSync(d, { withFileTypes: true })")) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const s = statSync(p); stamp[relative(root, p)] = `${s.size}:${s.mtimeMs}`; }
    }
  };
  walk(root);
  return stamp;
}

test("--check on an unconfigured machine exits 0 and changes NOTHING on disk", () => {
  // Both halves of the criterion. Exit 0 alone would pass while the command quietly created a .env.
  const home = mkdtempSync(join(tmpdir(), "onboard-home-"));
  const before = treeStamp(join(REPO, "bin"));
  const beforeEnv = existsSync(join(CLI_ROOT, ".env"));
  const r = run(["--check"], { HOME: home, USERPROFILE: home });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Nothing was written/, r.out);
  assert.deepEqual(treeStamp(join(REPO, "bin")), before, "bin/ untouched");
  assert.equal(existsSync(join(CLI_ROOT, ".env")), beforeEnv, "no .env conjured (nor an existing one removed)");
  rmSync(home, { recursive: true, force: true });
});

test("--check separates an ABSENCE from a MISCONFIGURATION", () => {
  // No `claude` and nothing set is a fresh machine: reported, exit 0. CLEAROTRON_CLAUDE_PATH naming something
  // wrong is a configuration that fails at run time, and setup is the cheap place to learn it.
  const absent = run(["--check"], CLAUDE_CHOSEN);
  assert.equal(absent.code, 0, absent.out);
  assert.match(absent.out, /no `claude` on PATH/, absent.out);

  const wrong = run(["--check"], { ...CLAUDE_CHOSEN, CLEAROTRON_CLAUDE_PATH: "./claude" });
  assert.equal(wrong.code, 1, wrong.out);
  assert.match(wrong.out, /RELATIVE|not an executable file/, wrong.out);
});

test("--check refuses a CLEAROTRON_CLAUDE_PATH that is relative, naming the run-directory cwd trap", () => {
  // The trap is specific and unguessable: stage subprocesses are spawned with cwd set to the RUN
  // DIRECTORY, so a relative binary resolves against a directory that did not exist at setup time.
  const dir = mkdtempSync(join(tmpdir(), "onboard-bin-"));
  writeFileSync(join(dir, "claude"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const r = run(["--check"], { ...CLAUDE_CHOSEN, CLEAROTRON_CLAUDE_PATH: "bin/../claude", HOME: dir, USERPROFILE: dir });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /run directory/, r.out);
  rmSync(dir, { recursive: true, force: true });
});

test("--check names a register provider's missing credential, one variable at a time", () => {
  // euipo is the only provider needing two. Half a credential passed preflight once already.
  const r = run(["--check"], { CLEAROTRON_DATABASE: "euipo", EUIPO_CLIENT_ID: "an-id" });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /EUIPO_CLIENT_SECRET is required by euipo/, r.out);
  assert.ok(!r.out.includes("an-id"), "the check reports variable NAMES, never values");
});

test("--check refuses a provider id that names no adapter", () => {
  const r = run(["--check"], { CLEAROTRON_DATABASE: "definitely-not-a-provider" });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /names no adapter/, r.out);
});

test("--check reads a .env, and says which source each value came from", (t) => {
  // The loader contract is environment-wins. A value read from the wrong place is the whole bug class
  // here, so the report has to name the source rather than just the value.
  const home = mkdtempSync(join(tmpdir(), "onboard-home-"));
  const envPath = join(CLI_ROOT, ".env");
  // SKIPPED, not failed, when the developer running this has actually used the wizard. Asserting here
  // would mean the tool's success breaks its own suite — `npm run setup` then `npm test` goes red. CI has
  // no .env, so the coverage is unchanged and the reason is stated rather than silently arranged around.
  if (existsSync(envPath)) { t.skip(`a real ${envPath} is present — this test would overwrite it`); return; }
  writeFileSync(envPath, "CLEAROTRON_DATABASE=uspto-local\nUSPTO_LOCAL_DB=/tmp/x.db\n", { mode: 0o600 });
  try {
    const r = run(["--check"], { HOME: home, USERPROFILE: home });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /uspto-local .*\(\.env\)/, r.out);
    // and the environment beats it
    const r2 = run(["--check"], { HOME: home, USERPROFILE: home, CLEAROTRON_DATABASE: "euipo", EUIPO_CLIENT_ID: "a", EUIPO_CLIENT_SECRET: "b" });
    assert.match(r2.out, /euipo .*\(environment\)/, r2.out);
  } finally {
    rmSync(envPath, { force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test("the wizard refuses a non-terminal stdin instead of reading EOF as agreement", () => {
  // A wizard whose every question defaults to yes on a closed stdin is a wizard that writes a .env
  // nobody answered for.
  const r = run([]);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /stdin is not a terminal/, r.out);
  // — the advice is `clearotron doctor` now, not `npm run setup -- --check`. Same assertion,
  // same intent: a wizard that refuses must name the thing that DOES work without a terminal. The
  // verb form is what an installed user can actually type — there is no scripts block out there.
  assert.match(r.out, /clearotron doctor/, r.out, "it points at the thing that does work non-interactively");
});

test("preflightCandidate checks the provider the CANDIDATE names, not the one the shell has set", async () => {
  // The sharp edge this wizard works around. preflightCredentials(env) takes a candidate env, but the
  // PROVIDER comes from a module-level const frozen at driver.config.mjs's first import from the REAL
  // process.env (REGISTER_PROVIDER declared in driver.config.mjs). Without the workaround, a candidate
  // naming euipo would
  // be checked against corsearch and pass for the wrong reason — which is exactly the shape of a wizard
  // that "validated" a credential it never looked at.
  //
  // The THIRD call is the one that matters most: driver.config.mjs's const is evaluated once per module
  // instance, so without a cache-busted import this works exactly once per process and answers with the
  // first call's provider forever after — a wrong answer that presents as a pass.
  const saved = { p: process.env.CLEAROTRON_DATABASE, c: process.env.CORSEARCH_SESSION_KEY };
  pinEnv(process.env, "CLEAROTRON_DATABASE", "corsearch");
  process.env.CORSEARCH_SESSION_KEY = "the-shell-has-this";
  try {
    // await, not a .then() chain returned out of try/finally: `finally` fires when the return VALUE is
    // produced, so a returned promise restores the environment before the awaited work has looked at it.
    const bad = await preflightCandidate({ CLEAROTRON_DATABASE: "euipo" });
    assert.equal(bad.ok, false, "a candidate naming euipo with no EUIPO credential must NOT pass");
    assert.match(bad.error, /EUIPO_CLIENT_ID/, bad.error);

    const second = await preflightCandidate({ CLEAROTRON_DATABASE: "uspto-local" });
    assert.equal(second.ok, false, "a SECOND call must re-read the candidate, not answer with the first call's provider");
    assert.match(second.error, /USPTO_LOCAL_DB/, second.error);

    const good = await preflightCandidate({ CLEAROTRON_DATABASE: "euipo", EUIPO_CLIENT_ID: "a", EUIPO_CLIENT_SECRET: "b" });
    assert.equal(good.ok, true, JSON.stringify(good));
    assert.equal(good.result.provider, "euipo");
    assert.deepEqual(good.result.checked, ["EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"]);
    // and the shell is put back exactly as it was
    assert.equal(process.env.CLEAROTRON_DATABASE, "corsearch");
  } finally {
    if (saved.p === undefined) pinEnv(process.env, "CLEAROTRON_DATABASE", undefined); else pinEnv(process.env, "CLEAROTRON_DATABASE", saved.p);
    if (saved.c === undefined) delete process.env.CORSEARCH_SESSION_KEY; else process.env.CORSEARCH_SESSION_KEY = saved.c;
  }
});

test("the EUIPO door the wizard validates through rejects a bad secret", async () => {
  // Offline, with fetch stubbed at the 401 the real endpoint returns. The wizard calls exactly this
  // pair, so a change that made getAccessToken swallow a failure would break here — which is the
  // failure that would otherwise turn "validated" into a lie.
  const { resolveConfig } = await import("../../providers/euipo/src/core.js");
  const { getAccessToken } = await import("../../providers/euipo/src/euipo-client.js");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"error":"invalid_client"}', { status: 401, headers: { "content-type": "application/json" } });
  try {
    await assert.rejects(
      () => getAccessToken(resolveConfig({ clientId: "id", clientSecret: "wrong", environment: "production" }), { force: true }),
      /EUIPO token request failed: HTTP 401/,
    );
  } finally { globalThis.fetch = realFetch; }
});

test("EUIPO_ENVIRONMENT is pre-answered as production, and sandbox is not silently accepted as equivalent", () => {
  // sandbox and production are separate deployments holding different corpora. A sandbox credential
  // searches marks that do not exist, and reports that as a clean result.
  const euipo = PROVIDERS.find((p) => p.id === "euipo");
  assert.equal(euipo.extra.EUIPO_ENVIRONMENT, "production");
  assert.ok(euipo.signup.some((l) => /PRODUCTION/.test(l)), "the walkthrough says which one to ask for");
});

test("the ladder is ADR-0001's, and every free entry still says what it does NOT cover", () => {
  // THIS TEST USED TO ARGUE THE OTHER WAY, and the comment it argued with is why it is rewritten rather
  // than adjusted. It read: "The funnel this wizard serves starts at zero cost. Ordering the paid
  // vendors first would put a subscription between a reader and their first run." That is a policy
  // case, made in a test, against a question ADR-0001 had already answered — and it pinned the menu to
  // the superseded answer, so the documentation lane hit it and stopped rather than working around it.
  //
  // ADR-0001's reasoning, which is the record and not this file's to relitigate: the free tier's US
  // half is a 41.5 GB download and about nine hours of indexing before it answers one query, while
  // Signa issues a key self-serve and covers eleven offices. "Free" was doing the work of "reachable",
  // and for the US half it was not true.
  assert.deepEqual(PROVIDERS.map((p) => p.id),
    ["signa", "free-tier", "euipo", "uspto-local", "corsearch", "clarivate"],
    "recommended, then free, then sales-gated — ADR-0001 §Decision");
  assert.equal(PROVIDERS[0].id, "signa", "the recommended register is offered first");
  assert.ok(PROVIDERS.every((p) => p.covers), "every provider states its coverage");

  // THE LIMIT ASSERTION SURVIVES, re-aimed at the free entries wherever they now sit rather than at a
  // fixed slice. It is what stops a free option being sold without its limits, and re-aiming it at
  // `slice(0, 3)` would have quietly started asserting it of Signa — a paid global register that has no
  // such limit to state — while dropping the free entry that does. Driven off `cost`, so it follows the
  // ladder if the ladder moves again.
  const free = PROVIDERS.filter((p) => p.cost === "free");
  assert.ok(free.length >= 3, `only ${free.length} free provider(s) — the free tier has thinned and this arm now proves less than it reads`);
  for (const p of free) assert.match(p.covers, /nothing else|disclosed gap/, `${p.id} states its limit`);

  // The recommended entry earns its place by being ACTIONABLE, which is the half ADR-0001 said was
  // missing: it was described in seven words and the fact that it is self-serve appeared in no shipped
  // file. A reader who picks it must be told where the key comes from.
  assert.ok(PROVIDERS[0].signup?.length, "the recommended provider must carry a signup path — a key with no route to it is a dead end");
  assert.match(PROVIDERS[0].covers, /eleven offices|self-serve/, "…and say what it actually covers");
});

test("every provider this wizard offers is one the driver actually has an adapter for", () => {
  // The wizard's list and the driver's registry are two lists that can disagree, and the disagreement
  // is silent until a reader picks the row that does not exist. `uspto-local` was missing from
  // KNOWN_REGISTER_PROVIDERS for a whole release for exactly this reason.
  assert.deepEqual(
    PROVIDERS.map((p) => p.id).filter((id) => !KNOWN_REGISTER_PROVIDERS.includes(id)),
    [], "every offered provider is known to the driver",
  );
  assert.deepEqual(
    KNOWN_REGISTER_PROVIDERS.filter((id) => !PROVIDERS.some((p) => p.id === id)),
    [], "every driver provider is offered — a new adapter must not be invisible to setup",
  );
});

/**
 * Two environments agree — asserted WITHOUT EVER PUTTING A VALUE IN THE FAILURE MESSAGE.
 *
 * `assert.deepEqual` on two env objects prints both of them when it fails, and an env object is the one
 * shape in this repo whose values are secrets. On a PUBLIC repository a red arm's log is world-readable,
 * so the assertion that fires on the bad day must not be the one that publishes `PORTAL_SECRET`.
 *
 * The contract is unchanged and still exact — the same keys, and the same value under every key. Only
 * the REPORT is narrowed: a mismatch names the keys that differ and stops there, which is what a reader
 * needs in order to fix it anyway.
 */
function sameEnv(actual, expected, message) {
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${message} — different keys`);
  const differing = Object.keys(actual).filter((k) => actual[k] !== expected[k]).sort();
  assert.deepEqual(differing, [], `${message} — same keys, different values under: ${differing.join(", ")}`);
}

test("readEnvFile reports what the ENGINE'S loader would apply, not what a second parser thinks", () => {
  // The point of routing through shared/env-local.mjs rather than a regex: `--check` must agree
  // with the thing that actually reads the file. Two parsers that differ on quoting means the check
  // reports a value the run does not use.
  //
  // ── `home` IS PINNED, AND WITHOUT IT THIS ARM READ THE DEVELOPER'S OWN CREDENTIALS ────────────────
  //
  // The file in force resolves to `<home>/.config/clearotron/.env` and IGNORES `repoRoot`, so passing a
  // temporary `repoRoot` pinned nothing: `loadEnvLocal` defaulted `home` to `homedir()` and filled
  // `theirs` from the real machine. On a box where that file exists this arm failed — a three-key
  // fixture against somebody's actual settings — and printed both sides. env-local.mjs's own header says
  // the parameter exists for exactly this ("without it every arm about the file in force would be driven
  // against the developer's own ~/.config/clearotron/.env"); this was the one caller not passing it.
  // Found by another lane's suite run on their box, not by this arm going red on mine.
  const dir = mkdtempSync(join(tmpdir(), "onboard-env-"));
  const home = mkdtempSync(join(tmpdir(), "onboard-home-"));
  assert.deepEqual(readEnvFile(join(dir, ".env")), {}, "an absent file is empty, not an error");
  writeFileSync(join(dir, ".env"), '# a comment\nA=1\nB="two"\nC=three\n');
  const mine = readEnvFile(join(dir, ".env"));
  const theirs = {};
  loadEnvLocal({ env: theirs, repoRoot: dir, home, location: "project-root", note: () => {} });
  sameEnv(mine, theirs, "the check reads exactly what the loader applies");
  sameEnv(mine, { A: "1", B: "two", C: "three" }, "the shared parser's own answer changed");
  rmSync(dir, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("readEnvFile reads THE FILE IT IS GIVEN, on any machine", () => {
  // ── WHY THIS SPAWNS, WHEN EVERY OTHER GUARD TODAY INJECTED ────────────────────────────────────────
  //
  // Injection cannot catch this one, and finding that out took two wrong guards.
  //
  // The first tested `loadEnvLocal` and never called `readEnvFile` at all, so the caller could go back
  // to inferring a directory and it stayed green. The second gave `readEnvFile` an injectable `home` —
  // the pattern that made the drain check and the connect failure drivable — and it ALSO stayed green,
  // because the regression IS the caller dropping what it was handed. An argument the caller stops
  // passing cannot be planted through.
  //
  // `HOME` is the one lever the caller cannot drop: `homedir()` reads it whatever the call site does. So
  // the arm spawns a child with a planted HOME containing a settings file, asks `readEnvFile` for a
  // DIFFERENT file there, and reads back which one it answered about. That fails on any machine, with
  // the caller reverted or the loader reverted, which is the property the other two only claimed.
  const home = mkdtempSync(join(tmpdir(), "onboard-realhome-"));
  const asked = mkdtempSync(join(tmpdir(), "onboard-asked-"));
  try {
    mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
    writeFileSync(join(home, ".config", "clearotron", ".env"), "FROM_THE_HOME_FILE=1\n");
    writeFileSync(join(asked, ".env"), "FROM_THE_FILE_ASKED_FOR=1\n");

    const out = execFileSync(process.execPath, ["--input-type=module", "-e",
      `import { readEnvFile } from ${JSON.stringify(pathToFileURL(join(REPO, "bin", "onboard.mjs")).href)};`
      + `console.log(JSON.stringify(Object.keys(readEnvFile(${JSON.stringify(join(asked, ".env"))}))));`,
    ], { encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: ["ignore", "pipe", "pipe"] });

    assert.deepEqual(JSON.parse(out.trim()), ["FROM_THE_FILE_ASKED_FOR"],
      "readEnvFile was given one path and answered about another — it is inferring a directory and "
      + "reaching this machine's own settings file instead of the file it was asked for");
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(asked, { recursive: true, force: true });
  }
});

test("the loader honours a file it is handed, whatever the home says", () => {
  // The loader's own contract, held separately: two promises, and either can break without the other.
  const home = mkdtempSync(join(tmpdir(), "onboard-loaderhome-"));
  const asked = mkdtempSync(join(tmpdir(), "onboard-loaderasked-"));
  mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
  writeFileSync(join(home, ".config", "clearotron", ".env"), "FROM_THE_HOME_FILE=1\n");
  writeFileSync(join(asked, ".env"), "FROM_THE_FILE_ASKED_FOR=1\n");
  const seen = {};
  loadEnvLocal({ env: seen, file: join(asked, ".env"), home, note: () => {} });
  assert.deepEqual(Object.keys(seen), ["FROM_THE_FILE_ASKED_FOR"],
    "the loader was told a file outright and read a different one");
  rmSync(home, { recursive: true, force: true });
  rmSync(asked, { recursive: true, force: true });
});

test("an arm cannot reach the real home, and a failure names no value", () => {
  // TWO PLANTS, because the fix has two halves that fail in different ways.
  //
  // ONE — the pin. A file is planted in a home that is not this machine's. A reader still resolving
  // through `homedir()` cannot see it, so this drives the pin positively rather than asserting that
  // something did not happen.
  const home = mkdtempSync(join(tmpdir(), "onboard-realhome-"));
  const repoRoot = mkdtempSync(join(tmpdir(), "onboard-repo-"));
  mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
  writeFileSync(join(home, ".config", "clearotron", ".env"), "PORTAL_SECRET=planted-not-a-real-secret\n");
  const seen = {};
  loadEnvLocal({ env: seen, repoRoot, home, note: () => {} });
  assert.deepEqual(Object.keys(seen), ["PORTAL_SECRET"],
    "the loader did not read the PINNED home, so pinning it proves nothing about which file an arm reads");

  // TWO — the reporter. Driven through a real mismatch: the message must name the KEY and never the
  // value. This is the property that matters on the day it goes red in a world-readable log.
  let msg = "";
  try { sameEnv({ PORTAL_SECRET: "aaa" }, { PORTAL_SECRET: "bbb" }, "control"); }
  catch (e) { msg = String(e.message); }
  assert.match(msg, /PORTAL_SECRET/, "a mismatch must name the key, or nobody can act on it");
  assert.doesNotMatch(msg, /aaa|bbb/, "the failure message carried the values — that is the leak itself");
  rmSync(home, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

test("reading a .env for the report does not APPLY it — --check must not configure the process it inspects", () => {
  const dir = mkdtempSync(join(tmpdir(), "onboard-env-"));
  const canary = "CLEAROTRON_ONBOARD_CANARY_NOT_A_REAL_VARIABLE";
  writeFileSync(join(dir, ".env"), `${canary}=set-by-the-file\n`);
  const seen = readEnvFile(join(dir, ".env"));
  assert.equal(seen[canary], "set-by-the-file", "it is read");
  assert.equal(process.env[canary], undefined, "and it is NOT applied to this process");
  rmSync(dir, { recursive: true, force: true });
});

test("resolveEngineBin finds a binary on PATH and flags a relative one", () => {
  const dir = mkdtempSync(join(tmpdir(), "onboard-bin-"));
  writeFileSync(join(dir, onPathName("codex")), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const savedPath = process.env.PATH;
  process.env.PATH = dir;
  try {
    // Driven on `codex` on purpose: the function was called resolveClaudeBin and its body never had
    // anything claude-specific in it. The name was the last place this file assumed one engine.
    const found = resolveEngineBin("codex");
    assert.equal(found.path, join(dir, onPathName("codex")));
    assert.equal(found.executable, true);
    assert.equal(found.relative, false);
    const rel = resolveEngineBin("./codex");
    assert.equal(rel.relative, true, "a relative path is flagged, whether or not it resolves from cwd");
  } finally { process.env.PATH = savedPath; rmSync(dir, { recursive: true, force: true }); }
});

// ── — the engine is CHOSEN, and setup proves it can run before it writes it ────────────────────
//
// The wizard offered no choice: it resolved `claude`, and five steps later, in the block about disk
// paths, assigned `CLEAROTRON_AI = "anthropic-agent"` unconditionally. The driver has shipped a second
// adapter the whole time, so a reader who runs codex had no supported path through setup. And neither
// layer checked the engine could complete a TURN — the wizard said so in prose and left it there.

test("the engine menu is built from the driver's registry, plus one row that is not an engine", () => {
  const opts = engineOptions();
  assert.deepEqual(opts.filter((o) => o.id).map((o) => o.id), Object.keys(ENGINE_BINARIES),
    "every engine the driver ships is offered, and setup offers none it does not");
  assert.equal(opts[0].id, "anthropic-agent", "the production default is the Enter answer — setup must not change what a run does by accident");
  const none = opts.filter((o) => o.id === null);
  assert.equal(none.length, 1, "exactly one deliberate 'no engine' row");
  assert.equal(none[0].label, "None for now", "the row that is not an engine, in the approved words");
  // What still works without an engine is said AFTER that choice, by the one helper every no-engine route
  // uses, rather than in the row.
  const src = readFileSync(ONBOARD, "utf8");
  const helper = src.slice(src.indexOf("const sayNoEngine = () => {"), src.indexOf("const choose = async"));
  assert.match(helper, /info\(NO_AI_CHOSEN\);/, "the no-engine ending is not the one approved line");
  assert.match(src, /export const NO_AI_CHOSEN = "No AI chosen\. The demo works without one;/, "the no-engine ending no longer says the demo still works");
  assert.match(src, /if \(!pick\.id\) \{ sayNoEngine\(\); break; \}/, "picking \"None for now\" no longer reaches that ending");
  for (const o of opts.filter((o) => o.id)) {
    const e = ENGINE_BINARIES[o.id];
    assert.ok(e.product && o.label.startsWith(`${e.product}, by ${e.vendor}`), `${o.id} is not named by its AI and maker from the registry: ${o.label}`);
  }
});

// THE ENGINE QUESTION SAYS WHAT SETUP FOUND. Its rows said "uses its `claude` program on this machine"
// whether or not there was one, so a reader could not tell from the question which answer needed an
// install. The approved rows, with the version setup read (every case, for both engines, is in
// setup-asks-which-ai-runs-your-searches.test.mjs):
test("each row of the engine question says what setup found of that program, in the approved words", () => {
  const opts = engineOptions({
    "anthropic-agent": { executable: true, relative: false, version: CURRENT_PROGRAM, rejected: [] },
    "openai-agent": { executable: false, relative: false, version: null, rejected: [] },
  });
  assert.deepEqual(opts.map((o) => o.label), [
    `Claude, by Anthropic   found on this computer (version ${CURRENT_PROGRAM})`,
    "Codex, by OpenAI       not on this computer — setup can install it",
    "None for now",
  ]);
  // A program found whose version could not be read is still found.
  assert.equal(engineOptions({ "anthropic-agent": { executable: true, relative: false, version: null, rejected: [] } })[0].label,
    "Claude, by Anthropic   found on this computer");
});

test("the engine question resolves each program the way a run does: setting, then PATH, then the copy setup installed", { skip: NO_SCRIPT_ON_PATH }, () => {
  const sh = (dir, name, body) => { const p = join(dir, name); writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return p; };
  const machine = mkdtempSync(join(tmpdir(), "onboard-menu-path-"));
  const elsewhere = mkdtempSync(join(tmpdir(), "onboard-menu-set-"));
  const silent = mkdtempSync(join(tmpdir(), "onboard-menu-silent-"));
  sh(machine, "claude", `echo "${CURRENT_PROGRAM} (Claude Code)"`);
  const named = sh(elsewhere, "my-claude", 'echo "3.0.0 (Claude Code)"');
  sh(silent, "claude", "exit 1");
  const { root } = plantInstalledCopy("#!/bin/sh\nexit 1\n", CURRENT_PROGRAM);
  const labels = (state) => engineOptions(state).map((o) => o.label);
  try {
    // The machine's own copy, on PATH: its version is asked with `--version`.
    const onPath = engineMenuState({ env: { PATH: machine }, enginesDir: NO_ENGINES });
    assert.equal(onPath["anthropic-agent"].path, join(machine, "claude"));
    assert.deepEqual(labels(onPath).slice(0, 2), [
      `Claude, by Anthropic   found on this computer (version ${CURRENT_PROGRAM})`,
      "Codex, by OpenAI       not on this computer — setup can install it",
    ]);
    // The explicit setting comes before PATH.
    const set = engineMenuState({ env: { PATH: machine, [ENGINE_BINARIES["anthropic-agent"].env]: named }, enginesDir: NO_ENGINES });
    assert.equal(set["anthropic-agent"].path, named);
    assert.equal(labels(set)[0], "Claude, by Anthropic   found on this computer (version 3.0.0)");
    // The copy setup installed is found last, and says its version in its own package.json: the program
    // itself exits 1 on `--version`, so the version can only have come from there.
    const installed = engineMenuState({ env: { PATH: "" }, enginesDir: root });
    assert.equal(installed["anthropic-agent"].source, "installed");
    assert.equal(labels(installed)[0], `Claude, by Anthropic   found on this computer (version ${CURRENT_PROGRAM})`);
    // A program that will not say its version is still found.
    const quiet = engineMenuState({ env: { PATH: silent }, enginesDir: NO_ENGINES });
    assert.equal(labels(quiet)[0], "Claude, by Anthropic   found on this computer");
    // CONTROL: a setting naming nothing is not reported as found, nor as nothing found that an install mends.
    const setWrong = "Claude, by Anthropic   problem: this computer is set to use a copy of Claude that isn't there — choose it to see the fix";
    const gone = engineMenuState({ env: { PATH: machine, [ENGINE_BINARIES["anthropic-agent"].env]: join(elsewhere, "absent") }, enginesDir: NO_ENGINES });
    assert.equal(labels(gone)[0], setWrong);
    // A setting naming a bare word that is not on PATH refuses nothing, since there is no file to refuse,
    // yet it still rules out the copy setup installs, so it is the setting's row too.
    const bare = engineMenuState({ env: { PATH: machine, [ENGINE_BINARIES["anthropic-agent"].env]: "no-such-claude" }, enginesDir: root });
    assert.deepEqual(bare["anthropic-agent"].rejected, [], "fixture precondition: nothing was refused, so only the setting decides this row");
    assert.equal(labels(bare)[0], setWrong);
  } finally {
    for (const d of [machine, elsewhere, silent, root]) rmSync(d, { recursive: true, force: true });
  }
});

test("the engine question shows a version only when the program answers with one, and waits at most two seconds for it", { skip: NO_SCRIPT_ON_PATH }, () => {
  const sh = (body) => { const d = mkdtempSync(join(tmpdir(), "onboard-menu-version-")); writeFileSync(join(d, "claude"), `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return d; };
  const prose = sh('echo "Welcome to a wrapper that prints a banner and never names a version"');
  const hung = sh("exec sleep 30");
  try {
    // A program that answers in prose is found, and its prose stays out of the menu row.
    const worded = engineMenuState({ env: { PATH: prose }, enginesDir: NO_ENGINES });
    assert.equal(worded["anthropic-agent"].version, null);
    assert.equal(engineOptions(worded)[0].label, "Claude, by Anthropic   found on this computer");
    // A program that never answers holds the question for the short limit, not a run's five seconds.
    const t0 = Date.now();
    const slow = engineMenuState({ env: { PATH: hung }, enginesDir: NO_ENGINES });
    const waited = Date.now() - t0;
    assert.equal(engineOptions(slow)[0].label, "Claude, by Anthropic   found on this computer");
    assert.ok(waited < 4000, `the question waited ${waited} ms on one program that does not answer`);
  } finally { for (const d of [prose, hung]) rmSync(d, { recursive: true, force: true }); }
});

test("the line printed with the engine question names every way to pay that the question after it offers", () => {
  const said = PAY_PREAMBLE.join(" ").replace(/\s+/g, " ");
  const words = { subscription: /\bsubscription\b/, "api-key": /\bAPI key\b/, cloud: /\bcloud account\b/ };
  const offered = new Map();
  for (const [id, eng] of Object.entries(ENGINE_BINARIES))
    for (const a of payQuestion({ engineId: id, eng, bin: null }).answers) offered.set(a.id, [...(offered.get(a.id) ?? []), id]);
  assert.ok(offered.size > 0, "no engine offers any way to pay, so nothing below was checked");
  for (const [mode, engines] of offered) {
    assert.ok(words[mode], `the pay question offers "${mode}", which this test has no words for`);
    assert.match(said, words[mode], `"${said}" does not name ${mode}`);
    // A way to pay only some programs offer is said with the program it belongs to.
    if (engines.length < Object.keys(ENGINE_BINARIES).length)
      for (const id of engines) assert.match(said, new RegExp(`for ${ENGINE_BINARIES[id].product}\\b`), `"${said}" offers ${mode} to every program`);
  }
  // And it is what the wizard says, with the engine question, under its rows.
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  assert.match(src, /const pick = await choose\(ENGINE_QUESTION, options, engineMenuDefault\(options, lastPick, found\), PAY_PREAMBLE\);/);
});

test("setup's proof turn pins the path of the copy it proves, and its advice still names the copy setup installed", async () => {
  const { root, program } = plantInstalledCopy("#!/bin/sh\nexit 0\n", CURRENT_PROGRAM);
  const eng = ENGINE_BINARIES["anthropic-agent"];
  const empty = mkdtempSync(join(tmpdir(), "onboard-proof-path-"));
  try {
    const bin = resolveEngineBin(eng.fallback, { env: { PATH: empty }, engine: "anthropic-agent", enginesDir: root });
    assert.equal(bin.source, "installed", "fixture precondition: the copy found is the one setup installed");
    const args = proofTurn({ engineId: "anthropic-agent", eng, bin, authEnv: { CLEAROTRON_AI_BILLING: "subscription" }, env: { PATH: empty } });
    assert.equal(args.env[eng.env], program, "the turn runs the copy setup proved, pinned by its path");
    const refused = { code: 1, killed: false, stdout: "", stderr: "API Error: 401 Unauthorized", signals: {} };
    const v = await probeEngineTurn({ ...args, runTurn: async () => refused,
      loadAdapter: () => { throw new Error("no adapter is loaded here; the turn is injected"); } });
    assert.equal(v.mode, "signed-out");
    assert.ok(v.fix.includes(`run \`${program}\` once`), v.fix);
    assert.doesNotMatch(v.fix, /run `claude` once/, "the bare word, which that copy does not answer to");
    // And these are the arguments the wizard's proof turn is given. The turn itself runs only behind a
    // terminal, so the call is read from the source.
    const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
    assert.match(src, /const v = await probeEngineTurn\(proofTurn\(\{ engineId: pick\.id, eng, bin, authEnv, settings: settingsInForce\(\) \}\)\);/,
      "setup's proof turn no longer takes its arguments from proofTurn, so the copy it proves is not handed to the probe");
  } finally { for (const d of [root, empty]) rmSync(d, { recursive: true, force: true }); }
});

test("setup no longer assigns an engine behind the reader's back", () => {
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  assert.ok(!/^\s*candidate\.CLEAROTRON_AI\s*=\s*"/m.test(src),
    "a hardcoded engine assignment is back — the choice must come from the menu");
  assert.match(src, /probeEngineTurn/, "and the engine is written only after a turn has proved it");
});

test("--check reports the configured engine and checks THAT engine's binary variable", () => {
  // The old block read CLEAROTRON_CLAUDE_PATH unconditionally under the heading "Engine binary". On a codex
  // box it therefore reported the wrong variable and could pass for the wrong reason.
  const codex = run(["--check"], { CLEAROTRON_AI: "openai-agent" });
  assert.equal(codex.code, 0, codex.out);
  assert.match(codex.out, /openai-agent/, codex.out);
  assert.match(codex.out, /no `codex` on PATH/, codex.out);

  const wrongCodex = run(["--check"], { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: "/nope/codex" });
  assert.equal(wrongCodex.code, 1, wrongCodex.out);
  assert.match(wrongCodex.out, /CLEAROTRON_CODEX_PATH/, wrongCodex.out);

  // …and a broken claude variable is NOT this box's problem when this box runs codex.
  const irrelevant = run(["--check"], { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CLAUDE_PATH: "./broken" });
  assert.ok(!irrelevant.out.includes("CLEAROTRON_CLAUDE_PATH"),
    `a codex box must not be told to fix the claude variable\n${irrelevant.out}`);
});

test("--check names an engine id the driver does not ship, and does not invent a second refusal", () => {
  const r = run(["--check"], { CLEAROTRON_AI: "silent-engine" });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /not an engine this driver ships/, r.out);
  assert.match(r.out, /anthropic-agent, openai-agent/, r.out);
  assert.match(r.out, /selectEngine/, "one definition of 'that is not an engine', and it is the registry's");
});

// The probe SPENDS. These two tests drive it against driver/test/mock-claude.mjs — the offline fixture
// the engine suite already spawns — so the assertion "it did/did not dial anything" is made from the
// mock's own call log rather than from a live CLI.
const MOCK_CLAUDE = join(REPO, "driver", "test", "mock-claude.mjs");
// The closing line of a check whose probe started the AI program, in the approved words.
const TURN_KEPT_ITS_FILES = "Clearotron wrote nothing; the AI program's test turn keeps its own files.";

// THE TURN IS NO LONGER ASKED FOR (owner ruling, 2026-11-25): a program that said it was signed in passed a check
// that took its word, for three weeks, on a production install. The flag that asked is still accepted.
test("--check proves the engine with one turn without being asked", () => {
  const dir = mkdtempSync(join(tmpdir(), "onboard-probe-"));
  const log = join(dir, "calls.jsonl");
  try {
    const r = run(["--check"], { ...CLAUDE_CHOSEN, CLEAROTRON_CLAUDE_PATH: MOCK_CLAUDE, MOCK_CLAUDE_CALL_LOG: log });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /completed a turn/, r.out);
    assert.equal(existsSync(log), true, "the engine really was invoked");
    assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 1, "one turn, and only one");
    assert.doesNotMatch(r.out, /--probe-engine/, "the turn is not an option the reader has to ask for");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("--check --probe-engine proves the engine with one turn, and still writes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "onboard-probe-"));
  const log = join(dir, "calls.jsonl");
  const before = treeStamp(join(REPO, "bin"));
  const beforeEnv = existsSync(join(CLI_ROOT, ".env"));
  try {
    const r = run(["--check", "--probe-engine"], { ...CLAUDE_CHOSEN, CLEAROTRON_CLAUDE_PATH: MOCK_CLAUDE, MOCK_CLAUDE_CALL_LOG: log });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /completed a turn/, r.out);
    assert.equal(existsSync(log), true, "the engine really was invoked");
    const call = JSON.parse(readFileSync(log, "utf8").trim().split("\n")[0]);
    assert.deepEqual(call.argv.slice(5, 9), ["--model", "haiku", "--effort", "low"],
      "the cheapest rung of both tier tables, built by the adapter's own buildClaudeArgs");
    assert.deepEqual(treeStamp(join(REPO, "bin")), before, "bin/ untouched");
    assert.equal(existsSync(join(CLI_ROOT, ".env")), beforeEnv, "no .env conjured");
    // THE TURN'S PROGRAM KEEPS ITS OWN FILES, under ~/.claude and ~/.cache, so the closing line no longer says
    // nothing was written: it says what this command wrote, and what the turn's program keeps.
    // This install has no register, so the check closes on the line for an unfinished install; both of the endings
    // without a problem count end the same way.
    assert.ok(r.out.includes(`Nothing is MISconfigured — fix those and nothing else here needs changing. ${TURN_KEPT_ITS_FILES}`), r.out);
    assert.doesNotMatch(r.out, /Nothing was written/, "the closing line says nothing was written after a turn that started the AI program");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the probe reports a program that stopped before producing anything as a check that could not be completed", () => {
  // A binary that runs, says nothing and exits nonzero — the startup-class shape. It passes every
  // filesystem check preflightEngineBinary makes, which is the entire reason this probe exists. Its silence says
  // nothing about the sign-in, so the remedy no longer diagnoses one (design, 2026-11-28).
  const dir = mkdtempSync(join(tmpdir(), "onboard-mute-"));
  const mute = muteProgram(dir);
  try {
    const r = run(["--check", "--probe-engine"], { ...CLAUDE_CHOSEN, CLEAROTRON_CLAUDE_PATH: mute });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /exited before it produced anything/, r.out);
    assert.ok(r.out.replace(/\s+/g, " ").includes(STOPPED_EARLY), `the approved remedy is not printed:\n${r.out}`);
    assert.doesNotMatch(r.out, /signed-out shape|stderr below/, "the remedy still diagnoses a sign-out from silence, or points at output it no longer shows");
    // A program that started and failed still ran, so the problem count's closing line says so too.
    assert.ok(r.out.includes(`problem(s). ${TURN_KEPT_ITS_FILES}`), r.out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a probe refused before the AI program starts keeps the line that nothing was written", () => {
  // The Codex adapter refuses a subscription turn with no sign-in file before it starts anything, so no program
  // ran and nothing outside this command could have written. The mock is named all the same, so nothing real
  // could start if that ever changed.
  const dir = mkdtempSync(join(tmpdir(), "onboard-refused-"));
  try {
    const r = run(["--check", "--probe-engine"], { CLEAROTRON_AI: "openai-agent", CLEAROTRON_AI_BILLING: "subscription", CODEX_API_KEY: "",
      CLEAROTRON_OPENAI_AUTH_FILE: join(dir, "no-sign-in-here", "auth.json"), CLEAROTRON_CODEX_PATH: join(REPO, "driver", "test", "mock-codex.mjs") });
    assert.match(r.out, /Nothing was written/, r.out);
    assert.ok(!r.out.includes(TURN_KEPT_ITS_FILES), `a turn that never started is said to keep files: ${r.out}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── item 1 — the 42 GB download is a decision, and the wizard has to take it as one ─────────
//
// Item 2 put the real numbers in the wizard's warning text. It created no gate, because there was
// nothing to gate: the wizard printed `npm run sync:uspto` and walked away. Item 1 gives it a build it
// can start, which is what makes consent mean anything — and immediately creates the failure worth
// testing: an adopter tapping Enter through a wizard, starting a 42 GB pull and a six-hour build
// having read nothing about either.
//
// So the assertions below are about the SHAPE OF THE ASK, not about the download. What must hold:
// the offer only appears when there is genuinely something to build; the question names the size; and
// only an explicit "yes" is consent — never the default, never Enter, never "y".

test("the build is offered only when there is actually an index missing", () => {
  assert.equal(usptoSyncPlan({ dbPath: "/tmp/us.db", exists: true, freeBytes: 9e11 }).offer, false,
    "an index that exists is not rebuilt behind the reader's back");
  assert.equal(usptoSyncPlan({ dbPath: "", exists: false, freeBytes: 9e11 }).offer, false,
    "no path means nothing to build — not a prompt with nowhere to put it");
  assert.equal(usptoSyncPlan({ dbPath: "/tmp/us.db", exists: false, freeBytes: 9e11 }).offer, true);
});

test("the consent question NAMES the download size and the hours", () => {
  const plan = usptoSyncPlan({ dbPath: "/tmp/us.db", exists: false, freeBytes: 9e11 });
  const q = usptoConsentPrompt(plan);
  assert.match(q, new RegExp(`${USPTO_ARCHIVE_GB} ?GB`),
    "the number is the point — a prompt that has drifted away from it is the defect");
  assert.match(q, new RegExp(`${usptoBuildHours()} hours`));
  assert.match(q, /background/);
  assert.match(q, /Type "yes"/, "and it tells the reader what a yes looks like, since y will not do");
  // The prompt's numbers come from the same constants the warning text quotes, so they cannot drift
  // apart into two different honest-looking figures.
  assert.equal(plan.downloadGB, USPTO_ARCHIVE_GB);
  assert.equal(plan.hours, usptoBuildHours());
  assert.equal(usptoBuildHours(), Math.round((USPTO_ARCHIVE_GB / USPTO_INGEST_GB_PER_HOUR) * 10) / 10,
    "the hours are the archive size over the measured throughput, never a remembered figure");
});

test("only an explicit yes starts it — Enter is not an answer, and neither is y", () => {
  assert.equal(isExplicitYes("yes"), true);
  assert.equal(isExplicitYes("YES"), true);
  assert.equal(isExplicitYes(" yes "), true);
  for (const no of ["", " ", "y", "Y", "yeah", "ok", "n", undefined, null, "no"]) {
    assert.equal(isExplicitYes(no), false,
      `${JSON.stringify(no)} must NOT start a 42 GB download — this is the tapped-through-the-wizard case`);
  }
});

test("an unmeasurable disk is reported, never read as room", () => {
  const unknown = usptoSyncPlan({ dbPath: "/tmp/us.db", exists: false, freeBytes: null });
  assert.equal(unknown.freeGB, null);
  assert.match(unknown.roomWarning, /could not be measured/);
  assert.equal(unknown.offer, true, "…and it still offers: the sync script runs the real check before it downloads");
  const tight = usptoSyncPlan({ dbPath: "/tmp/us.db", exists: false, freeBytes: 10e9 });
  assert.match(tight.roomWarning, /only 10\.0 GB free/);
  assert.match(tight.roomWarning, /partial index/, "the warning says what a short build leaves behind");
  assert.equal(usptoSyncPlan({ dbPath: "/tmp/us.db", exists: false, freeBytes: 9e11 }).roomWarning, null);
});

test("the background build is detached, logged, and not waited on", () => {
  const spec = backgroundSyncSpec({ repo: "/srv/dev-instance/repo", dbPath: "/data/us.db", logFd: 7 });
  assert.equal(spec.command, process.execPath);
  assert.deepEqual(spec.args, [join("/srv/dev-instance/repo", "bin", "uspto-sync.mjs"), "--db", "/data/us.db"],
    "the index path is passed explicitly — the sync script's own default is not what the reader chose");
  assert.equal(spec.options.detached, true);
  assert.deepEqual(spec.options.stdio, ["ignore", 7, 7],
    "stdout and stderr both go to the log; a six-hour build writing into a closed terminal is lost progress");
});

test("the wizard still points at the same script the docs do", () => {
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  const spec = backgroundSyncSpec({ repo: "/r", dbPath: "/d.db", logFd: 1 });
  assert.match(spec.args[0], /[\\/]bin[\\/]uspto-sync\.mjs$/);
  // THE LINE THE READER IS SHOWN, not a mention in the wizard's comments: the build command is composed
  // for however this install is reached, so a package install is not handed a checkout-only script.
  const uspto = PROVIDERS.find((p) => (p.credentials ?? []).includes("USPTO_LOCAL_DB"));
  const build = (uspto?.warnings ?? []).find((l) => /^Build it with:/.test(l));
  assert.match(build ?? "", /clearotron sync\b/,
    "the manual instruction stays — declining the offer must leave the reader with the command");
  assert.doesNotMatch(build ?? "", /npm run/, "a package install has no npm scripts to run");
  const install = readFileSync(join(REPO, "INSTALL.md"), "utf8");
  assert.match(install, new RegExp(`${USPTO_ARCHIVE_GB} ?GB`),
    "INSTALL.md and the wizard quote the same download size");
});

// The half that spawns. Driven with the io and the spawn injected, because the branch that matters is
// the one where NOTHING must happen — and a spawn that only a terminal can reach is asserted nowhere.

const recorder = () => {
  const lines = [];
  const io = { ask: async () => "", say: (s) => lines.push(s), ok: (s) => lines.push(`OK ${s}`),
    info: (s) => lines.push(`. ${s}`), warn: (s) => lines.push(`! ${s}`), problem: (s) => lines.push(`X ${s}`) };
  return { io, lines, text: () => lines.join("\n") };
};
const fakeSpawn = (calls) => (command, args, options) => {
  calls.push({ command, args, options });
  return { pid: 4242, unref() { this.unrefed = true; } };
};
const ROOMY = async () => ({ bavail: 9e11, bsize: 1 });
// The arms below are about a reader who has the download key and answers the offer, so each is given one.
// Without a key there is no offer at all: the arm after them.
const KEYED = { apiKey: "a-download-key" };

test("pressing Enter at the offer starts NOTHING", async () => {
  const r = recorder();
  const calls = [];
  const out = await offerUsptoSync("/tmp/definitely-not-here/us.db",
    { ...r.io, ...KEYED, ask: async () => "" }, { spawn: fakeSpawn(calls), statfs: ROOMY });
  assert.equal(out.started, false);
  assert.equal(out.reason, "declined");
  assert.equal(calls.length, 0, "an empty answer must not spawn a 42 GB download");
  assert.match(r.text(), /Not started/);
  // — `clearotron sync --db`, and note the `--` is GONE on purpose: npm needed it to stop
  // eating the flags, the dispatcher forwards argv verbatim, so a `--` here would reach the target
  // as a literal argument. Seven documentation sites carried the same stale separator.
  assert.match(r.text(), /clearotron sync --db/, "…and the reader still leaves with the command");
});

test("'y' does not start it either — the affirmative is the whole gate", async () => {
  for (const answer of ["y", "Y", "sure", "ok", "\n"]) {
    const calls = [];
    const out = await offerUsptoSync("/tmp/definitely-not-here/us.db",
      { ...recorder().io, ...KEYED, ask: async () => answer }, { spawn: fakeSpawn(calls), statfs: ROOMY });
    assert.equal(out.started, false, `${JSON.stringify(answer)} must not start it`);
    assert.equal(calls.length, 0);
  }
});

test("an explicit yes spawns the build detached, and says where to watch it", async () => {
  const r = recorder();
  const calls = [];
  const dir = mkdtempSync(join(tmpdir(), "onboard-sync-"));
  try {
    const db = join(dir, "us.db");
    const out = await offerUsptoSync(db, { ...r.io, ...KEYED, ask: async () => "yes" },
      { spawn: fakeSpawn(calls), statfs: ROOMY });
    assert.equal(out.started, true);
    assert.equal(out.pid, 4242);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args.slice(1), ["--db", db]);
    assert.equal(calls[0].options.detached, true);
    assert.equal(out.logPath, join(dir, "uspto-sync.log"));
    assert.ok(existsSync(out.logPath), "the log is opened before the child writes to it, not after");
    assert.match(r.text(), /tail -f/, "the reader is told how to watch a six-hour job");
    assert.match(r.text(), /DISCLOSED as a deferred gap/, "…and what the engine does meanwhile");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a spawn that fails is reported, not swallowed into a false 'building…'", async () => {
  const r = recorder();
  const dir = mkdtempSync(join(tmpdir(), "onboard-sync-"));
  try {
    const out = await offerUsptoSync(join(dir, "us.db"), { ...r.io, ...KEYED, ask: async () => "yes" },
      { spawn: () => { throw new Error("ENOENT"); }, statfs: ROOMY });
    assert.equal(out.started, false);
    assert.equal(out.reason, "spawn-failed");
    assert.match(r.text(), /X could not start the build/);
    assert.match(r.text(), /Start it by hand/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an index that already exists is never rebuilt behind the reader's back", async () => {
  const dir = mkdtempSync(join(tmpdir(), "onboard-sync-"));
  try {
    const db = join(dir, "us.db");
    writeFileSync(db, "not really a database");
    const calls = [];
    const out = await offerUsptoSync(db, { ...recorder().io, ...KEYED, ask: async () => "yes" },
      { spawn: fakeSpawn(calls), statfs: ROOMY });
    assert.equal(out.started, false);
    assert.equal(calls.length, 0, "no prompt, no spawn — there is nothing to build");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a disk that cannot be measured still offers, and says the measurement failed", async () => {
  const r = recorder();
  await offerUsptoSync("/tmp/definitely-not-here/us.db",
    { ...r.io, ...KEYED, ask: async (q) => { r.lines.push(`? ${q}`); return ""; } },
    { spawn: () => { throw new Error("must not be reached"); },
      statfs: async () => { throw new Error("statfs unavailable"); } });
  assert.match(r.text(), /could not be measured/);
  assert.match(r.text(), /Start it now\?/, "the offer is still made — the sync script runs the real check");
});

test("with no download key the build is not offered: no question, no spawn, nothing more said", async () => {
  // The stranger walk of a beta: setup said the US index cannot be downloaded without USPTO_API_KEY, the key
  // was skipped, and the next screen offered the 41.5 GB build. A yes there started a build that stopped at
  // its first listing for want of the key, while the wizard said it was building.
  const r = recorder();
  const calls = [];
  const out = await offerUsptoSync("/tmp/definitely-not-here/us.db",
    { ...r.io, ask: async () => { throw new Error("the offer was made without a key"); } },
    { spawn: fakeSpawn(calls), statfs: ROOMY, env: {} });
  assert.deepEqual(out, { started: false, reason: "no download key" });
  assert.equal(calls.length, 0);
  assert.deepEqual(r.lines, [], "the key question already said how to build it later");
  // Control: a key the build would find in its own environment, though setup was not given one, keeps the offer.
  const asked = [];
  const kept = await offerUsptoSync("/tmp/definitely-not-here/us.db",
    { ...recorder().io, ask: async (q) => { asked.push(q); return ""; } },
    { spawn: fakeSpawn(calls), statfs: ROOMY, env: { USPTO_API_KEY: "found-in-the-environment" } });
  assert.equal(kept.reason, "declined");
  assert.match(asked.join(""), /Start it now\?/);
});

// ── — what `--check` says about a default is DERIVED from the getters, never quoted ─────────────
//
// removed `CLEAROTRON_REPORTS_DIR`'s default outright and moved `CLEAROTRON_WORK_DIR`'s off the
// integrator platform's folder. bin/onboard.mjs went on describing both of the OLD ones, and nothing
// went red — a quoted default has nothing to disagree with. So `npm run setup -- --check`, the one
// command whose whole job is to tell a reader what this machine is configured for, confidently named a
// pool default that no longer exists and put run directories under `$HOME/.openclaw`: the exact sentence
// was raised to delete. A first-time reader provisions those paths and then meets a refusal that
// contradicts what setup just told them.
//
// These arms hold the PRINTED TEXT against the getters themselves, so the two can only move together.

/** Run `fn` with the named vars set exactly as given (undefined = deleted), then put the env back. */
function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).flatMap((k) => [k].map((s) => [s, process.env[s]])));
  try {
    for (const [k, v] of Object.entries(vars)) {
      pinEnv(process.env, k, v);
    }
    return fn();
  } finally {
    for (const [s, v] of Object.entries(saved)) { if (v === undefined) delete process.env[s]; else process.env[s] = v; }
  }
}

test("--check prints the pool refusal and the workspace default the CONFIG produces, not a copy", (t) => {
  // `effective()` reads the repo .env as well as the environment, so a developer who has really
  // configured this checkout would take the "is set" branch and never reach the text under test.
  if (existsSync(join(CLI_ROOT, ".env"))) { t.skip(`a real ${join(CLI_ROOT, ".env")} is present — it would mask the unset branch`); return; }
  const home = mkdtempSync(join(tmpdir(), "onboard-827-"));
  try {
    // `run()` REPLACES the environment, so both variables are genuinely unset in the child.
    const r = run(["--check"], { HOME: home, USERPROFILE: home });
    assert.equal(r.code, 0, r.out);

    // ── the pool: no default, and the refusal names the variable ──────────────────────────────────
    // Taken from the getter here, so this expectation cannot be a second hand-written copy of it.
    const refusal = withEnv({ CLEAROTRON_REPORTS_DIR: undefined }, () => {
      try { config.poolRoot; return null; } catch (e) { return String(e.message); }
    });
    assert.ok(refusal,
      "config.poolRoot no longer refuses an unset pool. the premise has changed, not this test — "
      + "re-derive both arms against whatever the getter does now rather than deleting them.");
    assert.ok(r.out.includes(refusal),
      `--check must print the driver's OWN refusal, so the reader meets the same words here and on their\n`
      + `first run. Neither paraphrase it nor slice it.\n  want: ${refusal}\n  got:\n${r.out}`);

    // ── the workspace root: the getter's default, under the reader's OWN home ─────────────────────
    // Computed under the same HOME the child ran with — `home()` in driver.config.mjs resolves through
    // homedir(), which honours HOME on POSIX. Pinning the literal would just move the drift here.
    const wsDefault = withEnv(
      { HOME: home, USERPROFILE: home, OPENCLAW_HOME: undefined, CLEAROTRON_WORK_DIR: undefined },
      () => config.workspaceRoot);
    assert.ok(r.out.includes(wsDefault),
      `--check must name the workspace root the driver would really use (${wsDefault}), which is under\n`
      + `the reader's own home.\n  got:\n${r.out}`);
    assert.doesNotMatch(r.out, /\.openclaw/,
      "--check names the integrator platform's folder again — README says in bold the engine does not "
      + "require it, and #774 moved this default off it precisely so setup would stop saying so");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("bin/onboard.mjs asserts no data-plane default of its own", () => {
  // The CLAIM, not the string. The refusal legitimately NAMES /srv/trademark-archive as the danger the
  // removed default carried, and bin/example.mjs's guard list must keep naming it too — forbidding the
  // literal would fail against the correct implementation and invite the next reader to "fix" it by
  // deleting the derivation. What may not come back is a sentence stating it IS the default.
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  for (const claim of [
    /default is\s+\/srv\/trademark-archive/i,
    /defaults? to\s+\/srv\/trademark-archive/i,
    /default is\s+\$HOME\/\.openclaw/i,
    /defaults? to\s+\$HOME\/\.openclaw/i,
    /default is\s+~\/\.openclaw/i,
  ]) {
    assert.doesNotMatch(src, claim,
      `bin/onboard.mjs states a data-plane default in its own words. It has no way to notice when `
      + `driver.config.mjs moves, which is exactly how #827 happened — ask the getter instead `
      + `(see defaultWith()).`);
  }
  assert.match(src, /defaultWith\(/,
    "the derivation helper is gone — the printed text is quoting something again");
});

test("item 1: the hermetic PATH cannot resolve an ambient engine — the property, not the intent", () => {
  // The helper's PATH is hermetic so a developer's own signed-in engine cannot make this suite pass, and
  // "--check separates an ABSENCE from a MISCONFIGURATION" depends on it absolutely: it asserts what the
  // wizard says when there is NO engine on PATH. That test cannot detect its own premise being false —
  // it just fails, with a message about the wizard, on machines where the premise broke.
  //
  // It broke by pinning node with `dirname(process.execPath)`, which on a devcontainer, a Codex sandbox,
  // Claude Code on the web, or any npm-global prefix is also where `claude` lives. So the premise is
  // asserted here, directly, against the same PATH `run()` builds.
  const parts = [NODE_BIN, "/usr/bin", "/bin"];
  for (const engine of Object.values(ENGINE_BINARIES).map((e) => e.fallback)) {
    for (const dir of parts) {
      assert.ok(!existsSync(join(dir, engine)),
        `the hermetic PATH resolves \`${engine}\` at ${join(dir, engine)} — every absence test in this file `
        + `is now asserting against a machine that HAS an engine, and will fail for reasons that have `
        + `nothing to do with the wizard. Keep NODE_BIN a directory holding only a node symlink.`);
    }
  }
  assert.deepEqual(readdirSync(NODE_BIN), ["node"], "NODE_BIN grew an entry — it must hold node and nothing else");
});

// ── item 5 — the wizard can produce a working API-KEY install ──────────────────────────────────
//
// THE DEFECT, in the shape it shipped: `npm run setup` never asked subscription-or-API-key. The default
// mode is `subscription`, `anthropic-agent.mjs` deletes ANTHROPIC_API_KEY from the stage subprocess under
// any other mode, and so a reader who did the natural thing — export a key, run the wizard — got an
// engine probe against a signed-out CLI, a failure that named the binary, and no route to the lane they
// were paying for. `auth.mjs` already refused the reverse footgun, so only this direction was open.
//
// These arms hold the half a machine can hold offline: that the wizard and the resolver agree about
// WHICH TWO VARIABLES a billing lane is made of. Driving a real turn is the issue's evidence, not CI's.
test("every engine declares the two variables its billing lane is made of", () => {
  for (const [id, spec] of Object.entries(ENGINE_BINARIES)) {
    assert.ok(spec.authEnv, `${id} declares no authEnv — the wizard cannot ask a question it has no variable for`);
    assert.ok(spec.apiKeyEnv, `${id} declares no apiKeyEnv`);
    assert.ok(spec.subscriptionHow, `${id} does not say how its subscription is established — the wizard would offer a lane it cannot explain`);
  }
});

test("the engine table's key name is the one auth.mjs actually refuses on — driven, not compared", async () => {
  // THE TRAP THIS EXISTS FOR, and it is live: openai's key is CODEX_API_KEY, while `openai-agent.mjs`
  // deliberately strips OPENAI_API_KEY for a clean subscription bill. A wizard that adopted the obvious
  // name would write a .env whose api-key mode `auth.mjs` refuses — the same defect item 5 removes,
  // wearing the other engine, and a table compared against literals in this file would not see it.
  //
  // So the table is DRIVEN THROUGH the resolver rather than compared to it: set the declared mode with
  // no key and read which name comes back in the refusal. Change auth.mjs's key and this reddens.
  const { resolveAuthMode } = await import("../engine/auth.mjs");
  let checked = 0;
  for (const [id, spec] of Object.entries(ENGINE_BINARIES)) {
    // Detect "is this engine policied" on an EMPTY env, never on the api-key-without-key env below —
    // that one is built to throw, so asking it the question raises the exception instead of answering.
    if (resolveAuthMode({ engineName: id, env: {} }).mode === "unknown") continue;
    const bare = { [spec.authEnv]: "api-key" };
    checked += 1;
    assert.throws(() => resolveAuthMode({ engineName: id, env: bare }),
      new RegExp(spec.apiKeyEnv),
      `${id}: auth.mjs refuses api-key mode by a name other than the ${spec.apiKeyEnv} the wizard adopts`);
    // …and the positive, so this cannot pass by everything throwing.
    const good = resolveAuthMode({ engineName: id, env: { [spec.authEnv]: "api-key", [spec.apiKeyEnv]: "k" } });
    assert.equal(good.mode, "api-key", `${id}: the declared authEnv does not select api-key mode`);
    assert.equal(good.apiBilled, true, `${id}: api-key mode is not marked api-billed`);
    const sub = resolveAuthMode({ engineName: id, env: { [spec.apiKeyEnv]: "k" } });
    assert.equal(sub.mode, "subscription", `${id}: a key with no mode set must NOT silently select api billing`);
  }
  assert.ok(checked >= 2, `only ${checked} engine(s) exercised — both adapters declare auth modes, so this arm has gone blind`);
});

test("the wizard's register ladder and the preflight refusal print the SAME order", () => {
  // Item 11 point 5. KNOWN_REGISTER_PROVIDERS is what the run-door refusal lists, so a reader who hits
  // it is shown an order; if that disagrees with the menu they just used, one of the two is a second
  // opinion about which register to buy, and neither says which.
  assert.deepEqual(KNOWN_REGISTER_PROVIDERS, PROVIDERS.map((p) => p.id),
    "the refusal's ladder and the wizard's ladder have diverged");
});

// ── — `--check` NAMES THE MODE, and demo is a state rather than a list of absences ───────────
//
// The engine prerequisite is the one README calls "the prerequisite people miss", and what a reader met
// on a clean box was "install it for a real run" and "a real run will refuse" — both of which describe
// only what they do not have. `npm start` seeds an example report into the pool, so a reader with no
// credentials at all gets a portal with a finished clearance in it. Nothing said so.
//
// `run()` above is hermetic by construction — NODE_BIN + /usr/bin + /bin, deliberately NOT node's own
// directory, because on a devcontainer or an npm-global prefix that directory also holds `claude` and
// this arm would find an engine on the population INSTALL.md is written for.

test("--check names the MODE on a machine with no engine, and does not send the reader to probe nothing", () => {
  const home = mkdtempSync(join(tmpdir(), "onboard-mode-"));
  // Two machines with no engine program: one with Claude chosen, and one with no AI chosen, which says no
  // AI is chosen and nothing about any program (doctor-reads-only-the-ai-that-is-chosen.test.mjs).
  const chosen = run(["--check"], { ...CLAUDE_CHOSEN, HOME: home, USERPROFILE: home });
  const none = run(["--check"], { HOME: home, USERPROFILE: home });
  for (const r of [chosen, none]) {
    assert.equal(r.code, 0, r.out);

    assert.match(r.out, /MODE: demo/, `--check no longer names the mode:\n${r.out}`);
    assert.match(r.out, /MODE: demo — new searches are unavailable\. `[^`]*clearotron demo` shows the example report/,
      "the demo line stopped saying what a reader can still do, which is the half a reader is deciding on");
    assert.doesNotMatch(r.out, /everything works/, "the demo line still claims everything works");
    assert.match(r.out, /To leave demo: run `[^`]*clearotron install`/, "nothing tells the reader how to leave demo mode");
    assert.doesNotMatch(r.out, /add --probe-engine to spend one cheap turn/,
      "the engine-present advice is being printed on a box with no engine");

    // And the absence framing this issue was filed about is gone from the line that carried it.
    assert.doesNotMatch(r.out, /install it for a real run/,
      "the old absence framing is back — it now duplicates the MODE line, in worse words");
  }

  // Advice that cannot pay off is noise. With nothing to spawn, --probe-engine answers "there is no
  // usable binary to probe" — so offering it here spends a reader's round trip to be told what they
  // were just told. With no AI chosen there is no program to ask about at all, so nothing is said of one.
  assert.match(chosen.out, /nothing to probe in demo mode/, `demo mode is still advertising the probe:\n${chosen.out}`);
  assert.doesNotMatch(none.out, /nothing to probe in demo mode/, `a machine with no AI chosen was told about a program:\n${none.out}`);

  rmSync(home, { recursive: true, force: true });
});

// ── — THE CLOSING SCREEN, FIXED IN CODE AND PROTECTED BY NOTHING ──────────────────────────────
//
// made the wizard's successful-completion screen lead with `clearotron start` — the product —
// instead of `npm run example` and a raw `node driver/pipeline.mjs`. Measured at a06bbb67 by REVERTING
// that line rather than by reading the tests: this file stayed 41/0, and all six files that read
// bin/onboard.mjs as text stayed 132/0. The string appeared in no test in the repository.
//
// IT READS THE SOURCE, AND THAT IS A STATED LIMIT rather than a preference. The screen prints only
// after a successful interactive configuration, and the wizard refuses a non-terminal stdin
// (bin/onboard.mjs, `if (!input.isTTY)`) — so reaching it live needs a PTY plus scripted answers
// which buys a brittle arm and a flake in a suite that has already paid for one. What is asserted is
// the `say()` argument itself, not a copy of the string kept here.
//
// THE EXPECTATION IS DERIVED, NOT TYPED. The verb comes from the dispatcher's own table, so renaming
// `start` reds this arm too: the screen advertising a verb and the table defining it cannot drift apart
// silently, which is exactly the complaint made about hardcoded tables.

const closingScreen = () => {
  const src = readFileSync(ONBOARD, "utf8");
  // RE-POINTED, NOT DELETED. The heading was "Three commands from here" until the
  // owner's point 10 cut the screen to one command with what to expect — three equally-weighted options
  // is the decision handed back to a reader who has just answered a page of questions. The arms below
  // are unchanged in what they assert, because what they assert did not change: the FIRST command
  // offered must still be the product. This anchor moving is exactly the case the assertion beneath it
  // was written to catch, and it caught it.
  const i = src.indexOf("Start here:");
  assert.ok(i > 0,
    "the closing screen's heading is gone from bin/onboard.mjs, so every assertion below is aimed at "
    + "nothing. Re-point this arm at the new heading rather than deleting it.");
  const rest = src.slice(i);
  const end = rest.indexOf("} catch");
  return rest.slice(0, end > 0 ? end : 1500);
};

/**
 * Every `say(…)` string in the closing block, in the order the wizard prints them.
 *
 * BOTH QUOTE FORMS, and `${invocationPrefix}` stripped. The screen used to hold plain
 * double-quoted literals; the commands now interpolate the invocation prefix, because a reader who
 * typed a bare `clearotron` must be told `clearotron start` and a reader who came via npx must be told
 * `npx clearotron start` — one rule, resolved at print time.
 *
 * Matching only `say("…")` made this extractor return NOTHING the moment those three lines became
 * template literals, and an empty corpus makes every assertion below vacuous. The `nonEmpty()` wrapper
 * caught exactly that and refused to pass — which is why this comment exists rather than a silent green.
 *
 * The prefix is stripped rather than matched because these arms assert WHICH command leads the screen,
 * not how the reader invoked us. `npx ` and `` are both correct answers to the second question.
 */
const advertised = (block) =>
  [...block.matchAll(/say\(\s*(?:"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`)\s*\)/g)]
    .map((m) => (m[1] ?? m[2] ?? "")
      .replace(/\$\{\s*invocationPrefix\(\)\s*\}/g, "")
      .replace(/\\n/g, " ").trim())
    .filter(Boolean);

const commandsOffered = (block) =>
  advertised(block).filter((l) => /^(clearotron|npm|node)\s/.test(l));

test("the wizard's closing screen leads with the PRODUCT's own start verb", () => {
  const lines = nonEmpty(advertised(closingScreen()), "say() literals in the wizard's closing screen");
  assert.ok(Object.hasOwn(VERBS, "start"),
    "the dispatcher's `start` verb was renamed or removed, so this arm asserts a command nobody can "
    + "type. The screen and this expectation move together or the advice goes stale silently.");

  const commands = nonEmpty(commandsOffered(closingScreen()), "commands advertised by the closing screen");
  assert.equal(commands[0], "clearotron start",
    "the FIRST thing offered after a successful configuration is not the product. the whole "
    + "observation was that a reader who has just finished configuring this gets pointed at the two "
    + `commands that are not it. Advertised: ${JSON.stringify(commands.slice(0, 3))}; all lines: `
    + `${JSON.stringify(lines.slice(0, 4))}`);
});

test("the pre-#1719 advice cannot come back as the closing screen's first command", () => {
  // The plant this is written against: reverting the closing screen's FIRST advertised command — the
  // `say("    clearotron start")` under bin/onboard.mjs's  comment — to `npm run example` must red.
  //
  // — CITED BY SYMBOL RATHER THAN BY LINE, because the line moved. This carried a line number into
  // bin/onboard.mjs, and that number went stale the moment the install surface above it grew — reddening
  // the citation gate for a reason with nothing to do with this arm. CONTRIBUTING's rule is exactly this:
  // cite the symbol, not the line. A number survives no move; the command it names survives every one.
  //
  // (The dead number is deliberately not repeated here. Writing it even to explain it would leave a
  // citation the gate reads as live — which is what happened on the first attempt at this comment.)
  // Stated separately because the arm above could be satisfied by a screen that offers the product
  // somewhere further down, which is not what the issue is about.
  const commands = nonEmpty(commandsOffered(closingScreen()), "commands advertised by the closing screen");
  assert.notEqual(commands[0], "npm run example",
    "the closing screen leads with `npm run example` again. From an INSTALLED package there is no "
    + "package.json and no scripts block, so that advice is not merely misordered out there — it is "
    + "unrunnable.");
  assert.doesNotMatch(commands[0], /^node\s+driver\//,
    "the closing screen leads with a raw driver invocation — the other command #1719 moved off the top");
});

// ── — THE WIZARD BOOTSTRAPS THE ENGINE INSTEAD OF STOPPING AT A SENTENCE ──────────────────────
//
// The install command lives in ENGINE_BINARIES, not in the wizard, for the same reason `authEnv` does:
// that table is what the wizard and the run-door preflight both read, and an engine described in two
// places drifts into two answers. These arms assert the table's shape and the wizard's use of it; the
// interactive flow itself is not driven here — it needs a TTY, and the file refuses without one.
test("every engine in the table carries an install command, and it is one a reader can read", () => {
  const ids = Object.keys(ENGINE_BINARIES);
  assert.ok(ids.length >= 2, "fixture precondition: this repo ships two adapters, and both are offered");
  for (const id of ids) {
    const eng = ENGINE_BINARIES[id];
    assert.equal(typeof eng.install, "string",
      `${id} has no install command, so the wizard can only tell someone to go and find one`);
    assert.ok(eng.install.trim().length > 0, `${id}'s install command is empty`);
    // NO PIPED REMOTE SCRIPT. A command this product runs on someone's box has to be one they can read
    // in full before answering; `curl … | bash` is exactly the shape that cannot be.
    assert.doesNotMatch(eng.install, /\|\s*(ba)?sh\b/,
      `${id}'s install command pipes a remote script into a shell — the wizard shows the command and `
      + "runs it as the user, so it must be readable before it runs");
    assert.doesNotMatch(eng.install, /[;&]{1,2}|`|\$\(/,
      `${id}'s install command carries shell metacharacters, and the wizard spawns it WITHOUT a shell — `
      + "it would be passed to the binary as literal arguments");
    // It is spawned as argv, so the first word has to be the program.
    const [cmd] = eng.install.split(" ");
    assert.match(cmd, /^[a-z][a-z0-9-]*$/, `${id}'s install command does not start with a plain program name`);
  }
});

// THE OFFER SAYS WHAT THE INSTALL TAKES AND HOW TO TAKE IT BACK. It showed the licence, the folder and
// the command, and asked, so a reader agreed to a download of a few hundred megabytes without being told
// its size or that removing it is deleting one folder.
test("each engine's install offer states its measured size and how to remove it", () => {
  const withPackage = Object.entries(ENGINE_BINARIES).filter(([, e]) => e.package);
  assert.ok(withPackage.length >= 2, "fixture precondition: both engines carry a package setup can install");
  for (const [id, eng] of withPackage) {
    // AND THE FIGURES THEMSELVES, because the two assertions below now DERIVE from the table and so can
    // no longer catch a wrong number in it. The anthropic figure is pinned beside its floor, where the
    // obligation to re-measure lives; this keeps the other one pinned, which the derivation would
    // otherwise have quietly dropped.
    if (eng === ENGINE_BINARIES["openai-agent"])
      assert.equal(eng.installMB, 436, "the openai install size moved; re-measure it and say so here");   // 0.166.0, measured 2026-11-05
    assert.ok(Number.isInteger(eng.installMB) && eng.installMB > 0,
      `${id} carries no measured install size beside its package, so the offer cannot say what it takes`);
  }
  // The measured figures, in the words the offer prints.
  // DERIVED FROM THE TABLE, NOT REPEATED. This asserted the number as a literal, so raising the engine
  // floor — which obliges a re-measured install size — reds an arm about the wizard's wording for a
  // reason that has nothing to do with wording. The shape is what this arm is for; the figure belongs to
  // the engine table, and the arm above it already holds that the table carries one.
  assert.equal(installSizeLine(ENGINE_BINARIES["anthropic-agent"]),
    `It takes about ${ENGINE_BINARIES["anthropic-agent"].installMB} MB. To remove it, delete that folder. npm also keeps a copy of the download in its cache, \`~/.npm/_cacache\`; \`npm cache clean --force\` empties it.`);
  assert.equal(installSizeLine(ENGINE_BINARIES["openai-agent"]),
    `It takes about ${ENGINE_BINARIES["openai-agent"].installMB} MB. To remove it, delete that folder. npm also keeps a copy of the download in its cache, \`~/.npm/_cacache\`; \`npm cache clean --force\` empties it.`);
});

test("the size line is said after the folder is named and before the question, whose default stays No", () => {
  // Source-shape, for the reason the next arm gives: the offer only runs behind a terminal.
  const src = readFileSync(join(REPO, "bin/onboard.mjs"), "utf8");
  const folder = src.indexOf("say(`    It goes into ${dir}");
  const size = src.indexOf("say(`    ${installSizeLine(eng)}`)");
  const ask = src.indexOf("await confirm(`Run \\`${engineInstallCommand(eng, dir)}\\` now?`");
  assert.notEqual(folder, -1, "anchor missing: the line naming the engines folder");
  assert.notEqual(ask, -1, "anchor missing: the install question");
  assert.ok(size > folder && size < ask,
    "the size and removal line must follow the folder line (\"delete that folder\" points at it) and come before the question");
  assert.match(src.slice(ask, ask + 120), /now\?`, false\)/, "the install question must still default to No");
});

test("the wizard offers the install, and does NOT take the installer's exit code as proof", () => {
  // A SOURCE-SHAPE ARM over the interactive branch, and it says so: the flow needs a TTY, so what can
  // be asserted here is that the wiring exists and that the two rules the issue is explicit about are
  // in it — the command comes from the table, and success is decided by resolution and then a turn.
  const src = readFileSync(join(REPO, "bin/onboard.mjs"), "utf8");

  assert.match(src, /confirm\([^)]*engineInstallCommand\(eng, dir\)/,
    "the wizard never offers to run the install command, so a reader with no engine still ends at a "
    + "sentence — the gap #1720 measured");
  // The command shown and the argv spawned are made from the same parts for the same folder; that the
  // shown command parses back to that argv is driven in the last-resort test file.
  // npm is started through npmInvocation, which on Windows runs npm-cli.js through Node rather than
  // npm.cmd through a shell; the argv is still the parts the reader was shown.
  assert.match(src, /npmInvocation\(engineInstallArgs\(eng, dir\)\);\s*const r = spawnSync\(npm\.command, npm\.args, \{ stdio: "inherit" \}\)/,
    "the install is not spawned as argv from the parts the reader was shown — a shell here would make the table's contents shell input");

  // The rule, asserted as an ORDER: the binary is re-resolved AFTER the spawn, and the probe still
  // gates what gets written. A wizard that wrote an engine on a zero exit code would be claiming a
  // working engine from a package manager's opinion.
  const spawnAt = src.search(/npmInvocation\(engineInstallArgs\(eng, dir\)\)/);
  assert.ok(spawnAt > 0, "no install spawn to reason about — this arm has lost its subject");
  // WITHIN THE INSTALL BLOCK, not "anywhere after it". Searching the rest of the file finds the
  // give-me-a-path branch's own resolve and passes with the re-resolve deleted — planted exactly that
  // and this arm went green, so the window is bounded to the block that follows the spawn.
  const afterSpawn = src.slice(spawnAt, spawnAt + 900);
  assert.match(afterSpawn, /bin = resolveEngineBin\(/,
    "nothing re-resolves the binary inside the install block, so the wizard cannot tell an install "
    + "that landed on PATH from one that did not — and the only thing left to believe is the exit code");
  assert.match(src.slice(spawnAt, spawnAt + 1200), /exit code is not what settles this|not the answer/i,
    "the exit-code rule is not stated where the exit code is read, which is where the next reader "
    + "will be tempted to trust it");

  // And the sign-in hand-off, which is the half nobody here can perform for the user.
  assert.match(src, /eng\.signIn/,
    "the probe failure path does not name the engine's own sign-in command, so a signed-out CLI ends "
    + "at a description of the problem rather than the one step that fixes it");
});

// ── — the synopsis is DERIVED, and this is what makes that true ────────────────
test("--help prints every command the header documents", async () => {
  // The block used to be a hand-counted slice, `slice(1, 7)`, whose own comment said it had been
  // "widened by one when --probe-engine was added". It had not been: the slice ended at line 7 and that
  // flag sits on line 8, so `--help` never mentioned the ONE credential proof this tool already had.
  // Nothing asserted it, so nothing said so — for as long as the flag has existed.
  // One reader for every verb that prints a synopsis; it moved to shared/.
  const { usageBlock } = await import("../../shared/usage-block.mjs");
  const src = readFileSync(ONBOARD, "utf8");
  const block = usageBlock(src);

  // Every documented invocation in the header must survive into what a reader is shown.
  const documented = src.split("\n")
    .slice(0, 40)
    .filter((l) => /^\/\/\s{2,}npx clearotron/.test(l))
    .map((l) => l.replace(/^\/\/\s+/, "").trim());
  assert.ok(documented.length >= 3, `only ${documented.length} documented commands found — the header shape moved`);
  for (const cmd of documented) {
    assert.ok(block.includes(cmd),
      `\`${cmd}\` is documented in the header and does NOT reach --help. That is the exact defect this `
      + "arm exists for: a flag nobody can discover is a flag nobody uses, and the truncation is silent.");
  }
  // And it must STOP: the synopsis is not the design-rules essay that follows it.
  assert.ok(!block.includes("DESIGN RULES"),
    "the block ran past the synopsis into the file's design notes — a reader asking for usage got an essay");
});

// ── — THE FRESHNESS CHECK STAYS HONEST ─────────────────────────────────────────
//
// The arms above declare this suite's checkout pinned so their verdicts stop depending on how busy the
// merge queue was. That is only safe if the declaration has to be ASKED FOR and the check still fails a
// real deployment without it. Both halves are here, because the half that matters is the second: a fix
// that bought green by blinding the check would delete the guard was raised for.
test("a deployment behind its upstream still FAILS — the pinned answer must be asked for", () => {
  const behind = deploymentCurrency({ run: (args) => {
    const a = args.join(" ");
    if (a.startsWith("rev-parse --is-inside-work-tree")) return { status: 0, stdout: "true\n", stderr: "" };
    if (a.includes("@{u}") && a.includes("abbrev-ref")) return { status: 0, stdout: "origin/main\n", stderr: "" };
    if (a.startsWith("rev-list --count")) return { status: 0, stdout: "3\n", stderr: "" };
    return { status: 1, stdout: "", stderr: "" };
  }, env: {} });
  assert.equal(behind.state, "behind", "without the declaration, a checkout behind its upstream is behind");
  assert.equal(behind.behind, 3, "and it still carries the count, which is what the operator acts on");

  // Asked for, and only then.
  const pinned = deploymentCurrency({ env: { CLEAROTRON_DOCTOR_ASSUME_PINNED: "1" } });
  assert.equal(pinned.state, "pinned");
  assert.match(pinned.detail, /currency is not a question here/);

  // An empty or whitespace value is NOT a declaration. A variable that is present-but-blank is the
  // shape that turns an env read into a silent yes elsewhere in this tree, and it is refused here.
  for (const v of ["", "   ", "\t"])
    assert.notEqual(deploymentCurrency({ env: { CLEAROTRON_DOCTOR_ASSUME_PINNED: v } }).state, "pinned",
      `a blank value must not declare a checkout pinned (got it for ${JSON.stringify(v)})`);
});

// THE CONDITION THAT WAS ACTUALLY REDDING, DRIVEN — not a declaration honoured in the abstract.
//
// The arm above proves `pinned` is returned when asked for, but it passes NO `run`, so it never builds
// an overtaken checkout. That is an arm that cannot fail for the reason it exists: move the pinned
// branch below the behind computation and it keeps passing while CI reds exactly as before. The gap was
// found by re-reading the third criterion against the diff instead of against the
// intention behind it.
//
// So: ONE fake git, three commits behind — the precise state a queued job reaches when main moves under
// it — and TWO outcomes separated only by the declaration.
test("the overtaken checkout stops redding, and ONLY the declaration changes the answer", () => {
  // Three behind, the way `actions/checkout` leaves a workspace that queued while main moved.
  const overtaken = (args) => {
    const a = args.join(" ");
    if (a.startsWith("rev-parse --is-inside-work-tree")) return { status: 0, stdout: "true\n", stderr: "" };
    if (a.includes("@{u}") && a.includes("abbrev-ref")) return { status: 0, stdout: "origin/main\n", stderr: "" };
    if (a.startsWith("rev-list --count")) return { status: 0, stdout: "3\n", stderr: "" };
    return { status: 1, stdout: "", stderr: "" };
  };

  // THE CONTROL, and it must red: this is the state that failed eight --check arms at once.
  const red = deploymentCurrency({ run: overtaken, env: {} });
  assert.equal(red.state, "behind", "the fixture must BUILD the condition, or the pass below is vacuous");
  assert.equal(red.behind, 3);

  // THE SAME CONDITION, declared. Nothing else differs — same fake git, same counts, same call.
  const green = deploymentCurrency({ run: overtaken, env: { CLEAROTRON_DOCTOR_ASSUME_PINNED: "1" } });
  assert.equal(green.state, "pinned",
    "the declaration must reach the case that was redding, not merely be honoured on a checkout that "
    + "was never behind — that is the difference between this arm and the one above it");
  assert.equal(green.behind, undefined, "a pinned answer reports no count, because it computed none");

  // And it must not have ASKED git anything, which is what makes it safe on a workspace whose upstream
  // is moving underneath it. A pinned answer that still shells out is one race away from the old bug.
  let asked = 0;
  deploymentCurrency({ run: (a) => { asked += 1; return overtaken(a); },
    env: { CLEAROTRON_DOCTOR_ASSUME_PINNED: "1" } });
  assert.equal(asked, 0, "the pinned branch consulted git — it is below the behind computation, not above it");
});

test("the pinned answer is SAID in the output, not applied silently", () => {
  const r = run(["--check"]);
  assert.match(r.out, /pinned checkout \(CLEAROTRON_DOCTOR_ASSUME_PINNED\)/,
    "a doctor that quietly answers a question it was handed is the shape this surface exists to refuse — "
    + "the reader must see the assumption, not infer it from a silence");
  assert.doesNotMatch(r.out, /commit\(s\) behind/,
    "and it must not also print the count it was told not to compute");
});

// ── 2175 F16/F17/F19 · THE PROMPT SURFACE ───────────────────────────────────────────────────────────
//
// Owner, having completed setup by pressing Enter through it: "I just kept pressing enter ... We need
// consistent install guidance and MUCH SIMPLER prose for what each means and defaults. Same text
// wrapping issues throughout — I can't tell if I should be reading something somewhere or not."

test("explanatory prose wraps INSIDE its width, at every width a terminal might be", () => {
  const text = "When a run finishes, whoever ordered it gets a notification. This is the web address "
    + "the link in it points to. No default — it is your public hostname, and only you know it.";
  // A CLASS, NOT ONE MEMBER. The defect was that prose was broken at ONE width and handed to terminals
  // of every other width, so an arm pinned to a single width would reproduce the original mistake.
  for (const width of [30, 46, 58, 72, 94]) {
    const lines = wrapProse(text, width);
    assert.ok(lines.length > 0, `width ${width} produced nothing`);
    for (const l of lines)
      assert.ok(l.length <= width,
        `width ${width}: "${l}" is ${l.length} — a line over its width is what wrapped to column 0 and `
        + "lost the indent that was carrying the structure");
    assert.equal(lines.join(" ").split(/\s+/).join(" "), text.split(/\s+/).join(" "),
      `width ${width}: wrapping must not drop or duplicate a word`);
  }
});

test("the width is clamped, so neither a huge window nor a tiny one breaks the measure", () => {
  assert.ok(proseWidth(400) <= 96, "a very wide window must not produce an unreadable measure");
  assert.ok(proseWidth(20) >= 38, "a very narrow one must degrade rather than break every word");
  assert.equal(proseWidth(undefined), proseWidth(80), "an unknown column count falls back to 80");
});

test("every credential the wizard asks for names a URL a reader can open", () => {
  const URL_RE = /https?:\/\/[^\s)]+/;
  // THE REGISTERS, through their signup arrays. Signa is the one the product RECOMMENDS and it said
  // "the vendor's site" without naming it, which is the finding.
  const withSignup = PROVIDERS.filter((p) => p.signup?.length);
  assert.ok(withSignup.length >= 2, `only ${withSignup.length} provider(s) carry a signup array — this scan would be free`);
  // A KEY THAT COMES THROUGH A SALES AGREEMENT HAS NO SIGNUP PAGE. Corsearch and Clarivate say exactly that, in the
  // approved words (2026-11-18), and inventing an address for them would send the reader somewhere that issues nothing.
  const throughAgreement = (p) => /^The key arrives through your \w+ sales agreement, not a signup form\.$/.test(p.signup.join(" "));
  for (const p of withSignup.filter((x) => !throughAgreement(x)))
    assert.match(p.signup.join(" "), URL_RE,
      `${p.id}'s signup steps name no URL. "The vendor's site" is not an address, and the reader being `
      + "asked for a key is the one person who cannot be sent to a search engine");

  // THE SEARCH CREDENTIALS, through the driver's own tables — the same rows the wizard prints from, so
  // this cannot pass while the wizard shows something else.
  const adapters = [...Object.values(RESEARCH_PROVIDERS), ...Object.values(SERP_PROVIDERS)];
  assert.ok(adapters.length >= 2, `only ${adapters.length} adapter(s) found — this scan would be free`);
  for (const a of adapters) {
    assert.ok(a.obtain, `${a.credEnv} has no "where to get one" line at all`);
    assert.match(a.obtain, URL_RE,
      `${a.credEnv} names a domain but no URL. A click-path through somebody else's UI is an assertion `
      + "about a site we do not control, and it goes stale with no way to notice");
  }
});

test("no prompt offers to add something 'later', because nothing chases it", () => {
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  assert.doesNotMatch(src, /Enter to add it later/,
    "'later' reads as a deferral the product will chase; nothing does. The bracket says [Enter to skip] "
    + "and the consequence is stated where the reader is standing");
});

test("every prompt in the setup sequence states what Enter does", () => {
  // THE FINDING WAS THE CLASS, NOT ANY ONE PROMPT. Four consecutive prompts, each defensible alone,
  // taught the reader that the amount of prose bears no relation to how much the answer matters — so
  // the rational move was to stop reading, which is what happened. An arm pinned to the one prompt he
  // named would let the next one drift the same way.
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  const headings = [
    "Where this install keeps its data",
    "The link in delivery notifications",
    "Optional: the public connector address",
    "Where this install keeps its own configuration",
  ];
  const lines = src.split("\n");
  for (const h of headings) {
    const at = lines.findIndex((l) => l.includes(h));
    assert.ok(at >= 0, `the prompt "${h}" is gone — if it was renamed, rename it here too`);
    // The consequence must arrive with the question, not a paragraph away: a reader deciding whether to
    // press Enter is looking at the prompt, not scrolling back.
    // The window runs from the heading to the prompt call it belongs to — the text the reader actually
    // has in front of them — rather than a fixed line count, which counts comments the reader never sees
    // and was why the first version of this arm failed on a tree that satisfies the criterion.
    const end = lines.findIndex((l, i) => i > at && /await askValue\(/.test(l));
    assert.ok(end > at, `no askValue follows "${h}" — the heading is not a prompt any more`);
    const window = lines.slice(at, end + 1).filter((l) => !/^\s*\/\//.test(l)).join(" ");
    assert.match(window, /Enter accepts|Skip it|Enter to skip/,
      `"${h}" never says what pressing Enter does. A prompt that offers a default and does not say what `
      + "accepting it means is asking the reader to make a decision without telling them they made one");
  }
});

test("setup says it finished, and says what state it left the box in", () => {
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  assert.match(src, /Setup finished\./,
    "the wizard handed the reader a next command and never said it had finished — a reader who has "
    + "skipped answers, which the header invites, cannot otherwise tell what they ended up with");
  assert.match(src, /What this install has now:/, "and the state has to be stated, not implied by silence");

  // EVERY SKIPPABLE ANSWER APPEARS. A summary that lists only what was SET tells a reader nothing about
  // what they skipped, which is the half they cannot reconstruct.
  for (const k of ["CLEAROTRON_DATABASE", "PERPLEXITY_API_KEY", "CLEAROTRON_REPORTS_DIR",
                   "CLEAROTRON_CUSTOMERS_DIR", "CLEAROTRON_REPORTS_URL", "CLEAROTRON_CLIENT_MCP_URL"]) {
    const at = src.indexOf("What this install has now:");
    assert.ok(src.slice(at, at + 1600).includes(k),
      `${k} is skippable and does not appear in the closing summary — the answers a reader skipped are `
      + "exactly the ones they cannot reconstruct");
  }
});

test("setup keeps the keys it does not manage, so start's secrets survive an install", () => {
  // THE SEQUENCE THAT BROKE IT: start writes its secrets, then install runs. The wizard composed the
  // file from its own answers and renamed over the target, so start's three values were gone; the next
  // start re-minted PORTAL_SECRET to a different value and signed every logged-in user out with no
  // error anywhere. A .env.bak was taken, which is not the same as not losing them: a backup is a thing
  // a reader has to know to look for, and the failure gives them no reason to look.
  const existing = {
    PORTAL_SECRET: "from-start-do-not-lose",
    PORTAL_LOCAL_USER: "someone@localhost",
    TRADEMARK_MCP_TOKEN_SECRET: "also-from-start",
    CLEAROTRON_DATABASE: "an-old-answer",
  };
  const candidate = { CLEAROTRON_DATABASE: "signa", SIGNA_API_KEY: "k" };
  const body = composeEnvBody(candidate, existing);
  const parsed = Object.fromEntries(body.split("\n")
    .filter((l) => l && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

  // EVERY key start writes, not one of them: an arm that checked PORTAL_SECRET alone would pass a fix
  // that carried one value and dropped the other two, which is the shape of the original defect.
  for (const k of ["PORTAL_SECRET", "PORTAL_LOCAL_USER", "TRADEMARK_MCP_TOKEN_SECRET"])
    assert.equal(parsed[k], existing[k], `${k} did not survive — this is the sign-everyone-out defect`);

  assert.equal(parsed.CLEAROTRON_DATABASE, "signa",
    "and setup's own answer must win over the file: the reader just typed it, so this run is the newer "
    + "statement of it");
  assert.equal(parsed.SIGNA_API_KEY, "k", "a key setup collected is written");
});

test("a first install writes no carry section and needs no existing file", () => {
  const body = composeEnvBody({ CLEAROTRON_DATABASE: "free-tier" }, {});
  assert.doesNotMatch(body, /Kept from the existing file/,
    "a fresh box has nothing to carry, and a header explaining a section that is not there is noise");
  assert.match(body, /CLEAROTRON_DATABASE=free-tier/);
});

// ── 2191 F25 · THE STORE THE WIZARD WROTE COULD NOT BE IDENTIFIED ───────────────────────────────────
//
// Setup pointed CLEAROTRON_INSTRUCTIONS_DIR at `<cfg>/skills` and created it empty. `clearotron start`
// then makes `<cfg>` a git repository for saved searches, so the doctrine store sits inside a checkout
// that tracks no file under it — which the run preflight classifies as `blocked`. Every run on every
// install where the wizard had been run carried "doctrine store COULD NOT BE IDENTIFIED".
//
// Driven through the PRODUCT'S OWN classifier, not a re-description of it: the question is what a run
// would decide, and a second copy of that rule here could agree with itself while disagreeing with the
// door.

test("the shape setup used to write is genuinely blocked — the hazard is real, not assumed", () => {
  const dir = mkdtempSync(join(tmpdir(), "f25-arm-"));
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  writeFileSync(join(dir, "README.md"), "x\n");
  execFileSync("git", ["-C", dir, "add", "README.md"]);
  execFileSync("git", ["-C", dir, "-c", "user.email=a@b", "-c", "user.name=t", "commit", "-qm", "init"]);
  mkdirSync(join(dir, "skills"), { recursive: true });   // exactly what setup created: empty, untracked
  try {
    const r = preflightSkillsStore({ CLEAROTRON_INSTRUCTIONS_DIR: join(dir, "skills") });
    assert.equal(r.result.outcome, "blocked",
      "if this ever passes, the classifier changed and this whole finding needs re-measuring rather than "
      + "the fix quietly becoming unnecessary");
    assert.match(r.line, /COULD NOT BE IDENTIFIED/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("unset is the supported mode and it passes, which is why setup no longer writes it", () => {
  assert.equal(preflightSkillsStore({}).result.outcome, "pass",
    "leaving it unset must be a pass, or removing it from the wizard trades one blocked run for another");
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  assert.doesNotMatch(src, /candidate\["CLEAROTRON_INSTRUCTIONS_DIR"\]\s*=/,
    "setup must not write a doctrine store it has just made unidentifiable");
  // AND THE READER IS TOLD, because silence here means files they drop in later are ignored with no
  // sign — which would be this defect traded for a quieter one.
  assert.match(src, /CLEAROTRON_INSTRUCTIONS_DIR stays unset/,
    "the closing note must say the name is unset and what to do when they do want an overlay");
  assert.match(src, /A run cannot identify an uncommitted folder/, "including that an uncommitted store is the state that cannot be identified");
});

// ── THE COPY INSTALLED WITH CLEAROTRON, WHERE A READER MEETS IT ──────────────────────────────────────
//
// The resolver's own arms are in an-engine-program-installed-with-clearotron-is-the-last-resort.test.mjs.
// These hold the two surfaces a reader sees that copy on: `--check` names it or refuses its placeholder,
// and the wizard names it by path where it tells the reader what to run, and never writes its path down.

/** An npm install of the Claude package in a fresh directory, whose program is `content`. */
function plantInstalledCopy(content, version = "9.9.9") {
  const spec = ENGINE_BINARIES["anthropic-agent"];
  const root = mkdtempSync(join(tmpdir(), "onboard-installed-"));
  const dir = join(root, "node_modules", ...spec.package.split("/"));
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(join(dir, "package.json"),
    JSON.stringify({ name: spec.package, version, bin: { [spec.fallback]: "bin/claude.exe" } }));
  const program = join(dir, "bin", "claude.exe");
  writeFileSync(program, content, { mode: 0o755 });
  return { root, program };
}

test("--check names the copy Clearotron installed and its version, and offers no vendor install", {
  skip: process.platform === "win32" && "a `#!/bin/sh` stand-in: --check makes a real turn on the installed copy, whose name is `claude.exe`, and Windows starts only a real executable by that name",
}, () => {
  const { install } = ENGINE_BINARIES["anthropic-agent"];
  // A copy that answers the turn --check makes every time: the offline stand-in, behind the installed copy's name.
  const { root, program } = plantInstalledCopy(`#!/bin/sh\nexec "${process.execPath}" "${MOCK_CLAUDE}" "$@"\n`);
  try {
    const r = run(["--check"], { ...CLAUDE_CHOSEN, CLEAROTRON_ENGINES_DIR: root });
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`${program} — the copy Clearotron installed, version 9.9.9`), r.out);
    // The install is offered by setup, and --check sends a reader with no copy there. The npm command
    // itself is said only by setup's own offer, so --check prints it in neither case.
    const offersInstall = /To leave demo: run `[^`]*clearotron install`\. It offers to install/;
    assert.doesNotMatch(r.out, offersInstall, `a copy was found and the reader was still told to install one:\n${r.out}`);
    assert.ok(!r.out.includes(install), `a copy was found and the reader was still told to install one:\n${r.out}`);
    // THE CONTROL, so the assertion above can fail: with nothing installed, --check says so, and it
    // does send the reader to setup's install.
    const none = run(["--check"], CLAUDE_CHOSEN);
    assert.match(none.out, /Clearotron has not installed one/, none.out);
    assert.match(none.out, offersInstall,
      `the control never offers the install, so its absence above proves nothing:\n${none.out}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("--check refuses the placeholder the Claude package leaves when its install step did not run", () => {
  // The package ships a shell script with no `#!` as its program and replaces it in its install step, so
  // `npm install --ignore-scripts` leaves a file that passes an execute-bit check and fails every stage.
  const { root, program } = plantInstalledCopy('echo "Error: the native binary is not installed." >&2\nexit 1\n');
  try {
    const r = run(["--check"], { ...CLAUDE_CHOSEN, CLEAROTRON_ENGINES_DIR: root });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`${program} is the placeholder`), r.out);
    assert.match(r.out, /Reinstall without --ignore-scripts/, r.out);
    assert.ok(!r.out.includes("the copy Clearotron installed, version"),
      `the placeholder was reported as a usable copy:\n${r.out}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the wizard names the installed copy by path where it tells the reader what to run, and only that copy", () => {
  // The package links only `clearotron` onto PATH, so for the installed copy the bare program word is a
  // command the reader's shell cannot find. Driven over the engine table's own sentences, never a copy.
  const path = "/opt/app/node_modules/pkg/bin/program";
  const spaced = "/opt/my app/node_modules/pkg/bin/program";
  for (const [id, eng] of Object.entries(ENGINE_BINARIES)) {
    const bare = new RegExp(`(^|\`)${eng.fallback}(?=[\\s\`]|$)`);
    let named = 0;
    for (const text of [eng.subscriptionHow, eng.signIn, eng.headless?.cmd].filter((t) => typeof t === "string")) {
      for (const source of ["path", "explicit"]) {
        assert.equal(namingProgram(text, eng, { source, path }), text,
          `${id}: a copy found by ${source} is reachable as named, so "${text}" must not change`);
      }
      if (!bare.test(text)) continue;
      named++;
      const out = namingProgram(text, eng, { source: "installed", path });
      assert.ok(out.includes(path), `${id}: "${text}" does not name the installed copy: "${out}"`);
      assert.doesNotMatch(out, bare, `${id}: "${out}" still tells the reader to run a bare \`${eng.fallback}\``);
      assert.ok(namingProgram(text, eng, { source: "installed", path: spaced }).includes(`"${spaced}"`),
        `${id}: a path with a space is not quoted, so the command cannot be pasted`);
    }
    assert.ok(named > 0, `none of ${id}'s sign-in sentences names its program, so this arm checks nothing for it`);
  }
});

test("setup writes the installed copy as the engine's default word, which replaces an older path and still finds the copy", () => {
  // Written as its path, the installed copy would become the explicit setting, and a copy the reader
  // installs on this machine later would never be used. Left out, a path an older setup wrote survives the
  // rewrite, because composeEnvBody keeps what setup did not collect, and the run door refuses on it for good.
  const eng = ENGINE_BINARIES["anthropic-agent"];
  const { root, program } = plantInstalledCopy("#!/bin/sh\nexit 0\n");
  const dir = mkdtempSync(join(tmpdir(), "onboard-rewrite-"));
  try {
    const envFile = join(dir, ".env");
    writeFileSync(envFile, composeEnvBody({ [eng.env]: engineProgramSetting(eng, { source: "installed", path: program }) },
      { [eng.env]: "/gone/since/bin/claude" }));
    const written = readEnvFile(envFile)[eng.env];
    assert.equal(written, eng.fallback, `the rewrite kept "${written}" where the engine's default word belongs`);
    const now = resolveEngineProgram("anthropic-agent", { env: { PATH: "", [eng.env]: written }, enginesDir: root });
    assert.equal(now.source, "installed", `what setup wrote does not reach the installed copy: ${JSON.stringify(now)}`);
    assert.equal(now.resolved, program);
    const machine = mkdtempSync(join(tmpdir(), "onboard-machine-copy-"));
    writeFileSync(join(machine, onPathName(eng.fallback)), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const later = resolveEngineProgram("anthropic-agent", { env: { PATH: machine, [eng.env]: written }, enginesDir: root });
    rmSync(machine, { recursive: true, force: true });
    assert.equal(later.source, "path", "a copy this machine gets later must win over what setup wrote");
    // A copy found on PATH or given by path is written as that path: a service's PATH is not the shell's.
    for (const source of ["path", "explicit"])
      assert.equal(engineProgramSetting(eng, { source, path: "/usr/local/bin/claude" }), "/usr/local/bin/claude");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the wizard writes the engine's program setting in one statement, and it is engineProgramSetting's answer", () => {
  // The wizard refuses a non-terminal stdin, so its flow is not driven here: the arm above drives the value,
  // and this holds the wiring. ONE write, so every path through the engine step reaches the same answer.
  const src = readFileSync(ONBOARD, "utf8");
  const writes = nonEmpty(
    src.split("\n").filter((l) =>
      /candidate\[eng\.env\]\s*=|candidate\s*=\s*\{[^}]*\[eng\.env\]|Object\.assign\(\s*candidate\b[^)]*\[eng\.env\]/.test(l)),
    "statements writing an engine program's variable into the wizard's candidate .env");
  assert.equal(writes.length, 1, `more than one statement writes the engine's program setting:\n${writes.join("\n")}`);
  assert.match(writes[0], /=\s*engineProgramSetting\(eng,\s*bin\)/, writes[0].trim());
});

test("--check names the placeholder when the setting points at it, not a permission the file does not lack", () => {
  // An earlier setup wrote the path of a global install that later ran with --ignore-scripts, so the file
  // it names is the vendor's placeholder: executable, and unable to run a stage.
  const { root, program } = plantInstalledCopy('echo "Error: the native binary is not installed." >&2\nexit 1\n');
  try {
    const r = run(["--check"], { ...CLAUDE_CHOSEN, CLEAROTRON_CLAUDE_PATH: program });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`${program} is the placeholder`), r.out);
    assert.match(r.out, /Reinstall without --ignore-scripts/, r.out);
    assert.doesNotMatch(r.out, /is not an executable file/, r.out);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("where no copy can run, the wizard says which was refused and why, never that none was installed", () => {
  const eng = ENGINE_BINARIES["anthropic-agent"];
  const { root, program } = plantInstalledCopy('echo "Error: the native binary is not installed." >&2\nexit 1\n');
  try {
    const b = resolveEngineBin(eng.fallback, { engine: "anthropic-agent", env: { PATH: "" }, enginesDir: root });
    assert.equal(b.executable, false, "the placeholder must not resolve");
    const said = unusableEngineWords(eng, b);
    assert.ok(said.includes(program) && /Reinstall without --ignore-scripts/.test(said), said);
    assert.doesNotMatch(said, /no copy was installed/, said);
    assert.match(unusableEngineWords(eng, { rejected: [] }, "claude-beta"), /CLEAROTRON_CLAUDE_PATH="claude-beta"/);
    // THE CONTROL: nothing found and nothing named, and it does say none was installed. The fallback word is
    // the default spelled out, not a program somebody named.
    for (const setting of ["", eng.fallback])
      assert.match(unusableEngineWords(eng, { rejected: [] }, setting), /Clearotron has not installed one/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("every sentence in the wizard that states a CLI's licence takes it from the engine table", () => {
  // The licence each vendor's package declares is recorded beside it in ENGINE_BINARIES (read from the
  // packages, 2026-09-14: Claude Code "SEE LICENSE IN README.md", the Codex CLI "Apache-2.0"). Nothing is
  // bundled, so no package is in this checkout to read again; what this holds is that no sentence in the
  // wizard states a licence of its own, which is how an Apache-2.0 program was called proprietary.
  const sentences = nonEmpty(readFileSync(ONBOARD, "utf8").split("\n").filter((l) => /say\(/.test(l) && /'s CLI is /.test(l)),
    "wizard sentences stating a CLI's licence");
  for (const l of sentences) assert.match(l, /\$\{eng\.licence\}/, `a licence stated as a literal: ${l.trim()}`);
  for (const [id, eng] of Object.entries(ENGINE_BINARIES)) assert.ok(eng.licence, `${id} states no licence`);
});

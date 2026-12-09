#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// clearotron update — bring this install up to date, and refuse to do it over the top of a user's own
// configuration.
//
//   npx clearotron update           pull, reinstall, and report what moved
//   npx clearotron update --help    this text. Changes nothing.
//
// THIS VERB ACTS. It runs `git pull --ff-only` and `npm ci`. Every argument it does not recognise is
// REFUSED rather than ignored, because this file had no argument parsing at all and `update --help`
// therefore performed the update: a reader asking what the command does, did it.
//
// ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────────
//
// THE REFUSAL IS THE VALUABLE HALF, NOT THE PULL. `git pull` already worked; anyone could type it.
// What did not exist was anything that stops an upgrade landing on top of a user's own doctrine and
// customer files, or that tells them afterwards what diverged. Before the setup step let a user
// put their configuration store INSIDE the checkout, and for those installs every upgrade is a merge
// conflict at best and a silent overwrite of their own work at worst. Those installs still exist; that
// is the whole population this verb is for.
//
// So the order matters: this checks BEFORE it touches anything. An update that pulled first and
// complained second would have already caused the damage it is describing.
//
// ── THIS COMMAND WRITES NOTHING OUTSIDE THE CHECKOUT ───────────────────────────────────────────────
//
// Its only permitted action toward a user's configuration is to refuse and explain. It does not move
// their files, it does not back them up, it does not merge them: it names them and prints the command
// they can run themselves. Moving a user's configuration is a decision with their data in it, and a
// tool that did it as a side effect of "update" would be making that decision for them.
//
// That property is asserted, not just intended — driver/test/update-writes-only-inside-the-checkout
// .test.mjs holds it, because it is the kind of promise a later convenience quietly breaks.
//
// ── AND IT ENDS WITH THE OVERLAY REPORT, WHICH ALREADY EXISTS ──────────────────────────────────────
//
// built `overlayReport`/`renderOverlayReport` and wired it into `doctor`. A second report
// written here would drift from that one, and the drift would be invisible: two commands describing the
// same overlay, disagreeing, with nothing comparing them. This calls the same pair.

// — FIRST IMPORT, BEFORE THE NODE BUILTINS, AND THE POSITION IS THE CONTRACT. Importing this
// applies the CLEAROTRON_* rename as a side effect and, because bin/update.mjs is a declared CLI entry,
// reads <repo>/.env. Anything imported earlier has already frozen whatever it read from process.env —
// `driver.config.mjs` below captures at module top, and this verb resolves three configuration variables
// to decide whether to REFUSE. Translate late and an operator using the current spellings reads as
// having set nothing, so the refusal that protects their files never fires.
import { envLocalPath } from "../shared/env-local.mjs";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config, ENGINE_BINARIES, enginesFolder, engineInstallArgs } from "../driver/driver.config.mjs";
import { isInsideCheckout } from "../shared/inside-checkout.mjs";   // — one copy of the rule
import { npmInvocation } from "../shared/npm-cli.mjs";   // npm without a shell, which Windows needs
import { overlayReport, renderOverlayReport, treeFiles } from "../shared/doctrine-overlay.mjs";
import { liveRunHolds } from "../driver/deploy-live-run-guard.mjs";   // — one live-run test, shared with deploy-preflight
import { isEntrypoint } from "../shared/is-entrypoint.mjs";   // — one entry-point test, all spellings
import { readEnvFile } from "./onboard.mjs";
import { invoke, invocationPrefix } from "../shared/invocation.mjs";   // — name a command the reader can actually type
import { rebuildIfStale } from "../shared/bundle-rebuild.mjs";   // a pull cannot update an untracked bundle
import { packagedUpdate, packagedUpdateCommand } from "../shared/permanent-install.mjs";   // — a packaged install updates at its own prefix
import { installShim, inspectShim, shimPath } from "../shared/verb-shim.mjs";   // — npm's link replaces the launcher

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_PATH = envLocalPath({ repoRoot: REPO });   // resolved, never composed: one resolver, so moving this file later is one line

// The three variables that name where a user's own material lives. Same list, same order and the same
// prose as the doctor's "Configuration store" section — a variable that is a hazard there and absent
// here would be one this verb happily pulls over.
const CONFIG_VARS = [
  ["CLEAROTRON_CUSTOMERS_DIR", "your customers"],
  ["CLEAROTRON_INSTRUCTIONS_DIR", "your doctrine"],
  ["PROFILE_REPO_ROOT", "the portal's profile editor"],
];

// How many at-risk files to name before summarising. A cap that prints nothing about what it dropped
// reads as a complete list, so the count of the remainder is always printed with it.
const NAME_AT_MOST = 20;

const say = (s = "") => console.log(s);

/**
 * Resolve a configuration variable across every spelling, environment first, then `.env`.
 *
 * The doctor resolves these inside a closure over its own `.env` read, so this is the same rule rather
 * than the same code. It is deliberately NOT a fourth copy of the inside-the-checkout rule — that one
 * lives in `shared/inside-checkout.mjs` and is imported above.
 */
function effectiveConfig(fileEnv) {
  const out = [];
  for (const [name, what] of CONFIG_VARS) {
    let hit = null;
    let found = null;
    for (const spelling of [name]) {
      const fromEnv = process.env[spelling];
      if (typeof fromEnv === "string" && fromEnv.trim()) { hit = { v: fromEnv, from: "environment" }; found = spelling; break; }
      const fromFile = fileEnv[spelling];
      if (typeof fromFile === "string" && fromFile.trim()) { hit = { v: fromFile, from: ".env" }; found = spelling; break; }
    }
    // THE MESSAGE NAMES A VARIABLE THE READER CAN ACT ON. `CONFIG_VARS` above spells these the legacy
    // way because that is what the code reads; the refusal is read by an OPERATOR, and telling someone
    // to go and fix `CLEAROTRON_INSTRUCTIONS_DIR` when they set `CLEAROTRON_INSTRUCTIONS_DIR` sends them looking
    // for a line that is not in their file. So: the spelling they actually used, when they used one,
    // and the current name otherwise — never the retired one on its own.
    if (hit) out.push({ name: found ?? name, what, value: hit.v, from: hit.from });
  }
  return out;
}

/**
 * The configuration entries that sit inside the checkout, each with the files an upgrade would land on.
 *
 * AN ABSENT DIRECTORY IS STILL A REFUSAL. A variable pointing inside the checkout at a path that does
 * not exist yet is the same defect one `mkdir` later, and reporting "no files at risk" as if it were
 * safe is how it survives to the upgrade after this one.
 */
function atRisk(entries) {
  return entries
    .filter((e) => isInsideCheckout(e.value, REPO))
    .map((e) => {
      let files = [];
      let readable = true;
      // treeFiles answers null for an absent root (absence, not emptiness), so `?? []` covers the
      // directory that is removed between the check and the walk rather than throwing inside a refusal.
      try { files = existsSync(e.value) ? (treeFiles(e.value) ?? []) : []; }
      catch { readable = false; }
      return { ...e, files, readable, exists: existsSync(e.value) };
    });
}

export function reportRefusal(risky, { checkout = isGitCheckout() } = {}) {
  const folder = checkout ? "the checkout" : "the install's own folder";
  say(`\n  UPDATE REFUSED — this install keeps its configuration inside ${folder}.\n`);
  for (const e of risky) {
    say(`  ${e.name}=${e.value}  (${e.from})`);
    say(`    ${e.what} live here, inside ${resolve(REPO)}.`);
    if (!e.exists) {
      say("    The directory does not exist yet — which is the same defect one `mkdir` later, so this");
      say("    is refused now rather than on the upgrade after this one.");
    } else if (!e.readable) {
      say("    Its contents could not be read, so the files at risk cannot be named. That is a reason to");
      say("    stop, not a reason to continue: an unreadable directory is not an empty one.");
    } else if (e.files.length === 0) {
      say("    No files in it yet. The path is still wrong, and anything written there later is at risk.");
    } else {
      const shown = e.files.slice(0, NAME_AT_MOST);
      say(`    ${e.files.length} file(s) an upgrade would land on top of:`);
      for (const f of shown) say(`      ${f}`);
      if (e.files.length > shown.length) say(`      … and ${e.files.length - shown.length} more not listed here.`);
    }
    say("");
  }
  say(`  Move them out of ${folder}, then update. Nothing here has been changed.\n`);
  say(`  For each variable above, choose a directory outside ${folder} and move its contents:`);
  say("");
  say("      mkdir -p <somewhere-outside>");
  say("      mv <the-path-above> <somewhere-outside>/");
  say("");
  say(`  then point the variable at the new location in your .env, and run \`${invoke("doctor")}\` to`);
  say("  confirm it. This command will not move your files for you: where your own instructions and");
  say("  customer records live is your decision, not a side effect of an upgrade.\n");
}

/**
 * Run a command in the checkout and stream it. `cwd` is REPO for every one of them, which is the
 * mechanical half of "writes nothing outside the checkout" — see the test named in the header.
 */
/**
 * Is this install a git checkout at all?
 *
 * Asked of the DIRECTORY THIS FILE LIVES IN, not the caller's cwd — an operator running `clearotron
 * update` from inside some other repository must not have that repository answered about.
 */
export function isGitCheckout(repo = REPO, exists = existsSync) {
  // NO SPAWN HERE, DELIBERATELY. That arm requires that update.mjs hold exactly ONE spawn site, so
  // that one helper owns every command and pins `cwd` — "a later addition inherits whatever directory
  // the user happened to be standing in". A `git rev-parse` here was that later addition, and the arm
  // caught it. It is also more than the question needs: a packaged install has no `.git` at all, and a
  // worktree's `.git` is a file rather than a directory, which `existsSync` answers for both.
  return exists(join(repo, ".git"));
}

/**
 * The engine programs setup installed for this user, which `clearotron update` refreshes: every engine
 * whose package is in the engines folder. Setup installs only the one the reader chose, so this is usually
 * one, and none where the machine's own copy was found first or the reader declined the install.
 */
export function enginesToRefresh({ dir = enginesFolder(), exists = existsSync } = {}) {
  return Object.values(ENGINE_BINARIES)
    .filter((e) => e.package && exists(join(dir, "node_modules", ...e.package.split("/"), "package.json")));
}

/**
 * Run setup's install again for each of them, in the same folder. The same command, because re-running an
 * install with a `>=` range moves the program to the newest its vendor publishes (driver.config.mjs, above
 * engineInstallArgs). Returns 0, or the first failing exit code.
 */
function refreshEngines(engines, dir = enginesFolder()) {
  if (!engines.length) return 0;
  say(`\n  Refreshing the engine program Clearotron installed in ${dir}.`);
  for (const e of engines) {
    const rc = runInCheckout("npm", engineInstallArgs(e, dir));
    if (rc !== 0) {
      console.error(`\n  npm could not refresh ${e.package}. \`clearotron doctor\` says which copy a run would use now.`);
      return rc;
    }
  }
  return 0;
}

/** The npm floor a package.json names in devEngines, as `{ spec, version: [major, minor, patch] }`, or null. PURE. */
export function npmFloorOf(manifestText) {
  let pm;
  try { pm = JSON.parse(manifestText)?.devEngines?.packageManager; } catch { return null; }
  if (pm?.name !== "npm") return null;
  const m = String(pm.version ?? "").trim().match(/^>=\s*(\d+)\.(\d+)\.(\d+)$/);
  return m ? { spec: m[0].replace(/\s+/g, ""), version: m.slice(1).map(Number) } : null;
}

/** Whether an npm version string meets a floor `[major, minor, patch]`; an unreadable version does not. PURE. */
export function meetsFloor(version, floor) {
  const v = String(version ?? "").trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!v) return false;
  for (let i = 0; i < 3; i++) {
    const d = Number(v[i + 1]) - floor[i];
    if (d !== 0) return d > 0;
  }
  return true;
}

// The floor the upstream's package.json names, after a quiet fetch; null when there is none or it cannot be read.
function upstreamNpmFloor() {
  if (inCheckout("git", ["fetch", "--quiet"], { quiet: true }).status !== 0) return null;
  const r = inCheckout("git", ["show", "@{upstream}:package.json"], { quiet: true });
  return r.status === 0 ? npmFloorOf(r.stdout) : null;
}

// This machine's npm version; null when npm does not answer. `--version` is answered under any devEngines floor.
function npmVersion() {
  const r = inCheckout("npm", ["--version"], { quiet: true });
  return r.status === 0 ? String(r.stdout).trim() : null;
}

// THE ONE SPAWN, and it pins the checkout. `quiet` captures what the command prints instead of showing it.
function inCheckout(cmd, args, { quiet = false } = {}) {
  // npm is a batch file on Windows, which Node will not start without a shell (shared/npm-cli.mjs).
  const run = cmd === "npm" ? npmInvocation(args) : { command: cmd, args };
  return spawnSync(run.command, run.args, { cwd: REPO, ...(quiet ? { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] } : { stdio: "inherit" }) });
}

function runInCheckout(cmd, args) {
  say(`\n  $ ${cmd} ${args.join(" ")}`);
  const r = inCheckout(cmd, args);
  if (r.error) { console.error(`  could not run ${cmd}: ${r.error.message}`); return 70; }
  if (r.signal) { console.error(`  ${cmd} was killed by ${r.signal}`); return 70; }
  return r.status ?? 0;
}

/**
 * The usage text, printed for --help. Kept next to the parser rather than derived from this file's
 * header comment: the header is developer-facing, and the reader who types --help is not.
 */
export function updateUsage({ checkout = isGitCheckout(), P = invocationPrefix() } = {}) {
  const head = [`\n  ${P}clearotron update — bring this install up to date.\n`];
  const help = `    ${P}clearotron update --help    this text. Changes nothing.\n`;
  if (checkout) return [...head,
    `    ${P}clearotron update           pull, reinstall, and report what moved`, help,
    "  It runs `git pull --ff-only` then `npm ci`, and REFUSES before touching anything if this",
    "  install keeps its configuration store inside the checkout.\n"];
  return [...head,
    `    ${P}clearotron update           install the newest version`, help,
    "  On a package install on Linux or macOS it installs the newest stable, or for a beta install the",
    "  newest beta or stable, whichever is later; on Windows it names the npm command to run instead.",
    "  It refuses over a configuration store kept inside the install's own folder, and it refuses while",
    "  a run is queued or in flight.\n"];
}

function usage() {
  for (const line of updateUsage()) say(line);
}

/**
 * ARGUMENTS ARE REFUSED, NOT IGNORED, AND THAT IS THE WHOLE POINT OF THIS FUNCTION.
 *
 * This file parsed no arguments. Node hands them over regardless, so `clearotron update --help` fell
 * straight through to the update and ran `git pull --ff-only` and `npm ci` — asking what the command
 * does performed it, on any install whose credentials work, which is every installed user.
 *
 * Fixing only --help would leave the class: `--dry-run`, `--check`, a typo, anything at all would be
 * swallowed the same way and the update would run. A strict parser is what makes an unrecognised flag
 * fail SAFE. The two verbs that already reject unknown flags looked broken and were the safe ones.
 *
 * @returns {number|null} an exit code if the verb must not proceed, or null to carry on.
 */
function parseArgv(argv) {
  if (argv.includes("--help") || argv.includes("-h")) { usage(); return 0; }
  const unknown = argv.filter((a) => a !== "");
  if (unknown.length) {
    console.error(`clearotron update: unrecognised argument ${JSON.stringify(unknown[0])} — this verb takes none.`);
    console.error(`Nothing was pulled and nothing was installed. \`${invocationPrefix()}clearotron update --help\` explains it.`);
    return 2;
  }
  return null;
}

export async function update(argv = process.argv.slice(2)) {
  // BEFORE ANY READ AND ANY SPAWN. An argument check that happens after the pull is not a check.
  const early = parseArgv(argv);
  if (early !== null) return early;

  const fileEnv = readEnvFile(ENV_PATH);
  const entries = effectiveConfig(fileEnv);

  // ── THE REFUSAL, BEFORE ANYTHING IS TOUCHED ──────────────────────────────────────────────────────
  const risky = atRisk(entries);
  if (risky.length) { reportRefusal(risky); return 3; }

  // ── THE FIRST REFUSAL IS "THIS IS NOT THAT KIND OF INSTALL" ──────────────
  //
  // This verb runs `git pull --ff-only` then `npm ci`. A PACKAGED INSTALL — `npm install -g` from a
  // tarball, which is what every registry user has — is not a git checkout and carries no lockfile
  // (`package-lock.json` is not in the archive), so BOTH halves are impossible there for two separate
  // reasons.
  //
  // Without this, the pull ran in a non-repository and the operator was told `git pull --ff-only did
  // not succeed` — true, useless, and pointing at the wrong thing entirely. `update` is the verb a
  // stranger reaches for, so the one install we expect most people to have must not be answered with
  // a git error about a directory that was never a repository.
  //
  // A PACKAGED INSTALL NOW UPDATES ITSELF, the way it was installed: npm, at the prefix it lives under, on
  // the channel it came from (shared/permanent-install.mjs). It runs AFTER the live-run refusal below,
  // because npm replaces the program's files as surely as `npm ci` does. Only a layout that cannot be
  // named is still refused.
  let packaged = null;
  if (!isGitCheckout()) {
    packaged = packagedUpdate();
    if (!packaged) {
      console.error("\n  This install is not a git checkout, so there is nothing to pull.");
      console.error("  It was installed from a package rather than cloned, which is the ordinary way.");
      console.error("\n  Update it the way it was installed:\n");
      console.error(`      ${packagedUpdateCommand()}\n`);
      console.error("  Nothing was touched.");
      return 4;
    }
  }

  // ── AND THE SECOND REFUSAL: NOT OVER A LIVE RUN ──────────────────────────────────────────────
  //
  //. `npm ci` deletes node_modules and rebuilds it. Doing that under a clearance in flight feeds
  // one expensive run two different code versions, and the run does not fail — it produces an answer
  // assembled from halves of two builds, which is worse than a crash because nothing says so.
  //
  // The test is the SAME ONE `scripts/deploy-preflight.mjs` uses, imported rather than reimplemented:
  // a second copy of "is anything running" would drift, and the two would disagree exactly when it
  // mattered. It reads the RESOLVED queue directories and the run-slot locks — never systemd — so it
  // answers the same whichever drainer this box runs, which is a question this change does not decide.
  //
  // No override flag, deliberately. A timer retries in an hour; a human waits or clears the queue. An
  // escape hatch on an unattended path is a hatch that gets taken by the unattended path.
  //
  // A PARKED RUN HOLDS IT TOO (owner, 2026-11-09: a search is not upgraded part-way, and a run is not resumed after an
  // update). A park in a queue is read with the queue; a run folder parked on its own comes from the runner's own scan,
  // so the update and the runner cannot disagree about what will resume. A scan that cannot load is a could-not-look and
  // refuses like an unreadable queue.
  let parkedRunDirs = [];
  try { parkedRunDirs = (await import("../driver/runner.mjs")).parkedRunDirOrphans(); }
  catch (e) { parkedRunDirs = null; console.error(`\n  The scan for parked run folders could not run: ${String(e?.message ?? e).slice(0, 200)}`); }
  const holds = liveRunHolds({ queueDirs: config.queueDirs, lockDir: config.runLockDir, parkedRunDirs: parkedRunDirs ?? [] });
  if (parkedRunDirs === null) holds.unreadable.push({ path: "parked run folders", error: "the runner's scan did not load" });
  const held = [...holds.queued, ...holds.claimed, ...holds.parked, ...holds.slots];
  if (held.length) {
    console.error(`\n  REFUSED — ${held.length} run(s) queued, claimed, parked or in flight.`);
    for (const q of holds.queued) console.error(`    queued   ${q.id}`);
    for (const c of holds.claimed) console.error(`    claimed  ${c.id}  pid ${c.pid ?? "unknown"}`);
    for (const p of holds.parked) console.error(`    parked   ${p.id}`);
    for (const sl of holds.slots) console.error(`    slot     ${sl.file}  pid ${sl.pid}`);
    console.error(packaged
      ? "\n  An update replaces the program's files under whatever is running. Nothing was touched."
      : "\n  `npm ci` rebuilds node_modules under whatever is running. Nothing was touched.");
    console.error("  Wait for the queue to empty, or clear it, and run this again.\n");
    return 4;
  }
  if (holds.unreadable.length) {
    // A queue this box cannot read is not an empty queue. Refusing here is the difference between
    // "nothing is running" and "I could not look", which is the distinction this repository keeps
    // learning the hard way.
    console.error("\n  REFUSED — a queue could not be read, so whether a run is in flight is unknown:");
    for (const u of holds.unreadable) console.error(`    ${u.path}: ${u.error}`);
    console.error("\n  That is an absence of evidence, not evidence of absence. Nothing was touched.\n");
    return 4;
  }

  if (packaged) {
    // ONE NPM RUN, WITH THE LAUNCHER PUT BACK AFTER IT, and both branches below install through it, so
    // neither can run npm and forget the second half. npm puts its own link back at
    // `<prefix>/bin/clearotron` on every install, over the launcher the install wrote, and that link runs
    // whichever `node` is first on PATH. Put the launcher back, but only over npm's link or our own:
    // anything else there was not ours before this update either.
    const reinstall = () => {
      const rc = runInCheckout("npm", packaged.npmArgs);
      if (rc !== 0) return rc;
      const kind = inspectShim(shimPath()).kind;
      if (kind === "npm-link" || kind === "ours" || kind === "ours-other-install") {
        const shim = installShim();
        if (!shim.ok) console.error(`\n  The update worked, but the launcher at ${shim.path ?? "~/.local/bin/clearotron"} could not be written back: ${shim.detail}.`);
      }
      return 0;
    };
    if (packaged.current) {
      say(`\n  This install is ${packaged.installed}, and nothing newer is published (${packaged.tag}: ${packaged.version}).`);
      // CURRENT STILL REFRESHES THE ENGINE PROGRAM setup installed: it moves on its vendor's schedule, not
      // this package's. A machine's own copy on PATH updates itself and is used first.
      const engines = enginesToRefresh();
      if (!engines.length) { say("  Nothing was touched.\n"); return 0; }
      const rc = refreshEngines(engines);
      if (rc !== 0) return rc;
      say("\n  Clearotron itself was already current; restart the services so they use the refreshed program.\n");
      return 0;
    }
    if (packaged.unread) say(`\n  npm did not say which versions are published, so this follows the ${packaged.tag} channel.`);
    say(`\n  Updating this install at ${packaged.prefix} from ${packaged.installed ?? "an unreadable version"} to clearotron@${packaged.spec}.`);
    const rc = reinstall();
    if (rc !== 0) return rc;
    const refreshed = refreshEngines(enginesToRefresh());
    if (refreshed !== 0) return refreshed;
    say("\n  Updated. An assistant starts the new version the next time it launches Clearotron; restart the services for the portal.\n");
    return 0;
  }

  say("\n  Configuration store is outside the checkout. Updating the product.");
  for (const e of entries) say(`    ${e.name}=${e.value} (${e.from})`);
  if (!entries.length) {
    say("    Nothing set — this install runs the bundled demo customers and our instructions. That is a");
    say("    fine way to start, and it means an upgrade has nothing of yours to land on.");
  }

  // ── THE NPM THIS CHECKOUT INSTALLS WITH, ASKED BEFORE ANYTHING MOVES ─────────────────────────────
  //
  // package.json's devEngines names the npm the repository installs with, and an older npm refuses every
  // npm command in the checkout. It is asked of the commit the pull would bring, so an update that raises
  // the floor refuses before the pull, with the checkout as it was, rather than after it with the code
  // moved and its dependencies not. An upstream that cannot be read is no answer: the pull below says why.
  const floor = upstreamNpmFloor();
  if (floor && !meetsFloor(npmVersion(), floor.version)) {
    console.error(`\n  This update installs with npm ${floor.spec}, and this machine's npm is ${npmVersion() ?? "unreadable"}.`);
    console.error("  Nothing was run. Install a current npm, then run this update again:");
    console.error("    npm install --global npm@12\n");
    return 1;
  }

  // `--ff-only`: an update that produced a merge commit, or worse a conflict, would leave a user who
  // types one word holding a half-merged checkout with no idea what to do next. Refusing is the honest
  // outcome — it means their checkout has local changes or has diverged, which is a thing to look at.
  const pulled = runInCheckout("git", ["pull", "--ff-only"]);
  if (pulled !== 0) {
    console.error("\n  git pull --ff-only did not succeed, so nothing further was run.");
    console.error("  Usually this means local modifications to our files, or a diverged branch.");
    console.error("  `git status` will say which. Your configuration was not touched either way.\n");
    return pulled;
  }

  // NO INSTALL SCRIPTS. A dependency's install script runs with everything this account can reach, and an
  // update fetches whatever the registry serves that day. None is needed here: the only dependency that
  // carries one is optional and macOS-only, and this package's own two are the Node floor, which the CLI
  // checks at every start, and a contributor's git hooks. Dev dependencies stay, because the portal
  // bundle below is rebuilt from them.
  const installed = runInCheckout("npm", ["ci", "--ignore-scripts"]);
  if (installed !== 0) {
    console.error("\n  npm ci failed. The code is updated; its dependencies are not, so this install is");
    console.error("  in a half-updated state and should not be run until that command succeeds.\n");
    return installed;
  }

  // ── AND THE STAMP THE PULL CANNOT MOVE ─────────────────────────────────────────────────────────────
  //
  // `build-info.json` names the commit an archive was packed from. It is written by `prepack`, which this
  // route never runs, and it is untracked, so the pull above cannot bring it forward either. A checkout
  // that was ever packed by hand keeps whatever that pack wrote, and the file then ages while the tree
  // moves: measured on the test box 2026-09-16, it named a commit five days and two minor versions behind
  // the tree it was sitting in.
  //
  // NOTHING THE PRODUCT READS IS FOOLED BY IT, which is why this stamps rather than refuses. `engineCommit`
  // takes git first and never lets a packed stamp override a live checkout, so no run has been
  // misattributed and no client has seen a wrong version. The reader it misleads is a person — checking on
  // the box which build is deployed, answered confidently and wrongly, with nothing on the file to say it
  // is stale. This verb is what moves the commit on this route, so it is the cheapest place to keep the
  // answer true.
  //
  // A failure here does not fail the update. The code and its dependencies are already correct, and
  // reporting a half-done deploy because a note could not be rewritten would be the louder lie.
  const stamped = runInCheckout("node", ["scripts/write-build-info.mjs"]);
  if (stamped !== 0) {
    console.error("\n  The update succeeded, but build-info.json could not be re-stamped. A reader of that");
    console.error("  file on this box would be told the commit of an earlier pack rather than this one.");
    console.error("  What this install RUNS is unaffected — that is named from the checkout itself.\n");
  }

  // ── THE BUNDLE THE PULL COULD NOT UPDATE ─────────────────────────────────────────────────────────
  //
  // `portal-ui/dist` is untracked on the public tree, so `git pull` above can never bring it forward.
  // A pull that changed `portal-ui/src` therefore leaves the built bundle behind, and every surface
  // still read healthy. Rebuilding here — after `npm ci`, so the build has its dependencies — is what
  // makes "the documented upgrade" actually finish.
  rebuildIfStale({ repo: REPO, run: (cmd, args) => runInCheckout(cmd, args), say });

  // ── AND END WITH THE OVERLAY REPORT ──────────────────────────────────────────────────────────────
  //
  // The point of running it HERE is that a pull is exactly the moment our files move under a user's
  // overrides. Reported, never judged — an override is a choice, not a fault, and drift is information.
  say("\n  Custom instructions");
  try {
    const report = overlayReport({ baseRoot: config.skillsBaseDir, overlayRoot: config.skillsOverlayDir });
    for (const line of renderOverlayReport(report, { indent: "" })) say(`  ${line}`);
    if (report.ok && report.overlayConfigured) say("\n  Full detail: npm run doctrine-report");
  } catch (e) {
    // An unreadable overlay throws by design. It must not abort the verb after a successful update: the
    // update DID happen, and exiting nonzero here would tell a script it did not.
    console.error(`  the custom instructions could not be read — ${e.message}`);
  }

  const refreshed = refreshEngines(enginesToRefresh());
  if (refreshed !== 0) return refreshed;

  say("\n  Up to date.\n");
  return 0;
}

if (isEntrypoint(import.meta.url)) process.exit(await update());

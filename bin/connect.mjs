#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// connect.mjs — pick an assistant; get the one thing that assistant needs.
//
// ── THE OWNER'S QUESTION ────────────────────────────────────────────────────
//
// He installed the product, reached the portal at 127.0.0.1 with no configuration, and could not
// connect anything: *"i didnt need to mint a key for the UI or open a tunnel i just ran clearotron
// start? and this key minting, what is that?"* Then: *"AND it might not just be cowork, it might be
// chatgpt or perplexity. or [another agent platform]. COME ON MAN. this shouldn't be so hard."*
//
// It is not hard once the right question is asked. What varies is not the reader's network — it is what
// each CLIENT can accept, which is a fact we hold and they should never have to work out. So this asks
// one thing and answers only for that one client. The clients and their resolution are data in
// `shared/connect-clients.mjs`; there is no branch on a client's name here, and an arm refuses one.
//
// ── ONE PRESS, NOT A PROCEDURE (owner, 2026-08-31) ───────────────────────────────────────────────
//
// *"One press does all of it, invisibly: enables whatever the chosen assistant needs, mints the
// credential… No second step, no page to visit, nothing to configure."* That is a ruling about the
// portal's Connect button, and this verb is its command-line twin: picking an assistant does the whole
// job, including turning on the client door when that assistant needs it.
//
// SO THERE IS NO CONSENT PROMPT, AND THERE IS STILL A SENTENCE. An earlier cut of this file stopped and
// asked before touching the fence. The ruling removes the stopping; it does not ask for silence, and a
// command that turns on a door to this install without ever saying it did would be reporting less than
// it changed. The line is printed AFTER the fact, costs no step, and is what makes the change legible
// in a terminal scrollback — the closest thing this path has to an audit the reader will actually see.
//
// ── WHAT IS NEVER PRINTED ────────────────────────────────────────────────────────────────────────
//
// The account key is written to stdout ONCE and nowhere else — not to a log, not to the journal, not
// into an error. Possession is the credential. `--dry-run` exists so this command can be exercised, by
// a person or an arm, without a live key ever being produced.

// FIRST IMPORT — the rename layer must apply before any module-top env capture evaluates.
import "../shared/env-local.mjs";
import { createInterface } from "node:readline/promises";
import { requireInteractive } from "../shared/invocation.mjs";   // — a prompt with nobody to answer it
import { stdin, stdout } from "node:process";
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { homedir, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { CONNECT_CLIENTS, WHERE_FLAG, clientById, leadRouteFor, plainStep, whatItNeeds } from "../shared/connect-clients.mjs";
import { stdioConnectFor, STDIO_SHAPES } from "../shared/stdio-connect.mjs";
import { claudeNamer } from "../driver/engine/probe.mjs";   // names the copy setup installed, which is not on PATH
import { isWsl, wslTarget } from "../shared/wsl.mjs";   // — and which distribution a row should start the server in
import { defaultDenylistPath, clientDoorAddress, clientDoorPort, clientDoorState, enablePlan, applyEnablePlan, describeChange, recordConnectKey, CLIENT_DOOR_UNIT, demoTokenSecretPath, keyPurposeLine, demoConnectCommand } from "../shared/client-door.mjs";
import { readRunning } from "../shared/running-start.mjs";
import { installPaths } from "./start.mjs";   // — one owner for a demo's layout, as `key` reads it
import { demoProgramPlan } from "../shared/permanent-install.mjs";
import { readLocalCredential, passphraseResetCommand, INSTALL_CREDENTIAL_FILE } from "../driver/portal-local-auth.mjs";
import { invocationPrefix } from "../shared/invocation.mjs";
import { BRAND } from "../shared/brand.mjs";
import { mintToken, tokenId, resolvePerson, loadGrants } from "../shared/scope.mjs";
import { editGrantsFile } from "../driver/grants-file.mjs";   // one lock for every writer of the file
import { envFrom } from "../shared/env-aliases.mjs";
// — F40. SERVER_INSTALL_SET is what `bin/start.mjs` re-exports as
// BACKGROUND_UNITS; taken from shared/ so this verb does not reach into another bin/ entry point.
import { SERVER_INSTALL_SET, unitHealthVerdict } from "../shared/server-units.mjs";
import { checkoutMove, movePosture, describeMove, describeConflict } from "../shared/checkout-move.mjs";
import { unitEnvironment, unitValue, couldNotDetermine } from "../driver/unit-environment.mjs";
import { readDropIns } from "../driver/unit-drop-ins.mjs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";
import { looksLikeBusFailure, systemdSaid, userBusEnv, CAPTURE_STDERR,
  systemdFailure as sharedSystemdFailure } from "../shared/systemd-failure.mjs";   // `start` needed the same three answers

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
// `userBusEnv` and `busRemedy` MOVED TO shared/systemd-failure.mjs, unchanged, because
// `start --background` needs the same answers and had none. Their reasoning went
// with them; this file imports them and passes `userBusEnv()` at every `systemctl` call it makes,
// `showUnit` included — which is the property that makes deriving the bus safe here and is why `start`
// does not do it at two of its five.

/**
 * What a half-finished connect has ALREADY written by the time `step` failed.
 *
 * The reader's problem is not only that a step failed; it is not knowing whether to run `connect` again,
 * run `disconnect` first, or leave it alone. A message that names a command and stops leaves a
 * half-applied install looking like one that never began.
 *
 * Stated by STAGE rather than as one sentence, because the true answer changes between them: at
 * `daemon-reload` the units are on disk and nothing is enabled; by `enable --now` both are placed and the
 * one being started may be enabled already. The old text said "the env file and the denylist were
 * written" at BOTH points, which was true and incomplete at the first and misleading at the second.
 */
function alreadyApplied(step) {
  const common = "  · the settings file and the token denylist were written\n";
  if (step === "daemon-reload") {
    return `Nothing is lost, and this install is now HALF APPLIED:\n${common}`
      + `  · both unit files were copied into place, and neither has been enabled\n`
      + `Re-running \`clearotron connect\` from a shell that has a bus finishes it. \`clearotron disconnect\` undoes it.`;
  }
  return `Nothing is lost, and this install is now HALF APPLIED:\n${common}`
    + `  · both unit files were copied into place, and the door's unit may be enabled but is not running\n`
    + `Re-run \`clearotron connect\` to finish it, or \`clearotron disconnect\` to undo it. `
    + `\`clearotron doctor\` reports which half stands.`;
}

/**
 * A systemd failure, said in the reader's terms — the REASON first, then the remedy that fits it.
 *
 * TWO DEFECTS, ONE SITE. The calls ran with `stdio: "ignore"`, so systemd's own
 * explanation was thrown away before anyone could read it and the whole output was `connect: Command
 * failed: systemctl --user daemon-reload`. And the bus remedy was appended to EVERY failure, so a unit
 * that would not start — a bound port, a bad ExecStart — told the reader to export XDG_RUNTIME_DIR: a
 * confident remedy for a cause that was not theirs, which costs more than no remedy at all.
 *
 * So the reason is captured and printed, and the bus advice is offered only when the error is actually
 * about the bus. Anything else gets the command to read the real one, which is the honest answer when
 * this process cannot diagnose it.
 */
/**
 * Does this failure say the SESSION BUS is missing, rather than anything about the unit?
 *
 * ONE AUTHORITY, because two readers now ask it (criterion 3). The failure text
 * below offers the bus remedy on a yes, and the health reader refuses to translate a yes into "the door
 * is not open" — that mistranslation is the defect, and a second copy of this test is how the two would
 * come to disagree about which failures are bus failures.
 */
export { looksLikeBusFailure, systemdSaid };

/**
 * This command's systemd failure: the shared diagnosis, plus THIS command's statement of what stands.
 *
 * The `step` argument stays here rather than moving into the shared file, and that is the whole reason
 * the split is where it is. What systemd said and whether it is a bus problem are the same question for
 * every caller; what has already been written when it said it is a different answer per command and
 * per step, which `alreadyApplied` above spells out.
 */
export function systemdFailure(e, { step, unit = null } = {}) {
  return sharedSystemdFailure(e, { unit, stands: alreadyApplied(step) });
}

const UNIT_DIR = join(homedir(), ".config", "systemd", "user");
const ENV_PATH = join(homedir(), ".env");
// Where the revocation list lives when this install has never named one — created by connect so the
// door is BORN consulting it (; measured: no denylist is configured on production).
// `isRevoked()` now reads this same default when the setting is unset, and an absent default reads as
// "nothing revoked"; a list that is there and unreadable refuses. Naming the path is still what makes
// every door, whatever home it runs under, read the file a revocation is written to.
// — one owner for this path. It was written out here, in disconnect and twice
// in start; `start` named it and created nothing, which is how a revoked key kept answering 200.
const DENYLIST_PATH = defaultDenylistPath(homedir());
const say = (s = "") => console.log(s);

/**
 * The environment to reason about the RUNNING product with — F40, and the same root as F34.
 *
 * `doctor` invented problems; this verb invented problems AND REFUSED TO ACT on them. Measured on a
 * correctly-running install, in one sitting: "this installation is not on the internet yet" while the
 * public URL was set and the route answered from outside; "this install has no access file" while the
 * access file had existed for hours; "port 18811 is already in use, so the door cannot listen there"
 * while the door was up on 18812 and public. The owner hand-copied SEVEN already-correct values from
 * the units' env file into the CLI's to get past refusals about configuration that was already right.
 *
 * The asymmetry was in one line. This verb WRITES to ~/.env — it checks that file for the door secret,
 * a few lines below — and READ from process.env, which on a packaged install is
 * node_modules/clearotron/.env. Two files, one of them the units', and the reasoning used the other.
 *
 * Returns the unit environment when it can be read, and says so when it cannot. A caller that cannot
 * tell must not refuse: that is the acceptance criterion, and the reason `known` is returned rather
 * than being collapsed into a usable-looking empty object.
 */
function runningEnv() {
  const units = [...SERVER_INSTALL_SET, CLIENT_DOOR_UNIT]
    .map((u) => ({ name: u, text: existsSync(join(UNIT_DIR, u)) ? readFileSync(join(UNIT_DIR, u), "utf8") : null,
      dropIns: readDropIns(u, { home: homedir() }) }));
  if (!units.some((u) => u.text != null))
    // No units: `start` supervises and this shell's environment is the honest thing to read. Not a
    // could-not-look — there is genuinely no unit environment to be wrong about.
    return { env: process.env, known: true, hosted: false, why: null };
  const resolved = unitEnvironment({
    units, home: homedir(),
    readEnvFile: (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } } });
  return { env: resolved.known ? resolved.env : process.env, known: resolved.known, hosted: true,
    why: resolved.why, resolved };
}

/**
 * Which tree each installed unit's LIVE process is executing.
 *
 * NOT the units' env file, which is the file this verb is about to write — after the write the two
 * agree and the drift is invisible. The running processes are the only witnesses, and they are
 * witnesses precisely because they have not restarted.
 *
 * Every failure to look is carried as a `why` rather than dropped, so `movePosture` can tell a box
 * with nothing running from a box this command could not read.
 */
function runningTrees({ show = showUnit, read = readFileSync, exists = existsSync } = {}) {
  // DEDUPED: `SERVER_INSTALL_SET` already carries the client door, and listing it twice put the same
  // unit in the reader's could-not-look sentence twice — visible in the first drive of this.
  return [...new Set([...SERVER_INSTALL_SET, CLIENT_DOOR_UNIT])].map((unit) => {
    const unitPath = join(UNIT_DIR, unit);
    const unitText = exists(unitPath) ? read(unitPath, "utf8") : null;
    if (unitText == null) return { unit, cmdline: null, unitText: null, why: "the unit is not installed here" };
    const { fields, error } = show(unit, ["MainPID"]);
    if (error) return { unit, cmdline: null, unitText, why: `systemctl could not be asked (${systemdSaid(error)})` };
    const pid = Number(fields?.MainPID ?? 0);
    if (!pid) return { unit, cmdline: null, unitText, why: "it is not running" };
    // The process's OWN command line. `/proc` is Linux-only and that is stated rather than worked
    // around: on a box without it this reads as a could-not-look, which is the honest answer.
    try { return { unit, cmdline: read(`/proc/${pid}/cmdline`, "utf8"), unitText, why: null }; }
    catch (e) { return { unit, cmdline: null, unitText, why: `/proc/${pid}/cmdline: ${e.code ?? e.message}` }; }
  });
}

/** What this deployment has to offer, read once and handed to the pure resolver. */
function deploymentHas(env = process.env) {
  const door = clientDoorState({ env, unitDir: UNIT_DIR, exists: existsSync });
  return {
    // EVERY SHAPE, RESOLVED ONCE. A row picks its own; nothing here knows a client's name.
    stdioRoutes: Object.fromEntries(Object.keys(STDIO_SHAPES).map((shape) =>
      [shape, stdioConnectFor(shape, { workDir: env.CLEAROTRON_WORK_DIR || null, reportsDir: env.CLEAROTRON_REPORTS_DIR || null, wsl: wslTarget({ env }) })])),
    wsl: isWsl({ env }),
    nameClaude: claudeNamer(env),
    // WHERE THE DOOR BINDS — not an address handed to any assistant. It is the loopback address the
    // unit listens on, and `enablePlan` needs it to write the unit. It used to be passed to the
    // resolver as `localAddress` and served to Cowork as somewhere to connect, which is the false
    // offer §3 refutes: no assistant reaches a loopback address, whatever machine
    // it appears to run on. Renamed so that reading it as a connect address takes a deliberate act.
    doorBindAddress: clientDoorAddress(env),
    // THE ONE ADDRESS ANY ASSISTANT IS EVER GIVEN.
    publicAddress: env.CLEAROTRON_CLIENT_MCP_URL || null,
    port: clientDoorPort(env),
    // THE IDENTITY THE INSTALL ALREADY ESTABLISHED. An earlier cut invented a variable for this, and the
    // tree already had one: `bin/start.mjs` resolves the local operator as
    // `PORTAL_LOCAL_USER || <whoami>@localhost` and writes the grants file against it. Inventing a second
    // name for the same person would have produced a key issued to an identity the guest list never heard
    // of — the enrolment refusal firing on a mismatch the product created itself.
    operator: env.PORTAL_LOCAL_USER || `${userInfo().username}@localhost`,
  };
}

/**
 * Can this machine actually listen there? Asked by BINDING, because that is the only answer that is not
 * a guess — and because the port being answered by somebody ELSE'S process is the case that fooled a
 * reader once already (measured 2026-08-31: 18811 held by another user's client face, my own unit
 * crash-looping beside it, and a listening socket reading as proof the door was up).
 */
function portIsFree(port) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

/**
 * WHOSE socket is on this port — F39, the question `portIsFree` was standing in for.
 *
 * Binding answers "could I listen here", which on a `--background` install is permanently NO, because
 * our own door is already listening. That refused every time on a correctly configured machine and the
 * workaround was to stop a healthy service so this verb could prove it could have started one.
 *
 * FOUR-VALUED, because the four states want four different responses:
 *   free     — nothing is there.
 *   ours     — our own door unit is up and this is its port. The state this verb is trying to REACH.
 *   stranger — something answers and it is not ours. The 2026-08-31 incident, still refused.
 *   unknown  — we could not ask systemd. Never a refusal: a reader that failed must not block a
 *              machine that is probably correct, which is how the permanent refusal came to exist.
 *
 * @param {number} port
 * @param {boolean} bound  whether a test bind succeeded (nothing is listening)
 */
function portOwnerOf(port, bound) {
  if (bound) return "free";
  // Something holds it. Ask systemd whether the holder is our own door, rather than inferring from the
  // port number — the port answering was never proof of whose process it is, which is the whole lesson
  // of the incident this check was written for.
  const { fields: state, error } = showUnit(CLIENT_DOOR_UNIT, ["ActiveState", "SubState"]);
  // "unknown" IS this function's could-not-look and it keeps that meaning here: the caller already
  // treats it as "do not decide", which is the right answer whether the bus was missing or systemd
  // simply had nothing to say. What changed is that it is no longer reached by a shell that HAD a
  // derivable bus and was never given it.
  if (error) return "unknown";
  if (!state || state.ActiveState === undefined) return "unknown";
  const up = state.ActiveState === "active" && state.SubState === "running";
  if (!up) return "stranger";
  // Our door is up. Is THIS the port it was configured to listen on? The unit's env is the authority,
  // not this shell's — same root as F40, and asking the wrong file here would hand back "stranger" for
  // our own healthy door on any install whose port is not the default.
  const running = runningEnv();
  const configured = clientDoorPort(running.env);
  if (!running.known) return "unknown";
  return configured === port ? "ours" : "stranger";
}

/**
 * Read properties off a user unit — the ONE place this file asks systemd anything read-only.
 *
 * ── WHY IT EXISTS (criterion 3) ──────────────────────────────────────────────────────────────────────
 *
 * Two readers here called `systemctl --user show` directly and neither did what the WRITERS in this
 * same file already do: neither passed `userBusEnv()`, so both failed in exactly the shell the
 * refusal report was filed about, and neither captured stderr, so systemd's own "Failed to connect to bus" went
 * straight past the reader with no remedy beside it.
 *
 * The writers were fixed and these were missed, which made the product WORSE on this path rather than
 * better: the message used to name systemd and now it named the door. Driven on a real box by the test
 * lane — the door was `active` and `connect` said it was not open.
 *
 * `error` is carried out rather than swallowed, so each caller decides what its own could-not-look
 * means. Collapsing that into the caller's ordinary negative answer is the entire defect.
 */
export function showUnit(name, props, { run = execFileSync } = {}) {
  const args = ["--user", "show", name];
  for (const p of props) args.push("-p", p);
  try {
    const out = run("systemctl", args,
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: userBusEnv() });
    return { fields: Object.fromEntries(out.trim().split("\n").map((l) => l.split("="))), error: null };
  } catch (e) { return { fields: null, error: e }; }
}

/**
 * Run `fn` with the signing secret in the environment when this shell did not carry one.
 *
 * PUT BACK AFTERWARDS, INCLUDING ON A THROW. A secret left in `process.env` outlives the one call that
 * needed it and reaches every child this process spawns from then on — and `connect` spawns systemctl.
 */
/**
 * The signing secret to mint with when this shell does not carry one — read from the install's env file.
 *
 * Returns "" when the shell already has one (nothing to supply) and "" when the file has none either.
 * The value is never logged and never returned to a caller that prints; its one use is the environment
 * of a single `mintToken` call.
 */
export function secretForMint({ shellEnv = process.env, envPath, read = readFileSync, exists = existsSync } = {}) {
  if (String(shellEnv?.TRADEMARK_MCP_TOKEN_SECRET ?? "").trim()) return "";
  if (!envPath || !exists(envPath)) return "";
  const m = /^[ \t]*TRADEMARK_MCP_TOKEN_SECRET[ \t]*=[ \t]*(\S.*)$/m.exec(String(read(envPath, "utf8")));
  if (!m) return "";
  return m[1].trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
}

export function withSecret(value, fn, { env = process.env } = {}) {
  if (!value) return fn();
  const had = Object.hasOwn(env, "TRADEMARK_MCP_TOKEN_SECRET");
  const saved = env.TRADEMARK_MCP_TOKEN_SECRET;
  env.TRADEMARK_MCP_TOKEN_SECRET = value;
  try { return fn(); }
  finally { if (had) env.TRADEMARK_MCP_TOKEN_SECRET = saved; else delete env.TRADEMARK_MCP_TOKEN_SECRET; }
}

/** A blocking pause, so the health check below asks about a door that has had time to fail. */
const settle = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Is the unit STILL up? Not "was the start accepted".
 *
 * `Type=simple` marks a unit active the instant it forks, so a door that exits on its first line reports
 * healthy for about a second. This settles, then asks the ONE authority — `unitHealthVerdict` — rather
 * than keeping a second opinion here.
 *
 * IT USED TO REQUIRE `NRestarts === "0"` AS WELL, and that was the same defect fixed
 * in the health check of `start --background`, left standing on this path (2203). NRestarts is a
 * LIFETIME counter: a door that crash-looped, was fixed, and has served ever since reads
 * `active/running` carrying a permanent non-zero count, because systemd's own auto-restart increments
 * it and nothing on this path clears it. So `connect` refused to call a recovered door healthy —
 * forever, on any box whose door has ever gone down once — on the path a client takes to get enrolled.
 * The comment that justified it said "a restart counter above zero means it has already died at least
 * once, whatever it says right now", which is TRUE and is exactly the wrong question: what was asked
 * is whether the door works now.
 *
 * A door failing now is still caught, and by the field that means it: a looping unit reads
 * `activating/auto-restart`, never `active/running`.
 *
 * NO `type` IS PASSED, AND THAT IS CHECKED RATHER THAN ASSUMED. `unitHealthVerdict` judges a oneshot by
 * being ENABLED and everything else by the state pair, so a oneshot reaching here with the default
 * would be judged against a pair it can never satisfy. There is exactly one call site: this function is
 * handed to `shared/client-door.mjs` as `io.unitIsHealthy` (below), and the one caller there invokes it
 * with `CLIENT_DOOR_UNIT` — a `Type=simple` door. If a second caller ever passes a member of
 * `SERVER_INSTALL_SET`, this needs the unit's declared type, not this default.
 */
export function unitIsHealthy(name, { show = showUnit, pause = settle } = {}) {
  pause(3000);
  const { fields: f, error } = show(name, ["ActiveState", "SubState", "NRestarts"]);
  if (error) {
    // ── A BUS THAT COULD NOT BE REACHED IS NOT A DOOR THAT IS DOWN ────────────────────────────────
    //
    // Returning false here is what made the operator worse off than before that fix.
    // The caller renders false as "the door is not open, so no key was issued" — a confident, wrong,
    // client-facing sentence about a door that is `active`, with the real cause discarded. And it is
    // reachable on the ordinary path: a box whose door is already installed and running never calls
    // daemon-reload or enable, so THESE two reads are the only things that touch the bus, and the
    // writers' remedy never fires.
    //
    // So a bus failure is raised with the remedy the writers already give, and everything else keeps
    // the old answer — a unit systemd knows about and calls dead is genuinely not healthy.
    if (looksLikeBusFailure(systemdSaid(error))) throw systemdFailure(error, { step: "health-check", unit: name });
    return false;
  }
  return unitHealthVerdict({ activeState: f.ActiveState, subState: f.SubState, nRestarts: f.NRestarts }).ok;
}

/** Turn the door on. Only reached because the chosen assistant cannot work without it. */
function enableTheDoor({ have, identity, client = null, dryRun, portFree, portOwner = null, env = process.env, envKnown = true,
  allowMove = false, trees = runningTrees }) {
  // F36 — whether this door is reachable from outside is a FACT we hold, so the sentence answers to it
  // rather than being printed unconditionally. `publicAddress` comes from the units' environment now
  // (F40), which is the only place it was ever true.
  const reach = { publicAddress: have.publicAddress, reachabilityKnown: envKnown };
  // Resolved HERE because it reads a file, and handed to the pure planner as a fact. A door this verb
  // opens for an identity that is granted nothing is a credential with no reach.
  //
  // ENROLLED MEANS A PERSON WITH ACCESS SOMEWHERE, asked of the resolver the door itself reads. The
  // flat company list could not say it: a person whose only reach is their organisation's Generic holds
  // no company, and read as enrolled in nothing. No grants file answers "*", as it always has.
  let granted;
  try {
    const grants = loadGrants();
    const person = grants ? resolvePerson(identity, grants) : null;
    granted = !grants ? "*" : !person ? [] : person.accounts === "*" ? "*"
      : [...person.accounts, ...(person.genericOrgs.length ? ["generic"] : [])];
  } catch { granted = undefined; }
  // The env file the UNIT reads, not this shell — found by the drive: a shell-exported secret passed
  // every plan check while the door died at birth reading an env file that lacked it.
  // ── THE PLAN CHECKED THE FILE AND THE MINT READ THE SHELL ─────────────────────────────────────────
  //
  // `unitEnvHasSecret` below asks the UNIT'S ENV FILE, which is the right question for the DOOR: a
  // process reads its environment at start, so a secret that is only in this shell is one the door
  // never sees. But the MINT happens in this process, and `mintToken` reads `process.env` — so on a
  // hosted install, where the installer wrote the secret to the file and the operator's shell has
  // never exported it, `connect` planned perfectly and then died with "TRADEMARK_MCP_TOKEN_SECRET
  // unset" about a secret that IS set. Two authorities for one value, and the failure lands after the
  // units are placed.
  //
  // So the mint takes the union: this shell if it has one, else the file the plan just read. The value
  // is never printed and never leaves this process — it goes into the environment for the length of
  // one mint and is put back.
  const fileSecret = secretForMint({ shellEnv: process.env, envPath: ENV_PATH });
  const unitEnvHasSecret = existsSync(ENV_PATH)
    ? /^[ \t]*TRADEMARK_MCP_TOKEN_SECRET[ \t]*=[ \t]*\S/m.test(readFileSync(ENV_PATH, "utf8"))
    : false;
  const plan = enablePlan({ env, address: have.doorBindAddress, identity,
    grantedAccounts: granted, checkoutDir: REPO, denylistPath: DENYLIST_PATH, unitEnvHasSecret,
    portIsFree: (p) => (p === have.port ? portFree : false),
    // F39 — whose socket, not merely whether we could take it. Only the port we actually want is
    // answerable; any other is left to the bind result, which is what it was always based on.
    portOwner: (p) => (p === have.port ? (portOwner ?? (portFree ? "free" : "stranger")) : "stranger") });
  if (!plan.possible) return { ok: false, blockers: plan.blockers, fix: plan.fix };

  // ── A MACHINE-WIDE SETTING IS NOT THIS VERB'S TO MOVE IN SILENCE ───────────────────────────────────
  //
  // `plan.settings` carries CLEAROTRON_CHECKOUT_DIR set to THIS checkout, and `setEnvValue` replaces
  // rather than preserves — so running this from a worktree repoints every unit's ExecStart and the
  // deploy timer's fast-forward target. The comment at the settings site claimed the opposite about
  // its own helper; the behaviour, driven, is a silent move.
  //
  // Refusing needs the live processes, and a box that cannot be read gets a warning rather than a
  // refusal: a could-not-look must not become a verdict in either direction.
  const move = checkoutMove(env.CLEAROTRON_CHECKOUT_DIR, REPO);
  const posture = movePosture({ move, running: trees() });
  const moveSays = [...describeMove(move), ...describeConflict(posture, move)];
  if (posture.state === "conflict" && !allowMove) {
    const trees_ = [...new Set(posture.conflicts.map((c) => c.tree))].join(", ");
    return { ok: false, moveSays,
      blockers: [{
        why: `services on this box are executing from ${trees_}, and this would repoint the install at `
          + `${move.to} — they keep working until they restart and then cannot start at all`,
        fix: "run this from the checkout the box is deployed from, or restart the services onto this "
          + "one first; `--allow-checkout-move` writes it anyway" }] };
  }

  if (dryRun) return { ok: true, dryRun: true, moveSays, says: describeChange(plan, { applied: false, ...reach }), would: plan.steps.map((s) => s.what) };

  const applied = applyEnablePlan(plan, {
    envPath: ENV_PATH,
    readEnv: (p) => (existsSync(p) ? readFileSync(p, "utf8") : ""),
    writeEnv: (p, t) => writeFileSync(p, t, { mode: 0o600 }),
    ensureDenylist: (p) => {
      mkdirSync(dirname(p), { recursive: true });
      if (!existsSync(p)) writeFileSync(p, "# Revoked key ids, one jti per line. Written by `clearotron disconnect`; read on every key check.\n", { mode: 0o600 });
    },
    installUnit: (name) => {
      mkdirSync(UNIT_DIR, { recursive: true });
      copyFileSync(join(REPO, "driver", "systemd", name), join(UNIT_DIR, name));
      // — A BUS-LESS SHELL IS THE COMMON WAY TO RUN THIS, NOT AN EDGE CASE.
      //
      // Under `su` or `sudo -u` there is no login session, so XDG_RUNTIME_DIR and
      // DBUS_SESSION_BUS_ADDRESS are unset and `systemctl --user` dies with "Failed to connect to bus".
      // The owner met it on his first real connect. What it printed was `Command failed: systemctl
      // --user daemon-reload` — an error naming the command that failed and nothing a reader can act on,
      // at the end of a flow that had ALREADY written the env file and the denylist.
      //
      // The runtime dir is derivable, so derive it rather than asking: /run/user/<uid> is where the bus
      // lives when a session exists at all. If it does not, say the two exports by name — that is the
      // whole remedy, and printing it costs nothing next to a reader who has to find it.
      // stderr is CAPTURED, not discarded. `stdio: "ignore"` threw away systemd's own explanation, which
      // is the whole reason this printed a command name and nothing a reader could act on.
      try { execFileSync("systemctl", ["--user", "daemon-reload"], { ...CAPTURE_STDERR, env: userBusEnv() }); }
      catch (e) { throw systemdFailure(e, { step: "daemon-reload" }); }
    },
    // The same bus, for the same reason — a connect that reloads and then dies on enable has moved the
    // failure one line without helping anybody.
    startUnit: (name) => {
      try { execFileSync("systemctl", ["--user", "enable", "--now", name], { ...CAPTURE_STDERR, env: userBusEnv() }); }
      catch (e) { throw systemdFailure(e, { step: "enable", unit: name }); }
    },
    unitIsHealthy,
    // Minted in-process so the credential never crosses a shell, an argv or a pipe on its way back.
    mint: (spec) => withSecret(fileSecret, () => mintToken({ ...spec, ttlSec: 90 * 24 * 3600 })),
  });

  // ── THE LEDGER LINE: the id is written down, the key never is ─────────────
  //
  // Recorded AFTER the mint succeeded and BEFORE the key is shown, because the record is what makes
  // `clearotron disconnect` able to revoke it. The jti is read from our own mint's output (`tokenId`
  // parses, it never authenticates); the token value goes nowhere near the file. A failed record is
  // said OUT LOUD with the fallback that still works — silence here would leave a key that outlives
  // every teardown with nothing anywhere saying it exists, which is this issue's own complaint.
  let recordNote = null;
  const id = tokenId(applied.key);
  if (!id) {
    recordNote = "This key's id could not be read, so it was NOT recorded — `clearotron disconnect` cannot revoke it; it dies only at its own expiry.";
  } else {
    try {
      // ── THE TRUE CAUSE, NOT WHATEVER THREW ─────────────────────────────────────────────────────
      //
      // With no grants file configured this reached `atomicWrite(undefined, …)` and the reader got a
      // raw Node type error inside a client-facing sentence — a live key, outside `disconnect`'s
      // reach, explained by a stack-trace fragment. The setting is the cause and it has a name.
      const grantsPath = envFrom(process.env, "CLEAROTRON_ACCESS_FILE");
      if (!grantsPath) {
        throw new Error("CLEAROTRON_ACCESS_FILE is not set, so this install has no file to record it in");
      }
      // Under the one lock every writer of the file takes (driver/grants-file.mjs), read and written together.
      editGrantsFile((g) => recordConnectKey(g, { jti: id.jti, sub: identity, client, exp: id.exp }), { path: grantsPath });
    } catch (e) {
      recordNote = `The key was issued but its id could not be recorded (${e.message}) — \`clearotron disconnect\` will not know about it; revoke it by adding jti ${id.jti} to the denylist by hand.`;
    }
  }
  return { ok: true, says: describeChange(plan, { applied: true, ...reach }), recordNote, ...applied };
}

/**
 * @param {object} a
 * @param {{env: object, known: boolean, hosted: boolean}} a.running  the UNITS' environment, resolved
 *   once by main() and handed down. A PARAMETER, not a second resolution: reading the unit files twice
 *   per invocation would be waste, and re-resolving here is how the two halves of one answer drift.
 *   It was neither — `running` was read from main()'s scope, which threw ReferenceError on every served
 *   http client.  — F40's own defect, one function along.
 */
async function render(offer, have, { dryRun, running, allowMove = false }) {
  say("");
  say(`  ${offer.client.name}`);
  say("");

  // NOT A BUTTON (owner, 2026-08-31): "it reads as unavailable with one plain sentence on why and what
  // would change it, and it does not expand into instructions for a thing that will not work."
  if (!offer.served) {
    say(`  Not available here — ${offer.reason}.`);
    say(`  What would change it: ${offer.fix}.`);
  // The operator's half, printed only HERE. The same row's `fix` renders on the arriving portal page,
  // where six words including "address" are refused outright, so the actionable detail cannot live in
  // it — and a terminal reader who is handed only "whoever installed it can" is handed nothing, since
  // they ARE whoever installed it ( — F30).
  if (offer.operatorFix) say(`  You are that person: ${offer.operatorFix}.`);
    return 1;
  }

  if (offer.route === "disk") {
    // THE ROW'S OWN STEPS, and nothing written here. A command and a settings block are not the same
    // instruction — saying "run this" over a TOML block is how a reader pastes four lines into a shell —
    // and the steps already say which each one is and where it goes.
    printSteps(offer, null);
    say("");
    say(`  ${offer.note}`);
    return 0;
  }

  // ── AN ADDRESS ROUTE ALWAYS MINTS NOW (ruling 2026-09-03,) ─────────────
  //
  // This used to be `if (offer.enables)` — mint only when the row said the door still had to be turned
  // on. Under settled point 2 the door auto-starts, so no row asks for that any more and every offer
  // carries `enables: null`.
  //
  // THAT IS NOT A HARMLESS DEAD KEY, AND IT WAS MEASURED RATHER THAN PREDICTED. With every row null
  // this branch stops firing, `key` is never assigned, and the verb prints an address with NO KEY —
  // while the connector refuses every caller who does not hold one. Driven on `45dc0d3`: all four http
  // rows come back `served: true`, address present, `enables: null`, and `key` is assigned nowhere
  // else in this file. A reader is handed an address that cannot be used, and nothing says so.
  //
  // The condition is the ROUTE now, which is the fact this branch was always about: an address route
  // needs a credential. `enables` is left in the data where the portal lane put it — nothing reads it
  // here any more, and deleting the key is cleanup that rides its own change, not this one.
  //
  // `enableTheDoor` keeps its name and its work. Writing the settings and installing the unit are
  // idempotent against an install that already has both, and doing them here means a box whose install
  // predates the auto-start ruling is repaired by the verb a reader was going to run anyway.
  let key = null;
  if (offer.route === "public-http") {
    const identity = have.operator;
    const bound = await portIsFree(have.port);
    const r = enableTheDoor({ have, identity, client: offer.client.id, dryRun, env: running.env,
      envKnown: running.known, portFree: bound, portOwner: portOwnerOf(have.port, bound), allowMove });
    // SAID BEFORE THE OUTCOME, whichever way it goes: a reader who is about to be
    // told the door is open needs to have already read that the deployment moved trees to open it.
    for (const line of r.moveSays ?? []) say(line);
    if (!r.ok) {
      // One finding, one remedy, on its own line. A list of reasons above a single fix invites the
      // reader to apply that fix to the reason it does not answer.
      say("  Not available yet:");
      for (const b of r.blockers) { say(`    · ${b.why}`); say(`      What would change it: ${b.fix}.`); }
      return 1;
    }
    if (r.dryRun) {
      say("  (dry run — nothing was changed)");
      for (const w of r.would) say(`    would ${w}`);
      say("");
      for (const line of r.says) say(`  ${line}`);
      return 0;
    }
    key = r.key;
    // AFTER THE FACT, no step — and in the door module's own words, not a second set written here.
    // A sentence about what was just opened, kept in two places, is the one that must not drift.
    for (const line of r.says) say(`  ${line}`);
    if (r.recordNote) say(`  ${r.recordNote}`);
    say("");
  }

  say(`  Address:  ${offer.address}`);
  // Printed once, stored nowhere — and only here when no step hands it over. A step whose copy carries
  // the key prints it inside the line the reader pastes, which is the one place it is needed.
  const keyInSteps = (offer.steps ?? []).some((s) => s.copy?.kind === "secret");
  if (key && !keyInSteps) say(`  Key:      ${key}`);
  printSteps(offer, key);
  say("");
  say(`  ${offer.note}`);
  return 0;
}

/**
 * The offer's own steps, numbered, with each copy printed under the step that hands it over.
 *
 * ── AND WHERE TO PUT THEM ( — F35) ───────────────────────────────────────
 *
 * The owner was left with two strings and no destination: *"I don't know how to connect it in Claude
 * Cowork with those details."* The steps were DEFINED IN THE PRODUCT the whole time and this verb simply
 * never printed them. Nothing is authored here; a second set of instructions written at the CLI would
 * drift from the page's, which is the defect connect-clients-are-data exists against. A secret copy is
 * printed with the key this press minted put in its slot — the page does the same substitution into the
 * clipboard — and with no key (a dry run) the step prints and its copy does not.
 */
function printSteps(offer, key) {
  if (offer.steps?.length) {
    say("");
    say(`  In ${offer.client?.name ?? "your assistant"}:`);
    offer.steps.forEach((step, n) => {
      say(`    ${n + 1}. ${plainStep(step.text)}`);
      const c = step.copy;
      const text = !c ? null : c.kind === "secret" ? (key ? c.template.split(c.slot).join(key) : null) : c.text;
      if (text) { say(""); for (const line of text.split("\n")) say(`         ${line}`); say(""); }
      if (step.hint) say(`       ${plainStep(step.hint)}`);
    });
  }
}

/**
 * What a demo has to offer an assistant on this machine: every stdio shape, resolved once against the demo's own folders and
 * flag. The program is the demo's own copy where it has one, as the demo's start names it; otherwise the one running this.
 */
function demoHave(at) {
  const paths = installPaths(at);
  const plan = demoProgramPlan({ base: at });
  const program = plan?.current ? { installRoot: plan.root } : {};
  return {
    stdioRoutes: Object.fromEntries(Object.keys(STDIO_SHAPES).map((shape) =>
      [shape, stdioConnectFor(shape, { ...program, workDir: paths.workspace, reportsDir: paths.pool, wsl: wslTarget(), demo: true })])),
    wsl: isWsl(),
    nameClaude: claudeNamer(),
    demo: true,
  };
}

/** THE QUESTION, IN THE READER'S WORDS: which assistant they want to use, the one thing they know for certain. */
async function askWhichAssistant() {
  say("");
  say("  Which assistant do you want to use?");
  say("");
  CONNECT_CLIENTS.forEach((c, n) => say(`    ${n + 1}) ${c.name}`));
  say("");
  requireInteractive({ verb: "connect" });
  const rl = createInterface({ input: stdin, output: stdout });
  let chosen = null;
  try {
    const answer = (await rl.question(`  1-${CONNECT_CLIENTS.length}: `)).trim();
    chosen = CONNECT_CLIENTS[Number(answer) - 1] ?? clientById(answer);
  } finally { rl.close(); }
  if (!chosen) { console.error("connect: not one of the listed assistants."); process.exit(2); }
  return chosen;
}

/**
 * ── A RUNNING DEMO, NAMED BY ITS FOLDER (owner, 2026-09-19) ─────────────────────────────────────────
 *
 * The demo is how a newcomer meets the product, and the next thing they ask an assistant is to connect.
 * The route that works is the demo's own client door with an account key, and reaching it took a key
 * issued by hand and an address read out of the startup log. This does both: it finds the demo that is
 * running from that folder, mints a key with the demo's own secret for the demo's one user, and prints
 * the address and the key, and nothing else is changed. No unit is written and no setting touched: the
 * demo's door is already open, and everything of the demo goes when it stops.
 *
 * The address route's steps are not printed. They are written for a door behind a sign-in service,
 * reached over the web, and a demo's door is on this machine and takes the key instead.
 */
async function connectDemo({ base, dryRun, client = null, route = null, running = readRunning(), ask = askWhichAssistant } = {}) {
  const at = resolve(base);
  const prefix = invocationPrefix();
  const demo = running.find((r) => r.demo && resolve(String(r.base ?? "")) === at);
  if (!demo) {
    say("");
    say(`  Not available here — no demo is running from ${at}.`);
    say(`  What would change it: start it with \`${prefix}clearotron demo --base ${/\s/.test(at) ? `"${at}"` : at}\`, then run this again.`);
    return 1;
  }
  // ── EACH ASSISTANT ITS OWN FORM, BOUND TO THE DEMO (design, 2026-11-05) ─────────────────────────────
  //
  // The demo's start names Claude Code's line only, so a reader with another assistant had nothing to run.
  // This asks which assistant, as the plain command does, and hands it the form its row already has, bound
  // to the demo: its own program, work folder, reports folder and demo flag, under the demo's own server
  // name, so a real install's connection beside it is left as it is. The key route above is `--where
  // elsewhere`, which the demo's client-door line names.
  if (route !== "public-http") {
    const chosen = client ?? await ask();
    const have = demoHave(at);
    return await render(whatItNeeds(chosen, have, "disk"), have, { dryRun, running: { env: {}, known: false } });
  }
  say("");
  if (client) { say(`  ${client.name}`); say(""); }
  if (!demo.ports?.client) {
    say(`  Not available here — the demo running from ${at} has no client door open.`);
    say("  What would change it: stop the demo and start it again; its output says why the door did not start.");
    return 1;
  }
  const address = `http://${!demo.host || demo.host === "0.0.0.0" ? "127.0.0.1" : demo.host}:${demo.ports.client}/mcp`;
  const credentialPath = join(at, INSTALL_CREDENTIAL_FILE);
  let email = "demo@localhost";
  try { email = readLocalCredential(credentialPath)?.email || email; } catch { /* the demo's own user stands */ }
  if (dryRun) {
    say("  (dry run — nothing was changed)");
    say(`  Address:  ${address}`);
    return 0;
  }
  let secret = "";
  try { secret = readFileSync(demoTokenSecretPath(at), "utf8").trim(); } catch { /* said below */ }
  if (!secret) {
    say(`  Not available here — the demo running from ${at} keeps no key secret this command can read.`);
    say("  What would change it: run this as the user who started the demo.");
    return 1;
  }
  const key = withSecret(secret, () => mintToken({ scope: "account", sub: email, ttlSec: 90 * 24 * 3600 }));
  say(`  ${keyPurposeLine({ email, brand: BRAND.name, reset: passphraseResetCommand({ prefix, credentialPath }) })}`);
  say("");
  say(`  Address:  ${address}`);
  say(`  Key:      ${key}`);
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  // `--help` IS ANSWERED, not rejected. Running this bare drops the reader into a question, so "run it
  // with no arguments to see what it does" — which is what the dispatcher says for a verb that answers
  // no help of its own — is advice that leads somewhere else entirely.
  if (argv.includes("--help") || argv.includes("-h")) {
    say("");
    say("  clearotron connect — connect the assistant you already use.");
    say("");
    say("  Run it with no options and it asks which assistant, then does whatever that one needs:");
    say("  a command to run, or a connector on this machine and a key. You are not asked to choose");
    say("  a transport, an address or a port — which one you need is a fact about your assistant,");
    say("  not about you.");
    say("");
    say("    --client <name>   skip the question (see --list for the names)");
    say("    --where here      your assistant runs on this machine: it starts the software itself");
    say("    --where elsewhere your assistant runs somewhere else and reaches this install over the");
    say("                      internet, with a key made for you now");
    say("    --list            the assistants this build knows");
    say("    --dry-run         say what would change, change nothing");
    say("    --base <dir>      a running demo's folder: connect your assistant to that demo. With");
    say("                      --where elsewhere, mint a key for its client door, and print both");
    say("    --allow-checkout-move");
    say("                      write this checkout's path even though services are running from");
    say("                      another one. Every unit's ExecStart follows that value, so the ones");
    say("                      that have not restarted keep working and then cannot start again.");
    say("");
    return 0;
  }
  const known = new Set(["--client", "--where", "--list", "--dry-run", "--base", "--allow-checkout-move", "--help", "-h"]);
  const unknown = argv.filter((a) => a.startsWith("--") && !known.has(a));
  if (unknown.length) {
    console.error(`connect: unrecognised flag(s): ${unknown.join(", ")}`);
    console.error(`  This build accepts: ${[...known].join(" ")}`);
    process.exit(2);
  }
  const dryRun = argv.includes("--dry-run");
  const w = argv.indexOf("--where");
  if (w >= 0 && !Object.hasOwn(WHERE_FLAG, argv[w + 1] ?? "")) {
    console.error(`connect: --where takes one of: ${Object.keys(WHERE_FLAG).join(", ")}`);
    process.exit(2);
  }
  let route = w >= 0 ? WHERE_FLAG[argv[w + 1]] : null;
  const b = argv.indexOf("--base");
  if (b >= 0) {
    const base = argv[b + 1];
    if (!base || base.startsWith("--")) { console.error("connect: --base needs the demo's folder."); process.exit(2); }
    // `--list` NEEDS NO ANSWER, as the refusal for a missing terminal says, so it is answered here too.
    if (argv.includes("--list")) { for (const x of CONNECT_CLIENTS) say(`  ${x.id.padEnd(16)} ${x.name}`); return 0; }
    const c = argv.indexOf("--client");
    const named = c >= 0 ? clientById(argv[c + 1]) : null;
    if (c >= 0 && !named) {
      console.error(`connect: no such assistant "${argv[c + 1]}". One of: ${CONNECT_CLIENTS.map((x) => x.id).join(", ")}`);
      process.exit(2);
    }
    return await connectDemo({ base, dryRun, client: named, route });
  }
  // F40 — reason about the RUNNING product from the units' own environment, not this CLI's env file.
  const running = runningEnv();
  const have = deploymentHas(running.env);
  // AND SAY SO WHEN WE CANNOT LOOK, rather than refusing on a default we inferred. The acceptance
  // criterion names this case explicitly: a command that reasons about the running product resolves
  // the units' environment, or says it could not. Every refusal below is about configuration, and a
  // refusal built on an unread environment is exactly the one the owner spent the leg working around.
  if (running.hosted && !running.known) {
    say("");
    say(`  ⚠ ${couldNotDetermine("this install's configuration", running.resolved)}`);
    say(`    The units are installed, so what follows is read from this command's own environment`);
    say(`    (${ENV_PATH} is what they load). Treat any refusal below as unconfirmed.`);
  }

  if (argv.includes("--list")) {
    for (const c of CONNECT_CLIENTS) say(`  ${c.id.padEnd(16)} ${c.name}`);
    return 0;
  }

  const i = argv.indexOf("--client");
  let chosen = i >= 0 ? clientById(argv[i + 1]) : null;
  if (i >= 0 && !chosen) {
    console.error(`connect: no such assistant "${argv[i + 1]}". One of: ${CONNECT_CLIENTS.map((c) => c.id).join(", ")}`);
    process.exit(2);
  }

  if (!chosen) {
    // Not "which transport", not "is this deployment hosted": which assistant (askWhichAssistant).
    chosen = await askWhichAssistant();
    // THE SECOND QUESTION, ASKED ONLY WHEN IT HAS TWO ANSWERS — the page's own, in the terminal's words.
    // Where only one route is served here, asking would offer a choice whose other half cannot work.
    const both = ["disk", "public-http"].filter((r) => whatItNeeds(chosen, have, r)?.served);
    if (!route && both.length > 1) {
      say("");
      say("  Where does it run?");
      say("");
      say("    1) On this machine — it starts the software itself, nothing to open up");
      say("    2) Somewhere else — it reaches this install over the internet, with a key made for you now");
      say("");
      const rl2 = createInterface({ input: stdin, output: stdout });
      try {
        const answer = (await rl2.question("  1-2: ")).trim();
        route = answer === "1" ? "disk" : answer === "2" ? "public-http" : null;
      } finally { rl2.close(); }
      if (!route) { console.error("connect: answer 1 or 2."); process.exit(2); }
    }
    route ??= both[0] ?? chosen.lead;
  }

  // NAMED WITHOUT --where: the route this id had before every row took both, so a scripted
  // `--client cowork` still mints a key and `--client codex` still prints a settings block.
  route ??= leadRouteFor(argv[i + 1]);
  return await render(whatItNeeds(chosen, have, route), have, { dryRun, running, allowMove: argv.includes("--allow-checkout-move") });
}

// THE DISPATCH RUNS ONLY WHEN THIS FILE IS THE COMMAND. Without the guard, importing
// this module to drive one of its message helpers RUNS THE WHOLE VERB — the arm for the half-applied
// failure path opened an interactive prompt and hung the suite. `bin/clearotron.mjs` carries the same
// guard for the same reason, written up there: "importing it to read the verb table would DISPATCH".
//
// Ten other files under bin/ still lack it. That is a class, filed separately rather than
// swept in here — each one needs verifying that it still runs as a command.
if (isEntrypoint(import.meta.url)) {
  main().then((code) => process.exit(code ?? 0), (e) => { console.error(`connect: ${e.message}`); process.exit(2); });
}

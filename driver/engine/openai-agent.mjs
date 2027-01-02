// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// engine/openai-agent.mjs — the `openai-agent` engine: runs one stage turn as a standalone `codex exec`
// process (OFF any agent gateway), with the SAME streaming stall-watchdog + detached-group-kill the
// anthropic engine uses (both share engine/common.mjs). It is the driver's SECOND provider adapter — the
// proof that CLEAROTRON_AI can switch back-end providers. `runTurn()` returns the driver's normalized
// tuple (engine/CONTRACT.md §1) with a synthesized `json` envelope in the classifier's shape, so every downstream
// classifier in gateway.mjs (payloadText, json.status, isTimeout, isLaneWedge, isOverloaded) works
// UNCHANGED. Single-provider, like the anthropic engine: one run's stages all execute as GPT, so the
// telemetry's model provenance is honest without any cross-provider bookkeeping.
//
// LIVE-UNVERIFIED (grounded in the codex docs + flag corpus, 2026-07; confirmed by the credentialed W5
// run, not on this box): the exact `--json` event stream is pinned from the published schema —
//   {"type":"thread.started","thread_id":…}                    → sessionRef (resume handle)
//   {"type":"turn.completed","usage":{input_tokens,cached_input_tokens,output_tokens}}  → Usage
//   {"type":"item.completed","item":{"type":"agent_message","text":…}}                  → payload text
//   {"type":"turn.failed","error":{"message":…}} / {"type":"error","message":…}         → failure
// Invocation is pinned from the flag corpus: prompt on STDIN via the `-` placeholder, `--json`,
// `--skip-git-repo-check` (neutral non-repo cwd), `--add-dir <runDir>` for the
// stage output, `-m <model>`, `-c model_reasoning_effort=<effort>`, and a per-run `CODEX_HOME` holding a
// rendered config.toml (mcp_servers + developer_instructions + the stage's permission profile, which is
// codex's sandbox here) + (subscription) a seeded auth.json. CLEAROTRON_CODEX_SANDBOX_BYPASS=1 swaps that
// profile for `--dangerously-bypass-approvals-and-sandbox` — see buildCodexArgs below for why.

import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, existsSync, rmSync, readFileSync, readdirSync, statSync, symlinkSync, lstatSync, realpathSync } from "node:fs";
import { everyToolCallRefused } from "./tool-refusal.mjs";
import { newSessionRecord, noteCodexEvent, sessionSummary, countTool, streamSink, codexEnding } from "./session-record.mjs";   // what the session went through, beside how it ended
import { writeSecretFile } from "../../shared/secret-file.mjs";   // the rotated login goes back the way every credential is written
import { tmpdir, homedir } from "node:os";
import { join, dirname, sep } from "node:path";
import { runStreamingChild, absolutizeSkillRefs, outputRule, FILE_OUTPUT, EVIDENCE_RULE, buildEnvelope, resolveSpawnCwd, isRecordTool } from "./common.mjs";
import { renderCodexConfigToml } from "./mcp/codex-config.mjs";
import { resolveAuthMode } from "./auth.mjs";
import { sessionSpeed } from "./speed.mjs";   // — whether this session's model can take the speed its run asks for
import { engineEnv, codexCommandWithheld } from "./engine-env.mjs";
import { resolveEngineProgram } from "../driver.config.mjs";   // — the one place that finds the program; it reads every spelling of the setting
import { codexAutoMemory } from "./auto-memory.mjs";

// The same one resolver as the claude adapter (driver.config.mjs resolveEngineProgram), for the same reason:
// the absolute path it found, or what was asked for when it found nothing.
const codexBin = () => { const r = resolveEngineProgram("openai-agent"); return r.resolved ?? r.bin; };

// tier/alias → codex `-m` model id. opus/sonnet/haiku are the driver's abstract tiers (CONTRACT §3). The
// GPT ids are ENV-OVERRIDABLE and default to the vendor's current models — `gpt-6.2-sol` for the judgment
// tier, `gpt-6.1-terra` for the sweep tier and `gpt-6-luna` for the cheap tier (the GPT-6 ladder, below) —
// so an out-of-the-box run uses REAL, current ids rather than invented guesses, and a stage's declared tier
// means the same thing on both engines. Until 2026-10-09 they were `gpt-5.6-sol`, `gpt-5.6-terra` and
// `gpt-5.6-luna`; `sol` was what codex itself reported as its own default (live-probed 2026-07-27:
// `model: gpt-5.6-sol, provider: openai`), which is why the judgment tier kept it.
//
// ── THE GPT-6 LADDER (2026-10-09; the sweep tier moved 2026-10-28, the judgment tier 2026-12-03) ───────
//
// The owner asked for the latest models on both engines, cheaper and faster. The vendor's price list,
// read 2026-10-09 (standard tier, per million tokens in / out): `gpt-6.1-sol` $2 / $10, `gpt-6-luna`
// $0.10 / $0.50, `gpt-6-astra` $10 / $50. The 5.6 ladder it replaced was sol $4 / $20, terra $2 / $12,
// luna $0.20 / $1.20. With no GPT-6 middle model then, the sweep tier shared Sol. `gpt-6.1-terra`
// ($1 / $5, released 2026-10-26) is that middle model, and the owner asked again for the latest models,
// so the sweep tier takes it. Astra is the premium model, neither cheaper nor faster, and is not a rung.
//
// THE JUDGMENT TIER MOVED TO GPT-6.2 SOL on 2026-12-03, on the owner's ruling to use the 6.2 family. The
// vendor's models page and its GPT-6.2 announcement (2026-11-17), read 2026-12-03, name two 6.2 models,
// `gpt-6.2-sol` and `gpt-6.2-astra`, and no 6.2 Terra or Luna, so the sweep and cheap tiers keep the newest
// models in theirs. They name no rolling alias for Codex, so the id is pinned here. The price list, read the
// same day: `gpt-6.2-sol` $2 / $10, as `gpt-6.1-sol` was.
//
// THE CODEX FLOOR MOVES WITH THE JUDGMENT TIER. On ChatGPT-account sign-in (subscription billing) codex
// 0.162.0, 0.162.1, 0.163.0, 0.164.0 and 0.165.0 refuse `gpt-6.2-sol` with a 400 — "not supported when
// using Codex with a ChatGPT account" — and 0.166.0, 0.167.0 and 0.172.0 accept it; 0.166.0 also served
// `gpt-6.1-terra` and `gpt-6-luna`. Measured 2026-12-03 with one-word turns, in testing. Below 0.166.0
// the judgment tier stops at its first stage, so the floor in engine/openai-agent-program.mjs is 0.166.0.
// The floor before was 0.159.0, the oldest release that accepted `gpt-6.1-sol` (0.156.1 to 0.158.0 refused
// it, measured 2026-10-09); `gpt-6.1-terra` needs 0.159.0 or later by the vendor's Codex model page.
//
// The August measurement below still names the symptom to watch for when a tier moves to a cheaper model.
//
// ── THE THREE TIERS MAP ONTO THE CODEX LADDER (ruling 2026-09-02,) ──────────────────────────
//
// Every stage declares a tier — opus / sonnet / haiku — engine-independently. The anthropic engine
// resolves those three declarations onto three models. Until this ruling codex resolved ALL THREE onto
// `gpt-5.6-sol`, so a stage that had declared itself cheap ran top-tier anyway and the declaration
// meant nothing on this engine. Aligning them is the whole change: two string defaults.
//
// The owner's words, deciding it without a prior experiment: *"august 11 was long ago and we changed a
// lot since then. I dont want to re-run an experiment. this is just failing as is."*
//
// ── WHAT MEASURED, WHICH IS STILL TRUE OF THE DAY IT WAS MEASURED ───────────────────────────
//
// is closed and released, and its measurement is NOT withdrawn: on 2026-08-11/12, with
// SWEEP=terra / CHEAP=luna, every codex clearance died on structural-output gates —
// `missing:negative-results`, `no_coverage_status_row`, `named_band_missing` — across 2 scenarios ×
// 3 stage families, and BYTE-IDENTICALLY on retry. That was true of that code and that CLI.
//
// What has changed is not the measurement but everything around it: three weeks of stage-contract
// work, and a codex CLI that has moved several minor versions. The ruling above supersedes the measurement's
// conclusion; it does not erase its evidence. A reader who finds the measurement first must be able to get here.
//
// ── HOW A REGRESSION ANNOUNCES ITSELF — no experiment is scheduled, and none is needed ────────────
//
// If the cheaper tiers cannot hold the contracts, the SAME three gates fire, at the stage that
// produced the bad output rather than at delivery, landing as a `fail` row in `_driver/<stage>.jsonl`.
// The first sonnet- and haiku-declared stages in a clearance are reached within the first few
// dispatches, so the next codex clearance reports the answer early and cheaply.
//
// Stages that would report first: the `transliteration-numeric` and `incumbent-class` register units
// (sonnet/adaptive), then `common-law` and the `common-law-half` seats (haiku/low). The primary-sweep unit
// runs on the judgment tier from 2026-10-30 (PRIMARY_SWEEP_TIER in stages.mjs), so it no longer reports here.
//
// Byte-identical retry remains the tell if it does happen: a model that is INCAPABLE of a contract is
// not flaky at it, so no retry budget and no temperature reaches it, and the failure surfaces as a
// STAGE GATE — it reads as an engine bug on a run whose only fault is its configuration.
//
// A deliberate change to these three is a diff to the constants below, where a reviewer sees it —
// never an env line on a box that nobody can trace to an author.
//
// corruption 3 — THE CROSS-PROVIDER SUBSTITUTIONS ARE GONE HERE TOO. `gemini`, `gemini-flash`,
// `deepseek-v4-pro`, `azure` and `fable` used to map onto a GPT tier and were documented as "explicit
// substitution, GRADE-MOVING, A/B-only". They are dead aliases now (the failover chain went in and
// both stages that named them declare an anthropic tier in the defs), and an unhonoured override that
// runs SOMETHING is worse than one that refuses: the arm still produces a number and the number is a
// story. They fall through to the throw below, which is where they always should have been. Concrete
// gpt-*/o* ids still pass through.
const JUDGMENT = process.env.CLEAROTRON_OPENAI_MODEL_JUDGMENT || "gpt-6.2-sol";   // opus   — was gpt-6.1-sol, and gpt-5.6-sol before 2026-10-09
const SWEEP    = process.env.CLEAROTRON_OPENAI_MODEL_SWEEP    || "gpt-6.1-terra"; // sonnet — was gpt-6.1-sol, and gpt-5.6-terra before 2026-10-09
const CHEAP    = process.env.CLEAROTRON_OPENAI_MODEL_CHEAP    || "gpt-6-luna";    // haiku  — was gpt-5.6-luna
const OPENAI_MODEL = { opus: JUDGMENT, sonnet: SWEEP, haiku: CHEAP };
export function openaiModel(model) {
  if (!model) return undefined;
  if (OPENAI_MODEL[model]) return OPENAI_MODEL[model];
  if (/^(gpt-|o\d|openai\/)/i.test(model)) return model;           // explicit concrete id → passthrough
  throw new Error(`openai-agent: no GPT tier mapped for model "${model}" — set CLEAROTRON_OPENAI_MODEL_* or pass a concrete gpt-*/o* id.`);
}

// ── thinking tier → codex `model_reasoning_effort` ───────────────────────────────────────────────────
// codex vocabulary: minimal | low | medium | high | xhigh (its own default is xhigh).
//
// corruption 4a — `off` NO LONGER MEANS TWO THINGS. It mapped to `minimal` here and to `low` on the
// anthropic engine, so at the bottom of the ladder the two engines sat a whole rung apart: on codex
// `off` and `low` were different levels, on claude they were the same one, and any cross-engine effort
// comparison at `off` was off by one with nothing on the record to say so. `low` is the anthropic floor
// (claude 2.1.193 `--effort` takes low|medium|high|xhigh|max — there is no rung beneath `low`), so the
// only alignment available is codex coming UP. `minimal` is therefore unreachable from the driver's
// tier vocabulary; that is deliberate and cheaper than a tier that means two things.
//
// `max` is the one deliberate divergence: it means "this engine's top rung", `xhigh` here and `max` on
// claude, because codex has no `max`. engine.anthropic.test.mjs pins the tables together and asserts
// that single exception, so the two cannot drift generally. No stage uses `max` today.
const EFFORT = { off: "low", low: "low", medium: "medium", adaptive: "medium", high: "high", max: "xhigh" };
export function effortFor(thinking) { return EFFORT[thinking] ?? "medium"; }
export const EFFORT_TABLE = { ...EFFORT };

/** The effort a Codex launch was made at, read from the command it was started with; null when the command names none. */
export function launchedCodexEffort(args) {
  const set = (Array.isArray(args) ? args : []).find((a) => typeof a === "string" && a.startsWith("model_reasoning_effort="));
  return set ? set.slice("model_reasoning_effort=".length) : null;
}

// canonical Usage (CONTRACT §2). OpenAI's `input_tokens` INCLUDES the cached hits (`cached_input_tokens`
// is a subset), so subtract to avoid double-counting.
//
// — CODEX DOES REPORT A CACHE-CREATION BUCKET, and this said it did not. The comment here claimed
// "codex reports no separate cache-CREATION bucket" and the return hardcoded `cacheWrite: 0`. A live
// `turn.completed` from codex-cli 0.147.0 carries the field:
//
//   {"input_tokens":13580,"cached_input_tokens":11008,"cache_write_input_tokens":0,
//    "output_tokens":5,"reasoning_output_tokens":0}
//
// So the rollup recorded a hardcoded zero where a real number belongs. This is the shape again —
// a value re-derived (here: asserted) instead of read from the point that knows it — and it biases the
// codex arm's spend DOWNWARD against the anthropic arm's, which is exactly the comparison the round is
// being run to make. Magnitude on a real stage turn is still unmeasured: both fields were 0 on the
// one-token probe above, so this fixes the mapping, not the measurement.
//
// `reasoning_output_tokens` is DELIBERATELY NOT MAPPED, and the reason belongs on the record rather than
// in a future reader's guess. `tokens.mjs` carries no reasoning field at all: the anthropic side has no
// equivalent count, so a slot that is permanently 0 on one engine reads as "no thinking engaged" rather
// than "not reported", which is an absence presenting as a finding — the class this codebase keeps
// paying for. Mapping it needs a canonical-Usage change that says what the field means when an engine
// cannot produce it, and that is a contract decision, not a mapping fix. It stays unread here until then.
// Related and still open: `signals.thought` is null on this adapter because codex's reasoning-event
// vocabulary was never probed, and `reasoning_output_tokens > 0` may be the honest answer to it.
export function mapUsage(u) {
  if (!u) return null;
  const cacheRead = u.cached_input_tokens || 0;
  const inputTotal = u.input_tokens || 0;
  const output = u.output_tokens || 0;
  const input = Math.max(0, inputTotal - cacheRead);
  // NOT folded into `total`, and the reason is a known-unknown rather than a decision. `total` is
  // `inputTotal + output` by CONTRACT §2 on both engines. Whether codex's cache-creation tokens sit
  // INSIDE `input_tokens` (as `cached_input_tokens` demonstrably does) or beside it cannot be settled
  // from the only probe we have — both were 0 on it. Adding it would double-count if they are inside;
  // leaving it out undercounts if they are beside. Leaving `total` on the existing formula is the
  // change-nothing option, so the fix here is confined to surfacing the field that was hardcoded away.
  // TO SETTLE IT: one real stage turn with a non-zero `cache_write_input_tokens` — check whether
  // `input_tokens >= cached_input_tokens + cache_write_input_tokens`. That is a round's observation.
  const cacheWrite = u.cache_write_input_tokens || 0;
  return { input, output, cacheRead, cacheWrite, total: inputTotal + output };
}

// Apply the billing-mode (auth) toggle to the child env + point CODEX_HOME at the per-run dir. api-key:
// keep CODEX_API_KEY (the override codex honors over stored creds). subscription: no key reaches codex, so
// it uses the seeded auth.json (a present key would override it). resolveAuthMode throws loud if api-key
// mode has no key (W3). Returns { env, mode }.
//
// THE ENVIRONMENT IS A LIST, NOT A COPY (engine-env.mjs), and the billing rule above is applied there. It
// matters more on this engine than on the other: codex keeps a shell, and a shell can print its parent's
// environment, so what is not handed to codex is what its model cannot read from it. OPENAI_API_KEY is
// not on the list under either mode; codex's key is CODEX_API_KEY.
export function spawnEnv(base = process.env, codexHome) {
  const { mode } = resolveAuthMode({ engineName: "openai-agent", env: base });
  const env = engineEnv(base, { engine: "openai-agent" });
  if (codexHome) env.CODEX_HOME = codexHome;
  return { env, mode };
}

const authFilePath = (env = process.env) => env.CLEAROTRON_OPENAI_AUTH_FILE || join(homedir(), ".codex", "auth.json");

// ── THE LOGIN IS THE MASTER'S, NOT A COPY'S ─────────────────────────────────────────────────────────
//
// codex refreshes its access token inside a turn and rotates the refresh token as it does, and the
// provider accepts each refresh token once. The stage home used to be seeded with a COPY of the master
// login and deleted when its ladder settled, so the rotated token was deleted with it. The master kept a
// token the provider had already consumed, and every later stage on every run failed its refresh with a
// 401 until a person signed in again. The engine's only report was an exit code.
//
// So the stage home LINKS to the master: a refresh codex writes in place lands where the next stage
// reads, including a ladder running beside this one. If codex replaces the link with a file of its own,
// `returnAuth` writes that file back.
//
// WHERE A LINK IS REFUSED, A COPY. Windows lets a user make a symbolic link only with Developer Mode on or
// as an administrator, and refuses otherwise (EPERM). A copy is then what the stage reads, and a refresh
// codex writes into it goes back to the master through `returnAuth`, which handles a plain file already.
const LINK_REFUSED = new Set(["EPERM", "EACCES", "ENOTSUP"]);

/** Point `<codexHome>/auth.json` at the master login. Returns what the master held, for `returnAuth`. */
export function seedAuth(masterPath, codexHome, { link = symlinkSync } = {}) {   // @internal
  const seat = join(codexHome, "auth.json");
  // A LINK LEFT BY THIS LADDER'S PREVIOUS TURN is removed first: copying the master onto a link to
  // itself would truncate the one file the login lives in.
  rmSync(seat, { force: true });
  const held = readFileSync(masterPath, "utf8");
  try { link(masterPath, seat); }
  catch (e) {
    if (!LINK_REFUSED.has(e?.code)) throw e;
    writeSecretFile(seat, held);
  }
  return held;
}

/**
 * After a turn: a login codex rewrote as its own file goes back to the master.
 *
 * ONLY WHILE THE MASTER STILL HOLDS WHAT THIS TURN WAS SEEDED WITH. A master that moved meanwhile was
 * rotated by another ladder, and the provider accepts one refresh per token, so of two rotations from
 * one seed only one can be live. Writing ours over theirs could put back the spent one.
 */
export function returnAuth(masterPath, codexHome, seeded) {   // @internal
  const seat = join(codexHome, "auth.json");
  let st;
  try { st = lstatSync(seat); } catch { return false; }
  if (st.isSymbolicLink() || !st.isFile()) return false;   // written through the link, or not there
  const now = readFileSync(seat, "utf8");
  if (now === seeded) return false;
  let master;
  try { master = readFileSync(masterPath, "utf8"); } catch { return false; }
  if (master !== seeded) return false;
  writeSecretFile(masterPath, now);
  return true;
}

// Build the codex argv. Prompt rides STDIN via the `-` placeholder (no MAX_ARG_STRLEN ceiling on a 150KB
// register prompt). Global flags precede the `resume` subcommand (flag-corpus ordering). config.toml
// (mcp_servers + developer_instructions) rides CODEX_HOME, not argv.
//
// CLEAROTRON_CODEX_SANDBOX_BYPASS=1 (default off) swaps the stage's permission profile for
// `--dangerously-bypass-approvals-and-sandbox`, so codex runs shell commands directly under the invoking
// account's own OS-level permissions instead of building its own internal jail first — the same trust
// model anthropic-agent already runs under (claude -p has no equivalent internal sandbox layer). Exists
// because on at least one host, codex's internal sandbox helper cannot spawn AT ALL — every exec_command
// tool call (reading a skill file, writing a stage's output) fails before doing anything, and the only
// engine-visible symptom is the stage's output file never appearing (`missing_file` on an otherwise
// `status:"ok"` attempt that consumed real tokens). Confirmed independent of file/directory permissions
// on that host — a kernel/container sandboxing primitive codex's helper needs is unavailable there. Kept
// OFF by default: a host where codex's own sandbox works keeps that as a genuine second safety layer: an
// unconditional flip here would remove it everywhere, including hosts that never had this problem.
//
// With the sandbox on, the stage's permission profile in the per-turn config is the sandbox, and no
// `--sandbox` may ride the command line: codex takes the older sandbox settings over the profile whenever
// it is passed (codex-config.mjs, `fenceToml`).
export const codexSandboxBypassed = (env = process.env) => String(env.CLEAROTRON_CODEX_SANDBOX_BYPASS || "") === "1";

/**
 * The folder every Codex home Clearotron makes sits in: the account's own cache folder, never the temp
 * folder. A home holds the turn's sign-in, a link to the saved one or a copy where Windows refuses links,
 * and its session record. The stage's permission profile grants the temp folder, so a home there was
 * readable by every stage's commands, and on Windows that included the sign-in; the profile never names
 * this folder. It is also the account's own, where anyone on the machine can make a folder in the temp
 * folder first. `env`, `platform` and `home` are parameters so every branch runs on a Linux CI.
 */
export function codexHomesRoot(env = process.env, { platform = process.platform, home = homedir() } = {}) {
  const base = platform === "win32" ? (env.LOCALAPPDATA || join(home, "AppData", "Local")) : (env.XDG_CACHE_HOME || join(home, ".cache"));
  const dir = join(base, "clearotron", "codex-homes");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

// ── A HOME OUTLIVES NOTHING IT WAS MADE FOR ───────────────────────────────────────────────────────────────
//
// A home is removed in the `finally` that closes its turn or its stage, and a process that a signal ends by its
// default action never runs a `finally`: an operator's stop, a wall kill of the parent, a reboot mid-turn.
// Nothing swept old homes, so one stayed, with a link to the account's sign-in (measured on the test box,
// 2026-10-11). So a home's name carries the process that made it; the first home a process makes sweeps away
// every home whose maker has ended; and a process removes the homes it made when it exits, and when a signal
// arrives that nothing else in the process answers.
const STALE_UNMARKED_MS = 24 * 60 * 60 * 1000;   // a home named before its maker was: no stage runs for a day
const MAKER_RE = /-p(\d+)-[^-]{6}$/;              // `<kind>-<name>-p<pid>-` plus the six characters mkdtemp adds
const OWNED = new Set();
let swept = false, hooked = false;

/** Is this process running? One this account may not signal is still running. */
export function processAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try { process.kill(n, 0); return true; } catch (e) { return e?.code === "EPERM"; }
}

/**
 * Remove every home under `root` whose maker has ended, and every home named before makers were recorded that is
 * a day old. A live maker's home, and this process's own, are left alone. Never throws: a home it cannot read or
 * remove is left for the next sweep. Returns the names it removed.
 */
export function sweepStaleCodexHomes(root, { now = Date.now(), alive = processAlive } = {}) {
  const removed = [];
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return removed; }
  for (const e of entries) {
    if (!e.isDirectory() || !/^(?:stage|turn)-/.test(e.name)) continue;
    const dir = join(root, e.name);
    // A home's working folder is judged by its home's name, and goes when its home's maker has ended.
    const home = e.name.endsWith(WORK_SUFFIX) ? e.name.slice(0, -WORK_SUFFIX.length) : e.name;
    if (OWNED.has(join(root, home))) continue;
    const maker = home.match(MAKER_RE);
    let stale;
    if (maker) stale = Number(maker[1]) !== process.pid && !alive(Number(maker[1]));
    else { try { stale = now - statSync(dir).mtimeMs > STALE_UNMARKED_MS; } catch { stale = false; } }
    if (!stale) continue;
    try { rmSync(dir, { recursive: true, force: true }); removed.push(e.name); } catch { /* the next sweep tries again */ }
  }
  return removed;
}

const removeOwned = () => {
  for (const dir of OWNED) for (const d of [dir, workFolderOf(dir)]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best-effort */ } }
  OWNED.clear();
};

// Once per process. On exit, the homes it made go. On a signal, only where nothing else in the process answers
// it: a process with its own stop (the runner's) leaves through `process.exit`, and the exit hook removes the
// homes there; this one removes them and then ends the process as the signal would have.
function hookCleanup() {
  if (hooked) return;
  hooked = true;
  process.once("exit", removeOwned);
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    if (process.listenerCount(sig) > 0) continue;
    process.once(sig, () => {
      removeOwned();
      if (process.listenerCount(sig) > 0) return;   // something answered it after all
      try { process.kill(process.pid, sig); } catch { process.exit(1); }
    });
  }
}

/**
 * Make a Codex home under the account's cache, its name carrying the process that made it. The first one a
 * process makes sweeps away the homes of processes that have ended.
 */
export function makeCodexHome(prefix) {
  const root = codexHomesRoot();
  if (!swept) { swept = true; try { sweepStaleCodexHomes(root); } catch { /* a sweep never stops a stage */ } }
  const dir = mkdtempSync(join(root, `${prefix}p${process.pid}-`));
  OWNED.add(dir);
  hookCleanup();
  return dir;
}

/** Remove a home this process made, and its working folder. Best-effort: never throws. */
export function releaseCodexHome(dir) {
  if (!dir) return;
  OWNED.delete(dir);
  for (const d of [dir, workFolderOf(dir)]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best-effort */ } }
}

// ── A STAGE'S TEMPORARY FILES ARE ITS OWN ─────────────────────────────────────────────────────────────
//
// The stage's profile granted the account's temp folder and `/tmp`, both shared by every stage of every run on
// the machine, and nothing removed what a stage left there. In a test run of a crowded matter, 2026-10-27, the
// writer's commands found and read the working notes, a state file with ratings, and a families file that an
// earlier run's writer had left in `/tmp` the day before. A run must read nothing from another run.
//
// So each home has one working folder of its own, beside it and never inside it (the home holds the sign-in,
// which the profile never names). The turn's TMPDIR, TMP and TEMP name it, and the profile grants it in place
// of the shared folders. It lives as long as its home: a stage's ladder shares one home across its attempts,
// its warm resumes and its repair turns, so they keep the notes they made, and the folder goes when the ladder
// settles. A home whose maker has ended takes its working folder with it in the sweep.
const WORK_SUFFIX = ".work";
/** The working folder of a Codex home. PURE. */
export const workFolderOf = (home) => `${home}${WORK_SUFFIX}`;
/** Make a home's working folder if it is not there yet, private to the account. Returns its path. */
export function ensureWorkFolder(home) {
  const dir = workFolderOf(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
/** The turn's environment with every temp-folder name pointing at the home's working folder. PURE. */
export function withWorkFolder(env, dir) {
  return { ...env, TMPDIR: dir, TMP: dir, TEMP: dir };
}

// WHAT THE MODEL IS TOLD, as the design ruling of 2026-10-27 approved it (its section on isolation). It describes the
// mechanism and replaces nothing: the profile is what keeps another run's files out of reach. Codex alone carries it,
// since only a Codex stage runs commands and only a Codex turn has a working folder of its own.
export const TEMP_FOLDER_RULE = `Keep temporary working files in the directory given by TMPDIR. ${EVIDENCE_RULE}`;
/**
 * The developer instructions for one Codex turn: its output rule, by how it returns its result (common.mjs,
 * `outputRule`), then the temp-folder rule. The same output rule Claude carries; a turn whose reply is its result
 * carries the temp-folder rule alone. PURE.
 */
export const codexDeveloperInstructions = ({ output = FILE_OUTPUT } = {}) =>
  [outputRule(output), TEMP_FOLDER_RULE].filter(Boolean).join(" ");

/**
 * The folder holding codex's own programs, which the stage's profile must let it read. codex runs every
 * shell command through a helper of its own inside the sandbox, so a profile that cannot read the helper
 * fails every command before it starts ("bwrap: execvp …/vendor/…/bin/codex-code-mode-host", measured on
 * 0.156.1 with an install under the account's home) while its file edits, made outside the shell, go
 * through. An npm install keeps the helper in a platform package, nested inside `@openai/codex` or beside
 * it, so the whole `@openai` scope is granted: program files only. Any other install: the program's folder,
 * unless that folder is the account's home or holds it, which would hand the fence's whole point back.
 */
export function codexProgramRoot(bin, home = homedir()) {
  let real;
  try { real = realpathSync(bin); } catch { return null; }
  const scope = `${sep}node_modules${sep}@openai${sep}`;
  const at = real.lastIndexOf(`${scope}codex${sep}`);
  if (at >= 0) return real.slice(0, at + scope.length - 1);
  const dir = dirname(real);
  return dir === home || home.startsWith(dir.endsWith(sep) ? dir : dir + sep) ? null : dir;
}
/**
 * THE FASTER TIER, as two overrides on the call: `service_tier = "fast"` (Codex's config reference; the program sends
 * it as the request's `priority` tier) and the feature switch that lets it ask. Measured on 0.162.0 against a local
 * stand-in for the service, 2026-11-25: with both, the tier went out on the wire, with or without the user's own
 * config; without them it did not. They sit among the global flags, before `resume`, so a resumed turn keeps its speed.
 * A standard turn passes neither: the per-run CODEX_HOME holds this driver's config alone, so no user preference for the
 * faster tier reaches it.
 */
export const CODEX_FAST_OVERRIDES = Object.freeze(["-c", 'service_tier="fast"', "-c", "features.fast_mode=true"]);
export function buildCodexArgs({ model, thinking, speed = "standard", resumeRef, runDir } = {}) {
  const bypassSandbox = codexSandboxBypassed();
  const base = ["exec", "--json", "--skip-git-repo-check",
    ...(bypassSandbox ? ["--dangerously-bypass-approvals-and-sandbox"] : [])];
  if (runDir) base.push("--add-dir", runDir);                     // writable root for the stage's absolute output path
  const m = openaiModel(model); if (m) base.push("-m", m);
  base.push("-c", `model_reasoning_effort=${effortFor(thinking)}`);
  // Every session of an Urgent run asks for the faster tier where the model sent above has one (engine/speed.mjs,
  // sessionSpeed); on any other model it is not asked for, and the turn's record says why it ran at standard speed.
  const sp = sessionSpeed({ ordered: speed, engine: "openai-agent", model: m });
  if (sp.sent === "fast") base.push(...CODEX_FAST_OVERRIDES);
  if (resumeRef) return { args: [...base, "resume", resumeRef, "-"], speed: sp };
  return { args: [...base, "-"], speed: sp };
}

// Fold ONE codex --json line into the running event accumulator. `atMs` is when the line arrived, in ms from the
// spawn; given, it times the turn (see codexTiming), and a line that is not JSON still counts as the child speaking.
export function parseCodexEvent(line, ev, atMs = null) {
  if (Number.isFinite(atMs)) ev.firstLineAtMs ??= atMs;
  let e; try { e = JSON.parse(line); } catch { return; }
  // MODEL GAUGE ( corruption 3) — OPPORTUNISTIC on the stream, and its answer here is "nothing".
  //
  // MEASURED, not inferred (codex-cli 0.147.0, this box, 2026-08-11): `codex exec --json` emits exactly
  // thread.started / turn.started / item.completed / turn.completed, none of them carrying a model
  // field, and stderr is empty. So the STREAM does not state the served model. This line still reads a
  // top-level `model` in case a later codex emits one; `readServedModel` below is where the answer
  // actually comes from. Neither falls back to the requested tier: "actual = what we asked for" is the
  // exact lie the gauge exists to stop.
  if (typeof e?.model === "string" && e.model) ev.model = e.model;
  switch (e?.type) {
    case "thread.started": if (e.thread_id) ev.threadId = e.thread_id; break;
    case "turn.completed": ev.turnCompleted = true; if (e.usage) ev.usage = e.usage; break;
    // The program's own words are kept apart from the placeholders, so the record never shows a word of
    // ours where it said nothing (session-record.mjs, codexEnding).
    case "turn.failed":    ev.turnFailed = e.error?.message || "turn.failed"; ev.turnFailedText = typeof e.error?.message === "string" ? e.error.message : null; break;
    case "error":          ev.streamError = e.message || "stream error"; ev.streamErrorText = typeof e.message === "string" ? e.message : null; break;
    case "item.completed":
      if (e.item?.type === "agent_message" && typeof e.item.text === "string") ev.agentText = e.item.text;
      // A FILE CHANGE CODEX ITSELF REPORTS AS FAILED. Measured on codex-cli 0.156.1 with its sandbox unable
      // to start: `{"type":"file_change","changes":[{"path":…,"kind":"add"}],"status":"failed"}`, and no file.
      // It is the engine's own word that a write failed, which is what the engine probe refuses on.
      if (e.item?.type === "file_change" && e.item.status === "failed") ev.writesFailed = (ev.writesFailed ?? 0) + 1;
      // A COMMAND CODEX ITSELF REPORTS AS FAILED, kept with its command line. Measured on codex 0.158.0-alpha.2
      // with its sandbox unable to start a command: `{"type":"command_execution","command":"/bin/bash -lc 'cat
      // …'","status":"failed","exit_code":1,"aggregated_output":"bwrap: execvp …: No such file or directory\n"}`.
      // Codex marks ANY non-zero exit failed, a mistyped path included, so a failure alone says nothing about
      // the machine. Only the engine probe reads these, and only a failed `cat` of the exact file it planted.
      if (e.item?.type === "command_execution" && e.item.status === "failed") {
        ev.commandsFailed = (ev.commandsFailed ?? 0) + 1;
        if ((ev.commandFailures ??= []).length < 5)
          ev.commandFailures.push({ command: String(e.item.command ?? ""), output: String(e.item.aggregated_output ?? "") });
      }
      noteMcpToolCall(e.item, ev);
      noteToolItem(e.item, ev);
      noteToolTiming(e.type, e.item, ev, atMs);
      break;
    // ── — AN MCP CALL THAT WAS REFUSED IS NOT A CALL NOBODY MADE ──────────
    //
    // When codex refuses an MCP call, the refusal lives only inside the child's rollout — a temp dir
    // this adapter deletes. The turn exits 0, engineStatus is ok, and the driver recorded
    // `toolCalls: null`, which reads as "made none" rather than "made three and all three were
    // refused".
    //
    // ✕ WHY a call was refused is NOT settled here, and this gauge does not decide it. The universal
    // reading was withdrawn on 1968 — real codex completed 1,292 MCP calls pre-rebuild — and the trace
    // is. What this ends is the recording gap, whatever the cause turns out to be.
    //
    // The stream already carries it. Measured on codex-cli 0.150.1 with a one-tool probe server:
    //   {"type":"mcp_tool_call","server":"probe","tool":"ping","status":"failed",
    //    "error":{"message":"MCP tool call requires approval, but approval policy is never"}}
    //   {"type":"mcp_tool_call","server":"probe","tool":"ping","status":"completed","result":{…}}
    //
    // ITEMS ARRIVE TWICE WITH THE SAME id — `in_progress` on item.started, then a terminal status on
    // item.completed — so they are keyed by id and the terminal state wins. Counting the lines instead
    // would double every call.
    case "item.started":
      noteMcpToolCall(e.item, ev);
      noteToolItem(e.item, ev);
      noteToolTiming(e.type, e.item, ev, atMs);
      break;
    default: break;
  }
}

/**
 * Fold one `mcp_tool_call` item into the accumulator, keyed by its id so the two lines per call
 * (in_progress, then terminal) count once..
 *
 * THE MESSAGE IS RECORDED, NOT MATCHED. A call refused by the approval policy and a call denied by an
 * automatic reviewer are both `failed` with different text, and telling those apart is exactly what a
 * reader needs — a predicate over the approval wording would collapse them and answer for only the one
 * that existed on the day it was written.
 */
export function noteMcpToolCall(item, ev) {
  if (item?.type !== "mcp_tool_call" || !item.id) return;
  ev.mcpCalls ??= new Map();
  ev.mcpCalls.set(item.id, {
    server: item.server ?? null,
    tool: item.tool ?? null,
    status: item.status ?? null,
    message: item.error?.message ?? null,
  });
}

// The item kinds codex reports a tool call as, besides its MCP calls. Its own words, measured on
// codex-cli 0.150–0.158: a shell command, a file edit, a web search.
const TOOL_ITEM_KINDS = new Set(["command_execution", "file_change", "web_search"]);

/**
 * Remember one tool-shaped item by id, for the per-name count. Codex writes each item twice (started,
 * then its terminal state) under one id, so the id is the unit, exactly as for the MCP gauge.
 */
export function noteToolItem(item, ev) {
  if (!item?.id) return;
  const name = toolItemName(item);
  if (!name) return;
  (ev.toolItems ??= new Map()).set(item.id, name);
}

/** A tool-shaped item's name, as the per-name count and the wait split key it; null for anything else. */
const toolItemName = (item) => (item?.type === "mcp_tool_call" ? `mcp__${item.server ?? "?"}__${item.tool ?? "?"}`
  : TOOL_ITEM_KINDS.has(item?.type) ? item.type : null);

// ── WHERE A CODEX TURN'S TIME WENT, ON THE ANTHROPIC ENGINE'S TERMS ─────────────────────────────────────────
//
// Codex attempts carried no start-up, tool-wait or active time, so a Codex turn's time could not be split between
// the engine starting, the model working and its tools running, and its stall window could not be set from any
// record. Its stream already says when each tool item opens (`item.started`) and closes (`item.completed`); what it
// lacked was the time each line arrived. Every line is now read with its arrival in ms from the spawn, and the
// fields mean what they mean on the Anthropic engine (anthropic-agent.mjs, the settled timing):
//   - `firstByteMs`: spawn to the child's first line, null when it never spoke;
//   - `toolWaitMs`: time with at least one tool item open, so two concurrent items count their overlap once, and an
//     item still open when the turn ended counts up to the end;
//   - `toolWaitByTool`: each resolved item's own open time under its name, which can sum past `toolWaitMs` for the
//     same reason as on the Anthropic engine (concurrent items), and leaves out an item that never resolved;
//   - `activeMs`: the wall less `toolWaitMs`, so the two tile the wall.
// The items counted as tool wait are the kinds this file counts as tool calls: MCP calls, shell commands, file
// changes and web searches; the Anthropic engine counts every tool it asks for, which covers the same kinds.
// RECORDING ONLY: nothing in the kill clocks, walls or retries reads these.
export function noteToolTiming(type, item, ev, atMs) {
  if (!Number.isFinite(atMs) || !item?.id) return;
  const name = toolItemName(item);
  if (!name) return;
  const t = (ev.toolTiming ??= { open: new Map(), since: null, waitMs: 0, byTool: Object.create(null) });
  if (type === "item.started") {
    if (t.open.has(item.id)) return;
    // The last tool asked for, apart from the stage's own record write, and the last record write (see codexTiming).
    if (isRecordTool(name)) ev.lastRecordAskMs = atMs; else ev.lastWorkAskMs = atMs;
    if (t.open.size === 0) t.since = atMs;
    t.open.set(item.id, atMs);
    return;
  }
  if (type !== "item.completed") return;
  const opened = t.open.get(item.id);
  // An item that arrives already complete was never seen open: it is a call, with no wait anybody could time.
  t.byTool[name] = (t.byTool[name] ?? 0) + (opened == null ? 0 : Math.max(0, atMs - opened));
  if (opened == null) return;
  t.open.delete(item.id);
  if (t.open.size === 0) { t.waitMs += Math.max(0, atMs - t.since); t.since = null; }
}

/**
 * The settled timing of a turn `wallMs` long (see above). An accumulator that was never timed reports null for each
 * field: this engine could not measure, which is not "no wait". PURE.
 */
export function codexTiming(ev, wallMs) {
  if (!ev?.timed || !Number.isFinite(wallMs)) return { firstByteMs: null, toolWaitMs: null, activeMs: null, toolWaitByTool: null, lastToolAsk: null };
  const t = ev.toolTiming;
  const open = t?.open.size ? Math.max(0, wallMs - t.since) : 0;
  const toolWaitMs = Math.min(Math.round(wallMs), Math.round((t?.waitMs ?? 0) + open));
  return {
    firstByteMs: Number.isFinite(ev.firstLineAtMs) ? Math.round(ev.firstLineAtMs) : null,
    toolWaitMs, activeMs: Math.max(0, Math.round(wallMs) - toolWaitMs),
    toolWaitByTool: Object.fromEntries(Object.entries(t?.byTool ?? {}).map(([k, v]) => [k, Math.round(v)])),
    // ms from spawn to the last tool item opened that was not the stage's own record write, and to the last that was, as the
    // Anthropic engine reports them; the gateway reads them to choose how a hard-wall kill is retried.
    lastToolAsk: { workMs: Number.isFinite(ev.lastWorkAskMs) ? Math.round(ev.lastWorkAskMs) : null, recordMs: Number.isFinite(ev.lastRecordAskMs) ? Math.round(ev.lastRecordAskMs) : null },
  };
}

/**
 * The turn's tool calls by name, in the shape anthropic-agent records: an MCP call under
 * `mcp__<server>__<tool>`, and codex's own tool items under its own word for them. Counted once per item
 * id. An OBJECT is a measurement (`{}` = none observed).
 */
export function codexToolCallsByName(ev) {
  const byName = Object.create(null);
  for (const name of ev?.toolItems?.values() ?? []) countTool(byName, name);
  return { ...byName };
}

/**
 * The commands codex ran this turn: its `command_execution` items, counted once per item id, a failed one
 * included, since a command that exited non-zero still ran. A NUMBER is a measurement (0: none ran). PURE.
 */
export function codexCommandCalls(ev) {
  let n = 0;
  for (const name of ev?.toolItems?.values() ?? []) if (name === "command_execution") n += 1;
  return n;
}

/**
 * The tool-server calls of this turn that came back as an error, by tool name, in the shape
 * anthropic-agent records: a call that reached its server and `failed` there, which codex writes with no
 * `error.message` (a call codex refused itself carries one, and `toolCallsRefused` counts those). Counted
 * once per item id. An OBJECT is a measurement (`{}`: none). PURE.
 */
export function codexToolServerErrors(ev) {
  const byName = Object.create(null);
  for (const c of ev?.mcpCalls?.values() ?? []) {
    if (c.status === "failed" && !c.message) countTool(byName, `mcp__${c.server ?? "?"}__${c.tool ?? "?"}`);
  }
  return { ...byName };
}

/**
 * The MCP tool-call gauge for this turn: what completed, what was REFUSED, and why.
 *
 * ✕ A TOOL THAT RAN AND ERRORED IS NOT A REFUSAL, and the first cut of this conflated them — which
 * would have made the gauge unable to draw the one distinction the whole issue is about. Measured
 * against our own band server on codex-cli 0.150.1, the two shapes are cleanly different:
 *
 *   refused before reaching the server   status "failed", error: { message: "MCP tool call requires…" }
 *   reached the server, tool errored     status "failed", error: NULL, result carries the tool's own text
 *
 * So a refusal is a `failed` that carries an `error.message`. Counting every non-completed call as a
 * refusal would report a band tool that ran and complained about its own missing run dir as an
 * approval problem, and send the next reader to the engine instead of to the fixture.
 */
export function mcpToolGauge(ev) {
  const calls = [...(ev?.mcpCalls?.values() ?? [])];
  const refusals = calls.filter((c) => c.status === "failed" && c.message);
  return {
    mcpToolCalls: calls.filter((c) => c.status === "completed").length,
    mcpToolCallsRefused: refusals.length,
    // Bounded: a stage can attempt many, and a row is not a log. The first few name the class, and the
    // count beside them says how many more there were.
    mcpToolCallRefusals: refusals.slice(0, 5).map((c) => ({ server: c.server, tool: c.tool, message: c.message })),
  };
}

/**
 * THE SERVED MODEL — not on the wire, but codex writes it down.
 *
 * The gauge could not be answered on this engine and every codex row stamped `modelActual: null`, so
 * `modelMismatch` was null too and a silent substitution on the codex path was undetectable. The stream
 * genuinely carries nothing (see parseCodexEvent). One layer over, it does: codex writes a session
 * rollout to `$CODEX_HOME/sessions/<yyyy>/<mm>/<dd>/rollout-<ts>-<uuid>.jsonl`, and its `turn_context`
 * record carries `payload.model` — `"gpt-5.6-sol"` on the probe this was built from.
 *
 * WHY THIS IS THIS TURN'S ANSWER AND NOT A GUESS: runTurn already points `CODEX_HOME` at a per-run temp
 * dir, so the rollouts under it belong to this invocation and nothing else. No scan of a shared home, no
 * matching a session id against a directory of other runs' sessions.
 *
 * THE LAST value wins, not the first: a `turn_context` is written per turn, and what the row must say is
 * which model served the turn being recorded.
 *
 * NEVER THROWS, and null is a real answer. A missing rollout, an unreadable one, a codex that stops
 * writing them — all return null, which lands as `modelBasis: "unknown"`: exactly the state every codex
 * row carried before this change, and an honest one. Read AFTER the child exits and BEFORE the finally
 * block deletes the dir.
 */
export function readServedModel(codexHome, sinceMs = 0) {
  const file = thisTurnsRollout(codexHome, sinceMs);
  if (!file) return null;
  try {
    let served = null;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let rec; try { rec = JSON.parse(line); } catch { continue; }
      const m = rec?.payload?.model ?? rec?.model;
      if (typeof m === "string" && m) served = m;
    }
    return served;
  } catch {
    return null;                                  // telemetry is never load-bearing on a turn's outcome
  }
}

/** The newest rollout under `codexHome` written at or after `sinceMs`, or null. Never throws. */
function thisTurnsRollout(codexHome, sinceMs = 0) {
  // — `sinceMs` is not optional decoration. This walks $CODEX_HOME/sessions, sorts every rollout
  // by mtime and reads the NEWEST, which is only "this turn's" while the home is created and destroyed
  // per turn. Once a home is shared across a stage's attempts and form-repairs, a turn that wrote NO
  // rollout of its own (spawn error, killed before codex opened its session file) would find the
  // PREVIOUS turn's rollout and report that model as this turn's modelActual.
  //
  // Today that case correctly returns null -> modelBasis:"unknown", which is an honest absence. Trading
  // it for a confident wrong answer would be a worse bug than the one fixes, so the caller stamps
  // the clock immediately before spawn and nothing older than that is eligible.
  if (!codexHome) return null;
  try {
    const root = join(codexHome, "sessions");
    if (!existsSync(root)) return null;
    const files = [];
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/^rollout-.*\.jsonl$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    const fresh = sinceMs ? files.filter((f) => { try { return statSync(f).mtimeMs >= sinceMs; } catch { return false; } }) : files;
    if (!fresh.length) return null;      // no rollout from THIS turn — absence, not the last turn's answer
    return fresh.slice().sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  } catch {
    return null;
  }
}

/**
 * WHAT A TURN CUT OFF BEFORE ITS END SPENT, read where codex wrote it down.
 *
 * The stream states a turn's tokens once, on `turn.completed`, so a turn killed at its wall or by the stall
 * watchdog was journalled `usage: null` and counted as spending nothing. On a test run of a crowded matter
 * the writer's three cut-off sessions, 50 to 75 minutes each, left no token count at all. Codex's session
 * rollout does carry them: after each model response it writes a `token_count` event whose
 * `info.total_token_usage` is the session's running total and `info.last_token_usage` that response's share,
 * on codex 0.156.1, 0.162.0 and 0.164 alike (read off saved rollouts, 2026-10-26).
 *
 * Summed over this turn's responses: a `token_count` stamped before `sinceMs` is an earlier turn's on a
 * resumed thread, and one whose total repeats the one before is the same response stated again, so neither
 * is counted. In the stream's shape, for `mapUsage`; null when no response was recorded, so a turn that
 * moved nothing still reads as one. Never throws.
 */
export function readRolloutUsage(codexHome, sinceMs = 0) {
  const file = thisTurnsRollout(codexHome, sinceMs);
  if (!file) return null;
  try {
    const sum = { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0 };
    let counted = 0, lastTotal = null;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let rec; try { rec = JSON.parse(line); } catch { continue; }
      const info = rec?.payload?.type === "token_count" ? rec.payload.info : null;
      if (!info?.total_token_usage || !info.last_token_usage) continue;
      const total = JSON.stringify(info.total_token_usage);
      if (total === lastTotal) continue;
      lastTotal = total;
      if (sinceMs && !(Date.parse(rec.timestamp) >= sinceMs)) continue;
      for (const k of Object.keys(sum)) sum[k] += Number(info.last_token_usage[k]) || 0;
      counted += 1;
    }
    return counted ? sum : null;
  } catch {
    return null;
  }
}

// ── rate limit / subscription cap ────────────────────────────────────────────────────────────────────
// codex carries NO structured rate-limit metadata — no field on any event, and (0.147.0) no usage,
// limit or quota subcommand to ask before a round; `doctor` covers install, config, auth and runtime
// health only. So the classification is a regex over free text, and the record says so: `rateLimitBasis`
// distinguishes "we matched words in an error message" from a provider signal, and a park with no
// `rateLimited` at all is a stall.
// `usage limit` added 2026-08-20 ( regression): codex-cli 0.147.0 states a subscription
// exhaustion as "You've hit your usage limit." — which matches NONE of the alternatives above, so a
// two-day account exhaustion classified as a stall and spent the DEFECT budget instead of weather.
// The original list was certified 21/21 green against wordings the test author wrote and never against
// a vendor message; `driver/test/fixtures/codex-usage-limit.json` now holds the real captured stream so
// that cannot recur. This alternation is still a list of prose a vendor may change without notice,
// which is exactly why `rateLimitBasis: "text-match"` stays on the record.
const RATE_LIMIT_RE = /\b429\b|rate.?limit|usage limit|quota|too many requests|insufficient_quota/i;
// A SIGN-IN THAT CAN NO LONGER BE REFRESHED, in codex's own words (measured on a live install, 2026-09-11).
// Narrow on purpose: a register provider's 401 or 403 can land in a stage's stderr too, and reading that as
// the operator's codex login having expired would send them to sign in again for nothing.
//
// A REFUSED RENEWAL ONLY: a 401 at renewal, or codex's words for a token spent, expired or revoked. 0.162.0
// says "Failed to refresh token status=401 …" and "Your access token could not be refreshed because …"; the
// live capture of 2026-09-11 said "Failed to refresh token: 401 Unauthorized: …already been used…". A bare
// "failed to refresh token" also matched every renewal that failed for a passing reason, because 0.162.0
// writes that line for each one: a 503, a dropped connection, and an outage the renewal recovered from
// within the same turn (measured offline, 2026-11-03). Read as a sign-out, each of those ended the stage's
// retries on its first attempt.
const REFRESH_FAILED_RE = /refresh token (?:has|was) already been used|access token could not be refreshed|failed to refresh token(?::| status=) ?401\b/i;
// …AND A RENEWAL THAT FAILED WITHOUT BEING REFUSED, which is not a sign-out: the line codex writes for any
// renewal attempt that did not succeed. Its own signal, read only where the refusal above is absent, so the
// run door can check again after a wait (engine/probe.mjs) while a stage retries as on any failed turn.
//
// READ ON A KILLED TURN TOO. On a dropped connection codex does not end the turn: it retries the renewal, 44
// times in the door's 60 s probe on one measured run, until the watchdog stops it. The stopped turn's text
// still names the renewal address, ".../oauth/token", and the door's sign-in pattern reads that `oauth` as a
// sign-out, so a signal kept off killed turns let the door refuse the job (measured offline on 0.162.0,
// 2026-11-03). The signal stays off wherever the refusal above appears, whatever ended the turn, so a 401
// stays a sign-out.
const REFRESH_ATTEMPT_FAILED_RE = /failed to refresh token/i;

// A retry hint, WHEN THE MESSAGE HAPPENS TO CARRY ONE. Two anchored shapes and nothing clever: an
// explicit timestamp, or a relative delay with a unit. Anything else yields undefined and the driver
// parks on its default backoff exactly as before — a guessed reset is worse than none, because the
// pipeline postpones the whole run to it.
const RESET_AT_RE = /(?:resets?|available|try again)\s+(?:at|on)\s+(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)/i;
// A HUMAN-READABLE reset, which is the shape codex actually emits: "try again at Aug 22nd, 2026 9:06 AM".
// Anchored on the same lead-ins as RESET_AT_RE so it can only fire where the message is stating a reset,
// and it requires month + day + YEAR: without a year this would silently resolve to 1970 or to the
// current year, and postponing a run to a wrong date is the failure this module's own comment warns about.
// The ordinal suffix is stripped before Date.parse, which rejects "22nd" outright.
const RESET_HUMAN_RE = /(?:resets?|available|try again)\s+(?:at|on)\s+([A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}(?:,?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)?)/i;
const RETRY_IN_RE = /(?:retry|try)[- ]?(?:again\s+)?(?:after|in)[:\s]+(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hours?)\b/i;
const UNIT_MS = {
  ms: 1, millisecond: 1, milliseconds: 1,
  s: 1e3, sec: 1e3, secs: 1e3, second: 1e3, seconds: 1e3,
  m: 6e4, min: 6e4, mins: 6e4, minute: 6e4, minutes: 6e4,
  h: 36e5, hour: 36e5, hours: 36e5,
};
export function parseResetHint(text, now = Date.now()) {
  if (!text) return undefined;
  const at = RESET_AT_RE.exec(text);
  if (at) {
    const t = Date.parse(at[1]);
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  const rel = RETRY_IN_RE.exec(text);
  if (rel) {
    const ms = Number(rel[1]) * (UNIT_MS[rel[2].toLowerCase()] ?? 0);
    if (Number.isFinite(ms) && ms > 0) return new Date(now + ms).toISOString();
  }
  // Human-readable LAST, so an explicit machine timestamp always wins where a message carries both.
  const human = RESET_HUMAN_RE.exec(text);
  if (human) {
    // NO TIMEZONE is stated in this shape, so Date.parse resolves it in the BOX's zone. That is the
    // right reading — codex renders the reset in local time — but it is an assumption, not a provider
    // fact, which is why the caller stamps `resetsAtBasis: "text-parsed"`. If the box zone and the
    // vendor's rendering zone ever diverge, the error is bounded by that offset and the pipeline
    // re-parks on a still-capped account rather than resuming forever.
    const t2 = Date.parse(human[1].replace(/(\d{1,2})(?:st|nd|rd|th)\b/i, "$1"));
    // MUST be in the FUTURE, and that guard is what makes the missing timezone safe in BOTH directions.
    // Reading a zone-less "9:06 AM" in the box's zone can land BEHIND the vendor's intended instant when
    // the box runs ahead of it — a reset already in the past reads as "due now", so the pipeline resumes
    // straight back into a live cap. Returning undefined instead falls through to the default backoff,
    // which is the same conservative answer this function gives for any message it cannot read. Mirrors
    // the `ms > 0` guard the relative shape above already applies.
    if (Number.isFinite(t2) && t2 > now) return new Date(t2).toISOString();
  }
  return undefined;
}

/**
 * One Codex turn's speed record, in the Claude adapter's shape (anthropic-agent.mjs, speedOfClaudeTurn). Codex reports no
 * served tier: neither `exec --json` nor its session record names one (measured on 0.162.0, 2026-11-25), so `served` is
 * null and `basis` says "unknown" on every turn, fast or not. `standardBecause` is why a session of a fast run asked for
 * standard (engine/speed.mjs, sessionSpeed), null otherwise. PURE.
 */
export function speedOfCodexTurn(requested = "standard", standardBecause = null) {
  return { requested, standardBecause, served: null, basis: "unknown", calls: null, state: null, disabledReason: null, notice: null };
}

function settleTuple({ r, ev, resumeRef, speed = { sent: "standard", standardBecause: null } }) {
  const killed = !!r.killed, overflow = !!r.overflow, stallKill = !!r.stallKill;
  // A turn is OK iff it reached turn.completed, did not turn.failed, and was not killed/overflowed. The
  // file-truth gate (runStage) validates the actual output file separately — an empty agent_message is fine.
  const failed = overflow || killed || !ev.turnCompleted || !!ev.turnFailed;
  const usage = mapUsage(ev.usage);
  const text = ev.agentText || "";
  const json = {
    ...buildEnvelope({
      text, ok: !failed, killed, usage,
      summary: ev.turnFailed ? "failed" : (ev.turnCompleted ? "success" : undefined),
      runId: ev.threadId,
    }),
    // What ended the turn, in the program's own words when it failed (session-record.mjs, codexEnding):
    // the same three fields the Claude adapter writes. Recorded only; `ok` above is unchanged.
    ...codexEnding(ev),
  };
  const stderrOut = overflow
    ? (r.stderr + `\nopenai-agent output overflow: stdout/stderr exceeded ${r.maxBuffer} chars — killed the tree and failed the turn (truncated tail never parsed)`)
    : (stallKill ? (r.stderr + "\nrequest timed out (openai-agent stall-watchdog: 0 streamed tokens)") : r.stderr);
  // Rate limit / quota. codex carries NO structured reset metadata, so the classification is a
  // regex over the failure text and the row says that in `rateLimitBasis`. A reset hint is used only
  // when the message states one; otherwise resetsAt stays undefined and the driver parks on its default
  // backoff (CLEAROTRON_RATE_LIMIT_DEFAULT_BACKOFF_MS), exactly as the anthropic no-reset 429 path does.
  const rateLimitText = `${ev.turnFailed || ""}\n${ev.streamError || ""}\n${r.stderr || ""}`;
  const rateLimited = !killed && RATE_LIMIT_RE.test(rateLimitText);
  const signedOut = !killed && REFRESH_FAILED_RE.test(rateLimitText);
  const refreshFailed = !REFRESH_FAILED_RE.test(rateLimitText) && REFRESH_ATTEMPT_FAILED_RE.test(rateLimitText);
  const resetsAt = rateLimited ? parseResetHint(rateLimitText) : undefined;
  return {
    code: killed ? 137 : (failed ? (r.rawCode || 1) : 0),
    killed, wall: r.wall,
    stdout: text, stderr: stderrOut, laneWaitMs: 0,
    json, usage,
    // MODEL GAUGE (): the id codex recorded for this turn — from its session rollout under
    // this run's own CODEX_HOME, since the event stream states none. Still two states and never one:
    // null = "this engine did not report", never the requested tier wearing the word "actual".
    // gateway.mjs records the absence as modelBasis:"unknown".
    modelWire: ev.model ?? null,
    // SPEED GAUGE: what the turn asked for, and that the program did not say what it served (speedOfCodexTurn).
    speed: speedOfCodexTurn(speed.sent, speed.standardBecause),
    sessionRef: ev.threadId ?? resumeRef ?? null,
    // hardWall vs stall: same null-usage kill shape, distinguished for classifyWedge (a hard-wall grind is
    // a `timeout`, a 0-token stall is a `lane_wedge`).
    // thought: NULL, not false — codex has its own reasoning-event vocabulary which has not been probed,
    // so this engine cannot honestly answer "did thinking engage". null = "engine does not report",
    // explicitly distinct from false = "reported, and it did not". Making codex report truthfully is
    // separate work; it is not the live engine (CLEAROTRON_AI=anthropic-agent).
    // rateLimitBasis: "text-match" says the cap was read out of an error MESSAGE, not out of a
    // provider signal — codex emits none. It is what tells a reader that a park classified this way is
    // as good as the words codex happened to use, and it is absent on a stall, which is the pair the
    // issue is about: a stall carries `stalled` and no rate-limit fields at all.
    // — the MCP gauge, written UNCONDITIONALLY like every other gauge on this
    // row. `mcpToolCalls: 0` with `mcpToolCallsRefused: 3` is the state this issue exists for, and it
    // must be impossible to read as "made none": two integers, never one. These are deliberately NOT
    // folded into `toolCalls`, which on anthropic-agent counts EVERY tool — codex's stream carries only
    // its MCP items, so one name for two populations would make a cross-engine comparison a lie. codex
    // still cannot report a whole-turn tool count, so `toolCalls` stays null, which is the house rule
    // for "this engine does not report" rather than "it called nothing".
    ...mcpToolGauge(ev),
    // The refused count under the name the attempt row reads on both engines. Codex keeps its shell, and every
    // command it runs is a `command_execution` item: counted once per item id, failed ones included.
    toolCallsRefused: mcpToolGauge(ev).mcpToolCallsRefused,
    commandToolCalls: codexCommandCalls(ev),
    // The per-name split of the calls codex reports (see codexToolCallsByName), what the session went
    // through (session-record.mjs: every turn ending and stream error, in order), and the raw stream.
    toolCallsByName: codexToolCallsByName(ev), toolCallsErroredByName: codexToolServerErrors(ev),
    session: sessionSummary(ev.session), stream: ev.stream ?? null,
    // Start-up, tool wait and active time, as the Anthropic engine reports them (codexTiming).
    ...codexTiming(ev, r.wall * 1000),
    writesFailed: ev.writesFailed ?? 0,
    commandsFailed: ev.commandsFailed ?? 0,
    commandFailures: ev.commandFailures ?? [],
    signals: {
      stalled: stallKill || undefined, hardWall: r.hardWall || undefined,
      // The usage was read off codex's session rollout because the turn never reached turn.completed: the
      // same class the Claude adapter journals for a usage it rebuilt from its stream (run-economics.mjs).
      usageStreamed: ev.usageFromRollout || undefined,
      // A gather stage that ran with none of its tools produced prose and no instrumented half. The
      // turn is still `ok` here — whether a refusal should FAIL the turn changes what a client
      // receives and is not this adapter's call — but nothing downstream can any longer fail to know.
      mcpRefused: mcpToolGauge(ev).mcpToolCallsRefused > 0 || undefined,
      rateLimited: rateLimited || undefined,
      // The engine's sign-in could not be refreshed: what the operator runs to fix it. The gateway names the
      // stage's failure with it.
      signedOut: signedOut ? "codex sign-in expired — run `codex login`, then start the search again" : undefined,
      // A renewal attempt failed and was not refused, on a turn that ended or one the watchdog stopped. Read by the
      // run door only; a stage's ladder treats the turn as any failed turn.
      refreshFailed: refreshFailed || undefined,
      // Every tool call refused and none completed: codex's own sandbox on this host, and what fixes it. The
      // turn is still `ok` here; when the stage then fails, the gateway names its failure with this, as it
      // names a sign-in, instead of the missing file the refusal left behind.
      toolsRefused: everyToolCallRefused(mcpToolGauge(ev))
        ? "codex refused every tool call this search needs — set CLEAROTRON_CODEX_SANDBOX_BYPASS=1 in this install's environment file, or use the Anthropic engine, then start the search again"
        : undefined,
      rateLimitBasis: rateLimited ? "text-match" : undefined,
      // resetsAtBasis (2026-08-20): same honesty as rateLimitBasis one line up, for the reset
      // CLOCK rather than the classification. codex states its reset as human prose with NO timezone
      // ("try again at Aug 22nd, 2026 9:06 AM"), so the ISO we derive is a reading of that prose in the
      // box's own zone — never a provider fact. Absent when no hint was found, exactly as `resetsAt` is.
      resetsAtBasis: resetsAt ? "text-parsed" : undefined,
      resetsAt, thought: null,
    },
  };
}

// A START THAT LOST THE SANDBOX'S MOUNT RACE. Codex's sandbox sets up its view of each writable folder before the session
// starts, placing and removing placeholders for the names it protects (.git, .aws, .agents). Two sessions starting in one
// run folder can meet each other's placeholder in the moment it disappears, and the later start fails before its thread
// exists: "bwrap: Can't mount tmpfs on /newroot<folder>/.agents", or "Can't remount readonly on /newroot<folder>". Measured
// on codex-cli 0.172.0, 2026-12-07: 5 of 18 sessions failed this way when six at a time started in one shared folder, and
// none of 6 did with a folder each. Nothing was spent and nothing was written, so the start is simply made again, at once,
// inside the same turn: it costs the stage no attempt from its ladder and no retry delay.
export const SANDBOX_START_RACE_RE = /bwrap: Can't (?:mount tmpfs on|remount readonly on) \/newroot/;
export const SANDBOX_START_RETRIES = 2;
/** A turn that failed at its sandbox's start: no thread, no usage, the race's own words, and nothing that stopped it. PURE. */
export function lostSandboxStart(r, ev) {
  return Boolean(r) && !r.spawnError && !r.killed && !r.overflow && !r.stallKill
    && !ev?.threadId && !ev?.turnCompleted && ev?.usage == null
    && SANDBOX_START_RACE_RE.test(`${r.stderr ?? ""}\n${ev?.turnFailed ?? ""}\n${ev?.streamError ?? ""}`);
}

function errResult(t0, e, resumeRef) {
  return {
    code: 1, killed: false, wall: (Date.now() - t0) / 1000, stdout: "",
    stderr: `openai-agent error: ${e?.message ?? e}`, laneWaitMs: 0,
    json: null, usage: null, modelWire: null, sessionRef: resumeRef ?? null,
    // No session ran: nothing to have been interrupted, no stream.
    toolCallsByName: null, toolCallsErroredByName: null, session: null, stream: null,
  };
}

// THE LONGEST OPENING MESSAGE CODEX TAKES, in characters. The program refuses a longer input before any model call,
// whatever the model's own window, so a message over it fails every attempt the same way. The gateway fits the writer's
// message to it where that message is composed (stage-dispatch.mjs); an engine that declares no limit is never fitted.
export const CODEX_INPUT_CHAR_LIMIT = 1_048_576;

export const openaiAgentEngine = {
  name: "openai-agent",
  // A home that lasts for one stage, so its repair turns can resume the session. An engine with no such need omits both.
  makeStageHome: (stage) => makeCodexHome(`stage-${String(stage).replace(/[^a-z0-9-]/gi, "_")}-`),
  releaseStageHome: releaseCodexHome,
  // — WHAT THIS ENGINE GUARANTEES ABOUT SEAT WRITES: NOTHING, and the record now says so.
  // The boundary is a `claude -p` PreToolUse hook and codex has no PreToolUse — an absence by
  // construction, not a misconfiguration. The stage's permission profile grants the whole run folder,
  // `_driver/` included, and nothing on this path refuses the write either. A seat on this engine writing into
  // `_driver/` meets no boundary at all. `run-integrity.mjs` DETECTS drift across a turn and logs it,
  // which is a different thing from refusing the write and must not be read as this field being "some".
  writeBoundary: "none",
  // Capability flags the gateway reads (W2) instead of hardcoding `engine.name === "anthropic-agent"`:
  usesGatherMcp: true,    // codex loads [mcp_servers] under `exec` → the gather stages get their tools
  usesSkillsDir: true,    // needs skillsDir absolutization + a runDir writable root, like the anthropic engine
  inputCharLimit: CODEX_INPUT_CHAR_LIMIT,   // the opening message's length the program accepts (above)
  // `multiProvider: false` sat here. Nothing read it: the cross-provider tail it was declared for was
  // gated on driver.config's own engine set, and both are deleted with the failover chain.
  // Honest provenance for the telemetry stamp: on an openai run, `modelUsed` must be the GPT id, NOT the
  // anthropic-catalog resolution. Non-throwing (unknown → the input) so a stray alias never breaks logging.
  resolveModelId(model) { try { return openaiModel(model) ?? model; } catch { return model; } },
  // What a thinking tier launches as on this engine, so a turn's record can say whether its launch is what the stage declared.
  effortFor,
  // — `stageHome` is the CALLER'S if it passes one, and the caller then owns its lifetime.
  //
  // codex stores sessions under $CODEX_HOME/sessions/ and resolves `resume <id>` against them. Creating
  // and deleting a home per TURN meant every warm resume pointed at a directory that had never heard of
  // the thread. Measured on codex-cli 0.147.0: it does not start fresh, it errors —
  // `thread/resume failed: no rollout found for thread id ... (code -32600)`, exit 1 — with the control
  // (same id, same binary, its own home) resuming cleanly. So every warm-patch retry and every
  // form-repair sub-turn on the codex arm has been failing.
  async runTurn({ message, model, thinking, speed = "standard", timeoutSec, resumeRef, mcpConfig, allowedTools, cwd, skillsDir, skillsGrantRoots, profilesDir, resolveSkill, runDir, output = FILE_OUTPUT, stallSec, stageHome: providedHome, streamFile = null, webSearch = false } = {}) {
    if (!message) throw new Error("openai-agent.runTurn: message is required");
    const t0 = Date.now();
    let codexHome;
    // A home we were GIVEN is never deleted here — the stage that owns the session chain owns the
    // directory, or the next resume in that chain has nothing to resume from again.
    const ownHome = !providedHome;
    try { codexHome = providedHome ?? makeCodexHome("turn-"); }
    catch (e) { return errResult(t0, e, resumeRef); }
    let authMaster = null, seeded = null;
    try {
      // Auth toggle (may throw loud on api-key-without-key — a config error, not a retryable failure).
      const { env: baseEnv, mode } = spawnEnv(process.env, codexHome);
      // The home's own working folder, as the turn's temp folder, with the sandbox on or off.
      const workDir = ensureWorkFolder(codexHome);
      const env = withWorkFolder(baseEnv, workDir);
      if (mode === "subscription") {
        const af = authFilePath(process.env);
        if (!existsSync(af))
          throw new Error(`Codex has no sign-in on this machine (${af} does not exist): run \`codex login\`, or set CLEAROTRON_OPENAI_AUTH_FILE to the file it wrote. To pay per use instead, set CLEAROTRON_AI_BILLING=api-key and CODEX_API_KEY.`);
        // The REAL path, so a master that is itself a link is written where its login actually lives.
        authMaster = realpathSync(af);
        seeded = seedAuth(authMaster, codexHome);
      }
      // Per-run config.toml: the gather MCP servers (translated from the claude-shaped mcpConfig, so
      // gather-config.mjs is untouched) + developer_instructions = the turn's output rule (codex's
      // append-system-prompt equivalent, codexDeveloperInstructions; the shared stage prompts are never mutated).
      //
      // — `toolTimeoutSec` carries THIS TURN'S budget to codex's per-call tool cap. It is written
      // here, before the child is spawned, so the turn's remaining budget is still its whole budget;
      // there is nothing yet to subtract. Without it codex applies its own ~300s default and a long
      // dictated plan dies with no artifact while the stage still had most of its time — the exact
      // shape of a `register-unit:incumbent-class` failure seen in testing, where the tool died long before
      // the stage's own timeout. The same `timeoutSec` also arms the child's hard wall below, which stays the
      // backstop if a tool consumes the lot.
      //
      // — the fence: with the sandbox on, the stage's commands read only the instruction trees, the run
      // folder and the home's working folder (codex-config.mjs, `fenceToml`). The same roots claude's file
      // tools get, and a working folder claude needs none of, since no claude stage runs a command.
      //
      // — what those commands inherit: none of the register and research keys the program holds for its
      // tool servers, and not the Codex key (engine-env.mjs, `codexCommandWithheld`), with codex's shell
      // snapshot off because it replays them (codex-config.mjs, `commandEnvToml`). With the sandbox on or
      // off, since the bypass builds no fence and a command could otherwise print them.
      const fence = codexSandboxBypassed() ? null
        : { runDir, workDir, readRoots: [...(skillsGrantRoots?.length ? skillsGrantRoots : [skillsDir]), codexProgramRoot(codexBin())].filter(Boolean) };
      const configToml = renderCodexConfigToml({ mcpConfig, allowedTools, developerInstructions: codexDeveloperInstructions({ output }), toolTimeoutSec: timeoutSec, fence,
        withheldFromCommands: codexCommandWithheld(), webSearch });
      writeFileSync(join(codexHome, "config.toml"), configToml);

      const input = absolutizeSkillRefs(message, skillsDir, resolveSkill);
      const { args, speed: sent } = buildCodexArgs({ model, thinking, speed, resumeRef, runDir });
      const startOnce = async () => {
        // Stamped HERE, not at function entry: everything above is file writes that can take a moment, and
        // a floor set too early would let a previous turn's rollout back in on a shared home.
        const spawnedAtMs = Date.now();
        // `timed`: this turn's lines are read with their arrival times, so its timing fields are measurements.
        const ev = { threadId: null, usage: null, agentText: "", turnCompleted: false, turnFailed: null, streamError: null, model: null, mcpCalls: new Map(),
          session: newSessionRecord(), timed: true };
        // The raw stream, one file per session beside its dispatch; every line codex wrote on stdout. A start made
        // again takes the next free name beside it (streamSink), so the failed one keeps what it wrote.
        const sink = streamSink(streamFile);
        const r = await runStreamingChild({
          bin: codexBin(), args, input, runDir,
          // — the run dir, not a shared tmpdir. codex makes cwd a workspace root, writable under the
          // stage's profile, so this tightens the writable surface onto the run rather than widening it.
          cwd: resolveSpawnCwd({ cwd, runDir }),
          env, stallSec, timeoutSec,
          onStdoutLine: (line) => {
            sink.write(`${line}\n`);
            parseCodexEvent(line, ev, Date.now() - spawnedAtMs);
            let e; try { e = JSON.parse(line); } catch { return; }
            noteCodexEvent(ev.session, e, Date.now() - t0);
          },
          stderrIsLiveness: true,   // codex streams progress on STDERR → it is liveness for the stall watchdog
        });
        ev.stream = sink.close();
        return { r, ev, spawnedAtMs };
      };
      let { r, ev, spawnedAtMs } = await startOnce();
      // A start that lost the sandbox's mount race is made again at once, up to twice (lostSandboxStart).
      let startRetries = 0;
      while (startRetries < SANDBOX_START_RETRIES && lostSandboxStart(r, ev)) {
        startRetries += 1;
        ({ r, ev, spawnedAtMs } = await startOnce());
      }
      if (r.spawnError) return errResult(t0, r.spawnError, resumeRef);
      // The stream said no model (it never does — see readServedModel); the rollout under THIS run's
      // CODEX_HOME did. Read here, inside the try, because the finally below deletes that dir.
      if (!ev.model) ev.model = readServedModel(codexHome, spawnedAtMs);
      // A turn cut off before turn.completed: what it spent, from the same rollout (readRolloutUsage).
      if (!ev.usage) { ev.usage = readRolloutUsage(codexHome, spawnedAtMs); ev.usageFromRollout = ev.usage != null; }
      // A resumed turn's turn.completed states its thread's running total, earlier turns included. Its own share is in the same rollout; where that cannot be read the total stands, overstated and never understated.
      else if (resumeRef) ev.usage = readRolloutUsage(codexHome, spawnedAtMs) ?? ev.usage;
      const settled = settleTuple({ r, ev, resumeRef, speed: sent });
      // EFFORT GAUGE: the effort the program was started at, read from its own command.
      settled.effort = { sent: launchedCodexEffort(args) };
      // MEMORY GAUGE: whether the program's memories were on, from the config it was handed, and whose home it ran in.
      settled.memory = codexAutoMemory({ configToml, home: ownHome ? "this turn's own Codex home, removed after it" : "the stage's own Codex home, removed after the stage" });
      // How many starts were made again, on the turn's record: a count of the race, which nothing else would show.
      if (startRetries) settled.signals.sandboxStartRetries = startRetries;
      return settled;
    } finally {
      // BEFORE the home can be deleted, here or by the ladder that owns it. A failed write-back leaves the
      // turn's result as it was; the next turn is seeded from the master either way.
      try { if (authMaster) returnAuth(authMaster, codexHome, seeded); } catch { /* the master is unchanged */ }
      if (ownHome && codexHome) releaseCodexHome(codexHome);
    }
  },
};

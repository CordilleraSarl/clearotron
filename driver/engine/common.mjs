// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// engine/common.mjs — shared, engine-AGNOSTIC runtime substrate for the CLI-wrapping engine adapters
// (anthropic-agent = `claude -p`; openai-agent = `codex exec`). Both wrap a long-running child process
// that streams NDJSON and must be governed identically: a detached process-GROUP spawn, a stall
// watchdog (0-liveness kill), a hard-wall kill, a maxBuffer overflow kill, and settle-exactly-once.
//
// This is NEW code, written as a faithful generalization of anthropic-agent.mjs's proven internals
// (the C2 detached-group-kill, the A3 overflow cap, the B1 final-line flush — all battle-tested in
// production). On THIS branch anthropic-agent.mjs is deliberately left byte-untouched and keeps its
// own copy (so this engine work stays merge-clean against the parallel branches editing that file);
// rewiring anthropic-agent onto this module is an optional, separable follow-up. openai-agent.mjs is
// the first consumer.
//
// The substrate is intentionally provider-blind: it knows nothing about claude/codex event shapes. The
// caller passes an `onStdoutLine(line)` sink that parses ONE NDJSON line (accumulating whatever it needs
// via closure), and gets back the low-level process outcome. The caller maps that outcome → the driver's
// normalized runTurn() tuple (engine/CONTRACT.md §1). Kept dependency-free (node built-ins only), like
// the engines it serves.

import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { recordEngineChild, clearEngineChild } from "./child-record.mjs";   //
import { engineSpawn, spawnsDetached, killWindowsTreeNow } from "./engine-spawn.mjs";   // one answer to how a turn starts and ends, on every platform

// ── Shared env-tunable knobs (same names + defaults the anthropic engine already documents) ──────────
// 120s of ZERO streamed output = the silent-provider-stall abort. A healthy turn streams continuously,
// so this never clips a slow-but-working turn. Per-stage stallSec overrides at the call site.
export const stallMs = () => Number(process.env.CLEAROTRON_STALL_MS || 120000);
// Grace between the watchdog's group SIGTERM and the group SIGKILL that follows it. ~5s.
export const killEscalateMs = () => Math.max(50, Number(process.env.CLEAROTRON_KILL_ESCALATE_MS || 5000));

// — STARTUP IS NOT SILENCE. The stall clock measures the gap BETWEEN outputs, but it started at
// spawn, so a child's entire process creation was charged to it. Under concurrent spawning (not CPU load
// — an ambient-load control stayed green) startup p90 measured 376ms against a 300ms deadline, and every
// kill carried ZERO bytes emitted at wall ≈ deadline.
//
// A FLOOR, NOT A RE-BASING, and deliberately so. Re-basing the clock to first output would mean a child
// that emits nothing at all — a startup wedge, precisely this case — never stall-kills and runs to the
// hard wall instead: on a stage with stallSec 1100 / timeoutSec 2250 that doubles the burn on a real
// wedge. The floor keeps the wedge kill and only stops charging startup to the wrong clock.
//
// AND IT CANNOT MOVE PRODUCTION. The smallest stall window that ships is 30s (PROBE_STALL_SEC; the rest
// are 300–1100s, default 120s), so `Math.max(STALL, grace)` returns STALL on every shipping path and the
// default below is unreachable there. This is a latent trap being closed, not a live fault being fixed —
// which is the only reason a change to a kill path is worth making at all.
export const spawnGraceMs = () => Math.max(0, Number(process.env.CLEAROTRON_SPAWN_GRACE_MS || 2000));
// Cap the engine's stdout/stderr: a model that emits one
// endless newline-free line otherwise grows the buffer to the V8 string limit → uncaught RangeError →
// runner crash. Default 64MB (gateway parity); CLEAROTRON_ENGINE_MAX_BUFFER shrinks it for tests.
export const engineMaxBufferChars = () => Math.max(1024, Number(process.env.CLEAROTRON_ENGINE_MAX_BUFFER || 64 * 1024 * 1024));

// ── The output rule: one per turn, by how the turn returns its result, the same text on both engines ──
// A turn hands its result back one of three ways, and its stage's declaration says which (stage-declarations.mjs,
// `turnOutputOf`): through its record tool, which the driver writes the stage's files from; as a file it writes; or
// as its reply, which is read as it stands. Each way gets its own rule and no other. Claude carries it as its
// appended system prompt, Codex as its developer instructions, each followed by the evidence rule. A turn whose
// reply is its result carries no output rule: its prompt says what to reply.
// The file rule is design's, of 2026-11-21, character for character, first written for Codex and now carried by
// both engines. The record rule names the turn's own tool and what to do when the tool refuses a call: correct and call
// again, except after a product fault, which the turn is told not to repeat.
export const FILE_RULE =
  "When the task asks you to write output to an absolute file path, use your file-writing operation to write the " +
  "complete content at that exact path, replacing the previous content if necessary. Text in your reply is discarded. " +
  "Write every required file and verify that it exists before reporting it as written. Reply with just the path or " +
  "paths you wrote and a two- or three-line summary. When the task asks you to fix an existing file, edit only what " +
  "the correction names. If the file is missing, create it in full.";
/** The rule for a turn that hands its result back through its record tool, named. PURE. */
export const recordRule = (tool) =>
  `Return this step's result by calling \`${tool}\`. The driver writes this step's files from that call and does not ` +
  "read your reply text or any file you write. If the tool refuses a call, correct what it names and call it again, " +
  "unless it says the failure is a product fault. Do not stop until the tool accepts the call or reports a product fault.";
// The evidence rule, design's of 2026-11-24 for both engines. It names the tools a step is granted so a research step may
// still gather its evidence; a step held to its supplied evidence says so in its own task.
export const EVIDENCE_RULE =
  "Use only evidence supplied for this task or obtained through the tools it authorizes, and work already accepted for this run.";
/** A turn that does not say how it returns its result writes a file, as every turn did before this rule had kinds. */
export const FILE_OUTPUT = Object.freeze({ kind: "file" });
/** The output rule for a turn, or null for a turn whose reply is its result. PURE. */
export function outputRule(output = FILE_OUTPUT) {
  if (output?.kind === "reply") return null;
  if (output?.kind === "record" && output.tool) return recordRule(output.tool);
  return FILE_RULE;
}
/** What Claude appends to its system prompt for one turn: the output rule, then the evidence rule. PURE. */
export const claudeTurnInstructions = (output = FILE_OUTPUT) => [outputRule(output), EVIDENCE_RULE].filter(Boolean).join(" ");

// ── Skill-ref absolutization (shared verbatim across engines) ────────────────────────────────────────
// The shared stage prompts reference skills by the convention `skills/foo/SKILL.md` — a workspace agent
// resolves these against its workspace cwd, but a headless CLI (cwd = a neutral tmpdir, to avoid loading
// the repo CLAUDE.md) resolves them against /tmp → missing_file. Rewrite every `skills/…md` token to an
// ABSOLUTE path under the configured compute-skills tree. The refs keep their `skills/` prefix, so we
// join onto the PARENT of skillsDir. Engine-localized: the caller's original message is NEVER mutated.
// The negative lookbehind on [\w/.] makes the rewrite IDEMPOTENT — an already-absolute path that
// contains `skills/` is preceded by `/` and so is never double-prefixed. `resolve` (optional) maps a ref
// to a layered overlay-over-base path (driver.config.resolveSkillPath); without it the legacy single-dir
// behaviour stands.
const SKILL_REF = /(?<![\w/.])skills\/[A-Za-z0-9._/-]+\.md/g;
/**
 * Is this tool a stage's own record tool, the call that hands its result back? Any `record_*` tool, by its bare name or under
 * an MCP server (`mcp__recording-<stage>__record_<stage>`). Both engines name a kill's last tool ask with it: a turn whose
 * last asks were only its own record write was finishing, not working, when it was stopped. PURE.
 */
export const isRecordTool = (name) => /(^|__)record_/.test(String(name ?? ""));

export function absolutizeSkillRefs(message, skillsDir, resolve = null) {
  if (!message || (!skillsDir && !resolve)) return message;
  const base = skillsDir ? dirname(skillsDir) : null;   // skillsDir ends in /skills; refs carry their own `skills/` prefix
  return message.replace(SKILL_REF, (m) => (resolve ? resolve(m) : join(base, m)));
}

// ── Envelope synthesis (shared) ──────────────────────────────────────────────────────────────────────
// Build the envelope gateway.mjs's classifiers expect (payloadText, json.status,
// isEmbeddedFallback, isTimeout, isLaneWedge all read this shape), from ALREADY-NORMALIZED primitives so
// it is engine-blind: each engine extracts ok/text/usage/… from its own result event and calls this.
export function buildEnvelope({ text = "", ok, killed, usage = null, summary, runId, stopReason } = {}) {
  return {
    status: ok ? "ok" : (killed ? "timeout" : "error"),
    result: { meta: { agentMeta: { usage } }, payloads: [{ text }] },
    summary, runId, stopReason,
  };
}

// ── The governed streaming child (the heart of the substrate) ────────────────────────────────────────
// Spawn `bin args`, feed `input` on stdin then EOF, stream stdout line-by-line to onStdoutLine, run the
// stall/hard-wall/overflow watchdogs, and resolve the LOW-LEVEL process outcome. Never rejects — a spawn
// failure resolves with { spawnError }. The caller maps the outcome → the normalized runTurn() tuple.
//
// Options:
//   bin, args, input        — spawn target + stdin payload (prompt rides stdin, never argv: MAX_ARG_STRLEN)
//   cwd, env                — spawn cwd / env (caller supplies the auth-scrubbed env)
//   stallSec, timeoutSec    — per-stage overrides (seconds); fall back to stallMs() / a +60s hard wall
//   onStdoutLine(line)      — parse ONE NDJSON stdout line; accumulate via closure. Called for the final
//                             un-terminated line at settle too (unless overflow), so a result event on the
//                             last newline-less line is never dropped (B1).
//   stderrIsLiveness        — true (default): a stderr byte ALSO resets the stall clock. codex streams its
//                             progress on stderr, so its liveness lives there. (claude parity would pass
//                             false — stdout-only liveness — if this substrate is ever adopted there.)
// ── — THE SPAWN CWD IS A GRANTED WRITE ROOT, SO IT IS THE RUN DIR ──────────────────────────────
// Every engine here confines the model's file tools to cwd plus the `--add-dir` roots. So whatever cwd
// is, the model may WRITE there — and it was `tmpdir()`: ONE directory shared by every stage of every run
// on the box, which nothing in the tree ever reads back and no teardown or archive knows exists.
//
// A clearance run wrote four deliverable-shaped documents into it — a 39-platform x 12-variant results
// grid, a supplementary search matrix, a methodology note and an executive summary — simply by inventing
// relative filenames. On production that shape is client matter: a named mark and a full channel matrix
// accumulating unswept in a service account's home, outside the matter archive and outside every
// retention control that applies to a run directory.
//
// `runDir` is ALREADY a granted writable `--add-dir` root on every dispatch that has one, so resolving
// cwd to it grants nothing new — it REMOVES the tmpdir grant. A relative write now lands inside the run,
// where the archive keeps it, teardown removes it, and the stray-artifact detector can see it at all.
// Strictly a tightening.
//
// `tmpdir()` survives for a dispatch with NO run — a probe, a test. That case has no run directory to
// write into, so there is nothing to confine it to, and the neutral-cwd reasoning still applies: cwd is a
// CLAUDE.md-discovery and trust surface, and the driver's own checkout has one.
//
// CLEAROTRON_ENGINE_CWD IS DELETED, not defaulted. An env var whose only job is to relocate a model's write
// root is the mechanism this issue is about, and a flag that can re-open it is not a fix. ONE definition,
// shared by all three engines, because two copies of "where may the model write" is how they drift.
export function resolveSpawnCwd({ cwd, runDir } = {}) {
  return cwd || runDir || tmpdir();
}

export function runStreamingChild({
  bin, args, input,
  cwd, env,
  runDir,            // — the fallback write root when no explicit cwd is given; see resolveSpawnCwd
  stallSec, timeoutSec,
  onStdoutLine,
  stderrIsLiveness = true,
  platform = process.platform,
  endTree = killWindowsTreeNow,
} = {}) {
  const t0 = Date.now();
  const STALL = (Number(stallSec) > 0 ? Number(stallSec) * 1000 : stallMs());
  // — PINNABLE, on the same terms as the anthropic engine's `CLEAROTRON_HARD_MS`. +60s past the stage
  // timeout; NaN/≤0 clamps to 660s so the wall never silently disables. A non-positive or unparseable
  // PIN falls through to that derivation for the same reason — a pin is an instrument, never an off
  // switch. Without it the floor here is 61 SECONDS at the shortest, which is why this clock had no arm
  // and why the grace never reached the line below: no test could drive it without sitting for a
  // minute.
  const pinnedHard = Number(process.env.CLEAROTRON_HARD_MS);
  const hardMs = pinnedHard > 0 ? pinnedHard : (Number(timeoutSec) > 0 ? Number(timeoutSec) + 60 : 660) * 1000;
  const pollMs = Math.max(50, Math.min(1000, Math.floor(STALL / 2)));               // tight for fast tests, ≤1s in prod
  const maxBuffer = engineMaxBufferChars();
  const spawnCwd = resolveSpawnCwd({ cwd, runDir });

  return new Promise((resolve) => {
    // detached:true (C2): a coding CLI spawns its MCP servers as CHILDREN; killing only the direct pid
    // orphans them (a bridge orphan ran 3.5 days, still billing). Detached → the child leads its own
    // process group, so the watchdog's group kills reach the whole tree. stdin is a PIPE (not "ignore"):
    // the prompt rides stdin, never a `-p`/argv element, so it is never subject to MAX_ARG_STRLEN (E2BIG).
    // Windows: not detached, and ended as a tree instead (engine-spawn.mjs says why).
    const run = engineSpawn(bin, args, { platform });
    let killed = false, stallKill = false, overflow = false, settled = false;
    const started = startGovernedChild({ command: run.command, args: run.args, cwd: spawnCwd, env: env || process.env,
      detached: spawnsDetached(platform), input, runDir, platform, endTree });
    if (started.spawnError) return resolve({ spawnError: started.spawnError, wall: (Date.now() - t0) / 1000 });
    const { child, killTree } = started;

    let lastMove = Date.now();
    // — false until the child's FIRST byte on EITHER stream. Not "first liveness byte": a
    // stderr-only child under stdout-only liveness has spoken, so its startup is over and its stall
    // clock must run normally from here.
    let sawOutput = false;
    // — WHEN THE TURN STARTED, as opposed to when the process did. The hard wall measures from here
    // (governWatchdog says why spawn was the wrong t0 and what still bounds a child that never speaks).
    let firstOutputAt = 0;
    const GRACE = spawnGraceMs();

    const watchdog = governWatchdog({ pollMs, stall: STALL, grace: GRACE, hardMs, killTree,
      lastMove: () => lastMove, spoken: () => sawOutput, elapsed: (now) => now - firstOutputAt,
      mark: (why) => { killed = true; if (why === "stall") stallKill = true; } });

    // The shared reader (readGovernedStreams). Both streams speak: spoken is spoken, whether or not stderr counts as
    // liveness, and codex progress lives on stderr, so there it is liveness too. The whole stdout is kept for the caller.
    // Overflow (A3): TRUNCATE at the cap, pull the tree-kill FORWARD (an endless newline-free stream
    // never trips the stall/hard wall — every byte resets the clock), and settle nonzero so the truncated
    // tail is never parsed as a valid result. The group SIGKILL escalation still reaps a spewing tree.
    const reader = readGovernedStreams({ child, maxBuffer, onLine: onStdoutLine, closed: () => settled, stderrIsLiveness,
      onSpoken: () => { sawOutput = true; firstOutputAt ||= Date.now(); },
      onMove: () => { lastMove = Date.now(); },
      onOverflow: () => { overflow = true; killTree(); settle(1); } });

    // error + close can BOTH fire for one failure (Node) → settle EXACTLY once.
    child.on("error", (e) => { if (settled) return; settled = true; clearInterval(watchdog); resolve({ spawnError: e, wall: (Date.now() - t0) / 1000 }); });
    child.on("close", (code) => settle(code));

    function settle(code) {
      if (settled) return; settled = true;
      clearInterval(watchdog);
      // — the turn is over, so the record must not outlive it. Cleared only if it
      // still names THIS child: a slow-exiting child must not erase the record of the one that replaced
      // it, or a later stop targets a process that finished ten minutes ago.
      clearEngineChild(runDir, child?.pid);
      // Reap the pipes: an overflow settle fires while a SIGTERM-immune spewer still holds stdout, so
      // settlement must never wait on a pipe some straggler keeps open (the group SIGKILL reaps the tree).
      try { child.stdout.destroy(); } catch { /* stream gone */ }
      try { child.stderr.destroy(); } catch { /* stream gone */ }
      // B1: flush the final, un-terminated line — but NEVER the truncated overflow tail. The decoders give up
      // what they held: a character the program never finished reads as a replacement character, once.
      reader.flush();
      resolve({
        rawCode: typeof code === "number" ? code : null,
        killed, stallKill,
        hardWall: (killed && !stallKill) || false,   // watchdog killed at the hard wall, NOT a 0-liveness stall
        overflow,
        wall: (Date.now() - t0) / 1000,
        stdout: reader.stdout(),
        stderr: reader.stderr(),
        maxBuffer,   // echoed so the caller's overflow stderr signature can name the exact cap
      });
    }
  });
}

// ── THE GOVERNED CHILD AND ITS WATCHDOG, BOTH ENGINES' ───────────────────────────────────────────────
//
// Each engine starts its program, feeds it its input, records it as the run's, ends its tree and watches it for a
// stall the same way. The Claude adapter kept its own copy of all of it; both adapters now take these two, and each
// keeps what is its own: how it reads its streams, what counts as progress, and how it settles.

/**
 * Start the program: spawn it, feed it `input` on stdin then EOF, and record it as the run's child. Returns the child,
 * the moment before the spawn (what the turn starts is started after it), a getter for when it exited, and the ONE
 * tree kill: a group SIGTERM, then a group SIGKILL after killEscalateMs(), armed once however often the watchdog asks.
 * On Windows the tree is ended by its own stop, which says so when it finds nothing of this turn left. `onKill` runs
 * at every ask, before the arm, so a caller can record what it saw when the kill was decided. A spawn that throws
 * returns `{ spawnError }`.
 */
export function startGovernedChild({ command, args, cwd, env, detached, input, runDir, platform = process.platform, endTree = killWindowsTreeNow, onKill = null, starttimeOfAsync = undefined }) {
  let child;
  const spawnedAt = Date.now();   // before the spawn: what the turn starts is started after this
  try { child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], cwd, env, detached }); }
  catch (e) { return { spawnError: e }; }
  let exitedAt = null;
  child.once("exit", () => { exitedAt = Date.now(); });
  // — WRITE THE CHILD DOWN, so a stop can target this run's turn rather than hunt
  // for it. Best effort and never fatal: a dispatch that cannot write this must still run, because
  // failing here costs a stop that falls back to the boundary, and throwing here costs the run.
  // On Windows the record is written when the child's start time has been read, without holding this turn
  // rather than through a synchronous PowerShell start; a turn that has already exited by then is not written down.
  recordEngineChild(runDir, child.pid, { platform, gone: () => exitedAt !== null, ...(starttimeOfAsync ? { starttimeOfAsync } : {}) });
  child.stdin.on("error", () => {});   // ignore EPIPE if the child already died (close/error settles)
  try { child.stdin.write(input ?? ""); child.stdin.end(); } catch { /* child gone — handled by close/error */ }
  // Group kill (C2): SIGTERM the whole process group, then group SIGKILL after the escalation grace.
  // ESRCH/EPERM (group already gone / not ours) falls back to the direct child.kill. The escalation
  // timer is unref'd and NOT cleared on settle — the direct child exiting on SIGTERM must not save a
  // SIGTERM-immune MCP straggler from the group SIGKILL.
  let escalation = null;
  // Windows has no group to signal: the whole tree is ended at once, and the escalation below then finds
  // nothing left to end.
  // EVEN WHEN THE PROGRAM ITSELF HAS EXITED: its tool servers may run on, and only the stop that knows
  // when the turn was spawned and ended can tell them from a stranger (killWindowsTreeNow). The first
  // stop that ends nothing says so; the escalation after it expects to find nothing.
  const groupKill = platform === "win32"
    ? (sig) => { const n = endTree({ pid: child.pid, since: spawnedAt, until: exitedAt }); if (!n && sig === "SIGTERM") process.stderr.write(`[engine] the Windows stop found nothing of this turn left to end (program ${child.pid})\n`); }
    : (sig) => { try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch { /* already gone */ } } };
  const killTree = () => {
    onKill?.();
    if (escalation) return;   // the watchdog polls — arm the escalation exactly once
    groupKill("SIGTERM");
    escalation = setTimeout(() => groupKill("SIGKILL"), killEscalateMs());
    escalation.unref?.();
  };
  return { child, spawnedAt, exitedAt: () => exitedAt, killTree };
}

/**
 * The watchdog: every `pollMs`, end the tree when the child has gone quiet, and say why through `mark`.
 *   - "stall"      no streamed byte for the stall window. Before the first byte the deadline is the LARGER of the window
 *                  and the spawn grace, so a slow process creation cannot be read as a stall.
 *   - "noProgress" no honest progress for `noProgressMs` (`progressIdle`, where the engine measures progress), with the
 *                  same grace before the first byte.
 *   - "trickle"    output below the engine's rate floor (`isTrickling`), once the child has spoken.
 *   - "hardWall"   the hard wall, once the child has spoken: `elapsed` since then, which an engine may measure as active
 *                  time rather than wall time.
 * `onTick` runs first at every poll; `onSilentIdle` is handed the progress clock while the child has not spoken.
 * Returns the interval, which the caller clears when it settles. Only a stall and a hard wall apply where a hook is absent.
 */
export function governWatchdog({ pollMs, stall, grace, hardMs, lastMove, spoken, elapsed, killTree, mark,
  onTick = null, progressIdle = null, noProgressMs = 0, onSilentIdle = null, isTrickling = null }) {
  return setInterval(() => {
    onTick?.();
    const now = Date.now();
    const started = spoken();
    const progIdle = progressIdle ? progressIdle(now) : null;
    if (!started && progIdle !== null) onSilentIdle?.(progIdle);
    if (now - lastMove() >= (started ? stall : Math.max(stall, grace))) { mark("stall"); killTree(); }
    else if (progIdle !== null && progIdle >= (started ? noProgressMs : Math.max(noProgressMs, grace))) { mark("noProgress"); killTree(); }
    // ONE CONDITION, NOT A NESTED BLOCK. An `else if (enabled) { if (trickling) … }` would swallow
    // the chain: with the floor enabled and the rate healthy, the hard wall below would never be
    // reached, and the only clock that bounds a turn producing tokens at a normal rate forever would
    // have been switched off by adding this one.
    else if (started && isTrickling?.(now)) { mark("trickle"); killTree(); }
    // — THE HARD WALL RUNS FROM THE FIRST BYTE, never from spawn. Process startup is not the turn: against a
    // tight pin it was the whole budget, and against the shipping 660s ceiling it charged ~0.15% to every turn
    // for no reason anyone chose. A CHILD THAT NEVER SPEAKS IS STILL BOUNDED, so this is not a ceiling removal:
    // the stall branch above fires at max(stall, grace) whether or not a byte ever arrives, and it is checked first.
    else if (started && elapsed(now) >= hardMs) { mark("hardWall"); killTree(); }
  }, pollMs);
}

/**
 * The reader: the program's stdout and stderr, each decoded as a stream so a character split across chunks arrives
 * whole, stdout split into lines, and both held under `maxBuffer`. Each engine passes its own rules:
 *   - `stderrSpeaks`      a stderr byte counts as the program having spoken (`onSpoken`). Off where the protocol is on
 *                         stdout alone and stderr carries notices a program writes before it has done anything.
 *   - `stderrIsLiveness`  a stderr byte resets the stall clock (`onMove`), as for a program that streams its progress there.
 *   - `keepStdout`        the whole stdout is kept (`stdout()`) and counted against the cap beside the line buffer.
 *   - `onChunk`           each raw stdout chunk, before it is decoded, for an engine that writes the stream as it came.
 *   - `guardLines`        an exception from `onLine` is contained rather than thrown out of the stream's handler.
 * `onLine` receives each line, trimmed, and never an empty one. Past the cap the buffer is cut at it, `onOverflow` runs
 * once, and nothing more is read. Nothing is read once `closed()` says the turn has settled. At settle, `flush()` hands
 * the final unterminated line to `onLine`, unless the reader overflowed: a truncated tail is never parsed.
 */
export function readGovernedStreams({ child, maxBuffer, onLine = null, onSpoken, onMove, onOverflow, closed,
  onChunk = null, stderrSpeaks = true, stderrIsLiveness = true, keepStdout = true, guardLines = true }) {
  // A CHUNK IS NOT A CHARACTER. A pipe hands the output over in chunks, and a character of two or more bytes can
  // straddle two of them: decoded one chunk at a time, its halves read as replacement characters. One decoder per
  // stream holds a split character's first bytes until the rest arrive.
  const outText = new StringDecoder("utf8"), errText = new StringDecoder("utf8");
  let buf = "", all = "", err = "", overflow = false;
  const emit = (line) => {
    const t = line.trim(); if (!t) return;
    if (!guardLines) { onLine?.(t); return; }
    try { onLine?.(t); } catch { /* a bad sink must never crash the reader */ }
  };
  const over = () => { if (overflow) return; overflow = true; onOverflow(); };
  child.stdout.on("data", (d) => {
    if (closed() || overflow) return;
    onSpoken();                // the child has spoken; startup is over
    onMove();                  // ANY streamed byte = liveness → resets the stall clock
    onChunk?.(d);
    const s = outText.write(d);
    buf += s; if (keepStdout) all += s;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) { emit(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
    if (buf.length > maxBuffer || (keepStdout && all.length > maxBuffer)) { buf = buf.slice(0, maxBuffer); over(); }
  });
  child.stderr.on("data", (d) => {
    if (closed() || overflow) return;
    if (stderrSpeaks) onSpoken();
    if (stderrIsLiveness) onMove();
    err += errText.write(d);
    if (err.length > maxBuffer) { err = err.slice(0, maxBuffer); over(); }
  });
  return {
    flush() {
      if (!overflow) { const tail = outText.end(); buf += tail; if (keepStdout) all += tail; err += errText.end(); emit(buf); }
      buf = "";
    },
    stdout: () => all,
    stderr: () => err,
  };
}

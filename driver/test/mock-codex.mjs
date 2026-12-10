#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Mock `codex` for offline openai-agent engine tests. Reads the prompt from STDIN (the engine passes the
// `-` placeholder), emits a valid codex `--json` JSONL sequence (thread.started → turn.started →
// item.completed{agent_message} → turn.completed), and writes the stage's output file to the ABSOLUTE
// path named in the prompt — the SAME mock-stage-fixtures the mock-claude corpus uses, so
// the $0 pipeline runs engine-parametric on CLEAROTRON_AI=openai-agent with zero stage changes.
//
// Env knobs mirror mock-claude (same names where shared, MOCK_CODEX_* where codex-specific):
//   MOCK_CODEX_STALL=1     — emit the opening events then go SILENT → the engine stall-watchdog must kill it
//                            (=mid: one agent message after them, so the turn is cut off mid-stream;
//                            + MOCK_STALL_TREE_PIDFILE=<file> to leave a grandchild running; mock-stall-tree.mjs)
//   MOCK_CODEX_FAIL=1      — emit turn.failed + exit 1 (a failed turn → nonzero_exit_1)
//   MOCK_CODEX_RENEWAL_FAILED=<file> (+ MOCK_CODEX_RENEWAL_LINES) — once, a turn whose sign-in renewal did not get
//                            through, as codex 0.162.0 reports it (its block follows `open` below)
//   MOCK_CODEX_NOFILE=1    — do not write the output file (drives the missing_file ladder)
//   MOCK_CODEX_SANDBOX_RACE=<file> (+ MOCK_CODEX_SANDBOX_RACE_TIMES=<n>) — the first <n> starts lose the sandbox's
//                            mount race and fail before any thread (its block follows the call log below)
//   MOCK_CODEX_RESULT=<t>  — the agent_message text (default "mock codex ok")
//   MOCK_CODEX_SESSION=<id>— thread_id (default derived); a `resume <id>` echoes <id> back as the thread
//   MOCK_CODEX_USAGE=<json>— turn.completed usage override (codex shape: input_tokens/cached_input_tokens/output_tokens)
//   MOCK_CODEX_RATELIMIT=1 — a 429/rate-limit turn.failed + exit 1 (engine regexes it → signals.rateLimited)
//   MOCK_CODEX_RATELIMIT_MSG=<t> — the turn.failed message text (default a bare 429; set one carrying a
//                            retry hint to exercise the engine's resetsAt parse)
//   MOCK_CODEX_ROLLOUT_MODEL=<id> — write a codex-shaped session rollout under $CODEX_HOME naming <id>
//                            as the served model, the way real codex does. Absent → no rollout,
//                            which is the "engine did not report" path.
//   MOCK_CODEX_ROLLOUT_TOKENS=<json> — a list of per-response token shares (codex shape); each is written to the
//                            rollout as a `token_count` event with the running total, stamped now, before the
//                            turn goes on. With MOCK_CODEX_STALL, a turn cut off after spending them.
//   MOCK_CODEX_NO_NEWLINE=1— emit the final turn.completed with NO trailing newline (B1 final-line flush)
//   MOCK_CODEX_SLOW_STREAM=<ms> [+ MOCK_CODEX_SLOW_COUNT] — a healthy-but-slow turn (a delta every <ms>)
//   MOCK_CODEX_CALL_LOG=<file> — append {argv, prompt, codexHome, configToml, hasAuth, envNames, tempFolders} per call
//                            (assert wiring); envNames are the NAMES of the environment it was started with, never a
//                            value; tempFolders are the three temp-folder paths it was handed, which are paths, not secrets
//   MOCK_CODEX_FILE=<content>  — engine-test mode: write <content> to the path parsed from the prompt
//   MOCK_CODEX_MCP_REFUSED=<n> — emit <n> MCP tool calls refused before reaching their server, in the
//                            shape codex 0.150.1 streams when its sandbox refuses them, then finish the
//                            turn as usual (the turn still reports success)
//   MOCK_CODEX_TOOLS_UNUSED=1 — handed the engine probe's tool, answer WITHOUT calling it (by default the
//                            probe's `ping` completes and the reply carries its word, as a working codex does)
// Shared with the corpus (identical semantics to mock-claude, so pipeline.mock runs parametric):
//   MOCK_FAIL_STAGE=<substr[&&substr]>  — fail (stderr + exit 1) the turns whose prompt contains ALL parts
//   MOCK_BARRIER_FILE=<path>            — hold the matter-frame turn until the sentinel appears
//   MOCK_WARM_MODE=flake|draft|soft_fail|stubborn — the warm-patch ladder (resume detected via the patch msg)
import { writeFileSync, mkdirSync, appendFileSync, existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { applyStageWrites, beforeForcedFailure, breakFindingsAfterWrites } from "./mock-stage-fixtures.mjs";
import { stageTextOf } from "../manuals-inline.mjs";
import { stallTree } from "./mock-stall-tree.mjs";

const argv = process.argv.slice(2);

// `--version` ANSWERS AND EXITS, like the binary this stands in for. A real CLI prints a version, writes
// nothing, reads no stdin and records no turn — and the driver now probes it at dispatch to record which
// build served a run. A mock that fell through to the stage path would block on a stdin that never
// closes, append a line to the call log, and make every attempt count in every arm one higher than the
// dispatch it is measuring. Faithfulness here is not a courtesy to the probe; it is what keeps the mock
// a stand-in rather than a different program.
if (argv.includes("--version")) { process.stdout.write("codex-cli 0.5.0\n"); process.exit(0); }

async function readStdin() {
  if (process.stdin.isTTY) return "";
  process.stdin.setEncoding("utf8");
  let d = "";
  for await (const chunk of process.stdin) d += chunk;
  return d;
}
const wireMsg = await readStdin();
// THE STAGE'S OWN TEXT decides which stage this mock answers; the manuals a fresh session carries are not it.
const msg = stageTextOf(wireMsg);

// resume subcommand: `exec … resume <thread-id> -`. The id is the token after "resume" that is not a flag.
const resumeIdx = argv.indexOf("resume");
const resumed = resumeIdx >= 0 ? (argv.slice(resumeIdx + 1).find((a) => a && a !== "-" && !a.startsWith("-")) ?? "") : "";

// ──: A RESUME AGAINST A HOME THAT NEVER SAW THE THREAD MUST FAIL, THE WAY REAL CODEX FAILS ─────
//
// This mock used to echo whatever id it was handed straight back as the thread, so it could not tell a
// live session from a dead one and NO test could catch the per-turn-CODEX_HOME bug: the engine test
// "warm-resume: resumeRef threads a `resume <id>` subcommand" asserted the argv wiring, which was
// correct, and passed while every real warm resume on this engine failed.
//
// Measured on codex-cli 0.147.0 and reproduced here exactly, including the exit code:
//   Error: thread/resume: thread/resume failed: no rollout found for thread id <id> (code -32600)
//
// STRICT ONLY WHEN THIS MOCK IS ACTING AS A SESSION STORE (MOCK_CODEX_SESSION_STORE=1). Making strict
// the DEFAULT broke engine.openai.integration.test.mjs: that test drives the missing_file ladder, whose
// retry passes a resumeRef, and a mock with no rollout to find then exited 1 — so the ladder reported
// `nonzero_exit_1` instead of `missing_file` and the test failed on a class it never meant to exercise.
// Every existing test that threads a resumeRef without seeding a session is entitled to the old
// permissive behaviour; only a test that opted INTO session persistence gets a store that can say no.
const codexHomeDir = process.env.CODEX_HOME || "";
// MEMORIES, by the vendor's documented rule (driver/engine/auto-memory.mjs quotes the pages): off by default, on only where
// the home's config.toml says `memories = true` in its [features] table, and kept under the Codex home.
//   MOCK_CODEX_MEMORY_LOG=<file>   — one JSON line per session: { memories: "on"|"off", notes: the note files its home holds }
//   MOCK_CODEX_MEMORY_WRITE=<text> — the session leaves <text> as a note in its home's memories_v2/, as any session could
if (process.env.MOCK_CODEX_MEMORY_LOG || process.env.MOCK_CODEX_MEMORY_WRITE) {
  let toml = ""; try { toml = readFileSync(join(codexHomeDir, "config.toml"), "utf8"); } catch { /* no config */ }
  const features = /^\[features\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(toml)?.[1] ?? "";
  const memories = /^memories\s*=\s*true\s*$/m.test(features) ? "on" : "off";
  const notes = [];
  for (const d of ["memories", "memories_v2"]) { try { for (const f of readdirSync(join(codexHomeDir, d))) notes.push(`${d}/${f}`); } catch { /* none */ } }
  if (process.env.MOCK_CODEX_MEMORY_LOG) appendFileSync(process.env.MOCK_CODEX_MEMORY_LOG, JSON.stringify({ memories, notes }) + "\n");
  if (process.env.MOCK_CODEX_MEMORY_WRITE) { mkdirSync(join(codexHomeDir, "memories_v2"), { recursive: true }); writeFileSync(join(codexHomeDir, "memories_v2", "note.md"), process.env.MOCK_CODEX_MEMORY_WRITE + "\n"); }
}
const sessionsDir = codexHomeDir ? join(codexHomeDir, "sessions") : "";
const rolloutFor = (id) => {
  if (!sessionsDir || !existsSync(sessionsDir)) return null;
  const stack = [sessionsDir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) stack.push(f);
      else if (e.name.startsWith("rollout-") && e.name.includes(id) && e.name.endsWith(".jsonl")) return f;
    }
  }
  return null;
};
if (resumed && process.env.MOCK_CODEX_SESSION_STORE === "1" && !rolloutFor(resumed)) {
  process.stderr.write(`Error: thread/resume: thread/resume failed: no rollout found for thread id ${resumed} (code -32600)\n`);
  process.exit(1);
}
const session = process.env.MOCK_CODEX_SESSION || resumed || ("mock-thread-" + Buffer.from(msg).length.toString(36));

// THE ENGINE PROBE'S TOOLS, read off the rendered config.toml the way codex reads it: the probe server's
// arguments after its path are the words `ping`, `note` and `look` return, in that order. A working codex
// calls each and answers with the words; a refusing one (MOCK_CODEX_MCP_REFUSED) never reaches the server,
// so it has no word to give. MOCK_CODEX_TOOLS_UNUSED=1 answers without calling them.
//   MOCK_CODEX_REFUSE_TOOLS=<tool,…> — refuse only those probe tools, as codex does a tool whose approval
//                            it will not give; the others complete, and the reply lacks the refused words
//   MOCK_CODEX_WRITE_FAILED=1 — the probe's file write is a `file_change` that fails, as codex 0.156.1 reports
//                            it when its sandbox cannot start, and no file appears
//   MOCK_CODEX_PROBE_NO_WRITE=1 — answer with the words and write nothing, as a model that skipped a step
// THE PROBE'S COMMAND: a probe prompt that asks for `cat "<file>"` gets a `command_execution` item that reads
// the file, and the word it holds joins the reply, as a working codex answers it.
//   MOCK_CODEX_COMMAND_FAILED=1 — the command is a `command_execution` that fails the way codex 0.158.0-alpha.2
//                            reports it when its sandbox cannot start a command, and the reply lacks the word
//   MOCK_CODEX_COMMAND_SKIPPED=1 — no command runs and the reply lacks the word, as a model that skipped a step
//   MOCK_CODEX_COMMAND_MISTYPED=1 — the model runs `cat` of a mistyped path on a working machine: codex reports
//                            the command failed (it marks any non-zero exit so), and the reply lacks the word
const PROBE_TOOL_NAMES = ["ping", "note", "look"];
const probeWords = (() => {
  if (process.env.MOCK_CODEX_TOOLS_UNUSED || Number(process.env.MOCK_CODEX_MCP_REFUSED || 0) > 0) return null;
  try {
    const toml = readFileSync(join(process.env.CODEX_HOME || "", "config.toml"), "utf8");
    const args = toml.match(/\[mcp_servers\.probe\][\s\S]*?args = (\[[^\]]*\])/)?.[1];
    const words = args ? JSON.parse(args).slice(1) : [];
    return words.length ? words : null;
  } catch { return null; }
})();
const refusedProbeTools = new Set(String(process.env.MOCK_CODEX_REFUSE_TOOLS || "").split(",").filter(Boolean));
/** The words the reply carries: those of the probe tools that were not refused. */
const probeReplyWords = probeWords ? PROBE_TOOL_NAMES.map((t, i) => (refusedProbeTools.has(t) ? null : probeWords[i])).filter(Boolean) : null;
/** The word the probe's command printed, once it has run; it joins the reply. */
let probeCommandWord = null;

// Call log: the real argv (flags) + the stdin prompt + the rendered config.toml (read from CODEX_HOME while
// it still exists — the engine deletes it after) so a test can assert the codex wiring faithfully.
if (process.env.MOCK_CODEX_CALL_LOG) {
  let configToml = "", hasAuth = false;
  try {
    const home = process.env.CODEX_HOME;
    if (home) {
      try { configToml = readFileSync(join(home, "config.toml"), "utf8"); } catch { /* none */ }
      hasAuth = existsSync(join(home, "auth.json"));
    }
  } catch { /* best-effort */ }
  try { appendFileSync(process.env.MOCK_CODEX_CALL_LOG, JSON.stringify({ argv, prompt: msg, wire: wireMsg, codexHome: process.env.CODEX_HOME || null, configToml, hasAuth, envNames: Object.keys(process.env).sort(),
    tempFolders: { TMPDIR: process.env.TMPDIR ?? null, TMP: process.env.TMP ?? null, TEMP: process.env.TEMP ?? null } }) + "\n"); } catch { /* best-effort */ }
}

// ── A LOGIN THAT ROTATES, and a provider that accepts each refresh token ONCE. ──
//   MOCK_CODEX_AUTH_LEDGER=<file>  every refresh token this stand-in provider has consumed. A turn reads
//                                  $CODEX_HOME/auth.json and refuses it, the way codex reports the 401,
//                                  when its refresh token is in the ledger. Otherwise the turn consumes the
//                                  token and writes the rotated login. Every turn refreshes, which is
//                                  stricter than real codex, which refreshes only when the access token expires.
//   MOCK_CODEX_AUTH_WRITE=inplace|rename  how the rotated login is written: through whatever sits at
//                                  auth.json, a link included, or as a new file renamed over it, which
//                                  replaces a link.
if (process.env.MOCK_CODEX_AUTH_LEDGER && codexHomeDir) {
  const seat = join(codexHomeDir, "auth.json");
  const ledger = process.env.MOCK_CODEX_AUTH_LEDGER;
  const login = JSON.parse(readFileSync(seat, "utf8"));
  const spent = existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n") : [];
  if (spent.includes(login.tokens.refresh_token)) {
    process.stderr.write('ERROR codex_login::auth::manager: Failed to refresh token: 401 Unauthorized: {"error":{"message":"Your refresh token has already been used to generate a new access token. Please try signing in again."}}\n');
    process.exit(1);
  }
  appendFileSync(ledger, `${login.tokens.refresh_token}\n`);
  const rotated = JSON.stringify({ ...login, tokens: { ...login.tokens, refresh_token: `${login.tokens.refresh_token}+` }, last_refresh: new Date().toISOString() });
  if (process.env.MOCK_CODEX_AUTH_WRITE === "rename") { writeFileSync(`${seat}.tmp`, rotated); renameSync(`${seat}.tmp`, seat); }
  else writeFileSync(seat, rotated);
}

// ── A START THAT LOSES THE SANDBOX'S MOUNT RACE. ──
//   MOCK_CODEX_SANDBOX_RACE=<file>    the first MOCK_CODEX_SANDBOX_RACE_TIMES starts (default 1), counted in <file>, fail
//                                  before any thread as codex 0.172.0 does when its sandbox loses the race: nothing
//                                  on stdout, the error on stderr, exit 1. The two forms alternate. Later starts answer as usual.
if (process.env.MOCK_CODEX_SANDBOX_RACE) {
  const counter = process.env.MOCK_CODEX_SANDBOX_RACE;
  const failed = existsSync(counter) ? Number(readFileSync(counter, "utf8")) || 0 : 0;
  if (failed < Number(process.env.MOCK_CODEX_SANDBOX_RACE_TIMES || 1)) {
    writeFileSync(counter, String(failed + 1));
    const folder = process.cwd();
    process.stderr.write(failed % 2 === 0
      ? `Error: thread/start: thread/start failed: error creating thread: failed to load AGENTS.md instructions for environment \`local\`: fs sandbox helper failed with status exit status: 1: bwrap: Can't mount tmpfs on /newroot${folder}/.agents: No such file or directory (code -32603)\n`
      : `Error: thread/start: thread/start failed: error creating thread: fs sandbox helper failed with status exit status: 1: bwrap: Can't remount readonly on /newroot${folder}: Unable to find "/newroot${folder}" in mount table (code -32603)\n`);
    process.exit(1);
  }
}

const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const open = () => { send({ type: "thread.started", thread_id: session }); send({ type: "turn.started" }); };

// ── A RENEWAL THAT FAILED FOR A PASSING REASON, once. ──
//   MOCK_CODEX_RENEWAL_FAILED=<file>  while <file> does not exist, create it and fail the turn as codex 0.162.0
//                                  does when its sign-in renewal does not get through: the renewal lines on
//                                  stderr, a failed turn, exit 1. Once <file> exists, answer as usual.
//   MOCK_CODEX_RENEWAL_LINES=<path>   those lines. By default fixtures/codex-renewal-dropped.txt: a dropped
//                                  connection, captured offline on 2026-11-03, with the stand-in's address
//                                  replaced by the provider's.
//   MOCK_CODEX_RENEWAL_STALL=1        the turn does not end: codex keeps retrying a renewal whose connection
//                                  drops, so the lines are written and the turn goes silent until a watchdog stops it.
if (process.env.MOCK_CODEX_RENEWAL_FAILED && !existsSync(process.env.MOCK_CODEX_RENEWAL_FAILED)) {
  writeFileSync(process.env.MOCK_CODEX_RENEWAL_FAILED, "failed\n");
  process.stderr.write(readFileSync(process.env.MOCK_CODEX_RENEWAL_LINES || new URL("./fixtures/codex-renewal-dropped.txt", import.meta.url), "utf8"));
  open();
  if (process.env.MOCK_CODEX_RENEWAL_STALL) { setInterval(() => {}, 1 << 30); await new Promise(() => {}); }
  send({ type: "turn.failed", error: { message: "mock codex turn failure" } });
  process.exit(1);
}

// ── The session rollout. Real codex writes one per session under
// $CODEX_HOME/sessions/<yyyy>/<mm>/<dd>/rollout-<ts>-<uuid>.jsonl; the engine reads the served model off
// its `turn_context` record because the --json stream carries no model field (probed, codex 0.147.0).
// Shaped from a real rollout: a session_meta first, then the turn_context that names the model.
// — MOCK_CODEX_SESSION_STORE=1 makes the mock PERSIST sessions the way real codex does, without
// having to name a served model. That is what lets a test resume a real thread from its own home and
// fail to resume it from a fresh one.
// — MOCK_CODEX_ROLLOUT_TOKENS adds the `token_count` events real codex writes after each model response, shaped
// from a saved codex 0.162.0 rollout: `info.total_token_usage` running, `info.last_token_usage` the response's share.
const tokenRows = () => {
  const total = { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0, total_tokens: 0 };
  return JSON.parse(process.env.MOCK_CODEX_ROLLOUT_TOKENS).map((last) => {
    for (const k of Object.keys(total)) total[k] += last[k] || 0;
    return { timestamp: new Date().toISOString(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { ...total }, last_token_usage: last, model_context_window: 258400 } } };
  });
};
if ((process.env.MOCK_CODEX_ROLLOUT_MODEL || process.env.MOCK_CODEX_SESSION_STORE === "1" || process.env.MOCK_CODEX_ROLLOUT_TOKENS) && process.env.CODEX_HOME) {
  try {
    const dir = join(process.env.CODEX_HOME, "sessions", "2026", "08", "11");
    mkdirSync(dir, { recursive: true });
    const rows = [
      { type: "session_meta", payload: { session_id: session, cli_version: "0.147.0", source: "exec", model_provider: "openai" } },
      ...(process.env.MOCK_CODEX_ROLLOUT_MODEL ? [{ type: "turn_context", payload: { model: process.env.MOCK_CODEX_ROLLOUT_MODEL, model_provider: "openai" } }] : []),
      ...(process.env.MOCK_CODEX_ROLLOUT_TOKENS ? tokenRows() : []),
    ];
    writeFileSync(join(dir, `rollout-2026-08-11T13-48-49-${session}.jsonl`), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  } catch { /* best-effort: a missing rollout is a real state the engine must handle */ }
}

// The stall tree is started and named before any output, so a stall kill can never land before its pidfile exists.
if (process.env.MOCK_CODEX_STALL) stallTree();
// ── Continuous-admission barrier (parity with mock-claude): hold the first stage until the sentinel. ──
open();
if (process.env.MOCK_BARRIER_FILE && /matter-context\.md/.test(msg)) {
  const sab = new Int32Array(new SharedArrayBuffer(4));
  const start = Date.now();
  while (!existsSync(process.env.MOCK_BARRIER_FILE) && Date.now() - start < 15000) Atomics.wait(sab, 0, 0, 100);
}

// ── Forced stage failure (parity with mock-claude MOCK_FAIL_STAGE): stderr + exit 1, no turn.completed. ──
// MOCK_FAIL_STAGE_ONCE=<file>: the forced failure fires on the first matching turn only, and the file records that it
// has. A stage that fails once and then passes: a pass that a later repeat recovers.
const failOnceSpent = () => {
  const f = process.env.MOCK_FAIL_STAGE_ONCE;
  if (!f) return false;
  if (existsSync(f)) return true;
  writeFileSync(f, "spent\n");
  return false;
};
if (process.env.MOCK_FAIL_STAGE && process.env.MOCK_FAIL_STAGE.split("&&").every((part) => msg.includes(part)) && !failOnceSpent()) {
  beforeForcedFailure(argv, msg);
  process.stderr.write("mock forced failure\n");
  process.exit(1);
}

const usageOf = () => (process.env.MOCK_CODEX_USAGE
  ? JSON.parse(process.env.MOCK_CODEX_USAGE)
  : { input_tokens: 120, cached_input_tokens: 40, output_tokens: 46 });
const agentMessage = (text) => send({ type: "item.completed", item: { id: "item_0", type: "agent_message", text } });
function completeTurn(text, { noNewline } = {}) {
  agentMessage(text ?? process.env.MOCK_CODEX_RESULT ?? "mock codex ok");
  const tc = { type: "turn.completed", usage: usageOf() };
  if (noNewline) process.stdout.write(JSON.stringify(tc)); else send(tc);
  process.exit(0);
}

// — MOCK_CODEX_WEB_SEARCH=<json>: the program's own web search, in a research-only session (engine/mcp/own-search.mjs).
// A list of { queries, results? }: each is a `web_search` item (several queries is a pooled search; no `results` is a
// search whose list the program did not report), then a reply.
if (process.env.MOCK_CODEX_WEB_SEARCH) {
  JSON.parse(process.env.MOCK_CODEX_WEB_SEARCH).forEach((w, i) => send({ type: "item.completed", item: { id: `ws_${i}`, type: "web_search",
    action: w.queries.length > 1 ? { type: "search", queries: w.queries } : { type: "search", query: w.queries[0] }, ...(w.results ? { results: w.results } : {}) } }));
  completeTurn("done");
}

// ── Warm-patch ladder substrate (parity with mock-claude MOCK_WARM_MODE). ──
if (process.env.MOCK_WARM_MODE) {
  const cFile = process.env.MOCK_COUNT_FILE;
  const n = (existsSync(cFile) ? Number(readFileSync(cFile, "utf8")) : 0) + 1;
  writeFileSync(cFile, String(n));
  if (process.env.MOCK_CALL_LOG) { try { appendFileSync(process.env.MOCK_CALL_LOG, JSON.stringify(argv) + "\n"); } catch { /* best-effort */ } }
  const out = process.env.MOCK_OUT_FILE;
  const warmResume = /RESUMING your own session/.test(msg);
  switch (process.env.MOCK_WARM_MODE) {
    case "flake":  if (n > 1) writeFileSync(out, "no flags surfaced\n"); completeTurn("done"); break;
    case "draft":  writeFileSync(out, n === 1 ? "draft\n" : warmResume ? "draft PATCHED\n" : "draft FRESH\n"); completeTurn("done"); break;
    case "soft_fail": if (n === 1) { process.stderr.write("mock forced failure\n"); process.exit(1); } writeFileSync(out, "recovered\n"); completeTurn("done"); break;
    case "stubborn": completeTurn("done"); break;
    default: process.stderr.write("MOCK_WARM_MODE unknown\n"); process.exit(1);
  }
}

// ── Rate-limit / 429 (codex carries no structured reset → the engine regexes the message). ──
if (process.env.MOCK_CODEX_RATELIMIT
    && (!process.env.MOCK_CODEX_RATELIMIT_MATCH || msg.includes(process.env.MOCK_CODEX_RATELIMIT_MATCH))) {
  send({ type: "turn.failed", error: { message: process.env.MOCK_CODEX_RATELIMIT_MSG || "429 Too Many Requests: rate limit exceeded" } });
  process.exit(1);
}

// ── Forced turn failure (no turn.completed) ──
if (process.env.MOCK_CODEX_FAIL) {
  send({ type: "turn.failed", error: { message: "mock codex turn failure" } });
  process.exit(1);
}

// ── Stall: opening events streamed (stall clock reset), then silence → the engine SIGKILLs it. ──
if (process.env.MOCK_CODEX_STALL) {
  if (process.env.MOCK_CODEX_STALL === "mid") send({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "working…" } });
  setInterval(() => {}, 1 << 30);
} else {
  function doStageWrites() {
    if (process.env.MOCK_CODEX_NOFILE) return;
    if (process.env.MOCK_CODEX_FILE != null) {
      const m = msg.match(/ABSOLUTE path[^:]*:\s*((?:[A-Za-z]:)?[\\/]\S+)/)
        || msg.match(/write (?:the COMPLETE corrected file|it) at\s+((?:[A-Za-z]:)?[\\/]\S+)/)
        || msg.match(/OUTPUT_FILE:\s*((?:[A-Za-z]:)?[\\/]\S+)/);
      if (m) { try { mkdirSync(dirname(m[1]), { recursive: true }); writeFileSync(m[1], process.env.MOCK_CODEX_FILE); } catch { /* best-effort */ } }
      return;
    }
    applyStageWrites(msg, argv);
    breakFindingsAfterWrites(msg, argv);   // MOCK_BREAK_FINDINGS_AFTER (mock-stage-fixtures.mjs)
    // MOCK_FAIL_AFTER_WRITES: the turn's writes land, a save the tool accepted among them, and then the turn fails: a
    // session that saved and was cut off before it ended. "&&"-separated parts must ALL appear in the message.
    if (process.env.MOCK_FAIL_AFTER_WRITES && process.env.MOCK_FAIL_AFTER_WRITES.split("&&").every((part) => msg.includes(part))) {
      process.stderr.write("mock forced failure after its writes\n");
      process.exit(1);
    }
  }
  if (process.env.MOCK_CODEX_SLOW_STREAM) {
    const gap = Number(process.env.MOCK_CODEX_SLOW_STREAM);
    const total = Number(process.env.MOCK_CODEX_SLOW_COUNT || 6);
    let i = 0;
    const iv = setInterval(() => {
      if (i++ >= total) { clearInterval(iv); doStageWrites(); completeTurn(); return; }
      send({ type: "item.updated", item: { id: "item_r", type: "reasoning", text: "…" } });
    }, gap);
  } else {
    send({ type: "item.updated", item: { id: "item_r", type: "reasoning", text: "…" } });   // a streamed partial (watchdog heartbeat)
    // Refused MCP calls: started, then failed with the message codex gives, keyed by id as real codex does.
    for (let i = 0; i < Number(process.env.MOCK_CODEX_MCP_REFUSED || 0); i++) {
      const item = { id: `mcp_${i}`, type: "mcp_tool_call", server: "register", tool: "register_search" };
      send({ type: "item.started", item: { ...item, status: "in_progress" } });
      send({ type: "item.completed", item: { ...item, status: "failed",
        error: { message: "MCP tool call requires approval, but approval policy is never" } } });
    }
    if (probeWords) {
      PROBE_TOOL_NAMES.forEach((tool, i) => {
        if (probeWords[i] == null) return;
        const item = { id: `mcp_probe_${tool}`, type: "mcp_tool_call", server: "probe", tool };
        send({ type: "item.started", item: { ...item, status: "in_progress" } });
        if (refusedProbeTools.has(tool))
          send({ type: "item.completed", item: { ...item, status: "failed", error: { message: "MCP tool call requires approval, but approval policy is never" } } });
        else
          send({ type: "item.completed", item: { ...item, status: "completed", result: { content: [{ type: "text", text: probeWords[i] }] } } });
      });
      // The probe's command, where the prompt asks for one: a `command_execution` item, as codex reports it.
      const commandFile = msg.match(/Run the shell command cat "(.+?)"\./)?.[1];
      if (commandFile && !process.env.MOCK_CODEX_COMMAND_SKIPPED) {
        const item = { id: "cmd_probe", type: "command_execution", command: `/bin/bash -lc 'cat ${commandFile}'` };
        send({ type: "item.started", item: { ...item, aggregated_output: "", exit_code: null, status: "in_progress" } });
        if (process.env.MOCK_CODEX_COMMAND_FAILED)
          send({ type: "item.completed", item: { ...item, status: "failed", exit_code: 1,
            aggregated_output: "bwrap: execvp /opt/codex/vendor/x86_64-unknown-linux-musl/bin/codex: No such file or directory\n" } });
        else if (process.env.MOCK_CODEX_COMMAND_MISTYPED) {
          const typo = commandFile.replace(/probe-command-word/, "probe-comand-word");
          send({ type: "item.completed", item: { ...item, command: `/bin/bash -lc 'cat ${typo}'`, status: "failed", exit_code: 1,
            aggregated_output: `cat: ${typo}: No such file or directory\n` } });
        }
        else {
          let printed = "";
          try { printed = readFileSync(commandFile, "utf8"); } catch { /* the command fails below, as cat would */ }
          send({ type: "item.completed", item: { ...item, status: printed ? "completed" : "failed", exit_code: printed ? 0 : 1, aggregated_output: printed } });
          if (printed.trim()) probeCommandWord = printed.trim();
        }
      }
      // The probe's file, written as codex writes one: a `file_change` item.
      const target = msg.match(/to the file (.+?), one per line/)?.[1];
      if (target && !process.env.MOCK_CODEX_PROBE_NO_WRITE) {
        const item = { id: "file_probe", type: "file_change", changes: [{ path: target, kind: "add" }] };
        send({ type: "item.started", item: { ...item, status: "in_progress" } });
        if (process.env.MOCK_CODEX_WRITE_FAILED) send({ type: "item.completed", item: { ...item, status: "failed" } });
        else {
          try { writeFileSync(target, probeReplyWords.join("\n") + "\n"); } catch { /* best-effort */ }
          send({ type: "item.completed", item: { ...item, status: "completed" } });
        }
      }
    }
    doStageWrites();
    completeTurn(probeReplyWords && !process.env.MOCK_CODEX_RESULT ? [...probeReplyWords, ...(probeCommandWord ? [probeCommandWord] : [])].join(" ") : undefined, { noNewline: Boolean(process.env.MOCK_CODEX_NO_NEWLINE) });
  }
}

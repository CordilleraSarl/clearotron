// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// engine/mcp/codex-config.mjs — render a codex `config.toml` from the SAME gather inputs the anthropic
// engine already builds, so gather-config.mjs stays byte-untouched (merge-safety) and codex reuses the
// exact server/tool wiring. Two inputs, both produced today by the gateway gather block:
import { fileURLToPath } from "node:url";
import { basename, dirname, join } from "node:path";
import { tomlString } from "../../../shared/toml-string.mjs"; import { driverDir } from "../../run-record.mjs";
import { proxyOf } from "./proxy-settings.mjs";
import { CODEX_MEMORIES_FEATURE } from "../auto-memory.mjs";

//   • mcpConfig     — the claude-shaped JSON string `{mcpServers:{name:{command,args,env,connectionTimeoutMs?}}}`
//                     (buildGatherMcpConfig → JSON.stringify)
//   • allowedTools  — the space-separated claude allowlist `mcp__<server>__<tool> …` (allowedToolsFor)
// We translate those into codex's `[mcp_servers.<name>]` tables (command/args/env/env_vars/
// startup_timeout_sec/enabled_tools) + top-level `developer_instructions` (the turn's output rule's append
// point — codex's equivalent of claude's --append-system-prompt). Pure + dependency-free (hand-rolled
// TOML, like the repo's other MCP glue); every value is escaped.
//
// Live-unverified (grounded in the codex docs/flag corpus, 2026-07): the exact
// `env_vars` forward semantics and MCP-server network under codex's sandbox. The mapping is
// designed to mirror the claude path — creds reach the servers by ENV INHERITANCE (never written into the
// config); only the non-secret per-run values (session key, ledger paths) ride `env`.

// Credential env-var NAMES the gather servers read from the inherited engine env. NOT written as values —
// forwarded by name via codex's `env_vars` so a server subprocess still sees them (parity with the claude
// path, where the server simply inherits the engine process env). Superset across providers; only the ones
// actually present in the engine env forward.
export const CRED_ENV_FORWARD = [
  "CORSEARCH_SESSION_KEY", "CORSEARCH_API_KEY",
  "PERPLEXITY_API_KEY",
  "CLARIVATE_API_KEY", "CLARIVATE_CLIENT_ID", "CLARIVATE_CLIENT_SECRET",
  "SIGNA_API_KEY",
  "EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET", "EUIPO_AUTH_URL", "EUIPO_API_BASE",
  // Not a credential — the path to the local US index. It forwards by the same mechanism for the same
  // reason: the server subprocess must see it or it refuses every call, and under codex a name absent
  // from this list simply is not inherited. A path is not a secret, but it is just as load-bearing.
  "USPTO_LOCAL_DB",
];

// The settings the gather servers read to reach a register, which are not credentials: its address, its
// fixtures, the case-law bridges' sign-in folder and name, and three tuning values. On the Claude engine
// a server inherits them from the program; codex hands a server only its own entry and its `env_vars`, so
// until these were forwarded a Codex server never saw them and ran on its defaults whatever the install
// set. One list for both engines: engine-env.mjs passes these names to
// the program, and every server block below forwards them. `EUIPO_ENVIRONMENT` is also written into the
// EUIPO server's own entry by gather-config; forwarding it as well changes nothing, since `env` wins.
export const TOOL_SERVER_SETTINGS = Object.freeze([
  "CLARIVATE_API_BASE", "SIGNA_BASE_URL", "EUIPO_ENVIRONMENT", "SIGNA_FIXTURES_DIR",
  "CLEAROTRON_HTTP_TIMEOUT_MS", "CLEAROTRON_BAND_RESPONSE_CHARS", "CLEAROTRON_ENUMERATE_NAMES_CHUNK",
  // The case-law bridges: where their sign-in lives, and the name they register under.
  "OAUTH_BRIDGE_CREDS_DIR", "OAUTH_BRIDGE_CLIENT_NAME",
]);

// THE PROXY A TOOL SERVER'S OWN FETCHES GO THROUGH, and the certificate authority an intercepting proxy needs
// (http-dispatcher.mjs). The program holds them already (engine-env.mjs `NETWORK_NAMES`); codex hands a server
// only its own entry and its `env_vars`, so they are forwarded too, and only when the environment configures a
// proxy, so a config written without one reads exactly as before. Not on TOOL_SERVER_SETTINGS: that list is also
// withheld from a stage's commands, and a command keeps its proxy.
export const TOOL_SERVER_NETWORK = Object.freeze([
  "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "NODE_EXTRA_CA_CERTS",
]);
/** The TOOL_SERVER_NETWORK names `env` sets, when it configures a proxy; none when it does not. PURE. */
export function networkForward(env = process.env) {
  return proxyOf(env) ? TOOL_SERVER_NETWORK.filter((n) => String(env?.[n] ?? "") !== "") : [];
}

// CODEX CUTS THE MIDDLE OUT OF A LONG READ. It shows a model at most 10,000 tokens of the text a tool call
// puts in front of it, from its start and its end, counting 4 bytes a token, with "…N tokens truncated…"
// between them. For the GPT models, which call tools only from code (5.6 and 6.x), that text is what the
// code prints, and a quoted print adds a byte for each quote and line break: up to 13% on real band answers.
// Measured in testing, 2026-10-11, on codex 0.162.0 with gpt-6.1-sol: a model that printed a 68,752-character
// band page to read it named 14 of its 30 records, and at 32,000 characters it named every one. The band
// server sizes its answers for Claude's limit (70,000 characters, under 25,000 tokens). The vendor's settings
// for a larger budget (`tool_output_token_limit`, a tool's `output_token_limit`) changed nothing on that
// version, written in this file or given on the command line. So here the band server answers in 30,000
// characters: printed with its escapes and banner it stays under the general answer size below, and so under
// the cut. An install's own smaller size still wins.
export const CODEX_BAND_ANSWER_CHARS = 30000;
// The cut above in bytes, as the product measures it: 10,000 tokens at 4 bytes a token. The model is shown the first
// and last half of it. driver/manuals-seen.mjs reads a saved session's outputs through it; an estimate, not the vendor's.
export const CODEX_SHOWN_OUTPUT_BYTES = 10000 * 4;
export const codexBandAnswerChars = (env = process.env) =>
  Math.min(CODEX_BAND_ANSWER_CHARS, Number(env.CLEAROTRON_BAND_RESPONSE_CHARS) || CODEX_BAND_ANSWER_CHARS);

// AND EVERY OTHER ANSWER: each server here, the case-law bridges and the page fetcher included, is given an
// answer size, and an answer longer than that, counted as a quoted string, is served in parts, the tool
// running once (shared/answer-parts.mjs). 36,000 bytes leaves room under the cut for the engine's own
// wrapping (about 840 bytes); the band server's own answers stay under it and are never split again. An
// install's own smaller size still wins.
export const CODEX_TOOL_ANSWER_BYTES = 36000;
export const codexToolAnswerBytes = (env = process.env) =>
  Math.min(CODEX_TOOL_ANSWER_BYTES, Number(env.CLEAROTRON_TOOL_ANSWER_BYTES) || CODEX_TOOL_ANSWER_BYTES);

// THE RECORDING TOOLS' FIELD TEXT REACHES CODEX WHOLE. Codex compacts an MCP tool's input schema when it
// "exceeds this many UTF-8 bytes. The default is 5,000 bytes. Code Mode also uses an explicit value when
// rendering tool input types" (the vendor's configuration reference, `mcp_servers.<id>.tool_input_schema_max_bytes`).
// A compacted tool is shown to the model as its field names, types and enum values, with every field
// description gone; Claude is shown every description whatever the size. Measured in testing, 2026-11-25, on
// codex 0.162.0 with gpt-6.1-sol: a lookup of the recording tools showed the field text of each tool under the
// default and none of `record_synthesis`, `record_register_digest` or `record_knockout_assess`, which are over
// it; with 20,000 on the recording server it showed all three. The decision's record tool, on the concern server, is
// over the default as well (its grounds, join and part fields carry design's text), so the two servers whose tools
// carry that text are given the larger size, and a test holds each of their tools' schemas under it.
export const CODEX_RECORDING_SCHEMA_BYTES = 20000;
const WHOLE_SCHEMA_SCRIPTS = new Set(["recording-server.mjs", "concern-server.mjs"]);
const isRecordingServer = (s) => (s.args ?? []).some((a) => WHOLE_SCHEMA_SCRIPTS.has(basename(String(a))));

// ── TOML value escaping (basic strings) ──────────────────────────────────────────────────────────────
// One encoder for every TOML block the product writes; re-exported so this module's callers keep their import.
export { tomlString };
function tomlStringArray(arr) {
  return "[" + (arr || []).map(tomlString).join(", ") + "]";
}

// ── claude mcpConfig JSON → { name: {command,args,env,startupTimeoutSec} } ────────────────────────────
export function parseClaudeMcpServers(mcpConfigJson) {
  if (!mcpConfigJson) return {};
  let obj;
  try { obj = typeof mcpConfigJson === "string" ? JSON.parse(mcpConfigJson) : mcpConfigJson; }
  catch { return {}; }
  const servers = obj?.mcpServers && typeof obj.mcpServers === "object" ? obj.mcpServers : {};
  const out = {};
  for (const [name, s] of Object.entries(servers)) {
    if (!s?.command) continue;
    out[name] = {
      command: s.command,
      args: Array.isArray(s.args) ? s.args : [],
      env: s.env && typeof s.env === "object" ? s.env : {},
      // claude uses connectionTimeoutMs (ms); codex uses startup_timeout_sec. Carry it across when present.
      startupTimeoutSec: Number(s.connectionTimeoutMs) > 0 ? Math.ceil(Number(s.connectionTimeoutMs) / 1000) : undefined,
    };
  }
  return out;
}

// ── claude allowlist string → { server: [tool, …] } (codex per-server enabled_tools) ─────────────────
// claude tools are namespaced `mcp__<server>__<tool>`; codex filters per server with `enabled_tools`
// naming the BARE tool. A bare (non-`mcp__`) entry like `WebFetch` is a claude built-in with no codex
// server equivalent — it is dropped here and handled separately (the engine-local fetch server below).
// A whole-server grant, `mcp__<server>__*`, comes through as the tool `*`; the renderer writes no list
// for it (see `emitServer`).
export function enabledToolsByServer(allowedTools) {
  const out = {};
  if (!allowedTools) return out;
  const toks = Array.isArray(allowedTools) ? allowedTools : String(allowedTools).split(/\s+/);
  for (const t of toks) {
    const m = /^mcp__([^_]+(?:_[^_]+)*?)__(.+)$/.exec(t.trim());
    if (!m) continue;   // built-in (WebFetch) or malformed → not a codex server tool
    const [, server, tool] = m;
    (out[server] ||= []).push(tool);
  }
  return out;
}

// The engine-local fetch server (fetch_url) that stands in for claude's built-in WebFetch — codex has none.
// Injected whenever the stage's allowedTools carry WebFetch (the caselaw / EUR-Lex leg).
const FETCH_SERVER = join(dirname(fileURLToPath(import.meta.url)), "fetch-server.mjs");
export function webFetchRequested(allowedTools) {
  const toks = Array.isArray(allowedTools) ? allowedTools : String(allowedTools || "").split(/\s+/);
  return toks.includes("WebFetch");
}

// ── render the full config.toml ──────────────────────────────────────────────────────────────────────
// developerInstructions → the top-level `developer_instructions` append (the turn's output rule lives here so
// the shared stage prompts are never mutated — parity with claude's --append-system-prompt).
// toolTimeoutSec → codex's PER-CALL `tool_timeout_sec`, distinct from `startup_timeout_sec` (which is
// how long a server may take to COME UP).: without it codex applies its own default — measured at
// 300s — and a dictated plan that outlives it dies with no band written, while the stage that awaited it
// still had most of its budget left. A 2026-08-12 run recorded `"timeoutSec": 1500` on the stage and the
// tool call timing out at 300s: a 25-minute budget existed and never reached the tool layer.
//
// The caller passes the TURN'S REMAINING BUDGET, not a constant. A bigger constant would only move the
// cliff — the largest dictated plan seen so far, an `incumbent-class` plan, is 26 entries, so any number
// chosen to fit it fails on the first scenario that dictates 40. A tool call cannot usefully outlive the
// turn that is awaiting it, so the turn's own budget is the honest ceiling and the child's hard wall
// stays the backstop. Absent/0/negative ⇒ emit nothing and leave codex's default alone, so this is inert
// for any caller that does not thread a budget.
export function renderCodexConfigToml({ mcpConfig, allowedTools, developerInstructions, nodeBin = process.execPath, env = process.env, credEnvForward = [...CRED_ENV_FORWARD, ...TOOL_SERVER_SETTINGS, ...networkForward(env)], toolTimeoutSec, fence = null, withheldFromCommands = [],
  platform = process.platform, bandAnswerChars = codexBandAnswerChars(), toolAnswerBytes = codexToolAnswerBytes(), webSearch = false } = {}) {
  const servers = parseClaudeMcpServers(mcpConfig);
  const enabled = enabledToolsByServer(allowedTools);
  const toolTimeout = Number(toolTimeoutSec) > 0 ? Math.floor(Number(toolTimeoutSec)) : undefined;
  const lines = [];
  if (developerInstructions) lines.push(`developer_instructions = ${tomlString(developerInstructions)}`, "");
  // Top-level, so above the first table: TOML reads a bare key after a table header as that table's.
  if (fence) lines.push(`default_permissions = ${tomlString(FENCE_PROFILE)}`, "");
  // CODEX'S OWN WEB SEARCH IS OFF, ON EVERY STAGE AND IN EVERY SAFETY SETTING. The engine's web search is its
  // own: the common-law sweep, which keeps a record of every result. Codex brings a search of its own that
  // is on unless the configuration says otherwise, "cached" by default and "live" once the sandbox is
  // bypassed, and `"disabled"` removes the tool (the vendor's configuration reference, `web_search`). Left
  // on, it fired in some runs and not others and brought web addresses into the placement notes that no
  // recorded search returned (observed in testing, 2026-10). The Claude engine removes its own the same way
  // (OWN_SEARCH_TOOLS, anthropic-agent.mjs). The case-law step's page fetcher is a tool server, not this.
  // A RESEARCH-ONLY SESSION (`webSearch`) is the one that keeps it, "live", and is handed nothing but its dictated searches,
  // whose tool records are read back search by search (engine/mcp/own-search.mjs).
  lines.push(`web_search = ${webSearch === true ? '"live"' : '"disabled"'}`, "");
  lines.push(...featuresToml(withheldFromCommands));
  lines.push(...commandEnvToml(withheldFromCommands));

  const emitServer = (name, s, { forwardCreds } = {}) => {
    lines.push(`[mcp_servers.${/^[A-Za-z0-9_-]+$/.test(name) ? name : tomlString(name)}]`);
    lines.push(`command = ${tomlString(s.command)}`);
    lines.push(`args = ${tomlStringArray(s.args)}`);
    // Non-secret per-run values ride `env` (session key, ledger paths — exactly what the claude path put
    // in the server env). Secret creds are NOT written; they forward by NAME via env_vars (inheritance).
    const envKeys = Object.keys(s.env || {});
    if (envKeys.length) lines.push(`env = { ${envKeys.map((k) => `${k} = ${tomlString(s.env[k])}`).join(", ")} }`);
    if (forwardCreds && credEnvForward?.length) lines.push(`env_vars = ${tomlStringArray(credEnvForward)}`);
    if (s.startupTimeoutSec) lines.push(`startup_timeout_sec = ${s.startupTimeoutSec}`);
    // Per-call, and deliberately on EVERY server including the engine-local fetch one: the cap belongs to
    // the turn's budget, not to any one server's reputation for being slow.
    if (toolTimeout) lines.push(`tool_timeout_sec = ${toolTimeout}`);
    // The recording tools' field text, shown whole (CODEX_RECORDING_SCHEMA_BYTES, above).
    if (isRecordingServer(s)) lines.push(`tool_input_schema_max_bytes = ${CODEX_RECORDING_SCHEMA_BYTES}`);
    // A SERVER GRANTED WHOLE GETS NO LIST. On claude `mcp__<server>__*` means every tool that server
    // serves, and the case-law step's two bridges are granted that way (gather-config's `allowedToolsFor`).
    // codex matches `enabled_tools` by exact name, so the `["*"]` this once wrote named no tool, both
    // bridges came up offering nothing, and on this engine the case-law step read EUR-Lex alone. With no
    // list, codex offers every tool the server serves, which is what the grant says.
    if (s.enabledTools?.length && !s.enabledTools.includes("*")) lines.push(`enabled_tools = ${tomlStringArray(s.enabledTools)}`);
    // APPROVED, ON EVERY BLOCK THIS FUNCTION WRITES. `codex exec` runs with the approval policy `never`,
    // and under the default per-server mode (`auto`) a tool that is not read-only needs approval when it
    // is open-world, or when destructive or open-world is left unmarked. The register search tool is
    // marked open-world, so with the sandbox on every call to it was refused ("MCP tool call requires
    // approval, but approval policy is never") and the register was never queried. `approve` is the
    // documented value that lets a server's tools through
    // (https://learn.chatgpt.com/docs/config-file/config-reference, `default_tools_approval_mode`).
    //
    // WHAT IT REACHES: only the servers in this per-turn file, which are the ones the stage is granted
    // plus the fetch server, each narrowed by its enabled_tools list, except a server granted whole, which
    // offers every tool it serves, as it does on claude. WHAT IT DOES NOT: shell commands.
    // Those stay under the stage's permission profile (`fenceToml`, below), and under the policy `never` a
    // command that asks to leave the sandbox is still refused.
    lines.push(`default_tools_approval_mode = "approve"`);
    lines.push("");
  };

  // Every server answers under codex's cut, the band server in its own way too (CODEX_TOOL_ANSWER_BYTES,
  // CODEX_BAND_ANSWER_CHARS, above); `env` wins over a forwarded name.
  const answers = { CLEAROTRON_TOOL_ANSWER_BYTES: String(toolAnswerBytes) };
  for (const [name, s] of Object.entries(servers)) emitServer(name, { ...s, enabledTools: enabled[name],
    env: { ...s.env, ...answers, ...(name === "band" ? { CLEAROTRON_BAND_RESPONSE_CHARS: String(bandAnswerChars) } : {}) } }, { forwardCreds: true });

  // WebFetch → the engine-local fetch server (codex has no built-in). Needs no creds (no env_vars).
  if (webFetchRequested(allowedTools))
    emitServer("fetch", { command: nodeBin, args: [FETCH_SERVER], env: { ...answers }, enabledTools: ["fetch_url"] }, { forwardCreds: false });

  if (fence) lines.push(...fenceToml(fence));
  // ON WINDOWS, CODEX'S SANDBOX IS ON ONLY WHEN THIS NAMES IT. With no `[windows] sandbox` and no feature
  // switch, codex 0.156.1 picks no Windows sandbox at all (`WindowsSandboxLevel::Disabled`,
  // codex-rs/core/src/windows_sandbox.rs, `from_features`), so `--sandbox workspace-write` would hold
  // nothing there. `unelevated` is the mode that needs no administrator: a restricted token made from the
  // user's own. `elevated` is not offered, even on a machine set up for it: codex records that setup under
  // its home folder (`<CODEX_HOME>/.sandbox/setup_marker.json`, windows-sandbox-rs/src/setup.rs), and every
  // turn here runs with a fresh CODEX_HOME, so each turn would try the administrator setup again.
  if (platform === "win32") lines.push("[windows]", `sandbox = "unelevated"`, "");

  return lines.join("\n").trimEnd() + "\n";
}

// ── what the stage's shell commands inherit ─────────────────────────────────────────────────────────
// Codex hands a command its own whole environment by default: `inherit` is `all`, and it keeps names
// containing KEY, SECRET or TOKEN unless told otherwise (the vendor's Advanced Configuration page). The
// program holds the register and research keys because its tool servers read them, so without this every
// command a stage ran could print them, with or without the sandbox. Each name the caller withholds is
// written as an `exclude` filter, which removes it from commands and from nothing else: codex builds a
// server's environment from its own short default list plus that server's `env_vars`, read from the
// program's environment, never from what its commands get (codex-rs `create_env_for_mcp_server`, the same
// in 0.154.0 and 0.156.1).
//
// THE FILTERS ALONE DID NOTHING, measured on codex 0.156.1 with the sandbox bypassed: a stage's `env`
// still listed every key. Codex takes a "shell snapshot" of a login shell once per session and replays it
// before each command, and it starts that shell with the filtered environment only when a credential
// broker is configured; otherwise the shell inherits the program's whole environment, the snapshot
// exports every key in it, and the replay puts them back (codex-rs `run_script_with_timeout` in
// core/src/shell_snapshot.rs). So the snapshot is turned off wherever names are withheld (`shell_snapshot`,
// a stable feature on by default since at least 0.154.0). With it off, the same turn listed none of them.
// A command then starts its login shell afresh, which the snapshot existed to save.
//
// Filter names are matched without regard to case, and codex refuses the whole file if two of them are
// the same name in different case, so each name is written once whatever its case.
export function commandEnvToml(withheld = []) {
  const names = withheldNames(withheld);
  if (!names.length) return [];
  return ["[shell_environment_policy.filters]", ...names.map((n) => `${tomlString(n)} = "exclude"`), ""];
}
const withheldNames = (withheld) => {
  const seen = new Set();
  return (withheld ?? []).filter((n) => n && !seen.has(n.toUpperCase()) && seen.add(n.toUpperCase()));
};

// ── the program's own features: what is off on every stage ──────────────────────────────────────
// ONE TABLE, WRITTEN ON EVERY STAGE: TOML refuses a table defined twice, so everything under `[features]`
// is written here.
//
// THE SIGN-IN'S APPS ARE OFF. A ChatGPT sign-in brings the program's apps (connectors) into every session
// as a tool server of its own, `codex_apps`, beside the servers a stage is given. Its search service opened
// live web pages on a knockout stage once the program's own web search was off (measured on 0.162.0,
// 2026-10-13). `apps = false` switches the integration off (the vendor's configuration reference,
// `features.apps`: "Enable app (connector) integrations (stable; on by default)"), in every safety setting.
// The web-search setting above never reached it: its filters "do not restrict connectors or MCP servers"
// (`tools.web_search`, the same reference).
//
// The shell snapshot is off wherever names are withheld from commands (`commandEnvToml` says why).
export function featuresToml(withheld = []) {
  // `memories = false`: Codex's memories are off by default, and written off so a later default cannot turn them on
  // (auto-memory.mjs).
  return ["[features]", "apps = false", `${CODEX_MEMORIES_FEATURE} = false`, ...(withheldNames(withheld).length ? ["shell_snapshot = false"] : []), ""];
}

// ── the stage's permission profile: what its shell commands may read and write ──────────────────────
// codex's `workspace-write` sandbox confines where a command WRITES and lets it read the whole disk, the
// install's settings files and the program's own sign-in included. A permission profile confines reading
// too (the vendor's Permissions guide, a beta feature since 0.138.0; the floor was 0.154.0 when this was written and is 0.166.0 now, for the judgment tier's model — engine/openai-agent-program.mjs): a stage's
// commands read the platform's own paths and the instruction trees, and write the run folder, their
// working folder and their Codex home's working folder. Nothing else is readable, so a page a stage
// fetched cannot get a command to print the account's files.
//
// NO SHARED TEMP FOLDER. The profile granted `:tmpdir` and `:slash_tmp`, which every stage of every run on
// the machine shares, and a later run's commands read what an earlier run left in `/tmp` (measured on codex
// 0.162.0 with that profile: a command read a file planted in `/tmp` and wrote another beside it). The
// turn's TMPDIR, TMP and TEMP now name its home's working folder (openai-agent.mjs, `withWorkFolder`), and
// this grants that folder, named, in their place.
//
// ONLY WITH THE SANDBOX ON. Under the bypass codex builds no sandbox, so a profile would enforce nothing;
// the caller passes no `fence` then, and the file stays what it was. With the sandbox on the command line
// must carry no `--sandbox`, or codex "uses those older sandbox settings instead of default_permissions"
// (Permissions guide) and the fence is off without a word; `buildCodexArgs` holds that.
//
// CLEAROTRON'S OWN CODEX FOLDERS ARE NOT IN THE TEMP FOLDER, so nothing here grants them. Each turn's
// CODEX_HOME holds its sign-in (a link to the saved one, or a copy where Windows refuses links) and its
// session record; they live in the account's own cache folder (openai-agent.mjs, `codexHomesRoot`), which
// this profile never names. Not a refusal of their names inside the temp folder: codex scans a folder
// before it applies a wildcard refusal there, and in a shared temp folder one entry the account cannot
// read fails the whole turn (measured, 0.156.1).
//
// THE DRIVER'S OWN RECORDS INSIDE THE RUN FOLDER ARE READ-ONLY. `_driver/` holds the run's trace and the
// files the gates judge from, so a stage's command may read them and never write them. The narrower line
// wins over the run folder's: measured on codex 0.162.0 with this profile, a write into the run folder
// succeeded, a read of `_driver/` succeeded, and a write or an append there was refused.
export const FENCE_PROFILE = "clearotron-stage";
export function fenceToml({ runDir = null, workDir = null, readRoots = [] } = {}) {
  const key = (p) => tomlString(p);
  const out = [`[permissions.${FENCE_PROFILE}.filesystem]`, `":minimal" = "read"`];
  if (workDir) out.push(`${key(workDir)} = "write"`);
  for (const r of [...new Set(readRoots.filter(Boolean))]) out.push(`${key(r)} = "read"`);
  if (runDir) out.push(`${key(runDir)} = "write"`, `${key(driverDir(runDir))} = "read"`);
  out.push("", `[permissions.${FENCE_PROFILE}.filesystem.":workspace_roots"]`, `"." = "write"`, "");
  return out;
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A STAGE'S PROGRAM STARTS WITH A LIST, NOT WITH THE INSTALL'S SETTINGS FILE.
//
// Both adapters used to start `claude` and `codex` with a copy of the driver's environment minus a key or
// two. The driver's environment is the settings file, so the program, and every tool server it started,
// held the key that signs access tokens. engine-env.mjs replaced the copy with a list. These arms hold it:
//
//   1. the list itself is pinned here, name by name, so a setting added to it is a reviewed diff to this
//      file as well, and never a quiet widening;
//   2. under every engine and billing mode, fed every setting the product reads plus the secrets, the
//      program's environment carries nothing the pinned list does not admit;
//   3. every name the tool servers read is either handed to them, written into their own entry by
//      gather-config, or named below as not needed with the reason; a server that starts reading a new
//      setting fails this until someone decides which;
//   4. a real start through each adapter, against the mocks, carries the list and not the secrets;
//   5. on Codex, whose stages keep a shell, the stage's commands are refused what the program holds only
//      for its tool servers, and the Codex key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdtempSync, rmSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import {
  engineEnv, toolServerNames, RUNTIME_NAMES, RUNTIME_PREFIXES, NETWORK_NAMES, CLAUDE_PREFIXES, CLAUDE_NAMES,
  CLOUD_NAMES, CLOUD_PREFIXES, CLOUD_ONLY, CODEX_NAMES, TOOL_SERVER_SETTINGS, TEST_PREFIXES, codexCommandWithheld,
} from "../engine/engine-env.mjs";
import { CLOUD_SETTINGS } from "../engine/auth.mjs";
import { CRED_ENV_FORWARD, renderCodexConfigToml } from "../engine/mcp/codex-config.mjs";
import { PROVIDERS, RESEARCH_PROVIDERS, SERP_PROVIDERS, ENGINE_BINARIES } from "../driver.config.mjs";
import { buildGatherMcpConfig, toolGroupsForStage, allowedToolsFor, withSendUntil } from "../engine/mcp/gather-config.mjs";
import { GROUP_READING_STAGES } from "../stages.mjs";
import { auditEnv, namesRead, envNameBindings, mergeEnvNameBindings } from "../../scripts/env-audit.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";
import { registerMounts } from "./register-mounts.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");

// ── 1. THE LIST, PINNED ─────────────────────────────────────────────────────────────────────────────
test("the program's environment list is exactly this, group by group", () => {
  assert.deepEqual([...RUNTIME_NAMES], [
    "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "TZ", "TMPDIR", "TMP", "TEMP", "TERM",
    "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR",
    "WSL_DISTRO_NAME", "WSL_INTEROP",
    "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "COMSPEC", "PATHEXT", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
    "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES",
    "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "USERNAME", "COMPUTERNAME",
  ]);
  assert.deepEqual([...RUNTIME_PREFIXES], ["LC_"]);
  assert.deepEqual([...NETWORK_NAMES], [
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy", "all_proxy",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
  ]);
  assert.deepEqual([...CLAUDE_PREFIXES], ["CLAUDE_", "ANTHROPIC_"]);
  assert.deepEqual([...CLAUDE_NAMES], [
    "DISABLE_TELEMETRY", "DISABLE_ERROR_REPORTING", "DISABLE_AUTOUPDATER", "DO_NOT_TRACK",
    "DISABLE_PROMPT_CACHING", "ENABLE_PROMPT_CACHING_1H", "ENABLE_TOOL_SEARCH",
    "API_TIMEOUT_MS", "API_FORCE_IDLE_TIMEOUT", "MCP_TIMEOUT", "MCP_TOOL_TIMEOUT", "MAX_MCP_OUTPUT_TOKENS",
    "MAX_THINKING_TOKENS", "NODE_TLS_REJECT_UNAUTHORIZED",
  ]);
  assert.deepEqual([...CLOUD_NAMES], [...CLOUD_SETTINGS, "GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "CLOUD_ML_REGION"]);
  assert.deepEqual([...CLOUD_PREFIXES], ["AWS_", "VERTEX_REGION_", "CLOUDSDK_", "AZURE_"]);
  // Every cloud setting but the four model pins, which hold a tier still under any billing.
  assert.deepEqual([...CLOUD_ONLY], CLOUD_SETTINGS.filter((n) => !["ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_FABLE_MODEL"].includes(n)));
  assert.deepEqual([...CODEX_NAMES], ["CODEX_CA_CERTIFICATE", "CODEX_SQLITE_HOME", "RUST_LOG"]);
  assert.deepEqual([...TOOL_SERVER_SETTINGS], [
    "CLARIVATE_API_BASE", "SIGNA_BASE_URL", "EUIPO_ENVIRONMENT", "SIGNA_FIXTURES_DIR",
    "CLEAROTRON_HTTP_TIMEOUT_MS", "CLEAROTRON_BAND_RESPONSE_CHARS", "CLEAROTRON_ENUMERATE_NAMES_CHUNK",
    "OAUTH_BRIDGE_CREDS_DIR", "OAUTH_BRIDGE_CLIENT_NAME",
  ]);
  assert.deepEqual([...TEST_PREFIXES], ["MOCK_"]);
});

// What the pinned lists admit, computed here from the lists above and not from engineEnv, so that a
// second path inside engineEnv that let a name through would disagree with this and fail.
function admits(engine, mode) {
  const names = new Set([...RUNTIME_NAMES, ...NETWORK_NAMES]);
  const prefixes = [...RUNTIME_PREFIXES, ...TEST_PREFIXES];
  if (engine === "anthropic-agent") {
    for (const n of [...CLAUDE_NAMES, ...toolServerNames()]) names.add(n);
    prefixes.push(...CLAUDE_PREFIXES);
    if (mode === "cloud") { for (const n of CLOUD_NAMES) names.add(n); prefixes.push(...CLOUD_PREFIXES); }
  }
  if (engine === "openai-agent") {
    for (const n of [...CODEX_NAMES, ...toolServerNames()]) names.add(n);
    if (mode === "api-key") names.add("CODEX_API_KEY");
  }
  const cloudOnlyOut = engine === "anthropic-agent" && mode !== "cloud" ? new Set(CLOUD_ONLY) : new Set();
  return (k) => !cloudOnlyOut.has(k) && (names.has(k) || prefixes.some((p) => k.startsWith(p)));
}

/** Every setting the product reads (the env audit's product rows), by name. */
const productNames = () => (auditEnv(ROOT)?.rows ?? []).filter((r) => r.product === true).map((r) => r.name);

/** Every name the product reads, set, plus the secrets and a setting nobody has written yet. */
function wholeInstall() {
  const env = {};
  for (const n of productNames()) env[n] = "set";
  Object.assign(env, {
    TRADEMARK_MCP_TOKEN_SECRET: "the-signing-key", TRADEMARK_MCP_TOKEN_SECRET_PREVIOUS: "the-old-signing-key",
    PORTAL_SECRET: "portal", PORTAL_OPS_TOKEN: "ops", A_SETTING_ADDED_NEXT_YEAR: "x", SOMETHING_SECRET: "x",
    ANTHROPIC_API_KEY: "sk-ant", CODEX_API_KEY: "sk-codex", OPENAI_API_KEY: "sk-openai", CLAUDE_CODE_OAUTH_TOKEN: "oauth",
    AWS_ACCESS_KEY_ID: "aws", GOOGLE_APPLICATION_CREDENTIALS: "/k.json", AZURE_CLIENT_SECRET: "az",
    PATH: "/usr/bin", HOME: "/home/x", LC_ALL: "C.UTF-8", HTTPS_PROXY: "http://proxy:3128",
  });
  return env;
}

// ── 2. NOTHING OUTSIDE THE LIST, UNDER ANY ENGINE OR BILLING MODE ─────────────────────────────────────
test("on Windows the list matches in any case and keeps each name as Windows spelled it", () => {
  // Windows passes `Path`, `SystemRoot` and friends in mixed case, and a program started without
  // SYSTEMROOT cannot open a socket there. Pinned here on Linux through the platform parameter.
  const base = {
    Path: "C:\\Windows\\system32", SystemRoot: "C:\\Windows", windir: "C:\\Windows", PATHEXT: ".COM;.EXE",
    USERPROFILE: "C:\\Users\\lawyer", ComSpec: "C:\\Windows\\system32\\cmd.exe", NUMBER_OF_PROCESSORS: "8",
    PROCESSOR_ARCHITECTURE: "AMD64", OS: "Windows_NT", USERNAME: "lawyer", COMPUTERNAME: "LAPTOP",
    Trademark_MCP_Token_Secret: "the-signing-key", anthropic_api_key: "sk-ant-stray", CLEAROTRON_AI_BILLING: "subscription",
  };
  const win = engineEnv(base, { engine: "anthropic-agent", platform: "win32" });
  for (const k of ["Path", "SystemRoot", "windir", "PATHEXT", "USERPROFILE", "ComSpec", "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE", "OS", "USERNAME", "COMPUTERNAME"])
    assert.equal(win[k], base[k], `${k} did not reach the program under its own spelling`);
  assert.equal(win.Trademark_MCP_Token_Secret, undefined, "the signing key reached the program under another spelling");
  assert.equal(win.anthropic_api_key, undefined, "a stray key in another spelling billed a subscription install");
  // On Linux the same names are other names: `Path` is not PATH there, and nothing is widened.
  const linux = engineEnv(base, { engine: "anthropic-agent", platform: "linux" });
  assert.equal(linux.Path, undefined);
  assert.equal(linux.SystemRoot, undefined);
});

test("under every engine and billing mode the program gets the list and nothing else, and never the signing key", () => {
  const base = wholeInstall();
  assert.ok(Object.keys(base).length > 150, `the product reads too few names for this to mean anything: ${Object.keys(base).length}`);
  for (const engine of ["anthropic-agent", "openai-agent"]) {
    for (const mode of ["subscription", "api-key", "cloud"]) {
      const env = engineEnv({ ...base, CLEAROTRON_AI_BILLING: mode }, { engine });
      const ok = admits(engine, mode);
      const extra = Object.keys(env).filter((k) => !ok(k));
      assert.deepEqual(extra, [], `${engine}/${mode} let through names the list does not admit`);
      for (const secret of ["TRADEMARK_MCP_TOKEN_SECRET", "TRADEMARK_MCP_TOKEN_SECRET_PREVIOUS", "PORTAL_SECRET", "PORTAL_OPS_TOKEN", "A_SETTING_ADDED_NEXT_YEAR", "SOMETHING_SECRET", "OPENAI_API_KEY"])
        assert.equal(env[secret], undefined, `${engine}/${mode} carried ${secret}`);
      for (const needed of ["PATH", "HOME", "LC_ALL", "HTTPS_PROXY"])
        assert.equal(env[needed], base[needed], `${engine}/${mode} dropped ${needed}`);
    }
  }
});

test("each billing mode keeps its own credential and no other", () => {
  const base = wholeInstall();
  const claude = (mode) => engineEnv({ ...base, CLEAROTRON_AI_BILLING: mode }, { engine: "anthropic-agent" });
  const codex = (mode) => engineEnv({ ...base, CLEAROTRON_AI_BILLING: mode }, { engine: "openai-agent" });
  assert.equal(claude("api-key").ANTHROPIC_API_KEY, "sk-ant");
  for (const mode of ["subscription", "cloud", "not-a-mode"]) assert.equal(claude(mode).ANTHROPIC_API_KEY, undefined, mode);
  // The headless sign-in token, under the name the engine table gives it, travels in every mode.
  for (const mode of ["subscription", "api-key", "cloud"])
    assert.equal(claude(mode)[ENGINE_BINARIES["anthropic-agent"].headless.tokenEnv], "oauth", mode);
  // A cloud's own credentials only when this install bills through a cloud, the ones in Claude's own
  // namespace included, which the prefixes would otherwise let through in every mode.
  const inClaudeNamespace = ["ANTHROPIC_FOUNDRY_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_USE_FOUNDRY", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_BEDROCK", "ANTHROPIC_VERTEX_PROJECT_ID", "ANTHROPIC_FOUNDRY_RESOURCE"];
  // Every cloud setting set, since the product reads some of them only through the list in auth.mjs.
  const clouded = { ...base, ...Object.fromEntries(CLOUD_SETTINGS.map((n) => [n, `value-of-${n}`])) };
  const claudeIn = (mode) => engineEnv({ ...clouded, CLEAROTRON_AI_BILLING: mode }, { engine: "anthropic-agent" });
  for (const k of ["AWS_ACCESS_KEY_ID", "GOOGLE_APPLICATION_CREDENTIALS", "AZURE_CLIENT_SECRET", ...inClaudeNamespace]) {
    assert.equal(claudeIn("cloud")[k], clouded[k], k);
    assert.equal(claudeIn("subscription")[k], undefined, k);
    assert.equal(claudeIn("api-key")[k], undefined, k);
  }
  // The model pins hold a tier still under any billing, and stay.
  for (const mode of ["subscription", "api-key", "cloud"])
    for (const k of ["ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_FABLE_MODEL"])
      assert.equal(claudeIn(mode)[k], clouded[k], `${mode} dropped ${k}`);
  // On Windows, in any spelling.
  const win = engineEnv({ anthropic_auth_token: "gw", Anthropic_Foundry_Api_Key: "az", CLEAROTRON_AI_BILLING: "subscription" },
    { engine: "anthropic-agent", platform: "win32" });
  assert.deepEqual(Object.keys(win).filter((k) => /anthropic/i.test(k)), [], "a cloud credential in another spelling reached a subscription stage");
  assert.equal(codex("api-key").CODEX_API_KEY, "sk-codex");
  assert.equal(codex("subscription").CODEX_API_KEY, undefined);
  for (const mode of ["subscription", "api-key"]) {
    assert.equal(codex(mode).ANTHROPIC_API_KEY, undefined, mode);
    assert.equal(codex(mode).CLAUDE_CODE_OAUTH_TOKEN, undefined, mode);
  }
});

test("every credential a provider table names reaches both programs, because their tool servers read it", () => {
  const names = [PROVIDERS, RESEARCH_PROVIDERS, SERP_PROVIDERS].flatMap((t) => Object.values(t))
    .flatMap((p) => [p.credEnv, ...(p.credEnvAlso ?? [])]).filter(Boolean);
  assert.ok(names.length >= 6, `the provider tables name too few credentials: ${names}`);
  const base = Object.fromEntries([...names, ...CRED_ENV_FORWARD].map((n) => [n, `value-of-${n}`]));
  for (const engine of ["anthropic-agent", "openai-agent"]) {
    const env = engineEnv(base, { engine });
    for (const n of [...names, ...CRED_ENV_FORWARD]) assert.equal(env[n], base[n], `${engine} dropped ${n}`);
  }
});

test("the test mocks' prefix admits no setting the product reads", () => {
  const product = productNames();
  assert.ok(product.length > 150, `too few product names to judge: ${product.length}`);
  const clash = product.filter((n) => TEST_PREFIXES.some((p) => n.startsWith(p)));
  assert.deepEqual(clash, [], "a product setting under a test prefix would reach every stage's program");
});

// ── 3. WHAT THE TOOL SERVERS READ ────────────────────────────────────────────────────────────────────
//
// On the Claude engine the servers inherit the program's environment, so a name a server reads and the
// list leaves out reaches that server as unset. Codex hands its servers only their own entries and the
// forward list, and production searches on Codex, so a name Codex has never forwarded is known not to be
// needed by a tool. Those are listed here with that reason; anything else a server reads must be passed.

/** Read by modules the servers import for their tables and defaults; no tool needs it. */
const NOT_A_TOOL_SETTING = "read at module top by a module the servers import for its tables; Codex has never forwarded it to a server, and searches run there";
const NOT_PASSED = Object.freeze(Object.fromEntries([
  "CLEAROTRON_AI", "CLEAROTRON_CLAUDE_PATH", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_ENGINES_DIR",
  "CLEAROTRON_DATABASE", "CLEAROTRON_DEFAULT_AGENT", "CLEAROTRON_INSTRUCTIONS_DIR", "CLEAROTRON_INVOKED_AS",
  "CLEAROTRON_MAX_CLAIM_AGE_MS", "CLEAROTRON_MAX_CONCURRENT_RUNS", "CLEAROTRON_MAX_RETRIES", "CLEAROTRON_ORDER_PROBE_SEED",
  "CLEAROTRON_OUTBOX_DIR", "CLEAROTRON_QUEUE_DIR", "CLEAROTRON_RATE_LIMIT_DEFAULT_BACKOFF_MS",
  "CLEAROTRON_RATE_LIMIT_PROBE_CEILING_MS", "CLEAROTRON_RATE_LIMIT_PROBE_MS", "CLEAROTRON_RECIPES_DIR",
  "CLEAROTRON_REPORTS_DIR", "CLEAROTRON_REPORTS_URL", "CLEAROTRON_RUN_LOCK_DIR", "CLEAROTRON_WORK_DIR",
  "CLEAROTRON_WORKSPACE_PREFIX", "CLEAROTRON_CARD_CONCURRENCY", "CLEAROTRON_GATHER_CONCURRENCY",
  "CLEAROTRON_MIN_FREE_DISK_MB", "CLEAROTRON_ACCESS_DOMAIN", "CLEAROTRON_UNREACHABLE_SENIOR",
  "INVOCATION_ID",
].map((n) => [n, NOT_A_TOOL_SETTING]).concat([
  ["CLEAROTRON_SUITE_TELEMETRY_DIR", "the driver resolves the ledgers under it and hands each server the resolved path by name"],
],
["CLEAROTRON_SIGNA_ANSWER_MEMORY", "CLEAROTRON_CLARIVATE_ANSWER_MEMORY"].map((n) => [n,
  "the driver reads it when an attempt starts and writes the mode into the run folder; a server reads that mode (answer-memory.mjs `openAnswerMemory`), never the switch"]),
["CLEAROTRON_BRAND_NAME", "CLEAROTRON_BRAND_PRODUCT", "CLEAROTRON_BRAND_TAGLINE", "CLEAROTRON_ORGANISATION_NAME", "CLEAROTRON_ADMINISTRATOR_CONTACT"].map((n) => [n,
  "read by shared/brand.mjs, which the owner-check server reaches through owner-use-check.mjs and the Knockout card's renderer; the server renders nothing, so the brand is never used there"]))));

/** The import closure of `entries`: static imports and literal dynamic ones, relative paths only. */
function closure(entries) {
  const seen = new Set();
  const stack = [...entries];
  const re = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|export\s[^'"]*?from\s*|import\s*)["']([^"']+)["']/g;
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f) || !existsSync(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(re)) {
      if (!m[1].startsWith(".")) continue;
      let p = resolve(dirname(f), m[1]);
      if (!existsSync(p) && existsSync(`${p}.mjs`)) p = `${p}.mjs`;
      stack.push(p);
    }
  }
  return [...seen];
}

/** What the tool servers' import closure reads, and what gather-config writes into each server's own entry. */
let serverReadsMemo = null;
function serverReads() {
  if (serverReadsMemo) return serverReadsMemo;
  const mcp = join(ROOT, "driver", "engine", "mcp");
  const servers = [...readdirSync(mcp).filter((f) => f.endsWith("-server.mjs")).map((f) => join(mcp, f)),
    ...registerMounts().map((m) => m.path)];
  const entries = [...servers, join(ROOT, "providers", "oauth-mcp-bridge", "bridge.mjs")];
  assert.ok(servers.length >= 15, `found only ${servers.length} tool servers — the directory moved?`);
  const files = closure(entries);
  assert.ok(files.length >= 100, `the servers' import closure is only ${files.length} files — the walk is broken`);
  const texts = files.map((f) => readFileSync(f, "utf8"));
  const bindings = mergeEnvNameBindings(texts.map((t) => envNameBindings(t)));
  const read = new Map();
  files.forEach((f, i) => { for (const n of namesRead(texts[i], bindings)) read.set(n, relative(ROOT, f)); });
  assert.ok(read.size >= 40, `the servers read only ${read.size} names — the extractor is broken`);

  // What gather-config writes into each server's own entry, for every tool group it knows. Some of those names it
  // copies only when the driver has them, so they are set here for the look; and the writer's dispatch is also built
  // as a correction's, which hands its save the positions its flags name.
  const perServer = new Set();
  const lookEnv = { CLEAROTRON_DATABASE: "euipo", CLEAROTRON_GATHER_SESSION_ID: "id", EUIPO_ENVIRONMENT: "sandbox",
    CLEAROTRON_CLARIVATE_GOODS_REFUSALS: "/srv/example/clarivate-offices-without-goods-field.json" };
  const saved = Object.fromEntries(Object.keys(lookEnv).map((k) => [k, process.env[k]]));
  Object.assign(process.env, lookEnv);
  try {
    // As the gateway builds them: the decision's band server is the one told to serve the shape's group pages, and each
    // turn's copy carries that turn's time to stop sending.
    for (const stage of ["register-unit:primary-sweep", "common-law", "case-law", "concern-decision", "synthesis", "report-card", "register-digest", "narrative-refutation"]) {
      for (const correctionPositions of stage === "synthesis" ? [null, ["/mark/look/1"]] : [null]) {
        const built = buildGatherMcpConfig(toolGroupsForStage(stage), { sessionKey: "s", agent: "a", runDir: "/run", recordAxis: "x", bandGroups: GROUP_READING_STAGES.has(stage), correctionPositions });
        const cfg = built ? JSON.parse(withSendUntil(JSON.stringify(built), Date.now())) : null;
        for (const s of Object.values(cfg?.mcpServers ?? {})) for (const k of Object.keys(s.env ?? {})) perServer.add(k);
      }
    }
  } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  assert.ok(perServer.has("CLEAROTRON_BAND_RUN_DIR") && perServer.has("CLEAROTRON_GATHER_SESSION_KEY"),
    `gather-config wrote no per-run names: ${[...perServer]}`);
  serverReadsMemo = { read, perServer };
  return serverReadsMemo;
}

test("every setting a tool server reads is passed to it, written into its entry, or named as not needed", () => {
  const { read, perServer } = serverReads();
  const passed = admits("anthropic-agent", "subscription");
  const unaccounted = [...read.keys()].filter((n) => !passed(n) && !perServer.has(n) && !(n in NOT_PASSED)).sort();
  assert.deepEqual(unaccounted, [], `tool servers read names nobody decided about: ${unaccounted.map((n) => `${n} (${read.get(n)})`).join(", ")}`);
  // Both directions: an entry below that no server reads any more, or that the list now passes, is stale.
  const stale = Object.keys(NOT_PASSED).filter((n) => !read.has(n) || passed(n)).sort();
  assert.deepEqual(stale, [], "entries in NOT_PASSED that no server reads, or that the list passes anyway");
});

/** Names in the servers' import closure that no server acts on, so Codex need not forward them. */
const NO_SERVER_USES_IT = Object.freeze({
  SERPAPI_API_KEY: "driver.config.mjs reads it inside the SerpApi search, which only the driver's grid units call (jx-units.mjs); the servers import that module for its tables",
});

test("on Codex, every setting a tool server reads that the Claude engine hands it reaches the server too", () => {
  // Codex hands a server only its own entry and its `env_vars`, so a name the Claude engine's servers
  // inherit and the Codex config does not forward is a setting that works on one engine and silently not
  // on the other. Read off the configs the renderer actually writes for real stages, not off the lists.
  const { read } = serverReads();
  const forServers = new Set(toolServerNames());
  const reachesCodex = new Set();
  for (const stage of ["register-unit:primary-sweep", "common-law", "case-law", "register-digest"]) {
    const groups = toolGroupsForStage(stage);
    const cfg = buildGatherMcpConfig(groups, { sessionKey: "s", agent: "a", runDir: "/run", recordAxis: "x" });
    const toml = renderCodexConfigToml({ mcpConfig: JSON.stringify(cfg), allowedTools: allowedToolsFor(groups) });
    for (const block of toml.split(/^(?=\[)/m).filter((b) => b.startsWith("[mcp_servers.") && !b.startsWith("[mcp_servers.fetch]"))) {
      const vars = /^env_vars = (\[.*\])$/m.exec(block);
      for (const n of vars ? JSON.parse(vars[1]) : []) reachesCodex.add(n);
      const env = /^env = \{ (.*) \}$/m.exec(block);
      for (const m of env ? env[1].matchAll(/([A-Za-z_][A-Za-z0-9_]*) = /g) : []) reachesCodex.add(m[1]);
    }
  }
  assert.ok(reachesCodex.has("SIGNA_API_KEY") && reachesCodex.has("CLEAROTRON_GATHER_SESSION_KEY"),
    `the rendered configs forwarded almost nothing, so the reading is broken: ${[...reachesCodex].join(", ")}`);
  const readForServers = [...read.keys()].filter((n) => forServers.has(n));
  assert.ok(readForServers.length >= 10, `the servers read only ${readForServers.length} of the names held for them`);
  const claudeOnly = readForServers.filter((n) => !reachesCodex.has(n) && !(n in NO_SERVER_USES_IT)).sort();
  assert.deepEqual(claudeOnly, [], "settings the tool servers read that reach them on Claude and never on Codex");
  // Both directions: an entry that no server reads any more, or that Codex now forwards, is stale.
  const stale = Object.keys(NO_SERVER_USES_IT).filter((n) => !read.has(n) || reachesCodex.has(n));
  assert.deepEqual(stale, [], "entries in NO_SERVER_USES_IT that no server reads, or that Codex forwards anyway");
});

// ── 4. A REAL START, THROUGH EACH ADAPTER ────────────────────────────────────────────────────────────
async function withEnv(env, fn) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; pinEnv(process.env, k, env[k]); }
  try { return await fn(); }
  finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else pinEnv(process.env, k, saved[k]); } }
}
const SECRETS = { TRADEMARK_MCP_TOKEN_SECRET: "the-signing-key", PORTAL_SECRET: "portal", A_SETTING_ADDED_NEXT_YEAR: "x" };
// WHAT A CHILD MUST START WITH, in its platform's own names. Windows spells PATH `Path` and ignores the
// case of every name, and its home directory is USERPROFILE, not HOME.
const onWindows = process.platform === "win32";
const HOME_NAME = onWindows ? "USERPROFILE" : "HOME";
const startedWith = (names, k) => (onWindows ? names.some((n) => n.toUpperCase() === k) : names.includes(k));

test("claude is started with the list: no signing key, and no command tool or own web search offered", async () => {
  const { anthropicAgentEngine } = await import("../engine/anthropic-agent.mjs");
  const dir = mkdtempSync(join(tmpdir(), "listed-env-claude-"));
  const log = join(dir, "calls.jsonl");
  try {
    const t = await withEnv({ ...SECRETS, CLEAROTRON_CLAUDE_PATH: join(HERE, "mock-claude.mjs"), MOCK_CLAUDE_CALL_LOG: log, CLEAROTRON_AI_BILLING: "subscription" },
      () => anthropicAgentEngine.runTurn({ message: "reply ok", model: "haiku", thinking: "low", timeoutSec: 60 }));
    assert.equal(t.code, 0, t.stderr);
    const call = JSON.parse(readFileSync(log, "utf8").trim().split("\n").pop());
    for (const k of Object.keys(SECRETS)) assert.ok(!call.envNames.includes(k), `claude was started with ${k}`);
    for (const k of ["PATH", HOME_NAME, "MOCK_CLAUDE_CALL_LOG"]) assert.ok(startedWith(call.envNames, k), `claude was started without ${k}`);
    const at = call.argv.indexOf("--disallowedTools");
    assert.ok(at > 0, `no --disallowedTools on: ${call.argv.join(" ")}`);
    assert.deepEqual(call.argv[at + 1].split(/[\s,]+/).sort(), ["Bash", "Monitor", "PowerShell", "WebSearch"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("codex is started with the list: no signing key, and its key only because it bills by key", async () => {
  const { openaiAgentEngine } = await import("../engine/openai-agent.mjs");
  const dir = mkdtempSync(join(tmpdir(), "listed-env-codex-"));
  const log = join(dir, "calls.jsonl");
  try {
    const t = await withEnv({ ...SECRETS, CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), MOCK_CODEX_CALL_LOG: log,
      CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-test", OPENAI_API_KEY: "sk-openai-test" },
    () => openaiAgentEngine.runTurn({ message: "reply ok", model: "haiku", thinking: "low", timeoutSec: 60 }));
    assert.equal(t.code, 0, t.stderr);
    const call = JSON.parse(readFileSync(log, "utf8").trim().split("\n").pop());
    for (const k of [...Object.keys(SECRETS), "OPENAI_API_KEY"]) assert.ok(!call.envNames.includes(k), `codex was started with ${k}`);
    for (const k of ["PATH", HOME_NAME, "CODEX_HOME", "CODEX_API_KEY"]) assert.ok(startedWith(call.envNames, k), `codex was started without ${k}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── 5. WHAT A CODEX STAGE'S COMMANDS INHERIT ─────────────────────────────────────────────────────────
//
// The program holds the register and research keys because its tool servers read them, and codex hands a
// command its whole environment unless its config says otherwise. So the list above, alone, left every key
// a command away from the model. The config each turn writes withholds them from commands and turns off
// the shell snapshot that would replay them; codex builds its servers' environments from their own
// `env_vars`, which this does not touch (codex-config.mjs).

/** The eight register and research keys a Codex program holds for its tool servers. */
const REGISTER_KEYS = ["SIGNA_API_KEY", "CLARIVATE_API_KEY", "CLARIVATE_CLIENT_SECRET", "CORSEARCH_API_KEY",
  "CORSEARCH_SESSION_KEY", "PERPLEXITY_API_KEY", "SERPAPI_API_KEY", "EUIPO_CLIENT_SECRET"];

test("what Codex withholds from a stage's commands is every name held for the tool servers, and its key", () => {
  assert.deepEqual(codexCommandWithheld(), [...toolServerNames(), "CODEX_API_KEY"]);
  for (const k of REGISTER_KEYS) assert.ok(codexCommandWithheld().includes(k), `${k} would reach a Codex stage's commands`);
});

test("codex's commands are refused the register keys and its key, while the program keeps them for its servers", async () => {
  const { openaiAgentEngine } = await import("../engine/openai-agent.mjs");
  const dir = mkdtempSync(join(tmpdir(), "listed-env-codex-commands-"));
  const log = join(dir, "calls.jsonl");
  const keys = Object.fromEntries(REGISTER_KEYS.map((k) => [k, `value-of-${k}`]));
  try {
    for (const sandbox of ["on", "bypassed"]) {
      const t = await withEnv({ ...keys, CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), MOCK_CODEX_CALL_LOG: log,
        CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-test", CLEAROTRON_CODEX_SANDBOX_BYPASS: sandbox === "on" ? "" : "1" },
      () => openaiAgentEngine.runTurn({ message: "reply ok", model: "haiku", thinking: "low", timeoutSec: 60 }));
      assert.equal(t.code, 0, t.stderr);
      const call = JSON.parse(readFileSync(log, "utf8").trim().split("\n").pop());
      // The program still holds them: its servers read them through env_vars.
      for (const k of [...REGISTER_KEYS, "CODEX_API_KEY"]) assert.ok(call.envNames.includes(k), `sandbox ${sandbox}: codex was started without ${k}`);
      // The config the turn actually ran with, read by a real TOML parser.
      const r = spawnSync("python3", ["-c", "import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))"],
        { input: call.configToml, encoding: "utf8" });
      assert.equal(r.error, undefined, "python3 is not on this machine, and the TOML check needs a real parser");
      assert.equal(r.status, 0, `the turn's config does not parse:\n${call.configToml}\n${r.stderr}`);
      const cfg = JSON.parse(r.stdout);
      const filters = cfg.shell_environment_policy?.filters ?? {};
      const open = codexCommandWithheld().filter((k) => filters[k] !== "exclude");
      assert.deepEqual(open, [], `sandbox ${sandbox}: a stage's commands would inherit these`);
      // The filters alone were measured to do nothing: codex's shell snapshot is taken from a shell with
      // the whole environment and replayed before each command (codex-config.mjs, `commandEnvToml`).
      assert.equal(cfg.features?.shell_snapshot, false, `sandbox ${sandbox}: the shell snapshot would put every filtered name back`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE ENGINE'S OWN FETCHES GO THROUGH A CONFIGURED PROXY.
//
// An install that must reach the internet through a proxy sets HTTPS_PROXY, and the AI programs honour it. The
// engine's own Node code fetched through a plain undici Agent, which never reads it, so the register and research
// calls of such an install went direct and failed. The dispatcher now sends them through a configured proxy, a host
// NO_PROXY names and this machine's loopback go direct, and codex hands its tool servers the settings.
//
// With no proxy configured nothing changes: the dispatcher is built exactly as before, and codex's config reads
// exactly as before. Every host here is invented, and every connection stays on this machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFile } from "node:child_process";
import { inspect, promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Agent, EnvHttpProxyAgent } from "undici";
import { proxyOf } from "../engine/mcp/proxy-settings.mjs";
import { engineDispatcher, ENGINE_HTTP_TIMEOUT_MS } from "../engine/mcp/http-dispatcher.mjs";
import { renderCodexConfigToml, networkForward, TOOL_SERVER_NETWORK, CRED_ENV_FORWARD, TOOL_SERVER_SETTINGS } from "../engine/mcp/codex-config.mjs";
import { NETWORK_NAMES, codexCommandWithheld } from "../engine/engine-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DISPATCHER = pathToFileURL(join(ROOT, "driver", "engine", "mcp", "http-dispatcher.mjs")).href;
/** The dispatcher as it was built before any proxy was read, verbatim: its timeout resolved as it was, so a runner that
 *  sets CLEAROTRON_HTTP_TIMEOUT_MS reads the same on both sides. The child processes below unset it and pin the value. */
const TODAYS = () => new Agent({ headersTimeout: ENGINE_HTTP_TIMEOUT_MS, bodyTimeout: ENGINE_HTTP_TIMEOUT_MS, connectTimeout: 10_000 });
const shape = (d) => inspect(d, { showHidden: true, depth: 4 });

// The test's own environment with no proxy and no timeout setting, so the shell running it cannot decide an arm.
const UNSET = new Set(["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "ALL_PROXY", "CLEAROTRON_HTTP_TIMEOUT_MS"]);
const bare = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !UNSET.has(k.toUpperCase())));

/** A proxy on this machine that records what it is asked and refuses it: a CONNECT is answered 403. */
async function recordingProxy() {
  const seen = [];
  const server = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.writeHead(502).end(); });
  server.on("connect", (req, socket) => { seen.push(`CONNECT ${req.url}`); socket.on("error", () => {}); socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { seen, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}
/** A service on this machine's loopback that says it was reached directly. */
async function localService() {
  const server = http.createServer((req, res) => res.end("direct"));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) };
}

/** A Node process that loads the dispatcher as every tool server does, under `env`, then fetches each URL in turn. */
async function inChild(env, urls, { compare = false } = {}) {
  const code = `
    await import(${JSON.stringify(DISPATCHER)});
    const { getGlobalDispatcher, Agent } = await import("undici");
    const { inspect } = await import("node:util");
    const shape = (d) => inspect(d, { showHidden: true, depth: 4 });
    const out = { fetched: [] };
    if (${compare}) out.sameAsToday = shape(getGlobalDispatcher()) === shape(new Agent({ headersTimeout: 1_800_000, bodyTimeout: 1_800_000, connectTimeout: 10_000 }));
    for (const u of ${JSON.stringify(urls)}) {
      try { const r = await fetch(u, { signal: AbortSignal.timeout(8000) }); out.fetched.push({ url: u, body: await r.text() }); }
      catch { out.fetched.push({ url: u, failed: true }); }
    }
    console.log(JSON.stringify(out));`;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", code], { env, cwd: ROOT, timeout: 90_000 });
  return JSON.parse(stdout.trim().split("\n").pop());
}

test("the proxy is read as undici reads it; NO_PROXY alone configures none, and loopback always goes direct", () => {
  assert.equal(proxyOf({}), null);
  assert.equal(proxyOf({ NO_PROXY: "register.invalid", NODE_EXTRA_CA_CERTS: "/etc/ca.pem" }), null);
  assert.equal(proxyOf({ HTTPS_PROXY: "  " }), null);
  assert.deepEqual(proxyOf({ HTTPS_PROXY: "http://proxy.invalid:3128" }),
    { httpProxy: "", httpsProxy: "http://proxy.invalid:3128", noProxy: "localhost,127.0.0.1,[::1]" });
  // The lower-case spelling first, as undici reads it.
  assert.equal(proxyOf({ https_proxy: "http://a.invalid:1", HTTPS_PROXY: "http://b.invalid:2" }).httpsProxy, "http://a.invalid:1");
  assert.equal(proxyOf({ HTTP_PROXY: "http://p.invalid:1", NO_PROXY: "register.invalid" }).noProxy, "register.invalid,localhost,127.0.0.1,[::1]");
  // `*` sends nothing through the proxy, and stays `*`.
  assert.equal(proxyOf({ HTTP_PROXY: "http://p.invalid:1", no_proxy: "*" }).noProxy, "*");
});

test("with no proxy configured the dispatcher is today's: the same Agent from the same options, and a fetch goes direct", async () => {
  for (const env of [{}, { NO_PROXY: "register.invalid" }]) {
    const d = engineDispatcher(env);
    assert.ok(d instanceof Agent && !(d instanceof EnvHttpProxyAgent), `a proxy agent was built from ${JSON.stringify(env)}`);
    assert.equal(shape(d), shape(TODAYS()), "the dispatcher differs from the one built before the proxy was read");
  }
  // As every tool server loads it.
  const service = await localService();
  try {
    for (const extra of [{}, { NO_PROXY: "register.invalid" }]) {
      const out = await inChild({ ...bare(), ...extra }, [service.url], { compare: true });
      assert.equal(out.sameAsToday, true, "the global dispatcher differs from the one built before the proxy was read");
      assert.deepEqual(out.fetched, [{ url: service.url, body: "direct" }]);
    }
  } finally { await service.close(); }
});

test("a configured proxy carries the engine's fetches: an HTTPS call arrives as CONNECT host:443, a plain-HTTP one as CONNECT host:80", async () => {
  const proxy = await recordingProxy();
  try {
    const out = await inChild({ ...bare(), HTTPS_PROXY: proxy.url, HTTP_PROXY: proxy.url },
      ["https://research.invalid/v1/agent", "http://register.invalid/records"]);
    assert.deepEqual(proxy.seen, ["CONNECT research.invalid:443", "CONNECT register.invalid:80"]);
    assert.ok(out.fetched.every((f) => f.failed), "a call the proxy refused came back as an answer");
  } finally { await proxy.close(); }
});

test("with a proxy configured, a host NO_PROXY names and this machine's loopback go direct", async () => {
  const proxy = await recordingProxy();
  const service = await localService();
  try {
    const out = await inChild({ ...bare(), HTTPS_PROXY: proxy.url, HTTP_PROXY: proxy.url, NO_PROXY: "register.invalid" },
      ["http://register.invalid/records", service.url, "https://research.invalid/v1/agent"]);
    // The one host NO_PROXY does not name went through the proxy; the named host and the loopback service did not.
    assert.deepEqual(proxy.seen, ["CONNECT research.invalid:443"]);
    assert.deepEqual(out.fetched[1], { url: service.url, body: "direct" });
    // `*`: nothing goes through it.
    proxy.seen.length = 0;
    await inChild({ ...bare(), HTTPS_PROXY: proxy.url, NO_PROXY: "*" }, ["https://research.invalid/v1/agent"]);
    assert.deepEqual(proxy.seen, []);
  } finally { await proxy.close(); await service.close(); }
});

test("codex hands its tool servers the proxy settings only when a proxy is configured, and its commands keep theirs", () => {
  const mcpConfig = JSON.stringify({ mcpServers: { register: { command: "/usr/bin/node", args: ["/srv/register-server.mjs"], env: { CLEAROTRON_GATHER_SESSION_KEY: "sess-1" } } } });
  const args = { mcpConfig, allowedTools: "mcp__register__register_search", developerInstructions: "WRITE THE FILE." };
  const envVars = (toml) => toml.split("\n").filter((l) => l.startsWith("env_vars = ")).map((l) => JSON.parse(l.slice("env_vars = ".length)));
  // The program holds every one of them, so codex has them to forward.
  for (const n of TOOL_SERVER_NETWORK) assert.ok(NETWORK_NAMES.includes(n), `${n} is not handed to the program`);

  const proxied = { HTTPS_PROXY: "http://proxy.invalid:3128", NO_PROXY: "register.invalid", NODE_EXTRA_CA_CERTS: "/etc/proxy-ca.pem" };
  assert.deepEqual(networkForward(proxied), ["HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]);
  assert.deepEqual(envVars(renderCodexConfigToml({ ...args, env: proxied })),
    [[...CRED_ENV_FORWARD, ...TOOL_SERVER_SETTINGS, "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]]);

  // No proxy configured: the config is byte for byte the one written before, whatever else is set.
  const todays = renderCodexConfigToml({ ...args, credEnvForward: [...CRED_ENV_FORWARD, ...TOOL_SERVER_SETTINGS] });
  for (const env of [{}, { NO_PROXY: "register.invalid", NODE_EXTRA_CA_CERTS: "/etc/proxy-ca.pem" }]) {
    assert.deepEqual(networkForward(env), []);
    assert.equal(renderCodexConfigToml({ ...args, env }), todays, `the config changed under ${JSON.stringify(env)}`);
  }
  // A stage's commands are not refused the proxy: only what the tool servers alone read is withheld.
  assert.deepEqual(codexCommandWithheld().filter((n) => TOOL_SERVER_NETWORK.includes(n)), []);
});

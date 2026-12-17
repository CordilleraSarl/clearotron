// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// — THE REQUEST ENDPOINT ADDS A REQUEST AND NOTHING ELSE.
//
// The endpoint is the one door a person reaches without signing in. Its whole reach is the waiting list's add: one
// route, a bot check before anything is written, a limit per client and overall, and the same reply whether the
// address is new or already waiting. The last arm reads the code it loads, so a later change that lets it reach the
// portal or the operations door fails here rather than in review. Every name and address is invented.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createAccessRequestHandler, makeLimiter, readSettings, MAX_BODY_BYTES } from "../access-request-service.mjs";
import { requestsDir, listRequests } from "../access-requests.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ORIGIN = "https://trial.example";
const ASK = Object.freeze({
  name: "Ana Field", email: "ana.field@ridgeline.example", firm: "Ridgeline Partners", role: "Trade mark counsel",
  country: "CH", wantsToSearch: "A name for a new coffee brand", termsAccepted: true, "cf-turnstile-response": "pass-token",
});

let root, base, server, botCalls;
const recordCount = () => (existsSync(requestsDir(root)) ? readdirSync(requestsDir(root)).filter((n) => n.endsWith(".json")).length : 0);

before(async () => {
  root = mkdtempSync(join(tmpdir(), "request-endpoint-"));
  botCalls = [];
  const verifyBot = async (token, ip) => {
    botCalls.push({ token, ip });
    if (token === "unavailable") throw new Error("siteverify timed out");
    return token === "pass-token";
  };
  const handler = createAccessRequestHandler({
    root, termsVersion: "trial-terms-1", verifyBot, allowedOrigins: [ORIGIN], clientIpHeader: "CF-Connecting-IP",
    limiter: makeLimiter({ windowMs: 60_000, perClient: 3, overall: 50, clientsTracked: 100 }),
  });
  server = createServer((req, res) => { handler(req, res).catch(() => { res.writeHead(500); res.end(); }); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections?.(); server.close(); });

let nextIp = 1;
const freshIp = () => `198.51.100.${nextIp++}`;
async function post(body, { path = "/request", ip = freshIp(), origin = ORIGIN, type = "application/json", method = "POST" } = {}) {
  const headers = { "content-type": type, "cf-connecting-ip": ip };
  if (origin) headers.origin = origin;
  const payload = body == null ? undefined : type === "application/json" ? JSON.stringify(body) : new URLSearchParams(body).toString();
  const res = await fetch(`${base}${path}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

test("a request with a passed bot check is added, and the same address again gets the same reply", async () => {
  const first = await post(ASK);
  assert.equal(first.status, 202);
  assert.deepEqual(first.json, { ok: true });
  assert.equal(first.headers.get("access-control-allow-origin"), ORIGIN);
  const again = await post({ ...ASK, firm: "Ridgeline Partners LLP" });
  assert.deepEqual([again.status, again.json], [first.status, first.json], "the reply never says whether someone asked before");
  const [r] = listRequests(root, { by: "reader" }).requests;
  assert.equal(r.laterCount, 1);
  assert.equal(r.terms.version, "trial-terms-1");
});

test("a form post is read the same way as JSON", async () => {
  const before = recordCount();
  const res = await post({ ...ASK, email: "form.post@ridgeline.example", termsAccepted: "on" }, { type: "application/x-www-form-urlencoded" });
  assert.equal(res.status, 202);
  assert.equal(recordCount(), before + 1);
});

test("nothing is written without a passed bot check, and a check that cannot be made refuses", async () => {
  const before = recordCount();
  const calls = botCalls.length;
  const { "cf-turnstile-response": _t, ...noToken } = ASK;
  assert.deepEqual((await post({ ...noToken, email: "no.token@ridgeline.example" })).json, { ok: false, problem: "bot-check" });
  assert.equal(botCalls.length, calls, "no token, no call to the bot check");
  assert.deepEqual((await post({ ...ASK, email: "bot@ridgeline.example", "cf-turnstile-response": "fail-token" })).json, { ok: false, problem: "bot-check" });
  const down = await post({ ...ASK, email: "down@ridgeline.example", "cf-turnstile-response": "unavailable" });
  assert.deepEqual([down.status, down.json], [503, { ok: false, problem: "unavailable" }]);
  assert.equal(recordCount(), before);
});

test("the bot check is given the visitor's address from the proxy's header", async () => {
  await post({ ...ASK, email: "address@ridgeline.example" }, { ip: "203.0.113.9" });
  assert.equal(botCalls.at(-1).ip, "203.0.113.9");
});

test("a filled hidden field is answered as accepted and not kept", async () => {
  const before = recordCount();
  const res = await post({ ...ASK, email: "robot@ridgeline.example", website: "https://spam.example" });
  assert.deepEqual([res.status, res.json], [202, { ok: true }]);
  assert.equal(recordCount(), before);
});

test("a field that fails is named, and nothing is written", async () => {
  const before = recordCount();
  assert.deepEqual((await post({ ...ASK, email: "not an address" })).json, { ok: false, problem: "email" });
  assert.deepEqual((await post({ ...ASK, email: "terms@ridgeline.example", termsAccepted: false })).json, { ok: false, problem: "terms" });
  assert.deepEqual((await post({ ...ASK, email: "role@ridgeline.example", role: "" })).json, { ok: false, problem: "role" });
  assert.equal((await post("[1,2]")).json.problem, "body");
  assert.equal((await post({ x: 1 }, { type: "text/plain" })).status, 415);
  assert.equal(recordCount(), before);
});

test("a body over the cap is refused", async () => {
  const res = await post({ ...ASK, wantsToSearch: "x".repeat(MAX_BODY_BYTES + 1) });
  assert.equal(res.status, 413);
});

test("one client is limited, and other clients are not held up by it", async () => {
  const ip = "192.0.2.77";
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await post({ ...ASK, email: `limit${i}@ridgeline.example` }, { ip })).status);
  assert.deepEqual(statuses, [202, 202, 202, 429]);
  const limited = await post({ ...ASK, email: "limit9@ridgeline.example" }, { ip });
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal((await post({ ...ASK, email: "other@ridgeline.example" })).status, 202);
});

test("the limit overall holds however many addresses ask, and its table does not grow without end", () => {
  const limit = makeLimiter({ windowMs: 1000, perClient: 5, overall: 3, clientsTracked: 2 });
  assert.deepEqual([1, 2, 3, 4].map((n) => limit(`c${n % 2}`, 0).ok), [true, true, true, false]);
  const fresh = makeLimiter({ windowMs: 1000, perClient: 5, overall: 100, clientsTracked: 2 });
  assert.deepEqual(["a", "b", "c"].map((c) => fresh(c, 0).ok), [true, true, false], "a full table refuses a new client");
  assert.equal(fresh("c", 1000).ok, true, "finished windows make room");
});

test("only POST /request answers; every other path and method is a 404", async () => {
  for (const [method, path] of [["GET", "/request"], ["GET", "/"], ["POST", "/"], ["POST", "/portal"], ["POST", "/portal/api/run"],
    ["POST", "/mcp"], ["PUT", "/request"], ["DELETE", "/request"], ["POST", "/request/"], ["GET", "/portal/login"]]) {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN }, body: method === "GET" ? undefined : JSON.stringify(ASK) });
    assert.equal(res.status, 404, `${method} ${path}`);
  }
});

test("a page from another origin may not post, and is told nothing it could use", async () => {
  const before = recordCount();
  const res = await post({ ...ASK, email: "elsewhere@ridgeline.example" }, { origin: "https://elsewhere.example" });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(recordCount(), before);
  const preflight = await fetch(`${base}/request`, { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "POST" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "POST");
  const foreign = await fetch(`${base}/request`, { method: "OPTIONS", headers: { origin: "https://elsewhere.example" } });
  assert.equal(foreign.status, 404);
});

test("the endpoint refuses to start without its workspace, terms version or bot-check secret", () => {
  assert.deepEqual(readSettings({}).missing, ["CLEAROTRON_WORK_DIR", "ACCESS_REQUEST_TERMS_VERSION", "ACCESS_REQUEST_TURNSTILE_SECRET"]);
  const { settings } = readSettings({ CLEAROTRON_WORK_DIR: "/w", ACCESS_REQUEST_TERMS_VERSION: "t1", ACCESS_REQUEST_TURNSTILE_SECRET: "s",
    ACCESS_REQUEST_ORIGINS: `${ORIGIN}, https://www.trial.example` });
  assert.deepEqual([settings.host, settings.port, settings.allowedOrigins], ["127.0.0.1", 18806, [ORIGIN, "https://www.trial.example"]]);
  assert.ok(readSettings({ CLEAROTRON_WORK_DIR: "/w", ACCESS_REQUEST_TERMS_VERSION: "t1", ACCESS_REQUEST_TURNSTILE_SECRET: "s", ACCESS_REQUEST_PORT: "x" }).missing);
});

// The endpoint's reach, read from the code it loads: every module it imports, followed to the end. Node's own
// modules aside, this list is the whole of what a request can touch. Adding to it is a change to the one door
// that needs no sign-in, so it fails here and is read on purpose.
const REACH = ["driver/access-request-service.mjs", "driver/access-requests.mjs", "driver/run-record.mjs",
  "driver/watch/store.mjs", "shared/driver-dir.mjs", "shared/env-aliases.mjs", "shared/names-in-force.mjs"];

test("the endpoint loads only the waiting list's own code, nothing of the portal or the operations door", () => {
  const repo = resolve(HERE, "..", "..");
  const seen = new Set();
  const builtins = new Set();
  const walk = (file) => {
    const rel = file.slice(repo.length + 1);
    if (seen.has(rel)) return;
    seen.add(rel);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm)) {
      const spec = m[1];
      if (spec.startsWith("node:")) { builtins.add(spec); continue; }
      assert.ok(spec.startsWith("."), `${rel} imports a package (${spec}): the endpoint's reach must stay readable here`);
      walk(resolve(dirname(file), spec));
    }
    assert.doesNotMatch(src, /\bimport\s*\(/, `${rel} loads code at run time, which this walk cannot follow`);
  };
  walk(resolve(repo, "driver/access-request-service.mjs"));
  assert.deepEqual([...seen].sort(), [...REACH].sort());
  assert.ok([...builtins].every((b) => ["node:http", "node:url", "node:crypto", "node:fs", "node:path"].includes(b)), [...builtins].join(", "));
});

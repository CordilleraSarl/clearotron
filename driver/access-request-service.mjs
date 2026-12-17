// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE PUBLIC REQUEST ENDPOINT: the one door a person reaches without signing in, and all it can do is add a request
// to the waiting list (driver/access-requests.mjs).
//
// It is its own process on its own port, so the sign-in door in front of the portal stays shut. It answers one
// route, POST /request, and imports nothing from the portal or the operations door: no session, no grant, no run
// and no report is reachable from here. Its reach is exactly the list's add, which can make a record or join one,
// and never answer, read or remove one.
//
// What stands between the internet and the list:
//   - a bot check: the form's Turnstile token, verified with the widget's secret before anything is written;
//   - a limit per client and one for the whole endpoint, counted in memory;
//   - a hidden field a person never fills: a request that fills it is answered as accepted and not kept;
//   - a body cap and short timeouts.
// The reply is the same whether the address is new or already waiting, so the endpoint never tells anyone who has
// asked before.
//
// Settings (read once at start; every one marked required refuses the start when missing):
//   CLEAROTRON_WORK_DIR                 required: the workspace the waiting list lives in, the same one the
//                                       operations door reads
//   ACCESS_REQUEST_TERMS_VERSION        required: the version of the trial terms the form shows, kept on each request
//   ACCESS_REQUEST_TURNSTILE_SECRET     required: the bot check's secret key
//   ACCESS_REQUEST_ORIGINS              the web origins whose pages may post here, comma separated
//   ACCESS_REQUEST_CLIENT_IP_HEADER     the header a proxy in front puts the visitor's address in; unset, the
//                                       connection's own address is counted
//   ACCESS_REQUEST_HOST, ACCESS_REQUEST_PORT   where it listens: 127.0.0.1 and 18806 unless set

import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { envFrom } from "../shared/env-aliases.mjs";
import { addRequest, RequestRefused, RecordBusy } from "./access-requests.mjs";

export const DEFAULT_PORT = 18806;
export const MAX_BODY_BYTES = 16 * 1024;
export const HONEYPOT_FIELD = "website";
export const TURNSTILE_FIELDS = Object.freeze(["cf-turnstile-response", "turnstileToken"]);
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Requests one client may make in a window, and the whole endpoint may take in the same window. */
export const LIMITS = Object.freeze({ windowMs: 60 * 60 * 1000, perClient: 5, overall: 60, clientsTracked: 5000 });

/**
 * Fixed-window counts, per client and overall. Bounded: past `clientsTracked` clients, finished windows are dropped,
 * and if the table is still full a new client is refused rather than the table grown.
 */
export function makeLimiter({ windowMs, perClient, overall, clientsTracked } = LIMITS) {
  const clients = new Map();
  let all = { start: 0, count: 0 };
  return (client, nowMs) => {
    if (nowMs - all.start >= windowMs) all = { start: nowMs, count: 0 };
    let c = clients.get(client);
    if (c && nowMs - c.start >= windowMs) { clients.delete(client); c = undefined; }
    if (!c) {
      if (clients.size >= clientsTracked)
        for (const [k, v] of clients) if (nowMs - v.start >= windowMs) clients.delete(k);
      if (clients.size >= clientsTracked) return { ok: false, retryAfterMs: windowMs };
      c = { start: nowMs, count: 0 };
      clients.set(client, c);
    }
    if (c.count >= perClient) return { ok: false, retryAfterMs: windowMs - (nowMs - c.start) };
    if (all.count >= overall) return { ok: false, retryAfterMs: windowMs - (nowMs - all.start) };
    c.count += 1; all.count += 1;
    return { ok: true };
  };
}

/** The bot check against Cloudflare Turnstile. Resolves true only on a definite pass. */
export function turnstileVerifier({ secret, fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  if (!secret) throw new Error("turnstileVerifier: secret is required");
  return async (token, remoteip) => {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteip) body.set("remoteip", remoteip);
    const res = await fetchImpl(SITEVERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`bot check answered HTTP ${res.status}`);
    const json = await res.json();
    return json?.success === true;
  };
}

const truthy = (v) => v === true || v === "true" || v === "on" || v === "yes";

function parseBody(text, type) {
  if (type === "application/json") {
    const json = JSON.parse(text);
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("not an object");
    return json;
  }
  if (type === "application/x-www-form-urlencoded") return Object.fromEntries(new URLSearchParams(text));
  return null;
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      // Stop keeping the body but let it drain, so the refusal reaches the sender before the connection closes.
      if (size > max) { req.removeAllListeners("data"); req.resume(); reject(Object.assign(new Error("too large"), { tooLarge: true })); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * The request handler, with everything it depends on passed in, so a test drives exactly what production runs.
 */
export function createAccessRequestHandler({
  root, termsVersion, verifyBot, allowedOrigins = [], clientIpHeader = null,
  limiter = makeLimiter(), now = () => new Date(), log = () => {},
} = {}) {
  if (!root) throw new Error("createAccessRequestHandler: root is required");
  if (!termsVersion) throw new Error("createAccessRequestHandler: termsVersion is required");
  if (typeof verifyBot !== "function") throw new Error("createAccessRequestHandler: verifyBot is required");
  const origins = new Set(allowedOrigins.map((o) => String(o).trim().replace(/\/+$/, "")).filter(Boolean));
  const ipHeader = clientIpHeader ? String(clientIpHeader).trim().toLowerCase() : null;

  return async (req, res) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : null;
    const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff", Vary: "Origin" };
    if (origin && origins.has(origin)) Object.assign(headers, { "Access-Control-Allow-Origin": origin });
    const reply = (status, body, extra = {}) => {
      res.writeHead(status, { ...headers, ...extra });
      res.end(body === null ? undefined : JSON.stringify(body));
    };

    const path = String(req.url ?? "").split("?")[0];
    if (path !== "/request") return reply(404, { ok: false });
    if (req.method === "OPTIONS") {
      if (!origin || !origins.has(origin)) return reply(404, { ok: false });
      return reply(204, null, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600" });
    }
    if (req.method !== "POST") return reply(404, { ok: false });
    if (origin && !origins.has(origin)) return reply(403, { ok: false, problem: "origin" });

    const forwarded = ipHeader ? req.headers[ipHeader] : null;
    const client = (typeof forwarded === "string" && forwarded.trim()) || req.socket?.remoteAddress || "unknown";
    const allowed = limiter(client, now().getTime());
    if (!allowed.ok) return reply(429, { ok: false, problem: "too-many" }, { "Retry-After": String(Math.ceil(allowed.retryAfterMs / 1000)) });

    const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    let input;
    try { input = parseBody(await readBody(req, MAX_BODY_BYTES), type); }
    catch (e) { return e.tooLarge ? reply(413, { ok: false, problem: "too-large" }, { Connection: "close" }) : reply(400, { ok: false, problem: "body" }); }
    if (!input) return reply(415, { ok: false, problem: "body" });

    if (typeof input[HONEYPOT_FIELD] === "string" && input[HONEYPOT_FIELD].trim()) {
      log("not kept: the hidden field was filled");
      return reply(202, { ok: true });
    }

    const token = TURNSTILE_FIELDS.map((f) => input[f]).find((v) => typeof v === "string" && v.trim());
    if (!token || token.length > 2048) return reply(400, { ok: false, problem: "bot-check" });
    let passed;
    try { passed = await verifyBot(token.trim(), client === "unknown" ? undefined : client); }
    catch (e) { log(`bot check unavailable: ${e.message}`); return reply(503, { ok: false, problem: "unavailable" }); }
    if (!passed) return reply(400, { ok: false, problem: "bot-check" });

    try {
      const { id, joined } = addRequest(root, { ...input, termsAccepted: truthy(input.termsAccepted) }, { termsVersion, now: now() });
      log(`${joined ? "joined" : "added"} ${id}`);
      return reply(202, { ok: true });
    } catch (e) {
      if (e instanceof RequestRefused) return reply(400, { ok: false, problem: e.problem });
      if (e instanceof RecordBusy) return reply(503, { ok: false, problem: "unavailable" });
      log(`not kept: ${e.message}`);
      return reply(503, { ok: false, problem: "unavailable" });
    }
  };
}

/** The settings, checked. Returns `{ settings }` or `{ missing: [names] }`. */
export function readSettings(env = process.env) {
  const settings = {
    root: envFrom(env, "CLEAROTRON_WORK_DIR"),
    termsVersion: envFrom(env, "ACCESS_REQUEST_TERMS_VERSION"),
    secret: envFrom(env, "ACCESS_REQUEST_TURNSTILE_SECRET"),
    allowedOrigins: (envFrom(env, "ACCESS_REQUEST_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    clientIpHeader: envFrom(env, "ACCESS_REQUEST_CLIENT_IP_HEADER") ?? null,
    host: envFrom(env, "ACCESS_REQUEST_HOST") ?? "127.0.0.1",
    port: Number(envFrom(env, "ACCESS_REQUEST_PORT") ?? DEFAULT_PORT),
  };
  const missing = [["CLEAROTRON_WORK_DIR", settings.root], ["ACCESS_REQUEST_TERMS_VERSION", settings.termsVersion],
    ["ACCESS_REQUEST_TURNSTILE_SECRET", settings.secret]].filter(([, v]) => !v).map(([k]) => k);
  if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) missing.push("ACCESS_REQUEST_PORT (a port number)");
  return missing.length ? { missing } : { settings };
}

export function startAccessRequestService({ env = process.env, log = (m) => console.log(`[access-requests] ${m}`) } = {}) {
  const { settings, missing } = readSettings(env);
  if (missing) {
    log(`refusing to start: ${missing.join(", ")} not set`);
    return null;
  }
  const handler = createAccessRequestHandler({ root: settings.root, termsVersion: settings.termsVersion,
    verifyBot: turnstileVerifier({ secret: settings.secret }), allowedOrigins: settings.allowedOrigins,
    clientIpHeader: settings.clientIpHeader, log });
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    handler(req, res).catch((e) => { log(`failed: ${e.message}`); if (!res.headersSent) { res.writeHead(500); } res.end(); });
  });
  server.keepAliveTimeout = 5000;
  server.listen(settings.port, settings.host, () => log(`listening on ${settings.host}:${settings.port}, POST /request only`));
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (!startAccessRequestService()) process.exit(1);
}

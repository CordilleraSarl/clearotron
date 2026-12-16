// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented filings and invented office replies, on a clock that only the pass's own waits move
//
// EACH OFFICE IS READ WITHIN ITS ALLOWANCE, AND AN OFFICE THAT SAYS "TOO MANY" IS LEFT ALONE WITHOUT FALSE ATTEMPTS.
//
// Driven through the background checks exactly as the worker runs them. The clock moves only when the pass waits
// between two reads of one office, so every spacing below is the pass's own. No office is reached: the US source is a
// stand-in that records when it was asked, and the EU source is the real one on a stand-in transport.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch } from "../watch/watches.mjs";
import { startWatchChecks } from "../watch/schedule.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { isDue } from "../watch/filing-state.mjs";
import { HOUR_MS } from "../watch/health.mjs";
import { euipoWatchSource } from "../watch/sources/euipo.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { READ_SPACING_MS, retryAfterUntil } from "../watch/limits.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const START = Date.parse("2026-12-15T09:00:00Z");
const ANNA = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
const US = (i) => `9700${String(i).padStart(4, "0")}`;
const EU = (i) => `0999990${String(i).padStart(2, "0")}`;
const PROD = { environment: "production", clientId: "invented-client", clientSecret: "invented-secret" };

const record = (office, number) => ({ office, applicationNumber: number, kind: "application", statusCode: "REGISTERED", statusText: "REGISTERED", statusDate: "2026-11-01" });
const okRead = (office, number, at) => ({ ok: true, office, applicationNumber: number, kind: "application", mark: "Example", owners: [], classes: [],
  status: { text: "REGISTERED", code: "REGISTERED", date: "2026-11-01" }, statusKey: "REGISTERED", source: office === "US" ? "uspto-tsdr" : "euipo",
  readAt: at.toISOString(), officeRecord: null, history: null, limitations: [] });

/** Filings watched an hour ago, all due now. */
async function watched({ us = 0, eu = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "watch-allowance-"));
  MADE.push(root);
  const at = new Date(START - HOUR_MS);
  for (let i = 0; i < us; i++) await startWatch(root, ANNA, { now: at, intervalMs: HOUR_MS, read: okRead("US", US(i), at) });
  for (let i = 0; i < eu; i++) await startWatch(root, ANNA, { now: at, intervalMs: HOUR_MS, read: okRead("EU", EU(i), at) });
  return root;
}
const filing = (root, office, number) => load(filingFile(root, `${office}:${number}`));

/** The invented clock: `now` reads it, and only `sleep`, the pass's wait between reads, moves it. */
function clock() {
  const c = { t: START };
  c.now = () => new Date(c.t);
  c.sleep = async (ms) => { c.t += ms; };
  return c;
}

/** A stand-in US source: answers each read from `answer(i, number)`, records when it was asked, and counts requests. */
function usSource(c, answer = () => null) {
  const s = { id: "uspto-tsdr", office: "US", available: true, recordsOf: (b) => b, asked: [], requestCount: () => s.asked.length };
  s.fetchOne = async (n) => { s.asked.push(c.t); return answer(s.asked.length, n.number) ?? { httpStatus: 200, body: [record("US", n.number)] }; };
  return s;
}

const checks = (root, c, sourceFor, extra = {}) => startWatchChecks({ root, now: c.now, sleep: c.sleep, sourceFor, loadGrants: () => null,
  setTimer: () => ({}), clearTimer: () => {}, handOff: (name) => `/outbox/${name}.pending`, outboxHas: () => false, removePacket: () => {}, ...extra });

test("seventy due US filings: every one is read, and no sixty seconds hold more than 48 requests, leaving room for finds", async () => {
  const root = await watched({ us: 70 });
  const c = clock();
  const us = usSource(c);
  const done = await checks(root, c, () => us).tick();
  assert.equal(done.read, 70);
  assert.equal(us.asked.length, 70);
  // Any 49 requests in a row span at least a minute, so no sixty-second window holds more than 48 of USPTO's 60.
  for (let i = 0; i + 48 < us.asked.length; i++) assert.ok(us.asked[i + 48] - us.asked[i] >= 60_000, `requests ${i}..${i + 48} fell inside one minute`);
  assert.equal(READ_SPACING_MS["uspto-tsdr"], 1_250);
  assert.deepEqual(done.requests, { "uspto-tsdr": 70 });
});

test("a throttle on the 3rd of 10 US filings ends the US part of the pass; the rest stay due with no attempt, and the EU office is read", async () => {
  const root = await watched({ us: 10, eu: 4 });
  const c = clock();
  const us = usSource(c, (i) => (i === 3 ? { httpStatus: 429, body: "", retryAfter: "120" } : null));
  const eu = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b, fetchOne: async (n) => ({ httpStatus: 200, body: [record("EU", n.number)] }) };
  const sources = (office) => (office === "US" ? us : eu);
  const w = checks(root, c, sources);
  const before = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [US(i), filing(root, "US", US(i)).attempts]));

  const first = await w.tick();
  assert.equal(us.asked.length, 3, "the US office was asked again after it said too many");
  const tried = Array.from({ length: 10 }, (_, i) => US(i)).filter((n) => filing(root, "US", n).attempts !== before[n]);
  assert.equal(tried.length, 3, "three US attempts are recorded: two read and one throttled");
  const untouched = Array.from({ length: 10 }, (_, i) => US(i)).filter((n) => filing(root, "US", n).attempts === before[n]);
  assert.equal(untouched.length, 7);
  for (const n of untouched) assert.ok(isDue(filing(root, "US", n), c.now()), "a filing the pass did not read stays due");
  assert.equal(first.held, 7);
  for (let i = 0; i < 4; i++) assert.equal(filing(root, "EU", EU(i)).lastGood.status.code, "REGISTERED");
  assert.equal(first.recorded, 7, "three US and four EU records");

  // A minute later, inside the office's Retry-After of 120 seconds: the US office is not asked, and nothing is recorded.
  c.t += 60_000;
  const second = await w.tick();
  assert.equal(us.asked.length, 3, "the US office was asked before its Retry-After");
  assert.equal(second.held, 7);
  for (const n of untouched) assert.equal(filing(root, "US", n).attempts, before[n], "an attempt was counted for a read never made");

  // After it, the pass resumes the US filings: the seven left due and the throttled one, now due again.
  c.t += 70_000;
  const third = await w.tick();
  assert.equal(us.asked.length, 11);
  assert.equal(third.held, 0);
});

test("a throttle with no Retry-After ends the office's part of that pass only", async () => {
  const root = await watched({ us: 4 });
  const c = clock();
  const us = usSource(c, (i) => (i === 1 ? { httpStatus: 429, body: "", retryAfter: null } : null));
  const w = checks(root, c, () => us);
  assert.equal((await w.tick()).held, 3);
  c.t += 5 * 60_000;
  await w.tick();
  assert.equal(us.asked.length, 4, "the next pass reads the three it left");
  assert.equal(retryAfterUntil("Wed, 16 Dec 2026 10:00:00 GMT", new Date("2026-12-16T09:58:00Z")), Date.parse("2026-12-16T10:00:00Z"));
  assert.equal(retryAfterUntil("soon", new Date(START)), null);
});

// ── THE EU TOKEN ───────────────────────────────────────────────────────────────────────────────────────────────

const answer = (status, body) => ({ status, text: async () => JSON.stringify(body), headers: { get: () => null } });
const RECORD = (number) => ({ applicationNumber: number, status: "REGISTERED", statusDate: "2026-11-01", applicants: [], goodsAndServices: [] });
/** A stand-in transport: the token endpoint answers from `tokens`, each record request from `records`; every request kept. */
function euTransport({ tokens = [], records = [] } = {}) {
  const seen = [];
  const send = async (url, init = {}) => {
    const isToken = String(url).includes("accessToken");
    seen.push({ token: isToken, auth: init.headers?.Authorization ?? null });
    const next = (isToken ? tokens : records).shift();
    if (next instanceof Error) throw next;
    if (next) return next;
    if (isToken) throw new Error("the stand-in ran out of token answers");
    const number = decodeURIComponent(String(url).split("/").pop());
    return answer(200, RECORD(number));
  };
  return { send, seen };
}

test("a pass over three due EU filings fetches one token and three records, and logs four EU requests", async () => {
  const root = await watched({ eu: 3 });
  const c = clock();
  const t = euTransport({ tokens: [answer(200, { access_token: "first", expires_in: 7200 }), answer(200, { access_token: "second", expires_in: 7200 })] });
  const logged = [];
  const w = checks(root, c, () => euipoWatchSource(PROD, { send: t.send, now: () => c.t }), { log: (x) => logged.push(x) });
  const done = await w.tick();
  assert.equal(done.read, 3);
  assert.deepEqual(t.seen.map((s) => s.token), [true, false, false, false]);
  assert.deepEqual(done.requests, { euipo: 4 });
  const line = JSON.stringify(logged.find((x) => x.watch === "pass"));
  assert.match(line, /"requests":\{"euipo":4\}/);
  for (const secret of ["invented-secret", "invented-client", "first"]) assert.ok(!line.includes(secret), "the pass log carries a credential or a token");

  // An hour later the token is still inside its two hours, so the next pass, with a source made afresh, reuses it.
  c.t += HOUR_MS;
  await w.tick();
  assert.deepEqual(t.seen.slice(4).map((s) => s.token), [false, false, false]);
  assert.ok(t.seen.slice(4).every((s) => s.auth === "Bearer first"));
});

test("a 401 on the second record brings one new token and one retry; a token past its stated expiry is replaced", async () => {
  const root = await watched({ eu: 3 });
  const c = clock();
  const t = euTransport({ tokens: [answer(200, { access_token: "first", expires_in: 120 }), answer(200, { access_token: "second", expires_in: 120 }),
    answer(200, { access_token: "third", expires_in: 120 })], records: [null, answer(401, {})] });
  const w = checks(root, c, () => euipoWatchSource(PROD, { send: t.send, now: () => c.t }));
  const done = await w.tick();
  assert.equal(done.recorded, 3);
  assert.deepEqual(t.seen.map((s) => (s.token ? "token" : s.auth)), ["token", "Bearer first", "Bearer first", "token", "Bearer second", "Bearer second"]);
  assert.deepEqual(done.requests, { euipo: 6 });

  // Two minutes on, less the minute's margin, the token has expired: the next read fetches a new one first.
  c.t += HOUR_MS;
  await w.tick();
  assert.deepEqual(t.seen.slice(6, 8).map((s) => (s.token ? "token" : s.auth)), ["token", "Bearer third"]);
});

test("a rejected token is denied; a token request that failed for a moment is temporary, and the next read asks again", async () => {
  const at = () => new Date(START);
  const read = (t, number = "99999952") => readFiling({ office: "EU", number }, { source: euipoWatchSource(PROD, { send: t.send, now: () => START }), now: at });
  const rejected = euTransport({ tokens: [answer(400, { error: "invalid_client" }), answer(200, { access_token: "later", expires_in: 7200 })] });
  assert.equal((await read(rejected)).kind, "denied");
  assert.equal((await read(rejected)).ok, true, "a rejection is not kept: the next read asks for a token again");
  const failing = euTransport({ tokens: [answer(503, {}), Object.assign(new Error("timed out"), { name: "TimeoutError" })] });
  const server = await read(failing);
  assert.deepEqual([server.kind, server.cause], ["temporary", "server"]);
  const timeout = await read(failing);
  assert.deepEqual([timeout.kind, timeout.cause], ["temporary", "timeout"]);
  const throttled = await read(euTransport({ tokens: [answer(429, {})] }));
  assert.deepEqual([throttled.kind, throttled.cause], ["temporary", "throttled"], "a throttled token request is a throttle, not a rejected key");
});

test("one token per credential: two sources for the same credential share it, another credential gets its own", async () => {
  const t = euTransport({ tokens: [answer(200, { access_token: "for-one", expires_in: 7200 }), answer(200, { access_token: "for-other", expires_in: 7200 })] });
  const read = (cfg) => readFiling({ office: "EU", number: "99999952" }, { source: euipoWatchSource(cfg, { send: t.send, now: () => START }), now: () => new Date(START) });
  await read(PROD);
  await read(PROD);   // a find made afresh in the same process: no second token
  await read({ ...PROD, clientId: "another-invented-client" });
  assert.deepEqual(t.seen.map((s) => (s.token ? "token" : s.auth)), ["token", "Bearer for-one", "Bearer for-one", "token", "Bearer for-other"]);
});

test("a token the office withdrew is not used again, even when fetching its replacement failed for a moment", async () => {
  const t = euTransport({ tokens: [answer(200, { access_token: "withdrawn", expires_in: 7200 }), answer(503, {}), answer(200, { access_token: "fresh", expires_in: 7200 })],
    records: [answer(401, {})] });
  const read = () => readFiling({ office: "EU", number: "99999952" }, { source: euipoWatchSource(PROD, { send: t.send, now: () => START }), now: () => new Date(START) });
  assert.equal((await read()).kind, "temporary", "the replacement token could not be fetched");
  assert.equal((await read()).ok, true);
  assert.deepEqual(t.seen.map((s) => (s.token ? "token" : s.auth)), ["token", "Bearer withdrawn", "token", "token", "Bearer fresh"]);
});

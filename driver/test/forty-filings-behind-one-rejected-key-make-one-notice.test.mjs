// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — forty invented filings read by the background checks on a stand-in source and a stepped clock
//
// FORTY FILINGS BEHIND ONE REJECTED KEY MAKE ONE INTERRUPTION NOTICE, AND ONE RECOVERY NOTICE.
//
// Each filing comes due on its own hourly clock, so a rejected key interrupts them over many passes, and the clock
// moves on between one filing's check and the next even inside one pass. The person still gets one interruption
// notice naming all forty, and one recovery notice when the key works again; never forty of each. Driven through
// the background checks exactly as the worker runs them, with a clock that advances on every read.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch } from "../watch/watches.mjs";
import { startWatchChecks, PASS_EVERY_MS, companyNamesFrom, openWatchFrom } from "../watch/schedule.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const START = Date.parse("2026-12-15T09:00:00Z");
const ANNA = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
const grantsForAnna = () => ({
  tenants: { example: { accounts: [ANNA.account], users: { [ANNA.email]: [ANNA.account] } } },
  people: { [ANNA.email]: { run: true } },
});
const numberOf = (i) => `0999999${String(i).padStart(2, "0")}`;

async function fortyWatched() {
  const root = mkdtempSync(join(tmpdir(), "watch-forty-"));
  MADE.push(root);
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: "2026-12-15T00:00:00Z" }));
  for (let i = 0; i < 40; i++) {
    const at = new Date(START + i * 90_000);   // started a minute and a half apart, so each comes due at its own time
    await startWatch(root, ANNA, { now: at, intervalMs: HOUR_MS, read: { ok: true, office: "EU", applicationNumber: numberOf(i), kind: "application",
      mark: `Example ${i}`, owners: [], classes: [], status: { text: "REGISTERED", code: "REGISTERED", date: "2026-11-01" }, statusKey: "REGISTERED",
      source: "euipo", readAt: at.toISOString(), officeRecord: null, history: null, limitations: [] } });
  }
  return root;
}

test("one rejected key behind forty filings: one interruption notice, then one recovery notice, each naming all forty", async () => {
  const root = await fortyWatched();
  let t = START + 90 * 60_000;
  const now = () => new Date(t++);   // a real clock moves between one filing's check and the next
  let rejected = true;
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async (n) => (rejected ? { httpStatus: 401, body: null }
      : { httpStatus: 200, body: [{ office: "EU", applicationNumber: n.number ?? n, kind: "application", statusCode: "REGISTERED", statusText: "REGISTERED", statusDate: "2026-11-01" }] }) };
  const sent = [];
  const s = startWatchChecks({ root, now, sourceFor: () => source, loadGrants: grantsForAnna, setTimer: () => ({}), clearTimer: () => {}, sleep: async () => {},
    outboxHas: () => true,
    handOff: (name, packet) => { sent.push(packet); return `/outbox/${name}.pending`; } });
  const passes = async (n) => { for (let k = 0; k < n; k++) { assert.equal((await s.tick()).stopped, 0); t += PASS_EVERY_MS; } };

  await passes(18);   // ninety minutes: every filing has come due at least once with the key rejected
  const interrupted = sent.filter((p) => p.kind === "watch-checks-interrupted");
  assert.equal(interrupted.length, 1, "one interruption notice");
  assert.deepEqual(interrupted[0].filings.map((f) => f.applicationNumber).sort(), Array.from({ length: 40 }, (_, i) => numberOf(i)));
  assert.deepEqual([interrupted[0].account, interrupted[0].agent], ["example-studio", "example-assistant"]);

  rejected = false;
  await passes(18);
  const resumed = sent.filter((p) => p.kind === "watch-checks-resumed");
  assert.equal(resumed.length, 1, "one recovery notice");
  assert.deepEqual(resumed[0].filings.map((f) => f.applicationNumber).sort(), Array.from({ length: 40 }, (_, i) => numberOf(i)));
  assert.deepEqual(sent.map((p) => p.recipient.email), [ANNA.email, ANNA.email], "both go to the authorised follower, only once each");
});

test("an interruption notice is held until the rest of that person's filings on the source have been tried", async () => {
  const root = await fortyWatched();
  let t = START + 90 * 60_000;
  const now = () => new Date(t++);
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b, fetchOne: async () => ({ httpStatus: 401, body: null }) };
  const sent = [];
  const s = startWatchChecks({ root, now, sourceFor: () => source, loadGrants: grantsForAnna, setTimer: () => ({}), clearTimer: () => {}, sleep: async () => {},
    outboxHas: () => true,
    handOff: (name, packet) => { sent.push(packet); return `/outbox/${name}.pending`; } });
  const first = await s.tick();
  assert.equal(first.stopped, 0);
  assert.ok(first.read > 0 && first.read < 40);
  assert.equal(first.events.filter((e) => e.kind === "interrupted").length, first.read);
  assert.equal(sent.length, 0, "the first pass found some filings refused, and others not yet due: nothing is sent yet");
  t = START + 2 * HOUR_MS;
  const rest = await s.tick();
  assert.equal(first.read + rest.read, 40);
  assert.equal(rest.notices.handedOver, 1, "the same group is released once the remaining filings are tried");
  assert.deepEqual(sent.map((p) => [p.kind, p.recipient.email, p.filings.length]), [["watch-checks-interrupted", ANNA.email, 40]]);
});

test("a scheduled pass names the company as people know it and links the watch, never by its key", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-names-"));
  MADE.push(root);
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: "2026-12-15T00:00:00Z" }));
  const at = new Date(START);
  const read = (status) => ({ ok: true, office: "EU", applicationNumber: "099999952", kind: "application", mark: "Kivolune", owners: [], classes: [],
    status: { text: status, code: status, date: "2026-11-01" }, statusKey: status, source: "euipo", readAt: at.toISOString(), officeRecord: null, history: null, limitations: [] });
  const homes = [{ account: "example-studio", organisation: null }, { account: "generic", organisation: "example" }];
  for (const home of homes) await startWatch(root, { ...ANNA, ...home }, { now: at, intervalMs: HOUR_MS, read: read("APPLICATION_PUBLISHED") });
  let t = START + 2 * HOUR_MS;
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: "099999952", kind: "application", mark: "Kivolune", statusCode: "REGISTERED", statusText: "REGISTERED", statusDate: "2026-12-14" }] }) };
  const sent = [];
  const names = (grants) => companyNamesFrom({ profiles: new Map([["example-studio", { name: "Example Studio" }]]), grants });
  // Anna holds the organisation, so its Generic, and Example Studio inside it; the pass checks her access on this list.
  const loadGrants = () => ({ tenants: { example: { name: "Example Organisation", accounts: ["example-studio"], users: { "anna@example.invalid": "*" } } },
    people: { "anna@example.invalid": { run: true } } });
  const s = startWatchChecks({ root, now: () => new Date(t++), sourceFor: () => source, loadGrants, setTimer: () => ({}), clearTimer: () => {}, sleep: async () => {},
    names, openWatch: openWatchFrom("https://portal.example.invalid/"), handOff: (name, packet) => { sent.push(packet); return name; } });
  await s.tick();
  assert.deepEqual(sent.map((p) => p.line.split(" · ")[0]).sort(), ["Example Organisation", "Example Studio"]);
  for (const p of sent) assert.match(p.links.openWatch, /^https:\/\/portal\.example\.invalid\/portal\/watch\/[0-9a-f]{24}$/);
  assert.equal(openWatchFrom("")({ id: "a" }), null, "no public address, no link");
});

test("left to its defaults, a pass names an organisation from the guest list it read for access", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-names-default-"));
  MADE.push(root);
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: "2026-12-15T00:00:00Z" }));
  const at = new Date(START);
  await startWatch(root, { ...ANNA, account: "generic", organisation: "example" }, { now: at, intervalMs: HOUR_MS, read: { ok: true, office: "EU",
    applicationNumber: "099999952", kind: "application", mark: "Kivolune", owners: [], classes: [], source: "euipo", readAt: at.toISOString(),
    status: { text: "APPLICATION_PUBLISHED", code: "APPLICATION_PUBLISHED", date: "2026-11-01" }, statusKey: "APPLICATION_PUBLISHED", officeRecord: null, history: null, limitations: [] } });
  let t = START + 2 * HOUR_MS;
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: "099999952", kind: "application", mark: "Kivolune", statusCode: "REGISTERED", statusText: "REGISTERED", statusDate: "2026-12-14" }] }) };
  const sent = [];
  // Only the guest list is handed in, as the worker hands in nothing at all: names and links take their defaults.
  const grants = { tenants: { example: { name: "Example Organisation", accounts: [], users: { "anna@example.invalid": "*" } } }, people: { "anna@example.invalid": { run: true } } };
  const s = startWatchChecks({ root, now: () => new Date(t++), sourceFor: () => source, loadGrants: () => grants, setTimer: () => ({}), clearTimer: () => {}, sleep: async () => {},
    handOff: (name, packet) => { sent.push(packet); return name; } });
  await s.tick();
  assert.equal(sent.length, 1, JSON.stringify(sent.map((p) => p.kind)));
  assert.equal(sent[0].line.split(" · ")[0], "Example Organisation");
});

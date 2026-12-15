// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — watches and their shared filing record on a temporary disk, read through a stand-in source; no network
//
// A WATCHED FILING KEEPS EACH STATUS CHANGE ONCE, AND EACH PERSON SEES ONLY THEIR OWN WATCH.
//
// The same person adding a filing twice has one watch, and another person or company follows it independently. A
// start announces nothing. A change found by a check is saved with the watches it is owed to, in one write, and a
// restart neither loses it nor makes it twice. Two people on one filing cost one read. Interruptions are one notice
// per episode, recovery follows only an announced one, and a machine that was down records its gap. Stopping,
// resuming across the gap, losing access and marking one change read all hold for one person only. Every filing,
// person and company here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch, stopWatch, resumeWatch, markRead, viewOf, watchKey } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { afterCheck } from "../watch/filing-state.mjs";
import { load, filingFile, watchFile, filingFiles } from "../watch/store.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const store = () => { const d = mkdtempSync(join(tmpdir(), "watch-store-")); MADE.push(d); return d; };

const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
const NUMBER = "099999952";
const KEY = `EU:${NUMBER}`;
const ANNA = { account: "example-studio", organisation: null, email: "anna@example.invalid" };
const BEN = { account: "example-studio", organisation: null, email: "ben@example.invalid" };
const CARA = { account: "other-example", organisation: null, email: "cara@example.invalid" };

const STATUS = { A: ["APPLICATION_PUBLISHED", "2026-11-02"], B: ["OPPOSITION_PENDING", "2026-12-03"], C: ["REGISTERED", "2026-12-20"] };
/** A successful read of the invented filing at status `s`, made at hour `h`. */
const okRead = (s, h, number = NUMBER) => ({ ok: true, office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", owners: [], classes: [9],
  status: { text: STATUS[s][0], code: STATUS[s][0], date: STATUS[s][1] }, statusKey: STATUS[s][0], source: "euipo", readAt: at(h).toISOString(),
  officeRecord: { label: `EU ${number}`, href: `https://euipo.europa.eu/eSearch/#details/trademarks/${number}` }, history: null, limitations: ["latest-status-only"] });

/** A stand-in EU source whose next replies are `script` (a status letter, or an HTTP status for a failure). */
function source(script, number = NUMBER) {
  const s = { id: "euipo", office: "EU", available: true, reads: 0,
    async fetchOne() {
      s.reads += 1;
      const next = script.length > 1 ? script.shift() : script[0];
      if (typeof next === "number") return { httpStatus: next, body: null };
      return { httpStatus: 200, body: [{ office: "EU", applicationNumber: number, kind: "application", statusCode: STATUS[next][0], statusText: STATUS[next][0], statusDate: STATUS[next][1] }] };
    },
    recordsOf: (b) => (Array.isArray(b) ? b : null) };
  return s;
}
const pass = (root, src, h, mayFollow = () => true) => checkPass(root, { sourceFor: () => src, intervalFor: () => HOUR_MS, mayFollow, now: () => at(h) });
const start = (root, who, s, h, preview) => startWatch(root, who, { read: okRead(s, h), preview, now: at(h), intervalMs: HOUR_MS });
const watchOf = (root, who) => load(watchFile(root, { ...who, id: watchKey(who, { office: "EU", number: NUMBER }).id }));
const filing = (root) => load(filingFile(root, KEY));
const view = (root, who) => viewOf(filing(root), watchOf(root, who));
const changes = (v) => v.events.filter((e) => e.kind === "change").map((e) => `${e.from.key}>${e.to.key}`);

test("the same person adding a filing twice has one watch; another person and another company follow it apart", async () => {
  const root = store();
  assert.ok((await start(root, ANNA, "A", 0)).started);
  assert.ok((await start(root, { ...ANNA, email: " Anna@Example.invalid" }, "A", 0)).existing, "the same person, however the address is typed");
  assert.ok((await start(root, BEN, "A", 0)).started);
  assert.ok((await start(root, CARA, "A", 0)).started);
  assert.equal(Object.keys(filing(root).followers).length, 3);
  assert.equal(filingFiles(root).length, 1, "one shared record for the filing");
  assert.equal(readdirSync(join(root, "watching", "watches")).length, 2, "each company's watches are kept apart");
  for (const who of [ANNA, BEN, CARA]) assert.deepEqual([view(root, who).events, view(root, who).unread], [[], []], "a start announces nothing");
});

test("a record that changed between preview and confirmation is shown, and nothing is saved", async () => {
  const root = store();
  const r = await startWatch(root, ANNA, { preview: okRead("A", 0), read: okRead("B", 0), now: at(0), intervalMs: HOUR_MS });
  assert.equal(r.changed.statusKey, "OPPOSITION_PENDING");
  assert.equal(existsSync(join(root, "watching")), false);
});

test("a change is saved once, owed to everyone following, and two people cost one read", async () => {
  const root = store();
  await start(root, ANNA, "A", 0); await start(root, BEN, "A", 0);
  const src = source(["B"]);
  const p = await pass(root, src, 1);
  assert.deepEqual([src.reads, p.recorded], [1, 1], "one read for two followers");
  assert.deepEqual([changes(view(root, ANNA)), changes(view(root, BEN))], [["APPLICATION_PUBLISHED>OPPOSITION_PENDING"], ["APPLICATION_PUBLISHED>OPPOSITION_PENDING"]]);
  assert.equal((await pass(root, src, 1.5)).read, 0, "not due again inside its interval");
  await pass(root, src, 2);
  assert.equal(changes(view(root, ANNA)).length, 1, "the same status again is no second change");
});

test("a restart neither loses a change nor makes it twice", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  // The process dies after reading B and before writing: nothing was recorded, so the next pass finds B once.
  afterCheck(filing(root), okRead("B", 1), { now: at(1), intervalMs: HOUR_MS });
  await pass(root, source(["B"]), 1);
  // It dies after writing: the saved read is the one the next pass compares with.
  await pass(root, source(["B"]), 2);
  assert.deepEqual(changes(view(root, ANNA)), ["APPLICATION_PUBLISHED>OPPOSITION_PENDING"]);
});

test("a person who confirmed the filing already at the new status is not told of it as news", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  await start(root, BEN, "B", 0.5);
  assert.deepEqual([changes(view(root, ANNA)), changes(view(root, BEN))], [["APPLICATION_PUBLISHED>OPPOSITION_PENDING"], []]);
  await pass(root, source(["B"]), 2);
  assert.deepEqual(changes(view(root, BEN)), []);
});

test("reading an older change leaves the newer one unread, for that person only", async () => {
  const root = store();
  await start(root, ANNA, "A", 0); await start(root, BEN, "A", 0);
  await pass(root, source(["B"]), 1); await pass(root, source(["C"]), 2);
  const [first, second] = view(root, ANNA).unread;
  assert.deepEqual((await markRead(root, watchOf(root, ANNA), first)), { marked: true });
  assert.deepEqual(view(root, ANNA).unread, [second]);
  assert.deepEqual(view(root, BEN).unread, [first, second], "another person's marker is untouched");
});

test("stopping one watch leaves the other running; resuming compares across the gap, for the resumer alone", async () => {
  const root = store();
  await start(root, ANNA, "A", 0); await start(root, BEN, "A", 0);
  await stopWatch(root, watchOf(root, ANNA), { now: at(0.5) });
  await pass(root, source(["B"]), 1);
  assert.deepEqual([changes(view(root, ANNA)), changes(view(root, BEN))], [[], ["APPLICATION_PUBLISHED>OPPOSITION_PENDING"]]);
  assert.equal(view(root, ANNA).state, "stopped");
  const r = await resumeWatch(root, watchOf(root, ANNA), { now: at(3) });
  assert.equal(r.newEvents.length, 1);
  assert.deepEqual(changes(view(root, ANNA)), ["APPLICATION_PUBLISHED>OPPOSITION_PENDING"]);
  assert.deepEqual(filing(root).events.at(-1).owedTo, [watchOf(root, ANNA).id], "the gap's change is owed to the resumer alone");
});

test("a person who lost access is stopped, owed nothing more, and keeps their history", async () => {
  const root = store();
  await start(root, ANNA, "A", 0); await start(root, BEN, "A", 0);
  await pass(root, source(["B"]), 1);
  const p = await pass(root, source(["C"]), 2, (w) => w.email !== ANNA.email);
  assert.equal(p.stopped, 1);
  assert.deepEqual([view(root, ANNA).state, watchOf(root, ANNA).stopReason], ["stopped", "access-lost"]);
  assert.deepEqual(changes(view(root, ANNA)), ["APPLICATION_PUBLISHED>OPPOSITION_PENDING"], "history kept, the later change not owed");
  assert.equal(changes(view(root, BEN)).length, 2);
});

test("an interruption is one notice per episode, and recovery follows only an announced one", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  for (let h = 1; h <= 26; h++) await pass(root, source([503]), h);
  const kinds = () => view(root, ANNA).events.map((e) => e.kind);
  assert.deepEqual(kinds(), ["interrupted"], "one notice, however many hourly attempts failed");
  assert.equal(view(root, ANNA).interrupted, true);
  assert.equal(view(root, ANNA).lastSuccessfulCheck, at(0).toISOString(), "the last valid read stays visible");
  await pass(root, source(["B"]), 27);
  assert.deepEqual(kinds(), ["interrupted", "change", "recovered"], "the missed change and one recovery notice");
  assert.equal(view(root, ANNA).interrupted, false);
});

test("a rejected key interrupts at once", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  await pass(root, source([401]), 1);
  assert.deepEqual(view(root, ANNA).events.map((e) => [e.kind, e.reason]), [["interrupted", "key-rejected"]]);
});

test("a machine that was down reads first, then records its gap, with no interruption to announce", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  await pass(root, source(["A"]), 72);
  assert.deepEqual(view(root, ANNA).events.map((e) => e.kind), ["gap"]);
  assert.deepEqual(view(root, ANNA).unread, [], "a gap owes no notice");
});

test("one unreadable filing record is reported and the others are still checked", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  writeFileSync(join(root, "watching", "filings", "0000000000000000000000000000dead.json"), "{ torn");
  const p = await pass(root, source(["B"]), 1);
  assert.equal(p.couldNotLook.length, 1);
  assert.deepEqual(changes(view(root, ANNA)), ["APPLICATION_PUBLISHED>OPPOSITION_PENDING"]);
});

test("an older reply never rolls the status back, and a source whose codes cannot be compared announces nothing", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  await pass(root, source(["C"]), 1);
  await pass(root, source(["A"]), 2);
  assert.deepEqual(changes(view(root, ANNA)), ["APPLICATION_PUBLISHED>REGISTERED"]);
  assert.equal(view(root, ANNA).status.code, "REGISTERED", "the older reply did not replace the kept status");
  const f = filing(root);
  const { filing: next, newEvents } = afterCheck(f, { ...okRead("B", 3), source: "another-source" }, { now: at(3), intervalMs: HOUR_MS });
  assert.deepEqual(newEvents.map((e) => [e.kind, e.owedTo.length]), [["source-changed", 0]]);
  assert.equal(next.lastGood.source, "another-source");
});

test("a change is owed only to a follower whose last-known status is not already the new one", () => {
  const f = { version: 1, office: "EU", number: NUMBER, source: "euipo", createdAt: at(0).toISOString(), lastGood: { ...okRead("A", 0) },
    lastAttempt: { at: at(0).toISOString(), kind: "ok" }, nextAttemptAt: at(1).toISOString(), attempts: 1, interruption: null, seq: 0, events: [],
    followers: { w1: { knownKey: "APPLICATION_PUBLISHED" }, w2: { knownKey: "OPPOSITION_PENDING" } } };
  const { filing: next, newEvents } = afterCheck(f, okRead("B", 1), { now: at(1), intervalMs: HOUR_MS });
  assert.deepEqual(newEvents.map((e) => e.owedTo), [["w1"]]);
  assert.deepEqual([next.followers.w1.knownKey, next.followers.w2.knownKey], ["OPPOSITION_PENDING", "OPPOSITION_PENDING"]);
});

test("an access answer of could-not-look stops nobody", async () => {
  const root = store();
  await start(root, ANNA, "A", 0);
  const p = await pass(root, source(["B"]), 1, () => null);
  assert.equal(p.stopped, 0);
  assert.equal(view(root, ANNA).state, "active");
});

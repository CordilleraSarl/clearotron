// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — one office read of one filing against invented replies; no network
//
// A WATCH READ IS THE FILING ASKED FOR, MATCHED BY OFFICE, NUMBER AND KIND, OR A REFUSAL THAT SAYS WHICH.
//
// Every alert rests on this read. These arms play invented replies through a stand-in source: leading zeros, two
// matches, the wrong office, the wrong number, a missing status, an undated status, a refused key, throttling, a
// timeout, and a batch with a row omitted, a row duplicated and the order changed. A record is never chosen by its
// mark, and the time of the read never stands in for the office's date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFiling, matchReply, classifyReply, sentenceCase, READ_REFUSALS } from "../watch/office-read.mjs";
import { normaliseApplicationNumber } from "../watch/application-number.mjs";

const AT = new Date("2026-12-15T09:00:00Z");
const rec = (over = {}) => ({
  office: "EU", applicationNumber: "099999952", kind: "application", mark: "Vellunox", owners: ["Example Studio"], classes: [9, 42],
  statusCode: "APPLICATION_PUBLISHED", statusText: "APPLICATION_PUBLISHED", statusDate: "2026-11-02", history: null, ...over,
});
/** A stand-in source whose one reply is `reply`, counting the requests it is asked to make. */
function source(reply, { office = "EU", available = true } = {}) {
  const s = { id: "stand-in", office, available, unavailableReason: available ? null : "not-proved", calls: 0,
    async fetchOne() { s.calls++; return typeof reply === "function" ? reply() : reply; },
    recordsOf: (body) => (Array.isArray(body) ? body : null) };
  return s;
}
const ok200 = (records) => ({ httpStatus: 200, body: records, parseError: null });
const read = (number, src, office = "EU") => readFiling({ office, number }, { source: src, now: () => AT });

test("the filing asked for is read with its office's own status, link and read time", async () => {
  const r = await read("99999952", source(ok200([rec()])));
  assert.equal(r.ok, true);
  assert.equal(r.applicationNumber, "099999952", "the office's leading zero is kept");
  assert.deepEqual(r.status, { text: "Application published", code: "APPLICATION_PUBLISHED", date: "2026-11-02" });
  assert.equal(r.statusKey, "APPLICATION_PUBLISHED");
  assert.equal(r.readAt, AT.toISOString());
  assert.equal(r.officeRecord.href, "https://euipo.europa.eu/eSearch/#details/trademarks/099999952");
  assert.deepEqual(r.limitations, ["latest-status-only"]);
  assert.deepEqual([r.mark, r.owners, r.classes], ["Vellunox", ["Example Studio"], [9, 42]]);
});

test("an undated status stays undated: the read time never stands in for the office's date", async () => {
  const r = await read("099999952", source(ok200([rec({ statusDate: null })])));
  assert.equal(r.status.date, null);
  assert.ok(r.limitations.includes("status-date-unknown"));
  assert.notEqual(r.status.date, r.readAt.slice(0, 10));
});

test("a record without a status is no read", async () => {
  const r = await read("099999952", source(ok200([rec({ statusCode: null, statusText: null })])));
  assert.deepEqual([r.ok, r.kind, r.cause], [false, "incomplete", "no-status"]);
});

test("two differing records for one filing are ambiguous; two copies of one record are one", async () => {
  assert.equal((await read("099999952", source(ok200([rec(), rec({ statusCode: "REGISTERED", statusText: "REGISTERED" })])))).kind, "ambiguous");
  assert.equal((await read("099999952", source(ok200([rec(), rec()])))).ok, true);
});

test("the wrong office, the wrong number or the wrong kind is a mismatch, whatever the mark says", async () => {
  assert.equal((await read("099999952", source(ok200([rec({ office: "US" })])))).kind, "mismatch");
  assert.equal((await read("099999952", source(ok200([rec({ applicationNumber: "099999971" })])))).kind, "mismatch");
  assert.equal((await read("099999952", source(ok200([rec({ kind: "international-registration" })])))).kind, "mismatch");
  // Same mark, same owner, another number: never chosen by name.
  assert.equal((await read("099999952", source(ok200([rec({ applicationNumber: "099999988" })])))).kind, "mismatch");
});

test("a record without its number makes the read incomplete, not a mismatch", async () => {
  assert.deepEqual(Object.values(await read("099999952", source(ok200([rec({ applicationNumber: null })])))).slice(0, 2), [false, "incomplete"]);
});

test("each kind of failed answer is named, and none is a read", async () => {
  const cases = [
    [{ httpStatus: 404, body: null }, "incomplete"],
    [{ httpStatus: 401, body: null }, "denied"],
    [{ httpStatus: 403, body: null }, "denied"],
    [{ httpStatus: 429, body: null, retryAfter: "120" }, "temporary"],
    [{ httpStatus: 503, body: null }, "temporary"],
    [{ transport: "timeout" }, "temporary"],
    [{ httpStatus: 200, body: null, parseError: "Unexpected end of JSON input" }, "incomplete"],
    [{ httpStatus: 200, body: { title: "not a record" } }, "incomplete"],
    [{ httpStatus: 302, body: null }, "incomplete"],
    [ok200([]), "absent"],
  ];
  for (const [reply, kind] of cases) {
    const r = await read("099999952", source(reply));
    assert.deepEqual([r.ok, r.kind], [false, kind], JSON.stringify(reply));
    assert.ok(READ_REFUSALS.includes(r.kind));
  }
  assert.equal(classifyReply({ httpStatus: 429, retryAfter: "120" }).retryAfter, "120", "a throttle keeps the source's wait");
  assert.equal((await read("099999952", source(() => { throw new Error("socket hang up"); }))).kind, "temporary");
});

test("a bad number, an office no source reads and an unproved source refuse before any request", async () => {
  const s = source(ok200([rec()]));
  assert.deepEqual([(await read("W09999990", s)).kind, (await read("W09999990", s)).reason], ["invalid-number", "international-registration"]);
  assert.equal((await readFiling({ office: "GB", number: "9999991" }, { source: s })).kind, "unsupported-office");
  assert.equal((await read("00000031", s, "US")).kind, "unsupported-office", "an EU source never reads a US filing");
  const idle = source(ok200([rec()]), { available: false });
  assert.deepEqual([(await read("099999952", idle)).kind, (await read("099999952", idle)).reason], ["unavailable-source", "not-proved"]);
  assert.equal(s.calls + idle.calls, 0, "no request was made");
});

test("a batch is matched by identity: a row omitted, a row duplicated and the order changed", () => {
  const q = ["099999952", "099999971", "099999988"].map((n) => normaliseApplicationNumber("EU", n));
  const reply = [rec({ applicationNumber: "099999988", statusCode: "REGISTERED", statusText: "REGISTERED" }),
    rec({ applicationNumber: "099999952" }), rec({ applicationNumber: "099999952" }), rec({ applicationNumber: "099999000" })];
  const m = matchReply(q, reply);
  assert.equal(m.get("EU:099999952").ok, true, "a duplicated identical row is one record");
  assert.equal(m.get("EU:099999971").kind, "mismatch", "an omitted row advances nothing");
  assert.equal(m.get("EU:099999988").record.statusCode, "REGISTERED", "a reordered row still reaches its own filing");
  assert.equal(m.size, 3, "a record nobody asked for is ignored");
});

test("the office's wording is shown in sentence case and never made up", () => {
  assert.equal(sentenceCase("START_OF_OPPOSITION_PERIOD"), "Start of opposition period");
  assert.equal(sentenceCase("REGISTERED"), "Registered");
  assert.equal(sentenceCase("a statement of use has been filed and is under examination."), "A statement of use has been filed and is under examination.");
  assert.equal(sentenceCase(""), null);
  assert.equal(sentenceCase(null), null);
});

test("a 404 is an absent filing only where the source shows its office said so; a bare 404 proves nothing", async () => {
  const gateway = { httpStatus: 404, body: null, parseError: "not json" };   // a gateway's plain-text 404, read as no body
  const bare = await read("099999952", source(gateway));
  assert.deepEqual([bare.ok, bare.kind, bare.cause], [false, "incomplete", "unconfirmed-not-found"]);
  const said = source({ httpStatus: 404, body: { status: 404, type: "not-found" }, parseError: null });
  said.provesAbsence = (r) => r.body?.type === "not-found";
  assert.equal((await read("099999952", said)).kind, "absent");
  said.provesAbsence = () => false;
  assert.equal((await read("099999952", said)).kind, "incomplete", "the source's own test decides, not the status code");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented filings, office replies, and people on a temporary disk. No network.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { usptoTsdrWatchSource } from "../watch/sources/uspto-tsdr.mjs";
import { documentPartsOf } from "../watch/sources/uspto-tsdr-documents.mjs";
import { checkPass } from "../watch/checker.mjs";
import { watchSourceFor } from "../watch/sources.mjs";
import { withholding } from "../watch/schedule.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { HOUR_MS } from "../watch/health.mjs";
import { boardTransportFor, pacer } from "../watch/limits.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { viewOf } from "../watch/watches.mjs";
import { previewFor, startFor, markWatchRead, watchDetail } from "../watch/service.mjs";

const ids = Array.from({ length: 11 }, (_, i) => String(99999780 + i));
const [a, b, c, d, e] = ids;
const first = { account: "example-one", email: "one@example.invalid" };
const second = { account: "example-two", email: "two@example.invalid" };
const at = (hours) => new Date(Date.parse("2026-03-10T00:00:00Z") + hours * HOUR_MS);
const request = (number) => ({ office: "US", number, kind: "application" });
const filing = (root, number) => load(filingFile(root, `US:${number}`));
function store(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-groups-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

const row = (n, fields = {}) => ({ status: { serialNumber: Number(n), status: 952, statusDate: "2026-03-10T00:00:00Z",
  extStatusDesc: "SECOND STATUS", ...fields } });
const response = (body, status = 200) => ({ status, text: async () => typeof body === "string" ? body : JSON.stringify(body) });
const multi = (trademarks, missedElements) => response({ transactionList: [{ trademarks }], missedElements });
const single = (number, code = 952) => response(`<Trademark>
  <ApplicationNumber><ApplicationNumberText>${number}</ApplicationNumberText></ApplicationNumber>
  <MarkVerbalElementText>Figment ${number}</MarkVerbalElementText>
  <ApplicantBag><Applicant><CommentText>Original applicant</CommentText><EntityName>Invented ${number}</EntityName></Applicant></ApplicantBag>
  <GoodsServicesClassification><ClassificationKindCode>Nice</ClassificationKindCode><ClassNumber>9</ClassNumber></GoodsServicesClassification>
  <MarkCurrentStatusCode>${code}</MarkCurrentStatusCode><MarkCurrentStatusDate>2026-03-10</MarkCurrentStatusDate>
  <MarkCurrentStatusExternalDescriptionText>${code === 951 ? "FIRST" : "SECOND"} STATUS</MarkCurrentStatusExternalDescriptionText>
</Trademark>`);
function office(reply, batch = true) {
  const calls = [];
  const send = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const numbers = searchParams.get("ids")?.split(",") ?? [pathname.match(/sn(\d+)/)?.[1]];
    calls.push({ url, init, numbers });
    return reply(numbers);
  };
  return { calls, source: usptoTsdrWatchSource({ key: "fake" }, { send, batch }) };
}

async function start(root, number, who = first, hour = 0) {
  const { calls, source } = office(() => single(number, 951));
  const deps = { sourceFor: () => source, now: () => at(hour) };
  const { read } = await previewFor(root, who, request(number), deps);
  const { started } = await startFor(root, who, { ...request(number), preview: read }, deps);
  assert.deepEqual(calls.map((x) => x.url), Array(2).fill(`https://tsdrapi.uspto.gov/ts/cd/casestatus/sn${number}/info.xml`));
  return started;
}
const pass = (root, source, hour = 1, options = {}) => checkPass(root, {
  sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(hour), ...options,
});

test("five statuses match individual checks with one request, including a filing shared by two companies", async (t) => {
  const grouped = store(t), separate = store(t);
  const due = ids.slice(0, 5);
  for (const root of [grouped, separate]) {
    for (const number of due) await start(root, number);
    await start(root, a, second);
    await start(root, ids[5], first, 0.5);
  }
  const status = (n) => 952 + due.indexOf(n);
  const { source, calls } = office((numbers) => multi(numbers.toReversed().map((n) => row(n, { status: status(n) }))));
  const singles = office(([n]) => single(n, status(n)), false);
  assert.equal(usptoTsdrWatchSource().batch, undefined);
  assert.equal((await pass(grouped, source, 0.9)).read, 0);
  const together = await pass(grouped, source);
  const apart = await pass(separate, singles.source);
  assert.deepEqual([together.read, together.recorded, together.requests, apart.requests], [5, 5, { "uspto-tsdr": 1 }, { "uspto-tsdr": 5 }]);
  assert.deepEqual(together.events, apart.events);
  assert.equal(calls.length, 1);
  const [{ url, numbers, init }] = calls;
  assert.deepEqual(numbers.toSorted(), due);
  assert.equal(url, `https://tsdrapi.uspto.gov/ts/cd/caseMultiStatus/sn?ids=${numbers.join(",")}`);
  assert.deepEqual(init.headers, { "USPTO-API-KEY": "fake", Accept: "application/json" });
  assert.equal(init.redirect, "manual");
  for (const number of due) {
    const { lastGood, ...other } = filing(grouped, number);
    const { lastGood: full, ...fullOther } = filing(separate, number);
    assert.deepEqual(other, fullOther);
    assert.deepEqual(lastGood, { ...full, detailsReadAt: at(0).toISOString() });
  }
  assert.equal(filing(grouped, ids[5]).attempts, 1);
  assert.equal((await pass(grouped, source, 1.1)).read, 0);
});

test("missing, repeated, contradictory, malformed, and unrelated records cannot overwrite a good read", async (t) => {
  const root = store(t);
  for (const n of [a, b, c, d, e]) await start(root, n);
  const previous = [b, c, d, e].map((n) => filing(root, n).lastGood);
  const { source } = office(() => response({ transactionList: [
    { trademarks: [row(c), row(d), row(e, { status: {} }), row(ids[7]), { related: row(b) }] },
    { trademarks: [row(a), row(c), row(d, { status: 953 })] },
  ], missedElements: [Number(b)] }));
  const done = await pass(root, source);
  assert.equal(done.events.length, 1);
  assert.equal(filing(root, a).lastGood.statusKey, "952");
  assert.deepEqual([b, c, d, e].map((n) => filing(root, n).lastGood), previous);
  assert.deepEqual([b, c, d, e].map((n) => filing(root, n).lastAttempt.kind), ["incomplete", "ambiguous", "ambiguous", "incomplete"]);
  const retry = office(() => multi([row(b), row(c), row(d), row(e), row(a)]));
  await pass(root, retry.source, 2);
  assert.deepEqual([a, b, c, d, e].map((n) => filing(root, n).events.length), [1, 1, 1, 1, 1]);
  assert.equal(filing(root, a).lastGood.detailsReadAt, at(0).toISOString());
});

test("only the missing filing has an interruption and its recovery is recorded once", async (t) => {
  const root = store(t);
  const watched = await start(root, a);
  const omitted = await start(root, b);
  for (const hour of [24, 25]) await pass(root, office(() => multi([row(a)])).source, hour);
  const detail = (w) => watchDetail(root, first, w.id);
  assert.equal(detail(watched).interrupted, false);
  assert.equal(detail(omitted).interrupted, true);
  assert.equal(detail(omitted).lastSuccessfulCheck, at(0).toISOString());
  for (const hour of [26, 27]) await pass(root, office(() => multi([row(a), row(b)])).source, hour);
  const kinds = (w) => detail(w).events.map((event) => event.kind).filter((kind) => kind !== "gap");
  assert.deepEqual(kinds(watched), ["change"]);
  assert.deepEqual(kinds(omitted), ["interrupted", "change", "recovered"]);
});

test("every number has an outcome even for a silent omission, an invalid status, or a broken envelope", async () => {
  for (const [reply, kind] of [
    [multi([row(a)]), "incomplete"], [multi([row(a), row(b)], [b]), "ambiguous"],
    [multi([row(a), row(b, { serialNumber: b })]), "incomplete"],
    [multi([row(a), row(b, { extStatusDesc: " " })]), "incomplete"],
    [multi([row(a), row(b, { extStatusDesc: "<tag>" })]), "incomplete"],
    [multi([row(a), row(b, { statusDate: "2026-03-10Tbroken" })]), "incomplete"],
    [multi([row(a), row(b), row(b, { serialNumber: b })]), "ambiguous"],
    [multi([row(a), row(b, { statusDate: "2026-02-31" })]), "incomplete"],
    [multi([row(a), row(b), row(b, { status: null })]), "ambiguous"],
  ]) {
    const { source } = office(() => reply);
    const result = await source.batch.read([a, b].map(request), () => at(1));
    assert.deepEqual([result.get(a).ok, result.get(b).kind], [true, kind]);
  }
  for (const [reply, kind] of [
    [response("{"), "incomplete"], [response({}), "incomplete"], [multi([], {}), "incomplete"],
    [response("", 404), "incomplete"], [response("", 503), "temporary"], [response("", 401), "denied"],
  ]) {
    const { source } = office(() => reply);
    const result = await source.batch.read([a, b].map(request), () => at(1));
    assert.deepEqual([...result.values()].map((x) => x.kind), [kind, kind]);
  }
});

test("access is checked before grouping, and a read marker belongs only to its own follower", async (t) => {
  const root = store(t);
  const x = await start(root, a);
  const y = await start(root, a, second);
  await start(root, b);
  const denied = await start(root, c, second);
  const { source, calls } = office((numbers) => multi(numbers.map((n) => row(n))));
  const done = await pass(root, source, 1, { mayFollow: (w) => w.id !== denied.id });
  assert.equal(done.stopped, 1);
  assert.deepEqual(calls[0].numbers.toSorted(), [a, b]);
  assert.equal(watchDetail(root, second, denied.id).state, "stopped");
  assert.equal(watchDetail(root, first, y.id), null);
  const [seq] = watchDetail(root, first, x.id).unread;
  assert.ok(seq);
  assert.deepEqual(await markWatchRead(root, first, x.id, seq), { marked: true });
  assert.deepEqual(watchDetail(root, second, y.id).unread, [seq]);
  assert.deepEqual(watchDetail(root, first, x.id).unread, []);
  assert.equal(watchDetail(root, second, y.id).history[0].owedTo, undefined);
});

test("one throttle counts every filing attempted, leaves the others due, and holds later passes", async (t) => {
  const root = store(t);
  for (const n of ids) await start(root, n);
  const holds = new Map(), paced = [];
  const { source, calls } = office(() => ({ ...response("", 429), headers: { get: () => "120" } }));
  const done = await pass(root, source, 1, { holds, pace: (id) => paced.push(id) });
  assert.deepEqual([done.read, done.held, calls.length, paced], [5, 6, 1, ["uspto-tsdr"]]);
  assert.equal(holds.get(source.id), at(1).getTime() + 120_000);
  for (const n of ids) {
    const tried = calls[0].numbers.includes(n);
    const f = filing(root, n);
    assert.deepEqual([f.attempts, f.lastAttempt.kind], tried ? [2, "temporary"] : [1, "ok"]);
    assert.equal(f.nextAttemptAt, new Date(at(1).getTime() + (tried ? 120_000 : 0)).toISOString());
  }
  assert.equal((await pass(root, source, 1.01, { holds })).held, 6);
  assert.equal(calls.length, 1);
  const retry = office((numbers) => numbers.length === 1 ? single(numbers[0]) : multi(numbers.map((n) => row(n))));
  const resumed = await pass(root, retry.source, 1.04, { holds, pace: (id) => paced.push(id) });
  assert.deepEqual([resumed.read, resumed.recorded, resumed.held, paced.length], [11, 11, 0, 4]);
  assert.deepEqual(retry.calls.map((x) => x.numbers.length), [5, 5, 1]);
});

test("the Board can report while the status service is held, without counting or delaying a status attempt", async (t) => {
  const root = store(t);
  for (const n of ids) await start(root, n);
  const holds = new Map(), asked = [];
  const whole = (entries) => ({ part: "us-board", complete: true, through: "2026-03-10", entries });
  const held = trial({
    status: () => ({ ...response("", 429), headers: { get: () => "120" } }),
    boardFor: (n) => { asked.push(n); return whole([]); },
  });
  const firstPass = await pass(root, held.source, 1, { holds });
  assert.deepEqual([firstPass.read, firstPass.held, held.calls.length], [5, 6, 1]);
  assert.deepEqual(asked.toSorted(), ids);
  const waiting = ids.filter((n) => !held.calls[0].numbers.includes(n));
  const request = { ref: "EXT/8", code: "1000", text: "REQUEST", date: "2026-03-10", board: "extension-request" };
  const during = trial({ boardFor: () => whole([request]) });
  const next = await pass(root, during.source, 1.01, { holds });
  assert.deepEqual([next.read, next.recorded, next.held, during.calls.length], [0, 0, 6, 0]);
  assert.equal(next.events.filter((e) => e.kind === "activity").length, 6);
  for (const n of waiting) {
    const f = filing(root, n);
    assert.deepEqual([f.attempts, f.lastAttempt.kind, f.nextAttemptAt], [1, "ok", at(1).toISOString()]);
    assert.equal(f.activity["us-documents"], undefined);
    assert.equal(f.activity["us-board"].entries[0].text, request.text);
  }
  assert.deepEqual((await pass(root, during.source, 1.02, { holds })).events, []);
});

test("a fresh confirmation during a grouped check wins for its filing alone", async (t) => {
  const root = store(t);
  await start(root, a);
  await start(root, b);
  const { source } = office(async () => {
    await start(root, a, second, 1);
    return multi([row(b), row(a)]);
  });
  const result = await pass(root, source);
  assert.deepEqual([result.recorded, result.skipped], [1, 1]);
  assert.deepEqual([a, b].map((n) => filing(root, n).lastGood.statusKey), ["951", "952"]);
  assert.deepEqual(filing(root, a).events, []);
});

test("invalid serials and missing credentials send nothing, and a timeout fails each requested read", async () => {
  const send = async () => { throw new DOMException("timeout", "TimeoutError"); };
  const without = usptoTsdrWatchSource({}, { batch: true, send });
  const read = (s, numbers) => s.batch.read(numbers.map(request), () => at(1));
  assert.equal((await read(without, [a, b])).get(b).kind, "denied");
  assert.equal(without.requestCount(), 0);
  const withKey = usptoTsdrWatchSource({ key: "fake" }, { batch: true, send });
  assert.deepEqual([...(await read(withKey, ["123", a + "&extra=1"])).values()].map((x) => x.kind), ["invalid-number", "invalid-number"]);
  assert.equal(withKey.requestCount(), 0);
  assert.deepEqual([...(await read(withKey, [a, b])).values()].map((x) => x.cause), ["timeout", "timeout"]);
  assert.equal(withKey.requestCount(), 1);
});

test("the grouped read keeps prosecution evidence separate from status and never supplies a Board decision", async () => {
  const n = "00000031";
  const entry = { serialNumber: 31, entryNumber: 47, entryType: "NOTE", entryCode: "AGG", proceedingNum: 99999719,
    entryDate: "2026-03-08T23:45:00-05:00", entryDesc: "OFFICE   ENTRY" };
  const { source, calls } = office(() => multi([
    { ...row(n), prosecutionHistory: [entry, { entryCode: "UNDATED" }] },
    { ...row(a), prosecutionHistory: [] }, row(b),
    { ...row(c), prosecutionHistory: [{ ...entry, serialNumber: Number(c) }, entry, {}, null,
      { entryNumber: 48, entryCode: "REP" }, { entryNumber: 48, entryCode: "AMB" }] },
  ]));
  const result = await source.batch.read([n, a, b, c].map(request), () => at(1));
  assert.equal(calls.length, 1);
  const read = result.get(n);
  assert.equal(read.history, null);
  assert.equal(read.statusKey, "952");
  assert.deepEqual(read.activity, [{ part: "us-prosecution", complete: true, through: null, entries: [
    { ref: "47", code: "AGG", type: "NOTE", text: "OFFICE ENTRY", date: "2026-03-08", dates: [], proceeding: "99999719",
      document: null, board: null, link: read.officeRecord },
    { ref: null, code: "UNDATED", type: null, text: null, date: null, dates: [], proceeding: null,
      document: null, board: null, link: read.officeRecord },
  ] }]);
  assert.match(read.officeRecord.href, /caseNumber=00000031/);
  assert.deepEqual(result.get(a).activity, [{ part: "us-prosecution", complete: true, through: null, entries: [] }]);
  assert.equal(result.get(b).activity, null);
  const [partial] = result.get(c).activity;
  assert.equal(partial.complete, false);
  assert.deepEqual(partial.entries.map((x) => x.ref), ["47"]);
});

test("an oversized list is partial, and a record flagged empty never supplies a status", async () => {
  const { source } = office(() => response({ oversized: true, transactionList: [{ trademarks: [
    { ...row(a), prosecutionHistory: [{ entryCode: "ACT" }] }, { ...row(b), emptyStatus: true }, row(c, { empty: true }),
  ] }] }));
  const result = await source.batch.read([a, b, c].map(request), () => at(1));
  assert.equal(result.get(a).activity[0].complete, false);
  assert.equal(result.get(a).activity[0].entries[0].code, "ACT");
  assert.deepEqual([b, c].map((n) => result.get(n).kind), ["incomplete", "incomplete"]);
});

test("a missing status cannot hide a request and its decision in the independent Board data", async (t) => {
  const root = store(t);
  const x = await start(root, a);
  await start(root, b);
  const request = { ref: "EXT/8", code: "1000", text: "REQUEST", date: "2026-03-10", board: "extension-request" };
  const decision = { ref: "EXT/9", code: "1011", text: "DECISION", date: "2026-03-10", board: "extension-decision",
    dates: [{ label: "due-date", date: "2026-03-29" }] };
  const status = (n) => ({ ...row(n, { status: 951, extStatusDesc: "FIRST STATUS" }), prosecutionHistory: [] });
  const grouped = (rows, boardFor) => usptoTsdrWatchSource({ key: "fake" }, { batch: true, send: async () => multi(rows), boardFor });
  const whole = (entries) => ({ part: "us-board", complete: true, through: "2026-03-10", entries });
  await pass(root, grouped([status(a), status(b)], () => whole([])));
  const later = (n) => n === a ? whole([request, decision]) : null;
  await pass(root, grouped([status(b)], later), 2);
  assert.equal(filing(root, a).lastAttempt.kind, "incomplete");
  const detail = viewOf(filing(root, a), x);
  assert.equal(detail.coverage["us-prosecution"].complete, false);
  assert.equal(detail.coverage["us-board"].complete, true);
  assert.deepEqual(detail.events.map((ev) => ev.kind), ["activity"]);
  assert.deepEqual(detail.events[0].items.map((item) => [item.board, item.dates]), [
    ["extension-request", []], ["extension-decision", decision.dates],
  ]);
  assert.equal(filing(root, b).activity["us-board"].unverifiedSince, at(2).toISOString());
  await pass(root, grouped([status(a), status(b)], later), 3);
  assert.equal(filing(root, a).events.length, 1);
  assert.equal(filing(root, b).events.length, 0);
});

test("a daily feed request, redirect and rate limit use a separate clock and count from status checks", async () => {
  const holds = new Map(), requests = {}, waits = [], sent = [];
  const start = at(1).getTime();
  let time = start;
  const now = () => new Date(time);
  const pace = pacer({ now, sleep: async (ms) => { waits.push(ms); time += ms; } });
  const send = async (url) => {
    sent.push(url);
    return sent.length === 2 ? new Response(null, { status: 429, headers: { "Retry-After": "60" } }) : new Response(null, { status: 302 });
  };
  const make = () => boardTransportFor({ send, pace, holds, now, requests });
  const feed = make();
  assert.equal((await feed("listing")).status, 302);
  await pace("uspto-tsdr");
  assert.deepEqual(waits, []);
  assert.equal((await feed("archive")).status, 429);
  assert.deepEqual(waits, [1_250]);
  assert.deepEqual([...holds], [["uspto-ttab-daily", start + 61_250]]);
  const next = make();
  await assert.rejects(next("held"));
  time += 60_000;
  await assert.rejects(feed("same pass"));
  assert.equal((await next("retried")).status, 302);
  assert.deepEqual(sent, ["listing", "archive", "retried"]);
  assert.deepEqual(requests, { "uspto-ttab-daily": 3 });
});

test("an hourly check with no new Board day preserves the prior coverage, including unresolved gaps", async (t) => {
  const root = store(t);
  for (const n of [a, b]) await start(root, n);
  const source = (boardFor) => usptoTsdrWatchSource({ key: "fake" },
    { batch: true, send: async () => multi([row(a), row(b)]), boardFor });
  const prior = (n) => ({ part: "us-board", from: "2026-03-08", through: "2026-03-09", entries: [],
    days: { unread: n === a ? [{ day: "2026-03-08", reason: "missing-day" }] : [] } });
  await pass(root, source(prior));
  const saved = (n) => filing(root, n).activity["us-board"];
  const before = [a, b].map(saved);
  assert.deepEqual(before.map((r) => r.missing.length), [1, 0]);
  const next = await pass(root, source(async () => ({ part: "us-board", skipped: true })), 2);
  assert.equal(next.recorded, 2);
  assert.deepEqual([a, b].map(saved), before);
  await pass(root, source(async () => { throw new Error("unavailable"); }), 3);
  assert.equal(saved(b).unverifiedSince, at(3).toISOString());
  assert.deepEqual(saved(a).missing, before[0].missing);
});

test("inconsistent counts and duplicated record numbers never prove complete coverage", async () => {
  const { source } = office(() => response({ size: 5, transactionList: [{ trademarks: [
    { ...row(a), prosecutionHistory: [{ entryCode: "ACT" }] }, row(b), row(b), row(c.slice(1)),
  ] }] }));
  const result = await source.batch.read([a, b, c].map(request), () => at(1));
  assert.equal(result.get(a).activity[0].complete, false);
  assert.deepEqual([b, c].map((n) => result.get(n).kind), ["ambiguous", "incomplete"]);
});

const doc = (n, index = 1) => `<Document><SerialNumber>${n}</SerialNumber><MailRoomDate>2026-03-10-04:00</MailRoomDate>
  <ScanDateTime>2026-03-10T12:0${index}:00-04:00</ScanDateTime><TotalPageQuantity>1</TotalPageQuantity>
  <DocumentTypeCode>FILE</DocumentTypeCode><DocumentTypeDescriptionText>FILING</DocumentTypeDescriptionText>
  <UrlPathList><UrlPath>https://tsdr.uspto.gov/documents/${n}-${index}.pdf</UrlPath></UrlPathList></Document>`;
const documents = (rows) => response(`<DocumentList>${rows.join("")}</DocumentList>`);
function trial({ status, metadata, boardFor } = {}) {
  const calls = [];
  const send = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const numbers = (searchParams.get("sn") ?? searchParams.get("ids") ?? pathname.match(/sn(\d+)/)?.[1]).split(",");
    const kind = pathname.endsWith("bundle.xml") ? "documents" : "status";
    calls.push({ kind, numbers, url, init });
    if (kind === "documents") return metadata ? metadata(numbers) : documents(numbers.toReversed().map((n) => doc(n)));
    if (numbers.length === 1) return single(numbers[0]);
    return status ? status(numbers) : multi(numbers.map((n) => row(n)));
  };
  return { calls, source: usptoTsdrWatchSource({ key: "fake" }, { send, batch: true, documentPartsOf, boardFor }) };
}

test("ten filings take two status and five document requests, with the same observations as individual checks", async (t) => {
  const root = store(t);
  const due = ids.slice(0, 10);
  for (const n of due) await start(root, n);
  const grouped = trial(), paced = [];
  const done = await pass(root, grouped.source, 1, { pace: (sid) => paced.push(sid) });
  assert.deepEqual([done.recorded, done.requests["uspto-tsdr"], paced.length], [10, 7, 7]);
  const metadata = grouped.calls.filter((x) => x.kind === "documents");
  assert.deepEqual(metadata.map((x) => x.numbers.length), [2, 2, 2, 2, 2]);
  assert.deepEqual(metadata.flatMap((x) => x.numbers).toSorted(), due);
  for (const { numbers, url, init } of metadata) {
    assert.equal(url, `https://tsdrapi.uspto.gov/ts/cd/casedocs/bundle.xml?sn=${numbers.join(",")}`);
    assert.deepEqual([init.redirect, init.headers], ["manual", { "USPTO-API-KEY": "fake" }]);
  }
  let individual = 0;
  for (const n of due) {
    const separate = store(t);
    await start(separate, n);
    const one = trial();
    await pass(separate, one.source);
    individual += one.calls.length;
    const { lastGood, ...other } = filing(root, n);
    const { lastGood: full, ...rest } = filing(separate, n);
    assert.deepEqual(lastGood, { ...full, detailsReadAt: at(0).toISOString() });
    assert.deepEqual(other, rest);
    assert.equal(other.activity["us-documents"].entries.length, 1);
  }
  assert.equal(individual, 20);
});

test("a missing status and a missing document list leave independent gaps and no duplicate on recovery", async (t) => {
  const root = store(t);
  const x = await start(root, a);
  await start(root, b);
  await pass(root, trial().source);
  const later = trial({
    status: () => multi([{ ...row(b), prosecutionHistory: [] }]),
    metadata: () => documents([doc(a), doc(a, 2), doc(a, 3)]),
  });
  await pass(root, later.source, 2);
  assert.equal(filing(root, a).lastGood.readAt, at(1).toISOString());
  assert.equal(filing(root, b).lastGood.readAt, at(2).toISOString());
  const history = viewOf(filing(root, a), x);
  assert.equal(history.coverage["us-documents"].complete, true);
  assert.equal(filing(root, b).activity["us-documents"].unverifiedSince, at(2).toISOString());
  const fresh = history.events.filter((e) => e.kind === "activity");
  assert.equal(fresh.length, 1);
  assert.deepEqual(fresh[0].items.map((item) => item.text), ["FILING", "FILING"]);
  assert.notEqual(fresh[0].items[0].link.href, fresh[0].items[1].link.href);
  const recovered = trial({ metadata: () => documents([doc(a, 3), doc(b), doc(a, 2), doc(a)]) });
  assert.deepEqual((await pass(root, recovered.source, 3)).events, []);
  assert.equal(filing(root, b).activity["us-documents"].unverifiedSince, null);
});

test("a document throttle stops further office requests, keeps status results, and leaves Board evidence independent", async (t) => {
  const root = store(t);
  for (const n of ids) await start(root, n);
  const boardFor = () => ({ part: "us-board", complete: true, through: "2026-03-09", entries: [] });
  const held = trial({ boardFor, metadata: () => ({ ...response("", 429), headers: { get: () => "120" } }) });
  const holds = new Map();
  const result = await pass(root, held.source, 1, { holds });
  assert.deepEqual(held.calls.map((x) => x.kind), ["status", "status", "documents"]);
  assert.deepEqual([result.recorded, result.held, holds.get(held.source.id)], [10, 1, at(1).getTime() + 120_000]);
  for (const n of held.calls.slice(0, 2).flatMap((x) => x.numbers)) {
    const f = filing(root, n);
    assert.equal(f.lastAttempt.kind, "ok");
    assert.equal(f.activity["us-documents"].unverifiedSince, at(1).toISOString());
    assert.equal(f.activity["us-board"].lastCompleteAt, at(1).toISOString());
  }
});
// Exercise the same source selection that find, confirmation and the worker use.
// Keep single reads here so the pass encounters the bad XML in both modes.
const broken = { office: "US", number: c }, other = request(a), european = { office: "EU", number: "999999910" };
const eventXml = (text) => `<MarkEvent><NationalMarkEvent><MarkEventCode>ABC</MarkEventCode>
  <MarkEventDescriptionText>${text}</MarkEventDescriptionText></NationalMarkEvent></MarkEvent>`;
const outOfRange = `&#${0x110000};`;
const history = (text) => `<MarkEventBag>${eventXml(text)}</MarkEventBag>`;
function readers(activity, { code = 951, events = "<MarkEventBag></MarkEventBag>", throws = false } = {}) {
  const settings = { activity, "uspto-tsdr": { key: "fake" },
    euipo: { environment: "production", clientId: "example", clientSecret: "example" } };
  const send = async (url, init) => {
    if (init.method === "POST") return response({ access_token: "invented" });
    const number = new URL(url).pathname.match(/sn(\d+)/)?.[1];
    if (!number) return response({ applicationNumber: european.number, status: code === 951 ? "FIRST" : "SECOND" });
    const xml = await single(number, code).text();
    if (number === broken.number) return response(xml.replace("</Trademark>", events + "</Trademark>"));
    return response(xml.replace(" STATUS", ` STATUS ${outOfRange}`).replace("</Trademark>", "<MarkEventBag></MarkEventBag></Trademark>"));
  };
  return (name) => {
    const source = watchSourceFor(name, { settings, transport: { send } });
    if (!throws || name !== "US") return source;
    return { ...source, recordsOf(body) {
      if (body.includes(broken.number)) throw new RangeError("untrusted response text");
      return source.recordsOf(body);
    } };
  };
}
async function begin(root, activity, sourceFor, filings) {
  const deps = { activity, sourceFor, now: () => at(0) };
  for (const filing of filings) {
    const { read } = await previewFor(root, first, filing, deps);
    assert.equal(read.ok, true);
    assert.ok((await startFor(root, first, { ...filing, preview: read }, deps)).started);
  }
}
const saved = (root, q) => load(filingFile(root, `${q.office}:${q.number}`));
for (const activity of [false, true]) {
  const mode = activity ? "on" : "off";
  test(`bad XML history leaves its status and other filings readable with activity ${mode}`, async (t) => {
    const root = store(t);
    const events = history("Bad &#x110000;");
    const sourceFor = readers(activity, { code: 952, events });
    await begin(store(t), activity, sourceFor, [broken]);
    await begin(root, activity, readers(activity), [broken, other, european]);
    const result = await pass(root, null, 1, { sourceFor });
    assert.equal(result.recorded, 3);
    assert.equal(result.statusFailed, 0);
    assert.deepEqual(result.activityUnverified, activity ? { "us-prosecution": 1 } : {});
    assert.deepEqual(result.events.map((e) => e.kind), ["change", "change", "change"]);
    assert.equal(saved(root, broken).lastGood.statusKey, "952");
    assert.equal(saved(root, other).lastGood.status.text, `Second status ${outOfRange}`);
    assert.equal(saved(root, european).lastGood.statusKey, "SECOND");
    const state = saved(root, broken).activity?.["us-prosecution"];
    if (activity) {
      assert.equal(state.unverifiedSince, at(1).toISOString());
      assert.equal(state.lastCompleteAt, at(0).toISOString());
      assert.equal(state.entries.length, 0);
    } else assert.equal(state, undefined);
    const recovered = readers(activity, { code: 952, events: history("Readable") });
    const retry = await pass(root, null, 2, { sourceFor: recovered });
    assert.deepEqual(retry.activityUnverified, {});
    assert.deepEqual(retry.events.map((e) => e.kind), activity ? ["activity"] : []);
    assert.deepEqual((await pass(root, null, 3, { sourceFor: recovered })).events, []);
    if (activity) assert.equal(saved(root, broken).activity["us-prosecution"].unverifiedSince, null);
    else assert.equal(saved(root, broken).activity, undefined);
  });

  test(`a parser exception interrupts only its filing and recovers with activity ${mode}`, async (t) => {
    const root = store(t);
    const sourceFor = readers(activity, { code: 952, throws: true });
    const deps = { sourceFor, activity, now: () => at(0) };
    const { read } = await previewFor(root, first, broken, deps);
    assert.equal(read.kind, "incomplete");
    assert.deepEqual((await startFor(root, first, broken, deps)).refused, read);
    assert.doesNotMatch(JSON.stringify(read), /untrusted response/);
    await begin(root, activity, readers(activity), [broken, other, european]);
    const failed = await pass(root, null, 25, { sourceFor });
    assert.equal(failed.recorded, 3);
    assert.equal(failed.statusFailed, 1);
    assert.deepEqual(failed.activityUnverified, activity ? { "us-prosecution": 1 } : {});
    const f = saved(root, broken);
    assert.deepEqual(f.lastAttempt, { at: at(25).toISOString(), kind: "incomplete", cause: "unreadable-body" });
    assert.equal(f.lastGood.statusKey, "951");
    assert.equal(f.interruption.reason, "no-valid-read");
    assert.doesNotMatch(JSON.stringify(f), /untrusted response/);
    assert.equal(saved(root, other).lastGood.statusKey, "952");
    assert.equal(saved(root, european).lastGood.statusKey, "SECOND");
    assert.equal(failed.events.filter((e) => e.kind === "interrupted").length, 1);
    const retry = await pass(root, null, 26, { sourceFor: readers(activity, { code: 952 }) });
    assert.deepEqual(retry.events.map((e) => e.kind), ["change", "recovered"]);
    assert.equal(saved(root, broken).interruption, null);
  });
}

test("a broken history item cannot consume an entry or hide the valid parts of the reply", async () => {
  const sourceFor = readers(true, { events: `<MarkEventBag><MarkEvent/>${eventXml("Good")}</MarkEventBag>` });
  const result = await readFiling(broken, { source: sourceFor("US") });
  assert.equal(result.ok, true);
  assert.equal(result.activity[0].complete, false);
  assert.deepEqual(result.activity[0].entries.map((e) => e.text), ["Good"]);
});

test("an unreadable status group leaves later groups and independent activity checks running", async (t) => {
  const root = store(t), due = ids.slice(0, 7);
  for (const number of due) await start(root, number);
  const { source } = office((numbers) => multi(numbers.map((n) => row(n))));
  const { read } = source.batch;
  let calls = 0;
  source.batch.read = async (...args) => {
    if (!calls++) throw new RangeError("unreadable status reply");
    return read(...args);
  };
  source.batch.readActivity = async (numbers, { now }) => new Map(numbers.map((n) =>
    [n, [{ source: source.id, at: now(), part: "us-documents", complete: true, entries: [] }]]));
  const result = await pass(root, source, 25);
  assert.equal(result.recorded, 7);
  assert.equal(result.statusFailed, 5);
  assert.deepEqual(result.activityUnverified, { "us-prosecution": 7 });
  assert.equal(result.events.filter((e) => e.kind === "interrupted").length, 5);
  assert.equal(result.events.filter((e) => e.kind === "change").length, 2);
  for (const n of due) assert.equal(filing(root, n).activity["us-documents"].lastCompleteAt, at(25).toISOString());
});

test("unreadable document text leaves only its own filing incomplete", async () => {
  const reply = documents([doc(a), doc(a, 2).replace("FILING", "&#x110000;"), doc(b)]);
  const result = documentPartsOf(await reply.text(), [a, b]);
  assert.equal(result.get(a).complete, false);
  assert.equal(result.get(a).entries.length, 1);
  assert.equal(result.get(b).complete, true);
  assert.equal(result.get(b).entries.length, 1);
});

test("a failed status attempt during a pending reset cannot update the previous activity period", async (t) => {
  const root = store(t);
  await begin(root, true, readers(true), [broken]);
  const before = saved(root, broken).activity;
  const source = withholding(readers(true, { throws: true })("US"), () => true);
  const done = await pass(root, source);
  assert.equal(done.statusFailed, 1);
  assert.deepEqual(done.activityUnverified, {});
  assert.deepEqual(saved(root, broken).activity, before);
});

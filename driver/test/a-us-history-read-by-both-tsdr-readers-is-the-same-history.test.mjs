// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented ST.96 and grouped TSDR replies, invented filings and people on a temporary disk; no network
//
// A US FILING READ BY THE SINGLE READER AND BY THE GROUPED ONE IS ONE FILING: THE SAME HISTORY, THE SAME STATUS.
//
// A watch starts from the single ST.96 reply; a scheduled check of two or more filings reads the grouped reply, and a
// filing due alone is read singly again. The two write one office entry's code differently: the single reply's code
// has one more character at its end than the grouped reply's, and that character varies. And the office writes some
// status wordings with a link in them. The same history read either way is no news for anyone, a genuine entry is news
// once whatever its date, two distinct entries stay two, and a status worded with a link reads alike through both,
// with no markup kept. A store that already holds history twice, as the earlier readers kept it, stays quiet from the
// next check on. Every person, mark, filing, code and wording here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { watchSourceFor } from "../watch/sources.mjs";
import { checkPass } from "../watch/checker.mjs";
import { noticePass } from "../watch/deliver.mjs";
import { previewFor, startFor, listWatches } from "../watch/service.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { receipts } from "../watch/notices.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { outboxName } from "../watch/packet-names.mjs";
import { documentPartsOf } from "../watch/sources/uspto-tsdr-documents.mjs";
import { statusWording } from "../watch/sources/uspto-tsdr-batch.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const at = (hours) => new Date(Date.parse("2026-03-10T09:00:00Z") + hours * HOUR_MS);
const [A, B] = ["99999801", "99999802"];
const person = (email, account = "example-studio") => ({ account, organisation: null, email, emailVerified: true, agent: "example-assistant" });
const anna = person("anna@example.invalid"), ben = person("ben@example.invalid");

// One invented history. `code` is the single reply's; the grouped reply's is the same without its last character.
// Entries 3 and 4 share a day and every character of their codes but the last: two distinct entries.
const HISTORY = [
  { n: 1, code: "QZTRA", text: "NEW APPLICATION ENTERED", date: "2026-01-05", category: "I" },
  { n: 2, code: "PLMOB", text: "NOTICE OF PSEUDO MARK E-MAILED", date: "2026-01-07", category: "O", jsonText: "notice of  pseudo mark   e-mailed" },
  { n: 3, code: "VRXNS", text: "ASSIGNED TO EXAMINER", date: "2026-02-03", category: "I" },
  { n: 4, code: "VRXNK", text: "NON-FINAL ACTION WRITTEN", date: "2026-02-03", category: "I" },
  { n: 5, code: "DWQEC", text: "NON-FINAL ACTION E-MAILED", date: "2026-02-04", category: "O", xmlDate: "2026-02-04-05:00" },
];
// Genuine later entries: one dated before the newest kept entry, on a day and in a code family the history already
// holds, and two distinct entries with one code on one day.
const LATE = { n: 6, code: "VRXNQ", text: "EXAMINER'S AMENDMENT ENTERED", date: "2026-02-03", category: "I" };
const TWINS = [
  { n: 7, code: "KHTWD", text: "LETTER OF PROTEST ACCEPTED", date: "2026-03-10", category: "I" },
  { n: 8, code: "KHTWD", text: "LETTER OF PROTEST EVIDENCE FORWARDED", date: "2026-03-10", category: "I" },
];
const PLAIN = { code: 641, date: "2026-02-04", wording: "NON-FINAL ACTION E-MAILED" };
const LINKED = { ...PLAIN, wording: 'A RESPONSE IS DUE. SEE <a href="https://example.invalid/office-letter" target="_blank">THE OFFICE LETTER</a> FOR DETAILS.' };
const APPROVED = { code: 660, date: "2026-03-10", wording: "APPROVED FOR PUBLICATION" };

// ---- The single reader's reply: ST.96, as TSDR's case status returns it; the office's wording arrives escaped -----
const escape = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const markEvent = (e) => `<ns2:MarkEvent><ns2:MarkEventCategory>${e.category}</ns2:MarkEventCategory><ns2:NationalMarkEvent>`
  + `<ns2:MarkEventCode>${e.code}</ns2:MarkEventCode><ns2:MarkEventDescriptionText>${escape(e.text)}</ns2:MarkEventDescriptionText>`
  + `<ns2:MarkEventEntryNumber>${e.n}</ns2:MarkEventEntryNumber></ns2:NationalMarkEvent>`
  + `<ns2:MarkEventDate>${e.xmlDate ?? e.date}</ns2:MarkEventDate></ns2:MarkEvent>`;
const st96 = (serial, events, status) => `<?xml version="1.0" encoding="UTF-8"?>`
  + `<ns2:TrademarkTransaction xmlns:ns1="http://www.wipo.int/standards/XMLSchema/ST96/Common" xmlns:ns2="http://www.wipo.int/standards/XMLSchema/ST96/Trademark">`
  + `<ns2:TrademarkTransactionBody><ns2:TransactionContentBag><ns2:TransactionData><ns2:TrademarkBag><ns2:Trademark>`
  + `<ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${serial}</ns1:ApplicationNumberText></ns1:ApplicationNumber>`
  + `<ns2:MarkCurrentStatusCode>${status.code}</ns2:MarkCurrentStatusCode><ns2:MarkCurrentStatusDate>${status.date}</ns2:MarkCurrentStatusDate>`
  + `<ns2:MarkCurrentStatusExternalDescriptionText>${escape(status.wording)}</ns2:MarkCurrentStatusExternalDescriptionText>`
  + `<ns2:MarkRepresentation><ns2:MarkReproduction><ns2:WordMarkSpecification><ns2:MarkVerbalElementText>Taveroq</ns2:MarkVerbalElementText>`
  + `</ns2:WordMarkSpecification></ns2:MarkReproduction></ns2:MarkRepresentation>`
  + `<ns2:MarkEventBag>${events.map(markEvent).join("")}</ns2:MarkEventBag>`
  + `</ns2:Trademark></ns2:TrademarkBag></ns2:TransactionData></ns2:TransactionContentBag></ns2:TrademarkTransactionBody></ns2:TrademarkTransaction>`;

// ---- The grouped reader's reply: TSDR's multi-case JSON, newest first, numbered, codes one character shorter -------
const historyRow = (serial, e) => ({ serialNumber: Number(serial), entryNumber: e.n + 100, entryCode: e.code.slice(0, -1),
  entryType: e.category, entryDesc: e.jsonText ?? e.text.toLowerCase(), entryDate: `${e.date}T00:00:00.000` });
const multiStatus = (rows) => JSON.stringify({ transactionList: [{ trademarks: rows.map(({ serial, events, status }) => ({
  status: { serialNumber: Number(serial), status: status.code, statusDate: status.date, extStatusDesc: status.wording },
  prosecutionHistory: events.toReversed().map((e) => historyRow(serial, e)) })) }], missedElements: [] });

const doc = (n, index) => `<Document><SerialNumber>${n}</SerialNumber><MailRoomDate>2026-03-10-04:00</MailRoomDate>
  <ScanDateTime>2026-03-10T12:0${index}:00-04:00</ScanDateTime><TotalPageQuantity>1</TotalPageQuantity>
  <DocumentTypeCode>FILE</DocumentTypeCode><DocumentTypeDescriptionText>FILING</DocumentTypeDescriptionText>
  <UrlPathList><UrlPath>https://tsdr.uspto.gov/documents/${n}-${index}.pdf</UrlPath></UrlPathList></Document>`;

const reply = (status, body) => ({ status, text: async () => body, headers: { get: () => null } });
/**
 * TSDR as the watch reaches it: the single reply for a filing read alone, the grouped reply for several, and, when
 * asked, the document list and the Board. Each call makes a fresh source, as a restarted worker does.
 */
function office({ historyOf = () => HISTORY, statusOf = () => PLAIN, omit = new Set(), documentsOf = null, boardOf = null } = {}) {
  const calls = [];
  const send = async (url) => {
    const { pathname, searchParams } = new URL(url);
    const one = pathname.match(/\/casestatus\/sn(\d{8})\/info\.xml$/)?.[1];
    if (one) { calls.push({ kind: "single", numbers: [one] }); return reply(200, st96(one, historyOf(one), statusOf(one))); }
    if (pathname.endsWith("/caseMultiStatus/sn")) {
      const numbers = searchParams.get("ids").split(",");
      calls.push({ kind: "grouped", numbers });
      return reply(200, multiStatus(numbers.filter((n) => !omit.has(n)).map((serial) => ({ serial, events: historyOf(serial), status: statusOf(serial) }))));
    }
    if (pathname.endsWith("/casedocs/bundle.xml")) {
      const numbers = searchParams.get("sn").split(",");
      return reply(200, `<DocumentList>${numbers.flatMap((n) => documentsOf(n).map((i) => doc(n, i))).join("")}</DocumentList>`);
    }
    throw new Error(`no invented reply for ${pathname}`);
  };
  const transport = { send, batch: true, ...(documentsOf ? { documentPartsOf } : {}), ...(boardOf ? { boardFor: boardOf } : {}) };
  const settings = { activity: true, "uspto-tsdr": { key: "invented" } };
  const sourceFor = (name) => watchSourceFor(name, { settings, transport });
  // The same reader a filing due alone is read through, for a pass in which each filing is read singly.
  const aloneFor = (name) => { const { batch: _b, ...single } = sourceFor(name); return single; };
  return { calls, sourceFor, aloneFor };
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-two-readers-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(-1).toISOString() }));
  return root;
}
/** A watch started as the portal or an operator starts one: a preview read, then the start. */
async function start(root, who, number, sourceFor, { hour = 0, activity = true } = {}) {
  const deps = { activity, sourceFor, now: () => at(hour) };
  const { read } = await previewFor(root, who, { office: "US", number }, deps);
  assert.equal(read.ok, true);
  const { started } = await startFor(root, who, { office: "US", number, preview: read }, deps);
  assert.ok(started);
  return started;
}
const pass = (root, sourceFor, hour) => checkPass(root, { sourceFor, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(hour) });
function courier(root, pending = []) {
  const outbox = new Map(pending.map((name) => [name, true]));
  const run = (hour) => noticePass(root, { now: at(hour), activityNotices: true, handOff: (name, packet) => { outbox.set(name, packet); return name; },
    outboxHas: (name) => outbox.has(name), removePacket: (name) => outbox.delete(name) });
  return { outbox, run };
}
const filing = (root, number) => load(filingFile(root, `US:${number}`));
const history = (root, number) => filing(root, number).activity["us-prosecution"];
const activityEvents = (root, number) => filing(root, number).events.filter((e) => e.kind === "activity");
const kinds = (result) => result.events.map((e) => e.kind);
/** Each of a person's filings with its unread count, as the Watch list and Home read it. */
const unreadOf = (root, person) => Object.fromEntries(listWatches(root, person, { activity: true }).items.map((r) => [r.number, r.unread]));

test("started from the single reply, then grouped, grouped, alone and grouped on unchanged history: nothing for anyone", async (t) => {
  const root = workspace(t);
  const first = office();
  await start(root, anna, A, first.sourceFor);
  await start(root, ben, A, first.sourceFor);
  await start(root, anna, B, first.sourceFor);
  assert.ok(first.calls.every((c) => c.kind === "single"));
  const { outbox, run } = courier(root);
  run(0.5);
  assert.equal(outbox.size, 0, "the starting history is a silent baseline");

  // Each check through a source made afresh, as after a restart: nothing but the store carries over.
  for (const [hour, how] of [[1, "grouped"], [2, "grouped"], [3, "alone"], [4, "grouped"], [5, "alone"]]) {
    const o = office();
    const result = await pass(root, how === "alone" ? o.aloneFor : o.sourceFor, hour);
    assert.deepEqual(o.calls.map((c) => c.kind), how === "alone" ? ["single", "single"] : ["grouped"], `hour ${hour}`);
    assert.deepEqual(kinds(result), [], `hour ${hour}: the same history and status is no news`);
    for (const n of [A, B]) {
      assert.equal(history(root, n).entries.length, HISTORY.length, `hour ${hour}: each office entry is kept once`);
      assert.equal(filing(root, n).lastAttempt.kind, "ok");
    }
    run(hour + 0.5);
    assert.equal(outbox.size, 0, `hour ${hour}: nobody is sent the history`);
  }
  // The single reader's entries keep their own code and wording; the grouped reader's number is joined to them.
  const kept = history(root, A).entries;
  assert.deepEqual(kept.map((e) => [e.code, e.ref]), HISTORY.map((e) => [e.code, String(e.n + 100)]));
});

test("genuine entries are news once, an earlier-dated one marked late, and two distinct ones on one day stay two", async (t) => {
  const root = workspace(t);
  await start(root, anna, A, office().sourceFor);
  await start(root, ben, A, office().sourceFor);
  await start(root, anna, B, office().sourceFor);
  const { outbox, run } = courier(root);
  run(0.5);
  // The grouped reply lists the new entries first: one shares a day and all but the last character of its code with
  // two entries already kept, and is dated before the newest of them.
  const later = office({ historyOf: (n) => (n === A ? [...HISTORY, LATE, ...TWINS] : HISTORY) });
  const result = await pass(root, later.sourceFor, 1);
  assert.deepEqual(kinds(result), ["activity"]);
  const [event] = activityEvents(root, A);
  const kept = new Map(history(root, A).entries.map((e) => [e.key, e]));
  assert.deepEqual(event.entries.map((k) => kept.get(k).text).toSorted(), [LATE, ...TWINS].map((e) => e.text.toLowerCase()).toSorted());
  assert.deepEqual(event.late.map((k) => kept.get(k).text), [LATE.text.toLowerCase()], "only the entry dated before the newest kept one is late");
  assert.deepEqual(event.owedTo.length, 2, "each follower is owed it");
  assert.equal(history(root, A).entries.length, HISTORY.length + 3);
  for (const person of [anna, ben]) assert.equal(unreadOf(root, person)[A], 1, "a genuine event is unread, late entry and all; none is taken for a copy");
  run(1.5);
  assert.equal(outbox.size, 2, "one notice to each person");
  for (const packet of outbox.values()) assert.equal(packet.filings.flatMap((f) => f.entries).length, 3);

  // Read again singly and grouped, the same entries are no news.
  for (const [hour, how] of [[2, "alone"], [3, "grouped"]]) {
    const o = office({ historyOf: (n) => (n === A ? [...HISTORY, LATE, ...TWINS] : HISTORY) });
    assert.deepEqual(kinds(await pass(root, how === "alone" ? o.aloneFor : o.sourceFor, hour)), [], `hour ${hour}`);
    assert.equal(history(root, A).entries.length, HISTORY.length + 3);
  }
});

test("the other way round: a history first read grouped, then singly, is no news, and a new single entry is", async (t) => {
  const root = workspace(t);
  // Watches started while office activity was not read: the first grouped check is the history's silent baseline.
  for (const n of [A, B]) await start(root, anna, n, office().sourceFor, { activity: false });
  assert.deepEqual(kinds(await pass(root, office().sourceFor, 1)), []);
  assert.ok(history(root, A).entries.every((e) => e.ref && e.code.length === 4), "kept as the grouped reader wrote it");
  assert.deepEqual(kinds(await pass(root, office().aloneFor, 2)), [], "the single reader's copy of the same history is no news");
  const newer = office({ historyOf: (n) => (n === A ? [LATE, ...HISTORY] : HISTORY) });
  assert.deepEqual(kinds(await pass(root, newer.aloneFor, 3)), ["activity"]);
  const [event] = activityEvents(root, A);
  const added = history(root, A).entries.find((e) => e.key === event.entries[0]);
  assert.deepEqual([event.entries.length, added.code, added.text, event.late.length], [1, LATE.code, LATE.text, 1]);
  assert.deepEqual(kinds(await pass(root, office({ historyOf: (n) => (n === A ? [LATE, ...HISTORY] : HISTORY) }).sourceFor, 4)), []);
});

test("a filing missing from one grouped reply, and a portfolio read in two groups, add nothing and lose nothing", async (t) => {
  const root = workspace(t);
  const numbers = Array.from({ length: 7 }, (_, i) => String(99999811 + i));
  for (const n of numbers) await start(root, anna, n, office().sourceFor);
  const gap = office({ omit: new Set([numbers[2]]) });
  const result = await pass(root, gap.sourceFor, 1);
  assert.deepEqual(gap.calls.map((c) => c.numbers.length), [5, 2], "two grouped requests");
  assert.deepEqual(kinds(result), []);
  assert.equal(filing(root, numbers[2]).lastAttempt.kind, "incomplete", "the missing one is unverified, never read as unchanged");
  assert.ok(history(root, numbers[2]).unverifiedSince);
  const whole = office();
  assert.deepEqual(kinds(await pass(root, whole.sourceFor, 2)), []);
  for (const n of numbers) {
    assert.equal(history(root, n).entries.length, HISTORY.length);
    assert.equal(history(root, n).unverifiedSince, null);
  }
});

test("a document and a Board entry found with the same unchanged history are the only news, alone and with a status change", async (t) => {
  const root = workspace(t);
  const board = (entries) => ({ part: "us-board", complete: true, through: "2026-03-10", entries });
  const extension = { ref: "EXT/8", code: "1000", text: "REQUEST FOR EXTENSION", date: "2026-03-10", board: "extension-request" };
  const base = { documentsOf: () => [1], boardOf: () => board([]) };
  await start(root, anna, A, office(base).sourceFor);
  await start(root, ben, A, office(base).sourceFor);
  await start(root, anna, B, office(base).sourceFor);
  const { outbox, run } = courier(root);
  assert.deepEqual(kinds(await pass(root, office(base).sourceFor, 1)), [], "the first document and Board lists are baselines too");
  run(1.5);
  assert.equal(outbox.size, 0);
  const news = office({ documentsOf: (n) => (n === A ? [1, 2] : [1]), boardOf: (n) => board(n === A ? [extension] : []),
    statusOf: (n) => (n === A ? APPROVED : PLAIN) });
  const result = await pass(root, news.sourceFor, 2);
  assert.deepEqual(kinds(result).toSorted(), ["activity", "activity", "change"]);
  assert.deepEqual(activityEvents(root, A).map((e) => e.part).toSorted(), ["us-board", "us-documents"], "no history entry is news");
  assert.deepEqual(activityEvents(root, B), []);
  run(2.5);
  const mine = receipts(root).filter((r) => !r.partOf);
  assert.deepEqual(mine.map((r) => [r.recipient.email, r.kind, Boolean(r.activity)]).toSorted(),
    [[anna.email, "watch-status-changed", true], [ben.email, "watch-status-changed", true]], "each person: the status, with its activity");
  // A status change alone, on the other filing, goes alone.
  assert.deepEqual(kinds(await pass(root, office({ ...base, statusOf: () => APPROVED }).sourceFor, 3)), ["change"]);
  run(3.5);
  const alone = receipts(root).filter((r) => !r.partOf && r.events.some((e) => e.filing === `US:${B}`));
  assert.deepEqual(alone.map((r) => [r.kind, Boolean(r.activity)]), [["watch-status-changed", false]]);
});

test("a status worded with a link reads alike through both readers, as words with no markup", async (t) => {
  assert.equal(statusWording(LINKED.wording), "A RESPONSE IS DUE. SEE THE OFFICE LETTER FOR DETAILS.");
  for (const unsafe of ["SEE <b>THE LETTER</b>", "<script>x()</script>", 'SEE <a href="x">THE LETTER', "SEE <a href=\"x\"></a> NOW", "A < B"]) {
    assert.equal(statusWording(unsafe), null, unsafe);
  }
  const root = workspace(t);
  const linked = office({ statusOf: () => LINKED });
  await start(root, anna, A, linked.sourceFor);
  await start(root, anna, B, linked.sourceFor);
  const single = filing(root, A).lastGood.status;
  assert.doesNotMatch(single.text, /[<>]/);
  assert.match(single.text, /the office letter/i);
  const started = linked.calls.length;
  const result = await pass(root, linked.sourceFor, 1);
  assert.deepEqual(kinds(result), []);
  assert.deepEqual(linked.calls.slice(started).map((c) => c.kind), ["grouped"], "one grouped request, and no other read");
  for (const n of [A, B]) {
    assert.equal(filing(root, n).lastAttempt.kind, "ok", "the grouped reply's linked wording is read, not refused");
    assert.deepEqual(filing(root, n).lastGood.status, single, "and read as the single reader reads it");
  }
  // A real change, still worded with a link, is a change; the same code reworded is not.
  const moved = office({ statusOf: (n) => (n === A ? { ...APPROVED, wording: `APPROVED. ${LINKED.wording}` } : PLAIN) });
  assert.deepEqual(kinds(await pass(root, moved.sourceFor, 2)), ["change"]);
  assert.doesNotMatch(filing(root, A).lastGood.status.text, /[<>]/);
  assert.equal(filing(root, B).lastGood.status.text, "Non-final action e-mailed", "a wording change alone updates the words, and is no news");
  // Markup other than the office's link is no reading, through either reader.
  const unsafe = office({ statusOf: () => ({ ...PLAIN, wording: "SEE <b>THE LETTER</b>" }) });
  assert.deepEqual(kinds(await pass(root, unsafe.sourceFor, 3)), []);
  assert.deepEqual([filing(root, A).lastAttempt.kind, filing(root, A).lastAttempt.cause], ["incomplete", "invalid-status"]);
  const alone = await readFiling({ office: "US", number: A }, { source: unsafe.aloneFor("US"), now: () => at(3) });
  assert.equal(alone.ok, false);
  assert.equal(alone.kind, "incomplete");
});

// ---- A store the earlier readers left: history kept twice, notices sent and pending -----------------------------
//
// The fixture was written by the readers as they were before this change, on invented filings: A followed by Anna and
// Ben, B by Anna, C by Carol (with one genuine entry beside the copies), D by Dan (with a status change), E by Anna (a
// status worded with a link, kept with its markup and refused at the grouped check). One grouped check kept A to D's
// history a second time and announced it; Anna's notice was sent, Ben's and Carol's are pending, and Dan's status
// notice carries the copies as its activity.
const FIXTURE = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "watch-us-history-kept-twice.json"), "utf8"));
const [C, D, E] = ["99999803", "99999804", "99999805"];
const carol = person("carol@example.invalid", "example-labs"), dan = person("dan@example.invalid");
function keptTwice(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-kept-twice-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  for (const [path, content] of Object.entries(FIXTURE.files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  }
  const pending = receipts(root).filter((r) => !r.partOf && r.state === "pending").map(outboxName);
  return { root, ...courier(root, pending) };
}
const receiptOf = (root, email, kind = "watch-activity") => receipts(root).find((r) => !r.partOf && r.recipient.email === email && r.kind === kind);
const C_ADDED = { n: 6, code: "KHTWD", text: "EXAMINER'S AMENDMENT ENTERED", date: "2026-03-10", category: "I" };
/** The office as the fixture's grouped check found it, with `added` new on A. */
const storeOffice = (added = []) => office({ historyOf: (n) => (n === C ? [C_ADDED, ...HISTORY] : n === A ? [...added, ...HISTORY] : HISTORY),
  statusOf: (n) => (n === D ? APPROVED : n === E ? LINKED : PLAIN) });

test("a store holding history twice is quiet from the next check on, single or grouped, and a genuine entry still goes", async (t) => {
  const { root, outbox, run } = keptTwice(t);
  const before = Object.fromEntries([A, B, C, D, E].map((n) => [n, history(root, n).entries.length]));
  assert.deepEqual(before, { [A]: 10, [B]: 10, [C]: 11, [D]: 10, [E]: 5 }, "as the earlier readers left it");
  assert.match(filing(root, E).lastGood.status.text, /<a /, "and the linked status kept with its markup");
  const sentBefore = receiptOf(root, anna.email);
  const unreadBefore = [anna, ben, carol, dan].map((p) => unreadOf(root, p));
  assert.deepEqual(unreadBefore, [{ [A]: 0, [B]: 0, [E]: 0 }, { [A]: 0 }, { [C]: 1 }, { [D]: 1 }], "only the genuine entry and the status change are unread");
  const pendingBefore = new Set(outbox.keys());
  for (const [hour, how] of [[2, "grouped"], [3, "alone"], [4, "grouped"]]) {
    const o = storeOffice();
    const result = await pass(root, how === "alone" ? o.aloneFor : o.sourceFor, hour);
    assert.deepEqual(kinds(result), [], `hour ${hour}: nothing is news`);
    for (const n of [A, B, C, D, E]) assert.equal(history(root, n).entries.length, before[n], `hour ${hour}: nothing is kept again, nothing lost`);
    assert.equal(filing(root, E).lastAttempt.kind, "ok", `hour ${hour}: the linked status is read`);
    run(hour + 0.5);
    assert.deepEqual(new Set(outbox.keys()), pendingBefore, `hour ${hour}: no notice made, none withdrawn`);
    assert.deepEqual([anna, ben, carol, dan].map((p) => unreadOf(root, p)), unreadBefore, `hour ${hour}: no replay turns unread`);
  }
  assert.doesNotMatch(filing(root, E).lastGood.status.text, /[<>]/, "the stored wording loses its markup, as a wording-only update");
  assert.equal(filing(root, E).events.filter((e) => e.kind === "change").length, 0);
  assert.deepEqual(receiptOf(root, anna.email), sentBefore, "the sent notice stays as it was, and is never sent again");
  for (const email of [ben.email, "carol@example.invalid"]) assert.equal(receiptOf(root, email).state, "pending");
  assert.equal(receiptOf(root, "dan@example.invalid", "watch-status-changed").state, "pending");

  // A genuine entry after all this is news once, to both of A's followers, and only it.
  const added = { n: 9, code: "MNBVF", text: "PUBLICATION REVIEW COMPLETED", date: "2026-03-10", category: "I" };
  assert.deepEqual(kinds(await pass(root, storeOffice([added]).sourceFor, 5)), ["activity"]);
  const [, fresh] = activityEvents(root, A);
  assert.deepEqual([fresh.entries.length, fresh.owedTo.length], [1, 2]);
  for (const person of [anna, ben]) assert.equal(unreadOf(root, person)[A], 1, "the genuine entry is unread, the replay beside it is not");
  run(5.5);
  const made = [...outbox.keys()].filter((name) => !pendingBefore.has(name));
  assert.equal(made.length, 2);
  for (const name of made) assert.deepEqual(outbox.get(name).filings.flatMap((f) => f.entries).map((e) => e.text), [added.text.toLowerCase()]);
});

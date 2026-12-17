// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — filing activity on invented ST.96 replies and invented entry lists; a temporary workspace; no network
//
// A WATCH KEEPS EACH OF THE OFFICE'S ENTRIES ONCE AND TELLS WHAT IS NEW, EVEN WHEN THE STATUS DOES NOT MOVE.
//
// The first whole list is a silent baseline, for a new watch and for one that began before entries were read. After
// it, new entries make one event per list and check, owed to each follower at that moment, whatever their date or
// order. A repeated or reordered reply adds nothing; two identical entries on one day stay two; a list missing or
// partial is unverified until the next whole one, and nothing kept is lost. No entry is ever a status change, and no
// entry is sent anywhere until its notice exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { usptoTsdrWatchSource, tsdrRecordsOf } from "../watch/sources/uspto-tsdr.mjs";
import { readFiling, readOf } from "../watch/office-read.mjs";
import { newFiling, afterCheck, follow, recordActivity, keptRead } from "../watch/filing-state.mjs";
import { activityEntry, activityPart, keysOf, mergePart } from "../watch/activity.mjs";
import { startWatch, stopWatch, resumeWatch, markRead, viewOf } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { filingFile, load, watchFile } from "../watch/store.mjs";
import { owedWatchNotices } from "../watch/notices.mjs";
import { HOUR_MS } from "../watch/health.mjs";

// ---- An invented ST.96 reply: one filing, its status and its prosecution entries --------------------------------

const event = ({ n = null, code, text, date, doc = null, category = "National prosecution history entry" }) => `<ns2:MarkEvent>`
  + `<ns2:MarkEventCategory>${category}</ns2:MarkEventCategory><ns2:NationalMarkEvent>`
  + `<ns2:MarkEventCode>${code}</ns2:MarkEventCode><ns2:MarkEventDescriptionText>${text}</ns2:MarkEventDescriptionText>`
  + (n == null ? "" : `<ns2:MarkEventEntryNumber>${n}</ns2:MarkEventEntryNumber>`)
  + (doc == null ? "" : `<ns2:MarkEventDocumentIdentifier>${doc}</ns2:MarkEventDocumentIdentifier>`)
  + `</ns2:NationalMarkEvent><ns2:MarkEventDate>${date}</ns2:MarkEventDate></ns2:MarkEvent>`;
const xml = ({ serial = "00000077", code = "641", date = "2026-11-02", events = null }) => `<?xml version="1.0" encoding="UTF-8"?>`
  + `<ns2:TrademarkTransaction xmlns:ns1="http://www.wipo.int/standards/XMLSchema/ST96/Common" xmlns:ns2="http://www.wipo.int/standards/XMLSchema/ST96/Trademark">`
  + `<ns2:TrademarkTransactionBody><ns2:TransactionContentBag><ns2:TransactionData><ns2:TrademarkBag><ns2:Trademark>`
  + `<ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${serial}</ns1:ApplicationNumberText></ns1:ApplicationNumber>`
  + `<ns2:MarkCurrentStatusCode>${code}</ns2:MarkCurrentStatusCode><ns2:MarkCurrentStatusDate>${date}</ns2:MarkCurrentStatusDate>`
  + `<ns2:MarkRepresentation><ns2:MarkReproduction><ns2:WordMarkSpecification><ns2:MarkVerbalElementText>Taveroq</ns2:MarkVerbalElementText>`
  + `</ns2:WordMarkSpecification></ns2:MarkReproduction></ns2:MarkRepresentation>`
  + (events === null ? "" : `<ns2:MarkEventBag>${events.map(event).join("")}</ns2:MarkEventBag>`)
  + `<ns2:NationalTrademarkInformation><ns2:MarkCurrentStatusExternalDescriptionText>NON-FINAL ACTION - MAILED</ns2:MarkCurrentStatusExternalDescriptionText></ns2:NationalTrademarkInformation>`
  + `</ns2:Trademark></ns2:TrademarkBag></ns2:TransactionData></ns2:TransactionContentBag></ns2:TrademarkTransactionBody></ns2:TrademarkTransaction>`;

const E1 = { n: 1, code: "NWAP", text: "NEW APPLICATION ENTERED", date: "2026-03-04" };
const E2 = { n: 2, code: "MPMK", text: "ASSIGNED TO EXAMINER", date: "2026-06-10" };
const E3 = { n: 3, code: "CNRT", text: "NON-FINAL ACTION E-MAILED", date: "2026-11-02", doc: "OOA20261102" };
const AMEND = { n: 4, code: "TEXT", text: "TEAS VOLUNTARY AMENDMENT RECEIVED", date: "2026-11-20" };
const PROTEST = { n: 5, code: "LOPR", text: "LETTER OF PROTEST EVIDENCE FORWARDED", date: "2026-11-20" };

const answer = (body) => ({ status: 200, text: async () => body, headers: { get: () => null } });
const T0 = new Date("2026-12-01T09:00:00Z");
const at = (h) => new Date(T0.getTime() + h * HOUR_MS);
const usRead = (opts, h = 0) => readFiling({ office: "US", number: opts.serial ?? "00000077" },
  { source: usptoTsdrWatchSource({ key: "invented-key" }, { send: async () => answer(xml(opts)) }), now: () => at(h) });

/** A filing record, two followers, and one check per reply in turn. */
async function run(replies, { followers = ["w-a", "w-b"] } = {}) {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: T0.toISOString() });
  for (const id of followers) ({ filing: f } = follow(f, id, { now: T0 }));
  const events = [];
  for (let i = 0; i < replies.length; i++) {
    const outcome = await usRead(replies[i], i + 1);
    const r = afterCheck(f, outcome, { now: at(i + 1), intervalMs: HOUR_MS });
    f = r.filing;
    events.push(r.newEvents);
  }
  return { filing: f, events };
}
const kinds = (evs) => evs.map((e) => e.kind);

// ---- The reader --------------------------------------------------------------------------------------------------

test("the US reply's prosecution entries are read by ST.96 name, each a string, and are never status history", async () => {
  const r = await usRead({ events: [E1, E3] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.history, null, "entries are not statuses the filing held");
  assert.deepEqual(r.limitations, ["latest-status-only"]);
  assert.deepEqual(r.activityExpected, ["us-prosecution"]);
  assert.equal(r.activity.length, 1);
  const [p] = r.activity;
  assert.deepEqual([p.part, p.complete], ["us-prosecution", true]);
  assert.deepEqual(p.entries[1], { ref: null, code: "CNRT", type: "National prosecution history entry", text: "NON-FINAL ACTION E-MAILED",
    date: "2026-11-02", dates: [], proceeding: null, document: "OOA20261102", stamp: null, board: null, correction: false, scope: null, publishedOn: null, publishedLate: false, link: null });
});

test("a reply without a list of entries carries no part: not read, never an empty list", async () => {
  const r = await usRead({ events: null });
  assert.equal(r.ok, true);
  assert.equal(r.activity, null);
  const empty = await usRead({ events: [] });
  assert.deepEqual(empty.activity.map((p) => [p.part, p.complete, p.entries.length]), [["us-prosecution", true, 0]], "read, with nothing in it");
});

test("numbers the office gives as numbers are one entry with the same numbers as strings", () => {
  const a = activityEntry({ ref: 12, code: "NWAP", date: "2026-03-04" });
  const b = activityEntry({ ref: "12", code: "NWAP", date: "2026-03-04T00:00:00" });
  assert.deepEqual(a, b);
  assert.deepEqual(keysOf("us-prosecution", [a]), keysOf("us-prosecution", [b]));
});

test("a malformed entry is dropped and makes its list partial; it never stands in for a good one", () => {
  for (const bad of [{}, { ref: "9" }, { code: "X", date: "yesterday" }, { code: "X", dates: [{ label: "Due", date: "soon" }] },
    { code: "X", link: { href: "http://example.invalid/" } }, { code: "X", board: "order" }, "text", null]) assert.equal(activityEntry(bad), null, JSON.stringify(bad));
  const p = activityPart({ part: "us-prosecution", complete: true, entries: [{ code: "NWAP", date: "2026-03-04" }, { date: "not a date" }] });
  assert.deepEqual([p.complete, p.entries.length, p.dropped], [false, 1, 1]);
  assert.equal(activityPart({ part: "elsewhere", complete: true, entries: [] }), null, "an unnamed list is no part");
});

// ---- Baseline, new entries and what is owed -------------------------------------------------------------------

test("the first whole list is kept silently; a new entry with the same status is one event owed to each follower", async () => {
  const { filing, events } = await run([{ events: [E1, E2, E3] }, { events: [E1, E2, E3, AMEND] }]);
  assert.deepEqual(events[0], [], "the baseline announces nothing");
  assert.deepEqual(kinds(events[1]), ["activity"], "no status change, one activity event");
  assert.deepEqual(events[1][0].owedTo, ["w-a", "w-b"]);
  assert.deepEqual(codesOf(filing, events[1][0].entries), ["TEXT"]);
  assert.equal(filing.lastGood.statusKey, "641", "the status is untouched");
  assert.equal(filing.activity["us-prosecution"].entries.length, 4);
  assert.equal(filing.activity["us-prosecution"].entries.filter((e) => e.firstSeq === 0).length, 3);
});

test("an amendment and a protest entry on one day are two entries in one event, each in the office's words", async () => {
  const { filing, events } = await run([{ events: [E1, E2, E3] }, { events: [E1, E2, E3, AMEND, PROTEST] }]);
  assert.deepEqual(kinds(events[1]), ["activity"]);
  assert.deepEqual(codesOf(filing, events[1][0].entries), ["TEXT", "LOPR"]);
  const texts = filing.activity["us-prosecution"].entries.slice(-2).map((e) => [e.date, e.code, e.text]);
  assert.deepEqual(texts, [["2026-11-20", "TEXT", "TEAS VOLUNTARY AMENDMENT RECEIVED"], ["2026-11-20", "LOPR", "LETTER OF PROTEST EVIDENCE FORWARDED"]]);
});

test("a repeated reply and a reordered reply add nothing", async () => {
  const { events } = await run([{ events: [E1, E2, E3] }, { events: [E1, E2, E3] }, { events: [E3, E1, E2] }]);
  assert.deepEqual(events.flat(), []);
});

test("two identical entries without numbers on one day stay two, and a third is the one new entry", async () => {
  const same = { code: "XAEC", text: "EXAMINER'S AMENDMENT ENTERED", date: "2026-11-25" };
  const { filing, events } = await run([{ events: [E1, same, same] }, { events: [same, E1, same] }, { events: [E1, same, same, same] }]);
  assert.deepEqual(events[1], [], "the same two, reordered");
  assert.deepEqual(kinds(events[2]), ["activity"]);
  assert.equal(events[2][0].entries.length, 1);
  assert.match(events[2][0].entries[0], /~3$/);
  assert.equal(filing.activity["us-prosecution"].entries.length, 4);
});

test("an entry that arrives late, dated before the newest one kept, is new and marked late", async () => {
  const lateOne = { n: 6, code: "ALIE", text: "ASSIGNED TO LIE", date: "2026-06-11" };
  const { filing, events } = await run([{ events: [E1, E2, E3] }, { events: [E1, E2, lateOne, E3] }]);
  assert.deepEqual(codesOf(filing, events[1][0].entries), ["ALIE"]);
  assert.deepEqual(codesOf(filing, events[1][0].late), ["ALIE"]);
});

test("a list missing from a read is unverified, not unchanged; nothing kept is lost and the next whole list reports what came", async () => {
  const { filing, events } = await run([{ events: [E1, E2, E3] }, { events: null }, { events: [E1, E2, E3, AMEND] }]);
  assert.deepEqual(events[1], [], "nothing is announced from a read that carried no list");
  assert.deepEqual(kinds(events[2]), ["activity"]);
  const p = filing.activity["us-prosecution"];
  assert.equal(p.unverifiedSince, null, "the whole list closed the gap");
  assert.equal(p.lastCompleteAt, at(3).toISOString());

  const mid = (await run([{ events: [E1, E2, E3] }, { events: null }])).filing.activity["us-prosecution"];
  assert.equal(mid.unverifiedSince, at(2).toISOString());
  assert.equal(mid.entries.length, 3, "kept entries stay");
});

test("a partial list reports its new entries, keeps every entry it lacks, and stays unverified until a whole list", () => {
  let s = mergePart(undefined, activityPart({ part: "us-prosecution", complete: true, entries: [E1, E2].map(asEntry) }), { at: "t1", seq: 1, source: "s" }).state;
  const r = mergePart(s, activityPart({ part: "us-prosecution", complete: true, entries: [asEntry(AMEND), { date: "bad" }] }), { at: "t2", seq: 2, source: "s" });
  assert.deepEqual(r.fresh, ["us-prosecution:n:4"]);
  assert.equal(r.state.unverifiedSince, "t2");
  assert.equal(r.state.entries.length, 3, "an entry missing from a partial list is never removed");
  s = mergePart(r.state, activityPart({ part: "us-prosecution", complete: true, entries: [E1, E2, AMEND].map(asEntry) }), { at: "t3", seq: 3, source: "s" }).state;
  assert.equal(s.unverifiedSince, null);
});

test("partial lists before any whole one are kept silently, and the first whole list is the baseline", () => {
  const p1 = mergePart(undefined, { part: "us-prosecution", complete: false, entries: [asEntry(E1)] }, { at: "t1", seq: 1, source: "s" });
  assert.deepEqual([p1.fresh, p1.state.baselineAt], [[], null]);
  const p2 = mergePart(p1.state, { part: "us-prosecution", complete: true, entries: [E1, E2, E3].map(asEntry) }, { at: "t2", seq: 2, source: "s" });
  assert.deepEqual([p2.fresh, p2.state.baselineAt], [[], "t2"], "entries first seen before the baseline are history, not news");
});

test("an entry kept without a number is the same entry when another reader gives its number", () => {
  const plain = ({ n, ...e }) => e;
  const s = mergePart(undefined, { part: "us-prosecution", complete: true, entries: [E1, E2].map(plain).map(asEntry) }, { at: "t1", seq: 1, source: "one" }).state;
  const r = mergePart(s, { part: "us-prosecution", complete: true, entries: [E1, E2].map(asEntry) }, { at: "t2", seq: 2, source: "batch" });
  assert.deepEqual(r.fresh, []);
  assert.deepEqual(r.state.entries.map((e) => [e.ref, e.sources.map((x) => x.source)]), [["1", ["one", "batch"]], ["2", ["one", "batch"]]]);
  // Two entries that both carry numbers are never one because their words agree.
  const twin = mergePart(r.state, { part: "us-prosecution", complete: true, entries: [E1, E2, { ...E2, n: 9 }].map(asEntry) }, { at: "t3", seq: 3, source: "batch" });
  assert.deepEqual(twin.fresh, ["us-prosecution:n:9"]);
  const alone = mergePart(r.state, { part: "us-prosecution", complete: false, entries: [E1, { ...E2, n: 8 }].map(asEntry) }, { at: "t3", seq: 3, source: "batch" });
  assert.deepEqual(alone.fresh, ["us-prosecution:n:8"], "a numbered entry is not folded into another number's entry");
});

test("one history read through the single reader and then the grouped one is no news, either way round", () => {
  // The single reader gives document ids and no proceeding or number; the grouped one numbers, proceedings, no document.
  const single = [E1, E2, E3].map(({ n, ...e }) => asEntry(e));
  const grouped = [E1, E2, E3].map(({ doc, ...e }) => asEntry({ ...e, text: e.text.toLowerCase(), proceeding: e.n === 3 ? "91000001" : null }));
  for (const [first, second] of [[single, grouped], [grouped, single]]) {
    const s = mergePart(undefined, { part: "us-prosecution", complete: true, entries: first }, { at: "t1", seq: 1, source: "a" }).state;
    const r = mergePart(s, { part: "us-prosecution", complete: true, entries: second }, { at: "t2", seq: 2, source: "b" });
    assert.deepEqual(r.fresh, []);
    assert.equal(r.state.entries.length, 3);
  }
});

test("the single reply's entry numbers are not taken, so another numbering of the same history is no news", () => {
  // The single XML numbered 1 to 3 and the grouped reply 101 to 103: whether the two numberings agree is not shown.
  const [rec] = tsdrRecordsOf(xml({ events: [E1, E2, E3] }));
  const single = rec.activity[0].entries.map(activityEntry);
  assert.deepEqual(single.map((e) => e.ref), [null, null, null]);
  const grouped = [E1, E2, E3].map((e) => asEntry({ ...e, n: e.n + 100 }));
  for (const [first, second] of [[single, grouped], [grouped, single]]) {
    const s = mergePart(undefined, { part: "us-prosecution", complete: true, entries: first }, { at: "t1", seq: 1, source: "uspto-tsdr" }).state;
    assert.deepEqual(mergePart(s, { part: "us-prosecution", complete: true, entries: second }, { at: "t2", seq: 2, source: "uspto-tsdr" }).fresh, []);
  }
});

test("one event in the history and in the Board's list is one line, the Board's, when proceeding, date and code agree", () => {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: T0.toISOString() });
  ({ filing: f } = follow(f, "w-a", { now: T0 }));
  ({ filing: f } = recordActivity(f, { source: "uspto-tsdr", part: "us-prosecution", complete: true, entries: [asEntry(E1)] }, { now: at(1) }));
  ({ filing: f } = recordActivity(f, { source: "board", part: "us-board", complete: true, entries: [] }, { now: at(1) }));
  const hist = { code: "128", text: "OPPOSITION INSTITUTED", date: "2026-11-30", proceeding: "91000001" };
  const board = { ref: "91000001/1", code: "128", text: "INSTITUTED", date: "2026-11-30", proceeding: "91000001", board: "opposition",
    link: { href: "https://ttabvue.uspto.gov/ttabvue/v?pno=91000001" } };
  const r1 = recordActivity(f, { source: "uspto-tsdr", part: "us-prosecution", complete: true, entries: [asEntry(E1), activityEntry(hist)] }, { now: at(2) });
  const r2 = recordActivity(r1.filing, { source: "board", part: "us-board", complete: true, entries: [board] }, { now: at(3) });
  assert.deepEqual([r1.newEvents.length, r2.newEvents.length], [1, 0], "the Board's copy of an event already told is no news");
  const v = viewOf(r2.filing, { id: "w-a", state: "active", read: [], periods: [{ fromSeq: 0, from: "", toSeq: null, to: null }] });
  const [line] = v.events.filter((e) => e.kind === "activity").flatMap((e) => e.items);
  assert.deepEqual([line.text, line.board, line.link.href, line.sources.map((x) => x.source)], ["INSTITUTED", "opposition", board.link.href, ["board", "uspto-tsdr"]]);
  // Repeated, nothing more; a code that differs does not tie; an extension without a proceeding never ties.
  assert.deepEqual(recordActivity(r2.filing, { source: "board", part: "us-board", complete: true, entries: [board] }, { now: at(4) }).newEvents, []);
  const other = { ref: "91000001/2", code: "1120", text: "COMPLAINT FILED", date: "2026-11-30", proceeding: "91000001", board: "opposition" };
  const histOther = { code: "OPCF", text: "OPPOSITION PAPERS RECEIVED", date: "2026-11-30", proceeding: "91000001" };
  const ext = { ref: "EXT/1", code: "1000", text: "EXTENSION OF TIME TO OPPOSE RECEIVED", date: "2026-11-30", type: "EXT", board: "extension-request" };
  const histExt = { code: "1000", text: "EXTENSION OF TIME TO OPPOSE RECEIVED", date: "2026-11-30" };
  const r3 = recordActivity(r2.filing, { source: "uspto-tsdr", part: "us-prosecution", complete: true, entries: [asEntry(E1), activityEntry(hist), activityEntry(histOther), activityEntry(histExt)] }, { now: at(5) });
  const r4 = recordActivity(r3.filing, { source: "board", part: "us-board", complete: true, entries: [board, other, ext] }, { now: at(5) });
  assert.deepEqual([r3.newEvents[0].entries.length, r4.newEvents[0].entries.length], [2, 2]);
  // Two equal entries from one source on one day stay two, and tie one each.
  const twice = recordActivity(r4.filing, { source: "board", part: "us-board", complete: true, entries: [board, other, ext, { ...board, ref: "91000001/3" }] }, { now: at(6) });
  assert.equal(twice.newEvents[0].entries.length, 1);
  // A request and its decision on one day are two entries, each its own evidence.
  const dec = { ref: "EXT/2", code: "1011", text: "EXTENSION OF TIME GRANTED", date: "2026-11-30", type: "EXT", board: "extension-decision", dates: [{ label: "Due date", date: "2026-12-30" }] };
  const r5 = recordActivity(twice.filing, { source: "board", part: "us-board", complete: true, entries: [board, other, ext, { ...board, ref: "91000001/3" }, dec] }, { now: at(7) });
  assert.deepEqual(r5.newEvents[0].entries.length, 1);
  assert.deepEqual(r5.filing.activity["us-board"].entries.filter((e) => e.board?.startsWith("extension")).map((e) => [e.board, e.dates]),
    [["extension-request", []], ["extension-decision", [{ label: "Due date", date: "2026-12-30" }]]]);
});

test("a number the office reuses for another entry is a new entry, never a silent overwrite", () => {
  const s = mergePart(undefined, { part: "us-prosecution", complete: true, entries: [E1, E2].map(asEntry) }, { at: "t1", seq: 1, source: "a" }).state;
  const r = mergePart(s, { part: "us-prosecution", complete: true, entries: [E1, { ...E2, code: "XYZW", text: "ANOTHER ENTRY" }].map(asEntry) }, { at: "t2", seq: 2, source: "a" });
  assert.equal(r.fresh.length, 1);
  assert.notEqual(r.fresh[0], "us-prosecution:n:2", "the reused number keeps its first entry's key; the new one takes its own");
  assert.equal(new Set(r.state.entries.map((e) => e.key)).size, 3);
});

test("a stale reply neither adds entries nor marks a list unverified", async () => {
  const { filing, events } = await run([{ events: [E1, E2, E3], date: "2026-11-02" }, { events: null, date: "2026-10-01" }]);
  assert.deepEqual(events[1], []);
  assert.equal(filing.activity["us-prosecution"].unverifiedSince, null);
});

test("a watch that began before entries were read takes its first list silently", async () => {
  // A record from before this change: a last good read and no `activity`.
  const old = await usRead({ events: null });
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: T0.toISOString() });
  ({ filing: f } = follow(f, "w-a", { now: T0 }));
  ({ filing: f } = afterCheck(f, { ...old, activity: null, activityExpected: [] }, { now: at(1), intervalMs: HOUR_MS }));
  assert.equal(f.activity, undefined);
  const r = afterCheck(f, await usRead({ events: [E1, E2, E3] }, 2), { now: at(2), intervalMs: HOUR_MS });
  assert.deepEqual(r.newEvents, [], "no back catalogue");
  assert.equal(r.filing.activity["us-prosecution"].baselineAt, at(2).toISOString());
});

test("an activity event and a status change in one read are two events, the change first", async () => {
  const { events } = await run([{ events: [E1, E2, E3] }, { code: "644", events: [E1, E2, E3, AMEND] }]);
  assert.deepEqual(kinds(events[1]), ["change", "activity"]);
});

// ---- The Board's reader, through the same shape --------------------------------------------------------------

test("a reader of its own records one list the same way, a failed read leaves it unverified, and an unnamed list is refused", () => {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: T0.toISOString() });
  ({ filing: f } = follow(f, "w-a", { now: T0 }));
  const req = { ref: "EXT-1", code: "1000", text: "EXTENSION OF TIME TO OPPOSE RECEIVED", date: "2026-11-03", board: "extension-request" };
  const grant = { ref: "EXT-2", code: "1011", text: "EXTENSION OF TIME GRANTED", date: "2026-11-04", board: "extension-decision", dates: [{ label: "Due date", date: "2026-12-03" }] };
  let r = recordActivity(f, { source: "board", part: "us-board", complete: true, entries: [req] }, { now: at(1) });
  assert.deepEqual(r.newEvents, []);
  r = recordActivity(r.filing, { source: "board", part: "us-board", complete: true, entries: [req, grant] }, { now: at(2) });
  assert.deepEqual(kinds(r.newEvents), ["activity"]);
  const kept = r.filing.activity["us-board"].entries.map((e) => [e.board, e.dates]);
  assert.deepEqual(kept, [["extension-request", []], ["extension-decision", [{ label: "Due date", date: "2026-12-03" }]]], "a request stays a request; the stated date is kept as stated");
  r = recordActivity(r.filing, { source: "board", part: "us-board", failed: true }, { now: at(3) });
  assert.equal(r.filing.activity["us-board"].unverifiedSince, at(3).toISOString());
  assert.equal(r.filing.activity["us-board"].entries.length, 2);
  const none = recordActivity(r.filing, { source: "board", part: "elsewhere", complete: true, entries: [req] }, { now: at(4) });
  assert.deepEqual([none.newEvents, Object.keys(none.filing.activity).sort()], [[], ["us-board"]]);
  // A status read does not touch the Board's list: it is another reader's.
  const s = afterCheck(r.filing, { ok: true, office: "US", applicationNumber: "00000077", source: "uspto-tsdr", statusKey: "641", status: { code: "641" },
    readAt: at(5).toISOString(), activity: null, activityExpected: ["us-prosecution"] }, { now: at(5), intervalMs: HOUR_MS });
  assert.equal(s.filing.activity["us-board"].unverifiedSince, at(3).toISOString());
});

test("readOf carries a matched record's activity and its details time, as the grouped reader hands them in", () => {
  const [rec] = tsdrRecordsOf(xml({ events: [E1] }));
  const source = { id: "uspto-tsdr-batch", activityParts: ["us-prosecution"] };
  const r = readOf({ office: "US", number: "00000077", kind: "application" }, { ...rec, detailsReadAt: "2026-11-30T09:00:00.000Z" }, source, at(1));
  assert.deepEqual([r.activity[0].entries.length, r.activityExpected, r.detailsReadAt], [1, ["us-prosecution"], "2026-11-30T09:00:00.000Z"]);
  assert.equal(keptRead(r).detailsReadAt, "2026-11-30T09:00:00.000Z");
  assert.equal(keptRead({ ...r, detailsReadAt: undefined }).detailsReadAt, undefined);
});

// ---- Each person, through the workspace --------------------------------------------------------------------------

const workspace = () => mkdtempSync(join(tmpdir(), "watch-activity-"));
const person = (email, account) => ({ account, organisation: null, email, emailVerified: true });
const sourceOf = (bodies) => () => usptoTsdrWatchSource({ key: "invented-key" }, { send: async () => answer(bodies.shift()) });

test("each person sees only the entries owed to them, counted unread until read, and nothing is sent for them", async () => {
  const root = workspace();
  try {
    const anna = person("anna@example.invalid", "example-studio"), ben = person("ben@example.invalid", "sample-works");
    const a = (await startWatch(root, anna, { read: await usRead({ events: [E1, E2, E3] }), now: T0, intervalMs: HOUR_MS })).started;
    const bodies = [xml({ events: [E1, E2, E3, AMEND] }), xml({ events: [E1, E2, E3, AMEND, PROTEST] })];
    const pass = (h) => checkPass(root, { sourceFor: sourceOf(bodies), intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(h) });
    await pass(2);
    // Ben starts after the amendment arrived: it is on the record before his watch and is not his news.
    const b = (await startWatch(root, ben, { read: await usRead({ events: [E1, E2, E3, AMEND] }, 2), now: at(2.5), intervalMs: HOUR_MS })).started;
    await pass(4);
    const filing = load(filingFile(root, a.filingKey));
    const va = viewOf(filing, load(watchFile(root, a)));
    const vb = viewOf(filing, load(watchFile(root, b)));
    assert.deepEqual(va.events.filter((e) => e.kind === "activity").map((e) => e.items.map((i) => i.code)), [["TEXT"], ["LOPR"]]);
    assert.deepEqual(vb.events.filter((e) => e.kind === "activity").map((e) => e.items.map((i) => i.code)), [["LOPR"]]);
    assert.equal(va.unread.length, 2);
    assert.deepEqual(va.coverage, { "us-prosecution": { complete: true, lastCompleteAt: at(4).toISOString(), unverifiedSince: null, from: null, through: null, missing: [] } });
    assert.ok(!JSON.stringify(vb).includes("anna"), "no trace of another follower");
    assert.deepEqual((await markRead(root, a, va.unread[0])).marked, true);
    const again = viewOf(load(filingFile(root, a.filingKey)), load(watchFile(root, a)));
    assert.equal(again.unread.length, 1, "one read, one left");
    // No notice kind exists for activity yet: nothing is owed to the outbox for it.
    const pairs = [a, b].map((w) => ({ filing, watch: load(watchFile(root, w)) }));
    assert.deepEqual(owedWatchNotices(pairs, { deliverySince: T0.toISOString() }).filter((n) => n.deliverable), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("entries that arrive while a watch is stopped are owed to nobody stopped, and survive a restart of the worker", async () => {
  const root = workspace();
  try {
    const anna = person("anna@example.invalid", "example-studio");
    const a = (await startWatch(root, anna, { read: await usRead({ events: [E1, E2, E3] }), now: T0, intervalMs: HOUR_MS })).started;
    await stopWatch(root, a, { now: at(1) });
    // A stopped filing is not read; a second follower keeps it read.
    const carla = (await startWatch(root, person("carla@example.invalid", "sample-works"), { read: await usRead({ events: [E1, E2, E3] }, 1), now: at(1), intervalMs: HOUR_MS })).started;
    const bodies = [xml({ events: [E1, E2, E3, AMEND] })];
    await checkPass(root, { sourceFor: sourceOf(bodies), intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(3) });
    await resumeWatch(root, a, { now: at(4) });
    // A new worker process: everything comes back from disk, and the same reply again is no news.
    const again = [xml({ events: [E1, E2, E3, AMEND] })];
    const done = await checkPass(root, { sourceFor: sourceOf(again), intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(5) });
    assert.deepEqual(done.events, []);
    const filing = load(filingFile(root, a.filingKey));
    const owed = filing.events.filter((e) => e.kind === "activity");
    assert.equal(owed.length, 1);
    assert.deepEqual(owed[0].owedTo, [carla.id], "owed to the follower at that moment only");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("each person's starting point is what the record held when they started, kept whole and never news", async () => {
  const root = workspace();
  try {
    const anna = person("anna@example.invalid", "example-studio"), ben = person("ben@example.invalid", "sample-works");
    // Anna starts on a read that carried no list: her start has the list as not read, and nothing is made up for it.
    const a = (await startWatch(root, anna, { read: await usRead({ events: null }), now: T0, intervalMs: HOUR_MS })).started;
    const notRead = { complete: false, entries: [] };
    assert.deepEqual(a.startedActivity, { at: T0.toISOString(), parts: { "us-prosecution": notRead, "us-documents": notRead, "us-board": notRead } },
      "every list the switch reads is named, none read yet");
    const lateOne = { n: 6, code: "ALIE", text: "ASSIGNED TO LIE", date: "2026-06-11" };
    const bodies = [xml({ events: [E1, E2, E3] }), xml({ events: [E1, E2, lateOne, E3, AMEND] })];
    const pass = (h) => checkPass(root, { sourceFor: sourceOf(bodies), intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(h) });
    await pass(2);
    // Ben starts later, on the baseline Anna's checks made: his start holds it.
    const b = (await startWatch(root, ben, { read: await usRead({ events: [E1, E2, E3] }, 2.5), now: at(2.5), intervalMs: HOUR_MS })).started;
    assert.deepEqual(b.startedActivity.parts["us-prosecution"].entries.map((e) => e.code), ["NWAP", "MPMK", "CNRT"]);
    assert.equal(b.startedActivity.parts["us-prosecution"].complete, true);
    await pass(4);
    const filing = load(filingFile(root, a.filingKey));
    const va = viewOf(filing, load(watchFile(root, a))), vb = viewOf(filing, load(watchFile(root, b)));
    // Anna's start is unchanged by the baseline that came after it; neither start gains the late entry.
    assert.deepEqual(va.startedActivity.parts["us-prosecution"], { complete: false, entries: [] });
    assert.ok(!vb.startedActivity.parts["us-prosecution"].entries.some((e) => e.code === "ALIE"));
    // The late entry and the amendment are each person's news once; the start is nobody's.
    for (const v of [va, vb]) {
      assert.deepEqual(v.events.filter((e) => e.kind === "activity").flatMap((e) => e.items.map((i) => [i.code, i.late])), [["ALIE", true], ["TEXT", false]]);
      assert.equal(v.unread.length, 1);
    }
    const shown = JSON.stringify(vb.startedActivity);
    for (const leak of ["anna", "firstSeenAt", "firstSeq", "example-studio"]) assert.ok(!shown.includes(leak), leak);
    // Resuming keeps the start as it was.
    await stopWatch(root, b, { now: at(5) });
    await resumeWatch(root, b, { now: at(6) });
    assert.deepEqual(load(watchFile(root, b)).startedActivity, b.startedActivity);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a watch from before lists were kept has no starting point, and none is made up", async () => {
  const root = workspace();
  try {
    const a = (await startWatch(root, person("anna@example.invalid", "example-studio"), { read: { ...(await usRead({ events: null })), activity: null, activityExpected: [] }, now: T0, intervalMs: HOUR_MS })).started;
    assert.equal(a.startedActivity, null);
    const w = load(watchFile(root, a));
    delete w.startedActivity;   // a record written before this change
    assert.equal(viewOf(load(filingFile(root, a.filingKey)), w).startedActivity, null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a correction is shown to every follower and owed only to one who was told of an entry in its proceeding", () => {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: T0.toISOString() });
  ({ filing: f } = follow(f, "w-a", { now: T0 }));
  const opp = { ref: "91000001/1", code: "128", text: "INSTITUTED", date: "2026-11-30", proceeding: "91000001", board: "opposition" };
  const other = { ref: "91000002/1", code: "128", text: "INSTITUTED", date: "2026-11-30", proceeding: "91000002", board: "opposition" };
  const fix = (proceeding, n) => ({ ref: `${proceeding}/${n}`, code: "000", text: "DELETE ENTRY", date: "2026-12-02", proceeding, board: "other", correction: true });
  const board = (entries, h) => recordActivity(f, { source: "board", part: "us-board", complete: true, entries }, { now: at(h) });
  // A correction in the baseline is nobody's news.
  ({ filing: f } = board([fix("91000009", 1)], 1));
  assert.deepEqual(f.events, []);
  ({ filing: f } = board([fix("91000009", 1), opp], 2));          // w-a is told of 91000001
  ({ filing: f } = follow(f, "w-b", { now: at(2.5) }));           // w-b starts after
  // In one pass: a correction to 91000001, and an entry of 91000002 with its own correction.
  const r = board([fix("91000009", 1), opp, fix("91000001", 2), other, fix("91000002", 2)], 3);
  const [plain, corr] = r.newEvents;
  assert.deepEqual([plain.correction, plain.owedTo], [undefined, ["w-a", "w-b"]]);
  assert.deepEqual([corr.correction, corr.entries.length, corr.owedTo, corr.shownTo], [true, 2, ["w-a"], ["w-a", "w-b"]]);
  const vb = viewOf(r.filing, { id: "w-b", office: "US", number: "00000077", state: "active", read: [], periods: [{ fromSeq: 2, from: "", toSeq: null, to: null }] });
  assert.deepEqual(vb.events.filter((e) => e.correction).length, 1, "shown");
  assert.ok(!vb.unread.includes(corr.seq), "not owed, so not unread");
  assert.ok(!JSON.stringify(vb).includes("w-a"), "never who else was told");
  // An extension of time has no proceeding: its scope is the Board's type EXT.
  const ext = { ref: "EXT/1", code: "1000", text: "EXTENSION OF TIME TO OPPOSE RECEIVED", date: "2026-12-03", type: "EXT", board: "extension-request" };
  const extFix = { ref: "EXT/2", code: "792", text: "REPLACE ENTRY NUMBER", date: "2026-12-04", type: "EXT", board: "other", correction: true };
  let g = r.filing;
  ({ filing: g } = recordActivity(g, { source: "board", part: "us-board", complete: true, entries: [fix("91000009", 1), opp, fix("91000001", 2), other, fix("91000002", 2), ext] }, { now: at(4) }));
  const e = recordActivity(g, { source: "board", part: "us-board", complete: true, entries: [fix("91000009", 1), opp, fix("91000001", 2), other, fix("91000002", 2), ext, extFix] }, { now: at(5) });
  assert.deepEqual(e.newEvents.map((x) => [x.correction, x.owedTo]), [[true, ["w-a", "w-b"]]]);
});

test("days a source could not supply keep its list unverified and named, until a read without them", () => {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: T0.toISOString() });
  ({ filing: f } = follow(f, "w-a", { now: T0 }));
  ({ filing: f } = recordActivity(f, { source: "board", part: "us-board", complete: true, through: "2026-12-10", entries: [] }, { now: at(1) }));
  ({ filing: f } = recordActivity(f, { source: "board", part: "us-board", complete: true, through: "2026-12-16", missing: [{ from: "2026-12-11", to: "2026-12-12" }], entries: [] }, { now: at(2) }));
  const v = viewOf(f, { id: "w-a", state: "active", read: [], periods: [{ fromSeq: 0, from: "", toSeq: null, to: null }] });
  assert.deepEqual(v.coverage["us-board"], { complete: false, lastCompleteAt: at(1).toISOString(), unverifiedSince: at(2).toISOString(), from: null, through: "2026-12-16", missing: [{ from: "2026-12-11", to: "2026-12-12" }] });
  // The missing days arrive, with an entry dated within them: it is news, and late.
  const late = { ref: "EXT/1", code: "1000", text: "EXTENSION OF TIME TO OPPOSE RECEIVED", date: "2026-12-11", type: "EXT", board: "extension-request" };
  const r = recordActivity(f, { source: "board", part: "us-board", complete: true, through: "2026-12-17", entries: [late] }, { now: at(3) });
  assert.deepEqual(r.newEvents.map((e) => e.entries.length), [1]);
  assert.deepEqual(r.filing.activity["us-board"].missing, []);
  assert.equal(r.filing.activity["us-board"].unverifiedSince, null);
  assert.equal(activityPart({ part: "us-board", complete: true, missing: [{ from: "2026-12-12", to: "2026-12-11" }], entries: [] }).complete, false, "a malformed gap is no whole list");
});

function codesOf(filing, keys) {
  const all = Object.values(filing.activity).flatMap((p) => p.entries);
  return keys.map((k) => all.find((e) => e.key === k)?.code);
}
function asEntry({ n = null, doc = null, ...e }) { return activityEntry({ ...e, ref: n, document: doc }); }

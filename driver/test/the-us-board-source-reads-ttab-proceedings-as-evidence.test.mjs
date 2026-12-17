// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the Board source, against invented TTAB proceedings files in the published DTD's shape; no network
//
// THE US BOARD SOURCE READS TTAB PROCEEDINGS AS EVIDENCE, AND NEVER TURNS AN UNREAD DAY INTO NO ACTIVITY.
//
// A request to extend the time to oppose, the Board's action on it and an opposition are three things, told apart by the
// proceeding's type and the entry's code, never by a number's digits or the wording. Each entry keeps the Board's own
// wording, its date and the date it gives, as written. A day not read stays unread; a repeat is one event; a change is a
// change; an entry that goes missing is flagged and kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ttabFileOf, boardEvidenceFor, compareBoardActivity, readBoardDays, boardDate, entryKey, usptoTtabWatchSource,
  EXTENSION_ENTRY_KINDS, BOARD_REFUSALS, tsdrProceedingsOf, boardEntriesOf, boardPartFromDays, boardPartFromTsdr,
  dailyFilesOf, fetchDayFromListing, dailyXmlFromZip, boardReaderFor, boardTiming, gapOf,
} from "../watch/sources/uspto-ttab.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { crc32 } from "node:zlib";

// Invented numbers only. The watched serial, another filing's serial, and proceeding numbers of each kind.
const WATCHED = "00000071";
const OTHER = "00000072";

const entry = ({ id, code, type = "T", date, due = null, text }) =>
  `<prosecution-entry>${id == null ? "" : `<identifier>${id}</identifier>`}<code>${code}</code><type-code>${type}</type-code>`
  + (due ? `<due-date>${due}</due-date>` : "") + (date ? `<date>${date}</date>` : "") + `<history-text>${text}</history-text></prosecution-entry>`;
const party = ({ role, serials }) => `<party><identifier>1</identifier><role-code>${role}</role-code>`
  + `<property-information>${serials.map((s) => `<property><serial-number>${s}</serial-number></property>`).join("")}</property-information>`
  + `<address-information><proceeding-address><type-code>X</type-code></proceeding-address></address-information></party>`;
const proceeding = ({ number, type, filed = "20261101", status = "2", statusOn = "20261101", parties, entries = [] }) =>
  `<proceeding-entry><number>${number}</number>${type ? `<type-code>${type}</type-code>` : ""}<filing-date>${filed}</filing-date>`
  + `<status-update-date>${statusOn}</status-update-date><status-code>${status}</status-code>`
  + `<party-information>${parties.map(party).join("")}</party-information>`
  + `<prosecution-history>${entries.map(entry).join("")}</prosecution-history></proceeding-entry>`;
const file = ({ day = "20261201", key = "DA", version = "1.0", body }) => `<?xml version="1.0" encoding="UTF-8"?>`
  + `<ttab-proceedings><version><version-no>${version}</version-no><version-date>20040213</version-date></version>`
  + `<action-key-code>${key}</action-key-code><transaction-date>${day}</transaction-date>`
  + `<proceeding-information>${body}</proceeding-information></ttab-proceedings>`;

const EXT_REQUEST = { id: 1, code: "1000", date: "20261201", text: "INCOMING - EXT TIME TO OPPOSE FILED" };
const EXT_GRANTED = { id: 2, code: "1011", date: "20261203", due: "20270301", text: "EXTENSION OF TIME GRANTED" };
const extension = (entries) => proceeding({ number: WATCHED, type: "EXT", parties: [{ role: "D", serials: [WATCHED] }], entries });
const opposition = (entries, { number = "91999901", status = "1" } = {}) =>
  proceeding({ number, type: "OPP", status, parties: [{ role: "P", serials: [OTHER] }, { role: "D", serials: [WATCHED] }], entries });

test("an extension request, the Board's action on it, and an opposition are three different things", () => {
  const f = ttabFileOf(file({ day: "20261203", body: extension([EXT_REQUEST, EXT_GRANTED])
    + opposition([{ id: 1, code: "1036", date: "20261203", text: "OPPOSITION TO BE PROCESSED" }]) }));
  assert.equal(f.ok, true);
  const ev = boardEvidenceFor(WATCHED, f);
  assert.equal(ev.read, true);
  const [ext, opp] = ev.proceedings;
  assert.equal(ext.kind, "extension-of-time-to-oppose");
  assert.deepEqual(ext.entries.map((e) => e.kind), ["extension-request", "extension-decision"]);
  assert.equal(opp.kind, "opposition");
  assert.equal(opp.filedOn, "2026-11-01");
  // An opposition's own entries carry no extension kind, and no extension entry is an opposition.
  assert.deepEqual(opp.entries.map((e) => e.kind), [null]);
  assert.ok(!Object.values(EXTENSION_ENTRY_KINDS).some((k) => /opposition/.test(k)));
});

test("the kind is the proceeding's type, never the digits of its number", () => {
  // An extension proceeding numbered like an opposition is still an extension; an opposition without a type is unknown.
  const f = ttabFileOf(file({ body: proceeding({ number: "91999902", type: "EXT", parties: [{ role: "D", serials: [WATCHED] }], entries: [EXT_REQUEST] })
    + proceeding({ number: "91999903", type: null, parties: [{ role: "D", serials: [WATCHED] }], entries: [EXT_REQUEST] }) }));
  const [a, b] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(a.kind, "extension-of-time-to-oppose");
  assert.equal(b.kind, "unknown");
  // Outside an extension proceeding even code 1000 gets no kind: its wording is kept and nothing is inferred.
  assert.equal(b.entries[0].kind, null);
  assert.equal(b.entries[0].text, "INCOMING - EXT TIME TO OPPOSE FILED");
});

test("the published files write their version v1.0, and the current dictionary's request codes are requests", () => {
  const f = ttabFileOf(file({ version: "v1.0", body: extension([
    { id: 1, code: "1008", date: "20261201", text: "FIRST 30-DAY REQUEST TO EXT TIME TO OPPOSE" },
    { id: 2, code: "1204", date: "20261215", text: "ADD'L 60-DAY REQUEST TO EXT TIME TO OPPOSE" },
    { id: 3, code: "1006", date: "20261216", text: "NOTICE OF OPPOSITION" },
  ]) }));
  assert.equal(f.ok, true);
  // 1006 is a notice of opposition in the current dictionary; inside an extension it gets no extension kind.
  assert.deepEqual(boardEvidenceFor(WATCHED, f).proceedings[0].entries.map((e) => e.kind), ["extension-request", "extension-request", null]);
  assert.deepEqual(ttabFileOf(file({ version: "v2.0", body: "" })), { ok: false, reason: "unsupported-version" });
});

test("a motion to extend inside a trial is not an extension of time to oppose", () => {
  const f = ttabFileOf(file({ body: opposition([{ id: 4, code: "642", date: "20261201", text: "D'S MOTION FOR AN EXTENSION OF TIME" }]) }));
  const [opp] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(opp.entries[0].kind, null);
  assert.equal(opp.kind, "opposition");
});

test("1037 says an opposition is to be processed; it does not make one filed", () => {
  const f = ttabFileOf(file({ body: extension([{ id: 3, code: "1037", date: "20261204", text: "EXT. MOOT; OPP. TO BE PROCESSED" }]) }));
  const [ext] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(ext.kind, "extension-of-time-to-oppose");
  assert.equal(ext.entries[0].kind, "extension-decision");
});

test("a code the 2004 table lacks is kept as an unclassified Board entry with its wording", () => {
  const f = ttabFileOf(file({ body: extension([{ id: 9, code: "7777", date: "20261201", text: "A NEWER ENTRY THE TABLE LACKS" }]) }));
  const [ext] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.deepEqual(ext.entries.map((e) => [e.code, e.kind, e.text]), [["7777", null, "A NEWER ENTRY THE TABLE LACKS"]]);
});

test("each date is the Board's, as written: the entry date and the date it gives, never computed", () => {
  const f = ttabFileOf(file({ body: extension([EXT_GRANTED, { id: 5, code: "1011", date: "20261302", due: "2027-03-01", text: "EXTENSION OF TIME GRANTED" }]) }));
  const [ext] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(ext.entries[0].date, "2026-12-03");
  assert.equal(ext.entries[0].dueDate, "2027-03-01");
  // A month 13 and a date in another form are not dates; none is guessed, and the wording still carries no date.
  assert.equal(ext.entries[1].date, null);
  assert.equal(ext.entries[1].dueDate, null);
  assert.equal(boardDate("20270229"), null);
  assert.equal(boardDate("20280229"), "2028-02-29");
});

test("which side the watched filing is on: against it, pleaded against another, or both", () => {
  const f = ttabFileOf(file({ body:
    proceeding({ number: "91999904", type: "OPP", parties: [{ role: "P", serials: [OTHER] }, { role: "D", serials: [WATCHED] }] })
    + proceeding({ number: "91999905", type: "OPP", parties: [{ role: "P", serials: [WATCHED] }, { role: "D", serials: [OTHER] }] })
    + proceeding({ number: "92999906", type: "CAN", parties: [{ role: "P", serials: [WATCHED] }, { role: "D", serials: [WATCHED] }] })
    + proceeding({ number: "91999907", type: "OPP", parties: [{ role: "P", serials: [OTHER] }, { role: "D", serials: [OTHER] }] }) }));
  const ev = boardEvidenceFor(WATCHED, f);
  assert.deepEqual(ev.proceedings.map((p) => [p.number, p.side]), [["91999904", "defendant"], ["91999905", "plaintiff"], ["92999906", "both"]]);
});

test("a serial is matched as eight digits with its leading zeros, never by a shorter form", () => {
  const f = ttabFileOf(file({ body: proceeding({ number: "91999908", type: "OPP", parties: [{ role: "D", serials: ["71"] }] })
    + proceeding({ number: "91999909", type: "OPP", parties: [{ role: "D", serials: ["000000710"] }] }) }));
  assert.deepEqual(boardEvidenceFor(WATCHED, f).proceedings, []);
});

test("links are TTABVUE's documented addresses: the proceeding, or the serial for an extension of time to oppose", () => {
  const f = ttabFileOf(file({ body: extension([EXT_REQUEST]) + opposition([]) }));
  const [ext, opp] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(ext.link, `https://ttabvue.uspto.gov/ttabvue/v?propno=${WATCHED}`);
  assert.equal(opp.link, "https://ttabvue.uspto.gov/ttabvue/v?pno=91999901");
});

test("a file not of the published shape is refused whole, never half read", () => {
  const good = file({ body: extension([EXT_REQUEST]) });
  assert.deepEqual(ttabFileOf(null), { ok: false, reason: "malformed" });
  assert.deepEqual(ttabFileOf("<html>busy</html>"), { ok: false, reason: "malformed" });
  assert.deepEqual(ttabFileOf(good + good), { ok: false, reason: "malformed" });
  assert.deepEqual(ttabFileOf(good.replace("<transaction-date>20261201", "<transaction-date>2026-12-01")), { ok: false, reason: "malformed" });
  assert.deepEqual(ttabFileOf(good.replace("<action-key-code>DA", "<action-key-code>XX")), { ok: false, reason: "malformed" });
  assert.deepEqual(ttabFileOf(file({ version: "2.0", body: "" })), { ok: false, reason: "unsupported-version" });
  assert.deepEqual(ttabFileOf(good.replace(`<number>${WATCHED}</number>`, "")), { ok: false, reason: "malformed" });
  // The DTD's alternative to entries says only "if data is available"; until its meaning is documented, it is no read.
  assert.deepEqual(ttabFileOf(file({ body: "<data-available-code>N</data-available-code>" })), { ok: false, reason: "no-data" });
});

test("an empty file is a read with nothing for the serial; a refused file is no read", () => {
  const empty = ttabFileOf(file({ body: "" }));
  assert.deepEqual(boardEvidenceFor(WATCHED, empty), { read: true, day: "2026-12-01", proceedings: [] });
  assert.deepEqual(boardEvidenceFor(WATCHED, { ok: false, day: "2026-12-01", reason: "transport" }), { read: false, day: "2026-12-01", reason: "transport" });
});

test("the same entry twice in one file is one; the same entry with different content is a contradiction, not a read", () => {
  const twice = ttabFileOf(file({ body: extension([EXT_REQUEST, EXT_REQUEST]) }));
  assert.equal(boardEvidenceFor(WATCHED, twice).proceedings[0].entries.length, 1);
  const split = ttabFileOf(file({ body: extension([EXT_REQUEST]) + extension([EXT_GRANTED]) }));
  assert.deepEqual(boardEvidenceFor(WATCHED, split).proceedings[0].entries.map((e) => e.code), ["1000", "1011"]);
  // An entry given twice with different content is withheld, both versions; the rest of its proceeding stays.
  const clash = ttabFileOf(file({ body: extension([EXT_REQUEST, EXT_GRANTED, { ...EXT_REQUEST, date: "20261202" }]) }));
  const ev = boardEvidenceFor(WATCHED, clash);
  assert.deepEqual(ev.proceedings[0].entries.map((e) => e.code), ["1011"]);
  assert.equal(gapOf(ev), "contradictory");
  // A proceeding given twice with different facts is withheld whole; a good proceeding beside it is kept.
  const statusClash = ttabFileOf(file({ body: opposition([{ id: 1, code: "128", date: "20261201", text: "PENDING, INSTITUTED" }])
    + opposition([], { status: "9" }) + extension([EXT_REQUEST]) }));
  const ev2 = boardEvidenceFor(WATCHED, statusClash);
  assert.deepEqual(ev2.proceedings.map((p) => [p.number, p.problem ?? null, p.entries.map((e) => e.code)]),
    [["91999901", "contradictory", []], [WATCHED, null, ["1000"]]]);
  assert.equal(gapOf(ev2), "contradictory");
});

// The transport: each day's reply, as a test sets it. A day it lacks gets no reply at all.
const transport = (days) => async (day) => {
  const r = days[day];
  if (r instanceof Error) throw r;
  return r ?? null;
};
const ok = (day, body) => ({ httpStatus: 200, body: file({ day: day.replaceAll("-", ""), body }) });

test("every day in the span is read once, and a day not read is named with its reason, never taken as quiet", async () => {
  const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-06" }, { fetchDay: transport({
    "2026-12-01": ok("2026-12-01", extension([EXT_REQUEST])),
    "2026-12-02": { transport: "timeout" },
    "2026-12-03": { httpStatus: 503, body: "" },
    "2026-12-04": { httpStatus: 200, body: file({ day: "20261203", body: "" }) },
    "2026-12-05": new Error("socket hang up"),
    // 2026-12-06: no reply at all
  }) });
  assert.deepEqual(files.map((f) => [f.day, f.ok, f.reason ?? null]), [
    ["2026-12-01", true, null], ["2026-12-02", false, "transport"], ["2026-12-03", false, "http-status"],
    ["2026-12-04", false, "wrong-day"], ["2026-12-05", false, "transport"], ["2026-12-06", false, "missing-day"],
  ]);
  const r = compareBoardActivity(WATCHED, files);
  assert.equal(r.verified, false);
  assert.deepEqual(r.unreadDays.map((d) => d.day), ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(r.fresh.map((e) => e.code), ["1000"]);
  for (const reason of r.unreadDays.map((d) => d.reason)) assert.ok(BOARD_REFUSALS.includes(reason));
});

test("only a span read whole with nothing new is verified quiet", async () => {
  const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-02" }, { fetchDay: transport({
    "2026-12-01": ok("2026-12-01", ""), "2026-12-02": ok("2026-12-02", opposition([], { number: "91999910" }).replace(WATCHED, OTHER)),
  }) });
  const r = compareBoardActivity(WATCHED, files);
  assert.equal(r.verified, true);
  assert.deepEqual([r.fresh, r.changed, r.absent, r.unreadDays], [[], [], [], []]);
});

test("baseline, repeat, late arrival, reordering, change and a missing entry, across days and across a restart", async () => {
  // Day 1: the request. Day 2: the same request again (a repeat) and the grant. The first read is the baseline.
  const span1 = await readBoardDays({ from: "2026-12-01", to: "2026-12-02" }, { fetchDay: transport({
    "2026-12-01": ok("2026-12-01", extension([EXT_REQUEST])),
    "2026-12-02": ok("2026-12-02", extension([EXT_GRANTED, EXT_REQUEST])),
  }) });
  const first = compareBoardActivity(WATCHED, span1);
  assert.deepEqual(first.fresh.map((e) => [e.code, e.firstSeenIn]), [["1000", "2026-12-01"], ["1011", "2026-12-02"]]);

  // The saved map survives a restart as plain JSON.
  const saved = JSON.parse(JSON.stringify(first.seen));

  // Day 3, read after the restart: the entries come back reordered, the grant's date given is corrected, an entry
  // dated before the last read arrives late, and the request is no longer listed.
  const LATE = { id: 7, code: "1003", type: "P", date: "20261130", text: "OBJECTIONS TO REQUEST TO EXTEND TIME TO OPPOSE" };
  const span2 = await readBoardDays({ from: "2026-12-03", to: "2026-12-03" }, { fetchDay: transport({
    "2026-12-03": ok("2026-12-03", extension([LATE, { ...EXT_GRANTED, due: "20270331" }])),
  }) });
  const second = compareBoardActivity(WATCHED, span2, saved);
  assert.equal(second.verified, true);
  // A late entry is new however old its date: it is new to us.
  assert.deepEqual(second.fresh.map((e) => [e.code, e.date, e.firstSeenIn]), [["1003", "2026-11-30", "2026-12-03"]]);
  assert.deepEqual(second.changed.map((c) => [c.before.dueDate, c.now.dueDate]), [["2027-03-01", "2027-03-31"]]);
  assert.equal(second.changed[0].now.firstSeenIn, "2026-12-02");
  // The request is flagged absent and stays in the saved map.
  assert.deepEqual(second.absent.map((a) => a.entry.code), ["1000"]);
  assert.ok(second.seen[entryKey(WATCHED, { identifier: "1" })]);

  // The same day read again: nothing new, nothing changed.
  const again = compareBoardActivity(WATCHED, span2, second.seen);
  assert.deepEqual([again.fresh, again.changed], [[], []]);
});

test("an entry that changes twice within one span is reported once, in its latest form", async () => {
  const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-02" }, { fetchDay: transport({
    "2026-12-01": ok("2026-12-01", extension([EXT_GRANTED])),
    "2026-12-02": ok("2026-12-02", extension([{ ...EXT_GRANTED, due: "20270331" }])),
  }) });
  const r = compareBoardActivity(WATCHED, files);
  assert.deepEqual(r.fresh.map((e) => e.dueDate), ["2027-03-31"]);
  assert.deepEqual(r.changed, []);
});

test("files given out of order are compared in day order", () => {
  const d1 = ttabFileOf(file({ day: "20261201", body: extension([EXT_GRANTED]) }));
  const d2 = ttabFileOf(file({ day: "20261202", body: extension([{ ...EXT_GRANTED, due: "20270331" }]) }));
  const r = compareBoardActivity(WATCHED, [d2, d1]);
  assert.deepEqual(r.fresh.map((e) => [e.dueDate, e.firstSeenIn]), [["2027-03-31", "2026-12-01"]]);
});

test("an entry without the Board's identifier is keyed by its content, so a repeat is still one", () => {
  const noId = { code: "1000", date: "20261201", text: "INCOMING - EXT TIME TO OPPOSE FILED" };
  const d1 = ttabFileOf(file({ day: "20261201", body: extension([noId]) }));
  const d2 = ttabFileOf(file({ day: "20261202", body: extension([noId]) }));
  const r = compareBoardActivity(WATCHED, [d1, d2]);
  assert.equal(r.fresh.length, 1);
});

test("the source is unavailable until proved, refuses without a transport, and reads only a serial", async () => {
  const none = usptoTtabWatchSource();
  assert.equal(none.available, false);
  assert.deepEqual(await none.activity(WATCHED, { from: "2026-12-01", to: "2026-12-01" }), { refused: { kind: "unavailable-source", reason: "no-transport" } });
  let calls = 0;
  const src = usptoTtabWatchSource({ fetchDay: async (day) => { calls += 1; return ok(day, extension([EXT_REQUEST])); } });
  assert.deepEqual(await src.activity("7", { from: "2026-12-01", to: "2026-12-01" }), { refused: { kind: "invalid-number", reason: "not-a-serial" } });
  assert.equal(calls, 0);
  const r = await src.activity(WATCHED, { from: "2026-12-01", to: "2026-12-03" }, {});
  assert.equal(calls, 3);
  assert.equal(r.verified, true);
  assert.equal(r.fresh.length, 1);
});

// ── The shared activity shape, TSDR's `proceedings[]` and the product listing ──────────────────────────────────────

test("Board entries become the shared Entry shape: refs scoped to their proceeding, the Board's dates kept, its kind set", () => {
  const f = ttabFileOf(file({ day: "20261203", body: extension([EXT_REQUEST, EXT_GRANTED])
    + opposition([{ id: 1, code: "128", date: "20261203", text: "PENDING, INSTITUTED" }]) }));
  const entries = boardEntriesOf(WATCHED, boardEvidenceFor(WATCHED, f).proceedings);
  const byRef = Object.fromEntries(entries.map((e) => [e.ref, e]));
  // An extension has no proceeding number of its own: keyed by the serial, and its proceeding is null.
  assert.equal(byRef[`EXT:${WATCHED}:1`].board, "extension-request");
  assert.equal(byRef[`EXT:${WATCHED}:1`].proceeding, null);
  assert.deepEqual(byRef[`EXT:${WATCHED}:2`].dates, [{ label: null, date: "2027-03-01", field: "due-date" }]);
  assert.equal(byRef[`EXT:${WATCHED}:2`].board, "extension-decision");
  // Only the Board's own entries: the opposition's entry 1 does not collide with the extension's entry 1, and no entry
  // is made up from a proceeding's type or status.
  assert.deepEqual(entries.map((e) => e.ref), [`EXT:${WATCHED}:1`, `EXT:${WATCHED}:2`, "OPP:91999901:1"]);
  assert.equal(byRef["OPP:91999901:1"].board, "opposition");
  assert.equal(byRef["OPP:91999901:1"].proceeding, "91999901");
  assert.equal(byRef["OPP:91999901:1"].link.href, "https://ttabvue.uspto.gov/ttabvue/v?pno=91999901");
  // The reader names no label for a link or a date: the screen words both. The address and the date stay.
  assert.ok(entries.every((e) => e.link.label === null && e.dates.every((d) => d.label === null)));
  for (const e of entries) for (const k of ["ref", "code", "type", "text", "date", "dates", "proceeding", "document", "board", "link"]) assert.ok(k in e, k);
  for (const e of entries) for (const v of [e.ref, e.code, e.proceeding]) assert.ok(v === null || typeof v === "string");
});

test("a proceeding where the watched filing only pleads against another gives it no entries", () => {
  const f = ttabFileOf(file({ body: proceeding({ number: "91999905", type: "OPP", parties: [{ role: "P", serials: [WATCHED] }, { role: "D", serials: [OTHER] }],
    entries: [{ id: 1, code: "128", date: "20261201", text: "PENDING, INSTITUTED" }] }) }));
  const ev = boardEvidenceFor(WATCHED, f);
  assert.equal(ev.proceedings[0].subject, false);
  assert.deepEqual(boardEntriesOf(WATCHED, ev.proceedings), []);
});

test("a daily part is never complete, even with every day read, and keeps a span with no day read", async () => {
  const days = { "2026-12-01": ok("2026-12-01", extension([EXT_REQUEST])), "2026-12-02": ok("2026-12-02", extension([EXT_GRANTED])) };
  const span = await readBoardDays({ from: "2026-12-01", to: "2026-12-02" }, { fetchDay: transport(days) });
  // A day's file lists only the proceedings that changed: files alone never show a filing's whole Board record.
  const whole = boardPartFromDays(WATCHED, span);
  assert.equal(whole.part, "us-board");
  assert.equal(whole.complete, false);
  // An old caller's unverified inventory claim cannot establish the date coverage began.
  assert.equal(boardPartFromDays(WATCHED, span, { inventoryComplete: true }).complete, false);
  assert.deepEqual(whole.days.unread, []);
  assert.deepEqual([whole.from, whole.through], ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(whole.entries.filter((e) => e.board.startsWith("extension")).map((e) => e.code), ["1000", "1011"]);
  const gap = boardPartFromDays(WATCHED, await readBoardDays({ from: "2026-12-01", to: "2026-12-03" }, { fetchDay: transport(days) }));
  assert.deepEqual(gap.days.unread, [{ day: "2026-12-03", reason: "missing-day" }]);
  // No day of the span read: still a part, every day unread, nothing read through.
  assert.deepEqual(boardPartFromDays(WATCHED, await readBoardDays({ from: "2026-12-05", to: "2026-12-06" }, { fetchDay: transport({}) })), {
    part: "us-board", complete: false, from: "2026-12-05", to: "2026-12-06", through: null,
    days: { read: [], unread: [{ day: "2026-12-05", reason: "missing-day" }, { day: "2026-12-06", reason: "missing-day" }], unbrokenThrough: null },
    entries: [],
  });
  assert.equal(boardPartFromDays(WATCHED, []), null);
  // A quiet span is "nothing found in the files", never "no Board record".
  const quietSpan = await readBoardDays({ from: "2026-12-01", to: "2026-12-01" }, { fetchDay: transport({ "2026-12-01": ok("2026-12-01", "") }) });
  assert.deepEqual([boardPartFromDays(WATCHED, quietSpan).complete, boardPartFromDays(WATCHED, quietSpan).entries], [false, []]);
});

test("an entry with no code, wording or date is dropped", async () => {
  const days = { "2026-12-01": ok("2026-12-01", extension([EXT_REQUEST]).replace("</prosecution-history>", "<prosecution-entry><identifier>9</identifier></prosecution-entry></prosecution-history>")) };
  const part = boardPartFromDays(WATCHED, await readBoardDays({ from: "2026-12-01", to: "2026-12-01" }, { fetchDay: transport(days) }));
  assert.ok(!part.entries.some((e) => e.ref === `EXT:${WATCHED}:9`));
  assert.deepEqual(part.entries.map((e) => e.code), ["1000"]);
});

// An invented multi-status record in the field names of TSDR's API specification, with numbers where it types them so.
const tsdrRecord = (proceedings) => ({ status: { serialNumber: 71 }, ...(proceedings === undefined ? {} : { proceedings }) });
const tsdrProceeding = ({ number = 91999911, typeCode = "OPP", defendants = [71], potentialOpposers = [], plaintiffs = [72], history = [] } = {}) => ({
  proceedingNumber: number, type: "Opposition", typeCode, filingDate: "2026-11-02", status: "Pending", statusCode: "2", statusDate: "2026-11-03",
  defendants: defendants.map((s) => ({ properties: [{ serialNumber: s }] })), plaintiffs: plaintiffs.map((s) => ({ properties: [{ serialNumber: s }] })),
  potentialOpposers: potentialOpposers.map((s) => ({ properties: [{ serialNumber: s }] })), prosecutionHistory: history,
});

test("TSDR's proceedings[]: absent is not read, an empty list is read and empty, numbers become padded strings", () => {
  assert.equal(boardPartFromTsdr(WATCHED, tsdrRecord(undefined)), null);
  assert.deepEqual(tsdrProceedingsOf(tsdrRecord(undefined)), { ok: false, reason: "no-data" });
  assert.deepEqual(tsdrProceedingsOf({ proceedings: "x" }), { ok: false, reason: "malformed" });
  assert.deepEqual(boardPartFromTsdr(WATCHED, tsdrRecord([])), { part: "us-board", complete: true, through: null, entries: [] });
  const part = boardPartFromTsdr(WATCHED, tsdrRecord([tsdrProceeding({ history: [
    { sequenceNum: 1, date: "2026-11-02", description: "PENDING, INSTITUTED", code: "128", dueDate: "2027-01-12", documentUrl: "https://ttabvue.uspto.gov/ttabvue/x" },
  ] })]));
  const byRef = Object.fromEntries(part.entries.map((e) => [e.ref, e]));
  assert.deepEqual(Object.keys(byRef), ["OPP:91999911:1"]);
  assert.equal(byRef["OPP:91999911:1"].proceeding, "91999911");
  assert.deepEqual(byRef["OPP:91999911:1"].dates, [{ label: null, date: "2027-01-12", field: "due-date" }]);
  assert.equal(byRef["OPP:91999911:1"].document, "https://ttabvue.uspto.gov/ttabvue/x");
});

test("TSDR: an extension asked against the watched filing is about it; a potential opposer's own filing is not", () => {
  const ext = (applicants, potentialOpposers) => ({ proceedingNumber: 1, typeCode: "EXT", type: "Extension of Time", statusCode: "2",
    applicants: applicants.map((s) => ({ properties: [{ serialNumber: s }] })), potentialOpposers: potentialOpposers.map((s) => ({ properties: [{ serialNumber: s }] })),
    prosecutionHistory: [{ sequenceNum: 1, date: "2026-12-01", description: "INCOMING - EXT TIME TO OPPOSE FILED", code: "1000" }] });
  const against = boardPartFromTsdr(WATCHED, tsdrRecord([ext([71], [72])]));
  assert.deepEqual(against.entries.filter((e) => e.board !== "other").map((e) => [e.ref, e.board]), [[`EXT:${WATCHED}:1`, "extension-request"]]);
  const pleading = boardPartFromTsdr(WATCHED, tsdrRecord([ext([72], [71])]));
  assert.deepEqual(pleading.entries, []);
});

test("the product listing gives each data day its file; a day it lacks is a missing day", async () => {
  const listed = dailyFilesOf([
    { fileName: "tt261201.zip", fileDataFromDate: "2026-12-01", fileDataToDate: "2026-12-01", fileTypeText: "Data", fileDownloadURI: "u1", fileSize: 10 },
    { fileName: "tt261202.zip", fileDataFromDate: "2026-12-03", fileDataToDate: "2026-12-03", fileTypeText: "Data", fileDownloadURI: "u2" },
    { fileName: "Trademark-TTAB-Documentation-(V1.0).doc", fileDataFromDate: "2025-02-12", fileDataToDate: "2025-02-12", fileTypeText: "Document" },
  ]);
  // A file whose name and data date disagree is not taken for either day.
  assert.deepEqual([...listed.keys()], ["2026-12-01"]);
  const asked = [];
  const fetchDay = fetchDayFromListing(listed, async (f) => { asked.push(f.name); return ok("2026-12-01", ""); });
  const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-02" }, { fetchDay });
  assert.deepEqual(asked, ["tt261201.zip"]);
  assert.deepEqual(files.map((f) => [f.day, f.ok, f.reason ?? null]), [["2026-12-01", true, null], ["2026-12-02", false, "missing-day"]]);
});

// A stored (uncompressed) single-entry ZIP, written by hand, so the archive step is tested with no download.
function storedZip(name, text) {
  const data = Buffer.from(text, "utf8");
  const nameBuf = Buffer.from(name, "utf8");
  const crc = crc32(data) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 10);
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + nameBuf.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + nameBuf.length, 12); end.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, end]);
}

test("a daily archive gives its one XML for the day asked; a wrong name or a broken archive is no read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "board-zip-"));
  try {
    const good = join(dir, "tt261201.zip");
    writeFileSync(good, storedZip("tt261201.xml", file({ day: "20261201", body: extension([EXT_REQUEST]) })));
    const read = await dailyXmlFromZip(good, "2026-12-01");
    assert.equal(read.httpStatus, 200);
    assert.equal(ttabFileOf(read.body).ok, true);
    assert.deepEqual(await dailyXmlFromZip(good, "2026-12-02"), { transport: "archive" });
    const broken = join(dir, "tt261203.zip");
    writeFileSync(broken, Buffer.from("not a zip"));
    assert.deepEqual(await dailyXmlFromZip(broken, "2026-12-03"), { transport: "archive" });
    // End to end on invented input: a listing, the archives, one day missing, and the part that results.
    const listed = dailyFilesOf([
      { fileName: "tt261201.zip", fileDataFromDate: "2026-12-01", fileDataToDate: "2026-12-01", fileTypeText: "Data" },
      { fileName: "tt261203.zip", fileDataFromDate: "2026-12-03", fileDataToDate: "2026-12-03", fileTypeText: "Data" },
    ]);
    const fetchDay = fetchDayFromListing(listed, (f) => dailyXmlFromZip(join(dir, f.name), f.day));
    const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-03" }, { fetchDay });
    assert.deepEqual(files.map((f) => [f.day, f.ok, f.reason ?? null]), [
      ["2026-12-01", true, null], ["2026-12-02", false, "missing-day"], ["2026-12-03", false, "transport"],
    ]);
    const part = boardPartFromDays(WATCHED, files);
    assert.equal(part.complete, false);
    assert.equal(part.through, "2026-12-01");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one preloaded span answers every filing with no request per filing", async () => {
  let calls = 0;
  const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-01" }, { fetchDay: async (day) => { calls += 1; return ok(day, extension([EXT_REQUEST])); } });
  const reader = boardReaderFor(files);
  assert.equal(reader.partFor(WATCHED).entries.some((e) => e.board === "extension-request"), true);
  assert.deepEqual(reader.partFor(OTHER), { part: "us-board", complete: false, from: "2026-12-01", to: "2026-12-01", through: "2026-12-01",
    days: { read: ["2026-12-01"], unread: [], unbrokenThrough: "2026-12-01" }, entries: [] });
  assert.equal(reader.partFor("71"), null);
  assert.equal(calls, 1);
});

test("a correction (000, 791, 792) is kept, marked, in its proceeding's scope", async () => {
  const days = { "2026-12-01": ok("2026-12-01", extension([EXT_REQUEST, { id: 5, code: "000", date: "20261201", text: "DELETE ENTRY" }])
    + opposition([{ id: 5, code: "791", date: "20261201", text: "DELETE ENTRY NUMBER" }])) };
  const files = await readBoardDays({ from: "2026-12-01", to: "2026-12-01" }, { fetchDay: transport(days) });
  const part = boardPartFromDays(WATCHED, files);
  const corrections = part.entries.filter((e) => e.correction);
  assert.deepEqual(corrections.map((e) => [e.code, e.scope, e.ref]), [["000", `EXT:${WATCHED}`, `EXT:${WATCHED}:5`], ["791", "OPP:91999901", "OPP:91999901:5"]]);
  assert.ok(!part.entries.find((e) => e.code === "1000").correction);
  assert.deepEqual(compareBoardActivity(WATCHED, files).fresh.filter((e) => e.correction).map((e) => e.code), ["000", "791"]);
});

test("an extension is found by its number, the serial, whatever side its parties are recorded on", () => {
  const f = ttabFileOf(file({ body: proceeding({ number: WATCHED, type: "EXT", parties: [{ role: "P", serials: [OTHER] }], entries: [EXT_REQUEST] }) }));
  const [ext] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(ext.subject, true);
  assert.deepEqual(boardEntriesOf(WATCHED, [ext]).map((e) => e.board), ["extension-request"]);
});

// ── Prospective alerts: a watch with no earlier Board inventory, from its own start ────────────────────────────────

test("a running watch hears a new request and its later grant; older rows stay background; a missing day stays unread", async () => {
  const START = "2026-12-02";   // this person's start of verified coverage
  const OLD_REQ = { id: 1, code: "1008", date: "20261120", text: "FIRST 30-DAY REQUEST TO EXT TIME TO OPPOSE" };
  const OLD_GRANT = { id: 2, code: "1011", date: "20261121", text: "EXT GRANTED" };
  const ON_START = { id: 3, code: "1003", type: "P", date: "20261202", text: "OBJECTION TO REQ TO EXT TIME TO OPPOSE" };
  const NEW_REQ = { id: 4, code: "1204", date: "20261203", text: "ADD'L 60-DAY REQUEST TO EXT TIME TO OPPOSE" };
  const LATE = { id: 5, code: "1035", type: "N", date: "20261203", text: "LETTER FROM POTENTIAL OPPOSER" };
  const ON_GAP = { id: 6, code: "1020", date: "20261204", text: "OBJECTION TO REQ TO EXT NOTED" };
  const NEW_GRANT = { id: 7, code: "1011", date: "20261205", text: "EXT GRANTED" };
  const pass1 = await readBoardDays({ from: START, to: "2026-12-05" }, { fetchDay: transport({
    "2026-12-02": ok("2026-12-02", ""),
    "2026-12-03": ok("2026-12-03", extension([OLD_REQ, OLD_GRANT, ON_START, NEW_REQ])),
    // 2026-12-04: no file listed
    "2026-12-05": ok("2026-12-05", extension([OLD_REQ, OLD_GRANT, ON_START, NEW_REQ, LATE, ON_GAP, NEW_GRANT])),
  }) });
  const part = boardPartFromDays(WATCHED, pass1);
  // Coverage from the start, never a whole inventory; the missing day stays unread although later days were read.
  assert.equal(part.complete, false);
  assert.deepEqual(part.days, { read: ["2026-12-02", "2026-12-03", "2026-12-05"], unread: [{ day: "2026-12-04", reason: "missing-day" }], unbrokenThrough: "2026-12-03" });
  const timing = Object.fromEntries(part.entries.map((e) => [e.code + "@" + e.date, [boardTiming(e, { coverageFrom: START }), e.publishedOn, e.board]]));
  assert.deepEqual(timing, {
    "1008@2026-11-20": ["before", "2026-12-03", "extension-request"],     // old history: background
    "1011@2026-11-21": ["before", "2026-12-03", "extension-decision"],
    "1003@2026-12-02": ["start-day", "2026-12-03", "other"],              // the start day: no time to place it
    "1204@2026-12-03": ["during", "2026-12-03", "extension-request"],     // the new request
    "1035@2026-12-03": ["late", "2026-12-05", "other"],                   // its own day's file was read without it
    "1020@2026-12-04": ["during", "2026-12-05", "other"],                 // dated on the unread day: not shown late
    "1011@2026-12-05": ["during", "2026-12-05", "extension-decision"],    // the later grant, a decision of its own
  });
  // A request and its grant are two entries, each with its own date; nothing is an opposition; no end date is made up.
  assert.ok(!part.entries.some((e) => e.board === "opposition"));
  assert.ok(part.entries.every((e) => e.dates.length === 0));
  assert.ok(part.entries.every((e) => e.link.href === `https://ttabvue.uspto.gov/ttabvue/v?propno=${WATCHED}`));

  // The late file for 2026-12-04 arrives on the next pass: what it carries was already seen, so nobody hears it twice.
  const first = compareBoardActivity(WATCHED, pass1);
  const pass2 = await readBoardDays({ from: "2026-12-04", to: "2026-12-04" }, { fetchDay: transport({
    "2026-12-04": ok("2026-12-04", extension([OLD_REQ, OLD_GRANT, ON_START, NEW_REQ, ON_GAP])),
  }) });
  const second = compareBoardActivity(WATCHED, pass2, first.seen);
  assert.deepEqual([second.fresh, second.changed, second.unreadDays], [[], [], []]);
  assert.deepEqual(boardPartFromDays(WATCHED, pass2).days.unread, []);
});

test("timing: an undated entry is new evidence that cannot be placed, never background", () => {
  assert.equal(boardTiming({ date: null }, { coverageFrom: "2026-12-02" }), "undated");
  assert.equal(boardTiming({ date: "2026-12-01" }, { coverageFrom: "2026-12-02" }), "before");
});

test("a calendar given with a day left out still shows that day as missing", () => {
  const d1 = ttabFileOf(file({ day: "20261201", body: extension([EXT_REQUEST]) }));
  const d3 = ttabFileOf(file({ day: "20261203", body: extension([EXT_GRANTED]) }));
  const part = boardPartFromDays(WATCHED, [d3, d1]);
  assert.deepEqual([part.from, part.to, part.through], ["2026-12-01", "2026-12-03", "2026-12-03"]);
  assert.deepEqual(part.days, { read: ["2026-12-01", "2026-12-03"], unread: [{ day: "2026-12-02", reason: "missing-day" }], unbrokenThrough: "2026-12-01" });
});

test("a daily result must have a valid date and duplicate reports must agree", () => {
  const first = ttabFileOf(file({ day: "20261201", body: extension([EXT_REQUEST]) }));
  const failed = { ok: false, day: first.day, reason: "transport" };
  for (const files of [[first, failed], [failed, first]]) {
    const part = boardPartFromDays(WATCHED, files);
    assert.deepEqual(part.days.unread, [{ day: first.day, reason: "contradictory" }]);
    assert.deepEqual(part.entries, []);
  }
  assert.deepEqual(boardPartFromDays(WATCHED, [first, structuredClone(first)]), boardPartFromDays(WATCHED, [first]));
  for (const day of [undefined, "2026-02-31"]) {
    assert.deepEqual(boardPartFromDays(WATCHED, [{ ...first, day }]), { part: "us-board", failed: true, reason: "malformed" });
  }
});

test("a code, type or role named like an object's own property is no code of ours", () => {
  const f = ttabFileOf(file({ body: proceeding({ number: "91999930", type: "constructor", parties: [{ role: "constructor", serials: [WATCHED] }],
    entries: [{ id: 1, code: "constructor", type: "toString", date: "20261201", text: "AN ENTRY" }] })
    + extension([{ id: 2, code: "hasOwnProperty", date: "20261201", text: "ANOTHER ENTRY" }]) }));
  const [odd, ext] = boardEvidenceFor(WATCHED, f).proceedings;
  assert.equal(odd.kind, "unknown");
  assert.deepEqual(f.proceedings[0].parties.map((p) => p.role), [null]);
  assert.equal(odd.side, "unknown");
  assert.equal(ext.entries[0].kind, null);
  const entries = boardEntriesOf(WATCHED, [ext]);
  assert.deepEqual(entries.map((e) => e.board), ["other"]);
  // Every value is plain data: nothing reaches the saved record as a function.
  assert.doesNotThrow(() => JSON.stringify(boardPartFromDays(WATCHED, [f])));
  assert.equal(JSON.stringify(JSON.parse(JSON.stringify(entries))), JSON.stringify(entries));
});

test("a good day with one entry that cannot be kept keeps its valid entries and stays unproved", async () => {
  const bad = "<prosecution-entry><identifier>9</identifier></prosecution-entry></prosecution-history>";
  const days = {
    "2026-12-01": ok("2026-12-01", extension([EXT_REQUEST])),
    "2026-12-02": ok("2026-12-02", extension([EXT_REQUEST, EXT_GRANTED]).replace("</prosecution-history>", bad)),
    "2026-12-03": ok("2026-12-03", extension([EXT_REQUEST, EXT_GRANTED])),
  };
  const part = boardPartFromDays(WATCHED, await readBoardDays({ from: "2026-12-01", to: "2026-12-03" }, { fetchDay: transport(days) }));
  assert.deepEqual(part.days, { read: ["2026-12-01", "2026-12-03"], unread: [{ day: "2026-12-02", reason: "invalid-entry" }], unbrokenThrough: "2026-12-01" });
  // The valid entries of that day are kept, first seen that day; the dropped one is not invented.
  assert.deepEqual(part.entries.map((e) => [e.code, e.publishedOn]), [["1000", "2026-12-01"], ["1011", "2026-12-02"]]);
  assert.ok(!part.entries.some((e) => e.ref === `EXT:${WATCHED}:9`));
  // The grant is dated on that unproved day: nothing says it was published late.
  assert.equal(part.entries[1].publishedLate, false);
  assert.equal(part.through, "2026-12-03");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the US document list on invented replies in the shape the office's document metadata takes; no network
//
// A WATCH READS EACH FILING'S DOCUMENTS FROM ONE GROUPED LIST, AND NEVER TAKES SILENCE FOR "NO DOCUMENTS".
//
// One reply answers several serials, each row naming its own. Rows are sorted to their filing by that serial alone; a
// serial with no rows is not read; a row with no serial, a repeated row or a link off the office's domain leaves the
// lists incomplete. A new document is news even when nothing else moved, and the same document read again is not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { documentPartsOf } from "../watch/sources/uspto-tsdr-documents.mjs";
import { newFiling, follow, afterCheck, recordActivity } from "../watch/filing-state.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const doc = ({ sn = "00000077", mail = "2026-11-02-05:00", scan = "2026-11-02T10:15:00.000-05:00", pages = 2, type = "NFIN",
  words = "Offc Action Outgoing", category = "OUTGOING", links = null, omitSerial = false }) => `<Document>`
  + (omitSerial ? "" : `<SerialNumber>${sn}</SerialNumber>`)
  + `<MailRoomDate>${mail}</MailRoomDate><ScanDateTime>${scan}</ScanDateTime><TotalPageQuantity>${pages}</TotalPageQuantity>`
  + `<DocumentTypeCode>${type}</DocumentTypeCode><DocumentTypeDescriptionText>${words}</DocumentTypeDescriptionText>`
  + `<CategoryTypeCode>${category}</CategoryTypeCode><CategoryTypeCodeDescriptionText>${category}</CategoryTypeCodeDescriptionText>`
  + `<UrlPathList>${(links ?? Array.from({ length: pages }, (_, i) => `https://tsdr.uspto.gov/documents/${sn}-${type}-${scan.slice(0, 10)}-${i + 1}.pdf?a=1&amp;b=2`)).map((u) => `<UrlPath>${u}</UrlPath>`).join("")}</UrlPathList>`
  + `</Document>`;
const list = (...rows) => `<?xml version="1.0" encoding="UTF-8"?><DocumentList>${rows.join("")}</DocumentList>`;

const ACTION = {};
const SPEC = { mail: "2026-11-20-05:00", scan: "2026-11-20T08:00:00.000-05:00", type: "SPE", words: "Specimen", category: "INCOMING", pages: 1 };
const RESPONSE = { mail: "2026-11-20-05:00", scan: "2026-11-20T09:30:00.000-05:00", type: "RFR", words: "Response to Office Action", category: "INCOMING", pages: 3 };

test("one reply for two serials gives each its own list, sorted by each row's serial and nothing else", () => {
  const parts = documentPartsOf(list(doc({ sn: "00000077" }), doc({ sn: "00000088", ...SPEC }), doc({ sn: "00000077", ...RESPONSE })), ["00000077", "00000088"]);
  assert.deepEqual([...parts.keys()].sort(), ["00000077", "00000088"]);
  const a = parts.get("00000077");
  assert.deepEqual([a.part, a.complete, a.entries.length], ["us-documents", true, 2]);
  assert.deepEqual(a.entries[1], { ref: null, code: "RFR", type: "INCOMING", text: "Response to Office Action", date: "2026-11-20",
    stamp: "2026-11-20T09:30:00.000-05:00|3", link: { href: "https://tsdr.uspto.gov/documents/00000077-RFR-2026-11-20-1.pdf?a=1&b=2" } });
});

test("a requested serial with no rows is not read, and a reply that is no list reads nothing", () => {
  assert.equal(documentPartsOf(list(doc({})), ["00000077", "00000088"]).has("00000088"), false);
  assert.equal(documentPartsOf("<html>error</html>", ["00000077"]).size, 0);
  assert.equal(documentPartsOf(list(doc({})).replace("</DocumentList>", ""), ["00000077"]).size, 0, "a cut-off reply");
  assert.equal(documentPartsOf(null, ["00000077"]).size, 0);
});

test("a row without a serial, a cut-off serial, a repeated row or a link off the office's domain leaves the list incomplete", () => {
  // "88" is not 00000088: a shortened serial could be any filing's, the one asked for included.
  const cut = documentPartsOf(list(doc({ sn: "00000088" }), doc({ sn: "88", ...SPEC })), ["00000088"]).get("00000088");
  assert.deepEqual([cut.complete, cut.entries.length], [false, 1]);
  // A row naming a serial nobody asked for, or two serials, is not the reply asked for.
  const foreign = documentPartsOf(list(doc({}), doc({ sn: "00000099" })), ["00000077"]);
  assert.deepEqual([[...foreign.keys()], foreign.get("00000077").complete], [["00000077"], false]);
  const two = documentPartsOf(list(doc({}), doc({ ...SPEC }).replace("<SerialNumber>00000077</SerialNumber>", "<SerialNumber>00000077</SerialNumber><SerialNumber>00000088</SerialNumber>")), ["00000077", "00000088"]);
  assert.deepEqual([two.get("00000077").complete, two.get("00000077").entries.length, two.has("00000088")], [false, 1, false]);
  // Fewer page links than the row's own page count: that filing's list is incomplete, the other's is not.
  const short = documentPartsOf(list(doc({ pages: 3, links: ["https://tsdr.uspto.gov/documents/a.pdf"] }), doc({ sn: "00000088" })), ["00000077", "00000088"]);
  assert.deepEqual([short.get("00000077").complete, short.get("00000088").complete], [false, true]);
  const badDate = documentPartsOf(list(doc({ mail: "20 Nov" })), ["00000077"]).get("00000077");
  assert.equal(badDate.entries[0].date, "20 Nov", "left as it came, for activity.mjs to refuse");
  assert.equal(documentPartsOf(list(doc({}), doc({ omitSerial: true })), ["00000077"]).get("00000077").complete, false);
  const twice = documentPartsOf(list(doc({}), doc({})), ["00000077"]).get("00000077");
  assert.deepEqual([twice.complete, twice.entries.length], [false, 1]);
  const off = documentPartsOf(list(doc({ links: ["https://example.invalid/x.pdf"] })), ["00000077"]).get("00000077");
  assert.deepEqual([off.complete, off.entries[0].link], [false, null]);
});

test("a new document is news with no status or history change; the same list again, reordered, is not", () => {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: "2026-12-01T09:00:00.000Z" });
  ({ filing: f } = follow(f, "w-a", { now: new Date("2026-12-01T09:00:00Z") }));
  const step = (rows, h) => recordActivity(f, { source: "uspto-tsdr-batch", ...documentPartsOf(list(...rows), ["00000077"]).get("00000077") }, { now: new Date(Date.UTC(2026, 11, 1, 9 + h)) });
  let r = step([doc(ACTION)], 1);
  assert.deepEqual(r.newEvents, [], "the first whole list is the baseline");
  f = r.filing;
  r = step([doc(ACTION), doc(SPEC), doc(RESPONSE)], 2);
  assert.deepEqual(r.newEvents.map((e) => [e.kind, e.part, e.entries.length]), [["activity", "us-documents", 2]], "two documents the same day are two");
  f = r.filing;
  r = step([doc(RESPONSE), doc(ACTION), doc(SPEC)], 3);
  assert.deepEqual(r.newEvents, []);
  // A document whose links moved is still the same document: its type, mail date, scan time and pages say so.
  r = step([doc(ACTION), doc({ ...SPEC, links: ["https://tsdr.uspto.gov/elsewhere/1.pdf"] }), doc(RESPONSE)], 4);
  assert.deepEqual(r.newEvents, []);
});

test("documents are recorded apart from the status: a status pass never marks them unverified, and a failed one never loses them", () => {
  let f = newFiling({ office: "US", number: "00000077", source: "uspto-tsdr", at: "2026-12-01T09:00:00.000Z" });
  ({ filing: f } = follow(f, "w-a", { now: new Date("2026-12-01T09:00:00Z") }));
  const docs = (rows, t) => recordActivity(f, { source: "uspto-tsdr", ...documentPartsOf(list(...rows), ["00000077"]).get("00000077") }, { now: new Date(t) });
  const status = (t) => ({ ok: true, office: "US", applicationNumber: "00000077", source: "uspto-tsdr", statusKey: "641", status: { code: "641" },
    readAt: t, activity: null, activityExpected: ["us-prosecution"] });
  ({ filing: f } = docs([doc(ACTION)], "2026-12-01T10:00:00Z"));
  ({ filing: f } = afterCheck(f, status("2026-12-01T10:00:00.000Z"), { now: new Date("2026-12-01T10:00:00Z"), intervalMs: HOUR_MS }));
  assert.equal(f.activity["us-documents"].unverifiedSince, null, "a whole document list stays verified through the status pass");
  // The status read is refused; the document read goes on and is recorded.
  ({ filing: f } = afterCheck(f, { ok: false, kind: "denied", httpStatus: 401 }, { now: new Date("2026-12-01T11:00:00Z"), intervalMs: HOUR_MS }));
  assert.ok(f.interruption, "the status interruption is as before");
  const r = docs([doc(ACTION), doc(SPEC)], "2026-12-01T13:00:00Z");
  assert.deepEqual(r.newEvents.map((e) => [e.kind, e.part, e.entries.length]), [["activity", "us-documents", 1]]);
  assert.ok(r.filing.interruption);
  // A serial the document reply left out is recorded as not read: kept, and unverified.
  const missed = recordActivity(r.filing, { source: "uspto-tsdr", part: "us-documents", failed: true }, { now: new Date("2026-12-01T14:00:00Z") });
  assert.equal(missed.filing.activity["us-documents"].unverifiedSince, "2026-12-01T14:00:00.000Z");
  assert.equal(missed.filing.activity["us-documents"].entries.length, 2);
  assert.deepEqual(missed.newEvents, []);
});

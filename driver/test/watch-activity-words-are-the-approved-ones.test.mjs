// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the approved activity words on invented entries; pure
//
// A NOTICE AND THE FILING PAGE USE THE SAME WORDS FOR OFFICE ACTIVITY.
//
// Each line is the office's date and wording with the approved labels; Due only before a date whose provenance is
// the Board's due date; first seen only from the Board's file day, or for an earlier entry the day it was first seen;
// coverage as "checked from" only while a source has no gap or failure, else its "not checked" lines, never both.
// A notice carries the gap and failure lines alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { activityWords, coverageLines } from "../watch/activity-words.mjs";

const SERIAL = "00000077";

test("history, document and Board lines carry the office's date and words with the approved labels", () => {
  assert.equal(activityWords({ part: "us-prosecution", date: "2026-12-14", text: "TEAS VOLUNTARY AMENDMENT RECEIVED" }).message,
    "14 Dec 2026 · TEAS VOLUNTARY AMENDMENT RECEIVED");
  assert.equal(activityWords({ part: "us-documents", date: "2026-12-16", text: "Specimen" }).message, "16 Dec 2026 · Document · Specimen");
  const opp = activityWords({ part: "us-board", ref: "OPP:91000001:3", proceeding: "91000001", date: "2026-12-11", text: "INSTITUTED",
    link: { href: "https://ttabvue.uspto.gov/ttabvue/v?pno=91000001" } }, { serial: SERIAL });
  assert.equal(opp.message, "11 Dec 2026 · Board · Opposition 91000001 · INSTITUTED");
  assert.deepEqual(opp.displayLinks, [{ label: "Board record", href: "https://ttabvue.uspto.gov/ttabvue/v?pno=91000001" }]);
  // An extension's number is the serial: it is never shown. An undated entry starts at "Board".
  assert.equal(activityWords({ part: "us-board", ref: `EXT:${SERIAL}:1`, text: "EXTENSION OF TIME GRANTED", publishedOn: "2026-12-15" }, { serial: SERIAL }).message,
    "Board · Extension of time to oppose · EXTENSION OF TIME GRANTED · first seen 15 Dec 2026");
});

test("Due only before a date whose provenance is the Board's due date, never by its label", () => {
  const grant = { part: "us-board", ref: `EXT:${SERIAL}:2`, date: "2026-12-15", text: "EXTENSION OF TIME GRANTED" };
  assert.equal(activityWords({ ...grant, dates: [{ label: null, date: "2027-01-08", field: "due-date" }] }, { serial: SERIAL }).message,
    "15 Dec 2026 · Board · Extension of time to oppose · EXTENSION OF TIME GRANTED · Due 8 Jan 2027");
  for (const dates of [[{ label: "due-date", date: "2027-01-08" }], [{ label: "Due", date: "2027-01-08" }], []]) {
    assert.doesNotMatch(activityWords({ ...grant, dates }, { serial: SERIAL }).message, /Due/);
  }
});

test("first seen comes from the Board's file day, or for an earlier entry the day it was first seen; never from ordering", () => {
  const row = { part: "us-board", ref: "OPP:91000001:4", proceeding: "91000001", date: "2026-03-09", text: "MOTION" };
  assert.match(activityWords({ ...row, publishedOn: "2026-03-10" }).message, /first seen 10 Mar 2026$/);
  assert.doesNotMatch(activityWords({ ...row, publishedOn: "2026-03-09" }).message, /first seen/);
  assert.doesNotMatch(activityWords({ ...row, late: true }, { firstSeenAt: "2026-12-17T09:00:00Z" }).message, /first seen/, "late orders, it says nothing");
  assert.match(activityWords({ ...row, background: true }, { firstSeenAt: "2026-12-17T09:00:00Z" }).message, /first seen 17 Dec 2026$/);
});

test("coverage: checked from only without a gap or failure, never beside not checked; a notice carries the gaps alone", () => {
  assert.deepEqual(coverageLines("us-board", { from: "2026-12-10" }), ["Board entries checked from 10 Dec 2026."]);
  const board = { from: "2026-12-10", missing: [{ from: "2026-12-11", to: "2026-12-12" }], unverifiedSince: "2026-12-13T06:00:00Z" };
  assert.deepEqual(coverageLines("us-board", board), ["Board entries not checked for 11–12 Dec 2026."]);
  assert.deepEqual(coverageLines("us-board", board, { warningsOnly: true }), ["Board entries not checked for 11–12 Dec 2026."]);
  assert.deepEqual(coverageLines("us-board", { from: "2026-12-10", missing: [{ from: "2026-11-30", to: "2026-12-02" }] }, { warningsOnly: true }),
    ["Board entries not checked for 30 Nov 2026–2 Dec 2026."]);
  const history = { firstCompleteAt: "2026-12-10T09:00:00Z", lastCompleteAt: "2026-12-12T09:00:00Z", unverifiedSince: "2026-12-14T09:00:00Z" };
  assert.deepEqual(coverageLines("us-prosecution", history), ["Office history not checked since 14 Dec 2026."]);
  assert.deepEqual(coverageLines("us-prosecution", { firstCompleteAt: "2026-12-10T09:00:00Z", lastCompleteAt: "2026-12-12T09:00:00Z" }),
    ["Office history checked from 10 Dec 2026."]);
  assert.deepEqual(coverageLines("us-prosecution", history, { warningsOnly: true }), ["Office history not checked since 14 Dec 2026."]);
  assert.deepEqual(coverageLines("us-documents", {}), ["Documents not checked."]);
  assert.deepEqual(coverageLines("us-documents", { unverifiedSince: "2026-12-14T09:00:00Z" }), ["Documents not checked."], "a failed first attempt was never checked");
  assert.deepEqual(coverageLines("us-board", {}, { warningsOnly: true }), []);
});

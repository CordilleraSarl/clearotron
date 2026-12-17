// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the Board's list read forward from a day, on invented daily parts; a temporary workspace; no network
//
// A WATCH TELLS NEW BOARD ACTIVITY FROM THE DAY IT STARTED, WITHOUT AN INVENTORY OF WHAT CAME BEFORE.
//
// The Board publishes each day the proceedings that changed, each with its whole history. So a watch learns of a new
// request and of the later order on it as they come, while the filing's older Board record stays unknown. Rows dated
// before coverage started are kept as background and told to nobody; a row dated within coverage is told once, to each
// person who was following on its date, however late its file arrives; a day with no file stays a named gap while later
// days are verified; and the status goes on being checked whatever the Board's files do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { recordActivity, afterCheck } from "../watch/filing-state.mjs";
import { startWatch, viewOf } from "../watch/watches.mjs";
import { filingFile, load, save, watchFile, withFilingLock } from "../watch/store.mjs";
import { owedWatchNotices } from "../watch/notices.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const SERIAL = "00000077";
const statusRead = (at, code = "686") => ({ ok: true, office: "US", applicationNumber: SERIAL, kind: "application", mark: "Taveroq", owners: [], classes: [],
  status: { text: "Published for opposition", code, date: "2026-11-24" }, statusKey: code, source: "uspto-tsdr", readAt: at.toISOString(),
  officeRecord: { label: "USPTO", href: `https://tsdr.uspto.gov/#caseNumber=${SERIAL}&caseType=SERIAL_NO&searchType=statusSearch` },
  history: null, limitations: ["latest-status-only"], activity: null, activityExpected: ["us-prosecution"] });

// An invented opposition with history from last year, and an extension of time asked for and granted this month.
const OLD1 = { ref: "91000001/1", code: "1006", text: "NOTICE OF OPPOSITION", date: "2025-06-02", proceeding: "91000001", type: "OPP", board: "opposition" };
const OLD2 = { ref: "91000001/2", code: "128", text: "INSTITUTED", date: "2025-06-03", proceeding: "91000001", type: "OPP", board: "opposition" };
const NEWOPP = { ref: "91000001/3", code: "1120", text: "STIPULATED MOTION", date: "2026-12-13", proceeding: "91000001", type: "OPP", board: "other",
  link: { href: "https://ttabvue.uspto.gov/ttabvue/v?pno=91000001&pty=OPP" } };
const REQ = { ref: "EXT/1", code: "1009", text: "FIRST 90-DAY REQUEST FOR EXTENSION OF TIME TO OPPOSE", date: "2026-12-13", type: "EXT", board: "extension-request" };
const ONSTART = { ref: "EXT/2", code: "1204", text: "ADDITIONAL 60-DAY REQUEST FOR EXTENSION OF TIME", date: "2026-12-14", type: "EXT", board: "extension-request" };
const GRANT = { ref: "EXT/3", code: "1011", text: "EXTENSION OF TIME GRANTED", date: "2026-12-15", type: "EXT", board: "extension-decision" };
const LATE = { ref: "91000002/1", code: "128", text: "INSTITUTED", date: "2026-12-11", proceeding: "91000002", type: "OPP", board: "opposition" };

const at = (iso) => new Date(iso);
const anna = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true };
const ben = { account: "sample-works", organisation: null, email: "ben@example.invalid", emailVerified: true };

/** One pass's Board part for the filing, recorded under the filing's lock as a pass would, and saved to disk. */
async function board(root, key, part, now) {
  return withFilingLock(root, key, (file) => {
    const r = recordActivity(load(file), { source: "ttab-daily", part: "us-board", complete: false, entries: [], ...part }, { now: at(now) });
    save(file, r.filing);
    return r.newEvents;
  });
}
const viewFor = (root, w) => viewOf(load(filingFile(root, w.filingKey)), load(watchFile(root, w)));
const told = (v) => v.events.filter((e) => e.kind === "activity" && e.owed).flatMap((e) => e.items.map((i) => i.code));
const shownOnly = (v) => v.events.filter((e) => e.kind === "activity" && !e.owed).flatMap((e) => e.items.map((i) => i.code));

test("new Board activity is told from each person's start, old history is background, and a day without a file stays a gap", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-board-"));
  try {
    const a = (await startWatch(root, anna, { read: statusRead(at("2026-12-10T09:00:00Z")), now: at("2026-12-10T09:00:00Z"), intervalMs: HOUR_MS })).started;
    const key = a.filingKey;

    // Files for 10 to 13 December; none is listed for 11 and 12. The changed opposition brings its whole history.
    const first = await board(root, key, { from: "2026-12-10", through: "2026-12-13", missing: [{ from: "2026-12-11", to: "2026-12-12" }],
      entries: [OLD1, OLD2, NEWOPP, REQ] }, "2026-12-14T06:00:00Z");
    assert.deepEqual(first.map((e) => [e.entries.length, e.owedTo.length]), [[2, 1]], "the new entry and the request; the 2025 history is nobody's news");
    let f = load(filingFile(root, key));
    const kept = f.activity["us-board"];
    assert.deepEqual(kept.entries.filter((e) => e.background).map((e) => e.date), ["2025-06-02", "2025-06-03"]);
    assert.deepEqual([kept.span.from, kept.through, kept.missing], ["2026-12-10", "2026-12-13", [{ from: "2026-12-11", to: "2026-12-12" }]]);

    // Ben starts on the 14th. The status goes on being read and changing, whatever the Board's files do.
    const b = (await startWatch(root, ben, { read: statusRead(at("2026-12-14T10:00:00Z")), now: at("2026-12-14T10:00:00Z"), intervalMs: HOUR_MS })).started;
    await withFilingLock(root, key, (file) => {
      const r = afterCheck(load(file), statusRead(at("2026-12-15T12:00:00Z"), "688"), { now: at("2026-12-15T12:00:00Z"), intervalMs: HOUR_MS });
      save(file, r.filing);
      assert.deepEqual(r.newEvents.filter((e) => e.kind === "change").map((e) => e.owedTo.length), [2]);
    });

    // The files for the 14th and 15th: the grant, a request dated Ben's start day, and the request again with its history.
    const second = await board(root, key, { from: "2026-12-14", through: "2026-12-15", entries: [OLD1, OLD2, NEWOPP, REQ, ONSTART, GRANT] }, "2026-12-16T06:00:00Z");
    assert.deepEqual(second.map((e) => [e.entries.length, e.owedTo.length]), [[2, 2]]);
    // The same file again is nothing new.
    assert.deepEqual(await board(root, key, { from: "2026-12-15", through: "2026-12-15", entries: [OLD1, OLD2, NEWOPP, REQ, ONSTART, GRANT] }, "2026-12-16T07:00:00Z"), []);

    // The file for the 11th is listed late: its entry is news once, owed to Anna, who was following on the 11th, and
    // shown to Ben as what came before his start. The 12th is still a gap, though later days are verified.
    const third = await board(root, key, { from: "2026-12-11", through: "2026-12-11", entries: [LATE] }, "2026-12-17T06:00:00Z");
    assert.deepEqual(third.map((e) => [e.entries.length, e.owedTo, e.late.length]), [[1, [a.id], 1]]);
    f = load(filingFile(root, key));
    assert.deepEqual(f.activity["us-board"].missing, [{ from: "2026-12-12", to: "2026-12-12" }]);
    assert.ok(f.activity["us-board"].unverifiedSince, "a day without a file keeps the list unverified");

    // What each person sees, read back from disk as a restarted worker would.
    const va = viewFor(root, a), vb = viewFor(root, b);
    assert.deepEqual(told(va), ["1120", "1009", "1204", "1011", "128"]);
    assert.deepEqual(told(vb), ["1204", "1011"]);
    assert.deepEqual(shownOnly(vb), ["128"], "the late file's entry is shown to Ben, never as news");
    const late = vb.events.flatMap((e) => e.items ?? []).find((i) => i.code === "128");
    assert.deepEqual([late.beforeStart, late.late, late.date, late.publishedOn], [true, true, "2026-12-11", "2026-12-11"]);
    const onStart = vb.events.flatMap((e) => e.items ?? []).find((i) => i.code === "1204");
    assert.deepEqual([onStart.onStartDay, onStart.beforeStart, onStart.date, onStart.publishedOn], [true, false, "2026-12-14", "2026-12-15"],
      "an entry dated the start day keeps that day, and is never placed before or after the start within it");
    assert.ok(!vb.events.some((e) => e.kind === "activity" && e.items.some((i) => i.background)), "old history is nobody's news");
    // Anna sees the 2025 rows, first seen while she followed, as earlier record; Ben has them in his starting point.
    assert.deepEqual(va.earlier.map((i) => [i.date, i.beforeStart, i.background]), [["2025-06-02", true, true], ["2025-06-03", true, true]]);
    assert.deepEqual(vb.earlier, []);
    assert.deepEqual(vb.startedActivity.parts["us-board"].entries.filter((e) => e.background).map((e) => e.date), ["2025-06-02", "2025-06-03"]);
    // Coverage is each person's own: from the day they started, with only the gaps since then.
    assert.deepEqual(va.coverage["us-board"], { complete: false, lastCompleteAt: null, unverifiedSince: f.activity["us-board"].unverifiedSince,
      from: "2026-12-10", through: "2026-12-15", missing: [{ from: "2026-12-12", to: "2026-12-12" }] });
    assert.deepEqual(vb.coverage["us-board"], { complete: false, lastCompleteAt: null, unverifiedSince: null, from: "2026-12-14", through: "2026-12-15", missing: [] });

    // A request stays a request and an order an order; no end of an extended period is made up; the source is linked.
    const items = va.events.flatMap((e) => e.items ?? []);
    assert.deepEqual(items.filter((i) => i.type === "EXT").map((i) => [i.board, i.dates]),
      [["extension-request", []], ["extension-request", []], ["extension-decision", []]]);
    assert.equal(items.find((i) => i.code === "1120").link.href, NEWOPP.link.href);
    assert.equal(va.status.code, "688");
    assert.deepEqual(va.unread.length, 4, "the status change and three activity events, one of them the late file's");

    // Nothing here is handed to the outbox: no notice kind exists for activity on this branch.
    const pairs = [a, b].map((w) => ({ filing: f, watch: load(watchFile(root, w)) }));
    assert.deepEqual(owedWatchNotices(pairs, { deliverySince: "2026-12-01T00:00:00.000Z" }).filter((n) => n.deliverable && n.kind === "watch-activity"), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a Board correction is owed to whoever was told of its proceeding through the history, the Board's twin being no news", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-board-"));
  try {
    const a = (await startWatch(root, anna, { read: statusRead(at("2026-12-10T09:00:00Z")), now: at("2026-12-10T09:00:00Z"), intervalMs: HOUR_MS })).started;
    const key = a.filingKey;
    const list = async (part, entries, now) => withFilingLock(root, key, (file) => {
      const r = recordActivity(load(file), { source: part === "us-board" ? "ttab-daily" : "uspto-tsdr", part, complete: part !== "us-board", entries,
        ...(part === "us-board" ? { from: now.slice(0, 10), through: now.slice(0, 10) } : {}) }, { now: at(now) });
      save(file, r.filing);
      return r.newEvents;
    });
    await list("us-prosecution", [], "2026-12-10T10:00:00Z");
    await list("us-board", [], "2026-12-10T10:00:00Z");
    const row = { code: "1120", text: "STIPULATED MOTION", date: "2026-12-11", proceeding: "91000001" };
    assert.deepEqual((await list("us-prosecution", [row], "2026-12-11T10:00:00Z")).map((e) => e.owedTo), [[a.id]]);
    assert.deepEqual(await list("us-board", [{ ...row, ref: "91000001/3", type: "OPP", board: "other" }], "2026-12-11T11:00:00Z"), [], "the twin");
    const fix = { ref: "91000001/4", code: "000", text: "DELETE ENTRY", date: "2026-12-12", proceeding: "91000001", type: "OPP", board: "other", correction: true };
    const r = await list("us-board", [{ ...row, ref: "91000001/3", type: "OPP", board: "other" }, fix], "2026-12-12T11:00:00Z");
    assert.deepEqual(r.map((e) => [e.correction, e.owedTo]), [[true, [a.id]]]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("an undated Board entry arriving with its proceeding is shown, never news; one in a known proceeding is news", () => {
  let f = filingWith({ "w-a": "2026-12-10T09:00:00.000Z" });
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", complete: false, from: "2026-12-10", through: "2026-12-10", entries: [] }, { now: at("2026-12-11T06:00:00Z") }));
  const undated = { ref: "91000001/9", code: "999", text: "PAPER RECEIVED", proceeding: "91000001", board: "other", link: { href: "https://ttabvue.uspto.gov/ttabvue/v?pno=91000001" },
    dates: [{ date: "2027-01-08" }] };
  const r = recordActivity(f, { source: "ttab-daily", part: "us-board", complete: false, from: "2026-12-11", through: "2026-12-13", entries: [undated] }, { now: at("2026-12-14T06:00:00Z") });
  assert.deepEqual(r.newEvents, [], "a whole-history file's undated row is never mailed as news");
  const kept = r.filing.activity["us-board"].entries[0];
  assert.deepEqual([kept.background, kept.link.label, kept.dates], [true, null, [{ label: null, date: "2027-01-08" }]]);
  assert.deepEqual(viewOf(r.filing, personOn("w-a", "2026-12-10")).earlier.map((i) => i.code), ["999"], "shown as earlier record");
  // In a proceeding already on the record, a later undated entry with a new key is news, owed to everyone, undated.
  const again = { ...undated, ref: "91000001/10", code: "998", text: "PAPER RECEIVED" };
  const r2 = recordActivity(r.filing, { source: "ttab-daily", part: "us-board", complete: false, from: "2026-12-14", through: "2026-12-14", entries: [undated, again] }, { now: at("2026-12-15T06:00:00Z") });
  assert.deepEqual(r2.newEvents.map((e) => [e.owedTo, e.entries.length]), [[["w-a"], 1]]);
  const line = viewOf(r2.filing, personOn("w-a", "2026-12-10")).events.flatMap((e) => e.items ?? [])[0];
  assert.deepEqual([line.code, line.date, line.publishedOn], ["998", null, "2026-12-14"], "never given the file's day as its date");
});

test("a Board read that could not run leaves every person's coverage unverified, until the next span read", () => {
  let f = filingWith({ "w-a": "2026-12-10T09:00:00.000Z", "w-b": "2026-12-14T09:00:00.000Z" });
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-10", through: "2026-12-15", entries: [] }, { now: at("2026-12-16T06:00:00Z") }));
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", failed: true }, { now: at("2026-12-17T06:00:00Z") }));
  const failedAt = at("2026-12-17T06:00:00Z").toISOString();
  for (const [id, day] of [["w-a", "2026-12-10"], ["w-b", "2026-12-14"]]) {
    const c = viewOf(f, personOn(id, day)).coverage["us-board"];
    assert.deepEqual([c.unverifiedSince, c.failedSince, c.through], [failedAt, failedAt, "2026-12-15"], id);
  }
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-16", through: "2026-12-16", entries: [] }, { now: at("2026-12-17T07:00:00Z") }));
  const c = viewOf(f, personOn("w-b", "2026-12-14")).coverage["us-board"];
  assert.deepEqual([c.unverifiedSince, c.failedSince, c.through], [null, undefined, "2026-12-16"]);
});

test("a person who started before the first readable day hears of a late file for their start day once", () => {
  let f = filingWith({ "w-a": "2026-12-10T09:00:00.000Z" });
  // The first part starts on the follower's start day, its first two days unread.
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-10", through: "2026-12-12",
    days: { unread: [{ day: "2026-12-10", reason: "missing-day" }, { day: "2026-12-11", reason: "missing-day" }] }, entries: [] }, { now: at("2026-12-13T06:00:00Z") }));
  const row = { ref: "EXT/1", code: "1009", text: "FIRST 90-DAY REQUEST FOR EXTENSION OF TIME TO OPPOSE", date: "2026-12-10", type: "EXT", board: "extension-request" };
  const r = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-10", through: "2026-12-10", entries: [row] }, { now: at("2026-12-14T06:00:00Z") });
  assert.deepEqual(r.newEvents.map((e) => e.owedTo), [["w-a"]], "owed once to the person following on its date");
  assert.deepEqual(r.filing.activity["us-board"].missing, [{ from: "2026-12-11", to: "2026-12-11" }]);
  assert.deepEqual(recordActivity(r.filing, { source: "ttab-daily", part: "us-board", from: "2026-12-10", through: "2026-12-10", entries: [row] }, { now: at("2026-12-15T06:00:00Z") }).newEvents, []);
});

test("a Board entry number that comes back with other content is kept beside the first and told to nobody", () => {
  let f = filingWith({ "w-a": "2026-12-10T09:00:00.000Z" });
  const first = { ref: "OPP:91000001:3", code: "1120", text: "STIPULATED MOTION", date: "2026-12-11", proceeding: "91000001", board: "opposition" };
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-10", to: "2026-12-11", entries: [first] }, { now: at("2026-12-12T06:00:00Z") }));
  const again = { ...first, code: "1121", text: "OTHER MOTION", date: "2026-12-12" };
  const r = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-12", to: "2026-12-12", entries: [again] }, { now: at("2026-12-13T06:00:00Z") });
  assert.deepEqual(r.newEvents, []);
  assert.deepEqual(r.filing.activity["us-board"].entries.map((e) => [e.code, e.renumbered ?? false]), [["1120", false], ["1121", true]]);
});

test("a Board list with an entry refused as malformed proves none of its days, and keeps its valid entries", () => {
  let f = filingWith({ "w-a": "2026-12-10T09:00:00.000Z" });
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-10", to: "2026-12-10", entries: [] }, { now: at("2026-12-11T06:00:00Z") }));
  const good = { ref: "EXT:00000077:1", code: "1009", text: "FIRST 90-DAY REQUEST FOR EXTENSION OF TIME TO OPPOSE", date: "2026-12-11", type: "EXT", board: "extension-request" };
  const r = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-11", to: "2026-12-12", entries: [good, { ref: "EXT:00000077:2", date: "not a day" }] },
    { now: at("2026-12-13T06:00:00Z") });
  assert.deepEqual(r.newEvents.map((e) => e.entries.length), [1], "the valid entry is told");
  assert.deepEqual(r.filing.activity["us-board"].missing, [{ from: "2026-12-11", to: "2026-12-12" }], "its days stay gaps");
  assert.ok(r.filing.activity["us-board"].unverifiedSince);
  // The same days read again whole close the gap.
  const again = recordActivity(r.filing, { source: "ttab-daily", part: "us-board", from: "2026-12-11", to: "2026-12-12", entries: [good] }, { now: at("2026-12-14T06:00:00Z") });
  assert.deepEqual([again.newEvents, again.filing.activity["us-board"].missing], [[], []]);
});

function filingWith(followers) {
  return { version: 1, office: "US", number: SERIAL, source: "uspto-tsdr", createdAt: "2026-12-10T00:00:00.000Z", lastGood: null, lastAttempt: null,
    nextAttemptAt: "2026-12-10T00:00:00.000Z", attempts: 0, interruption: null, seq: 0, events: [],
    followers: Object.fromEntries(Object.entries(followers).map(([id, since]) => [id, { knownKey: null, sinceSeq: 0, since }])) };
}
const personOn = (id, day) => ({ id, state: "active", read: [], periods: [{ fromSeq: 0, from: `${day}T09:00:00.000Z`, toSeq: null, to: null }] });

test("a first read with no day readable, or starting on an unread day, keeps those days as gaps", () => {
  let f = filingWith({ "w-a": "2026-12-10T09:00:00.000Z" });
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-10", through: "2026-12-11", days: { unread: [{ day: "2026-12-10", reason: "missing-day" }, { day: "2026-12-11", reason: "missing-day" }] }, entries: [] }, { now: at("2026-12-12T06:00:00Z") }));
  assert.deepEqual(f.activity["us-board"].missing, [{ from: "2026-12-10", to: "2026-12-11" }]);
  ({ filing: f } = recordActivity(f, { source: "ttab-daily", part: "us-board", from: "2026-12-12", through: "2026-12-12", entries: [] }, { now: at("2026-12-13T06:00:00Z") }));
  assert.deepEqual(f.activity["us-board"].missing, [{ from: "2026-12-10", to: "2026-12-11" }], "a first day unread stays a gap");
  assert.ok(f.activity["us-board"].unverifiedSince);
});

test("a watch with no earlier Board coverage alerts on a new request and its later order, and a span that cannot be placed proves no day", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-board-"));
  try {
    const a = (await startWatch(root, anna, { read: statusRead(at("2026-12-15T09:00:00Z")), now: at("2026-12-15T09:00:00Z"), intervalMs: HOUR_MS })).started;
    assert.deepEqual(await board(root, a.filingKey, { from: "2026-12-15", through: "2026-12-15", entries: [] }, "2026-12-16T06:00:00Z"), []);
    const req = { ...REQ, date: "2026-12-16" }, grant = { ...GRANT, date: "2026-12-18" };
    const one = await board(root, a.filingKey, { from: "2026-12-16", through: "2026-12-16", entries: [req] }, "2026-12-17T06:00:00Z");
    const two = await board(root, a.filingKey, { from: "2026-12-17", through: "2026-12-18", entries: [req, grant] }, "2026-12-19T06:00:00Z");
    assert.deepEqual([...one, ...two].map((e) => e.entries.length), [1, 1]);
    const bad = await board(root, a.filingKey, { from: "the 19th", through: "2026-12-19", entries: [] }, "2026-12-20T06:00:00Z");
    assert.deepEqual(bad, []);
    const f = load(filingFile(root, a.filingKey));
    assert.equal(f.activity["us-board"].through, "2026-12-18", "a span that cannot be placed proves no day");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

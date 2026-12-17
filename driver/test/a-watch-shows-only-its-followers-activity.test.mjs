// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented filing, activity, people and receipts on a private temporary disk
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filingFile, load, receiptFile, save, watchFile, watchIdOf, withFilingLock, WATCHING_DIR } from "../watch/store.mjs";
import { listWatches, markWatchRead, personSummary, personalWatchRecord, watchDetail } from "../watch/service.mjs";
import { resumeWatch, startWatch, stopWatch } from "../watch/watches.mjs";
import { recordActivity } from "../watch/filing-state.mjs";

const enabled = { activity: true };
const at = "2032-05-04T20:01:00Z";
const date = "2032-05-02";
const part = "us-board";
const filingKey = "US:00000123";
const officeRecord = { label: "Office", href: "https://tsdr.uspto.gov/#caseNumber=00000123" };
const board = { label: "Board", href: "https://ttabvue.uspto.gov/ttabvue/v?pno=00000123" };
const person = (email, account = "example") => {
  const who = { account, organisation: null, email, filingKey };
  return { ...who, id: watchIdOf(who), state: "active", read: [], periods: [{ fromSeq: 0, toSeq: null }],
    startedAt: "2032-04-04T20:01:00Z", office: "US", number: "00000123" };
};

test("a confirmation waiting for the filing lock cannot record activity while its reset is pending", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-pending-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const now = new Date(at);
  const file = filingFile(root, filingKey);
  const period = join(root, WATCHING_DIR, "activity-period.json");
  const list = "us-prosecution";
  const entry = { code: "X1", text: "Recorded", date };
  const later = { code: "X2", text: "Second entry", date };
  const confirm = (email, entries) => {
    const read = { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
      statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: at,
      activity: entries ? [{ part: list, complete: true, entries }] : null, activityExpected: entries ? [list] : [] };
    return startWatch(root, person(email), { preview: read, read, activity: true, now, intervalMs: 3_600_000 });
  };
  const first = (await confirm("first@example.invalid", [entry])).started;
  assert.ok(first.startedActivity);
  const prior = load(file).activity;
  const { waiting } = await withFilingLock(root, filingKey, () => {
    // The second confirmation is already in progress when the worker finds the lock held.
    const waiting = confirm("second@example.invalid", [entry, later]);
    save(period, { state: "on", version: 3, since: at, pending: [{ file }] });
    return { waiting };
  });
  const { started } = await waiting;
  assert.equal(started.startedActivity, null);
  assert.equal(load(watchFile(root, started)).startedActivity, null);
  assert.deepEqual(load(file).activity, prior);
  assert.deepEqual(load(file).events, []);
  assert.equal(load(file).activityOff, true);
  assert.deepEqual(watchDetail(root, first, first.id, enabled).unread, []);
  assert.equal(watchDetail(root, started, started.id, enabled).firstReadActivity, null);
  const pending = watchDetail(root, first, first.id, enabled).coverage[list];
  assert.equal(pending.firstCompleteAt, null);
  assert.equal(pending.message, "Office history not checked.");
  save(period, { state: "on", version: 3, since: at, pending: [] });
  const statusOnly = (await confirm("third@example.invalid", null)).started;
  assert.equal(statusOnly.startedActivity, null, "an older baseline cannot fill a new watch's status-only read");
});

test("the list, Home and detail distinguish an unread part, a failed read, a gap and a forward-only span", (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-part-coverage-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const who = person("reader@example.invalid");
  const file = filingFile(root, who.filingKey);
  const status = { text: "Recorded", code: "X" };
  const lastGood = { status, readAt: at };
  save(watchFile(root, who), who);
  save(file, { lastGood, seq: 0, events: [], followers: { [who.id]: { since: who.startedAt } }, interruption: { owedTo: [who.id] } });
  const detail = () => watchDetail(root, who, who.id, enabled);
  const read = (part, day, extra = {}) => save(file, recordActivity(load(file), {
    part, source: part, entries: [], complete: true, ...extra,
  }, { now: new Date(Date.UTC(2032, 4, day)) }).filing);
  const warnings = () => {
    const d = detail();
    assert.deepEqual(listWatches(root, who, enabled).items[0].coverage, d.coverage);
    assert.deepEqual(personSummary(root, who.email, () => true, enabled).interrupted[0].coverage, d.coverage);
    assert.deepEqual(d.status, status);
    assert.equal(d.lastSuccessfulCheck, at);
    assert.equal(d.lastSuccessfulCheckMessage, null);
    assert.deepEqual(d.unread, []);
    return Object.values(d.coverage).map((c) => c.warning);
  };
  assert.deepEqual(warnings(), ["unchecked", "unchecked", "unchecked"]);
  read("us-prosecution", 4);
  read("us-documents", 4);
  read("us-documents", 5, { failed: true });
  const span = { from: "2032-05-04", through: "2032-05-06", complete: false };
  const missing = [{ from: "2032-05-05", to: "2032-05-05" }];
  read(part, 7, { ...span, missing });
  assert.deepEqual(warnings(), [null, "unverified", "gap"]);
  assert.equal(detail().coverage[part].message, "Board entries not checked for 5 May 2032.");
  assert.equal(detail().coverage["us-documents"].message, "Documents not checked since 5 May 2032.");
  assert.deepEqual(detail().coverage[part].missing, missing);
  assert.equal(detail().coverage["us-documents"].lastCompleteAt, "2032-05-04T00:00:00.000Z");
  assert.equal(detail().coverage["us-documents"].unverifiedSince, "2032-05-05T00:00:00.000Z");
  read(part, 8, { failed: true });
  assert.deepEqual(warnings(), [null, "unverified", "failed"]);
  assert.doesNotMatch(detail().coverage[part].message, /checked from/);
  assert.equal(detail().coverage[part].failedSince, "2032-05-08T00:00:00.000Z");
  assert.deepEqual(detail().coverage[part].missing, missing);
  read("us-documents", 9);
  read(part, 9, span);
  assert.deepEqual(warnings(), [null, null, "limited"]);
  assert.deepEqual(detail().coverage[part].missing, []);
  assert.equal(detail().coverage[part].complete, false);
  assert.equal(detail().coverage[part].from, span.from);
  assert.equal(detail().coverage[part].message, "Board entries checked from 4 May 2032.");
  assert.equal(detail().coverage[part].failedSince, undefined);
  const off = { activity: false };
  assert.deepEqual(listWatches(root, who, off).items[0].coverage, {});
  assert.equal(watchDetail(root, who, who.id, off).coverage, null);
  assert.ok(watchDetail(root, who, who.id, off).lastSuccessfulCheckMessage);
  save(watchFile(root, who), { ...who, state: "stopped" });
  assert.equal(detail().coverage, null);
  save(watchFile(root, who), { ...who, office: "EU" });
  assert.equal(detail().coverage, null);
});

test("a shared filing keeps separate personal rows, receipts and read markers without replaying its baseline", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-activity-view-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const one = person("one@example.invalid");
  const two = person("two@example.invalid");
  const later = person("one@example.invalid", "other");
  for (const w of [one, two, later]) save(watchFile(root, w), w);
  const event = (seq, entries, owedTo, late = []) => ({ seq, kind: "activity", at, part, entries, owedTo, late });
  const entry = (key, firstSeq, text, fields = {}) => ({ key, firstSeq, text, date, dates: [], proceeding: "000123", sources: [], ...fields });
  const status = { text: "Recorded", code: "X" };
  const lastGood = { status, readAt: at, detailsReadAt: "2032-05-01T04:00:00Z", officeRecord };
  const entries = [
    entry("prior", 0, "Prior history"),
    entry("request", 1, "Extension requested", { link: board, sources: [
      { link: board }, { link: officeRecord }, { link: { href: "https://uspto.gov.example.invalid/fake" } },
    ] }),
    entry("decision", 1, "Extension granted", { dates: [{ label: "Board date", date: "2032-05-30" }], link: board }),
    entry("late", 2, "Earlier filing", { date: "2032-05-01", document: "example-document", correction: true }),
    entry("separate", 3, "Separate event"),
  ];
  const events = [
    event(1, ["request", "decision"], [one.id, two.id]),
    event(2, ["late", "late", "prior", "missing", "separate"], [one.id], ["late"]),
    event(3, ["separate"], [two.id]),
  ];
  save(filingFile(root, filingKey), { lastGood, activity: { [part]: { entries, baselineAt: at, lastCompleteAt: at } }, events });
  save(receiptFile(root, "first"), { watches: [one.id], events: [1, 2].map((seq) => ({ filing: filingKey, seq })),
    state: "sent", sent: { at, via: "email" } });
  const detail = (w) => watchDetail(root, w, w.id, enabled);
  const row = (w) => listWatches(root, w, enabled).items[0];
  const a = detail(one), b = detail(two);
  assert.deepEqual(a.status, status);
  assert.equal(a.previousStatus, null);
  assert.equal(a.detailsReadAt, lastGood.detailsReadAt);
  assert.deepEqual(a.history.map((e) => e.entries.map((item) => item.text)), [["Extension requested", "Extension granted"], ["Earlier filing"]]);
  assert.deepEqual(a.history.map((e) => e.send?.state), ["sent", "sent"]);
  assert.deepEqual(b.history.map((e) => e.send), [null, null]);
  assert.deepEqual(a.history[0].entries[0].links, [board, officeRecord]);
  assert.deepEqual(a.history[0].entries[0].dates, []);
  assert.deepEqual(a.history[0].entries[1].dates, entries[2].dates);
  assert.equal(a.history[1].entries[0].date, "2032-05-01");
  assert.equal(a.history[1].entries[0].late, true);
  assert.equal(a.history[1].entries[0].correction, true);
  assert.deepEqual(row(one).latestActivity.links, [officeRecord]);
  assert.equal(row(one).latestActivity.document, "example-document");
  assert.equal(row(two).latestActivity.text, "Separate event");
  assert.equal(row(later).latestActivity, null);
  assert.deepEqual(detail(later).history, []);
  assert.equal(watchDetail(root, two, one.id, enabled), null);
  assert.doesNotMatch(JSON.stringify(a), /Separate event|Prior history|firstSeq|owedTo/);
  assert.deepEqual(load(watchFile(root, one)).read, []);
  assert.deepEqual(await markWatchRead(root, one, one.id, 1, enabled), { marked: true });
  assert.deepEqual(load(watchFile(root, one)).read, [1]);
  assert.deepEqual(load(watchFile(root, two)).read, []);
  assert.deepEqual(await markWatchRead(root, one, one.id, 3, enabled), { marked: false });
});

test("the starting record is private, silent and fixed through late arrivals, missing sources and a restart", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-activity-start-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const time = (day) => new Date(Date.UTC(2032, 4, day));
  const history = "us-prosecution", documents = "us-documents";
  const prior = { code: "X1", text: "Recorded", date: "2032-04-04" };
  const newer = { code: "X2", text: "Amendment received", date: "2032-04-20" };
  const late = { code: "X3", text: "Protest received", date: "2032-04-01" };
  const start = async (email, day, entries) => {
    const read = { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
      statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: time(day).toISOString(),
      activity: [{ part: history, complete: true, entries }], activityExpected: [history, documents] };
    return (await startWatch(root, person(email), { read, now: time(day), intervalMs: 3_600_000 })).started;
  };
  const one = await start("first@example.invalid", 1, [prior]);
  const detail = (w) => watchDetail(root, w, w.id, enabled);
  const row = (w) => listWatches(root, w, enabled).items[0];
  const initial = detail(one).startedActivity;
  assert.deepEqual(initial.parts[documents], { complete: false, entries: [] });
  assert.equal(row(one).coverage[documents].complete, false);
  assert.equal(row(one).latestActivity, null);
  assert.deepEqual(detail(one).unread, []);
  const two = await start("second@example.invalid", 2, [prior, newer]);
  const later = detail(two).startedActivity;
  assert.notEqual(initial.at, later.at);
  assert.deepEqual(initial.parts[history].entries.map((e) => e.code), ["X1"]);
  assert.deepEqual(later.parts[history].entries.map((e) => e.code), ["X1", "X2"]);
  assert.deepEqual(detail(two).history, []);
  assert.equal(row(two).unread, 0);
  assert.equal(row(one).latestActivity.code, "X2");

  const file = filingFile(root, one.filingKey);
  const append = (day, part, entries) => save(file, recordActivity(load(file),
    { source: "uspto-tsdr", complete: true, part, entries }, { now: time(day) }).filing);
  append(3, documents, [{ text: "Pre-existing document", date: "2032-04-02", link: board }]);
  append(4, history, [newer, { ...prior, link: officeRecord, ref: "01" }, late]);
  for (const [w, snapshot] of [[one, initial], [two, later]]) {
    const d = detail(w);
    assert.deepEqual(d.startedActivity, snapshot);
    assert.equal(d.coverage[documents].complete, true);
    assert.deepEqual(d.history.at(-1).entries.map((e) => [e.code, e.late]), [["X3", true]]);
    assert.equal(d.history.at(-1).read, false);
    assert.equal(d.history.at(-1).send, null);
    assert.equal(d.previousStatus, null);
    assert.equal(d.firstReadActivity.parts[documents].entries[0].message, "2 Apr 2032 · Document · Pre-existing document");
    assert.doesNotMatch(JSON.stringify([d.history, d.startedActivity]), /Pre-existing document/);
    assert.doesNotMatch(JSON.stringify(d), /firstSeenAt|owedTo|firstSeq/);
  }
  assert.equal(row(one).unread, 2);
  assert.equal(row(two).unread, 1);
  assert.deepEqual(await markWatchRead(root, one, one.id, detail(one).unread.at(-1), enabled), { marked: true });
  assert.equal(detail(one).history.at(-1).read, true);
  assert.equal(detail(two).history.at(-1).read, false);
  await stopWatch(root, one, { now: time(5) });
  append(6, history, [prior, newer, late, { code: "X4", text: "Other entry", date }]);
  await resumeWatch(root, one, { now: time(7) });
  assert.deepEqual(detail(one).startedActivity, initial);
  assert.equal(row(one).latestActivity.code, "X3");
  assert.equal(row(two).latestActivity.code, "X4");
  const migrated = load(watchFile(root, two));
  delete migrated.startedActivity;
  save(watchFile(root, two), migrated);
  assert.equal(detail(two).startedActivity, null);
  assert.equal(row(two).unread, 2);
});

test("a resumed watch cannot inherit another company's status check or first activity read while it was stopped", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-resumed-coverage-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const time = (day) => new Date(Date.UTC(2032, 4, day, 9));
  const at = (day) => time(day).toISOString();
  const documents = "us-documents";
  const first = person("one@example.invalid");
  const second = person("two@example.invalid", "other");
  const start = (who, day, activity) => startWatch(root, who, { now: time(day), intervalMs: 3_600_000,
    read: { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
      statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: at(day), detailsReadAt: at(day), activity } });
  const { started } = await start(first, 1, null);
  const detail = (w) => watchDetail(root, w, w.id, enabled);
  await stopWatch(root, started, { now: time(2) });
  await start(second, 3, [{ part: documents, complete: true, entries: [] }]);
  assert.equal(detail(first).detailsReadAt, null);
  assert.equal(detail(first).lastSuccessfulCheck, at(1));
  assert.equal(detail(second).lastSuccessfulCheck, at(3));
  await resumeWatch(root, started, { now: time(4) });
  const resumed = detail(first);
  assert.equal(resumed.firstReadActivity, null);
  assert.equal(resumed.detailsReadAt, null);
  assert.equal(resumed.lastSuccessfulCheck, null);
  assert.equal(resumed.coverage[documents].firstCompleteAt, null);
  assert.equal(resumed.coverage[documents].message, "Documents not checked.");
  const file = filingFile(root, first.filingKey);
  for (const day of [5, 6]) save(file, recordActivity(load(file),
    { source: "uspto-tsdr", part: documents, complete: true, entries: [] }, { now: time(day) }).filing);
  assert.equal(detail(first).coverage[documents].firstCompleteAt, at(5));
  assert.equal(detail(second).coverage[documents].firstCompleteAt, at(3));
  assert.equal(detail(first).coverage[documents].lastCompleteAt, at(6));
  assert.equal((await stopWatch(root, first, { now: time(7) })).stopped.lastCheckAtStop, null);
});

test("the Board's account of a matched history row keeps both links, a gap and a later correction", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-board-view-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const time = (day) => new Date(Date.UTC(2032, 4, day));
  const history = "us-prosecution";
  const start = async (email, day) => (await startWatch(root, person(email), {
    read: { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
      statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: time(day).toISOString(),
      activity: [{ part: history, complete: true, entries: [] }] },
    now: time(day), intervalMs: 3_600_000,
  })).started;
  const one = await start("first@example.invalid", 1);
  const detail = (w) => watchDetail(root, w, w.id, enabled);
  const file = filingFile(root, one.filingKey);
  const append = (day, part, entries, extra = {}) => save(file, recordActivity(load(file),
    { source: part, complete: true, part, entries, ...extra }, { now: time(day) }).filing);
  const recorded = { date, code: "400", text: "Filing entry", proceeding: "00000123", link: officeRecord };
  const ordered = { ...recorded, text: "Order entered", dates: [{ label: "Board date", date: "2032-05-30" }], link: board };
  const missing = [{ from: "2032-05-03", to: "2032-05-03" }];
  append(1, part, []);
  append(2, history, [recorded]);
  assert.equal(detail(one).history[0].entries[0].text, recorded.text);
  append(4, part, [ordered], { missing, through: "2032-05-04" });
  const a = detail(one);
  assert.equal(a.history.length, 1);
  assert.equal(a.unread.length, 1);
  assert.equal(a.history[0].entries.length, 1);
  const [entry] = a.history[0].entries;
  assert.equal(entry.part, part);
  assert.equal(entry.text, ordered.text);
  assert.deepEqual(entry.links, [board, officeRecord]);
  assert.deepEqual(entry.dates, ordered.dates);
  assert.deepEqual(a.coverage[part].missing, missing);
  assert.equal(a.coverage[part].complete, false);
  assert.equal(a.coverage[history].complete, true);

  const two = await start("second@example.invalid", 5);
  const prior = detail(two).startedActivity.parts;
  assert.equal(prior[history].entries.length, 0);
  assert.equal(prior[part].entries.length, 1);
  assert.deepEqual(prior[part].entries[0].links, [board, officeRecord]);
  const decision = { date: "2032-05-06", code: "500", text: "Later decision", proceeding: "00000123", link: board };
  const correction = { ...decision, code: "792", text: "Correction", correction: true };
  const recent = [{ from: "2032-05-05", to: "2032-05-05" }];
  append(6, part, [ordered, decision, correction], { missing: [...missing, ...recent], through: "2032-05-06" });
  const b = detail(two);
  assert.equal(b.unread.length, 1);
  assert.deepEqual(b.history.map((e) => [e.entries[0].text, e.read]), [[decision.text, false], [correction.text, true]]);
  assert.deepEqual(detail(one).coverage[part].missing, [...missing, ...recent]);
  assert.deepEqual(b.coverage[part].missing, recent);
  assert.equal(b.history.at(-1).entries[0].correction, true);
  assert.doesNotMatch(JSON.stringify(b), /firstSeenAt|owedTo|shownTo|firstSeq|tiedTo/);
});

test("late Board evidence can be one person's news and another's read-only earlier context", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-board-timing-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const time = (day) => new Date(Date.UTC(2032, 4, day, 9));
  const start = async (email, day) => (await startWatch(root, person(email), {
    read: { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
      statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: time(day).toISOString(),
      activity: [{ part: "us-prosecution", complete: true, entries: [] }] },
    now: time(day), intervalMs: 3_600_000,
  })).started;
  const one = await start("first@example.invalid", 1);
  const two = await start("second@example.invalid", 5);
  const detail = (w) => watchDetail(root, w, w.id, enabled);
  const row = (w) => listWatches(root, w, enabled).items[0];
  const file = filingFile(root, one.filingKey);
  const snapshot = detail(two).startedActivity;
  const missing = [{ from: "2032-05-04", to: "2032-05-04" }];
  const past = { code: "400", text: "Earlier document", date: "2032-04-15", proceeding: "00000123", link: board };
  const request = { code: "1009", text: "Extension requested", date: "2032-05-03", publishedOn: "2032-05-06",
    publishedLate: true, type: "EXT", board: "extension-request", link: board };
  const order = { code: "1011", text: "Extension granted", date: "2032-05-05", publishedOn: "2032-05-06",
    type: "EXT", board: "extension-decision", link: board };
  const check = (entries, day) => save(file, recordActivity(load(file), { part, source: "ttab-daily",
    from: "2032-05-01", through: "2032-05-06", complete: false, missing, entries }, { now: time(day) }).filing);
  check([past, request], 7);
  assert.equal(row(two).latestActivity, null);
  assert.equal(row(two).unread, 0);
  assert.deepEqual(detail(two).history, []);
  assert.equal(row(one).latestActivity.text, request.text);
  assert.equal(row(one).unread, 1);
  // An entry already in the snapshot must not reappear beneath it if the check and start share a timestamp.
  const three = await start("third@example.invalid", 7);
  assert.equal(detail(three).startedActivity.parts[part].entries.length, 2);
  assert.deepEqual(personalWatchRecord(root, three, three.id, enabled).earlier, []);
  check([past, request, order], 8);
  check([past, request, order], 9);
  const a = detail(one), b = detail(two);
  assert.deepEqual(a.coverage[part].missing, missing);
  assert.equal(a.coverage[part].from, "2032-05-01");
  assert.deepEqual(b.coverage[part].missing, []);
  assert.equal(b.coverage[part].from, "2032-05-05");
  assert.equal(b.coverage[part].complete, false);
  assert.equal(b.coverage["us-prosecution"].complete, true);
  assert.deepEqual(b.startedActivity, snapshot);
  const earlier = (w) => personalWatchRecord(root, w, w.id, enabled).earlier;
  assert.deepEqual(a.earlier, earlier(one));
  assert.deepEqual(b.earlier, earlier(two));
  assert.match(b.earlier[0].message, /^3 May 2032 · Board · Extension of time to oppose · Extension requested · first seen 6 May 2032$/);
  assert.equal(b.earlier[0].displayLinks[0].label, "Board record");
  assert.doesNotMatch(JSON.stringify([b.history, b.startedActivity]), /Earlier document|Extension requested/);
  assert.deepEqual(earlier(one).map((e) => [e.date, e.background, e.links]), [[past.date, true, [board]]]);
  assert.deepEqual(earlier(two).map((e) => [e.date, e.publishedOn, e.beforeStart, e.publishedLate]),
    [[request.date, request.publishedOn, true, true], [past.date, "2032-05-06", true, false]]);
  assert.doesNotMatch(JSON.stringify(earlier(two)), /firstSeenAt|owedTo|shownTo|firstSeq|tiedTo|sources|key/);
  // The gaps between status reads stay separate from the Board's missing day.
  assert.deepEqual(a.history.map((e) => e.kind === "activity" ? e.entries[0].text : e.kind), ["gap", request.text, "gap", order.text]);
  assert.deepEqual(b.history.map((e) => e.kind === "activity" ? [e.entries[0].text, e.entries[0].onStartDay] : e.kind),
    ["gap", [order.text, true]]);
  assert.equal(a.unread.length, 2);
  assert.equal(b.unread.length, 1);
  assert.equal(row(two).latestActivity.text, order.text);
  assert.deepEqual(await markWatchRead(root, two, two.id, a.unread[0], enabled), { marked: false });
});

test("an undated Board row can be earlier context for one start and already present at another", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-board-undated-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const time = (day) => new Date(Date.UTC(2032, 4, day, 9));
  const start = async (email, day) => (await startWatch(root, person(email), {
    read: { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
      statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: time(day).toISOString(),
      activity: [{ part: "us-prosecution", complete: true, entries: [] }] },
    now: time(day), intervalMs: 3_600_000,
  })).started;
  const one = await start("first@example.invalid", 1);
  const detail = (w) => watchDetail(root, w, w.id, enabled);
  const file = filingFile(root, one.filingKey);
  const initial = detail(one).startedActivity;
  const undated = { code: "400", text: "Undated document", ref: "00000123/1",
    proceeding: "00000123", publishedOn: "2032-05-04", link: board };
  const earlier = { ...undated, ref: "00000123/2", text: "Prior document", date: "2032-04-04" };
  const check = (day) => save(file, recordActivity(load(file), { part, source: "ttab-daily",
    from: "2032-05-01", through: "2032-05-04", complete: false, entries: [undated, earlier] }, { now: time(day) }).filing);
  check(5);
  const two = await start("second@example.invalid", 5);
  check(6);
  const a = detail(one), b = detail(two);
  assert.deepEqual(a.startedActivity, initial);
  const saved = personalWatchRecord(root, one, one.id, enabled);
  assert.deepEqual(a.earlier, saved.earlier);
  assert.match(a.earlier[1].message, /^Board · .*Undated document · first seen 4 May 2032$/);
  assert.doesNotMatch(JSON.stringify([a.history, a.startedActivity]), /Undated document|Prior document/);
  assert.deepEqual(saved.earlier.map((e) => [e.text, e.date]), [[earlier.text, earlier.date], [undated.text, null]]);
  assert.deepEqual(saved.earlier[1].links, [board]);
  assert.equal(saved.earlier[1].publishedOn, undated.publishedOn);
  assert.deepEqual(personalWatchRecord(root, two, two.id, enabled).earlier, []);
  assert.equal(b.startedActivity.parts[part].entries.find((e) => e.ref === undated.ref).date, null);
  for (const w of [one, two]) {
    assert.equal(listWatches(root, w, enabled).items[0].latestActivity, null);
    assert.deepEqual(detail(w).unread, []);
    assert.deepEqual(detail(w).history.filter((e) => e.kind === "activity"), []);
  }
});

test("turning activity on later keeps each first read distinct from the original watch start", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-first-read-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const time = (day) => new Date(Date.UTC(2032, 4, day, 9));
  const read = { ok: true, office: "US", applicationNumber: "00000123", source: "uspto-tsdr", officeRecord,
    statusKey: "X", status: { text: "Recorded", code: "X" }, readAt: time(1).toISOString() };
  const { started: watch } = await startWatch(root, person("first@example.invalid"), { read, now: time(1), intervalMs: 3_600_000 });
  const detail = () => watchDetail(root, watch, watch.id, enabled);
  const file = filingFile(root, watch.filingKey);
  const check = (day, part, entries) => save(file, recordActivity(load(file),
    { part, source: part, complete: true, entries }, { now: time(day) }).filing);
  const prior = { code: "400", text: "Previous record", date: "2032-04-04", proceeding: "00000123", link: officeRecord };
  const later = { code: "500", text: "New entry", date: "2032-05-10" };
  assert.equal(detail().firstReadActivity, null);
  check(4, "us-prosecution", [prior]);
  save(file, recordActivity(load(file), { part: "us-documents", source: "us-documents", complete: false,
    entries: [{ code: "600", text: "Previous document", link: officeRecord }] }, { now: time(6) }).filing);
  const firstTimes = (record) => ({ at: record.at, parts: Object.fromEntries(
    Object.entries(record.parts).map(([name, value]) => [name, { at: value.at }])) });
  assert.deepEqual(firstTimes(detail().firstReadActivity), { at: time(4).toISOString(), parts: { "us-prosecution": { at: time(4).toISOString() } } });
  assert.equal(detail().coverage["us-prosecution"].message, "Office history checked from 4 May 2032.");
  assert.equal(detail().coverage["us-prosecution"].firstCompleteAt, time(4).toISOString());
  assert.equal(detail().coverage["us-documents"].message, "Documents not checked.");
  assert.equal(detail().coverage[part].message, "Board entries not checked.");
  check(7, "us-documents", [{ code: "600", text: "Previous document", link: officeRecord }]);
  const dates = { at: time(4).toISOString(), parts: {
    "us-prosecution": { at: time(4).toISOString() }, "us-documents": { at: time(7).toISOString() },
  } };
  const original = detail();
  assert.deepEqual(original.started, { at: time(1).toISOString(), status: read.status });
  assert.equal(original.startedActivity, null);
  assert.deepEqual(firstTimes(original.firstReadActivity), dates);
  assert.equal(original.coverage["us-documents"].message, "Documents checked from 7 May 2032.");
  assert.equal(original.firstReadActivity.parts["us-documents"].entries[0].message, "Document · Previous document");
  assert.equal(original.firstReadActivity.parts["us-prosecution"].entries[0].message, "4 Apr 2032 · Previous record");
  assert.deepEqual(original.history, []);
  assert.deepEqual(original.unread, []);
  assert.doesNotMatch(JSON.stringify([original.started, original.history]), /Previous record|Previous document/);
  assert.doesNotMatch(JSON.stringify(original), /sources|firstSeq/);

  // The Board later matches the history item. Neither its evidence nor a later read of either
  // source may appear under the original watch start, or replace a first reading time.
  check(9, part, [{ ...prior, text: "Earlier order", link: board }]);
  check(10, "us-prosecution", [prior, later]);
  const after = detail();
  assert.deepEqual(after.started, original.started);
  assert.equal(after.startedActivity, null);
  assert.deepEqual(firstTimes(after.firstReadActivity), { at: dates.at, parts: { ...dates.parts, [part]: { at: time(9).toISOString() } } });
  assert.deepEqual(after.history.map((e) => e.entries[0].text), [later.text]);
  assert.equal(after.unread.length, 1);
  assert.deepEqual(after.firstReadActivity.parts["us-prosecution"], original.firstReadActivity.parts["us-prosecution"]);
  assert.deepEqual(after.firstReadActivity.parts["us-documents"], original.firstReadActivity.parts["us-documents"]);
  assert.doesNotMatch(JSON.stringify([after.started, after.history]), /Previous record|Previous document|Earlier order/);
  assert.doesNotMatch(JSON.stringify(after), /sources|firstSeq/);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented filings, entries and people on a private temporary disk
//
// AN UNREAD OFFICE BATCH THAT MIXES ENTRIES PROVEN TO REPEAT ONES ALREADY HELD WITH A GENUINE ONE SHOWS ONLY THE GENUINE
// ONE AS NEWS; THE REPEATS STAY IN THE HISTORY.
//
// The path runs from the store, through the service's own proof of repeats and the answers the portal's routes give,
// as JSON, through the portal's decoder, to the functions the opened filing uses to choose its news. Entries the
// proof cannot pair stay news, a late genuine entry keeps its first-seen day, and late repeats alone add none. Reading
// marks only this person's marker, and nothing stored changes. Every filing, code and wording here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filingFile, load, save, watchFile, watchIdOf } from "../watch/store.mjs";
import { listWatches, markWatchRead, watchDetail } from "../watch/service.mjs";
import { decodeWatchDetail, decodeWatchList } from "../../portal-ui/src/contract/watch.ts";
import { newEntries, newsFirstSeen, newsOf } from "../../portal-ui/src/contract/watchLine.ts";

const enabled = { activity: true };
const part = "us-prosecution";
const START = "2032-04-01T09:00:00Z", FOUND = "2032-05-06T03:00:00Z";
const number = "00000301";
const officeRecord = { label: "Office", href: `https://tsdr.uspto.gov/#caseNumber=${number}` };
const person = (email) => {
  const who = { account: "example", organisation: null, email, filingKey: `US:${number}` };
  return { ...who, id: watchIdOf(who), state: "active", read: [], periods: [{ fromSeq: 0, toSeq: null, from: START }], startedAt: START, office: "US", number };
};
// Five entries the single reader kept at the start, each announced again by the grouped reader: numbered, its code one
// character shorter, its wording in another case. Those are proven copies.
const OLD = [["NPUB", "PUBLISHED FOR OPPOSITION", "2032-03-10"], ["NOPP", "NOTICE OF PUBLICATION E-MAILED", "2032-02-21"],
  ["APRE", "APPROVED FOR PUB - PRINCIPAL REGISTER", "2032-02-02"], ["XAEC", "EXAMINER'S AMENDMENT E-MAILED", "2032-01-28"],
  ["NWAP", "NEW APPLICATION ENTERED", "2031-11-01"]];
const held = OLD.map(([code, text, date], i) => ({ key: `c-held${i}`, firstSeq: 0, firstSeenAt: START, text, code: `${code}X`, date, dates: [], sources: [] }));
const copies = OLD.map(([code, text, date], i) => ({ key: `n-copy${i}`, ref: String(21 + i), firstSeq: 1, firstSeenAt: FOUND, text: text.toLowerCase(), code, date, dates: [], sources: [] }));
const genuine = { key: "c-new", firstSeq: 1, firstSeenAt: FOUND, text: "EXTENSION OF TIME TO OPPOSE PROCESSED", code: "EXTPX", date: "2032-05-05", dates: [], sources: [] };

function store(t, { extra = [], late = copies.map((c) => c.key) } = {}) {
  const root = mkdtempSync(join(tmpdir(), "watch-mixed-batch-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const one = person("one@example.invalid"), two = person("two@example.invalid");
  for (const w of [one, two]) save(watchFile(root, w), w);
  const entries = [...held, ...copies, genuine, ...extra];
  save(filingFile(root, `US:${number}`), {
    office: "US", number, lastGood: { status: { key: "686", code: "686", text: "Published for opposition", date: "2032-03-10" }, readAt: FOUND, mark: "Vellunox", owners: ["Example Studio Ltd"], officeRecord },
    activity: { [part]: { entries, baselineAt: START, lastCompleteAt: FOUND } },
    seq: 1,
    events: [{ seq: 1, kind: "activity", at: FOUND, part, entries: [...copies, genuine, ...extra].map((e) => e.key), late, owedTo: [one.id, two.id] }],
  });
  return { root, one, two };
}
/** The opened filing and its line as the portal decodes the routes' answers, sent as JSON. */
const screen = (root, w) => ({
  detail: decodeWatchDetail(JSON.parse(JSON.stringify({ watch: watchDetail(root, w, w.id, { ...enabled, sourceFor: () => null }) }))),
  list: decodeWatchList(JSON.parse(JSON.stringify({ watching: true, ...listWatches(root, w, enabled) }))),
});

test("a mixed batch shows only its genuine entry as news; the five proven copies stay in the history", (t) => {
  const { root, one } = store(t);
  const { detail, list } = screen(root, one);
  assert.ok(detail && list.watching)
  const news = newsOf(detail);
  assert.deepEqual(news.map((e) => e.seq), [1], "the batch is one unread event");
  assert.deepEqual(newEntries(news[0]).map((x) => x.text), ["EXTENSION OF TIME TO OPPOSE PROCESSED"], "only the genuine entry is news");
  assert.equal(newEntries(news[0])[0].date, "2032-05-05");
  assert.deepEqual(newEntries(news[0])[0].links.map((l) => l.href), [officeRecord.href], "its link is kept");
  assert.equal(newsFirstSeen(news[0]), null, "late repeats alone give the news no first-seen day");
  const kept = detail.history.find((e) => e.seq === 1);
  assert.equal(kept.entries.length, 6, "the history keeps every entry");
  assert.deepEqual(kept.entries.filter((x) => x.repeat).map((x) => x.text), OLD.map(([, text]) => text.toLowerCase()), "the copies are marked across the decoder");
  const row = list.items[0];
  assert.deepEqual([row.unread, row.headline.entries.length, row.headline.more, row.headline.entry.text], [1, 1, 0, "EXTENSION OF TIME TO OPPOSE PROCESSED"], "the line counts what the panel shows");
});

test("an entry the proof cannot pair stays news, and a late genuine entry keeps its first-seen day", (t) => {
  // Same day and code family as a held entry, other words: not a copy. And a genuine entry dated before it arrived.
  const unpaired = { key: "n-other", ref: "40", firstSeq: 1, firstSeenAt: FOUND, text: "published for opposition, corrected", code: "NPUB", date: "2032-03-10", dates: [], sources: [] };
  const lateOne = { key: "c-late", firstSeq: 1, firstSeenAt: FOUND, text: "LETTER OF PROTEST EVALUATED", code: "LTPEX", date: "2032-01-15", dates: [], sources: [] };
  const { root, one } = store(t, { extra: [unpaired, lateOne], late: [...copies.map((c) => c.key), "c-late"] });
  const news = newsOf(screen(root, one).detail);
  assert.deepEqual(newEntries(news[0]).map((x) => x.text).sort(),
    ["EXTENSION OF TIME TO OPPOSE PROCESSED", "LETTER OF PROTEST EVALUATED", "published for opposition, corrected"]);
  assert.match(newsFirstSeen(news[0]) ?? "", /^\d+ May 2032$/, "a late genuine entry still says when the batch was first seen");
});

test("Mark as read on what the panel shows marks this person alone and changes nothing stored", async (t) => {
  const { root, one, two } = store(t);
  const before = load(filingFile(root, `US:${number}`));
  for (const e of newsOf(screen(root, one).detail)) await markWatchRead(root, one, one.id, e.seq, enabled);
  assert.deepEqual(newsOf(screen(root, one).detail), [], "nothing is left unread for the reader who read it");
  assert.equal(screen(root, one).list.items[0].unread, 0);
  assert.deepEqual(newsOf(screen(root, two).detail).map((e) => e.seq), [1], "the other reader's marker is untouched");
  assert.deepEqual(load(filingFile(root, `US:${number}`)), before, "the stored filing and its event are unchanged");
});

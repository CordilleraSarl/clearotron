// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented filings, entries and people on a private temporary disk
//
// Home and the Watch list lead each filing with one event, chosen once on the server for both: this person's newest
// unread change or activity in detection order, else their newest one already read. Inside a batch the entry with the
// newest office date leads and the rest are counted, whatever order the office listed them in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filingFile, save, watchFile, watchIdOf } from "../watch/store.mjs";
import { listWatches, markWatchRead, personSummary, watchDetail } from "../watch/service.mjs";

const enabled = { activity: true };
const part = "us-prosecution";
const officeRecord = (number) => ({ label: "Office", href: `https://tsdr.uspto.gov/#caseNumber=${number}` });
const person = (email, number) => {
  const filingKey = `US:${number}`;
  const who = { account: "example", organisation: null, email, filingKey };
  return { ...who, id: watchIdOf(who), state: "active", read: [], periods: [{ fromSeq: 0, toSeq: null }],
    startedAt: "2032-04-01T09:00:00Z", office: "US", number };
};
const START_READ = "2032-04-01T09:00:00Z";
const entry = (key, firstSeq, text, date, firstSeenAt) => ({ key, firstSeq, firstSeenAt, text, code: key.toUpperCase(), date, dates: [], sources: [] });

function disk(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-headline-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("both screens lead with the same newest unread event for each reader, and the newest-dated entry of its batch", async (t) => {
  const root = disk(t);
  const number = "00000201";
  const one = person("one@example.invalid", number);
  const two = person("two@example.invalid", number);
  for (const w of [one, two]) save(watchFile(root, w), w);
  const batchAt = "2032-05-04T10:00:00Z", changeAt = "2032-05-06T10:00:00Z";
  // The office lists the batch newest last on one reader and newest first on the other; here the newest comes first,
  // so the last entry walked is the oldest.
  const entries = [
    entry("amended", 1, "Amendment entered", "2032-05-03", batchAt),
    entry("noted", 1, "Notice recorded", "2032-04-20", batchAt),
    entry("filed", 1, "Paper received", "2032-04-02", batchAt),
  ];
  const published = { key: "686", text: "Published for opposition", code: "686", date: "2032-05-05" };
  const approved = { key: "681", text: "Approved for publication", code: "681", date: "2032-04-10" };
  save(filingFile(root, `US:${number}`), {
    lastGood: { status: published, readAt: changeAt, officeRecord: officeRecord(number), mark: "Vellunox", owners: ["Example Studio Ltd"] },
    activity: { [part]: { entries, baselineAt: "2032-04-01T09:00:00Z", lastCompleteAt: changeAt } },
    seq: 2,
    events: [
      { seq: 1, kind: "activity", at: batchAt, part, entries: ["amended", "noted", "filed"], owedTo: [one.id, two.id], late: [] },
      { seq: 2, kind: "change", at: changeAt, from: approved, to: published, owedTo: [one.id, two.id] },
    ],
  });
  const listed = (w) => listWatches(root, w, enabled).items[0];
  const home = (w) => personSummary(root, w.email, () => true, enabled).unread[0];

  // Both readers: the status change was detected last and leads, with its office date and the status before it.
  for (const w of [one, two]) {
    const row = listed(w);
    assert.equal(row.unread, 2);
    assert.deepEqual(row.owners, ["Example Studio Ltd"]);
    assert.deepEqual(row.officeRecord, officeRecord(number));
    assert.deepEqual({ seq: row.headline.seq, kind: row.headline.kind, read: row.headline.read, date: row.headline.date, detectedAt: row.headline.detectedAt },
      { seq: 2, kind: "change", read: false, date: "2032-05-05", detectedAt: changeAt });
    assert.equal(row.headline.from.text, "Approved for publication");
    assert.equal(row.headline.to.text, "Published for opposition");
    assert.deepEqual(home(w).headline, row.headline, "Home leads with the event the Watch list leads with");
    assert.equal(home(w).unread, row.unread, "Home counts what the Watch list counts");
  }

  // Reader two reads the change. Their headline falls back to the batch, still unread, and reader one's is untouched.
  await markWatchRead(root, two, two.id, 2, enabled);
  const batch = listed(two).headline;
  assert.deepEqual({ seq: batch.seq, kind: batch.kind, read: batch.read, more: batch.more, date: batch.date },
    { seq: 1, kind: "activity", read: false, more: 2, date: "2032-05-03" });
  assert.equal(batch.entry.text, "Amendment entered", "the newest office date leads, not the last entry walked");
  assert.deepEqual(batch.entries.map((x) => x.text), ["Amendment entered", "Notice recorded", "Paper received"], "every entry of the batch is there to show");
  assert.equal(listed(two).latestActivity.text, "Paper received", "the field assistants already read is unchanged");
  assert.deepEqual(home(two).headline, batch);
  assert.equal(listed(one).headline.seq, 2);
  assert.equal(listed(one).unread, 2);

  // With everything read, the row keeps its newest event, marked read, and Home lists no unread filing.
  await markWatchRead(root, two, two.id, 1, enabled);
  assert.deepEqual({ seq: listed(two).headline.seq, read: listed(two).headline.read, unread: listed(two).unread }, { seq: 2, read: true, unread: 0 });
  assert.deepEqual(personSummary(root, two.email, () => true, enabled).unread, []);
});

test("history announced again by the other office reader is neither unread nor a row's headline", (t) => {
  const root = disk(t);
  const number = "00000202";
  const w = person("reader@example.invalid", number);
  save(watchFile(root, w), w);
  const at = "2032-05-04T10:00:00Z", replayAt = "2032-05-05T10:00:00Z";
  // The one reader keeps an entry unnumbered with a five-character code; the other announces the same entry numbered,
  // with the code one character shorter. Only that pairing is a proven copy.
  const held = { key: "c-held", firstSeq: 0, firstSeenAt: START_READ, text: "Amendment entered", code: "AMNDX", date: "2032-05-03", dates: [], sources: [] };
  const copy = { key: "n-copy", ref: "7", firstSeq: 2, firstSeenAt: replayAt, text: "Amendment entered", code: "AMND", date: "2032-05-03", dates: [], sources: [] };
  const news = { key: "c-news", firstSeq: 1, firstSeenAt: at, text: "Notice recorded", code: "NTCRX", date: "2032-05-04", dates: [], sources: [] };
  save(filingFile(root, `US:${number}`), {
    office: "US", number, lastGood: { status: { text: "Recorded", code: "X" }, readAt: replayAt, mark: "Vellunox", owners: [] },
    activity: { [part]: { entries: [held, news, copy], baselineAt: START_READ, lastCompleteAt: replayAt } },
    seq: 2,
    events: [
      { seq: 1, kind: "activity", at, part, entries: ["c-news"], owedTo: [w.id], late: [] },
      { seq: 2, kind: "activity", at: replayAt, part, entries: ["n-copy"], owedTo: [w.id], late: [] },
    ],
  });
  const row = listWatches(root, w, enabled).items[0];
  assert.equal(row.unread, 1, "the copy is not unread");
  assert.equal(row.headline.seq, 1);
  assert.equal(row.headline.entry.text, "Notice recorded");
  assert.deepEqual(personSummary(root, w.email, () => true, enabled).unread[0].headline, row.headline);
});

test("rows put unread filings first, most recently detected first, and tell same-name filings apart by number and owner", (t) => {
  const root = disk(t);
  const filings = [
    { number: "00000211", owner: "Example Studio Ltd", at: "2032-05-02T10:00:00Z", unread: true },
    { number: "00000212", owner: "Sample Works LLC", at: "2032-05-07T10:00:00Z", unread: true },
    { number: "00000213", owner: "Example Studio Ltd", at: "2032-05-09T10:00:00Z", unread: false },
  ];
  for (const f of filings) {
    const w = person("reader@example.invalid", f.number);
    save(watchFile(root, f.unread ? w : { ...w, read: [1] }), f.unread ? w : { ...w, read: [1] });
    const status = { key: "686", text: "Published for opposition", code: "686", date: "2032-05-01" };
    save(filingFile(root, `US:${f.number}`), {
      lastGood: { status, readAt: f.at, mark: "Vellunox", owners: [f.owner], officeRecord: officeRecord(f.number) },
      seq: 1, events: [{ seq: 1, kind: "change", at: f.at, from: { key: "681", text: "Approved for publication" }, to: status, owedTo: [w.id] }],
    });
  }
  const who = person("reader@example.invalid", "00000211");
  const rows = listWatches(root, who, enabled).items;
  assert.deepEqual(rows.map((r) => [r.mark, r.number, r.owners[0], r.unread > 0]), [
    ["Vellunox", "00000212", "Sample Works LLC", true],
    ["Vellunox", "00000211", "Example Studio Ltd", true],
    ["Vellunox", "00000213", "Example Studio Ltd", false],
  ]);
  assert.deepEqual(personSummary(root, who.email, () => true, enabled).unread.map((r) => r.number), ["00000212", "00000211"]);
});

test("the status a watch started from is shown with the same care as the current one", (t) => {
  const root = disk(t);
  const number = "00000221";
  const linked = 'Registered. For details see <a href="https://example.invalid/a/long/path?with=parameters">the office page</a>.';
  const other = 'Registered. <script>unsafe</script>';
  for (const [text, shown] of [[linked, "Registered. For details see the office page."], [other, null]]) {
    const w = { ...person("reader@example.invalid", number), startStatus: { key: "800", code: "800", text, date: "2032-04-01" } };
    save(watchFile(root, w), w);
    save(filingFile(root, `US:${number}`), { office: "US", number, lastGood: { status: { key: "800", code: "800", text, date: "2032-04-01" }, readAt: "2032-04-01T09:00:00Z", mark: "Vellunox", owners: [] }, seq: 0, events: [] });
    const d = watchDetail(root, w, w.id, enabled);
    assert.equal(d.started.status.text, shown, "the start status loses its markup as the current status does");
    assert.equal(d.status.text, shown);
    assert.equal(d.started.status.code, "800");
  }
});

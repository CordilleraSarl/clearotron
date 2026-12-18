// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — an invented store as the earlier US readers left it, and invented saved lists; no network
//
// US HISTORY ANNOUNCED A SECOND TIME IS SHOWN, BUT IS NEVER AN UNREAD CHANGE; A GENUINE ENTRY STILL IS.
//
// Before the two US readers' codes were matched, a check could keep a filing's unchanged history a second time, in the
// other reader's form, and announce it. Those events stay recorded as they are. Each person's view now works out, when
// it is read, which announced entries are proven second copies: an event carrying only such copies is a replay, shown
// as such and never unread, so the unread count, the list, Home and the opened filing agree. An event with one genuine
// entry beside the copies stays unread. A late entry, two distinct entries on one day, and an entry from the same reader
// are never taken for copies. Nothing is written to work this out, and a status worded with the office's link is shown
// as the readers now give it. Every person, mark, filing, code and wording here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { listWatches, personSummary, watchDetail } from "../watch/service.mjs";
import { markRead, statusShown } from "../watch/watches.mjs";
import { provenRepeats } from "../watch/activity.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { nonEmpty } from "../../shared/vacuous-pass.mjs";

const FIXTURE = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "watch-us-history-kept-twice.json"), "utf8"));
const [A, B, C, D, E] = ["99999801", "99999802", "99999803", "99999804", "99999805"];
const who = (email, account = "example-studio") => ({ account, organisation: null, email });
const anna = who("anna@example.invalid"), ben = who("ben@example.invalid"), carol = who("carol@example.invalid", "example-labs"),
  dan = who("dan@example.invalid");

function store(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-replays-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  for (const [path, content] of Object.entries(FIXTURE.files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  }
  return root;
}
/** Every file under the store, by its bytes' digest: what a view must leave as it found it. */
function digests(root) {
  const out = {};
  for (const rel of nonEmpty(readdirSync(root, { recursive: true }), "the invented store's files")) {
    const p = join(root, rel);
    if (!statSync(p).isDirectory()) out[p.slice(root.length)] = createHash("sha256").update(readFileSync(p)).digest("hex");
  }
  return out;
}
const opts = { activity: true };
const rowFor = (root, person, number) => listWatches(root, person, opts).items.find((r) => r.number === number);
const detailFor = (root, person, number) => watchDetail(root, person, rowFor(root, person, number).id, opts);
const home = (root, person) => personSummary(root, person.email, () => true, opts);

test("the store as the earlier readers left it: copies are replays, never unread, and count, list, Home and detail agree", (t) => {
  const root = store(t);
  const before = digests(root);

  // A and B: the whole first grouped check was history already held. Anna was sent it; Ben's notice is pending.
  for (const [person, number] of [[anna, A], [anna, B], [ben, A]]) {
    const row = rowFor(root, person, number);
    assert.equal(row.unread, 0, `${person.email} ${number}: no unread change`);
    const detail = detailFor(root, person, number);
    const activity = detail.history.filter((e) => e.kind === "activity");
    assert.equal(activity.length, 1, "the event stays in the history, as audit");
    assert.equal(activity[0].read, true);
  }
  for (const person of [anna, ben]) {
    const list = listWatches(root, person, opts);
    assert.equal(list.counts.unread, 0, `${person.email}: the unread tab is empty`);
    assert.equal(home(root, person).unread.length, 0, `${person.email}: Home shows no unread change`);
  }

  // C: five copies and one genuine entry in one event. The event stays unread; only its genuine entry is not a copy.
  const c = load(filingFile(root, `US:${C}`));
  const [cEvent] = c.events;
  const proven = provenRepeats(c.activity["us-prosecution"], "us-prosecution");
  assert.deepEqual([cEvent.entries.length, cEvent.entries.filter((k) => proven.has(k)).length], [6, 5]);
  assert.equal(rowFor(root, carol, C).unread, 1);
  assert.equal(listWatches(root, carol, opts).counts.unread, 1);
  assert.deepEqual(home(root, carol).unread.map((r) => r.number), [C]);
  assert.equal(detailFor(root, carol, C).history.find((e) => e.kind === "activity").read, false);

  // D: a real status change, and a replay of history beside it. The change is unread; the replay is not.
  const dRow = rowFor(root, dan, D);
  assert.equal(dRow.unread, 1, "the status change alone");
  const dDetail = detailFor(root, dan, D);
  assert.deepEqual(dDetail.history.filter((e) => e.seq > 0).map((e) => [e.kind, e.read]), [["change", false], ["activity", true]]);
  assert.deepEqual(home(root, dan).unread.map((r) => r.number), [D]);

  // E: a status kept with the office's link in it is shown as its words, before any new read.
  const eRow = rowFor(root, anna, E);
  assert.match(load(filingFile(root, `US:${E}`)).lastGood.status.text, /<a /);
  assert.doesNotMatch(eRow.status.text, /[<>]|https?:/, "no markup, no address");
  assert.match(eRow.status.text, /the office letter/i);

  assert.deepEqual(digests(root), before, "working this out wrote nothing");
});

test("the person's view flags each copy and each replay, and Mark as read is still that person's alone", async (t) => {
  const root = store(t);
  const { viewOf } = await import("../watch/watches.mjs");
  const watchOf = (person, number) => {
    const dir = join(root, "watching", "watches");
    for (const d of nonEmpty(readdirSync(dir), "the invented store's watch homes")) for (const n of nonEmpty(readdirSync(join(dir, d)), "a watch home's records")) {
      const w = JSON.parse(readFileSync(join(dir, d, n), "utf8"));
      if (w.email === person.email && w.number === number) return w;
    }
    return null;
  };
  const view = (person, number) => viewOf(load(filingFile(root, `US:${number}`)), watchOf(person, number), opts);

  const a = view(anna, A).events.find((e) => e.kind === "activity");
  assert.equal(a.replay, true);
  assert.ok(a.items.length > 0 && a.items.every((i) => i.repeat === true), "every entry of a replay is a copy");
  const c = view(carol, C);
  const cEvent = c.events.find((e) => e.kind === "activity");
  assert.equal(cEvent.replay, false);
  assert.deepEqual(cEvent.items.filter((i) => !i.repeat).map((i) => i.date), ["2026-03-10"], "the genuine entry, by its office date");
  assert.deepEqual(c.unread, [cEvent.seq]);
  assert.deepEqual(view(dan, D).events.map((e) => [e.kind, e.replay ?? null]), [["change", null], ["activity", true]]);

  // The status a watch started from, kept with the link in it, is shown the same way; another office's is left alone.
  const started = watchOf(anna, E).startStatus;
  assert.match(started.text, /<a /);
  assert.deepEqual(statusShown("US", started), { ...started, text: statusShown("US", view(anna, E).status).text });
  assert.equal(statusShown("US", { text: "Registered. <b>see</b>" }).text, null, "any other markup: no wording shown");
  assert.deepEqual(statusShown("EU", { text: "<b>x</b>" }), { text: "<b>x</b>" });

  // Marking Carol's event read is hers alone and leaves every replay as it was.
  const watch = watchOf(carol, C);
  assert.deepEqual(await markRead(root, watch, cEvent.seq, opts), { marked: true });
  assert.deepEqual(view(carol, C).unread, []);
  assert.equal(rowFor(root, ben, A).unread, 0);
});

// Saved lists, as `mergePart` keeps them: an entry the grouped reader wrote has a number (`ref`), the single one's none.
const ROOT_AT = "2026-03-10T09:00:00.000Z", LATER = "2026-03-10T10:00:00.000Z", LATEST = "2026-03-10T11:00:00.000Z";
const single = (key, code, text, date, at = ROOT_AT, firstSeq = 0) => ({ key, ref: null, code, text, date, firstSeenAt: at, firstSeq,
  sources: [{ source: "uspto-tsdr", part: "us-prosecution", ref: null }] });
const grouped = (key, ref, code, text, date, at = LATER, firstSeq = 1) => ({ key, ref, code, text, date, firstSeenAt: at, firstSeq,
  sources: [{ source: "uspto-tsdr", part: "us-prosecution", ref }] });
const proofOf = (entries) => [...provenRepeats({ entries }, "us-prosecution").keys()].sort();

test("only a proven second copy is a repeat: one to one, from the other reader, earlier, worded alike", () => {
  const old = [single("c:1", "QZTRA", "new application entered", "2026-01-05"), single("c:2", "PLMOB", "assigned to examiner", "2026-01-20")];
  assert.deepEqual(proofOf([...old, grouped("n:1", "101", "QZTR", "NEW APPLICATION ENTERED", "2026-01-05"),
    grouped("n:2", "102", "PLMO", "Assigned  to examiner", "2026-01-20")]), ["n:1", "n:2"], "case and spacing aside");

  // The other way round: a grouped baseline, then the single reader's copy.
  assert.deepEqual(proofOf([grouped("n:1", "101", "QZTR", "new application entered", "2026-01-05", ROOT_AT, 0),
    single("c:1", "QZTRA", "new application entered", "2026-01-05", LATER, 1)]), ["c:1"]);

  // Never a copy: other words, another day, a code from another family, an entry without words, the same reader.
  for (const [why, y] of [
    ["other words", grouped("n:9", "109", "QZTR", "new application corrected", "2026-01-05")],
    ["another day", grouped("n:9", "109", "QZTR", "new application entered", "2026-01-06")],
    ["another code", grouped("n:9", "109", "QZTX", "new application entered", "2026-01-05")],
    ["no words", grouped("n:9", "109", "QZTR", null, "2026-01-05")],
    ["same reader", single("c:9", "QZTRA", "new application entered", "2026-01-05", LATER, 1)],
  ]) assert.deepEqual(proofOf([old[0], y]), [], why);

  // An earlier entry seen at the same check, or one the announcing reader has also read, proves nothing.
  assert.deepEqual(proofOf([single("c:1", "QZTRA", "new application entered", "2026-01-05", LATER),
    grouped("n:1", "101", "QZTR", "new application entered", "2026-01-05")]), [], "not earlier");
  const both = { ...old[0], sources: [...old[0].sources, { source: "uspto-tsdr", part: "us-prosecution", ref: "101" }] };
  assert.deepEqual(proofOf([both, grouped("n:1", "101", "QZTR", "new application entered", "2026-01-05")]), [], "read by both readers");

  // Two identical old entries prove two copies, never a third identical entry announced after them.
  const twins = [single("c:5", "VRXNS", "examiner amendment entered", "2026-02-03"), single("c:5~2", "VRXNS", "examiner amendment entered", "2026-02-03")];
  const copies = ["105", "106"].map((r) => grouped(`n:${r}`, r, "VRXN", "examiner amendment entered", "2026-02-03"));
  const third = grouped("n:107", "107", "VRXN", "examiner amendment entered", "2026-02-03", LATEST);
  assert.deepEqual(proofOf([...twins, ...copies, third]), ["n:105", "n:106"]);

  // Another list, or an announced entry never kept by anything earlier, is never a copy.
  assert.equal(provenRepeats({ entries: [...old, grouped("n:1", "101", "QZTR", "new application entered", "2026-01-05")] }, "us-documents").size, 0);
  assert.equal(provenRepeats(null).size, 0);
});

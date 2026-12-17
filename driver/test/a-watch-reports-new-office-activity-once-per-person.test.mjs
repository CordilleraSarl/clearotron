// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startWatch, stopWatch, resumeWatch, markRead } from "../watch/watches.mjs";
import { noticePass } from "../watch/deliver.mjs";
import { claimDelivery } from "../watch/delivery-claims.mjs";
import { receipts, settleNotice } from "../watch/notices.mjs";
import { watchPacket } from "../watch/packet-names.mjs";
import { settleNotice as confirm } from "./_watch-courier.mjs";
import { load, save, filingFile, watchFile } from "../watch/store.mjs";

const at = (hours) => new Date(Date.parse("2026-10-12T08:00:00Z") + hours * 3600000);
const first = { account: "generic", organisation: "example-studio", email: "one@example.invalid", emailVerified: true, agent: "example-assistant" };
const second = { ...first, email: "two@example.invalid" };
const link = { href: "https://tsdr.uspto.gov/#caseNumber=09999999", label: "US 09999999" };
const entry = (ref, extra = {}) => ({ ref, text: "Filing amended", date: "2026-10-10", link, ...extra });

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-activity-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const inbox = new Map();
  const begin = async (person = first, number = "09999999", hour = 0) => {
    const read = { ok: true, office: "US", applicationNumber: number, mark: "Vellunox", owners: ["Example Studio"],
      statusKey: "630", status: { code: "630", text: "Filed", date: "2026-10-01" },
      source: "uspto-tsdr", officeRecord: link, readAt: at(hour).toISOString() };
    const { started } = await startWatch(root, person, { read, now: at(hour), intervalMs: 3600000 });
    assert.ok(started);
    return started;
  };
  const pass = (options = {}) => noticePass(root, {
    now: at(8), since: at(0).toISOString(), activityNotices: true,
    companyName: (w) => w.organisation, openWatch: (w) => "https://example.invalid/watch/" + w.id,
    handOff: (name, packet) => inbox.set(name, packet), outboxHas: (name) => inbox.has(name),
    removePacket: (name) => inbox.delete(name), ...options,
  });
  // Supply the persisted history that the personal notice pass reads after an office check.
  const append = (w, hour, part, entries, change = false) => {
    const file = filingFile(root, w.filingKey), filing = load(file);
    const owedTo = Object.keys(filing.followers);
    const event = (fields) => filing.events.push({ at: at(hour).toISOString(), seq: ++filing.seq, owedTo, ...fields });
    if (change) event({ kind: "change", from: { text: "Filed" }, to: { text: "Examined", date: "2026-10-10" } });
    filing.activity ??= {};
    const saved = filing.activity[part] ??= { entries: [] };
    const firstSeq = hour === 0 ? 0 : filing.seq + 1;
    const rows = entries.map((row) => ({ sources: [{ source: "uspto-tsdr", part, ref: row.ref, link: row.link }],
      ...row, key: part + ":n:" + row.ref, firstSeq, firstSeenAt: at(hour).toISOString() }));
    saved.entries.push(...rows);
    if (firstSeq) event({ kind: "activity", part, entries: rows.map((r) => r.key), late: rows.filter((r) => r.late).map((r) => r.key) });
    save(file, filing);
    return filing.seq;
  };
  return { root, begin, pass, append, inbox };
}

test("A silent starting history, one notice across parts and filings, one personal link per filing", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin(), b = await begin(first, "09999998");
  append(a, 0, "us-prosecution", [entry("0", { text: "Earlier filing" })]);
  assert.equal(pass().created, 0);
  append(a, 1, "us-prosecution", [entry("1"), entry("2", { date: null }), entry("3", { date: "2026-10-08", late: true })]);
  const dates = [{ label: "Due", date: "2026-11-02" }];
  append(a, 1, "us-board", [entry("4", { text: "Extension requested", board: "extension-request", dates,
    date: "2026-10-12", publishedOn: "2026-10-13", publishedLate: true,
    sources: [{ source: "uspto-tsdr", part: "us-prosecution", ref: "5", link }] })]);
  append(b, 1, "us-documents", [entry("6", { document: "example-document", link: { href: "javascript:alert(1)" } })]);
  assert.equal(pass().handedOver, 1);
  assert.equal(pass().handedOver, 0);
  assert.equal(inbox.size, 1);
  const [[name, p]] = inbox;
  assert.equal(watchPacket(name + ".pending").notice, "watch-activity");
  assert.equal(p.title, "2 filings · New activity");
  assert.deepEqual(p.filings.map((f) => f.links.openWatch), [b, a].map((w) => "https://example.invalid/watch/" + w.id));
  for (const f of p.filings) {
    assert.deepEqual(f.displayLinks, [
      { label: "Open watch", href: f.links.openWatch },
      ...(f.links.officeRecord ? [{ label: "Office record", href: f.links.officeRecord }] : []),
    ]);
  }
  const [doc, main] = p.filings;
  assert.equal(doc.entries[0].document, "example-document");
  assert.equal(doc.entries[0].link, null);
  assert.deepEqual(main.entries.map((e) => e.date), ["2026-10-10", null, "2026-10-08", "2026-10-12"]);
  assert.deepEqual(main.lines.map((l) => l.text), [
    "8 Oct 2026 · Filing amended",
    "10 Oct 2026 · Filing amended",
    "12 Oct 2026 · Board · Extension of time to oppose · Extension requested · first seen 13 Oct 2026",
    "Filing amended",
  ]);
  assert.equal(main.entries[3].publishedOn, "2026-10-13");
  assert.equal(main.entries[3].publishedLate, true);
  assert.equal(main.entries[3].onStartDay, true);
  assert.equal(main.entries[2].beforeStart, true);
  assert.equal(main.entries[1].onStartDay, undefined);
  assert.equal(main.entries[2].late, true);
  assert.deepEqual(main.entries[3].dates, dates);
  assert.equal(main.entries[3].board, "extension-request");
  assert.deepEqual(main.entries[3].sources[0].link, link);
  assert.equal(main.changes.length, 0);
  assert.doesNotMatch(JSON.stringify(p), /Earlier filing|status changed|owedTo|firstSeenAt|followers/);
  assert.equal(receipts(root)[0].events.length, 3);
});

test("A shared document warning cannot date a second company's checks to before its own watch", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin();
  await begin({ ...second, account: "other-example" }, a.number, 2);
  append(a, 3, "us-documents", [entry("1")]);
  const file = filingFile(root, a.filingKey), filing = load(file);
  Object.assign(filing.activity["us-documents"], { lastCompleteAt: at(0).toISOString(), unverifiedSince: at(1).toISOString() });
  save(file, filing);
  assert.equal(pass({ timeZone: "UTC" }).handedOver, 2);
  const warnings = new Map([...inbox.values()].map((p) => [p.recipient.email, p.filings[0].coverage]));
  assert.deepEqual(warnings.get(first.email), ["Documents not checked since 12 Oct 2026."]);
  assert.deepEqual(warnings.get(second.email), [], "there was no successful documents check for this person");
});

test("An observed status change joins its activity, but an unsupported courier receives the ordinary status alone", async (t) => {
  for (const enabled of [true, false]) {
    const { root, begin, pass, append, inbox } = fixture(t);
    const w = await begin();
    append(w, 1, "us-prosecution", [entry("1")], true);
    pass({ activityNotices: enabled || undefined });
    assert.equal(inbox.size, 1);
    const [p] = inbox.values();
    assert.equal(p.title, "Vellunox · Examined");
    assert.equal(p.kind, "watch-status-changed");
    if (enabled) {
      assert.equal(p.title, p.activity.filings[0].changes[0].title);
      assert.equal(p.activity.filings[0].changes[0].officeDate, "2026-10-10");
      assert.equal(p.activity.filings[0].changes[0].current, "Examined");
      assert.deepEqual(receipts(root).map((r) => r.events.length), [1, 1]);
    } else {
      assert.equal(p.activity, undefined);
      assert.equal(receipts(root).find((r) => r.kind === "watch-activity").state, "saved");
      assert.equal(pass().handedOver, 0);
    }
  }
});

test("Each changed filing keeps its own subject and activity. Only activity without a status can span filings", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const watches = [];
  for (const [i, number] of ["09999999", "09999998", "09999997", "09999996"].entries()) {
    const w = await begin(first, number);
    watches.push(w);
    const file = filingFile(root, w.filingKey), filing = load(file);
    filing.lastGood.mark = "Sample " + i;
    save(file, filing);
    append(w, 1, "us-documents", [entry("document-" + i)]);
    if (i < 2) append(w, 2, "us-prosecution", [entry("row-" + i)], true);
  }
  assert.equal(pass().handedOver, 3);
  assert.equal(pass().handedOver, 0);
  const packets = [...inbox.values()];
  assert.equal(packets.length, 3);
  for (const i of [0, 1]) {
    const p = packets.find((p) => p.title === "Sample " + i + " · Examined");
    assert.equal(p.kind, "watch-status-changed");
    assert.equal(p.activity.filings.length, 1);
    const [f] = p.activity.filings;
    assert.equal(f.applicationNumber, watches[i].number);
    assert.equal(f.links.openWatch, "https://example.invalid/watch/" + watches[i].id);
    assert.equal(p.title, f.changes[0].title);
    assert.equal(f.changes[0].sentence, "The status changed from Filed to Examined on 10 Oct 2026.");
    assert.deepEqual(f.entries.map((e) => e.ref), ["document-" + i, "row-" + i]);
    assert.equal(receipts(root).find((r) => r.id === p.deliveryId).events.length, 1);
    assert.equal(receipts(root).find((r) => r.id === p.activity.deliveryId).events.length, 2);
  }
  const only = packets.find((p) => p.kind === "watch-activity");
  assert.equal(only.title, "2 filings · New activity");
  assert.deepEqual(only.filings.map((f) => f.applicationNumber).sort(), watches.slice(2).map((w) => w.number).sort());
  assert.ok(only.filings.every((f) => f.changes.length === 0));
});

test("Activity cannot supply a missing status subject", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const w = await begin();
  const file = filingFile(root, w.filingKey), filing = load(file);
  filing.lastGood.mark = null;
  save(file, filing);
  append(w, 1, "us-prosecution", [entry("1")], true);
  assert.equal(pass().handedOver, 1);
  const [p] = inbox.values();
  assert.equal(p.kind, "watch-status-changed");
  assert.equal(p.title, null);
  assert.equal(p.activity, undefined);
  assert.equal(receipts(root).find((r) => r.kind === "watch-activity").state, "saved");
});

test("A pending status can reach the outbox after switch-off or loss of the optional evidence", async (t) => {
  for (const disable of [true, false]) {
    const { root, begin, pass, append, inbox } = fixture(t);
    const w = await begin();
    append(w, 1, "us-prosecution", [entry("1")], true);
    assert.equal(pass({ handOff: () => false }).notHanded, 1);
    const [status, activity] = receipts(root);
    assert.equal(status.kind, "watch-status-changed");
    assert.equal(activity.partOf, status.id);
    if (!disable) {
      const file = filingFile(root, w.filingKey), filing = load(file);
      filing.activity["us-prosecution"].entries = [];
      save(file, filing);
    }
    assert.equal(pass({ activityNotices: !disable }).handedOver, 1);
    const [packet] = inbox.values();
    assert.equal(packet.deliveryId, status.id);
    assert.equal(packet.title, "Vellunox · Examined");
    assert.equal(packet.activity, undefined);
    assert.deepEqual(receipts(root).map((r) => r.state), ["pending", "saved"]);
    assert.equal(confirm(root, status.id, { now: at(9), outcome: "sent", messageId: "example-message" }).settled.state, "sent");
    assert.equal(pass().handedOver, 0);
    assert.deepEqual(receipts(root).map((r) => r.state), ["sent", "saved"]);
  }
});

test("Paced office reads share one notice. A tied entry keeps the Board's words and both sources", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin();
  const path = filingFile(root, a.filingKey), filing = load(path);
  filing.events.push({ at: at(1).toISOString(), seq: ++filing.seq, kind: "change", owedTo: [a.id],
    from: { text: "Filed" }, to: { text: "Examined", date: "2026-10-10" } });
  save(path, filing);
  append(a, 1 + 1250 / 3600000, "us-documents", [entry("1", { document: "example-document" })]);
  append(a, 1 + 2500 / 3600000, "us-prosecution", [entry("2", { code: "123", proceeding: "example-a" })]);
  const f = load(path);
  const row = f.activity["us-prosecution"].entries[0];
  assert.equal(Date.parse(f.events[1].at) - Date.parse(f.events[0].at), 1250);
  row.tiedTo = { part: "us-board", key: "us-board:n:3" };
  const board = { ...row, key: row.tiedTo.key, text: "Board decision", dates: [{ label: "Due", date: "2026-11-02" }],
    sources: [{ source: "example-board", part: "us-board", ref: "3", link }],
    tiedTo: { part: "us-prosecution", key: row.key } };
  f.activity["us-board"] = { entries: [board] };
  save(path, f);
  assert.equal(pass().handedOver, 1);
  const [packet] = inbox.values();
  const [item] = packet.activity.filings;
  assert.equal(item.changes.length, 1);
  assert.equal(item.entries.length, 2);
  assert.equal(item.entries[1].part, "us-board");
  assert.equal(item.entries[1].text, board.text);
  assert.deepEqual(item.entries[1].dates, board.dates);
  assert.deepEqual(item.entries[1].sources.map((s) => s.part), ["us-prosecution", "us-board"]);
  assert.deepEqual(receipts(root).map((r) => r.events.length), [1, 2]);
  assert.equal(pass().handedOver, 0);
  assert.equal(confirm(root, packet.deliveryId, { now: at(9), outcome: "sent", messageId: "example-message",
    activityDeliveryId: packet.activity.deliveryId }).settled.state, "sent");
  assert.deepEqual(receipts(root).map((r) => r.state), ["sent", "sent"]);
  append(a, 10, "us-board", [entry("4", { correction: true, proceeding: "example-a" })]);
  assert.equal(pass({ now: at(11) }).handedOver, 1);
  assert.equal([...inbox.values()].at(-1).filings[0].entries[0].correction, true);
});

test("A read mark does not cancel a send. A stopped watch keeps earlier activity, never another person's entries", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin();
  const seq = append(a, 1, "us-prosecution", [entry("1")]);
  await markRead(root, a, seq);
  assert.deepEqual(load(watchFile(root, a)).read, [seq]);
  const b = await begin(second, a.number, 2);
  await stopWatch(root, a, { now: at(3) });
  append(b, 4, "us-prosecution", [entry("2")]);
  await resumeWatch(root, a, { now: at(5) });
  append(a, 6, "us-prosecution", [entry("3")]);
  assert.equal(pass().handedOver, 2);
  for (const w of [a, b]) {
    const p = [...inbox.values()].find((packet) => packet.recipient.email === w.email);
    assert.deepEqual(p.filings[0].entries.map((e) => e.ref), [w === a ? "1" : "2", "3"]);
  }
});

test("Tenants, recipients, agent routes and the delivery start remain separate", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin(), b = await begin({ ...first, organisation: "example-workshop" });
  await begin(second);
  await begin({ ...first, email: "three@example.invalid", emailVerified: false });
  const c = await begin({ ...first, agent: "other-assistant" }, "09999998");
  append(a, 1, "us-prosecution", [entry("1")]);
  append(a, 3, "us-prosecution", [entry("2")]);
  append(c, 3, "us-prosecution", [entry("3")]);
  assert.equal(pass({ since: at(2).toISOString() }).handedOver, 4);
  assert.equal(receipts(root).filter((r) => r.state === "saved").length, 4);
  assert.equal(new Set([...inbox.values()].map((p) => p.deliveryId)).size, 4);
  for (const p of inbox.values()) {
    assert.equal(p.company, p.recipient.organisation);
    assert.equal(p.organisation, p.recipient.organisation);
    assert.equal(p.filings.length, 1);
    assert.deepEqual(p.filings[0].entries.map((e) => e.ref), [p.agent === c.agent ? "3" : "2"]);
    if (p.organisation === b.organisation) assert.ok(p.filings[0].links.openWatch.endsWith(b.id));
    assert.notEqual(p.recipient.email, "three@example.invalid");
  }
  assert.equal(pass().created, 0);
});

test("A failed write survives a restart. A failed send is retried under the same receipt and a new claim", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin();
  append(a, 1, "us-prosecution", [entry("1")]);
  assert.equal(pass({ handOff: () => null }).notHanded, 1);
  const [{ id }] = receipts(root);
  assert.equal(pass({ activityNotices: false }).handedOver, 0);
  assert.equal(pass().handedOver, 1);
  const caller = { courier: "example-courier" };
  const claim = (hour) => claimDelivery(root, id, { test: false, caller, activityDeliveryId: id, now: at(hour),
    outboxHas: (name) => inbox.has(name), removePacket: (name) => inbox.delete(name), maySend: () => true });
  const firstClaim = claim(9);
  assert.ok(firstClaim.claimed);
  assert.equal(claim(9).claimed, false);
  const settle = (c, outcome, hour) => settleNotice(root, id, { caller: { ...caller, claimToken: c.claimToken },
    outcome, via: "email", messageId: outcome === "sent" ? "example-proof" : null, now: at(hour), removePacket: () => {} });
  assert.equal(settle(firstClaim, "failed", 9).settled.state, "failed");
  const next = claim(10);
  assert.ok(next.claimed);
  assert.notEqual(next.claimToken, firstClaim.claimToken);
  assert.equal(settle(next, "sent", 10).settled.state, "sent");
  assert.equal(pass({ now: at(11) }).handedOver, 0);
  assert.equal(receipts(root).length, 1);
  assert.equal(receipts(root)[0].sent.messageId, "example-proof");
});

test("Delivery off, unavailable grants and access lost at handoff cannot leak or replay activity", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin();
  append(a, 1, "us-prosecution", [entry("1")]);
  assert.equal(pass({ since: null }).handedOver, 0);
  append(a, 2, "us-prosecution", [entry("2")]);
  assert.equal(pass({ maySend: () => null }).notHanded, 1);
  assert.equal(pass({ maySend: () => false }).handedOver, 0);
  assert.equal(pass().handedOver, 0);
  assert.equal(inbox.size, 0);
  assert.ok(receipts(root).every((r) => r.state === "saved"));
});

test("A correction reaches only a person already sent the affected proceeding, including unnumbered extensions", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin(), b = await begin(second);
  const c = await begin(first, "09999998");
  const extension = { type: "EXT", board: "extension-request" };
  append(a, 1, "us-board", [entry("1", { proceeding: "example-a" }), entry("2", extension)]);
  assert.equal(pass({ now: at(1) }).handedOver, 2);
  const sent = receipts(root).find((r) => r.recipient.email === a.email);
  assert.equal(confirm(root, sent.id, { now: at(2), outcome: "sent", messageId: "example-message" }).settled.state, "sent");
  const correction = (ref, fields) => entry(ref, { correction: true, ...fields });
  append(c, 3, "us-board", [correction("3", extension)]);
  append(a, 3, "us-board", [correction("4", extension), correction("5", { proceeding: "example-a" }),
    correction("6", { proceeding: "example-b" }), entry("7", { proceeding: "example-b" })]);
  assert.equal(pass({ now: at(3), handOff: () => null }).notHanded, 1);
  const pending = receipts(root).find((r) => r.recipient.email === b.email && r.handedOffAt);
  assert.equal(confirm(root, pending.id, { now: at(4), outcome: "sent", messageId: "other-message" }).settled.state, "sent");
  inbox.clear();
  assert.equal(pass().handedOver, 2);
  for (const packet of inbox.values()) {
    assert.equal(packet.filings.length, 1);
    const [filing] = packet.filings;
    assert.equal(filing.applicationNumber, a.number);
    assert.deepEqual(filing.entries.map((r) => r.ref), ["4", "5", "7"]);
  }
  assert.equal(pass().handedOver, 0);
});

test("A correction waits through failure and retry, and never follows a withdrawn original", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin(), b = await begin(second);
  const event = { type: "EXT", board: "extension-request" };
  append(a, 1, "us-board", [entry("1", event)]);
  assert.equal(pass({ now: at(1), maySend: (who) => who.email !== b.email }).handedOver, 1);
  const [original] = inbox.values();
  assert.equal(original.recipient.email, a.email);
  append(a, 2, "us-board", [entry("2", { ...event, correction: true })]);
  assert.equal(pass({ now: at(2) }).handedOver, 0);
  assert.equal(confirm(root, original.deliveryId, { now: at(3), outcome: "failed" }).settled.state, "failed");
  assert.equal(pass({ now: at(4) }).handedOver, 0);
  assert.equal(confirm(root, original.deliveryId, { now: at(5), outcome: "sent", messageId: "example-proof" }).settled.state, "sent");
  assert.equal(pass({ now: at(6) }).handedOver, 1);
  assert.equal(inbox.size, 2);
  const correction = [...inbox.values()].at(-1);
  assert.equal(correction.recipient.email, a.email);
  assert.deepEqual(correction.filings[0].entries.map((e) => e.ref), ["2"]);
  assert.equal(pass().handedOver, 0);
});

test("A correction follows a possibly delivered original without resending the original", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin();
  const proceeding = "example-proceeding";
  append(a, 1, "us-board", [entry("1", { proceeding })]);
  assert.equal(pass({ now: at(1) }).handedOver, 1);
  const [original] = inbox.values();
  assert.equal(confirm(root, original.deliveryId, { now: at(2), outcome: "uncertain" }).settled.state, "uncertain");
  inbox.clear();
  append(a, 3, "us-board", [entry("2", { proceeding, correction: true })]);
  assert.equal(pass().handedOver, 1);
  const [p] = inbox.values();
  assert.deepEqual(p.filings[0].entries.map((row) => row.ref), ["2"]);
  assert.equal(pass().handedOver, 0);
});

test("A Board extension correction uses the filing's own scope even when its entry type is a single letter", async (t) => {
  const { root, begin, pass, append, inbox } = fixture(t);
  const a = await begin(), b = await begin(second);
  const scope = "EXT:" + a.number;
  const correction = { scope, type: "T", board: "other", proceeding: null, code: "791", correction: true };
  append(a, 1, "us-board", [entry(scope + ":1", { type: "T", board: "extension-request", proceeding: null, code: "1000" })]);
  assert.equal(pass({ now: at(1) }).handedOver, 2);
  const originals = [...inbox.values()];
  const sent = (w, hour) => confirm(root, originals.find((p) => p.recipient.email === w.email).deliveryId, {
    now: at(hour), outcome: "sent", messageId: "example-" + hour,
  });
  assert.equal(sent(a, 2).settled.state, "sent");
  append(a, 3, "us-board", [entry(scope + ":2", correction),
    entry("EXT:09999998:2", { ...correction, scope: "EXT:09999998" })]);
  assert.equal(pass({ now: at(3) }).handedOver, 1);
  assert.equal([...inbox.values()].at(-1).recipient.email, a.email);
  assert.equal(sent(b, 4).settled.state, "sent");
  assert.equal(pass({ now: at(5) }).handedOver, 1);
  assert.equal([...inbox.values()].at(-1).recipient.email, b.email);
  for (const packet of [...inbox.values()].slice(2)) assert.deepEqual(packet.filings[0].entries.map((r) => r.ref), [scope + ":2"]);
  assert.equal(pass().handedOver, 0);
});

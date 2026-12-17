// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented ST.96, document and Board replies, invented filings and people on a temporary disk; no network
//
// A SECOND PERSON STARTING TO FOLLOW A FILING NEVER POSTPONES THE CHECK ITS FOLLOWERS ARE DUE, AND TAKES NOTHING FROM THEM.
//
// A start reads the filing's status and history, never its documents or the Board. It used to reschedule the filing's
// next check a full interval on, so a second person starting just before a due check put off the first person's read
// of the documents and the Board by that much, and repeated starts could put it off again each time. The check stays
// when it was due. A change the start's read finds is still the earlier follower's news, never absorbed into the new
// follower's starting point. Every person, mark, filing, code and wording here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { watchSourceFor } from "../watch/sources.mjs";
import { checkPass } from "../watch/checker.mjs";
import { previewFor, startFor } from "../watch/service.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { documentPartsOf } from "../watch/sources/uspto-tsdr-documents.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const at = (hours) => new Date(Date.parse("2026-03-10T09:00:00Z") + hours * HOUR_MS);
const N = "99999811";
const person = (email) => ({ account: "example-studio", organisation: null, email, emailVerified: true, agent: "example-assistant" });
const anna = person("anna@example.invalid"), ben = person("ben@example.invalid");

const FILED = { code: "QZTRA", text: "NEW APPLICATION ENTERED", date: "2026-01-05" };
const PUBLISHED = { code: "PUBRA", text: "NOTICE OF PUBLICATION", date: "2026-03-10" };
const PLAIN = { code: 641, date: "2026-02-04", wording: "NON-FINAL ACTION E-MAILED" };
const APPROVED = { code: 660, date: "2026-03-10", wording: "APPROVED FOR PUBLICATION" };
const EXTENSION = { ref: "EXT/8", code: "1000", text: "REQUEST FOR EXTENSION", date: "2026-03-10", board: "extension-request" };

const st96 = (status, events) => `<?xml version="1.0" encoding="UTF-8"?>`
  + `<ns2:TrademarkTransaction xmlns:ns1="http://www.wipo.int/standards/XMLSchema/ST96/Common" xmlns:ns2="http://www.wipo.int/standards/XMLSchema/ST96/Trademark">`
  + `<ns2:TrademarkTransactionBody><ns2:TransactionContentBag><ns2:TransactionData><ns2:TrademarkBag><ns2:Trademark>`
  + `<ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${N}</ns1:ApplicationNumberText></ns1:ApplicationNumber>`
  + `<ns2:MarkCurrentStatusCode>${status.code}</ns2:MarkCurrentStatusCode><ns2:MarkCurrentStatusDate>${status.date}</ns2:MarkCurrentStatusDate>`
  + `<ns2:MarkCurrentStatusExternalDescriptionText>${status.wording}</ns2:MarkCurrentStatusExternalDescriptionText>`
  + `<ns2:MarkRepresentation><ns2:MarkReproduction><ns2:WordMarkSpecification><ns2:MarkVerbalElementText>Taveroq</ns2:MarkVerbalElementText>`
  + `</ns2:WordMarkSpecification></ns2:MarkReproduction></ns2:MarkRepresentation><ns2:MarkEventBag>`
  + events.map((e) => `<ns2:MarkEvent><ns2:MarkEventCategory>I</ns2:MarkEventCategory><ns2:NationalMarkEvent><ns2:MarkEventCode>${e.code}</ns2:MarkEventCode>`
    + `<ns2:MarkEventDescriptionText>${e.text}</ns2:MarkEventDescriptionText></ns2:NationalMarkEvent><ns2:MarkEventDate>${e.date}</ns2:MarkEventDate></ns2:MarkEvent>`).join("")
  + `</ns2:MarkEventBag></ns2:Trademark></ns2:TrademarkBag></ns2:TransactionData></ns2:TransactionContentBag></ns2:TrademarkTransactionBody></ns2:TrademarkTransaction>`;
const doc = (index) => `<Document><SerialNumber>${N}</SerialNumber><MailRoomDate>2026-03-10-04:00</MailRoomDate>
  <ScanDateTime>2026-03-10T12:0${index}:00-04:00</ScanDateTime><TotalPageQuantity>1</TotalPageQuantity>
  <DocumentTypeCode>FILE</DocumentTypeCode><DocumentTypeDescriptionText>FILING</DocumentTypeDescriptionText>
  <UrlPathList><UrlPath>https://tsdr.uspto.gov/documents/${N}-${index}.pdf</UrlPath></UrlPathList></Document>`;
const reply = (body) => ({ status: 200, text: async () => body, headers: { get: () => null } });

/** TSDR as a watch reaches it, for one filing: what it holds now, and every request made of it. */
function office({ status = PLAIN, history = [FILED], documents = [1], board = [] } = {}) {
  const calls = [];
  const send = async (url) => {
    const { pathname } = new URL(url);
    if (/\/casestatus\/sn\d{8}\/info\.xml$/.test(pathname)) { calls.push("status"); return reply(st96(status, history)); }
    if (pathname.endsWith("/casedocs/bundle.xml")) { calls.push("documents"); return reply(`<DocumentList>${documents.map(doc).join("")}</DocumentList>`); }
    throw new Error(`no invented reply for ${pathname}`);
  };
  const boardFor = () => { calls.push("board"); return { part: "us-board", complete: true, through: "2026-03-10", entries: board }; };
  const settings = { activity: true, "uspto-tsdr": { key: "invented" } };
  return { calls, sourceFor: (name) => watchSourceFor(name, { settings, transport: { send, batch: true, documentPartsOf, boardFor } }) };
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-second-follower-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(-1).toISOString() }));
  return root;
}
async function start(root, who, sourceFor, hour) {
  const deps = { activity: true, sourceFor, now: () => at(hour) };
  const { read } = await previewFor(root, who, { office: "US", number: N }, deps);
  const { started } = await startFor(root, who, { office: "US", number: N, preview: read }, deps);
  assert.ok(started);
  return started;
}
const pass = (root, sourceFor, hour) => checkPass(root, { sourceFor, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(hour) });
const filing = (root) => load(filingFile(root, `US:${N}`));

test("a second person starting just before a due check: the check runs when due, and each change goes to whoever is owed it", async (t) => {
  const root = workspace(t);
  const a = await start(root, anna, office().sourceFor, 0);
  await pass(root, office().sourceFor, 1);
  const due = filing(root).nextAttemptAt;
  assert.equal(due, at(2).toISOString());

  // Before the next check the office records a new status, a history entry, a document and a Board entry. Ben starts.
  const now = { status: APPROVED, history: [PUBLISHED, FILED], documents: [1, 2], board: [EXTENSION] };
  const atStart = office(now);
  await start(root, ben, atStart.sourceFor, 1.9);
  assert.ok(!atStart.calls.includes("documents") && !atStart.calls.includes("board"), "a start reads status and history only");
  assert.equal(filing(root).nextAttemptAt, due, "and leaves the filing's check when it was due");
  const owed = (kind, part) => filing(root).events.filter((e) => e.kind === kind && (e.part ?? null) === part).map((e) => e.owedTo.toSorted());
  assert.deepEqual(owed("change", null), [[a.id]], "the status change is Anna's news, never absorbed into Ben's start");
  assert.deepEqual(owed("activity", "us-prosecution"), [[a.id]]);

  // The check runs when it was due and reads every list; the document and Board entry are news at once.
  const due2 = office(now);
  const result = await pass(root, due2.sourceFor, 2);
  assert.ok(due2.calls.includes("documents") && due2.calls.includes("board"));
  assert.equal(result.events.length, 2);
  for (const part of ["us-documents", "us-board"]) assert.ok(owed("activity", part).length === 1 && owed("activity", part)[0].includes(a.id), part);

  // A start on a filing nobody follows yet, or a later check, schedules as before.
  assert.equal(filing(root).nextAttemptAt, at(3).toISOString());
  const c = await start(root, person("cara@example.invalid"), office(now).sourceFor, 2.5);
  assert.ok(c);
  assert.equal(filing(root).nextAttemptAt, at(3).toISOString(), "a start never moves an earlier check later");
});

test("starts one after another never put the check off: it runs at its time each interval", async (t) => {
  const root = workspace(t);
  await start(root, anna, office().sourceFor, 0);
  for (let h = 1; h <= 3; h++) {
    await start(root, person(`p${h}@example.invalid`), office().sourceFor, h - 0.1);
    const o = office();
    await pass(root, o.sourceFor, h);
    assert.ok(o.calls.includes("documents"), `hour ${h}: the due check read the documents`);
    assert.equal(filing(root).nextAttemptAt, at(h + 1).toISOString());
  }
});

test("the first start of a filing schedules its first check one interval on, as before", async (t) => {
  const root = workspace(t);
  await start(root, anna, office().sourceFor, 0.25);
  assert.equal(filing(root).nextAttemptAt, at(1.25).toISOString());
});

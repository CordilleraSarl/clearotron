// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented ST.96 and grouped TSDR replies, invented filings and a person on a temporary disk; no network
//
// A US STATUS THE OFFICE WRITES IN CAPITALS, OVER MORE THAN ONE SENTENCE, SHOWS ITS FIRST SENTENCE ON THE SCREEN, WHICHEVER
// WAY IT WAS READ AND HOWEVER IT WAS STORED.
//
// The whole path runs here: the office's reply, through the reader and readFiling, the start, a grouped check and a
// second one, the rows and the filing the portal's routes answer with, and the screen's own shortStatus. The server
// puts a wording in capitals into sentence case before it stores it, so the sentence that follows the first arrives
// with no capital to mark it. Stores already hold the wording in the two earlier forms, capitals with the office's link
// and sentence case, and each must read the same before and after the next grouped check. An abbreviation's full stop
// ends no sentence. Every filing, code and wording here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { watchSourceFor } from "../watch/sources.mjs";
import { checkPass } from "../watch/checker.mjs";
import { previewFor, startFor, listWatches, watchDetail } from "../watch/service.mjs";
import { filingFile, load, save } from "../watch/store.mjs";
import { HOUR_MS } from "../watch/health.mjs";
import { shortStatus } from "../../portal-ui/src/contract/watch.ts";

const at = (hours) => new Date(Date.parse("2026-03-10T09:00:00Z") + hours * HOUR_MS);
const [A, B] = ["99999811", "99999812"];
const reader = { account: "example-studio", organisation: null, email: "reader@example.invalid", emailVerified: true, agent: "example-assistant" };

const LINKED = { code: 641, date: "2026-02-04", wording: 'A RESPONSE IS DUE. SEE <a href="https://example.invalid/office-letter" target="_blank">THE OFFICE LETTER</a> FOR DETAILS.' };
const SECTION = { code: 700, date: "2026-02-05", wording: "SEC. 8 (6-YR) ACCEPTED. THE REGISTRATION REMAINS IN FORCE." };
const NUMBERED = { code: 800, date: "2026-02-06", wording: "REGISTERED UNDER NO. 5 IN THE U.S. REGISTER. MAINTENANCE IS DUE LATER." };
const HISTORY = [{ n: 1, code: "QZTRA", text: "NEW APPLICATION ENTERED", date: "2026-01-05", category: "I" }];

const escape = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const st96 = (serial, status) => `<?xml version="1.0" encoding="UTF-8"?>`
  + `<ns2:TrademarkTransaction xmlns:ns1="http://www.wipo.int/standards/XMLSchema/ST96/Common" xmlns:ns2="http://www.wipo.int/standards/XMLSchema/ST96/Trademark">`
  + `<ns2:TrademarkTransactionBody><ns2:TransactionContentBag><ns2:TransactionData><ns2:TrademarkBag><ns2:Trademark>`
  + `<ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${serial}</ns1:ApplicationNumberText></ns1:ApplicationNumber>`
  + `<ns2:MarkCurrentStatusCode>${status.code}</ns2:MarkCurrentStatusCode><ns2:MarkCurrentStatusDate>${status.date}</ns2:MarkCurrentStatusDate>`
  + `<ns2:MarkCurrentStatusExternalDescriptionText>${escape(status.wording)}</ns2:MarkCurrentStatusExternalDescriptionText>`
  + `<ns2:MarkRepresentation><ns2:MarkReproduction><ns2:WordMarkSpecification><ns2:MarkVerbalElementText>Taveroq</ns2:MarkVerbalElementText>`
  + `</ns2:WordMarkSpecification></ns2:MarkReproduction></ns2:MarkRepresentation>`
  + `<ns2:MarkEventBag>${HISTORY.map((e) => `<ns2:MarkEvent><ns2:MarkEventCategory>${e.category}</ns2:MarkEventCategory><ns2:NationalMarkEvent>`
    + `<ns2:MarkEventCode>${e.code}</ns2:MarkEventCode><ns2:MarkEventDescriptionText>${e.text}</ns2:MarkEventDescriptionText>`
    + `<ns2:MarkEventEntryNumber>${e.n}</ns2:MarkEventEntryNumber></ns2:NationalMarkEvent><ns2:MarkEventDate>${e.date}</ns2:MarkEventDate></ns2:MarkEvent>`).join("")}</ns2:MarkEventBag>`
  + `</ns2:Trademark></ns2:TrademarkBag></ns2:TransactionData></ns2:TransactionContentBag></ns2:TrademarkTransactionBody></ns2:TrademarkTransaction>`;
const multiStatus = (numbers, statusOf) => JSON.stringify({ transactionList: [{ trademarks: numbers.map((serial) => ({
  status: { serialNumber: Number(serial), status: statusOf(serial).code, statusDate: statusOf(serial).date, extStatusDesc: statusOf(serial).wording },
  prosecutionHistory: HISTORY.map((e) => ({ serialNumber: Number(serial), entryNumber: e.n + 100, entryCode: e.code.slice(0, -1),
    entryType: e.category, entryDesc: e.text.toLowerCase(), entryDate: `${e.date}T00:00:00.000` })) })) }], missedElements: [] });

/** TSDR as the watch reaches it: the single reply for a filing read alone, the grouped reply for several. */
function office(statusOf) {
  const calls = [];
  const reply = (body) => ({ status: 200, text: async () => body, headers: { get: () => null } });
  const send = async (url) => {
    const { pathname, searchParams } = new URL(url);
    const one = pathname.match(/\/casestatus\/sn(\d{8})\/info\.xml$/)?.[1];
    if (one) { calls.push("single"); return reply(st96(one, statusOf(one))); }
    if (pathname.endsWith("/caseMultiStatus/sn")) { calls.push("grouped"); return reply(multiStatus(searchParams.get("ids").split(","), statusOf)); }
    throw new Error(`no invented reply for ${pathname}`);
  };
  const settings = { activity: true, "uspto-tsdr": { key: "invented" } };
  return { calls, sourceFor: (name) => watchSourceFor(name, { settings, transport: { send, batch: true } }) };
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-capitals-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(-1).toISOString() }));
  return root;
}
async function start(root, number, sourceFor) {
  const deps = { activity: true, sourceFor, now: () => at(0) };
  const { read } = await previewFor(root, reader, { office: "US", number }, deps);
  assert.equal(read.ok, true);
  const { started } = await startFor(root, reader, { office: "US", number, preview: read }, deps);
  assert.ok(started);
  return started;
}
const pass = (root, sourceFor, hour) => checkPass(root, { sourceFor, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(hour) });
/** What the Watch list line and the opened filing show for a filing's status, from the routes' own answers. */
function shown(root, watch) {
  const row = listWatches(root, reader, { activity: true }).items.find((r) => r.number === watch.number);
  const detail = watchDetail(root, reader, watch.id, { activity: true, sourceFor: () => null });
  return { line: shortStatus(row.status), panel: shortStatus(detail.status), sent: row.status.text };
}

test("a two-sentence status in capitals shows its first sentence after the start, a grouped check and a second one", async (t) => {
  const root = workspace(t);
  const o = office(() => LINKED);
  const a = await start(root, A, o.sourceFor);
  await start(root, B, o.sourceFor);
  // The premise this test exists for: the server sends the wording in sentence case, its second sentence in lower case.
  assert.equal(shown(root, a).sent, "A response is due. see the office letter for details.");
  assert.deepEqual([shown(root, a).line, shown(root, a).panel], ["A response is due", "A response is due"], "after the start");
  for (const hour of [1, 2]) {
    const g = office(() => LINKED);
    const result = await pass(root, g.sourceFor, hour);
    assert.deepEqual(g.calls, ["grouped"], `hour ${hour}: both filings are read together`);
    assert.deepEqual(result.events.map((e) => e.kind), [], `hour ${hour}: the same status is no news`);
    assert.deepEqual([shown(root, a).line, shown(root, a).panel], ["A response is due", "A response is due"], `hour ${hour}`);
  }
});

test("a status stored in either earlier form reads as its first sentence, before and after the next two grouped checks", async (t) => {
  for (const stored of [LINKED.wording, "A response is due. see the office letter for details."]) {
    const root = workspace(t);
    const o = office(() => LINKED);
    const a = await start(root, A, o.sourceFor);
    await start(root, B, o.sourceFor);
    // The store as an earlier build left it: the office's capitals with its link, or already in sentence case.
    const file = filingFile(root, `US:${A}`);
    const record = load(file);
    save(file, { ...record, lastGood: { ...record.lastGood, status: { ...record.lastGood.status, text: stored } } });
    assert.equal(shown(root, a).line, "A response is due", `stored as ${JSON.stringify(stored.slice(0, 24))}: before the next check`);
    for (const hour of [1, 2]) {
      const result = await pass(root, office(() => LINKED).sourceFor, hour);
      assert.deepEqual(result.events.map((e) => e.kind), [], `hour ${hour}: a wording kept in another form is no change`);
      assert.deepEqual([shown(root, a).line, shown(root, a).panel], ["A response is due", "A response is due"], `hour ${hour}`);
    }
  }
});

test("an abbreviation's full stop ends no sentence, through the server as on the screen", async (t) => {
  const root = workspace(t);
  const statusOf = (n) => (n === A ? SECTION : NUMBERED);
  const a = await start(root, A, office(statusOf).sourceFor);
  const b = await start(root, B, office(statusOf).sourceFor);
  for (const hour of [0, 1]) {
    if (hour) await pass(root, office(statusOf).sourceFor, hour);
    assert.equal(shown(root, a).line, "Sec. 8 (6-yr) accepted", `hour ${hour}`);
    assert.equal(shown(root, b).line, "Registered under no. 5 in the u.s. register", `hour ${hour}`);
  }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — an invented office reply, a temporary watch store and an in-memory outbox
//
// A status change, a refused office key and a recovery must reach the same person with the
// same links whether or not the installation also reads activity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatchChecks, settingsFromEnv } from "../watch/schedule.mjs";
import { REHEARSAL_ACTIVITY_SETTING } from "../watch/source-catalogue.mjs";
import { watchSourceFor } from "../watch/sources.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { startWatch } from "../watch/watches.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const number = "00000013", companion = "00000014";
const person = { account: "example", organisation: null, email: "reader@example.invalid", emailVerified: true };
const grants = { tenants: { example: { accounts: [person.account], users: { [person.email]: [person.account] } } },
  people: { [person.email]: { run: true } } };
const at = (hours) => new Date(Date.parse("2030-01-03T08:00:00Z") + hours * HOUR_MS);
const openWatch = "https://portal.example.invalid/watch";
const added = { entryNumber: 2, entryCode: "AMND", entryDesc: "AMENDMENT RECEIVED", entryDate: "2030-01-03" };
const history = (mixed) => [
  { entryNumber: 1, entryCode: "NWAP", entryDesc: "NEW APPLICATION ENTERED", entryDate: "2029-12-01" },
  ...(mixed ? [added] : []),
];
const xml = (serial, code, words, mixed = false) => `<t:TrademarkTransaction xmlns:t="tm"><t:TrademarkBag><t:Trademark>
  <t:ApplicationNumber><t:IPOfficeCode>US</t:IPOfficeCode><t:ApplicationNumberText>${serial}</t:ApplicationNumberText></t:ApplicationNumber>
  <t:MarkVerbalElementText>Vuzeliqo</t:MarkVerbalElementText><t:MarkCurrentStatusCode>${code}</t:MarkCurrentStatusCode>
  <t:MarkCurrentStatusDate>2030-01-03</t:MarkCurrentStatusDate>
  <t:NationalTrademarkInformation><t:MarkCurrentStatusExternalDescriptionText>${words}</t:MarkCurrentStatusExternalDescriptionText></t:NationalTrademarkInformation>
  <t:MarkEventBag>${history(mixed).map((e) => `<t:MarkEvent><t:MarkEventCategory>Prosecution History</t:MarkEventCategory>
  <t:NationalMarkEvent><t:MarkEventCode>${e.entryCode}</t:MarkEventCode><t:MarkEventDescriptionText>${e.entryDesc}</t:MarkEventDescriptionText></t:NationalMarkEvent>
  <t:MarkEventDate>${e.entryDate}</t:MarkEventDate></t:MarkEvent>`).join("")}</t:MarkEventBag>
  </t:Trademark></t:TrademarkBag></t:TrademarkTransaction>`;

const group = (mixed) => JSON.stringify({ size: 2, transactionList: [{ trademarks: [{
  status: { serialNumber: Number(number), status: 686, extStatusDesc: "PUBLISHED FOR OPPOSITION", statusDate: "2030-01-03" },
  prosecutionHistory: history(mixed),
}, {
  status: { serialNumber: Number(companion), status: 630, extStatusDesc: "NEW APPLICATION", statusDate: "2030-01-03" },
  prosecutionHistory: history(false),
}] }] });

async function captured(enabled, grouped, mixed = false) {
  const root = mkdtempSync(join(tmpdir(), "watch-links-"));
  try {
    mkdirSync(join(root, "watching"));
    writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(-1).toISOString() }));
    const env = { CLEAROTRON_WATCH_TSDR_KEY: "invented", ...(enabled ? { [REHEARSAL_ACTIVITY_SETTING]: "on" } : {}) };
    let hours = 0;
    const now = () => at(hours);
    const calls = [];
    const serials = grouped ? [number, companion] : [number];
    const singles = serials.map((n) => `/ts/cd/casestatus/sn${n}/info.xml`);
    const batch = "/ts/cd/caseMultiStatus/sn", documents = "/ts/cd/casedocs/bundle.xml";
    const send = async (url) => {
      const { pathname } = new URL(url);
      calls.push(pathname);
      const serial = serials[singles.indexOf(pathname)];
      const text = pathname === documents ? "<DocumentList></DocumentList>" : pathname === batch ? group(mixed)
        : hours && serial === number ? xml(number, 686, "PUBLISHED FOR OPPOSITION", mixed) : xml(serial, 630, "NEW APPLICATION");
      return { status: hours === 3 ? 401 : 200, headers: { get: () => null }, text: async () => text };
    };
    const source = watchSourceFor("US", { settings: settingsFromEnv(env), transport: { send } });
    for (const serial of serials) {
      const read = await readFiling({ office: "US", number: serial }, { source, now });
      const result = await startWatch(root, person, { read, now: now(), intervalMs: HOUR_MS });
      assert.ok(result.started);
    }
    const packets = new Map();
    assert.deepEqual(calls, singles);
    const worker = startWatchChecks({ root, env, now, transport: { send }, setTimer: () => null,
      names: () => () => "Example", openWatch: () => openWatch, loadGrants: () => structuredClone(grants),
      handOff: (name, packet) => packets.set(name, packet), outboxHas: (name) => packets.has(name), removePacket: () => {}, sleep: async () => {} });
    for (hours of mixed ? [1.5] : [1.5, 3, 4.5]) {
      calls.length = 0;
      await worker.tick();
      if (enabled) assert.deepEqual(calls, [grouped ? batch : singles[0], documents]);
      else assert.deepEqual(calls.sort(), singles);
    }
    const saved = load(filingFile(root, "US:" + number));
    assert.equal(Boolean(saved.activity?.["us-prosecution"]), enabled);
    return [...packets.values()];
  } finally { rmSync(root, { recursive: true, force: true }); }
}

for (const grouped of [false, true]) {
  const mode = grouped ? "two filings" : "one filing";
  test(`status, interruption and recovery keep the same recipients, links and labels with activity off and on for ${mode}`, async () => {
    const off = await captured(false, grouped);
    assert.deepEqual(await captured(true, grouped), off);
    assert.deepEqual(off.map((p) => p.kind), ["watch-status-changed", "watch-checks-interrupted", "watch-checks-resumed"]);
    const [status, ...episodes] = off;
    for (const packet of off) {
      assert.equal(packet.recipient.email, person.email);
      assert.equal(packet.recipient.account, person.account);
      assert.ok(packet.title);
      assert.equal(packet.activity, undefined);
    }
    assert.equal(status.links.openWatch, openWatch);
    assert.ok(status.links.officeRecord);
    const office = { label: "Office record", href: status.links.officeRecord };
    assert.deepEqual(status.displayLinks, [{ label: "Open watch", href: openWatch }, office]);
    for (const packet of episodes) {
      assert.equal(packet.filings.length, grouped ? 2 : 1);
      assert.equal(packet.filings.find((f) => f.applicationNumber === number).officeRecord, office.href);
      for (const filing of packet.filings) assert.deepEqual(filing.displayLinks, [{ label: office.label, href: filing.officeRecord }]);
    }
  });

  test(`the worker adds only the matching activity section to an ordinary status packet when checking ${mode}`, async () => {
    const off = await captured(false, grouped, true);
    const on = await captured(true, grouped, true);
    assert.equal(on.length, 1);
    const { activity, ...status } = on[0];
    assert.deepEqual([status], off);
    assert.equal(status.kind, "watch-status-changed");
    assert.ok(activity.deliveryId && activity.deliveryId !== status.deliveryId);
    assert.equal(activity.filings.length, 1);
    const [filing] = activity.filings;
    assert.equal(filing.applicationNumber, number);
    assert.equal(filing.line, status.line);
    assert.deepEqual(filing.links, status.links);
    assert.deepEqual(filing.displayLinks, status.displayLinks);
    assert.deepEqual(filing.changes.map((c) => [c.title, c.sentence]), [[status.title, status.sentence]]);
    assert.deepEqual(filing.entries.map((e) => [e.part, e.text, e.date]), [["us-prosecution", added.entryDesc, added.entryDate]]);
  });
}

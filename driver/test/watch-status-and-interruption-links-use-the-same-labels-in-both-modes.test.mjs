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

const number = "00000013";
const person = { account: "example", organisation: null, email: "reader@example.invalid", emailVerified: true };
const grants = { tenants: { example: { accounts: [person.account], users: { [person.email]: [person.account] } } },
  people: { [person.email]: { run: true } } };
const at = (hours) => new Date(Date.parse("2030-01-03T08:00:00Z") + hours * HOUR_MS);
const openWatch = "https://portal.example.invalid/watch";
const xml = (code, words) => `<t:TrademarkTransaction xmlns:t="tm"><t:TrademarkBag><t:Trademark>
  <t:ApplicationNumber><t:IPOfficeCode>US</t:IPOfficeCode><t:ApplicationNumberText>${number}</t:ApplicationNumberText></t:ApplicationNumber>
  <t:MarkVerbalElementText>Vuzeliqo</t:MarkVerbalElementText><t:MarkCurrentStatusCode>${code}</t:MarkCurrentStatusCode>
  <t:MarkCurrentStatusDate>2030-01-03</t:MarkCurrentStatusDate>
  <t:NationalTrademarkInformation><t:MarkCurrentStatusExternalDescriptionText>${words}</t:MarkCurrentStatusExternalDescriptionText></t:NationalTrademarkInformation>
  <t:MarkEventBag><t:MarkEvent><t:MarkEventCategory>Prosecution History</t:MarkEventCategory>
  <t:NationalMarkEvent><t:MarkEventCode>NWAP</t:MarkEventCode><t:MarkEventDescriptionText>NEW APPLICATION ENTERED</t:MarkEventDescriptionText></t:NationalMarkEvent>
  <t:MarkEventDate>2029-12-01</t:MarkEventDate></t:MarkEvent></t:MarkEventBag>
  </t:Trademark></t:TrademarkBag></t:TrademarkTransaction>`;

async function captured(enabled) {
  const root = mkdtempSync(join(tmpdir(), "watch-links-"));
  try {
    mkdirSync(join(root, "watching"));
    writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(-1).toISOString() }));
    const env = { CLEAROTRON_WATCH_TSDR_KEY: "invented", ...(enabled ? { [REHEARSAL_ACTIVITY_SETTING]: "on" } : {}) };
    let hours = 0;
    const now = () => at(hours);
    const send = async () => ({ status: hours === 3 ? 401 : 200, headers: { get: () => null },
      text: async () => hours ? xml(686, "PUBLISHED FOR OPPOSITION") : xml(630, "NEW APPLICATION") });
    const source = watchSourceFor("US", { settings: settingsFromEnv(env), transport: { send } });
    const read = await readFiling({ office: "US", number }, { source, now });
    const result = await startWatch(root, person, { read, now: now(), intervalMs: HOUR_MS });
    assert.ok(result.started);
    const packets = new Map();
    const worker = startWatchChecks({ root, env, now, sourceFor: () => source, setTimer: () => null,
      names: () => () => "Example", openWatch: () => openWatch, loadGrants: () => structuredClone(grants),
      handOff: (name, packet) => packets.set(name, packet), outboxHas: (name) => packets.has(name), removePacket: () => {}, sleep: async () => {} });
    for (hours of [1.5, 3, 4.5]) await worker.tick();
    const saved = load(filingFile(root, "US:" + number));
    assert.equal(Boolean(saved.activity?.["us-prosecution"]), enabled);
    return [...packets.values()];
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("status, interruption and recovery keep the same recipients, links and labels with activity off and on", async () => {
  const off = await captured(false);
  assert.deepEqual(await captured(true), off);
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
    assert.equal(packet.filings.length, 1);
    assert.equal(packet.filings[0].officeRecord, office.href);
    assert.deepEqual(packet.filings[0].displayLinks, [office]);
  }
});

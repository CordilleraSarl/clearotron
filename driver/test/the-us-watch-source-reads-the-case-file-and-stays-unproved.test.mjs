// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the US watch source and the source registry, against invented case files; no network
//
// THE US WATCH SOURCE READS USPTO'S CASE-FILE VOCABULARY, ASSUMES NO ADDRESS, AND STAYS UNPROVED.
//
// Its address and key header come from settings, because neither is assumed before the live read; without them it
// refuses and makes no request. A case file gives the status code and date and no wording, and the read says so.
// Both offices' sources stay unavailable to watches until a live read proves them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { usptoTsdrWatchSource, tsdrRecordsOf } from "../watch/sources/uspto-tsdr.mjs";
import { WATCH_SOURCES, FIXED_SOURCE, watchSourceFor } from "../watch/sources.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { filingFile, load } from "../watch/store.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const caseFile = (serial, status, date, mark = "Kivolune") => `<case-file><serial-number>${serial}</serial-number><registration-number>0000000</registration-number>`
  + `<case-file-header><filing-date>20260301</filing-date><status-code>${status}</status-code><status-date>${date}</status-date>`
  + `<mark-identification>${mark}</mark-identification></case-file-header>`
  + `<classifications><classification><international-code>009</international-code></classification></classifications>`
  + `<case-file-owners><case-file-owner><party-name>Example Studio</party-name></case-file-owner></case-file-owners></case-file>`;
const answer = (status, text) => ({ status, text: async () => text, headers: { get: () => null } });
const CFG = { key: "invented-key" };
const TSDR = (serial) => `https://tsdrapi.uspto.gov/ts/cd/casestatus/sn${serial}/info.xml`;
function transport(...script) {
  const seen = [];
  return { seen, send: async (url, init = {}) => { seen.push({ url, headers: init.headers, redirect: init.redirect }); return script.shift(); } };
}
const read = (t, cfg = CFG, number = "00000045") => readFiling({ office: "US", number }, { source: usptoTsdrWatchSource(cfg, { send: t.send }), now: () => new Date("2026-12-15T09:00:00Z") });

test("a case file is read for its serial, status code and date, and says its wording is missing", async () => {
  const t = transport(answer(200, `<x>${caseFile("00000045", "630", "20261102")}</x>`));
  const r = await read(t);
  assert.equal(r.ok, true);
  assert.deepEqual([r.applicationNumber, r.status.code, r.status.text, r.mark, r.owners, r.classes], ["00000045", "630", null, "Kivolune", ["Example Studio"], [9]]);
  assert.match(r.status.date, /^2026-11-02/);
  assert.ok(r.limitations.includes("status-wording-missing"), "no wording is derived from the code");
  assert.equal(r.officeRecord.href, "https://tsdr.uspto.gov/#caseNumber=00000045&caseType=SERIAL_NO&searchType=statusSearch");
  assert.deepEqual([t.seen[0].url, t.seen[0].headers], [TSDR("00000045"), { "USPTO-API-KEY": "invented-key" }], "USPTO's documented address and header");
  assert.equal(t.seen[0].redirect, "manual", "a redirect is never followed with the key");
});

test("the key goes to USPTO's documented address alone: no setting points it elsewhere, and the bulk key is never read", async () => {
  const t = transport(answer(200, caseFile("00000045", "630", "20261102")));
  await read(t, { key: "invented-key", caseUrl: "https://elsewhere.invalid/{serial}", keyHeader: "X-Elsewhere" });
  assert.deepEqual([t.seen[0].url, Object.keys(t.seen[0].headers)], [TSDR("00000045"), ["USPTO-API-KEY"]], "an address or header in settings is ignored");
  const { settingsFromEnv, sourceStateOf } = await import("../watch/source-catalogue.mjs");
  assert.equal(sourceStateOf("US", settingsFromEnv({ USPTO_API_KEY: "invented-bulk-key" })).configured, false, "the bulk download's key is not a TSDR key");
  const own = sourceStateOf("US", settingsFromEnv({ CLEAROTRON_WATCH_TSDR_KEY: "invented-tsdr-key" }));
  assert.deepEqual([own.configured, own.available, own.unavailableReason], [true, false, "not-proved"], "set, and still unproved");
});

test("without a key the source refuses and makes no request", async () => {
  for (const [cfg, kind] of [[{}, "denied"], [{ key: "" }, "denied"], [{ key: "   " }, "denied"]]) {
    const t = transport();
    assert.equal((await read(t, cfg)).kind, kind);
    assert.equal(t.seen.length, 0);
  }
});

test("another serial, two differing case files, or none at all is never a read", async () => {
  assert.equal((await read(transport(answer(200, caseFile("00000068", "630", "20261102"))))).kind, "mismatch");
  assert.equal((await read(transport(answer(200, caseFile("00000045", "630", "20261102") + caseFile("00000045", "700", "20261201"))))).kind, "ambiguous");
  assert.equal((await read(transport(answer(200, "<html>sign in</html>")))).kind, "incomplete");
  assert.equal((await read(transport(answer(200, caseFile("00000045", "", "20261102"))))).kind, "incomplete");
  assert.equal(tsdrRecordsOf(null), null);
});

test("the US source stays unavailable to watches until a live read proves it; the EU source, proved, is offered", async () => {
  assert.deepEqual(Object.values(WATCH_SOURCES).map((s) => [s.id, s.office, s.proved]), [["uspto-tsdr", "US", false], ["euipo", "EU", true]]);
  assert.deepEqual({ ...FIXED_SOURCE }, { US: "uspto-tsdr", EU: "euipo" });
  const eu = watchSourceFor("EU", { settings: { euipo: { environment: "production", clientId: "c", clientSecret: "s" } } });
  assert.deepEqual([eu.available, eu.unavailableReason], [true, null]);
  for (const office of ["US"]) {
    const t = transport();
    const s = watchSourceFor(office, { settings: { "uspto-tsdr": CFG, euipo: { environment: "production", clientId: "c", clientSecret: "s" } }, transport: { send: t.send } });
    assert.deepEqual([s.available, s.unavailableReason], [false, "not-proved"]);
    const r = await readFiling({ office, number: office === "US" ? "00000045" : "099999952" }, { source: s });
    assert.deepEqual([r.kind, r.reason], ["unavailable-source", "not-proved"]);
    assert.equal(t.seen.length, 0, "an unproved source makes no request");
  }
  assert.equal(watchSourceFor("GB"), null);
});

test("TSDR's gateway 404 proves nothing about the filing: it is never read as absent, and the last good record stays", async () => {
  // The gateway's own answer, as the office's API gave it for an address that served nothing: plain text, no record.
  const gateway = () => answer(404, " BACKEND RESPONSE STATUS: 404");
  const r = await read(transport(gateway()));
  assert.deepEqual([r.ok, r.kind, r.cause, r.httpStatus], [false, "incomplete", "unconfirmed-not-found", 404]);

  const root = mkdtempSync(join(tmpdir(), "tsdr-404-"));
  try {
    const at = new Date("2026-12-15T09:00:00Z");
    const good = await read(transport(answer(200, caseFile("00000045", "630", "20261102"))));
    const w = await startWatch(root, { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true },
      { read: good, now: at, intervalMs: HOUR_MS });
    const source = usptoTsdrWatchSource(CFG, { send: async () => gateway() });
    const done = await checkPass(root, { sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => new Date(at.getTime() + 2 * HOUR_MS) });
    const filing = load(filingFile(root, w.started.filingKey));
    assert.equal(done.read, 1);
    assert.deepEqual([filing.lastGood.statusKey, filing.lastGood.status.code], [good.statusKey, "630"], "the last good record is kept");
    assert.equal(filing.events.filter((e) => e.kind === "change").length, 0, "no change is made of a 404");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

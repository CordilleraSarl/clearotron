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

const caseFile = (serial, status, date, mark = "Kivolune") => `<case-file><serial-number>${serial}</serial-number><registration-number>0000000</registration-number>`
  + `<case-file-header><filing-date>20260301</filing-date><status-code>${status}</status-code><status-date>${date}</status-date>`
  + `<mark-identification>${mark}</mark-identification></case-file-header>`
  + `<classifications><classification><international-code>009</international-code></classification></classifications>`
  + `<case-file-owners><case-file-owner><party-name>Example Studio</party-name></case-file-owner></case-file-owners></case-file>`;
const answer = (status, text) => ({ status, text: async () => text, headers: { get: () => null } });
const CFG = { caseUrl: "https://tsdr.invalid/case/{serial}", keyHeader: "X-Invented-Key", key: "invented-key" };
function transport(...script) {
  const seen = [];
  return { seen, send: async (url, init = {}) => { seen.push({ url, headers: init.headers }); return script.shift(); } };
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
  assert.deepEqual([t.seen[0].url, t.seen[0].headers["X-Invented-Key"]], ["https://tsdr.invalid/case/00000045", "invented-key"]);
});

test("without an address or a key the source refuses and makes no request", async () => {
  for (const [cfg, kind] of [[{ ...CFG, caseUrl: "" }, "unavailable-source"], [{ ...CFG, caseUrl: "http://tsdr.invalid/{serial}" }, "unavailable-source"],
    [{ ...CFG, caseUrl: "https://tsdr.invalid/case" }, "unavailable-source"], [{ ...CFG, key: "" }, "denied"]]) {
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

test("both offices' sources stay unavailable to watches until a live read proves them", async () => {
  assert.deepEqual(Object.values(WATCH_SOURCES).map((s) => [s.id, s.office, s.proved]), [["uspto-tsdr", "US", false], ["euipo", "EU", false]]);
  assert.deepEqual({ ...FIXED_SOURCE }, { US: "uspto-tsdr", EU: "euipo" });
  for (const office of ["US", "EU"]) {
    const t = transport();
    const s = watchSourceFor(office, { settings: { "uspto-tsdr": CFG, euipo: { environment: "production", clientId: "c", clientSecret: "s" } }, transport: { send: t.send } });
    assert.deepEqual([s.available, s.unavailableReason], [false, "not-proved"]);
    const r = await readFiling({ office, number: office === "US" ? "00000045" : "099999952" }, { source: s });
    assert.deepEqual([r.kind, r.reason], ["unavailable-source", "not-proved"]);
    assert.equal(t.seen.length, 0, "an unproved source makes no request");
  }
  assert.equal(watchSourceFor("GB"), null);
});

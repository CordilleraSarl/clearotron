// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the worker's own pass (startWatchChecks) on invented office replies at the transport; no network
//
// THE WORKER RUNS THE ACTIVITY REHEARSAL ONLY WHEN ASKED, AND THEN READS EVERY PART THROUGH ITS REAL SOURCES.
//
// Without the internal capability a pass is what it was: one status read per filing, nothing else. With it, the same
// worker pass reads the US status in a group, that group's documents and the Board's days each filing needs, records
// each list, and saves activity notices with their receipts. Every request is answered at the transport from invented
// replies, so the sources, the grouped reader, the Board pass and the notice pass are the ones the worker runs. A part
// that cannot run says so: no Board reader, or an office that fails, leaves that part unverified and the others go on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatchChecks, pendingResets, withholding } from "../watch/schedule.mjs";
import { startWatch, stopWatch, resumeWatch, markRead } from "../watch/watches.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { watchSourceFor } from "../watch/sources.mjs";
import { settingsFromEnv } from "../watch/source-catalogue.mjs";
import { viewOf, firstReadActivityOf } from "../watch/watches.mjs";
import { watchFile } from "../watch/store.mjs";
import { filingFile, filingFiles, load, save } from "../watch/store.mjs";
import { receipts } from "../watch/notices.mjs";
import { watchReadiness, REHEARSAL_ACTIVITY_SETTING } from "../watch/readiness.mjs";
import { HOUR_MS } from "../watch/health.mjs";
import { TTAB_DAILY } from "../watch/sources/uspto-ttab-daily.mjs";
import { crc32 } from "node:zlib";

const A = "00000081", B = "00000082";
const ENV = { CLEAROTRON_WATCH_TSDR_KEY: "invented-key", USPTO_API_KEY: "invented-odp-key" };
const T0 = Date.parse("2026-12-14T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);

// ---- Invented office replies, in each source's shape -------------------------------------------------------------

const xmlEvent = ({ code, text, date }) => `<ns2:MarkEvent><ns2:MarkEventCategory>Prosecution History</ns2:MarkEventCategory><ns2:NationalMarkEvent>`
  + `<ns2:MarkEventCode>${code}</ns2:MarkEventCode><ns2:MarkEventDescriptionText>${text}</ns2:MarkEventDescriptionText></ns2:NationalMarkEvent>`
  + `<ns2:MarkEventDate>${date}</ns2:MarkEventDate></ns2:MarkEvent>`;
// The office's status, the same for every filing, changed by a test where it needs a status change.
const STATUS = { code: 686, date: "2026-11-24", text: "PUBLISHED FOR OPPOSITION" };
const singleXml = (serial, events, st = STATUS) => `<?xml version="1.0"?><ns2:TrademarkTransaction xmlns:ns1="c" xmlns:ns2="t"><ns2:TrademarkBag><ns2:Trademark>`
  + `<ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${serial}</ns1:ApplicationNumberText></ns1:ApplicationNumber>`
  + `<ns2:MarkCurrentStatusCode>${st.code}</ns2:MarkCurrentStatusCode><ns2:MarkCurrentStatusDate>${st.date}</ns2:MarkCurrentStatusDate>`
  + `<ns2:MarkRepresentation><ns2:MarkReproduction><ns2:WordMarkSpecification><ns2:MarkVerbalElementText>Mark ${serial.slice(-2)}</ns2:MarkVerbalElementText>`
  + `</ns2:WordMarkSpecification></ns2:MarkReproduction></ns2:MarkRepresentation>`
  + `<ns2:MarkEventBag>${events.map(xmlEvent).join("")}</ns2:MarkEventBag>`
  + `<ns2:NationalTrademarkInformation><ns2:MarkCurrentStatusExternalDescriptionText>${st.text}</ns2:MarkCurrentStatusExternalDescriptionText></ns2:NationalTrademarkInformation>`
  + `</ns2:Trademark></ns2:TrademarkBag></ns2:TrademarkTransaction>`;
const groupJson = (serials, events, st = STATUS) => JSON.stringify({ size: serials.length, missedElements: [], transactionList: [{ trademarks: serials.map((s) => ({
  status: { serialNumber: Number(s), status: st.code, statusDate: `${st.date}T00:00:00`, extStatusDesc: st.text },
  prosecutionHistory: events.map((e, i) => ({ entryNumber: i + 1, entryCode: e.code, entryDesc: e.text, entryDate: `${e.date}T00:00:00`,
    ...(e.proc ? { proceedingNum: e.proc } : {}) })),
})) }] });
const docsXml = (rows) => `<?xml version="1.0"?><DocumentList>${rows.map(({ sn, type, words, mail, scan }) => `<Document><SerialNumber>${sn}</SerialNumber>`
  + `<MailRoomDate>${mail}-05:00</MailRoomDate><ScanDateTime>${scan}</ScanDateTime><TotalPageQuantity>1</TotalPageQuantity>`
  + `<DocumentTypeCode>${type}</DocumentTypeCode><DocumentTypeDescriptionText>${words}</DocumentTypeDescriptionText>`
  + `<UrlPathList><UrlPath>https://tsdr.uspto.gov/documents/${sn}-${type}.pdf</UrlPath></UrlPathList></Document>`).join("")}</DocumentList>`;
const boardDay = (day, proceedings) => `<?xml version="1.0" encoding="UTF-8"?><ttab-proceedings><version><version-no>v1.0</version-no>`
  + `<version-date>20211227</version-date></version><action-key-code>DA</action-key-code><transaction-date>${day.replace(/-/g, "")}</transaction-date>`
  + `<proceeding-information>${proceedings.join("")}</proceeding-information></ttab-proceedings>`;
const extension = (serial, entries, { number = serial, type = "EXT" } = {}) => `<proceeding-entry><number>${number}</number><type-code>${type}</type-code><filing-date>20261214</filing-date>`
  + `<status-update-date>20261214</status-update-date><status-code>1</status-code><party-information><party><identifier>1</identifier><role-code>D</role-code>`
  + `<property-information><property><serial-number>${serial}</serial-number></property></property-information>`
  + `<address-information><proceeding-address><type-code>X</type-code></proceeding-address></address-information></party></party-information>`
  + `<prosecution-history>${entries.map(({ id, code, date, text }) => `<prosecution-entry><identifier>${id}</identifier><code>${code}</code><type-code>I</type-code>`
    + `<date>${date.replace(/-/g, "")}</date><history-text>${text}</history-text></prosecution-entry>`).join("")}</prosecution-history></proceeding-entry>`;

const NEW = { code: "NWAP", text: "NEW APPLICATION ENTERED", date: "2026-03-04" };
const PUB = { code: "NPUB", text: "PUBLISHED FOR OPPOSITION", date: "2026-11-24" };
const AMEND = { code: "TEXT", text: "TEAS VOLUNTARY AMENDMENT RECEIVED", date: "2026-12-14" };
const REQUEST = { id: 1, code: "1009", date: "2026-12-15", text: "FIRST 90-DAY REQUEST FOR EXTENSION OF TIME TO OPPOSE" };

// Each filing's application, on the office's list from the start: a serial with no document rows is not read.
const APP = (sn) => ({ sn, type: "APP", words: "Application", mail: "2026-03-04", scan: "2026-03-04T09:00:00.000-05:00" });

// A stored single-entry ZIP, as the daily product ships each day's XML.
function storedZip(name, text) {
  const data = Buffer.from(text, "utf8"), nameBuf = Buffer.from(name, "utf8"), crc = crc32(data) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + nameBuf.length, 12); end.writeUInt32LE(local.length + nameBuf.length + data.length, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, end]);
}
const nameOf = (day) => `tt${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}`;

/** The offices as the transport sees them: each address answered from the current script, every request counted. */
function office() {
  const o = { history: [NEW, PUB], docs: [APP(A), APP(B)], board: new Map(), statusFails: false, seen: [], status: STATUS };
  o.send = async (url) => {
    const u = new URL(url);
    o.seen.push(u.pathname.replace(/sn\d{8}/, "sn*"));
    const reply = (status, body) => ({ status, text: async () => body, headers: { get: () => null } });
    if (u.hostname === "api.uspto.gov" || u.hostname === "data.uspto.gov") return board(u);
    if (u.pathname.startsWith("/ts/cd/casestatus/")) return reply(200, singleXml(u.pathname.match(/sn(\d{8})/)[1], o.history, o.status));
    if (u.pathname === "/ts/cd/caseMultiStatus/sn") return o.statusFails ? reply(503, "") : reply(200, groupJson(u.searchParams.get("ids").split(","), o.history, o.status));
    if (u.pathname === "/ts/cd/casedocs/bundle.xml") return reply(200, docsXml(o.docs.filter((d) => u.searchParams.get("sn").split(",").includes(d.sn))));
    throw new Error(`unexpected request ${u.pathname}`);
  };
  // The Board's daily product: its listing on the portal's host, each file redirected to the data host.
  const bin = (status, { body = null, location = null } = {}) => ({ status, body: null,
    headers: { get: (h) => (h.toLowerCase() === "location" ? location : null) }, async arrayBuffer() { return body ?? new ArrayBuffer(0); } });
  const zipOf = (day) => storedZip(`${nameOf(day)}.xml`, o.board.get(day));
  const board = (u) => {
    o.seen.pop();
    if (u.pathname === TTAB_DAILY.listingPath) {
      o.seen.push("board:listing");
      const bag = [...o.board.keys()].map((d) => ({ fileName: `${nameOf(d)}.zip`, fileDataFromDate: d, fileDataToDate: d, fileTypeText: "Data",
        fileSize: zipOf(d).length, fileDownloadURI: `https://api.uspto.gov/api/v1/datasets/products/files/TTABTDXF/${nameOf(d)}.zip` }));
      const json = JSON.stringify({ bulkDataProductBag: [{ productIdentifier: "TTABTDXF", productToDate: [...o.board.keys()].sort().at(-1), productFileBag: { fileDataBag: bag } }] });
      return bin(200, { body: new TextEncoder().encode(json).buffer });
    }
    const name = u.pathname.split("/").pop();
    if (u.hostname === "api.uspto.gov") return bin(302, { location: `https://data.uspto.gov/files/TTABTDXF/${name}` });
    const day = [...o.board.keys()].find((d) => `${nameOf(d)}.zip` === name);
    o.seen.push(`board:${day}`);
    const z = zipOf(day);
    return bin(200, { body: z.buffer.slice(z.byteOffset, z.byteOffset + z.length) });
  };
  return o;
}

const ANNA = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true };
const grants = { tenants: { example: { accounts: [ANNA.account], users: { [ANNA.email]: [ANNA.account] } } }, people: { [ANNA.email]: { run: true } } };

/** Two watches started through the sources a person's preview and confirmation use, under `env`'s switches. */
async function setUp(o, env = ENV, numbers = [A, B]) {
  const root = mkdtempSync(join(tmpdir(), "watch-worker-"));
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(-1).toISOString() }));
  const source = watchSourceFor("US", { settings: settingsFromEnv(env), transport: { send: o.send } });
  o.watches = [];
  for (const n of numbers) {
    const read = await readFiling({ office: "US", number: n }, { source, now: () => at(0) });
    o.watches.push((await startWatch(root, ANNA, { read, now: at(0), intervalMs: HOUR_MS })).started);
  }
  o.seen.length = 0;
  return root;
}
const worker = (root, o, env, now, extra = {}) => {
  const handed = [], logged = [];
  const w = startWatchChecks({ root, env, now: () => now, setTimer: () => null, loadGrants: () => structuredClone(grants), log: (x) => logged.push(x),
    transport: { send: o.send }, handOff: (id, p) => handed.push({ id, p }), outboxHas: () => true, removePacket: () => {}, sleep: async () => {}, ...extra });
  return { ...w, handed, logged };
};
const kindsOf = (root, serial) => Object.keys(load(filingFile(root, `US:${serial}`)).activity ?? {}).sort();

test("without the capability a pass is what it was: one status read per filing, and nothing else read or saved", async () => {
  const o = office();
  const root = await setUp(o);
  try {
    const w = worker(root, o, ENV, at(1.5));
    await w.tick();
    assert.deepEqual(o.seen.sort(), ["/ts/cd/casestatus/sn*/info.xml", "/ts/cd/casestatus/sn*/info.xml"]);
    // As in the first beta: nothing but the status is recorded, from the start through the scheduled check.
    assert.deepEqual(kindsOf(root, A), []);
    const v = viewOf(load(filingFile(root, `US:${A}`)), load(watchFile(root, o.watches[0])));
    assert.deepEqual([v.startedActivity, v.coverage, v.earlier, v.events.filter((e) => e.kind === "activity")], [null, null, [], []]);
    assert.equal(firstReadActivityOf(load(filingFile(root, `US:${A}`)), load(watchFile(root, o.watches[0]))), null);
    assert.equal(w.logged.find((x) => x.watch === "readiness").rehearsal, false);
    assert.equal(receipts(root).filter((r) => r.kind === "watch-activity").length, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("with the capability, one worker pass reads status in a group, documents and the Board's days, and tells what is new", async () => {
  const o = office();
  const root = await setUp(o, { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" });
  const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  try {
    // First pass, the next morning: the grouped read and one document request for both. Board checks begin today, so
    // no Board day is due yet and the feed is asked nothing.
    o.board.set("2026-12-14", boardDay("2026-12-14", []));
    let w = worker(root, o, env, at(22));
    await w.tick();
    assert.deepEqual(o.seen, ["/ts/cd/caseMultiStatus/sn", "/ts/cd/casedocs/bundle.xml"], "one request of each kind; no Board day due");
    for (const n of [A, B]) assert.deepEqual(kindsOf(root, n), ["us-documents", "us-prosecution"]);
    assert.equal(receipts(root).filter((r) => r.kind === "watch-activity").length, 0, "baselines are nobody's news");

    // The day after: an amendment in A's history, a new document for B, and an extension request against A in the
    // Board's first file since its checks began: news at once, because it is dated within coverage.
    o.seen.length = 0;
    o.history = [NEW, PUB, AMEND];
    o.docs = [APP(A), APP(B), { sn: B, type: "SPE", words: "Specimen", mail: "2026-12-15", scan: "2026-12-15T10:00:00.000-05:00" }];
    o.board.set("2026-12-15", boardDay("2026-12-15", [extension(A, [REQUEST])]));
    w = worker(root, o, env, at(46));
    const done = await w.tick();
    assert.deepEqual(o.seen, ["/ts/cd/caseMultiStatus/sn", "/ts/cd/casedocs/bundle.xml", "board:listing", "board:2026-12-15"],
      "one listing and one file for both filings");
    assert.equal(done.requests["uspto-ttab-daily"], 3, "the listing, the file and its redirect, counted and paced on their own");
    const parts = done.events.filter((e) => e.kind === "activity").map((e) => e.filing).sort();
    assert.deepEqual(parts, [`US:${A}`, `US:${A}`, `US:${B}`, `US:${B}`], "A: amendment and request; B: amendment and document");
    const board = load(filingFile(root, `US:${A}`)).activity["us-board"];
    assert.deepEqual(board.entries.map((e) => [e.code, e.board, e.date, e.publishedOn]), [["1009", "extension-request", "2026-12-15", "2026-12-15"]]);
    // Activity notices are saved with their receipts and handed to the outbox; no receiver is switched on here.
    const saved = receipts(root).filter((r) => r.kind === "watch-activity");
    assert.ok(saved.length >= 1);
    assert.ok(saved.every((r) => r.state !== "sent"), "nothing is confirmed sent without a receiver");

    // The Board deletes an entry in that extension: the Board reader's correction keeps the extension's scope, and is
    // owed to the person who was owed the request.
    o.board.set("2026-12-16", boardDay("2026-12-16", [extension(A, [REQUEST, { id: 2, code: "000", date: "2026-12-16", text: "DELETE ENTRY" }])]));
    const third = await worker(root, o, env, at(70)).tick();
    const f = load(filingFile(root, `US:${A}`));
    const fix = f.events.filter((e) => e.kind === "activity" && e.correction);
    assert.equal(fix.length, 1, JSON.stringify(third.events));
    assert.deepEqual(fix[0].owedTo, [o.watches[0].id]);
    const kept = f.activity["us-board"].entries.find((e) => e.correction);
    assert.deepEqual([kept.code, kept.scope ?? null, kept.ref.startsWith("EXT:")], ["000", `EXT:${A}`, true]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("with no Board key, or with the status read failing, each part that could not run says so and the others go on", async () => {
  const o = office();
  const root = await setUp(o, { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" });
  const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const noKey = { ...env, USPTO_API_KEY: "" };
  try {
    o.board.set("2026-12-15", boardDay("2026-12-15", []));
    await worker(root, o, noKey, at(22)).tick();
    const w = worker(root, o, noKey, at(46));
    await w.tick();
    assert.ok(!o.seen.some((x) => x.startsWith("board:")), "no key: the feed sends nothing");
    const f = load(filingFile(root, `US:${A}`));
    assert.ok(f.activity["us-board"].unverifiedSince, "no Board key: the Board check could not run");
    assert.equal(f.activity["us-documents"].unverifiedSince, null, "documents read and verified");
    assert.equal(w.logged.find((x) => x.watch === "readiness").parts["us-board"].set, false);

    // The grouped status read fails for a pass: the documents are still read and recorded, and the status recovers.
    o.statusFails = true;
    o.docs = [APP(A), APP(B), { sn: A, type: "SPE", words: "Specimen", mail: "2026-12-16", scan: "2026-12-16T10:00:00.000-05:00" }];
    const failed = await worker(root, o, env, at(70)).tick();
    assert.ok(failed.events.some((e) => e.kind === "activity" && e.filing === `US:${A}`), "the new document is told though the status failed");
    assert.equal(load(filingFile(root, `US:${A}`)).lastAttempt.kind, "temporary");
    o.statusFails = false;
    await worker(root, o, env, at(72)).tick();
    assert.equal(load(filingFile(root, `US:${A}`)).lastAttempt.kind, "ok");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("switching the capability on for watches started without it begins a fresh, silent baseline, and later changes are told", async () => {
  const o = office();
  const root = await setUp(o);
  const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  try {
    const first = await worker(root, o, env, at(22)).tick();
    assert.deepEqual(first.events.filter((e) => e.kind === "activity"), [], "nothing recorded before is carried in or mailed");
    const v = viewOf(load(filingFile(root, `US:${A}`)), load(watchFile(root, o.watches[0])));
    assert.equal(v.startedActivity, null, "the watch's own starting point is never made up");
    assert.equal("firstReadActivity" in v, false, "kept off every screen until its words are approved");
    const firstRead = firstReadActivityOf(load(filingFile(root, `US:${A}`)), load(watchFile(root, o.watches[0])));
    assert.equal(firstRead.at, at(22).toISOString(), "the first complete read's list, not dated back to the start");
    assert.deepEqual(firstRead.parts["us-prosecution"].entries.map((e) => e.code), ["NWAP", "NPUB"]);
    assert.equal(firstRead.parts["us-board"], undefined, "the Board's days are never a whole list: no first record is claimed");
    o.history = [NEW, PUB, AMEND];
    const next = await worker(root, o, env, at(46)).tick();
    assert.deepEqual(next.events.filter((e) => e.kind === "activity").map((e) => e.filing).sort(), [`US:${A}`, `US:${B}`]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("each pass reads the settings afresh: an office switched off between passes is read by nothing", async () => {
  const o = office();
  const root = await setUp(o);
  try {
    const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
    const w = worker(root, o, env, at(22));
    await w.tick();
    assert.ok(o.seen.length > 0);
    o.seen.length = 0;
    env.CLEAROTRON_WATCH_US_SOURCE = "off";
    delete env[REHEARSAL_ACTIVITY_SETTING];
    await w.tick();
    assert.deepEqual(o.seen, []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a Board correction in an opposition reaches whoever was told of it through the history, its Board twin being no news", async () => {
  const o = office();
  const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, env);
  try {
    await worker(root, o, env, at(22)).tick();
    // The history names the opposition by its number; the Board's own file carries the same entry, then deletes one.
    const instituted = { code: "128", text: "OPPOSITION INSTITUTED", date: "2026-12-15", proc: 91000001 };
    o.history = [NEW, PUB, instituted];
    o.board.set("2026-12-15", boardDay("2026-12-15", [extension(A, [{ id: 1, code: "128", date: "2026-12-15", text: "INSTITUTED" }], { number: "91000001", type: "OPP" })]));
    await worker(root, o, env, at(46)).tick();
    let f = load(filingFile(root, `US:${A}`));
    const told = f.events.filter((e) => e.kind === "activity");
    assert.deepEqual(told.map((e) => e.part), ["us-prosecution"], "the Board's twin of the history row is no news");
    o.board.set("2026-12-16", boardDay("2026-12-16", [extension(A, [{ id: 1, code: "128", date: "2026-12-15", text: "INSTITUTED" },
      { id: 2, code: "000", date: "2026-12-16", text: "DELETE ENTRY" }], { number: "91000001", type: "OPP" })]));
    await worker(root, o, env, at(70)).tick();
    f = load(filingFile(root, `US:${A}`));
    const fix = f.events.filter((e) => e.kind === "activity" && e.correction);
    assert.deepEqual(fix.map((e) => e.owedTo), [[o.watches[0].id]]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("switching off and on again starts every list afresh: nothing from the time off is news, and old Board days are not asked for", async () => {
  const o = office();
  const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, env);
  const activityEvents = (r) => r.events.filter((e) => e.kind === "activity");
  try {
    assert.deepEqual(activityEvents(await worker(root, o, env, at(22)).tick()), [], "1: the baseline is silent");
    o.history = [NEW, PUB, AMEND];
    assert.equal(activityEvents(await worker(root, o, env, at(46)).tick()).length, 2, "2: the amendment is told, once per filing");

    // 3: off. New history and a Board day arrive; nothing is recorded, and the view is the first beta's.
    const off = { ...ENV };
    const before = load(filingFile(root, `US:${A}`));
    o.history = [NEW, PUB, AMEND, { code: "XAEC", text: "EXAMINER'S AMENDMENT ENTERED", date: "2026-12-16" }];
    o.board.set("2026-12-16", boardDay("2026-12-16", [extension(A, [{ ...REQUEST, date: "2026-12-16" }])]));
    o.seen.length = 0;
    assert.deepEqual(activityEvents(await worker(root, o, off, at(70)).tick()), []);
    assert.ok(!o.seen.some((x) => x.startsWith("board:") || x.includes("casedocs")), "nothing but the status is read");
    const during = load(filingFile(root, `US:${A}`));
    assert.deepEqual(during.activity, before.activity, "nothing is recorded while off");
    const v = viewOf(during, load(watchFile(root, o.watches[0])), { activity: false });
    assert.deepEqual([v.coverage, v.startedActivity, v.earlier, v.events.filter((e) => e.kind === "activity"), v.unread.length], [null, null, [], [], 0]);

    // 4: on again. A fresh baseline: the entry that arrived while off is not news, and no old Board day is asked for.
    o.seen.length = 0;
    assert.deepEqual(activityEvents(await worker(root, o, env, at(94)).tick()), [], "4: nothing from the time off is news");
    assert.ok(!o.seen.some((x) => x.startsWith("board:")), "the Board starts again from today");
    // The person's own starting point is untouched; the history list begun afresh has its new first record.
    const anna = load(watchFile(root, o.watches[0]));
    assert.equal(anna.startedActivity.parts["us-prosecution"].complete, true);
    const fresh = firstReadActivityOf(load(filingFile(root, `US:${A}`)), anna);
    assert.equal(fresh.parts["us-prosecution"].at, at(94).toISOString(), "coverage restarts at the new first complete read");
    // 5: the next change is told.
    o.history = [...o.history, { code: "LOPR", text: "LETTER OF PROTEST EVIDENCE FORWARDED", date: "2026-12-18" }];
    assert.equal(activityEvents(await worker(root, o, env, at(118)).tick()).length, 2, "5: the next change is told");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a fresh store started with activity on is no switch-on: baselines made by confirmation stay, and the next change is told", async () => {
  const o = office();
  const env = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, env);
  try {
    // The worker's first tick finds nothing due: the confirmed baselines are not erased.
    const first = await worker(root, o, env, at(0.1)).tick();
    assert.equal(first.read, 0);
    assert.ok(load(filingFile(root, `US:${A}`)).activity["us-prosecution"].baselineAt, "the confirmation's baseline stays");
    o.history = [NEW, PUB, AMEND];
    const next = await worker(root, o, env, at(1.5)).tick();
    assert.deepEqual(next.events.filter((e) => e.kind === "activity").map((e) => e.filing).sort(), [`US:${A}`, `US:${B}`]);
    const v = viewOf(load(filingFile(root, `US:${A}`)), load(watchFile(root, o.watches[0])));
    assert.equal(v.unread.length, 1, "one unread, and one notice owed");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("with activity off, no start, existing, stopped, resume or read reply carries the office's lists, and the disk keeps them", async () => {
  const o = office();
  const on = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, on);
  try {
    o.history = [NEW, PUB, AMEND];
    await worker(root, o, on, at(1.5)).tick();
    const seq = load(filingFile(root, `US:${A}`)).events.find((e) => e.kind === "activity").seq;
    // Off from here. A second company follows the same filing: its start holds no list, saved or returned.
    await worker(root, o, ENV, at(2.6)).tick();
    const offSource = watchSourceFor("US", { settings: settingsFromEnv(ENV), transport: { send: o.send } });
    const read = await readFiling({ office: "US", number: A }, { source: offSource, now: () => at(3) });
    const ben = { account: "sample-works", organisation: null, email: "ben@example.invalid", emailVerified: true };
    const started = (await startWatch(root, ben, { read, now: at(3), intervalMs: HOUR_MS })).started;
    assert.equal(started.startedActivity, null);
    assert.equal(load(watchFile(root, started)).startedActivity, null, "nor on disk");
    // Anna's own replies while off: existing, stopped, resumed; none carries her saved starting point.
    const anna = o.watches[0];
    assert.equal((await startWatch(root, ANNA, { read, now: at(3), intervalMs: HOUR_MS })).existing.startedActivity, null);
    assert.equal((await markRead(root, anna, seq, { activity: false })).marked, false, "a hidden activity event cannot be marked");
    const stopped = (await stopWatch(root, anna, { now: at(3.1), activity: false })).stopped;
    assert.equal(stopped.startedActivity, null);
    assert.equal((await startWatch(root, ANNA, { read, now: at(3.2), intervalMs: HOUR_MS })).stopped.startedActivity, null);
    const resumed = (await resumeWatch(root, anna, { now: at(3.3), activity: false })).resumed;
    assert.equal(resumed.startedActivity, null);
    // The disk keeps her starting point and her activity event, for when activity is on again.
    assert.ok(load(watchFile(root, anna)).startedActivity.parts["us-prosecution"].entries.length);
    await worker(root, o, on, at(3.4)).tick();
    assert.equal((await markRead(root, anna, seq)).marked, true, "on again, it is hers to read");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a switch-on that cannot reach a filing (its lock held, its record unreadable) retries it, and nothing from the time off is news", async () => {
  const o = office();
  const on = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, on);
  const activityEvents = (r) => r.events.filter((e) => e.kind === "activity");
  const fast = { resetWaitMs: 50 };
  const lockA = `${filingFile(root, `US:${A}`)}.lock`;
  const fileB = filingFile(root, `US:${B}`), lockB = `${fileB}.lock`;
  try {
    await worker(root, o, on, at(22), fast).tick();
    // Off, with both locks held throughout: neither the off pass nor its checks reach A or B.
    writeFileSync(lockA, String(process.pid));
    writeFileSync(lockB, String(process.pid));
    await worker(root, o, ENV, at(46), fast).tick();
    for (const n of [A, B]) assert.equal(load(filingFile(root, `US:${n}`)).activityOff, undefined, `${n} was not reached while off`);
    rmSync(lockB, { force: true });
    o.history = [NEW, PUB, AMEND];   // arrives while off

    // Switched on, A's lock still held and B's record unreadable: both stay pending, nothing is read for them.
    const goodB = readFileSync(fileB, "utf8");
    writeFileSync(fileB, "{ not a record");
    const p1 = await worker(root, o, on, at(70), fast).tick();
    assert.deepEqual(activityEvents(p1), []);
    assert.deepEqual(load(join(root, "watching", "activity-period.json")).pending, [{ file: filingFile(root, `US:${A}`), key: `US:${A}` }, { file: fileB }]
      .sort((x, y) => (x.file < y.file ? -1 : 1)), "A's lock and B's unreadable record leave both pending");

    // The next pass: A's lock is still held when it is retried and let go while the pass records A. Its read
    // withholds A's lists, so A is marked as surely, and nothing that arrived while off is told.
    writeFileSync(fileB, goodB);
    setTimeout(() => rmSync(lockA, { force: true }), 300);
    const p2 = await worker(root, o, on, at(72), fast).tick();
    assert.deepEqual(activityEvents(p2), [], "nothing from the time off is news");
    assert.equal(load(filingFile(root, `US:${A}`)).activityOff, true, "A's read withheld its lists and marked it");
    assert.equal(load(fileB).activityOff, undefined, "B, retried and marked, was read afresh");

    // The pass after: A starts afresh silently; the next real change is told once for each filing.
    const p3 = await worker(root, o, on, at(74), fast).tick();
    assert.deepEqual(activityEvents(p3), []);
    assert.deepEqual(load(join(root, "watching", "activity-period.json")).pending, []);
    o.history = [NEW, PUB, AMEND, { code: "LOPR", text: "LETTER OF PROTEST EVIDENCE FORWARDED", date: "2026-12-17" }];
    const p4 = await worker(root, o, on, at(76), fast).tick();
    assert.deepEqual(activityEvents(p4).map((e) => e.filing).sort(), [`US:${A}`, `US:${B}`]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a pending filing is matched by its file once repaired, and none of its reads, documents or Board days is taken", async () => {
  const root = mkdtempSync(join(tmpdir(), "watch-pending-"));
  try {
    mkdirSync(join(root, "watching"), { recursive: true });
    // B's record could not be read at the switch-on, so it is pending by its file alone, with no key.
    writeFileSync(join(root, "watching", "activity-period.json"), JSON.stringify({ version: 3, state: "on", since: at(0).toISOString(),
      pending: [{ file: filingFile(root, `US:${B}`) }, { file: filingFile(root, `US:${A}`), key: `US:${A}` }] }));
    const pending = pendingResets(root);
    assert.deepEqual([pending(`US:${A}`), pending(`US:${B}`), pending("US:00000099")], [true, true, false]);
    const asked = [];
    const part = (n) => [{ part: "us-documents", complete: true, entries: [{ code: "SPE", date: "2026-12-15" }], n }];
    const source = { office: "US", activityParts: ["us-prosecution"],
      recordsOf: () => [B, "00000099"].map((n) => ({ applicationNumber: n, activity: [{ part: "us-prosecution", complete: true, entries: [] }] })),
      batch: { size: 5,
        read: async (q) => new Map(q.map(({ number: n }) => [n, { ok: true, activity: [{ part: "us-prosecution", complete: true, entries: [] }], activityExpected: ["us-prosecution"] }])),
        readActivity: async (numbers) => { asked.push(...numbers); return new Map(numbers.map((n) => [n, part(n)])); },
        readBoard: async (n) => { asked.push(`board:${n}`); return { part: "us-board", from: "2026-12-15", to: "2026-12-15", entries: [] }; } } };
    const w = withholding(source, pending);
    const recs = w.recordsOf("");
    assert.deepEqual(recs.map((r) => [r.applicationNumber, r.activity === null, r.activityOff === true]), [[B, true, true], ["00000099", false, false]]);
    const reads = await w.batch.read([B, "00000099"].map((number) => ({ number })));
    assert.deepEqual([reads.get(B).activity, reads.get(B).activityExpected, reads.get("00000099").activityExpected], [null, [], ["us-prosecution"]]);
    const acts = await w.batch.readActivity([A, B, "00000099"]);
    assert.deepEqual([acts.get(A), acts.get(B), acts.get("00000099").length], [[], [], 1]);
    assert.equal(await w.batch.readBoard(B), null, "a held filing's Board day is neither asked for nor recorded");
    assert.ok(await w.batch.readBoard("00000099"));
    assert.deepEqual(asked, ["00000099", "board:00000099"], "nothing is asked for a pending filing");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("an unreadable period marker forces a silent first read before any new alerts", async () => {
  const o = office();
  const on = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, on);
  try {
    await worker(root, o, on, at(2)).tick();
    writeFileSync(join(root, "watching", "activity-period.json"), "{");
    o.history = [NEW, PUB, AMEND];
    const restarted = await worker(root, o, on, at(4)).tick();
    assert.equal(restarted.recorded, 2);
    assert.deepEqual(restarted.events.filter((e) => e.kind === "activity"), []);
    assert.equal(restarted.notices.handedOver, 0);
    o.history.push({ code: "X1", text: "Next entry", date: "2026-12-14" });
    const later = await worker(root, o, on, at(6)).tick();
    assert.equal(later.events.filter((e) => e.kind === "activity").length, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a filing due during Board downloads waits for the next pass without a failed attempt", async () => {
  const o = office();
  const on = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const numbers = Array.from({ length: 11 }, (_, i) => String(81 + i).padStart(8, "0"));
  o.docs = numbers.map(APP);
  const root = await setUp(o, on, numbers);
  try {
    await worker(root, o, on, at(2)).tick();
    const last = filingFiles(root).at(-1);
    const before = { ...load(last), nextAttemptAt: at(25.01).toISOString() };
    save(last, before);
    o.seen.length = 0;
    o.board.set("2026-12-14", boardDay("2026-12-14", []));
    let time = at(25);
    const send = o.send;
    o.send = async (url) => {
      if (new URL(url).pathname === TTAB_DAILY.listingPath) time = at(25.02);
      return send(url);
    };
    const w = worker(root, o, on, time, { now: () => time });
    const first = await w.tick();
    assert.ok(time > new Date(before.nextAttemptAt));
    assert.equal(first.read, 10);
    assert.deepEqual(first.activityUnverified, {});
    assert.deepEqual(load(last), before);
    assert.deepEqual(first.requests, { "uspto-tsdr": 7, "uspto-ttab-daily": 3 });
    o.seen.length = 0;
    const next = await w.tick();
    assert.equal(next.read, 1);
    assert.deepEqual(next.activityUnverified, {});
    assert.deepEqual(o.seen, ["/ts/cd/casestatus/sn*/info.xml", "/ts/cd/casedocs/bundle.xml", "board:listing", "board:2026-12-14"]);
    assert.equal(load(last).activity["us-board"].through, "2026-12-14");
    o.seen.length = 0;
    await w.tick();
    assert.deepEqual(o.seen, []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a start from a process with the switch off, while the worker's period is on, takes nothing from existing followers", async () => {
  const o = office();
  const on = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, on);
  try {
    await worker(root, o, on, at(22)).tick();
    // The amendment is already in the office reply when the second person starts with activity off.
    o.history = [NEW, PUB, AMEND];
    const offSource = watchSourceFor("US", { settings: settingsFromEnv(ENV), transport: { send: o.send } });
    const read = await readFiling({ office: "US", number: A }, { source: offSource, now: () => at(23) });
    const ben = { account: "sample-works", organisation: null, email: "ben@example.invalid", emailVerified: true };
    const started = (await startWatch(root, ben, { read, now: at(23), intervalMs: HOUR_MS, activity: false })).started;
    assert.equal(started.startedActivity, null, "the disabled start still carries no list");
    const f = load(filingFile(root, `US:${A}`));
    assert.equal(f.activityOff, undefined, "the worker's baseline is not undone");
    assert.ok(f.activity["us-prosecution"].baselineAt);
    assert.equal(f.activity["us-prosecution"].entries.some((e) => e.code === AMEND.code), false);
    // The worker still owes the amendment to the original follower.
    const next = await worker(root, o, on, at(46)).tick();
    const told = next.events.filter((e) => e.kind === "activity" && e.filing === `US:${A}`);
    assert.equal(told.length, 1);
    assert.ok(told[0].owed >= 1, "owed to the existing follower");
    const saved = load(filingFile(root, `US:${A}`)).events.find((e) => e.seq === told[0].seq);
    assert.ok(saved.owedTo.includes(o.watches[0].id));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the approved notices, through the worker: status only, activity alone, mixed, a duplicate pass, a second subscriber, an interruption", async () => {
  const o = office();
  const on = { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" };
  const root = await setUp(o, on);
  const sent = [];
  const run = async (h, env = on) => { const w = worker(root, o, env, at(h)); await w.tick(); sent.push(...w.handed.map(({ p }) => p)); return w.handed.map(({ p }) => p); };
  try {
    o.board.set("2026-12-14", boardDay("2026-12-14", []));
    assert.deepEqual(await run(22), [], "baselines are silent");

    // 1. Status only: the approved status notice, with no activity section.
    o.status = { code: 688, date: "2026-12-15", text: "NOTICE OF ALLOWANCE - ISSUED" };
    let p = await run(46);
    assert.deepEqual(p.map((x) => [x.kind, x.title, x.activity ?? null]).sort(),
      [["watch-status-changed", "Mark 81 · Notice of allowance - issued", null], ["watch-status-changed", "Mark 82 · Notice of allowance - issued", null]]);
    assert.equal(p[0].sentence, "The status changed from Published for opposition to Notice of allowance - issued on 15 Dec 2026.");

    // 2. Activity alone, status unchanged: an amendment on both filings, a document on B and an extension request on
    //    A, in one grouped New activity notice, each line in the approved words.
    o.history = [NEW, PUB, AMEND];
    o.docs = [APP(A), APP(B), { sn: B, type: "SPE", words: "Specimen", mail: "2026-12-16", scan: "2026-12-16T10:00:00.000-05:00" }];
    o.board.set("2026-12-15", boardDay("2026-12-15", []));
    o.board.set("2026-12-16", boardDay("2026-12-16", [extension(A, [{ ...REQUEST, date: "2026-12-16" }])]));
    p = await run(70);
    assert.equal(p.length, 1);
    const [news] = p;
    assert.deepEqual([news.kind, news.title, news.unworded], ["watch-activity", "2 filings · New activity", []]);
    const fa = news.filings.find((f) => f.applicationNumber === A), fb = news.filings.find((f) => f.applicationNumber === B);
    assert.deepEqual(fa.lines.map((l) => l.text).sort(), [
      "14 Dec 2026 · TEAS VOLUNTARY AMENDMENT RECEIVED",
      "16 Dec 2026 · Board · Extension of time to oppose · FIRST 90-DAY REQUEST FOR EXTENSION OF TIME TO OPPOSE",
    ]);
    assert.deepEqual(fb.lines.map((l) => [l.text, l.href ?? null]).sort(), [
      ["14 Dec 2026 · TEAS VOLUNTARY AMENDMENT RECEIVED", null],
      ["16 Dec 2026 · Document · Specimen", `https://tsdr.uspto.gov/documents/${B}-SPE.pdf`],
    ]);
    assert.deepEqual(fa.displayLinks.map((l) => l.label), ["Office record", "Board record"]);
    assert.ok(!JSON.stringify(news).match(/ben@|anna@example.invalid"\s*,\s*"read|firstSeq|owedTo/), "no one else's data, no read marks");

    // 3. Mixed: a status change and new activity on one filing make one status notice carrying its activity.
    o.status = { code: 700, date: "2026-12-17", text: "REGISTERED" };
    o.history = [NEW, PUB, AMEND, { code: "LOPR", text: "LETTER OF PROTEST EVIDENCE FORWARDED", date: "2026-12-17" }];
    p = await run(94);
    assert.deepEqual(p.map((x) => x.kind), ["watch-status-changed", "watch-status-changed"]);
    for (const x of p) {
      assert.match(x.title, /^Mark 8[12] · Registered$/);
      assert.equal(x.sentence, "The status changed from Notice of allowance - issued to Registered on 17 Dec 2026.");
      assert.deepEqual(x.activity.filings[0].lines.map((l) => l.text), ["17 Dec 2026 · LETTER OF PROTEST EVIDENCE FORWARDED"]);
    }

    // 4. A duplicate pass: nothing new, nothing sent.
    assert.deepEqual(await run(118), []);

    // 5. A second subscriber, in another company, hears only what arrives after their start.
    const ben = { account: "sample-works", organisation: null, email: "ben@example.invalid", emailVerified: true };
    const read = await readFiling({ office: "US", number: A }, { source: watchSourceFor("US", { settings: settingsFromEnv(on), transport: { send: o.send } }), now: () => at(119) });
    const grantsBefore = structuredClone(grants);
    grants.tenants.other = { accounts: [ben.account], users: { [ben.email]: [ben.account] } };
    grants.people[ben.email] = { run: true };
    await startWatch(root, ben, { read, now: at(119), intervalMs: HOUR_MS });
    o.docs = [...o.docs, { sn: A, type: "RFR", words: "Response to Office Action", mail: "2026-12-18", scan: "2026-12-18T09:00:00.000-05:00" }];
    p = await run(142);
    const toBen = p.filter((x) => x.recipient.email === ben.email), toAnna = p.filter((x) => x.recipient.email === ANNA.email);
    assert.deepEqual(toBen.map((x) => [x.title, x.filings.map((f) => f.lines.map((l) => l.text))]),
      [["Mark 81 · New activity", [["18 Dec 2026 · Document · Response to Office Action"]]]]);
    assert.equal(toAnna.length, 1);
    Object.assign(grants, grantsBefore);

    // 6. An interruption and its recovery keep their approved notices, unchanged by activity.
    o.statusFails = true;
    const refusing = { ...on, CLEAROTRON_WATCH_TSDR_KEY: "" };
    p = await run(166, refusing);
    assert.ok(p.every((x) => x.kind !== "watch-activity"));
    const interrupted = sent.filter((x) => x.kind === "watch-checks-interrupted");
    assert.ok(interrupted.length >= 1, JSON.stringify(p.map((x) => x.kind)));
    assert.match(interrupted[0].title, /Checks interrupted$/);
    o.statusFails = false;
    p = await run(190);
    assert.ok(sent.some((x) => x.kind === "watch-checks-resumed"), JSON.stringify(p.map((x) => x.kind)));
    assert.ok(sent.every((x) => !/T\d\d:\d\d/.test(JSON.stringify(x.filings?.flatMap((f) => f.lines ?? []) ?? []))), "no time of day in any line");
  } finally { rmSync(root, { recursive: true, force: true }); delete grants.tenants.other; delete grants.people["ben@example.invalid"]; }
});

test("readiness names the existing setting each part needs and never a value", () => {
  const r = watchReadiness({ ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" }, { boardReader: true });
  assert.deepEqual(Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, [v.needs.join(","), v.set, v.runs]])), {
    "us-status": ["CLEAROTRON_WATCH_TSDR_KEY", true, true], "us-prosecution": ["CLEAROTRON_WATCH_TSDR_KEY", true, true],
    "us-documents": ["CLEAROTRON_WATCH_TSDR_KEY", true, true], "us-board": ["USPTO_API_KEY", true, true],
    "eu-status": ["EUIPO_ENVIRONMENT,EUIPO_CLIENT_ID,EUIPO_CLIENT_SECRET", false, true] });
  assert.deepEqual(r.notices, { activity: true, receiver: false });
  assert.ok(!JSON.stringify(r).includes("invented"), "no value is ever returned");
  const off = watchReadiness(ENV);
  assert.deepEqual([off.rehearsal, off.parts["us-documents"].runs, off.parts["us-board"].runs], [false, false, false]);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the Board's daily feed, against an injected transport and invented files; no network
//
// THE BOARD'S DAILY FEED READS ONLY LISTED FILES, FROM USPTO'S OWN HOSTS, AND KEEPS ONLY WHAT FOLLOWED FILINGS NEED.
//
// The listing says which days exist; a day it lacks is missing. A file is fetched from the product's host, follows a
// redirect only to the product's other host and never with the key, and must arrive at its listed size. What stays on
// disk is a per-day summary of the proceedings that name a followed serial, with only those serials. Without a key or a
// transport the check reports that it could not run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { crc32 } from "node:zlib";
import { ttabDailyFeed, TTAB_DAILY } from "../watch/sources/uspto-ttab-daily.mjs";
import { boardForPass, boardSpanFor } from "../watch/board-pass.mjs";

// Invented numbers only.
const WATCHED = "00000071";
const OTHER = "00000072";
const UNFOLLOWED = "00000073";
const KEY = "invented-portal-key";

const entry = ({ id, code, date, text }) => `<prosecution-entry><identifier>${id}</identifier><code>${code}</code><type-code>T</type-code>`
  + `<date>${date}</date><history-text>${text}</history-text></prosecution-entry>`;
const party = (role, serial) => `<party><role-code>${role}</role-code><name>INVENTED PARTY</name><property-information><property>`
  + `<serial-number>${serial}</serial-number><mark-text>INVENTED</mark-text></property></property-information></party>`;
const proceeding = ({ number, type, parties, entries }) => `<proceeding-entry><number>${number}</number><type-code>${type}</type-code>`
  + `<status-code>1</status-code><party-information>${parties.join("")}</party-information>`
  + `<prosecution-history>${entries.map(entry).join("")}</prosecution-history></proceeding-entry>`;
const xml = (day, body) => `<?xml version="1.0" encoding="utf-8"?><ttab-proceedings><version><version-no>v1.0</version-no>`
  + `<version-date>20211227</version-date></version><action-key-code>DA</action-key-code><transaction-date>${day.replaceAll("-", "")}</transaction-date>`
  + `<proceeding-information>${body}</proceeding-information></ttab-proceedings>`;
const REQUEST = { id: 1, code: "1008", date: "20261201", text: "FIRST 30-DAY REQUEST TO EXT TIME TO OPPOSE" };
const dayBody = (day) => proceeding({ number: WATCHED, type: "EXT", parties: [party("P", OTHER), party("D", WATCHED)], entries: [{ ...REQUEST, id: Number(day.slice(8)), date: day.replaceAll("-", "") }] })
  + proceeding({ number: "91999920", type: "OPP", parties: [party("P", UNFOLLOWED), party("D", "00000074")], entries: [{ id: 1, code: "128", date: "20261201", text: "PENDING, INSTITUTED" }] });

// A stored single-entry ZIP, written by hand.
function storedZip(name, text) {
  const data = Buffer.from(text, "utf8");
  const nameBuf = Buffer.from(name, "utf8");
  const crc = crc32(data) >>> 0;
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

const FILE_URL = (name) => `https://api.uspto.gov/api/v1/datasets/products/files/TTABTDXF/${name}`;
const DATA_URL = (name) => `https://data.uspto.gov/files/TTABTDXF/${name}`;
const nameOf = (day) => `tt${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}`;

/** An invented office: a listing of `days`, each file answered by a redirect to the data host, as observed. */
function office({ days, archives = {}, listingStatus = 200, redirectTo = DATA_URL, listed = {}, productTo = null }) {
  const log = [];
  const zips = Object.fromEntries(days.map((d) => [d, archives[d] ?? storedZip(`${nameOf(d)}.xml`, xml(d, dayBody(d)))]));
  const reply = (status, { body = null, location = null } = {}) => ({
    status, headers: { get: (h) => (h.toLowerCase() === "location" ? location : null) },
    async arrayBuffer() { return body ?? new ArrayBuffer(0); }, body: null,
  });
  const send = async (href, init = {}) => {
    const u = new URL(href);
    log.push({ host: u.hostname, path: u.pathname, key: init.headers?.[TTAB_DAILY.keyHeader] ?? null, redirect: init.redirect });
    if (u.pathname === TTAB_DAILY.listingPath) {
      if (listingStatus !== 200) return reply(listingStatus);
      const bag = days.map((d) => ({ fileName: `${nameOf(d)}.zip`, fileDataFromDate: d, fileDataToDate: d, fileTypeText: "Data",
        fileSize: listed[d]?.size ?? zips[d].length, fileDownloadURI: listed[d]?.url ?? FILE_URL(`${nameOf(d)}.zip`) }));
      const json = JSON.stringify({ bulkDataProductBag: [{ productIdentifier: "TTABTDXF", ...(productTo ? { productToDate: productTo } : {}),
        productFileBag: { fileDataBag: bag } }] });
      return reply(200, { body: new TextEncoder().encode(json).buffer });
    }
    const name = u.pathname.split("/").pop();
    const day = days.find((d) => `${nameOf(d)}.zip` === name);
    if (u.hostname === "api.uspto.gov") return reply(302, { location: redirectTo(name) });
    if (!day) return reply(404);
    const z = zips[day];
    return reply(200, { body: z.buffer.slice(z.byteOffset, z.byteOffset + z.length) });
  };
  return { send, log, zips };
}

const withDir = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "board-feed-"));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

test("without a key, a transport or a store the check reports that it could not run, and asks nothing", async () => {
  const { send, log } = office({ days: ["2026-12-01"] });
  for (const [cfg, reason] of [[{ apiKey: "", send, dir: "/nowhere" }, "no-credential"], [{ apiKey: KEY, send: null, dir: "/nowhere" }, "no-transport"],
    [{ apiKey: KEY, send }, "no-store"]]) {
    const parts = await ttabDailyFeed(cfg).pass({ from: "2026-12-01", to: "2026-12-01" }, [WATCHED]);
    assert.deepEqual(parts.get(WATCHED), { part: "us-board", failed: true, reason });
  }
  assert.equal(log.length, 0);
});

test("a span is read from listed files only; a day the listing lacks is missing, at either end", async () => withDir(async (dir) => {
  const { send, log } = office({ days: ["2026-12-02", "2026-12-03"] });
  const feed = ttabDailyFeed({ apiKey: KEY, send, dir });
  const part = (await feed.pass({ from: "2026-12-01", to: "2026-12-04" }, [WATCHED])).get(WATCHED);
  assert.deepEqual([part.from, part.to, part.through], ["2026-12-01", "2026-12-04", "2026-12-03"]);
  assert.deepEqual(part.days.unread, [{ day: "2026-12-01", reason: "missing-day" }, { day: "2026-12-04", reason: "missing-day" }]);
  assert.deepEqual(part.entries.map((e) => [e.code, e.date, e.board]), [["1008", "2026-12-02", "extension-request"], ["1008", "2026-12-03", "extension-request"]]);
  // One listing and, per listed day, one request to the product's host and one to the data host.
  assert.equal(feed.requestCount(), 5);
  // The key goes to api.uspto.gov only, never across the redirect; nothing is followed automatically.
  assert.ok(log.every((r) => r.redirect === "manual"));
  assert.ok(log.filter((r) => r.host === "data.uspto.gov").every((r) => r.key === null));
  assert.ok(log.filter((r) => r.host === "api.uspto.gov").every((r) => r.key === KEY));
}));

test("only a summary for followed filings stays on disk, and it answers the next pass with no download", async () => withDir(async (dir) => {
  const { send, log } = office({ days: ["2026-12-01"] });
  const feed = ttabDailyFeed({ apiKey: KEY, send, dir });
  await feed.pass({ from: "2026-12-01", to: "2026-12-01" }, [WATCHED]);
  assert.deepEqual(readdirSync(dir), ["2026-12-01.json"]);
  const saved = readFileSync(join(dir, "2026-12-01.json"), "utf8");
  // No archive, no XML, no unfollowed proceeding or serial, no party name or mark.
  for (const absent of [UNFOLLOWED, OTHER, "91999920", "INVENTED PARTY", "INVENTED<", "<ttab"]) assert.ok(!saved.includes(absent), absent);
  assert.deepEqual(JSON.parse(saved).serials, [WATCHED]);
  const before = log.length;
  const again = (await feed.pass({ from: "2026-12-01", to: "2026-12-01" }, [WATCHED])).get(WATCHED);
  assert.equal(again.entries.length, 1);
  assert.equal(log.filter((r) => r.path !== TTAB_DAILY.listingPath).length, before - 1);   // no file fetched again
  // A filing the summary was not made for reads the day again.
  await feed.pass({ from: "2026-12-01", to: "2026-12-01" }, [WATCHED, OTHER]);
  assert.ok(log.length > before + 1);
}));

test("a redirect off the product's hosts, a wrong size, a foreign address or a wrong archive leaves the day unread", async () => withDir(async (dir) => {
  const run = async (opts, day = "2026-12-01") => {
    const o = office({ days: [day], ...opts });
    const part = (await ttabDailyFeed({ apiKey: KEY, send: o.send, dir }).pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
    return { part, log: o.log };
  };
  const offHost = await run({ redirectTo: (n) => `https://files.example.invalid/${n}` });
  assert.deepEqual(offHost.part.days.unread, [{ day: "2026-12-01", reason: "redirect" }]);
  assert.ok(!offHost.log.some((r) => r.host.endsWith("example.invalid")));
  const plain = await run({ redirectTo: (n) => `http://data.uspto.gov/${n}` }, "2026-12-02");
  assert.equal(plain.part.days.unread[0].reason, "redirect");
  const short = await run({ listed: { "2026-12-03": { size: 99999 } } }, "2026-12-03");
  assert.equal(short.part.days.unread[0].reason, "size");
  const huge = await run({ listed: { "2026-12-04": { size: TTAB_DAILY.maxArchiveBytes + 1 } } }, "2026-12-04");
  assert.equal(huge.part.days.unread[0].reason, "too-large");
  assert.equal(huge.log.length, 1);   // the listing only
  const foreign = await run({ listed: { "2026-12-05": { url: "https://files.example.invalid/tt261205.zip" } } }, "2026-12-05");
  assert.equal(foreign.part.days.unread[0].reason, "address");
  assert.equal(foreign.log.length, 1);
  const misnamed = await run({ archives: { "2026-12-06": storedZip("tt261207.xml", xml("2026-12-06", "")) } }, "2026-12-06");
  assert.equal(misnamed.part.days.unread[0].reason, "transport");
  // Nothing was kept for an unread day.
  assert.ok(!readdirSync(dir).some((f) => /2026-12-0[1-6]\.json$/.test(f)));
}));

test("a listing that fails leaves every day of the span unread, for its reason, and still gives each filing a part", async () => withDir(async (dir) => {
  const { send } = office({ days: ["2026-12-01"], listingStatus: 503 });
  const parts = await ttabDailyFeed({ apiKey: KEY, send, dir }).pass({ from: "2026-12-01", to: "2026-12-02" }, [WATCHED, OTHER]);
  for (const n of [WATCHED, OTHER]) {
    const p = parts.get(n);
    assert.deepEqual([p.through, p.entries, p.days.unread.map((d) => d.reason)], [null, [], ["http-status", "http-status"]]);
  }
}));

test("a day after the product's last data day is not yet published; a hole before it is missing", async () => withDir(async (dir) => {
  const { send, log } = office({ days: ["2026-12-01", "2026-12-03"], productTo: "2026-12-03" });
  const part = (await ttabDailyFeed({ apiKey: KEY, send, dir }).pass({ from: "2026-12-01", to: "2026-12-04" }, [WATCHED])).get(WATCHED);
  assert.deepEqual(part.days.unread, [{ day: "2026-12-02", reason: "missing-day" }, { day: "2026-12-04", reason: "not-yet-published" }]);
  assert.equal(part.through, "2026-12-03");
  assert.ok(!log.some((r) => r.path.endsWith("tt261204.zip")));
}));

test("a pass with no followed filing asks nothing and keeps nothing", async () => withDir(async (dir) => {
  const { send, log } = office({ days: ["2026-12-01"] });
  const parts = await ttabDailyFeed({ apiKey: KEY, send, dir }).pass({ from: "2026-12-01", to: "2026-12-01" }, ["7", null]);
  assert.equal(parts.size, 0);
  assert.equal(log.length, 0);
  assert.deepEqual(readdirSync(dir), []);
}));

test("after a long pause a pass downloads the most recent days only; the older ones stay unread, never skipped", async () => withDir(async (dir) => {
  const all = [];
  for (let d = new Date("2026-10-02T00:00:00Z"); d <= new Date("2026-12-16T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) all.push(d.toISOString().slice(0, 10));
  assert.equal(all.length, 76);
  const { send, log } = office({ days: all, productTo: "2026-12-16" });
  const feed = ttabDailyFeed({ apiKey: KEY, send, dir });
  const part = (await feed.pass({ from: "2026-10-02", to: "2026-12-16" }, [WATCHED])).get(WATCHED);
  const recent = all.slice(-TTAB_DAILY.maxCatchUpDays);
  assert.deepEqual(part.days.read, recent);
  assert.deepEqual(part.days.unread, all.slice(0, -TTAB_DAILY.maxCatchUpDays).map((day) => ({ day, reason: "catch-up-limit" })));
  assert.deepEqual([part.from, part.to, part.through, part.days.unbrokenThrough], ["2026-10-02", "2026-12-16", "2026-12-16", null]);
  // One listing, for the days it will read, and two requests per day downloaded: nothing older is fetched.
  const files = log.filter((r) => r.path !== TTAB_DAILY.listingPath);
  assert.equal(files.length, 2 * TTAB_DAILY.maxCatchUpDays);
  assert.equal(feed.requestCount(), 1 + 2 * TTAB_DAILY.maxCatchUpDays);
  // A later pass that asks for the older days reads the next most recent of them, again within the bound.
  const older = (await feed.pass({ from: "2026-10-02", to: recent[0] }, [WATCHED])).get(WATCHED);
  assert.equal(older.days.read.length, TTAB_DAILY.maxCatchUpDays);
}));

test("overlapping catch-up periods share one download per day and preserve separate coverage", async () => withDir(async (dir) => {
  const now = () => new Date("2026-12-17T10:00:00Z");
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 11, 3 + i)).toISOString().slice(0, 10));
  const { send, log } = office({ days, productTo: "2026-12-16" });
  const feed = ttabDailyFeed({ apiKey: KEY, send, dir });
  const rows = new Map([[WATCHED, "2026-10-01"], [OTHER, "2026-12-07"]].map(([number, to]) => [number, {
    number, activity: { "us-board": { span: { from: "2026-09-01", to } } },
  }]));
  const read = boardForPass({ now, feed, filings: () => [...rows.values()], filingOf: (n) => rows.get(n) });
  const first = await read(WATCHED), second = await read(OTHER);
  assert.equal(first.from, "2026-10-02");
  assert.equal(first.days.unread.length, 62);
  assert.equal(second.from, "2026-12-08");
  assert.deepEqual(second.days.unread, []);
  assert.deepEqual(second.days.read, days.slice(5));
  assert.equal(log.filter((r) => r.path === TTAB_DAILY.listingPath).length, 1);
  assert.equal(log.length, 1 + 2 * TTAB_DAILY.maxCatchUpDays);
  const saved = { span: { from: "2026-09-01", to: first.to }, missing: [{ from: first.from, to: first.days.unread.at(-1).day }] };
  assert.equal(boardSpanFor({ activity: { "us-board": saved } }, { now: now() }), null, "older gaps stay visible without repeating this download");
  assert.deepEqual(boardSpanFor({}, { startDay: "2026-10-02", now: now() }), { from: "2026-10-02", to: "2026-12-16" });
}));

test("only a missing answer for a requested filing counts as a failed Board read", async () => {
  const now = () => new Date("2026-12-17T10:00:00Z");
  const calls = [];
  const filingOf = (number) => ({ number });
  const feed = { pass: async (_span, serials) => { calls.push(serials); return new Map(); } };
  const read = boardForPass({ now, feed, filings: () => [filingOf(WATCHED)], filingOf, startDay: "2026-12-16" });
  assert.deepEqual(await read(WATCHED), { part: "us-board", failed: true, reason: "no-answer" });
  assert.deepEqual(await read(OTHER), { part: "us-board", skipped: true });
  assert.deepEqual(calls, [[WATCHED]]);
});

// ── A day that is not proved is never saved, so a retry reads corrected evidence ───────────────────────────────────

const archiveOf = (day, body) => storedZip(`${nameOf(day)}.xml`, xml(day, body));
const extWith = (entries) => proceeding({ number: WATCHED, type: "EXT", parties: [party("D", WATCHED)], entries });
const GOOD = { id: 1, code: "1008", date: "20261201", text: "FIRST 30-DAY REQUEST TO EXT TIME TO OPPOSE" };
const GRANT = { id: 7, code: "1011", date: "20261201", text: "EXT GRANTED" };

test("a day with an entry that could not be kept stays a gap; the retry reads the corrected file", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  const broken = xml(day, extWith([GOOD])).replace("</prosecution-history>", "<prosecution-entry><identifier>2</identifier></prosecution-entry></prosecution-history>");
  const o = office({ days: [day], archives: { [day]: storedZip(`${nameOf(day)}.xml`, broken) } });
  const feed = ttabDailyFeed({ apiKey: KEY, send: o.send, dir });
  const first = (await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
  assert.deepEqual(first.days.unread, [{ day, reason: "invalid-entry" }]);
  assert.deepEqual(first.entries.map((e) => e.code), ["1008"]);
  assert.equal(JSON.parse(readFileSync(join(dir, `${day}.json`), "utf8")).file.proceedings.length, 1);   // kept as a gap, not as proved
  // The office corrects the file; the next pass downloads it again and reads the entry it lacked.
  o.zips[day] = archiveOf(day, extWith([GOOD, GRANT]));
  const before = o.log.length;
  const second = (await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
  assert.ok(o.log.slice(before).some((r) => r.path.endsWith(`${nameOf(day)}.zip`)));
  assert.deepEqual(second.days, { read: [day], unread: [], unbrokenThrough: day });
  assert.deepEqual(second.entries.map((e) => e.code), ["1008", "1011"]);
  assert.deepEqual(readdirSync(dir), [`${day}.json`]);   // proved now
  const saved = join(dir, `${day}.json`);
  const older = JSON.parse(readFileSync(saved, "utf8"));
  older.file.proceedings[0].entries[1] = { identifier: "2" };
  writeFileSync(saved, JSON.stringify(older));
  const retried = (await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
  assert.deepEqual(retried.days.unread, []);
  assert.deepEqual(retried.entries.map((e) => e.code), ["1008", "1011"]);
}));

test("an invalid character reference leaves only its own filing and day unverified until the retry", async () => withDir(async (dir) => {
  const days = ["2026-12-01", "2026-12-02"];
  const badText = xml(days[0], extWith([GOOD, { ...GRANT, text: "EXT GRANTED &#x110000;" }]));
  const o = office({ days, archives: { [days[0]]: storedZip(`${nameOf(days[0])}.xml`, badText) } });
  const feed = ttabDailyFeed({ apiKey: KEY, send: o.send, dir });
  const parts = await feed.pass({ from: days[0], to: days[1] }, [WATCHED, OTHER]);
  assert.deepEqual(parts.get(WATCHED).days.unread, [{ day: days[0], reason: "invalid-entry" }]);
  assert.deepEqual(parts.get(WATCHED).entries.filter((e) => e.publishedOn === days[0]).map((e) => e.code), ["1008"]);
  assert.ok(!JSON.stringify(parts.get(WATCHED)).includes("&#x110000;"));
  assert.deepEqual(parts.get(OTHER).days.read, days);
  assert.deepEqual(parts.get(OTHER).days.unread, []);
  assert.deepEqual(parts.get(WATCHED).days.read, [days[1]]);
  assert.deepEqual(readdirSync(dir).sort(), [`${days[0]}.json`, `${days[1]}.json`]);
  o.zips[days[0]] = archiveOf(days[0], extWith([GOOD, GRANT]));
  const again = (await feed.pass({ from: days[0], to: days[1] }, [WATCHED, OTHER])).get(WATCHED);
  assert.deepEqual(again.days.unread, []);
  assert.ok(again.entries.some((e) => e.code === "1011" && e.publishedOn === days[0]));
}));

test("a broken character reference outside the entries leaves that file alone unreadable", async () => withDir(async (dir) => {
  const days = ["2026-12-01", "2026-12-02"];
  const bad = xml(days[0], extWith([GOOD])).replace("<status-code>1</status-code>", "<status-code>&#x110000;</status-code>");
  const o = office({ days, archives: { [days[0]]: storedZip(`${nameOf(days[0])}.xml`, bad) } });
  const parts = await ttabDailyFeed({ apiKey: KEY, send: o.send, dir }).pass({ from: days[0], to: days[1] }, [WATCHED]);
  assert.deepEqual(parts.get(WATCHED).days.unread, [{ day: days[0], reason: "malformed" }]);
  assert.deepEqual(parts.get(WATCHED).days.read, [days[1]]);
}));

test("a day whose evidence contradicts itself stays a gap, and a retry reads the corrected file", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  const clash = extWith([GOOD, { ...GOOD, date: "20261130" }]);
  const o = office({ days: [day], archives: { [day]: archiveOf(day, clash) } });
  const feed = ttabDailyFeed({ apiKey: KEY, send: o.send, dir });
  assert.deepEqual((await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED).days.unread, [{ day, reason: "contradictory" }]);
  assert.deepEqual(readdirSync(dir), [`${day}.json`]);
  o.zips[day] = archiveOf(day, extWith([GOOD]));
  assert.deepEqual((await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED).days.read, [day]);
}));

// ── Scoped to what is affected: another filing's fields, one proceeding, and a bounded retry ───────────────────────

const withAddress = (role, serial, address) => `<party><role-code>${role}</role-code><name>INVENTED PARTY</name><property-information><property>`
  + `<serial-number>${serial}</serial-number></property></property-information><address-information><proceeding-address>`
  + `<address-1>${address}</address-1></proceeding-address></address-information></party>`;

test("a bad reference in another filing's address blocks nothing", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  const body = extWith([GOOD]) + proceeding({ number: "91999940", type: "OPP",
    parties: [withAddress("P", UNFOLLOWED, "1 INVENTED ROAD &#x110000;"), party("D", "00000074")], entries: [{ id: 1, code: "128", date: "20261201", text: "PENDING, INSTITUTED" }] });
  const o = office({ days: [day], archives: { [day]: archiveOf(day, body) } });
  const part = (await ttabDailyFeed({ apiKey: KEY, send: o.send, dir }).pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
  assert.deepEqual(part.days, { read: [day], unread: [], unbrokenThrough: day });
  assert.deepEqual(part.entries.map((e) => e.code), ["1008"]);
  assert.equal(JSON.parse(readFileSync(join(dir, `${day}.json`), "utf8")).proved, true);
}));

test("a bad reference in a proceeding's serial leaves the day a gap for everyone, and keeps every good row", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  const body = extWith([GOOD]) + proceeding({ number: "91999941", type: "OPP",
    parties: [party("P", UNFOLLOWED), party("D", "0000007&#x110000;")], entries: [{ id: 1, code: "128", date: "20261201", text: "PENDING, INSTITUTED" }] });
  const o = office({ days: [day], archives: { [day]: archiveOf(day, body) } });
  const parts = await ttabDailyFeed({ apiKey: KEY, send: o.send, dir }).pass({ from: day, to: day }, [WATCHED, OTHER]);
  for (const n of [WATCHED, OTHER]) assert.deepEqual(parts.get(n).days.unread, [{ day, reason: "malformed" }]);
  assert.deepEqual(parts.get(WATCHED).entries.map((e) => e.code), ["1008"]);
}));

test("a contradiction in one proceeding withholds that proceeding only", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  const opp = (status) => proceeding({ number: "91999942", type: "OPP", parties: [party("D", WATCHED)], entries: [] }).replace("<status-code>1</status-code>", `<status-code>${status}</status-code>`);
  const o = office({ days: [day], archives: { [day]: archiveOf(day, extWith([GOOD, GRANT]) + opp("1") + opp("9")) } });
  const part = (await ttabDailyFeed({ apiKey: KEY, send: o.send, dir }).pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
  assert.deepEqual(part.days.unread, [{ day, reason: "contradictory" }]);
  assert.deepEqual(part.entries.map((e) => e.code), ["1008", "1011"]);
}));

test("a day still a gap with the same file listed is fetched again only after the retry time", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  let clock = Date.parse("2026-12-02T08:00:00Z");
  const broken = xml(day, extWith([GOOD])).replace("</prosecution-history>", "<prosecution-entry><identifier>2</identifier></prosecution-entry></prosecution-history>");
  const o = office({ days: [day], archives: { [day]: storedZip(`${nameOf(day)}.xml`, broken) } });
  const feed = ttabDailyFeed({ apiKey: KEY, send: o.send, dir, now: () => clock });
  const downloads = () => o.log.filter((r) => r.path.endsWith(`${nameOf(day)}.zip`) && r.host === "api.uspto.gov").length;
  for (let i = 0; i < 5; i++) {
    const part = (await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
    assert.deepEqual(part.days.unread, [{ day, reason: "invalid-entry" }]);   // a gap every time, never proved
    assert.deepEqual(part.entries.map((e) => e.code), ["1008"]);
    clock += 60 * 60 * 1000;                                                   // an hourly pass
  }
  assert.equal(downloads(), 1);
  clock = Date.parse("2026-12-02T08:00:00Z") + TTAB_DAILY.unprovedRetryMs;
  await feed.pass({ from: day, to: day }, [WATCHED]);
  assert.equal(downloads(), 2);
}));

test("a file that fails whole is never saved and never counts as read", async () => withDir(async (dir) => {
  const day = "2026-12-01";
  const o = office({ days: [day], archives: { [day]: storedZip(`${nameOf(day)}.xml`, xml("2026-11-30", extWith([GOOD]))) } });
  const feed = ttabDailyFeed({ apiKey: KEY, send: o.send, dir });
  for (let i = 0; i < 2; i++) {
    const part = (await feed.pass({ from: day, to: day }, [WATCHED])).get(WATCHED);
    assert.deepEqual([part.days.read, part.days.unread, part.entries], [[], [{ day, reason: "wrong-day" }], []]);
  }
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(o.log.filter((r) => r.path.endsWith(`${nameOf(day)}.zip`) && r.host === "api.uspto.gov").length, 2);
}));

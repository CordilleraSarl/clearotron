// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the US watch source and the source registry, against invented ST.96 replies; no network
//
// THE US WATCH SOURCE READS TSDR'S ST.96 REPLY, SENDS ITS KEY TO USPTO'S DOCUMENTED ADDRESS ALONE, AND IS PROVED.
//
// A reply is read for the filing asked for: its number, mark, latest owners, classes, and the office's own status code,
// wording and date. An associated mark's number is never the filing's; another serial, two differing records or no
// record is no read. The reply's events are not status history, so the read says it carries the latest status only.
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

// An invented reply in ST.96's shape, with the prefixes TSDR uses: one `Trademark` per filing.
// `organisation`: the company named only in the contact's organisation name, directly ("standard") or inside
// `OrganizationName` ("wrapped"); `none`: a contact with no name of its own.
const nameOf = ({ name, person = false, organisation = null }) => (organisation === "standard" ? `<ns1:OrganizationStandardName>${name}</ns1:OrganizationStandardName>`
  : organisation === "wrapped" ? `<ns1:OrganizationName><ns1:OrganizationStandardName>${name}</ns1:OrganizationStandardName></ns1:OrganizationName>`
    : organisation === "none" ? "" : person ? `<ns1:PersonName><ns1:PersonFullName>${name}</ns1:PersonFullName></ns1:PersonName>` : `<ns1:EntityName>${name}</ns1:EntityName>`);
const applicant = ({ role = "ORIGINAL APPLICANT", ...who }) => `<ns2:Applicant><ns1:LegalEntityName>corporation</ns1:LegalEntityName>`
  + `<ns1:Version><ns1:CommentText ns1:sequenceNumber="1">${role}</ns1:CommentText></ns1:Version><ns1:Contact><ns1:Name>`
  + nameOf(who) + `</ns1:Name></ns1:Contact></ns2:Applicant>`;
const classification = (kind, n) => `<ns2:GoodsServicesClassification><ns2:ClassificationKindCode>${kind}</ns2:ClassificationKindCode>`
  + `<ns2:${kind === "Nice" ? "ClassNumber" : "NationalClassNumber"}>${n}</ns2:${kind === "Nice" ? "ClassNumber" : "NationalClassNumber"}></ns2:GoodsServicesClassification>`;
const trademark = ({ serial = "00000045", office = "US", code = "630", text = "NEW APPLICATION - RECORD INITIALIZED NOT ASSIGNED TO EXAMINER",
  date = "2026-11-02", mark = "Kivolune", owners = [{ name: "Example Studio" }], classes = [["Primary", "009"], ["Nice", "009"], ["Domestic", "021"]],
  associated = null, listedFirst = null } = {}) => `<ns2:Trademark>`
  + (listedFirst ? `<ns2:PriorityBag><ns2:Priority><ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${listedFirst}</ns1:ApplicationNumberText></ns1:ApplicationNumber></ns2:Priority></ns2:PriorityBag>` : "")
  + `<ns1:ApplicationNumber><ns1:IPOfficeCode>${office}</ns1:IPOfficeCode><ns1:ApplicationNumberText>${serial}</ns1:ApplicationNumberText></ns1:ApplicationNumber>`
  + `<ns2:ApplicationDate>2026-03-01-05:00</ns2:ApplicationDate>`
  + (code === null ? "" : `<ns2:MarkCurrentStatusCode>${code}</ns2:MarkCurrentStatusCode>`)
  + `<ns2:MarkCurrentStatusDate>${date}</ns2:MarkCurrentStatusDate>`
  + (associated ? `<ns2:AssociatedMarkBag><ns2:AssociatedMark><ns1:ApplicationNumber><ns1:IPOfficeCode>US</ns1:IPOfficeCode><ns1:ApplicationNumberText>${associated}</ns1:ApplicationNumberText></ns1:ApplicationNumber></ns2:AssociatedMark></ns2:AssociatedMarkBag>` : "")
  + `<ns2:MarkRepresentation><ns2:MarkReproduction><ns2:WordMarkSpecification><ns2:MarkVerbalElementText>${mark}</ns2:MarkVerbalElementText>`
  + `<ns2:MarkSignificantVerbalElementText>${mark}</ns2:MarkSignificantVerbalElementText></ns2:WordMarkSpecification></ns2:MarkReproduction></ns2:MarkRepresentation>`
  + `<ns2:GoodsServicesBag><ns2:GoodsServices><ns2:GoodsServicesClassificationBag>${classes.map(([k, n]) => classification(k, n)).join("")}`
  + `</ns2:GoodsServicesClassificationBag></ns2:GoodsServices></ns2:GoodsServicesBag>`
  + `<ns2:ApplicantBag>${owners.map(applicant).join("")}</ns2:ApplicantBag>`
  + `<ns2:MarkEventBag><ns2:MarkEvent><ns2:MarkEventCategory>National prosecution history entry</ns2:MarkEventCategory><ns2:NationalMarkEvent>`
  + `<ns2:MarkEventCode>NWAP</ns2:MarkEventCode><ns2:MarkEventDescriptionText>NEW APPLICATION ENTERED</ns2:MarkEventDescriptionText></ns2:NationalMarkEvent>`
  + `<ns2:MarkEventDate>2026-03-04</ns2:MarkEventDate></ns2:MarkEvent></ns2:MarkEventBag>`
  + (text === null ? "" : `<ns2:NationalTrademarkInformation><ns2:MarkCurrentStatusExternalDescriptionText>${text}</ns2:MarkCurrentStatusExternalDescriptionText></ns2:NationalTrademarkInformation>`)
  + `</ns2:Trademark>`;
const reply = (...marks) => `<?xml version="1.0" encoding="UTF-8"?><ns2:TrademarkTransaction xmlns:ns1="http://www.wipo.int/standards/XMLSchema/ST96/Common" `
  + `xmlns:ns2="http://www.wipo.int/standards/XMLSchema/ST96/Trademark"><ns2:TrademarkTransactionBody><ns2:TransactionContentBag><ns2:TransactionData>`
  + `<ns2:TrademarkBag>${marks.join("")}</ns2:TrademarkBag></ns2:TransactionData></ns2:TransactionContentBag></ns2:TrademarkTransactionBody></ns2:TrademarkTransaction>`;

const answer = (status, text) => ({ status, text: async () => text, headers: { get: () => null } });
const CFG = { key: "invented-key" };
const TSDR = (serial) => `https://tsdrapi.uspto.gov/ts/cd/casestatus/sn${serial}/info.xml`;
function transport(...script) {
  const seen = [];
  return { seen, send: async (url, init = {}) => { seen.push({ url, headers: init.headers, redirect: init.redirect }); return script.shift(); } };
}
const AT = new Date("2026-12-15T09:00:00Z");
const read = (t, cfg = CFG, number = "00000045") => readFiling({ office: "US", number }, { source: usptoTsdrWatchSource(cfg, { send: t.send }), now: () => AT });

test("a reply is read for the filing's number, mark, owner, classes and the office's own status code, wording and date", async () => {
  const t = transport(answer(200, reply(trademark())));
  const r = await read(t);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([r.office, r.applicationNumber, r.kind, r.mark, r.owners, r.classes], ["US", "00000045", "application", "Kivolune", ["Example Studio"], [9]]);
  assert.deepEqual([r.status.code, r.status.date, r.statusKey], ["630", "2026-11-02", "630"]);
  assert.match(r.status.text, /^New application - record initialized/i, "the office's own wording");
  assert.deepEqual(r.limitations, ["latest-status-only"], "events are not status history; wording and date are present");
  assert.equal(r.history, null);
  assert.equal(r.officeRecord.href, "https://tsdr.uspto.gov/#caseNumber=00000045&caseType=SERIAL_NO&searchType=statusSearch");
  assert.deepEqual([t.seen[0].url, t.seen[0].headers], [TSDR("00000045"), { "USPTO-API-KEY": "invented-key" }], "USPTO's documented address and header");
  assert.equal(t.seen[0].redirect, "manual", "a redirect is never followed with the key");
});

test("classes are the office's Nice entries as it numbers them, a collective membership mark's 200 included", () => {
  const [rec] = tsdrRecordsOf(reply(trademark({ classes: [["Primary", "200"], ["Nice", "200"], ["Domestic", "200"]] })));
  assert.deepEqual(rec.classes, [200]);
  const [two] = tsdrRecordsOf(reply(trademark({ classes: [["Nice", "009"], ["Nice", "042"], ["Nice", "009"]] })));
  assert.deepEqual(two.classes, [9, 42], "each once, in the reply's order");
});

test("the owner is the one recorded at the latest stage, once; an owner recorded after a stage leaves the owner unread", () => {
  const ownersOf = (owners) => tsdrRecordsOf(reply(trademark({ owners })))[0].owners;
  // One owner recorded at registration, at publication and on filing, in the order a live reply gave them.
  assert.deepEqual(ownersOf([{ name: "Example Studio", role: "ORIGINAL REGISTRANT" }, { name: "EXAMPLE STUDIO", role: "OWNER AT PUBLICATION" },
    { name: "Example Studio", role: "ORIGINAL APPLICANT" }]), ["Example Studio"]);
  assert.deepEqual(ownersOf([{ name: "Example Studio", role: "ORIGINAL APPLICANT" }, { name: "Example Holdings", role: "OWNER AT PUBLICATION" },
    { name: "Ada Example", role: "OWNER AT PUBLICATION", person: true }]), ["Example Holdings", "Ada Example"], "joint owners at the latest stage, an entity or a person");
  assert.deepEqual(ownersOf([{ name: "Example Studio", role: "ORIGINAL REGISTRANT" }, { name: "Example Holdings", role: "1ST NEW OWNER ENTERED AFTER REGISTRATION" }]), [],
    "a later owner's role is not yet seen live, so no former owner is offered as the current one");
});

test("a company named only in its contact's organisation name is the owner, written either way; a nameless current owner leaves it unknown", () => {
  const ownersOf = (owners, extra = "") => tsdrRecordsOf(reply(trademark({ owners }).replace("</ns2:ApplicantBag>", `</ns2:ApplicantBag>${extra}`)))[0].owners;
  for (const organisation of ["standard", "wrapped"]) {
    assert.deepEqual(ownersOf([{ name: "Example Works", organisation }]), ["Example Works"], organisation);
  }
  // Only the latest stage, whichever way each is named; an earlier applicant is never the current owner.
  assert.deepEqual(ownersOf([{ name: "Example Works", organisation: "standard" }, { name: "Example Holdings", role: "OWNER AT PUBLICATION", organisation: "wrapped" },
    { name: "Ada Example", role: "OWNER AT PUBLICATION", person: true }]), ["Example Holdings", "Ada Example"]);
  // A later owner whose name cannot be read leaves the owner unknown: the earlier applicant is never offered instead.
  assert.deepEqual(ownersOf([{ name: "Example Works" }, { name: "Example Holdings", role: "OWNER AT PUBLICATION", organisation: "none" }]), []);
  assert.deepEqual(ownersOf([{ name: "Example Works", role: "ORIGINAL REGISTRANT" },
    { name: "Example Holdings", role: "1ST NEW OWNER ENTERED AFTER REGISTRATION", organisation: "none" }]), []);
  // A nameless entry at an earlier stage takes nothing from the owner at the latest one.
  assert.deepEqual(ownersOf([{ name: "Example Works", organisation: "none" }, { name: "Example Holdings", role: "OWNER AT PUBLICATION", organisation: "wrapped" }]),
    ["Example Holdings"]);
  // A representative's or a correspondent's organisation is never read as the owner, and a nameless applicant names no one.
  const representative = `<ns2:NationalRepresentative><ns1:Contact><ns1:Name><ns1:OrganizationStandardName>Example Counsel</ns1:OrganizationStandardName></ns1:Name></ns1:Contact></ns2:NationalRepresentative>`;
  assert.deepEqual(ownersOf([{ name: "Example Works", organisation: "none" }], representative), []);
  assert.deepEqual(ownersOf([{ name: "Example Works", organisation: "standard" }], representative), ["Example Works"]);
});

test("the key goes to USPTO's documented address alone: no setting points it elsewhere, and the bulk key is never read", async () => {
  const t = transport(answer(200, reply(trademark())));
  await read(t, { key: "invented-key", caseUrl: "https://elsewhere.invalid/{serial}", keyHeader: "X-Elsewhere" });
  assert.deepEqual([t.seen[0].url, Object.keys(t.seen[0].headers)], [TSDR("00000045"), ["USPTO-API-KEY"]], "an address or header in settings is ignored");
  const { settingsFromEnv, sourceStateOf } = await import("../watch/source-catalogue.mjs");
  assert.equal(sourceStateOf("US", settingsFromEnv({ USPTO_API_KEY: "invented-bulk-key" })).configured, false, "the bulk download's key is not a TSDR key");
  const own = sourceStateOf("US", settingsFromEnv({ CLEAROTRON_WATCH_TSDR_KEY: "invented-tsdr-key" }));
  assert.deepEqual([own.configured, own.available, own.unavailableReason], [true, true, null]);
});

test("without a key the source refuses and makes no request", async () => {
  for (const cfg of [{}, { key: "" }, { key: "   " }]) {
    const t = transport();
    assert.equal((await read(t, cfg)).kind, "denied");
    assert.equal(t.seen.length, 0);
  }
});

test("another serial, an associated mark's number, another office, two differing records, or no record is never a read", async () => {
  assert.equal((await read(transport(answer(200, reply(trademark({ serial: "00000068" })))))).kind, "mismatch");
  assert.equal((await read(transport(answer(200, reply(trademark({ serial: "00000068", associated: "00000045" })))))).kind, "mismatch",
    "the asked number only as an associated mark's");
  assert.equal((await read(transport(answer(200, reply(trademark({ serial: "00000068", listedFirst: "00000045" })))))).kind, "mismatch",
    "the asked number in a bag before the filing's own is another filing's");
  assert.notEqual((await read(transport(answer(200, reply(trademark({ office: "EM" })))))).ok, true, "a record another office numbers");
  assert.equal((await read(transport(answer(200, reply(trademark(), trademark({ code: "700", date: "2026-12-01" })))))).kind, "ambiguous");
  assert.equal((await read(transport(answer(200, "<html>sign in</html>")))).kind, "incomplete");
  assert.equal((await read(transport(answer(200, reply(trademark({ code: null, text: null })))))).kind, "incomplete", "no status is no read");
  assert.equal(tsdrRecordsOf(null), null);
});

test("both offices' sources are proved and offered to watches", async () => {
  assert.deepEqual(Object.values(WATCH_SOURCES).map((s) => [s.id, s.office, s.proved]), [["uspto-tsdr", "US", true], ["euipo", "EU", true]]);
  assert.deepEqual({ ...FIXED_SOURCE }, { US: "uspto-tsdr", EU: "euipo" });
  const t = transport(answer(200, reply(trademark())));
  const s = watchSourceFor("US", { settings: { "uspto-tsdr": CFG }, transport: { send: t.send } });
  assert.deepEqual([s.available, s.unavailableReason], [true, null]);
  assert.equal((await readFiling({ office: "US", number: "00000045" }, { source: s, now: () => AT })).ok, true);
  assert.equal(watchSourceFor("GB"), null);
});

async function watched(root, good) {
  return startWatch(root, { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true }, { read: good, now: AT, intervalMs: HOUR_MS });
}
const pass = (root, send, hours = 2) => checkPass(root, { sourceFor: () => usptoTsdrWatchSource(CFG, { send }), intervalFor: () => HOUR_MS,
  mayFollow: () => true, now: () => new Date(AT.getTime() + hours * HOUR_MS) });

test("the same status again is no change; a new status code is one change; the last good record moves only on a good read", async () => {
  const root = mkdtempSync(join(tmpdir(), "tsdr-compare-"));
  try {
    const w = await watched(root, await read(transport(answer(200, reply(trademark())))));
    const file = () => load(filingFile(root, w.started.filingKey));
    await pass(root, async () => answer(200, reply(trademark())), 2);
    assert.equal(file().events.filter((e) => e.kind === "change").length, 0, "unchanged");
    await pass(root, async () => answer(200, reply(trademark({ code: "641", text: "NON-FINAL ACTION E-MAILED", date: "2026-12-10" }))), 4);
    assert.deepEqual([file().events.filter((e) => e.kind === "change").length, file().lastGood.statusKey], [1, "641"], "changed");
    await pass(root, async () => answer(200, reply(trademark({ serial: "00000068", code: "700" }))), 6);
    assert.equal(file().lastGood.statusKey, "641", "a mismatched reply leaves the last good status");
    await pass(root, async () => answer(200, reply(trademark({ code: "700" }), trademark({ code: "710" }))), 8);
    assert.equal(file().lastGood.statusKey, "641", "an ambiguous reply leaves the last good status");
    assert.equal(file().events.filter((e) => e.kind === "change").length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("TSDR's gateway 404 proves nothing about the filing: it is never read as absent, and the last good record stays", async () => {
  // The gateway's own answer, as the office's API gave it for an address that served nothing: plain text, no record.
  const gateway = () => answer(404, " BACKEND RESPONSE STATUS: 404");
  const r = await read(transport(gateway()));
  assert.deepEqual([r.ok, r.kind, r.cause, r.httpStatus], [false, "incomplete", "unconfirmed-not-found", 404]);
  const root = mkdtempSync(join(tmpdir(), "tsdr-404-"));
  try {
    const good = await read(transport(answer(200, reply(trademark()))));
    const w = await watched(root, good);
    const done = await pass(root, async () => gateway(), 2);
    const filing = load(filingFile(root, w.started.filingKey));
    assert.equal(done.read, 1);
    assert.deepEqual([filing.lastGood.statusKey, filing.lastGood.status.code], [good.statusKey, "630"], "the last good record is kept");
    assert.equal(filing.events.filter((e) => e.kind === "change").length, 0, "no change is made of a 404");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE TRADEMARK TRIAL AND APPEAL BOARD'S OWN RECORD OF A WATCHED FILING, FROM A TTAB PROCEEDINGS FILE.
//
// What is known, said where the code is:
//
//   - THE SHAPE IS USPTO'S PUBLISHED ONE: "Trademark Trial and Appeal Board Document Type Definition (DTD) V 1.0",
//     public identifier `-//USPTO//DTD TTAB PROCEEDINGS V1.0 2004-02-13//EN`, and its "XML DTD Element Mapping
//     Documentation (V1.0)". One `ttab-proceedings` file holds an extract (`DA` daily, `AN` annual) dated by its
//     `transaction-date`, and either `proceeding-entry`s or a `data-available-code`. Every element is read by that name
//     alone. USPTO publishes it daily as `TTABTDXF` on its Open Data Portal, from 2025-01-01, and the years before as
//     the annual `TTABYR`, 1951-10-02 to 2025-12-31 (the portal's catalogue, 2026-12-17). Two published daily files
//     read through this code on 2026-12-17 carried `v1.0` as their version, an internal copy of the DTD that adds only
//     `tma-proceeding` (2022-01-03) to a property, and, for each proceeding that changed that day, its entries from
//     earlier days as well. The source stays unavailable until a read is compared with the Board's own pages.
//   - THE KIND OF PROCEEDING IS ITS `type-code` (`EXT` extension of time to oppose, `OPP`, `CAN`, `CNU`, `EXA`), never the
//     number's first digits. A missing or other code is an unknown kind, kept with its number.
//   - THE WATCHED FILING IS FOUND BY ITS SERIAL in a party's `property-information`, with that party's `role-code`: `D`
//     (defendant) means the proceeding is against the watched filing, `P` (plaintiff) that the watched filing is pleaded
//     against another. A proceeding that names the serial on both sides, or on neither with a known role, says so.
//   - EACH BOARD ENTRY keeps the Board's own `code`, `history-text`, `date` (the mailroom date of a paper received, the
//     mailing date of one sent) and `due-date` (the date the Board gives for an action), each as written. No date is
//     computed and none is read out of the wording.
//   - THE ENTRY CODES are the current data dictionary's. Only the ones that name an extension of time to oppose, in an
//     `EXT` proceeding, are given a kind here: a request, or the Board's action on one. Any other code, or one the table
//     lacks, is a Board entry with no kind, its wording kept. In the sample no extension entry carried a `due-date`, so no
//     structured field gives the date an extended period runs to, and none is computed here.
//   - A DAILY FILE CARRIES ONLY THE PROCEEDINGS THAT CHANGED THAT DAY, each with its whole history (the sample). A filing
//     absent from every file read is therefore not a filing with no Board record, and a part from daily files is never
//     complete: it says which days were read, from where, and what they carried.
//   - THE LINK is TTABVUE's documented proceeding address (`v?pno=`); for an extension of time to oppose, which TTABVUE
//     files under the application serial, it is the documented serial address (`v?propno=`).

import { isDeepStrictEqual } from "node:util";
import { decodeXml, hasInvalidXmlReference } from "../../../providers/uspto-local/src/ingest.js";
import { soleXmlEntry, openEntry } from "../../../providers/uspto-local/src/zip.js";

// A code read from a file is looked up among a table's own keys only: `constructor` or `toString` is no code of ours.
const ownKey = (table, key) => (key != null && Object.hasOwn(table, key) ? table[key] : null);

/** The published shape this reader is written to. A file of another major version is not read. */
export const TTAB_DTD = Object.freeze({ publicId: "-//USPTO//DTD TTAB PROCEEDINGS V1.0 2004-02-13//EN", major: "1" });

/** Each proceeding type the mapping documents, as an internal kind. */
export const PROCEEDING_KINDS = Object.freeze({
  EXT: "extension-of-time-to-oppose",
  OPP: "opposition",
  CAN: "cancellation",
  CNU: "concurrent-use",
  EXA: "ex-parte-appeal",
});

/**
 * The entry codes that, in an `EXT` proceeding, name a request to extend the time to oppose or the Board's action on
 * one. From the code table of the data dictionary USPTO lists with the daily product, `Trademark-TTAB-Documentation-
 * (V1.0).doc` (listed 2025-02-12, last saved 2021-09-08), which renumbers several of the 2004 mapping's codes: 1006 is
 * now a notice of opposition, and the 30-, 90- and 60-day requests have codes of their own. A sample of the published
 * daily files (2026-12-17) carried 1008, 1009, 1204 and 1205 as requests and 1011 and 1044 as decisions, in `EXT`
 * proceedings only. Nothing else is classified: an objection, a relinquishment or a defective request keeps its
 * wording and no kind.
 */
export const EXTENSION_ENTRY_KINDS = Object.freeze({
  1000: "extension-request",    // INCOMING - EXT TIME TO OPPOSE FILED
  1008: "extension-request",    // FIRST 30-DAY REQUEST TO EXT TIME TO OPPOSE
  1009: "extension-request",    // FIRST 90-DAY REQUEST TO EXT TIME TO OPPOSE
  1204: "extension-request",    // ADD'L 60-DAY REQUEST TO EXT TIME TO OPPOSE
  1205: "extension-request",    // FINAL 60-DAY REQUEST TO EXT TIME TO OPPOSE
  1011: "extension-decision",   // EXT GRANTED
  1012: "extension-decision",   // EXTENSION MOOT - APPLICATION ABANDONED
  1017: "extension-decision",   // EXT DENIED
  1018: "extension-decision",   // EXT MOOT
  1019: "extension-decision",   // GRANT OF EXTENSION REQUEST VACATED
  1024: "extension-decision",   // EXT MOOT
  1033: "extension-decision",   // CORRECTION TO GRANTED EXTENSION; OPP DUE (DUE DATE)
  1037: "extension-decision",   // EXT MOOT; OPP TO BE PROCESSED — an opposition to come, not one filed
  1038: "extension-decision",   // REQ TO CANCEL IIRN FORWARDED TO TM; EXT GRANTED
  1040: "extension-decision",   // EXT NOT CONSIDERED
  1041: "extension-decision",   // ABANDONMENT NOTED; EXT TERMINATED
  1044: "extension-decision",   // EXT DENIED; OPP NOT CONSIDERED
  1047: "extension-decision",   // EXT NOT CONSIDERED - APPLICATION REGISTERED
  1049: "extension-decision",   // EXTENSION MOOT - APPLICATION TO BE REPUBLISHED
  1059: "extension-decision",   // EXT NOTED AND TERMINATED; APP TO REPUB
  1100: "extension-decision",   // EXTENSION GRANTED W/ADDRESS CHANGE
  1156: "extension-decision",   // EXTENSION GRANTED; AS CORRECTED
});

/**
 * The sides on which the watched filing is the one the proceeding is about: the defendant, or (in TSDR's schema) the
 * applicant or registrant an extension of time to oppose is asked against. A plaintiff or potential opposer pleads
 * its filing against someone else's.
 */
export const SUBJECT_ROLES = new Set(["defendant", "applicant", "registrant"]);

/** The proceeding status codes the mapping documents. Another code is kept and marked unknown. */
const STATUS_CODES = new Set([..."123456789ABCDEFGHIJKLMNOP"]);

/** Why a file, or one filing within it, is not read. Never a "no activity". */
export const BOARD_REFUSALS = Object.freeze([
  "transport",             // no reply: network or timeout
  "http-status",           // a reply other than 200
  "malformed",             // not one `ttab-proceedings` document of the published shape
  "unsupported-version",   // a `version-no` of another major version
  "wrong-day",             // the file is dated another day than the one asked for
  "no-data",               // the file carries `data-available-code`, whose meaning is undocumented
  "contradictory",         // one day or one entry given twice with different content
  "missing-day",           // no file for a day in the span asked about
  "redirect",              // a redirect to anywhere but the product's own hosts, or too many
  "address",               // a listed file not at the product's own address
  "too-large",             // over the size the listing gives or the fixed ceiling
  "size",                  // an archive that did not arrive at exactly its listed size
  "not-yet-published",     // after the last data day the product says it holds; its file is not due yet
  "invalid-entry",         // the day's file was read, but an entry for the filing could not be kept: the day is not proved
  "catch-up-limit",        // older than the most recent days a catch-up reads at once; not read, and not quiet
]);

// A scan of the DTD's elements: hyphenated names, attributes allowed, never a longer name that starts the same.
const element = (name) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "g");
const all = (xml, name) => [...String(xml ?? "").matchAll(element(name))].map((m) => m[1]);
const first = (xml, name) => all(xml, name)[0] ?? null;
const text = (xml, name) => {
  let v = first(xml, name);
  if (v == null) return null;
  for (let prev = null; prev !== v;) { prev = v; v = v.replace(/<[^>]*>/g, ""); }
  const t = decodeXml(v).replace(/\s+/g, " ").trim();
  return t || null;
};
const without = (xml, ...names) => names.reduce((out, n) => out.replace(element(n), ""), String(xml ?? ""));

/** YYYYMMDD, as the mapping writes every date, to YYYY-MM-DD; null unless it is a real calendar day. */
export function boardDate(raw) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

const proceedingLink = (number) => `https://ttabvue.uspto.gov/ttabvue/v?pno=${encodeURIComponent(number)}`;
const serialLink = (serial) => `https://ttabvue.uspto.gov/ttabvue/v?propno=${encodeURIComponent(serial)}`;

function entriesOf(history, typeCode) {
  const rows = (history ?? "").replace(/<prosecution-entry(?:\s[^>]*)?\/>/g, "<prosecution-entry></prosecution-entry>");
  return all(rows, "prosecution-entry").map((e) => {
    // Keep an unreadable row as a gap on its own proceeding. A later file can supply the actual entry.
    if (hasInvalidXmlReference(e)) return {};
    const code = text(e, "code");
    const rawDate = text(e, "date"), rawDue = text(e, "due-date");
    const date = boardDate(rawDate), dueDate = boardDate(rawDue);
    return {
      identifier: text(e, "identifier"),
      code,
      typeLetter: text(e, "type-code"),
      date, dueDate,
      ...(rawDate && !date || rawDue && !dueDate ? { problem: "invalid-date" } : {}),
      text: text(e, "history-text"),
      kind: typeCode === "EXT" ? ownKey(EXTENSION_ENTRY_KINDS, code) : null,
    };
  });
}

const ROLE_CODES = Object.freeze({ P: "plaintiff", D: "defendant" });

function partiesOf(info) {
  return all(info ?? "", "party").map((p) => ({
    role: ownKey(ROLE_CODES, text(without(p, "property-information", "address-information"), "role-code")),
    serials: all(first(p, "property-information") ?? "", "property").map((pr) => text(pr, "serial-number")).filter((s) => /^\d{8}$/.test(s ?? "")),
  }));
}

// The fields this reader never reads. A bad reference inside one of them changes nothing it reports.
const UNREAD_FIELDS = Object.freeze(["name", "orgname", "address-information", "mark-text", "interlocutory-attorney-name",
  "charge-to-employee-name", "employee-number", "location-code", "day-in-location", "charge-to-location-code", "tma-proceeding"]);

function proceedingOf(entry) {
  // A bad reference in a field that says whom the proceeding concerns, or what it is, leaves it unplaceable.
  if (entry.includes("&#") && hasInvalidXmlReference(without(without(entry, "prosecution-history"), ...UNREAD_FIELDS))) {
    return { number: null, problem: "unreadable-identity", parties: [], entries: [] };
  }
  const own = without(entry, "party-information", "prosecution-history");
  const typeCode = text(own, "type-code");
  const statusCode = text(own, "status-code");
  return {
    number: text(own, "number"),
    typeCode,
    kind: ownKey(PROCEEDING_KINDS, typeCode) ?? "unknown",
    filedOn: boardDate(text(own, "filing-date")),
    statusCode,
    statusKnown: statusCode != null && STATUS_CODES.has(statusCode),
    statusUpdatedOn: boardDate(text(own, "status-update-date")),
    parties: partiesOf(first(entry, "party-information")),
    entries: entriesOf(first(entry, "prosecution-history"), typeCode),
  };
}

/**
 * One TTAB proceedings file, read whole: `{ ok: true, extract, day, proceedings }`, or `{ ok: false, reason }` with a
 * reason from BOARD_REFUSALS. A file that is not one document of the published shape is refused, never half read.
 */
export function ttabFileOf(xml) {
  // An unexpected parsing failure refuses this day alone.
  try { return readFile(xml); } catch { return { ok: false, reason: "malformed" }; }
}

function readFile(xml) {
  if (typeof xml !== "string") return { ok: false, reason: "malformed" };
  const docs = all(xml, "ttab-proceedings");
  if (docs.length !== 1) return { ok: false, reason: "malformed" };
  const doc = docs[0];
  const versionNo = text(first(doc, "version"), "version-no");
  if (!versionNo) return { ok: false, reason: "malformed" };
  // The published files write it `v1.0` (product listing and sample files, 2026-12-17); the mapping writes `1.0`.
  if (versionNo.replace(/^v/i, "").split(".")[0] !== TTAB_DTD.major) return { ok: false, reason: "unsupported-version" };
  const day = boardDate(text(doc, "transaction-date"));
  const extract = text(doc, "action-key-code");
  const info = first(doc, "proceeding-information");
  if (!day || !["DA", "AN"].includes(extract) || info == null) return { ok: false, reason: "malformed" };
  if (first(info, "data-available-code") != null) return { ok: false, reason: "no-data" };
  const proceedings = all(info, "proceeding-entry").map(proceedingOf);
  if (proceedings.some((p) => !p.number && !p.problem)) return { ok: false, reason: "malformed" };
  // A proceeding whose identifying fields carry a bad reference cannot be placed: nobody can be shown to be outside it.
  // It is set aside, and the file says so, so the day proves nothing for any filing; the rest of the file is still read.
  const unplaced = proceedings.filter((p) => p.problem === "unreadable-identity").length;
  return { ok: true, extract, day, proceedings: proceedings.filter((p) => !p.problem), ...(unplaced ? { unplaced } : {}) };
}

/** An entry's identity: its proceeding and the Board's identifier, or, without one, its own content. */
export const entryKey = (proceeding, e) => e.identifier
  ? `${proceeding}:${e.identifier}`
  : `${proceeding}:content:${e.code ?? ""}|${e.date ?? ""}|${e.dueDate ?? ""}|${e.text ?? ""}`;
const sameEntry = (a, b) => a.code === b.code && a.date === b.date && a.dueDate === b.dueDate && a.text === b.text;

/**
 * What one read file says about one watched serial: `{ read: true, day, proceedings }`, where each proceeding carries the
 * watched filing's `side` and the Board's link, or `{ read: false, day, reason }`. A file with nothing for the serial
 * is a read with no proceedings.
 */
export function boardEvidenceFor(serial, file, { day = file?.day ?? null } = {}) {
  if (!file?.ok) return { read: false, day, reason: file?.reason ?? "malformed" };
  const found = new Map();      // proceeding number → what the file says of it, one proceeding however often it repeats
  const entries = new Map();    // entry key → entry, across the whole file
  for (const p of file.proceedings) {
    const sides = new Set(p.parties.filter((x) => x.serials.includes(serial)).map((x) => x.role ?? "unknown"));
    // An extension of time to oppose is filed under the application's serial (TTABVUE), and its number is that serial.
    if (p.typeCode === "EXT" && p.number === serial) sides.add("applicant");
    if (!sides.size) continue;
    const head = {
      number: p.number, kind: p.kind, typeCode: p.typeCode, filedOn: p.filedOn,
      statusCode: p.statusCode, statusKnown: p.statusKnown, statusUpdatedOn: p.statusUpdatedOn,
      typeText: p.typeText ?? null, statusText: p.statusText ?? null,
    };
    const before = found.get(p.number);
    const into = before ?? { ...head, sides: new Set(), link: p.typeCode === "EXT" ? serialLink(serial) : proceedingLink(p.number), entries: [],
      clash: new Set(), headClash: false };
    // The same proceeding given twice with different facts: that proceeding is withheld, and only that one.
    if (before && Object.keys(head).some((k) => before[k] !== head[k])) { into.headClash = true; into.problem = "contradictory"; }
    for (const s of sides) into.sides.add(s);
    for (const e of p.entries) {
      const k = entryKey(p.number, e);
      const prior = entries.get(k);
      // One entry given twice with different content: that entry is withheld, both versions, and its day is not proved.
      if (prior && !sameEntry(prior, e)) { into.clash.add(k); into.problem = "contradictory"; continue; }
      if (!prior) { entries.set(k, e); into.entries.push(e); }
    }
    found.set(p.number, into);
  }
  const proceedings = [...found.values()].map(({ sides, clash, headClash, ...p }) => ({
    ...p,
    // A proceeding whose head disagrees with itself keeps no entry; one with a clashing entry loses that entry alone.
    entries: headClash ? [] : p.entries.filter((e) => !clash.has(entryKey(p.number, e))),
    side: sides.size > 1 ? "both" : [...sides][0], subject: [...sides].some((r) => SUBJECT_ROLES.has(r)),
  }));
  return { read: true, day, proceedings, ...(file.unplaced ? { unplaced: file.unplaced } : {}) };
}

/** Each data day from `from` to `to`, inclusive. */
export function daysOf({ from, to }) {
  const days = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/**
 * The days from `from` to `to`, inclusive, each read once through `fetchDay(day)`. `fetchDay` is the transport:
 * `{ httpStatus, body }` or `{ transport }`. Returns each day's file, or the reason it is not read; a day with no reply
 * at all is `missing-day`, never an empty file.
 */
export async function readBoardDays({ from, to }, { fetchDay }) {
  const out = [];
  for (const day of daysOf({ from, to })) {
    let reply;
    try { reply = await fetchDay(day); } catch { reply = { transport: "network" }; }
    if (reply == null) { out.push({ ok: false, day, reason: "missing-day" }); continue; }
    if (reply.transport) { out.push({ ok: false, day, reason: "transport" }); continue; }
    if (reply.httpStatus !== 200) { out.push({ ok: false, day, reason: "http-status" }); continue; }
    const file = ttabFileOf(reply.body);
    if (file.ok && file.day !== day) { out.push({ ok: false, day, reason: "wrong-day" }); continue; }
    out.push(file.ok ? file : { ...file, day });
  }
  return out;
}

/**
 * One serial's Board activity across read days, against what was seen before. `seen` is the saved map of entry key to
 * entry; `files` come from readBoardDays. Returns:
 *   - `verified`: every day was read; only then may "no new Board activity" be said for the span;
 *   - `unreadDays`: each day not read, with its reason;
 *   - `fresh`: entries never seen before, each once however many files repeat it;
 *   - `changed`: entries seen before whose content differs, with both versions;
 *   - `absent`: entries seen before whose proceeding a read file carries without them; flagged, never deleted;
 *   - `proceedings`: the latest state of each proceeding read, by number;
 *   - `seen`: the saved map with the fresh and changed entries put in; nothing is removed.
 */
export function compareBoardActivity(serial, files, seen = {}) {
  const fresh = new Map(), changed = new Map(), absent = new Map(), unreadDays = [];
  const proceedings = new Map();
  const latest = new Map(Object.entries(seen));
  for (const file of [...files].sort((a, b) => String(a.day).localeCompare(String(b.day)))) {
    const ev = boardEvidenceFor(serial, file);
    if (!ev.read) { unreadDays.push({ day: ev.day, reason: ev.reason }); continue; }
    const invalid = gapOf(ev);
    if (invalid) unreadDays.push({ day: ev.day, reason: invalid });
    for (const p of ev.proceedings) {
      proceedings.set(p.number, p);
      const present = new Set();
      for (const e of p.entries) {
        if (unreadable(e)) continue;
        const k = entryKey(p.number, e);
        present.add(k);
        const prior = latest.get(k);
        if (prior && sameEntry(prior, e)) continue;   // a repeat, in this span or from before it
        const entry = { ...e, proceeding: p.number, proceedingKind: p.kind, side: p.side, link: p.link, firstSeenIn: prior?.firstSeenIn ?? ev.day,
          ...(CORRECTION_CODES.has(e.code) ? { correction: true } : {}) };
        latest.set(k, entry);
        if (!(k in seen)) fresh.set(k, entry);       // new in this span: reported once, in its latest content
        else changed.set(k, { key: k, before: seen[k], now: entry });
      }
      if (invalid) continue;
      for (const [k, e] of Object.entries(seen)) {
        if (e.proceeding === p.number && !present.has(k) && !absent.has(k)) absent.set(k, { key: k, entry: e, day: ev.day });
      }
    }
  }
  return {
    serial, verified: unreadDays.length === 0, unreadDays,
    fresh: [...fresh.values()], changed: [...changed.values()], absent: [...absent.values()],
    proceedings: [...proceedings.values()], seen: Object.fromEntries(latest),
  };
}

// ── TSDR'S `proceedings[]`, A SEPARATE AND UNPROVED PATH ───────────────────────────────────────────────────────────
//
// TSDR's API specification (Swagger 2.0, `tsdr-api-v1`) gives each multi-status `Trademark` a `proceedings[]` of
// `Proceeding`: `proceedingNumber`, `type`, `typeCode`, `filingDate`, `status`, `statusCode`, `statusDate`, party arrays
// (`defendants`, `plaintiffs`, `allPlaintiffs`, `applicants`, `registrants`, `potentialOpposers`, each party's
// `properties[].serialNumber`), and its own `prosecutionHistory[]` of `sequenceNum`, `date`, `description`, `code`,
// `dueDate` and `documentUrl`. No reply has yet been seen with the field filled, so an absent field is not read, never
// an empty docket; only an array that is there is read.
const TSDR_PARTY_ROLES = Object.freeze({
  defendants: "defendant", plaintiffs: "plaintiff", allPlaintiffs: "plaintiff",
  applicants: "applicant", registrants: "registrant", potentialOpposers: "potential-opposer",
});
const tsdrDate = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? "")) ? boardDate(String(v).slice(0, 10).replaceAll("-", "")) : null);
const str = (v) => (v == null || String(v).trim() === "" ? null : String(v).replace(/\s+/g, " ").trim());
const serialOf = (v) => {
  const s = str(v);
  return s && /^\d{1,8}$/.test(s) ? s.padStart(8, "0") : null;
};

/**
 * One multi-status `Trademark` record's Board proceedings, in the shape the daily file's reader gives:
 * `{ ok: true, proceedings }`, or `{ ok: false, reason }` when the field is absent or not a list of proceedings.
 */
export function tsdrProceedingsOf(trademark) {
  const list = trademark?.proceedings;
  if (list === undefined || list === null) return { ok: false, reason: "no-data" };
  if (!Array.isArray(list)) return { ok: false, reason: "malformed" };
  const proceedings = [];
  for (const p of list) {
    const number = str(p?.proceedingNumber);
    if (!number || !/^\d+$/.test(number)) return { ok: false, reason: "malformed" };
    const typeCode = str(p.typeCode);
    const statusCode = str(p.statusCode);
    proceedings.push({
      number, typeCode, kind: ownKey(PROCEEDING_KINDS, typeCode) ?? "unknown", typeText: str(p.type),
      filedOn: tsdrDate(p.filingDate),
      statusCode, statusKnown: statusCode != null && STATUS_CODES.has(statusCode), statusText: str(p.status),
      statusUpdatedOn: tsdrDate(p.statusDate),
      parties: Object.entries(TSDR_PARTY_ROLES).flatMap(([field, role]) => (Array.isArray(p[field]) ? p[field] : []).map((x) => ({
        role, serials: (Array.isArray(x?.properties) ? x.properties : []).map((pr) => serialOf(pr?.serialNumber)).filter(Boolean),
      }))),
      entries: (Array.isArray(p.prosecutionHistory) ? p.prosecutionHistory : []).map((e) => {
        const code = str(e?.code);
        return {
          identifier: str(e?.sequenceNum), code, typeLetter: null, date: tsdrDate(e?.date), dueDate: tsdrDate(e?.dueDate),
          text: str(e?.description), document: str(e?.documentUrl),
          kind: typeCode === "EXT" ? ownKey(EXTENSION_ENTRY_KINDS, code) : null,
        };
      }),
    });
  }
  return { ok: true, proceedings };
}

// ── THE SHARED ACTIVITY SHAPE ──────────────────────────────────────────────────────────────────────────────────────
//
// Each Board entry becomes one `Entry` of the `us-board` part, the shape every activity reader returns. The `ref` is
// scoped to its proceeding, because the Board numbers entries within each proceeding. An extension of time to oppose
// has no proceeding number of its own, so its `proceeding` is null and its `ref` is keyed by the serial and its type.
// Only the Board's own entries become entries; a proceeding's type and status stay on the record they came from. An
// entry that deletes or renumbers another (000, 791, 792) is kept as an entry marked `correction: true`, in its
// proceeding's scope: the file does not say which entry it corrects, so whoever was told of that proceeding decides.
const BOARD_PART = "us-board";
/** Entry codes that delete or renumber another entry. */
export const CORRECTION_CODES = new Set(["000", "791", "792"]);
const proceedingRef = (serial, p) => (p.typeCode === "EXT" ? `EXT:${serial}` : `${p.typeCode ?? "?"}:${p.number}`);
const boardKind = (p, e) => e?.kind ?? (p.typeCode === "OPP" ? "opposition" : "other");
// No label from the reader: the screen that shows the link labels it in approved words.
const linkOf = (p) => ({ href: p.link, label: null });

/** The `Entry`s one read gives for a serial, from `boardEvidenceFor`'s proceedings. Only proceedings about the filing. */
export function boardEntriesOf(serial, proceedings) {
  const out = [];
  for (const p of proceedings) {
    if (!p.subject) continue;
    const at = proceedingRef(serial, p);
    const proceeding = p.typeCode === "EXT" ? null : p.number;
    for (const e of p.entries) {
      if (unreadable(e)) continue;
      out.push({
        ref: e.identifier ? `${at}:${e.identifier}` : null, code: e.code, type: e.typeLetter ?? null, text: e.text, date: e.date,
        // Some entries have no identifier. Keep the proceeding type apart from the entry's letter,
        // and mark the exact date the Board supplied as due.
        ...(p.typeCode ? { proceedingCode: p.typeCode } : {}),
        dates: e.dueDate ? [{ label: null, date: e.dueDate, field: "due-date" }] : [],
        proceeding, document: e.document ?? null, board: boardKind(p, e), link: linkOf(p),
        ...(CORRECTION_CODES.has(e.code) ? { correction: true, scope: at } : {}),
      });
    }
  }
  return out;
}

const unreadable = (e) => e.problem != null || (!e.code && !e.text && !e.date);
const malformedIn = (proceedings) => proceedings.some((p) => p.subject && p.entries.some(unreadable));

/**
 * Why a read day is still a gap for one serial, or null when it proves the day: a proceeding nobody can be placed
 * outside (`malformed`), a proceeding about the filing that contradicts itself (`contradictory`), or an entry about the
 * filing that could not be kept (`invalid-entry`). Valid entries are kept in every case.
 */
export function gapOf(ev) {
  if (!ev?.read) return ev?.reason ?? "malformed";
  if (ev.unplaced) return "malformed";
  for (const p of ev.proceedings) if (p.subject && p.problem === "contradictory") return "contradictory";
  return malformedIn(ev.proceedings) ? "invalid-entry" : null;
}

/**
 * Whether one read file proves its day for one serial: read, without contradiction, and with every entry about the
 * filing kept. A day that is not proved is read again next time, never answered from what was saved of it.
 */
export function provedDay(serial, file) {
  const ev = boardEvidenceFor(serial, file);
  return ev.read === true && gapOf(ev) === null;
}

/**
 * The `us-board` part from the daily files of one span, `from` its first day `to` its last, whatever was read: every day
 * of the span not read is in `days.unread`, at either end or between. `through` is the last day read, null when none
 * was. Never complete: a day's file lists only the proceedings that changed that day, so daily files alone never show
 * that a filing has no other Board record, and no inventory is read here to say so. Null only for no span at all.
 */
export function boardPartFromDays(serial, files) {
  const byDay = new Map();
  for (const file of files) {
    const day = file?.day;
    if (typeof day !== "string" || boardDate(day.replaceAll("-", "")) !== day) return boardFailedPart("malformed");
    // Two different results for one day leave it unread regardless of their order.
    const prior = byDay.get(day);
    byDay.set(day, prior && !isDeepStrictEqual(prior, file) ? { ok: false, day, reason: "contradictory" } : file);
  }
  if (!byDay.size) return null;
  // Fill the calendar so a missing file between two successful reads remains a visible gap.
  const days = [...byDay.keys()].sort();
  const reads = daysOf({ from: days[0], to: days.at(-1) })
    .map((day) => boardEvidenceFor(serial, byDay.get(day) ?? { ok: false, day, reason: "missing-day" }));
  // A day whose file was read but is still a gap for this filing (gapOf) is not proved: its valid entries stay, and the
  // day is listed unread with its reason, so nothing is concluded from what was set aside.
  const invalid = new Map();
  for (const r of reads) if (r.read && gapOf(r)) invalid.set(r.day, gapOf(r));
  const read = reads.filter((r) => r.read);
  const proved = read.filter((r) => !invalid.has(r.day));
  const entries = new Map();
  for (const r of read) {
    for (const e of boardEntriesOf(serial, r.proceedings)) {
      const k = e.ref ?? JSON.stringify(e);
      // The day USPTO published the file it was first read in, kept apart from the Board's own date for the entry.
      entries.set(k, { ...e, publishedOn: entries.get(k)?.publishedOn ?? r.day });
    }
  }
  // Published late, demonstrably: the file for the entry's own date was read and did not carry it.
  const readDays = new Set(proved.map((r) => r.day));
  for (const [k, e] of entries) entries.set(k, { ...e, publishedLate: Boolean(e.date && e.publishedOn > e.date && readDays.has(e.date)) });
  let unbrokenThrough = null;
  for (const r of reads) { if (!readDays.has(r.day)) break; unbrokenThrough = r.day; }
  return {
    part: BOARD_PART,
    complete: false,
    from: reads[0].day,
    to: reads.at(-1).day,
    through: proved.at(-1)?.day ?? null,
    // Which days were read, as evidence of its own: an unread day stays unread whatever a later day's file shows.
    days: {
      read: proved.map((r) => r.day),
      unread: reads.filter((r) => !readDays.has(r.day)).map((r) => ({ day: r.day, reason: r.read ? invalid.get(r.day) : r.reason })),
      unbrokenThrough,
    },
    entries: [...entries.values()],
  };
}

/** The part for a reader that could not run at all: no configured source, no transport. Never a quiet read. */
export const boardFailedPart = (reason) => ({ part: BOARD_PART, failed: true, reason });

/**
 * Where one Board entry falls against a person's start of verified coverage (`coverageFrom`, a day), from the Board's own
 * entry date alone. A file carries a proceeding's whole history, so the date, never the day the file was read, says
 * when the event happened:
 *   - `before`: dated before the start; background, never news;
 *   - `start-day`: dated on the start day itself; the Board gives no time, so it cannot be put before or after the start;
 *   - `during`: dated after the start;
 *   - `late`: dated after the start, and missing from its own day's file when that file was read (`publishedLate`);
 *   - `undated`: the Board gave no date; newly available evidence that cannot be placed.
 */
export function boardTiming(entry, { coverageFrom }) {
  const date = entry?.date ?? null;
  if (!date) return "undated";
  if (date < coverageFrom) return "before";
  if (date === coverageFrom) return "start-day";
  return entry.publishedLate ? "late" : "during";
}

/**
 * A preloaded Board reader for a pass: the span's files are read once, for every filing, and `partFor(serial)` answers
 * from them with no request of its own. Only an empty span or invalid serial gives no part.
 */
export function boardReaderFor(files) {
  return { partFor: (serial) => (/^\d{8}$/.test(String(serial ?? "")) ? boardPartFromDays(String(serial), files) : null) };
}

/** The `us-board` part from one TSDR multi-status record, or null when it carries no `proceedings[]`. */
export function boardPartFromTsdr(serial, trademark) {
  const got = tsdrProceedingsOf(trademark);
  if (!got.ok) return null;
  const ev = boardEvidenceFor(serial, { ok: true, day: null, proceedings: got.proceedings });
  if (!ev.read) return null;
  return { part: BOARD_PART, complete: gapOf(ev) === null, through: null, entries: boardEntriesOf(serial, ev.proceedings) };
}

// ── WHICH DAYS USPTO HAS PUBLISHED ─────────────────────────────────────────────────────────────────────────────────
//
// The daily product is `TTABTDXF` on USPTO's Open Data Portal, one `tt<yymmdd>.zip` per data date, each "in accordance
// with the U.S. Trademark Trial and Appeal Board Version 1.0 Document Type Definition" (its product listing, read
// 2026-12-17). A day is read only from the file listed for it; a day the listing lacks is a missing day.
export const TTAB_DAILY_PRODUCT = "TTABTDXF";

/** Each listed data day's file, from a product listing's `fileDataBag`; documentation files are left out. */
export function dailyFilesOf(fileDataBag) {
  const out = new Map();
  for (const f of Array.isArray(fileDataBag) ? fileDataBag : []) {
    const m = /^tt(\d{2})(\d{2})(\d{2})\.zip$/.exec(String(f?.fileName ?? ""));
    const day = String(f?.fileDataFromDate ?? "").slice(0, 10);
    if (!m || f?.fileTypeText !== "Data" || day !== `20${m[1]}-${m[2]}-${m[3]}` || String(f?.fileDataToDate ?? "").slice(0, 10) !== day) continue;
    out.set(day, { day, name: f.fileName, url: f.fileDownloadURI ?? null, size: Number(f.fileSize) || null,
      released: String(f.fileLastModifiedDateTime ?? f.fileReleaseDate ?? "") || null });
  }
  return out;
}

/**
 * A `fetchDay` for readBoardDays from a listing and a getter: a day the listing lacks gets no reply (a missing day), and
 * a listed day's file is fetched through `getXml(file)`, which returns `{ httpStatus, body }` with the XML text.
 */
export function fetchDayFromListing(listed, getXml) {
  return async (day) => (listed.has(day) ? getXml(listed.get(day)) : null);
}

/** The largest daily XML read; the published weekday files inflate to a few MB (2026-12-17). Past it, no read. */
export const DAILY_XML_MAX_BYTES = 64 * 1024 * 1024;

/**
 * One saved daily archive's XML, as `{ httpStatus: 200, body }` for readBoardDays, or `{ transport: "archive" }` when
 * the archive is not one `tt<yymmdd>.xml` for the day asked, is over the size bound, or does not inflate. The XML is
 * only read as text: nothing in it is fetched, executed or resolved.
 */
export async function dailyXmlFromZip(path, day) {
  try {
    const entry = await soleXmlEntry(path);
    const want = `tt${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}.xml`;
    if (entry.name !== want || entry.size > DAILY_XML_MAX_BYTES) return { transport: "archive" };
    const chunks = [];
    let n = 0;
    for await (const c of await openEntry(path, entry)) {
      n += c.length;
      if (n > DAILY_XML_MAX_BYTES) return { transport: "archive" };
      chunks.push(c);
    }
    return { httpStatus: 200, body: Buffer.concat(chunks).toString("utf8") };
  } catch {
    return { transport: "archive" };
  }
}

/**
 * The Board source, with its transport injected. Unavailable: no file of either kind has yet been read live through
 * this reader and compared with the Board's own pages, and no address for the daily file is fixed here.
 */
export function usptoTtabWatchSource({ fetchDay } = {}) {
  return {
    id: "uspto-ttab",
    office: "US",
    available: false,
    unavailableReason: "unproved",
    async activity(serial, span, seen) {
      if (typeof fetchDay !== "function") return { refused: { kind: "unavailable-source", reason: "no-transport" } };
      if (!/^\d{8}$/.test(String(serial ?? ""))) return { refused: { kind: "invalid-number", reason: "not-a-serial" } };
      return compareBoardActivity(serial, await readBoardDays(span, { fetchDay }), seen);
    },
  };
}

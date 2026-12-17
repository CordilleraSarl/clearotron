// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE US OFFICE'S OWN RECORD OF ONE FILING, FOR A WATCH, FROM TSDR.
//
// What is known, said where the code is:
//
//   - THE ADDRESS AND THE HEADER ARE USPTO'S DOCUMENTED ONES, fixed here (the TSDR API key manager user guide,
//     September 2020, and the TSDR FAQ): `https://tsdrapi.uspto.gov/ts/cd/casestatus/sn{serial}/info.xml`, with the
//     key in `USPTO-API-KEY`. The key is the only setting, a TSDR key of its own from USPTO's API key manager, not
//     the Open Data Portal key the bulk download uses. So the key can go nowhere else: no setting names an address or
//     a header, the serial is eight digits, and a redirect is never followed.
//   - THE REPLY IS WIPO ST.96 (`TrademarkTransaction`), read live on 2026-12-16 with a TSDR key: one `Trademark` per
//     filing. The fields kept, each by its ST.96 element name: `ApplicationNumber/ApplicationNumberText` and
//     `IPOfficeCode`; `MarkVerbalElementText`; `MarkCurrentStatusCode`, `MarkCurrentStatusDate` and the office's own
//     wording, `MarkCurrentStatusExternalDescriptionText`; the Nice `ClassNumber`s of `GoodsServicesClassification`;
//     and each applicant's `EntityName` or `PersonFullName`. The filing's number is the `ApplicationNumber` outside
//     every `…Bag`, so an associated mark's, a priority's or any other listed filing's number is never the filing's.
//   - OWNERS: the names recorded at the latest stage of prosecution (`currentOwners`). Two live reads showed one owner
//     recorded once, and one owner recorded at three stages; an owner recorded after a stage is not yet seen, and
//     where one appears no owner is read rather than a former one.
//   - NO STATUS HISTORY. The reply's `MarkEvent`s are prosecution entries with their own codes, not status codes, so
//     none is taken for a status a filing held; the read says `latest-status-only`.
//   - THE PROSECUTION HISTORY AS ACTIVITY (activity.mjs), one part, `us-prosecution`: each `MarkEventBag/MarkEvent`,
//     by ST.96 V2.0's element names (WIPO's `MarkEvent` and `NationalMarkEvent` pages): the code `MarkEventCode`, the
//     wording `MarkEventDescriptionText`, the document `MarkEventDocumentIdentifier`, the category `MarkEventCategory`
//     and the date `MarkEventDate`. A reply without a `MarkEventBag` has no list: the part is missing, so it is not
//     read, never "no entries". `MarkEventEntryNumber` is not taken: whether it equals the grouped reply's entry number
//     is not shown, and two numberings for one list would make one history look new. Entries are matched by content.

import { tsdrBatch, statusWording } from "./uspto-tsdr-batch.mjs";
import { decodeXml, hasInvalidXmlReference } from "../../../providers/uspto-local/src/ingest.js";

const DEFAULT_TIMEOUT_MS = 20_000;

// A namespace-tolerant scan of ST.96 elements: any prefix, attributes allowed, never a longer name that starts the same.
const element = (name) => new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, "g");
const blocks = (xml, name) => [...String(xml ?? "").matchAll(element(name))].map((m) => ({ inner: m[1], open: m[0].slice(0, m[0].indexOf(">") + 1) }));
const inner = (xml, name) => blocks(xml, name)[0]?.inner ?? null;
const value = (xml, name) => {
  let v = inner(xml, name);
  if (v == null) return null;
  // Stripped until nothing changes, so a tag that a first pass reassembles cannot survive into the text.
  for (let prev = null; prev !== v;) { prev = v; v = v.replace(/<[^>]*>/g, ""); }
  const t = decodeXml(v).replace(/\s+/g, " ").trim();
  return t || null;
};
/** The namespace-tolerant scan, for the other TSDR replies a watch reads (sources/uspto-tsdr-documents.mjs). */
export { blocks as xmlBlocks, value as xmlValue };
const without = (xml, name) => String(xml ?? "").replace(element(name), "");
/** The element's own content with every `…Bag` inside it taken out: what belongs to it, not to what it lists. */
const ownLevel = (xml) => {
  let out = String(xml ?? "");
  for (const name of new Set([...out.matchAll(/<(?:[\w.-]+:)?(\w+Bag)(?=[\s>])/g)].map((m) => m[1]))) out = without(out, name);
  return out;
};

/**
 * The classes the office files under the Nice kind, each once, in the reply's order and as the office numbers them: a
 * collective membership mark's is USPTO's class 200, which the office's own page shows as its class.
 */
function niceClasses(tm) {
  const out = [];
  for (const { inner: c } of blocks(tm, "GoodsServicesClassification")) {
    if (value(c, "ClassificationKindCode") !== "Nice") continue;
    const n = Number(value(c, "ClassNumber"));
    if (Number.isInteger(n) && n >= 1 && !out.includes(n)) out.push(n);
  }
  return out;
}

// USPTO records an owner at each stage of prosecution, even where ownership did not change: as the original applicant,
// the owner at publication and the original registrant (owner types 10, 20 and 30; "The USPTO Trademark Case Files
// Dataset", USPTO, January 2013, p. 55). ST.96 names the stage in each applicant's `CommentText`.
const OWNER_STAGES = Object.freeze(["ORIGINAL APPLICANT", "OWNER AT PUBLICATION", "ORIGINAL REGISTRANT"]);

/**
 * The current owners: the names recorded at the latest stage, each once. An entry for any other role (an owner recorded
 * after a stage, which no live read has shown) leaves the current owner unknown, and no owner is read. A name is the
 * applicant's entity name, a person's full name, or the organisation name of the applicant's own contact. An applicant
 * at the latest stage with none of them leaves the owner unknown too: an earlier applicant is never offered in its place.
 */
function currentOwners(tm) {
  const people = blocks(inner(tm, "ApplicantBag") ?? "", "Applicant").map(({ inner: a }) => ({
    stage: OWNER_STAGES.indexOf(String(value(a, "CommentText") ?? "").toUpperCase()),
    // A company can be named in the contact's organisation name alone, in or outside `OrganizationName`.
    name: value(a, "EntityName") ?? value(a, "PersonFullName") ?? value(inner(inner(a, "Contact") ?? "", "Name") ?? "", "OrganizationStandardName"),
  }));
  if (people.some((p) => p.stage < 0)) return [];
  const latest = Math.max(-1, ...people.map((p) => p.stage));
  if (people.some((p) => p.stage === latest && !p.name)) return [];
  const names = [];
  for (const p of people) if (p.stage === latest && !names.some((n) => n.toUpperCase() === p.name.toUpperCase())) names.push(p.name);
  return names;
}

/** The filing's prosecution entries, as one activity part, or null when the reply carries no list of them. */
function prosecutionPart(tm) {
  const bag = blocks(tm, "MarkEventBag");
  if (!bag.length) return null;
  // Include self-closing entries in the count of dropped rows, without swallowing
  // the following entry. Unreadable text cannot establish an entry's identity.
  const list = bag[0].inner.replace(/<(?:[\w.-]+:)?MarkEvent(?:\s[^>]*)?\/>/g, "<MarkEvent></MarkEvent>");
  const rows = blocks(list, "MarkEvent");
  const entries = rows.map(({ inner: ev }) => {
    if (hasInvalidXmlReference(ev) || /<(?:[\w.-]+:)?MarkEvent(?=[\s/>])/.test(ev)) return null;
    const national = inner(ev, "NationalMarkEvent") ?? "";
    return {
      ref: null,
      code: value(national, "MarkEventCode"),
      type: value(ev, "MarkEventCategory"),
      text: value(national, "MarkEventDescriptionText"),
      date: value(without(ev, "NationalMarkEvent"), "MarkEventDate"),
      document: value(national, "MarkEventDocumentIdentifier"),
    };
  });
  const count = list.match(/<(?:[\w.-]+:)?MarkEvent(?=[\s/>])/g)?.length ?? 0;
  return { part: "us-prosecution", complete: bag.length === 1 && count === rows.length, entries };
}

/** The records a case-status reply holds, one per ST.96 `Trademark`. Null when it holds none. */
export function tsdrRecordsOf(text, { activity = true } = {}) {
  if (typeof text !== "string") return null;
  const marks = blocks(text, "Trademark");
  if (!marks.length) return null;
  return marks.map(({ inner: whole }) => {
    const tm = without(whole, "AssociatedMarkBag");
    // The filing's own number is the one outside every bag: an associated mark's, a priority's or any listed filing's
    // number sits inside one, so it is never taken for the filing's.
    const number = inner(ownLevel(whole), "ApplicationNumber");
    const serial = value(number, "ApplicationNumberText");
    const officeCode = value(number, "IPOfficeCode");
    const date = value(tm, "MarkCurrentStatusDate");
    // The wording as the grouped reply's reader reads it (statusWording). Wording with markup other than the office's
    // link is no reading at all: the status is left unread, never kept with the markup in it.
    const wordingRead = value(tm, "MarkCurrentStatusExternalDescriptionText");
    const wording = statusWording(wordingRead);
    const unreadable = wordingRead != null && wording == null;
    return {
      office: "US",
      applicationNumber: /^\d{8}$/.test(serial ?? "") && (officeCode === null || officeCode === "US") ? serial : null,
      kind: "application",
      mark: value(tm, "MarkVerbalElementText"),
      owners: currentOwners(tm),
      classes: niceClasses(tm),
      statusCode: unreadable ? null : value(tm, "MarkCurrentStatusCode"),
      statusText: wording,
      statusDate: /^\d{4}-\d{2}-\d{2}/.test(date ?? "") ? date.slice(0, 10) : null,
      history: null,
      ...(activity ? { activity: [prosecutionPart(tm)].filter(Boolean) } : {}),
    };
  });
}

/** Where a status is read, and how the key is sent, as USPTO documents them. Nothing configures either. */
export const TSDR_STATUS = Object.freeze({
  origin: "https://tsdrapi.uspto.gov",
  path: (serial) => `/ts/cd/casestatus/sn${serial}/info.xml`,
  keyHeader: "USPTO-API-KEY",
});

/** The US source. `cfg` is `{ key }`, the installation's TSDR key; without it the source refuses before any request. */
export function usptoTsdrWatchSource(cfg = {}, { send = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, batch = false, documentPartsOf, boardFor } = {}) {
  let requests = 0;   // every request sent, for the pass's count (limits.mjs)
  async function get(path, headers = {}) {
    if (!String(cfg.key ?? "").trim()) return { refused: { kind: "denied", reason: "no-credential" } };
    const url = new URL(path, TSDR_STATUS.origin);
    if (url.origin !== TSDR_STATUS.origin) return { refused: { kind: "unavailable-source", reason: "address" } };
    requests += 1;
    try {
      const resp = await send(url.href, {
        headers: { ...headers, [TSDR_STATUS.keyHeader]: String(cfg.key).trim() }, redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
      });
      return { httpStatus: resp.status, body: await resp.text(), parseError: null, retryAfter: resp.headers?.get?.("retry-after") ?? null };
    } catch (e) {
      return { transport: e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "network" };
    }
  }
  return {
    id: "uspto-tsdr",
    office: "US",
    available: true,
    unavailableReason: null,
    ...(batch === true ? { batch: tsdrBatch(get, { documentPartsOf, boardFor }) } : {}),
    async fetchOne(n) {
      const serial = String(n.number ?? "");
      if (!/^\d{8}$/.test(serial)) return { refused: { kind: "invalid-number", reason: "not-a-serial" } };
      return get(TSDR_STATUS.path(serial));
    },
    requestCount: () => requests,
    recordsOf: tsdrRecordsOf,
    // No `provesAbsence`: no answer of TSDR's for a missing filing has been seen, so a 404 from it proves nothing.
    // The list this source's read carries; the document list is read on its own and recorded through recordActivity.
    activityParts: ["us-prosecution"],
  };
}

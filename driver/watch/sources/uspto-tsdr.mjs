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
//     and each applicant's `EntityName` or `PersonFullName`. An associated mark's number is never the filing's.
//   - OWNERS: the applicants of the latest version (`Version/@sequenceNumber`). The live read had one applicant, so how
//     TSDR orders an owner recorded after filing is not yet seen.
//   - NO STATUS HISTORY. The reply's `MarkEvent`s are prosecution entries with their own codes, not status codes, so
//     none is taken for a status a filing held; the read says `latest-status-only`.

import { decodeXml } from "../../../providers/uspto-local/src/ingest.js";

const DEFAULT_TIMEOUT_MS = 20_000;

// A namespace-tolerant scan of ST.96 elements: any prefix, attributes allowed, never a longer name that starts the same.
const element = (name) => new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, "g");
const blocks = (xml, name) => [...String(xml ?? "").matchAll(element(name))].map((m) => ({ inner: m[1], open: m[0].slice(0, m[0].indexOf(">") + 1) }));
const inner = (xml, name) => blocks(xml, name)[0]?.inner ?? null;
const value = (xml, name) => {
  const v = inner(xml, name);
  const t = v == null ? "" : decodeXml(v.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
  return t || null;
};
const without = (xml, name) => String(xml ?? "").replace(element(name), "");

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

/** The applicants of the latest version, by name. */
function currentOwners(tm) {
  const people = blocks(inner(tm, "ApplicantBag") ?? "", "Applicant").map(({ inner: a }) => {
    const v = blocks(a, "Version")[0]?.open.match(/sequenceNumber="(\d+)"/);
    return { seq: v ? Number(v[1]) : null, name: value(a, "EntityName") ?? value(a, "PersonFullName") };
  }).filter((p) => p.name);
  const seqs = people.map((p) => p.seq).filter((n) => n !== null);
  const latest = seqs.length ? Math.max(...seqs) : null;
  return people.filter((p) => latest === null || p.seq === latest).map((p) => p.name);
}

/** The records a case-status reply holds, one per ST.96 `Trademark`. Null when it holds none. */
export function tsdrRecordsOf(text) {
  if (typeof text !== "string") return null;
  const marks = blocks(text, "Trademark");
  if (!marks.length) return null;
  return marks.map(({ inner: whole }) => {
    const tm = without(whole, "AssociatedMarkBag");
    const number = inner(tm, "ApplicationNumber");
    const serial = value(number, "ApplicationNumberText");
    const officeCode = value(number, "IPOfficeCode");
    const date = value(tm, "MarkCurrentStatusDate");
    return {
      office: "US",
      applicationNumber: /^\d{8}$/.test(serial ?? "") && (officeCode === null || officeCode === "US") ? serial : null,
      kind: "application",
      mark: value(tm, "MarkVerbalElementText"),
      owners: currentOwners(tm),
      classes: niceClasses(tm),
      statusCode: value(tm, "MarkCurrentStatusCode"),
      statusText: value(tm, "MarkCurrentStatusExternalDescriptionText"),
      statusDate: /^\d{4}-\d{2}-\d{2}/.test(date ?? "") ? date.slice(0, 10) : null,
      history: null,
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
export function usptoTsdrWatchSource(cfg = {}, { send = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return {
    id: "uspto-tsdr",
    office: "US",
    available: true,
    unavailableReason: null,
    async fetchOne(n) {
      if (!String(cfg.key ?? "").trim()) return { refused: { kind: "denied", reason: "no-credential" } };
      const serial = String(n.number ?? "");
      if (!/^\d{8}$/.test(serial)) return { refused: { kind: "invalid-number", reason: "not-a-serial" } };
      const url = new URL(TSDR_STATUS.path(serial), TSDR_STATUS.origin);
      if (url.origin !== TSDR_STATUS.origin) return { refused: { kind: "unavailable-source", reason: "address" } };
      try {
        const resp = await send(url.href, {
          headers: { [TSDR_STATUS.keyHeader]: String(cfg.key).trim() }, redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
        });
        return { httpStatus: resp.status, body: await resp.text(), parseError: null, retryAfter: resp.headers?.get?.("retry-after") ?? null };
      } catch (e) {
        return { transport: e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "network" };
      }
    },
    recordsOf: tsdrRecordsOf,
    // No `provesAbsence`: no answer of TSDR's for a missing filing has been seen, so a 404 from it proves nothing.
  };
}

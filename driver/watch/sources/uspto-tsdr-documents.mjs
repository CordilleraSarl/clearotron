// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE US OFFICE'S LIST OF DOCUMENTS IN A FILING, AS ACTIVITY. PURE: IT READS A REPLY AND SENDS NOTHING.
//
// TSDR's document metadata, `casedocs/bundle.xml?sn=…` (the TSDR API guide, September 2020, p. 5), answers several
// serials in one reply: a flat `DocumentList` of `Document` rows, each naming its own `SerialNumber`. Checked on two of
// the guide's own example numbers in one request on 2026-12-17: each row carried `SerialNumber`, `MailRoomDate` (a
// calendar day with a zone suffix), `ScanDateTime`, `TotalPageQuantity`, `UrlPathList/UrlPath` (one HTTPS link per
// page, on the office's domain), `DocumentTypeCode`, `DocumentTypeDescriptionText`, `CategoryTypeCode` and
// `CategoryTypeCodeDescriptionText`. Only structure and counts were kept from that check.
//
// What the reply does not say, and so this never assumes:
//   - A requested number with no rows is not read, never "no documents": the reply has no per-number marker.
//   - A document has no identifier. It is told apart by its type, its mail date, its scan time and its page count; its
//     first page link is kept to open it, and is not its identity until a later read shows the links stay the same.
//   - A row without a serial, with a shortened or a second serial, or naming a serial nobody asked for, says the reply
//     is not the one asked for: every list in it is incomplete. A row repeated whole, a link off the office's domain,
//     or a count of page links that differs from the row's own page count leaves that serial's list incomplete.
//
// Each requested serial's rows become one `us-documents` part (activity.mjs), recorded by the caller through
// `recordActivity`, apart from the status read: a failed status read never discards documents, and a status read never
// marks them unverified. A serial with no part here, or a document request that failed, is recorded as
// `{ source, part: "us-documents", failed: true }`. The mail date is the office's date; the
// scan time is kept in the entry's `stamp` and never shown as a date.

import { xmlBlocks, xmlValue } from "./uspto-tsdr.mjs";
import { decodeXml, hasInvalidXmlReference } from "../../../providers/uspto-local/src/ingest.js";

// Eight digits, as asked. A shorter one could be a cut-off serial landing on another filing: it is no serial.
const serialOf = (v) => (/^\d{8}$/.test(String(v ?? "").trim()) ? String(v).trim() : null);
const officeLink = (href) => {
  try {
    const u = new URL(href);
    return u.protocol === "https:" && (u.hostname === "uspto.gov" || u.hostname.endsWith(".uspto.gov")) ? u.href : null;
  } catch { return null; }
};

/**
 * Each requested serial's documents as one activity part. `numbers` are the serials asked for, in any form a serial
 * takes; returns a Map from the eight-digit serial to `{ part: "us-documents", complete, entries }`. A serial with no
 * row has no entry in the Map. A reply that is not a document list gives an empty Map: nothing read.
 */
export function documentPartsOf(xml, numbers) {
  const out = new Map();
  if (typeof xml !== "string") return out;
  const lists = xmlBlocks(xml, "DocumentList");
  if (lists.length !== 1) return out;
  const asked = new Set((numbers ?? []).map(serialOf).filter(Boolean));
  const rows = xmlBlocks(lists[0].inner, "Document").map(({ inner: d }) => d);
  let whole = true;
  const byNumber = new Map();
  const seenRows = new Set();
  for (const d of rows) {
    const named = xmlBlocks(d, "SerialNumber");
    const serial = named.length === 1 ? serialOf(xmlValue(d, "SerialNumber")) : null;
    if (!serial || !asked.has(serial)) { whole = false; continue; }
    if (!byNumber.has(serial)) byNumber.set(serial, { entries: [], complete: true });
    const part = byNumber.get(serial);
    if (hasInvalidXmlReference(d)) { part.complete = false; continue; }
    const list = xmlBlocks(d, "UrlPathList")[0]?.inner ?? "";
    const links = xmlBlocks(list, "UrlPath").map(({ inner }) => decodeXml(inner).trim());
    const first = links.length ? officeLink(links[0]) : null;
    const scanned = xmlValue(d, "ScanDateTime"), pages = xmlValue(d, "TotalPageQuantity");
    const entry = {
      ref: null,
      code: xmlValue(d, "DocumentTypeCode"),
      type: xmlValue(d, "CategoryTypeCodeDescriptionText") ?? xmlValue(d, "CategoryTypeCode"),
      text: xmlValue(d, "DocumentTypeDescriptionText"),
      // The calendar day the office gives; anything else is left as it came, so the entry is refused as malformed.
      date: ((m) => (m && /^\d{4}-\d{2}-\d{2}/.test(m) ? m.slice(0, 10) : m))(xmlValue(d, "MailRoomDate")),
      stamp: scanned || pages ? `${scanned ?? ""}|${pages ?? ""}` : null,
      // No label of our own: the link is the office's, and its words are the document's type.
      link: first ? { href: first } : null,
    };
    if (links.length && !first) part.complete = false;
    if (pages !== null && Number(pages) !== links.length) part.complete = false;
    // The same row twice is one document, and a list that repeats itself is not a whole list.
    const fingerprint = `${serial}\u0000${d.replace(/\s+/g, " ")}`;
    if (seenRows.has(fingerprint)) { part.complete = false; continue; }
    seenRows.add(fingerprint);
    part.entries.push(entry);
  }
  for (const [serial, p] of byNumber) out.set(serial, { part: "us-documents", complete: whole && p.complete, entries: p.entries });
  return out;
}

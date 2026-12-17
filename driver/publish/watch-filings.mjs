// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE FILINGS A REPORT CITES, KEPT BESIDE IT SO THE PORTAL CAN OFFER TO WATCH THEM (`watch-filings.json`).
//
// Built in the publish pass that draws the page, from the same saved records, and written best-effort beside the data
// file: the report, its data file and its download do not change because of it, and a list that cannot be written
// leaves the report as delivered. The portal draws **Filings in this report** from this list and from nothing else,
// because the run's working records do not stay with a delivered report.
//
// 1. ONE ROW PER CITED US OR EU FILING, in the report's order: each filing a finding shown in the report cites, by the
//    register address it is cited by (a clearance), or each filing a name's table shows (a Knockout, whose rows also
//    name the document that shows them). A filing from any other office gets no row.
// 2. COPIED FROM THE SAVED RECORD, NEVER RETYPED: the office, the application and registration numbers as the record
//    gives them, the mark, the owner, and the status the report states, read by the same helper the report uses.
//    Nothing is normalised here; the portal matches a row to a watch by the normalised number when it reads the list.
// 3. NO SAVED RECORDS, NO LIST: a pass that finds none writes nothing, and the caller removes an earlier list, so a list
//    never sits under a page that was not drawn from it.

import { officeRecordLink } from "./office-record-links.mjs";
import { REC, normalizeRecordUri } from "../registry-fidelity.mjs";
import { recordsForMark } from "../register-records.mjs";
import { shownFilings } from "./render-knockout.mjs";

export const WATCH_FILINGS_FILE = "watch-filings.json";
export const WATCH_FILINGS_VERSION = 1;
const WATCHED = new Set(["us", "eu"]);
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** One row from a saved record, or null when the record is missing or from an office no watch reads. */
export function filingRowOf(rec, uri = null, document = null) {
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return null;
  const office = officeRecordLink(rec, uri ?? "")?.office;
  if (!WATCHED.has(office)) return null;
  return {
    uri: text(uri), office: office.toUpperCase(),
    applicationNumber: text(rec.applicationNumber), registrationNumber: text(rec.registrationNumber),
    mark: text(rec.markText ?? rec.mark), owner: text(rec.owner), status: text(REC.statusStr(rec)),
    document,
  };
}

/** A clearance's list: the filings its shown findings cite, by address, each once. Null without saved records. */
export function clearanceWatchFilings({ findings, recordsByUri, issued = null, issuedAt = null }) {
  if (!(recordsByUri instanceof Map) || recordsByUri.size === 0) return null;
  const rows = [];
  const seen = new Set();
  for (const f of Array.isArray(findings) ? findings : []) {
    for (const r of f?.owner?.registrations ?? []) {
      // Looked up as the report binds a citation to its record (registry-fidelity.mjs), and kept as the report cites it.
      const cited = String(r?.uri ?? "").trim();
      const key = cited.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const row = filingRowOf(recordsByUri.get(key), cited, null);
      if (row) rows.push(row);
    }
  }
  return { version: WATCH_FILINGS_VERSION, issued, issuedAt, rows };
}

/**
 * A Knockout's list: each name's shown filings, as its table ranks them, with the document that shows them. `names`
 * pairs each mark row with its document's slug (null for a run with one document). Null without saved records.
 */
export function knockoutWatchFilings({ names, registerRecords, filingRecords, issued = null, issuedAt = null }) {
  if (!(filingRecords instanceof Map) || filingRecords.size === 0 || !registerRecords || registerRecords.unavailable) return null;
  const rows = [];
  for (const { mark, slug } of Array.isArray(names) ? names : []) {
    const entry = recordsForMark(registerRecords, mark?.name);
    if (!entry || !(entry.records ?? []).length) continue;
    const seen = new Set();
    for (const r of shownFilings(entry, mark)) {
      const key = normalizeRecordUri(r?.recordId);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const row = filingRowOf(filingRecords.get(key), String(r.recordId).trim(), slug ?? null);
      if (row) rows.push(row);
    }
  }
  return { version: WATCH_FILINGS_VERSION, issued, issuedAt, rows };
}

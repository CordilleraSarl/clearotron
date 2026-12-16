// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE US OFFICE'S OWN RECORD OF ONE FILING, FOR A WATCH, FROM TSDR. UNPROVED.
//
// What is known and what is not, said where the code is:
//
//   - The record is read in the vocabulary of USPTO's case-file DTD (serial-number, registration-number,
//     case-file-header with status-code and status-date, mark-identification, case-file-owners, classifications),
//     through the same parser the local register index uses (providers/uspto-local/src/ingest.js), whose header
//     cites the DTD. Every field this source keeps is one that DTD names.
//   - THE ADDRESS AND THE HEADER ARE USPTO'S DOCUMENTED ONES, fixed here (the TSDR API key manager user guide,
//     September 2020, and the TSDR FAQ): `https://tsdrapi.uspto.gov/ts/cd/casestatus/sn{serial}/info.xml`, with the
//     key in `USPTO-API-KEY`. The key is the only setting, a TSDR key of its own from USPTO's API key manager, not
//     the Open Data Portal key the bulk download uses. So the key can go nowhere else: no setting names an address or
//     a header, the serial is eight digits, and a redirect is never followed.
//   - NOT CONFIRMED: that a reply arrives in the case-file vocabulary. The first live read confirms it or changes this
//     one file; until then the reply is read by `tsdrRecordsOf` alone.
//   - The case-file vocabulary carries the status code and its date but no wording, so a read from it carries
//     `status-wording-missing` until the live read shows where TSDR gives the office's own wording. No wording is
//     derived from the code.
//   - No status history is read yet. The case file lists its events, but which of them are status changes is part
//     of what the live read settles.
//
// The source stays unavailable to watches (sources.mjs) until that proof.

import { parseCaseFile } from "../../../providers/uspto-local/src/ingest.js";

const DEFAULT_TIMEOUT_MS = 20_000;

/** The records a case-status reply holds, in the case-file vocabulary. Null when it holds no case file. */
export function tsdrRecordsOf(text) {
  if (typeof text !== "string") return null;
  const files = text.match(/<case-file>[\s\S]*?<\/case-file>/g);
  if (!files) return null;
  return files.map((xml) => {
    const r = parseCaseFile(xml);
    if (!r) return { office: "US", applicationNumber: null, kind: "application", statusCode: null, statusText: null, statusDate: null };
    return {
      office: "US",
      applicationNumber: /^\d{8}$/.test(r.serial) ? r.serial : null,
      kind: "application",
      mark: r.text || null,
      owners: r.owner ? [r.owner] : [],
      classes: (r.classes ?? []).map((c) => Number(c)).filter((c) => Number.isInteger(c) && c >= 1 && c <= 45),
      statusCode: r.status ? String(r.status).trim() : null,
      statusText: null,
      statusDate: r.status_date ?? null,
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
  let requests = 0;   // every request sent, for the pass's count (limits.mjs)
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
      requests += 1;
      try {
        const resp = await send(url.href, {
          headers: { [TSDR_STATUS.keyHeader]: String(cfg.key).trim() }, redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
        });
        return { httpStatus: resp.status, body: await resp.text(), parseError: null, retryAfter: resp.headers?.get?.("retry-after") ?? null };
      } catch (e) {
        return { transport: e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "network" };
      }
    },
    requestCount: () => requests,
    recordsOf: tsdrRecordsOf,
    // No `provesAbsence`: no answer of TSDR's for a missing filing has been seen, so a 404 from it proves nothing.
  };
}

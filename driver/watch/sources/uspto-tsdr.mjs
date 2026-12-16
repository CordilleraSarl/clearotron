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
//   - NOT CONFIRMED: that a TSDR case-status reply arrives in that vocabulary, the address it is fetched from, and
//     how the key is sent. None of the three is on a page reachable without a key, so none is assumed here: the
//     address template and the key's header come from settings, and the reply is read by `tsdrRecordsOf` alone.
//     The first live read confirms all three or changes this one file.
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

/**
 * The US source. `cfg` is `{ caseUrl, keyHeader, key }`: `caseUrl` holds `{serial}` where the serial goes. With any
 * of the three missing the source refuses rather than guessing an address or a header.
 */
export function usptoTsdrWatchSource(cfg = {}, { send = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return {
    id: "uspto-tsdr",
    office: "US",
    available: true,
    unavailableReason: null,
    async fetchOne(n) {
      const template = String(cfg.caseUrl ?? "");
      if (!template.startsWith("https://") || !template.includes("{serial}")) return { refused: { kind: "unavailable-source", reason: "address-unset" } };
      if (!cfg.keyHeader || !cfg.key) return { refused: { kind: "denied", reason: "no-credential" } };
      try {
        const resp = await send(template.replace("{serial}", encodeURIComponent(n.number)), {
          headers: { [cfg.keyHeader]: cfg.key }, signal: AbortSignal.timeout(timeoutMs),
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

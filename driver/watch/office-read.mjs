// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE OFFICE READ OF ONE FILING, OR A NAMED REASON IT IS NOT ONE.
//
// Every watch notice rests on this read. A plausible answer for the wrong filing, or a vague status, would corrupt
// every later comparison and fail silently: the person hears nothing and believes nothing happened. So a read is
// either the filing that was asked for, matched by office, number and kind, with the office's own status, or it is
// a refusal that says which of these it was:
//
//   invalid-number      the number cannot key a watch at that office (application-number.mjs says why)
//   unsupported-office  no source reads that office
//   unavailable-source  the office's source is not proved yet, or points at a test environment
//   absent              the office has no such filing, as the source's own not-found answer shows; a 404 that does
//                       not show it (a gateway's, or an address that moved) is `incomplete`, never absent
//   ambiguous           the reply holds more than one differing record for the filing
//   mismatch            the reply holds records, none of them the filing asked for
//   incomplete          the reply could not be read, or the record lacks its identity or its status
//   denied              the source refused the credential
//   temporary           a timeout, a throttle or a server error: try again later
//
// A record is never chosen by its mark or its owner. A missing status date stays unknown: the time of the read is
// never put in its place. No model, search job or other source takes part in a read, and a refusal never moves the
// read to another source.

import { normaliseApplicationNumber, filingKey } from "./application-number.mjs";
import { officeRecordLink } from "../publish/office-record-links.mjs";
import { activityOf } from "./activity.mjs";

export const READ_REFUSALS = Object.freeze([
  "invalid-number", "unsupported-office", "unavailable-source", "absent", "ambiguous", "mismatch", "incomplete", "denied", "temporary",
]);

const refusal = (kind, detail = {}) => ({ ok: false, kind, ...detail });

/**
 * What a source's HTTP answer means before its body is read. `reply` is a source's raw answer:
 * `{ transport: "timeout" | "network" }` when nothing came back, else `{ httpStatus, body, parseError, retryAfter }`.
 * `provesAbsence(reply)` is the source's own test that a 404 is its office saying the filing does not exist; without
 * it a 404 proves nothing about the filing. Returns a refusal, or null when the body should be read.
 */
export function classifyReply(reply, { provesAbsence = null } = {}) {
  if (!reply || reply.transport) return refusal("temporary", { cause: reply?.transport ?? "network" });
  const s = Number(reply.httpStatus);
  if (s === 401 || s === 403) return refusal("denied", { httpStatus: s });
  if (s === 404) return provesAbsence?.(reply) ? refusal("absent", { httpStatus: s }) : refusal("incomplete", { cause: "unconfirmed-not-found", httpStatus: s });
  if (s === 429) return refusal("temporary", { cause: "throttled", httpStatus: s, retryAfter: reply.retryAfter ?? null });
  if (s >= 500 && s <= 599) return refusal("temporary", { cause: "server", httpStatus: s });
  if (!(s >= 200 && s <= 299)) return refusal("incomplete", { cause: "unexpected-status", httpStatus: s });
  if (reply.parseError) return refusal("incomplete", { cause: "unreadable-body", httpStatus: s });
  return null;
}

/**
 * The office's own status wording in sentence case. A source's short status name (REGISTERED, APPLICATION_PUBLISHED)
 * reads "Registered", "Application published". Wording that already has lower-case letters is the office's sentence
 * and is kept, its first letter capitalised. Nothing is made up: no wording in, no wording out.
 */
export function sentenceCase(wording) {
  const w = String(wording ?? "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!w) return null;
  const s = /[a-z]/.test(w) ? w : w.toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}

/** Two records the same reply holds for one filing say the same thing. */
const sameRecord = (a, b) => a.statusCode === b.statusCode && a.statusText === b.statusText && a.statusDate === b.statusDate;

/**
 * Each requested filing's record from one reply, matched by identity and never by position. `requests` are
 * normalised numbers ({ office, number, kind }); `records` are a source's mapped records. A record no request asked
 * for is ignored. A reply with records but none for a request is a mismatch for it, and none at all is absence.
 * Two copies of the same record are one; two that differ are ambiguous.
 */
export function matchReply(requests, records) {
  const rows = Array.isArray(records) ? records.filter((r) => r && typeof r === "object") : [];
  // A record without its number could be any filing, the one asked for included: it makes a miss incomplete.
  const anonymous = rows.some((r) => !r.applicationNumber);
  const out = new Map();
  for (const q of requests) {
    const hits = rows.filter((r) => r.office === q.office && r.applicationNumber === q.number && r.kind === q.kind);
    const key = filingKey(q);
    if (hits.length === 0) out.set(key, anonymous ? refusal("incomplete", { cause: "no-identity" }) : refusal(rows.length ? "mismatch" : "absent"));
    else if (hits.some((h) => !sameRecord(h, hits[0]))) out.set(key, refusal("ambiguous", { records: hits.length }));
    else out.set(key, { ok: true, record: hits[0] });
  }
  return out;
}

/**
 * The read itself. `source` is one office's source (sources.mjs); `now` gives the time of a successful read.
 * Returns `{ ok: true, ... }` with the fields a watch stores, or a refusal from READ_REFUSALS.
 */
export async function readFiling({ office, number }, { source, now = () => new Date() } = {}) {
  const n = normaliseApplicationNumber(office, number);
  if (!n.ok) return refusal(n.reason === "unsupported-office" ? "unsupported-office" : "invalid-number", { reason: n.reason, expected: n.expected });
  if (!source || source.office !== n.office) return refusal("unsupported-office");
  if (!source.available) return refusal("unavailable-source", { source: source.id, reason: source.unavailableReason });

  let reply;
  try { reply = await source.fetchOne(n); } catch { reply = { transport: "network" }; }
  if (reply?.refused) return refusal(reply.refused.kind, { source: source.id, reason: reply.refused.reason });
  try {
    const failed = classifyReply(reply, { provesAbsence: source.provesAbsence ?? null });
    if (failed) return { ...failed, source: source.id };
    const records = source.recordsOf(reply.body);
    if (!records) return refusal("incomplete", { source: source.id, cause: "not-a-record" });
    const m = matchReply([n], records).get(filingKey(n));
    if (!m.ok) return { ...m, source: source.id };
    return readOf(n, m.record, source, now());
  } catch {
    // Refuse this filing alone. A parser error can quote the office's reply.
    return refusal("incomplete", { source: source.id, cause: "unreadable-body" });
  }
}

/** A matched record as the read a watch keeps. A record without a status is no read at all. */
export function readOf(n, r, source, at) {
  if (!r.statusCode && !r.statusText) return refusal("incomplete", { source: source.id, cause: "no-status" });
  const history = Array.isArray(r.history) ? r.history : null;
  const limitations = [];
  if (!history) limitations.push("latest-status-only");
  if (!r.statusDate) limitations.push("status-date-unknown");
  if (!r.statusText) limitations.push("status-wording-missing");
  const link = officeRecordLink({ office: n.office.toLowerCase(), applicationNumber: n.number });
  return {
    ok: true,
    office: n.office,
    applicationNumber: n.number,
    kind: n.kind,
    mark: r.mark ?? null,
    owners: Array.isArray(r.owners) ? r.owners : [],
    classes: Array.isArray(r.classes) ? r.classes : [],
    status: { text: sentenceCase(r.statusText), code: r.statusCode ?? null, date: r.statusDate ?? null },
    // What a later read is compared on: the office's code or named status, never its wording alone.
    statusKey: r.statusCode ?? String(r.statusText).trim().toUpperCase(),
    source: source.id,
    readAt: at.toISOString(),
    officeRecord: link?.href ? { label: link.label, href: link.href } : null,
    history,
    limitations,
    // The office's dated entries, one part per list (activity.mjs), and the parts this source supplies: a part it
    // supplies and this read lacks is unverified, never "nothing new". Never status history.
    activity: activityOf(r),
    // A record read as if activity were off (its lists withheld until the filing is marked to start afresh) names none.
    activityExpected: !r.activityOff && Array.isArray(source.activityParts) ? [...source.activityParts] : [],
    ...(r.activityOff ? { activityWithheld: true } : {}),
    ...(r.detailsReadAt ? { detailsReadAt: r.detailsReadAt } : {}),
  };
}

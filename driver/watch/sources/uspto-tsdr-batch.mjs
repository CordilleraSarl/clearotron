// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Scheduled TSDR reads only. A successful response may omit a filing, even without listing it in missedElements.
// Match only the status's serial number. Other numbers in the same record can belong to related filings.

import { classifyReply, readOf } from "../office-read.mjs";

const source = { id: "uspto-tsdr", activityParts: ["us-prosecution"] };
// Group sizes exercised with TSDR. Neither is an office limit.
const size = 5;
const documentSize = 2;
const refuse = (kind, cause) => ({ ok: false, source: source.id, kind, cause });
// Also recognise an eight-digit string for detecting a conflict, but require the observed numeric
// serial for accepting a status. A malformed second copy can never make a first copy authoritative.
const serial = (n) => Number.isSafeInteger(n) && n > 0 && n < 100_000_000
  ? String(n).padStart(8, "0") : typeof n === "string" && /^\d{8}$/.test(n) ? n : null;

function officeDay(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(date) || !Number.isFinite(Date.parse(date))) return null;
  const day = date.slice(0, 10);
  return new Date(day).toISOString().slice(0, 10) === day ? day : null;
}

/**
 * The office's status wording as text, read alike from both TSDR replies, or null when it is missing or holds markup
 * that is not the office's link. The office writes some wordings with a link in them, `<a …>words</a>`: each link
 * becomes its own words, and its address and attributes are dropped, so no markup is kept, shown or followed. Any
 * other `<` or `>`, a link inside a link, or a link with nothing to read leaves the wording unreadable.
 */
export function statusWording(raw) {
  if (typeof raw !== "string") return null;
  // A link with no words of its own is left as markup, so the wording is refused below.
  const linked = raw.replace(/<a(?:\s[^<>]*)?>([^<>]*)<\/a\s*>/gi, (link, words) => (words.trim() ? words : link));
  if (/[<>]/.test(linked)) return null;
  const text = linked.replace(/\s+/g, " ").trim();
  return text || null;
}

function mappedStatus(row) {
  const { status } = row;
  const { status: code, statusDate: date, extStatusDesc: text } = status;
  if (row.emptyStatus || status.empty || !Number.isSafeInteger(status.serialNumber)) return null;
  const wording = statusWording(text);
  if (!Number.isInteger(code) || !/^\d{3}$/.test(String(code)) || !wording) return null;
  const statusDate = officeDay(date);
  return statusDate ? { statusCode: String(code), statusDate, statusText: wording } : null;
}

const words = (s) => typeof s === "string" && s.trim() ? s.trim().replace(/\s+/g, " ") : null;
const reference = (n) => Number.isSafeInteger(n) && n > 0 ? String(n) : null;

// Event dates belong to the office. A proceeding reference alone proves no Board action or deadline.
// A missing list is unverified. A partial list keeps the entries we could read for this filing.
function prosecution(rows, read, partial) {
  if (!Array.isArray(rows)) return null;
  const part = { part: "us-prosecution", complete: !partial, through: null, entries: [] };
  const seen = new Set(), repeated = new Set();
  for (const r of rows) {
    const code = words(r?.entryCode), text = words(r?.entryDesc), date = officeDay(r?.entryDate);
    if ((!code && !text && !date) || (r.serialNumber != null && serial(r.serialNumber) !== read.applicationNumber)) {
      part.complete = false;
      continue;
    }
    const ref = reference(r.entryNumber), proceeding = reference(r.proceedingNum);
    if ((r.entryDate != null && !date) || (r.entryNumber != null && !ref) || (r.proceedingNum && !proceeding)) {
      part.complete = false;
      continue;
    }
    if (ref && seen.has(ref)) { part.complete = false; repeated.add(ref); continue; }
    if (ref) seen.add(ref);
    part.entries.push({ ref, code, type: words(r.entryType), text, date, dates: [], proceeding, document: null,
      board: null, link: read.officeRecord });
  }
  // There is no reliable way to choose between two entries claiming the same number in one reply.
  if (repeated.size) part.entries = part.entries.filter((e) => !repeated.has(e.ref));
  return [part];
}

function reconcile(requests, body, at) {
  const out = new Map();
  let json;
  try { json = JSON.parse(body); } catch { return out; }
  if (!Array.isArray(json?.transactionList) || !Array.isArray(json.missedElements ?? [])) return out;
  const missed = new Set();
  for (const id of json.missedElements ?? []) {
    const number = serial(id);
    if (!number) return out;
    missed.add(number);
  }
  const matches = new Map(requests.map(({ number }) => [number, []]));
  let count = 0;
  for (const t of json.transactionList) {
    if (!Array.isArray(t?.trademarks)) return out;
    count += t.trademarks.length;
    for (const row of t.trademarks) matches.get(serial(row?.status?.serialNumber))?.push(row);
  }
  const partial = json.oversized || (json.size != null && json.size !== count);
  for (const request of requests) {
    const { number } = request;
    const hits = matches.get(number);
    if (!hits.length) {
      out.set(number, refuse("incomplete", missed.has(number) ? "missed" : "missing-record"));
    } else if (missed.has(number) || hits.length > 1) {
      out.set(number, refuse("ambiguous", missed.has(number) ? "also-missed" : "multiple-records"));
    } else {
      const row = hits[0];
      const record = mappedStatus(row);
      if (!record) { out.set(number, refuse("incomplete", "invalid-status")); continue; }
      // The batch fields do not establish which owner is current, or all the Nice classes.
      const read = readOf(request, record, source, at);
      out.set(number, { ...read, keepDetails: true, activity: prosecution(row.prosecutionHistory, read, partial) });
    }
  }
  return out;
}

/** The injected transport shares the single reader's address, credential handling, timeout, and count. */
export function tsdrBatch(get, { documentPartsOf, boardFor } = {}) {
  async function read(requests, now = () => new Date()) {
    const valid = requests.filter((q) => q.office === "US" && q.kind === "application" && typeof q.number === "string" && /^\d{8}$/.test(q.number));
    const out = new Map(requests.map(({ number }) => [number, refuse("invalid-number", "not-a-serial")]));
    if (!valid.length) return out;
    if (valid.length > size) throw new RangeError("TSDR status group exceeds the configured size");
    const ids = valid.map((q) => q.number).join(",");
    const reply = await get(`/ts/cd/caseMultiStatus/sn?ids=${ids}`, { Accept: "application/json" });
    const error = reply.refused ?? classifyReply(reply);
    const results = error ? null : reconcile(valid, reply.body, now());
    for (const { number } of valid) {
      out.set(number, error ? { ...error, ok: false, source: source.id } : results.get(number) ?? refuse("incomplete", "unreadable-body"));
    }
    return out;
  }

  // Board data comes from the daily index and uses a separate allowance from the status and document service.
  async function readBoard(number, now) {
    if (!boardFor || typeof number !== "string" || !/^\d{8}$/.test(number)) return null;
    let part;
    try { part = await boardFor(number); } catch { /* no verified Board evidence */ }
    // Status checks run more often than the daily files change. No day due leaves prior coverage untouched.
    if (part?.part === "us-board" && part.skipped === true && !part.failed) return null;
    return { source: "uspto-ttab", at: now(), ...(part ?? { part: "us-board", failed: true }) };
  }

  // Documents are a separate request. A missing status cannot hide a valid document for the same filing.
  async function readActivity(numbers, { beforeRequest, onReply, now }) {
    const results = new Map(numbers.map((n) => [n, []]));
    const valid = numbers.filter((n) => typeof n === "string" && /^\d{8}$/.test(n));
    if (documentPartsOf) {
      for (let i = 0; i < valid.length; i += documentSize) {
        const ids = valid.slice(i, i + documentSize);
        let parts;
        if (await beforeRequest()) {
          const reply = await get(`/ts/cd/casedocs/bundle.xml?sn=${ids.join(",")}`);
          const error = reply.refused ?? classifyReply(reply);
          if (error) onReply(error);
          else {
            try { parts = documentPartsOf(reply.body, ids); } catch { /* unreadable metadata */ }
          }
        }
        const at = now();
        for (const n of ids) {
          const part = parts?.get(n);
          results.get(n).push({ source: source.id, at, ...(part ?? { part: "us-documents", failed: true }) });
        }
      }
    }
    if (boardFor) {
      for (const n of valid) {
        const part = await readBoard(n, now);
        if (part) results.get(n).push(part);
      }
    }
    return results;
  }
  // Fill both request sizes before flushing so a portfolio of ten needs two status and five document requests.
  return { size, window: documentPartsOf ? size * documentSize : size, read, readActivity, readBoard };
}

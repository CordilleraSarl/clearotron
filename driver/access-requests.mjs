// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WAITING LIST: requests for access, the answer each one gets, and which notices about it have gone out.
//
// One record per email address, private state in the workspace and never in the served pool:
//
//   <workspace>/access-requests/<id>.json            one person's request, its answer and its notices
//   <workspace>/access-requests/summaries/<day>.json the daily summary's notice for one calendar day
//
// Two processes write here: the public request endpoint adds requests, and the operations door records answers
// and notices. Every change is a read-modify-write under the record's lock, and every file is replaced whole by a
// rename, so neither loses the other's change and a reader never sees half a record.
//
// The id is derived from the address, so a second request from the same person lands on the same record and
// joins it. It never reopens an answer: the first answer settles a request for good.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { save, withLockSync } from "./watch/store.mjs";

export const ACCESS_REQUESTS_DIR = "access-requests";
export const requestsDir = (root) => join(root, ACCESS_REQUESTS_DIR);
export const summariesDir = (root) => join(requestsDir(root), "summaries");

/** The calendar the daily summary counts in. */
export const SUMMARY_TIME_ZONE = "Europe/Zurich";

/** A claim nobody confirms within this long is treated as possibly sent, and is never offered again. */
export const CLAIM_HOLD_MS = 60 * 60 * 1000;

/** Later requests kept in full on a record; beyond this only the count grows. */
export const LATER_REQUESTS_KEPT = 20;

// The fields a request carries, each with its longest accepted length. `multiline` keeps line breaks; every other
// field is one line, with runs of white space folded to a single space.
export const REQUEST_FIELDS = Object.freeze({
  name: { max: 120 },
  email: { max: 254 },
  firm: { max: 160 },
  role: { max: 120 },
  country: { max: 80 },
  wantsToSearch: { max: 1000, multiline: true },
});

export const DECISIONS = Object.freeze(["yes", "no"]);
export const NOTICES = Object.freeze(["request", "answered", "welcome"]);
export const OUTCOMES = Object.freeze(["sent", "failed", "uncertain"]);

/** A request the list does not take, with the one field or rule it failed: the caller maps `problem` to its words. */
export class RequestRefused extends Error {
  constructor(problem) { super(`access request refused: ${problem}`); this.name = "RequestRefused"; this.problem = problem; }
}

/** A record that exists and cannot be read: a failure to look, never "no request". */
export class RecordUnreadable extends Error {
  constructor(file, cause) { super(`an access request record could not be read: ${file}`); this.name = "RecordUnreadable"; this.file = file; this.cause = cause; }
}

/** The record's lock stayed taken; nothing was written. */
export class RecordBusy extends Error {
  constructor() { super("the access request record is busy; nothing was written"); this.name = "RecordBusy"; }
}

export const normaliseEmail = (s) => String(s ?? "").trim().toLowerCase();
export const requestIdOf = (email) => `ar-${createHash("sha256").update(`access-request\0${normaliseEmail(email)}`).digest("hex").slice(0, 16)}`;
const ID_RE = /^ar-[0-9a-f]{16}$/;
const recordFile = (root, id) => join(requestsDir(root), `${id}.json`);

// One address, plainly: something before and after a single @, a dot in the domain, and nothing a mail header or
// a URL would read as a separator.
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g;

function cleanText(value, { multiline = false } = {}) {
  if (typeof value !== "string") return "";
  let s = value.normalize("NFC").replace(/\r\n?/g, "\n").replace(CONTROL_RE, "");
  s = multiline
    ? s.split("\n").map((l) => l.replace(/[\t ]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim()
    : s.replace(/\s+/g, " ").trim();
  return s;
}

/**
 * The fields of a request, cleaned and checked. Every field is required. Throws RequestRefused naming the first
 * field that fails, or `terms` when the trial terms were not accepted. Anything else the caller sent is dropped.
 */
export function validateRequest(input = {}) {
  const out = {};
  for (const [field, { max, multiline }] of Object.entries(REQUEST_FIELDS)) {
    const value = cleanText(input[field], { multiline });
    if (!value || value.length > max) throw new RequestRefused(field);
    out[field] = value;
  }
  out.email = normaliseEmail(out.email);
  if (!EMAIL_RE.test(out.email)) throw new RequestRefused("email");
  if (input.termsAccepted !== true) throw new RequestRefused("terms");
  return out;
}

/** The record for `id`: null when there is none, RecordUnreadable when there is one that cannot be read. */
export function loadRequest(root, id) {
  if (!ID_RE.test(String(id ?? ""))) return null;
  const file = recordFile(root, id);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (e) { throw new RecordUnreadable(file, e); }
}

function locked(file, fn) {
  const result = withLockSync(file, fn);
  if (result && result.busy === true && Object.keys(result).length === 1) throw new RecordBusy();
  return result;
}

/**
 * Add one request to the list. A first request makes the record; a later one from the same address joins it and
 * changes nothing else. Returns `{ id, joined }`; the caller tells the requester the same thing either way.
 */
export function addRequest(root, input, { termsVersion, now = new Date() } = {}) {
  if (typeof termsVersion !== "string" || !termsVersion.trim()) throw new Error("addRequest: termsVersion is required");
  const fields = validateRequest(input);
  const at = now.toISOString();
  const id = requestIdOf(fields.email);
  const file = recordFile(root, id);
  const terms = { version: termsVersion.trim(), acceptedAt: at };
  return locked(file, () => {
    const prior = loadRequest(root, id);
    if (!prior) {
      save(file, { id, ...fields, terms, receivedAt: at, laterRequests: [], laterCount: 0,
        invitedBy: null, answer: null, enrolment: null, notices: {} });
      return { id, joined: false };
    }
    const { email: _same, ...rest } = fields;
    const later = [...(prior.laterRequests ?? []), { at, ...rest, terms }].slice(-LATER_REQUESTS_KEPT);
    save(file, { ...prior, laterRequests: later, laterCount: (prior.laterCount ?? 0) + 1 });
    return { id, joined: true };
  });
}

/**
 * Change one record under its lock: `change` gets the record as it is now and returns the record to write, or the same
 * object for no change. Returns what was written, or the record unchanged. For the enrolment that follows a yes.
 */
export function updateRequest(root, id, change, tool = "update") {
  const file = recordFile(root, String(id ?? ""));
  mustLoad(root, id, tool);
  return locked(file, () => {
    const record = mustLoad(root, id, tool);
    const next = change(record);
    if (!next || next === record) return record;
    save(file, next);
    return next;
  });
}

const stateOf = (record) => (record.answer ? "answered" : "waiting");

/** Every record, oldest first, with the files that could not be read named rather than skipped. */
export function readAllRequests(root) {
  let names;
  try { names = readdirSync(requestsDir(root)); }
  catch (e) { if (e.code === "ENOENT") return { records: [], unreadable: [] }; throw e; }
  const records = [];
  const unreadable = [];
  for (const name of names.filter((n) => /^ar-[0-9a-f]{16}\.json$/.test(n)).sort()) {
    try { const r = loadRequest(root, name.slice(0, -5)); if (r) records.push(r); }
    catch (e) { if (e instanceof RecordUnreadable) unreadable.push(name); else throw e; }
  }
  records.sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)) || a.id.localeCompare(b.id));
  return { records, unreadable };
}

// A claim still within its hold, or a closed notice, is not offered again; a failed send was removed and is.
function noticeEntry(record, notice, by) {
  const n = record.notices?.[notice];
  if (!n) return null;
  return notice === "welcome" ? n : (n[by] ?? null);
}

function effectiveState(entry, now) {
  if (!entry || entry.state === "reopened") return null;
  if (entry.state === "claimed" && now.getTime() - Date.parse(entry.at) > CLAIM_HOLD_MS) return "uncertain";
  return entry.state;
}

/** Why `notice` is not owed to `by` on this record, or null when it is owed. */
function notOwed(record, notice, by) {
  if (notice === "request") return record.answer ? "already answered" : null;
  if (notice === "answered") {
    if (!record.answer) return "not answered yet";
    return record.answer.by === by ? "you gave the answer" : null;
  }
  if (notice === "welcome") return record.enrolment?.state === "done" && record.welcome ? null : "not enrolled yet";
  return "no such notice";
}

/** The notices this caller may claim on this record now. */
export function owedTo(record, by, now = new Date()) {
  return NOTICES.filter((notice) => !notOwed(record, notice, by) && effectiveState(noticeEntry(record, notice, by), now) == null);
}

/**
 * The list as one caller sees it. `state` is waiting (the default), answered or all. Each record carries
 * `owedToYou`: the notices this caller may claim on it now.
 */
export function listRequests(root, { state = "waiting", by, now = new Date() } = {}) {
  if (!["waiting", "answered", "all"].includes(state)) throw new Error("list_access_requests: state is waiting, answered or all");
  const { records, unreadable } = readAllRequests(root);
  const requests = records.filter((r) => state === "all" || stateOf(r) === state)
    .map((r) => ({ ...r, owedToYou: owedTo(r, by, now) }));
  return { asOf: now.toISOString(), requests, ...(unreadable.length ? { unreadable } : {}) };
}

function mustLoad(root, id, tool) {
  const record = loadRequest(root, id);
  if (!record) throw new Error(`${tool}: no access request "${id}"`);
  return record;
}

/**
 * Record an answer. The first one settles the request; any later one, from anyone, changes nothing and is told
 * what the first was. `by` is the caller's verified identity, never a value the caller supplied.
 */
export function answerRequest(root, { id, decision, by, now = new Date() } = {}) {
  if (!DECISIONS.includes(decision)) throw new Error("answer_access_request: decision is yes or no");
  if (!by) throw new Error("answer_access_request: the caller has no identity to record");
  const file = recordFile(root, String(id ?? ""));
  mustLoad(root, id, "answer_access_request");
  return locked(file, () => {
    const record = mustLoad(root, id, "answer_access_request");
    if (record.answer) return { settled: false, id: record.id, alreadyAnswered: record.answer };
    const answer = { decision, by, at: now.toISOString() };
    const enrolment = decision === "yes" ? { state: "waiting" } : null;
    save(file, { ...record, answer, enrolment });
    return { settled: true, id: record.id, ...answer, enrolment };
  });
}

function setEntry(record, notice, by, entry) {
  const notices = { ...(record.notices ?? {}) };
  if (notice === "welcome") {
    if (entry) notices.welcome = { ...entry, by }; else delete notices.welcome;
  } else {
    const perKey = { ...(notices[notice] ?? {}) };
    if (entry) perKey[by] = entry; else delete perKey[by];
    notices[notice] = perKey;
  }
  return { ...record, notices };
}

/**
 * Claim one notice before sending it. A claim succeeds once per request, notice and caller (once in all for the
 * welcome). Returns `{ claimed: true, request }` with the record as it stands, or `{ claimed: false, state }`.
 */
export function claimNotice(root, { id, notice, by, now = new Date() } = {}) {
  if (!NOTICES.includes(notice)) throw new Error(`claim_access_notice: notice is ${NOTICES.join(", ")} or summary`);
  if (!by) throw new Error("claim_access_notice: the caller has no identity to record");
  const file = recordFile(root, String(id ?? ""));
  mustLoad(root, id, "claim_access_notice");
  return locked(file, () => {
    const record = mustLoad(root, id, "claim_access_notice");
    const why = notOwed(record, notice, by);
    if (why) return { claimed: false, id: record.id, notice, state: "not-owed", reason: why };
    const held = effectiveState(noticeEntry(record, notice, by), now);
    if (held) return { claimed: false, id: record.id, notice, state: held };
    const next = setEntry(record, notice, by, { state: "claimed", at: now.toISOString() });
    save(file, next);
    return { claimed: true, id: record.id, notice, request: next };
  });
}

/**
 * Say what happened to a claimed notice. `sent` and `uncertain` close it; `failed` gives the claim back so the next
 * pass can try again. Only the caller who holds the claim can settle it.
 */
export function markNotice(root, { id, notice, outcome, via, by, now = new Date() } = {}) {
  if (!NOTICES.includes(notice)) throw new Error(`mark_access_notice: notice is ${NOTICES.join(", ")} or summary`);
  if (!OUTCOMES.includes(outcome)) throw new Error("mark_access_notice: outcome is sent, failed or uncertain");
  const channel = typeof via === "string" ? via.trim() : "";
  if (!channel || channel.length > 100) throw new Error("mark_access_notice: via names the channel the notice went through, such as email or whatsapp");
  const file = recordFile(root, String(id ?? ""));
  mustLoad(root, id, "mark_access_notice");
  return locked(file, () => {
    const record = mustLoad(root, id, "mark_access_notice");
    const entry = noticeEntry(record, notice, by);
    if (!entry || (notice === "welcome" && entry.by !== by))
      throw new Error(`mark_access_notice: you hold no claim on the ${notice} notice for "${record.id}"`);
    if (entry.state !== "claimed") return { ok: true, id: record.id, notice, state: entry.state, alreadySettled: true };
    const settled = outcome === "failed" ? null : { state: outcome, at: now.toISOString(), via: channel };
    save(file, setEntry(record, notice, by, settled));
    return { ok: true, id: record.id, notice, state: settled ? outcome : "reopened", alreadySettled: false };
  });
}

/** The calendar day of `date` in the summary's time zone, as YYYY-MM-DD. */
export function dayOf(date, timeZone = SUMMARY_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The waiting list's figures for one calendar day: requests received that day, answers given that day, and how
 * many still wait. With `activity` (trial-summary.mjs trialActivity, bound to the installation's records), also the
 * day's searches by the organisations the list enrolled, per organisation and per person, the failed ones, and the
 * organisations that added their own register key. `empty` is true when the day brought nothing to report.
 */
export function summariseRequests(root, { day, activity = null } = {}) {
  if (!DAY_RE.test(String(day ?? ""))) throw new Error("trial_daily_summary: day is a calendar date, YYYY-MM-DD");
  const { records, unreadable } = readAllRequests(root);
  // The organisations the list enrolled, by key, with the name each was given.
  const enrolled = {};
  for (const r of records) if (r.enrolment?.state === "done" && r.enrolment.organisation) enrolled[r.enrolment.organisation] ??= r.enrolment.organisationName ?? r.enrolment.organisation;
  const act = typeof activity === "function" ? activity({ day, organisations: Object.keys(enrolled) }) : null;
  const on = (iso) => iso && dayOf(new Date(iso)) === day;
  const requests = {
    new: records.filter((r) => on(r.receivedAt)).length,
    yes: records.filter((r) => r.answer?.decision === "yes" && on(r.answer.at)).length,
    no: records.filter((r) => r.answer?.decision === "no" && on(r.answer.at)).length,
    waiting: records.filter((r) => !r.answer).length,
  };
  const empty = requests.new === 0 && requests.yes === 0 && requests.no === 0 && (!act || act.empty);
  return { day, timeZone: SUMMARY_TIME_ZONE, empty, requests,
    ...(act ? { organisations: enrolled, searches: act.searches, ownKeys: act.ownKeys } : {}),
    ...(unreadable.length ? { unreadable } : {}) };
}

const summaryFile = (root, day) => join(summariesDir(root), `${day}.json`);

function loadSummaryNotice(root, day) {
  const file = summaryFile(root, day);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (e) { throw new RecordUnreadable(file, e); }
}

/** Claim one day's summary before sending it: once in all, and never for a day with nothing to report. */
export function claimSummary(root, { day, by, now = new Date(), activity = null } = {}) {
  if (!by) throw new Error("claim_access_notice: the caller has no identity to record");
  const figures = summariseRequests(root, { day, activity });
  if (figures.empty) return { claimed: false, notice: "summary", day, state: "not-owed", reason: "nothing to report" };
  const file = summaryFile(root, day);
  return locked(file, () => {
    const held = effectiveState(loadSummaryNotice(root, day), now);
    if (held) return { claimed: false, notice: "summary", day, state: held };
    save(file, { state: "claimed", at: now.toISOString(), by });
    return { claimed: true, notice: "summary", day, summary: figures };
  });
}

export function markSummary(root, { day, outcome, via, by, now = new Date() } = {}) {
  if (!DAY_RE.test(String(day ?? ""))) throw new Error("mark_access_notice: day is a calendar date, YYYY-MM-DD");
  if (!OUTCOMES.includes(outcome)) throw new Error("mark_access_notice: outcome is sent, failed or uncertain");
  const channel = typeof via === "string" ? via.trim() : "";
  if (!channel || channel.length > 100) throw new Error("mark_access_notice: via names the channel the notice went through, such as email or whatsapp");
  const file = summaryFile(root, day);
  return locked(file, () => {
    const entry = loadSummaryNotice(root, day);
    if (!entry || entry.by !== by) throw new Error(`mark_access_notice: you hold no claim on the summary for ${day}`);
    if (entry.state !== "claimed") return { ok: true, notice: "summary", day, state: entry.state, alreadySettled: true };
    if (outcome === "failed") { save(file, { state: "reopened", at: now.toISOString(), by }); return { ok: true, notice: "summary", day, state: "reopened", alreadySettled: false }; }
    save(file, { state: outcome, at: now.toISOString(), by, via: channel });
    return { ok: true, notice: "summary", day, state: outcome, alreadySettled: false };
  });
}

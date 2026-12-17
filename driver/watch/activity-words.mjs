// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Mail and the filing page use the same words. Office dates are calendar days.
// Show a deadline only when the office explicitly supplies one.

// An office day is already a calendar date. Only a local observation needs a time zone.
const date = (value, timeZone = "UTC") => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return null;
  const day = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (day.toISOString().slice(0, 10) !== value) return null;
    timeZone = "UTC";
  }
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(day);
};

const TYPES = new Map([
  ["EXT", "Extension of time to oppose"], ["OPP", "Opposition"], ["CAN", "Cancellation"],
  ["EXA", "Ex parte appeal"], ["CNU", "Concurrent use"],
]);

// The entry's letter is not the proceeding's type. Only the Board's proceeding code,
// kept with the reference where available, gives the type a name.
function proceedingOf(entry, serial) {
  const code = entry.proceedingCode ?? entry.ref?.split(":")[0] ?? entry.scope?.split(":")[0];
  const type = TYPES.get(code) ?? (entry.board === "opposition" ? "Opposition"
    : ["extension-request", "extension-decision"].includes(entry.board) ? "Extension of time to oppose" : null);
  const number = code === "EXT" || entry.proceeding === serial ? null : entry.proceeding;
  return [type, number].filter(Boolean).join(" ");
}

export const ACTIVITY_TITLE = "New activity";

/** One entry in the approved words: `{ message, displayLinks }`. `entry.part` is its list; `serial` the filing's own. */
export function activityWords(entry, { firstSeenAt, timeZone = "UTC", serial } = {}) {
  const board = entry.part === "us-board";
  const values = [date(entry.date)];
  if (board) values.push("Board", proceedingOf(entry, serial));
  if (entry.part === "us-documents") values.push("Document");
  values.push(entry.text ?? entry.code);
  if (board) {
    for (const due of entry.dates ?? []) {
      const shown = date(due.date);
      // Due only before a date whose provenance is the Board's due date: an explicit field, never a label.
      if (shown && due.field === "due-date") values.push(`Due ${shown}`);
    }
    const seen = entry.publishedOn && (!entry.date || entry.publishedOn > entry.date)
      ? date(entry.publishedOn) : null;
    // The Board's file day is the office's own evidence of when an entry became available. Only an earlier entry
    // with no file day falls back to the day it was first seen here. `late` orders entries and says nothing of this.
    const discovered = entry.background || entry.beforeStart;
    const marker = seen ?? (discovered ? date(firstSeenAt, timeZone) : null);
    if (marker) values.push(`first seen ${marker}`);
  }
  const links = new Map();
  for (const link of [entry.link, ...(entry.sources ?? []).map((s) => s.link)]) {
    if (!link?.href) continue;
    const label = /^https:\/\/ttabvue\.uspto\.gov\//i.test(link.href) ? "Board record" : "Office record";
    links.set(link.href, { label, href: link.href });
  }
  return { message: values.filter(Boolean).join(" · "), displayLinks: [...links.values()] };
}

const SOURCE = new Map([
  ["us-prosecution", {
    unchecked: "Office history not checked.",
    from: (day) => `Office history checked from ${day}.`,
    since: (day) => `Office history not checked since ${day}.`,
  }],
  ["us-documents", {
    unchecked: "Documents not checked.",
    from: (day) => `Documents checked from ${day}.`,
    since: (day) => `Documents not checked since ${day}.`,
  }],
  ["us-board", {
    unchecked: "Board entries not checked.",
    from: (day) => `Board entries checked from ${day}.`,
    since: (day) => `Board entries not checked since ${day}.`,
  }],
]);

function range({ from, to = from }) {
  const a = date(from), b = date(to);
  if (!a || !b || from > to) return null;
  if (from === to) return a;
  const start = from.slice(0, 7) === to.slice(0, 7) ? a.split(" ")[0] : a;
  return `${start}–${b}`;
}

/**
 * A source's coverage in the approved words, for that person's coverage `c` of the part: `from` (the Board's span),
 * `firstCompleteAt` (a whole list's first complete read), `lastCompleteAt`, `unverifiedSince`, `failedSince` and
 * `missing`, already scoped to what is shown. A source shows "checked from" only while it has no gap and no failure;
 * otherwise only its "not checked" lines, gaps and failures before any positive statement. "not checked" never
 * stands beside "checked from" for one source. A notice (`warningsOnly`) carries the gap and failure lines alone. A
 * failed first attempt is not evidence that the source was ever checked.
 */
export function coverageLines(part, c = {}, { timeZone = "UTC", warningsOnly = false } = {}) {
  const words = SOURCE.get(part);
  if (!words) return [];
  const gaps = part === "us-board" ? (c.missing ?? []).map(range).filter(Boolean) : [];
  const lines = gaps.map((days) => `Board entries not checked for ${days}.`);
  const checked = c.from || c.firstCompleteAt || c.lastCompleteAt || c.complete;
  const since = c.failedSince ?? (gaps.length ? null : c.unverifiedSince);
  const failure = checked && date(since, timeZone);
  if (failure) lines.push(words.since(failure));
  if (warningsOnly || lines.length) return lines;
  const start = date(c.from ?? c.firstCompleteAt, timeZone);
  return [start && checked && !since && !c.missing?.length ? words.from(start) : words.unchecked];
}

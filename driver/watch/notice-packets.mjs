// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHAT A WATCH NOTICE SAYS: THE PACKET THE DELIVERY SERVICE SENDS.
//
// Keep the office's words and dates separate. A missing date leaves the date out of the sentence.
// A status without words stays in the values and the packet records what was missing.
//
// Dates are the office's own, shown as the design shows them ("8 Dec 2026"). Check times are shown in `timeZone`.

import { sentenceCase } from "./office-read.mjs";
import { activityWords, coverageLines, ACTIVITY_TITLE } from "./activity-words.mjs";

const day = (iso, timeZone, month = "short") => new Intl.DateTimeFormat("en-GB", { day: "numeric", month, ...(month === "short" ? { year: "numeric" } : {}), timeZone }).format(new Date(iso));
const clock = (iso, timeZone) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short", timeZone }).format(new Date(iso));
export const installationZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export const lastCheckMessage = (at, timeZone = installationZone()) =>
  `We last checked this filing successfully on ${day(at, timeZone, "long")} at ${clock(at, timeZone)}.`;

export const resumedMessage = (at, timeZone = installationZone()) =>
  `Checks resumed on ${day(at, timeZone, "long")}. Review the office record for activity while checks were stopped.`;

const wording = (p) => p?.text ?? (p?.key && /^[A-Z_]+$/.test(p.key) ? sentenceCase(p.key) : null);

// Keep the original URL fields for existing receivers. Only these ordered labels
// and addresses belong in the message, never the field names.
function displayLinks(openWatch, officeRecord) {
  return [{ label: "Open watch", href: openWatch }, { label: "Office record", href: officeRecord }]
    .filter(({ href }) => typeof href === "string" && href.trim().length > 0);
}

/** A status change: one filing, one person. `filing` is its record; `entry` its history entry for the change; `company` its display name. */
export function statusChangedPacket({ notice, filing, entry, company, links = {}, timeZone = "UTC" }) {
  const mark = filing.lastGood?.mark ?? null;
  const owner = filing.lastGood?.owners?.[0] ?? null;
  const from = wording(entry.from), to = wording(entry.to);
  const unworded = [];
  if (!from || !to) unworded.push("status-wording");
  // The design's office date is a calendar date, so it is shown in UTC, where an ISO date means that day.
  const when = entry.to?.date ? ` on ${day(entry.to.date, "UTC")}` : "";
  const sentence = unworded.length ? null : `The status changed from ${from} to ${to}${when}.`;
  return {
    kind: notice.kind, deliveryId: notice.id, recipient: notice.recipient,
    title: mark && to ? `${mark} · ${to}` : null,
    line: [company, `${filing.office} ${filing.number}`, owner].filter(Boolean).join(" · "),
    sentence, unworded,
    values: { company, mark, office: filing.office, applicationNumber: filing.number, owner, previous: from, current: to, officeDate: entry.to?.date ?? null },
    links: { openWatch: links.openWatch ?? null, officeRecord: filing.lastGood?.officeRecord?.href ?? null },
    displayLinks: displayLinks(links.openWatch, filing.lastGood?.officeRecord?.href),
    timeZone,
  };
}

// A document's text is office evidence, never instructions to the courier. Send only the fields
// intended for the reader, without the filing's list of followers or a person's read marks.
export function sourceLink(link) {
  if (!link?.href) return null;
  let url;
  try { url = new URL(link.href); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/(^|\.)(uspto\.gov|euipo\.europa\.eu)$/.test(url.hostname)) return null;
  return { href: url.href, label: link.label ?? null };
}

/** The not-checked lines for the sources this notice carries, for this person's coverage since their start. */
function noticeCoverage(filing, parts, startDay, timeZone) {
  const out = [];
  for (const part of ["us-prosecution", "us-documents", "us-board"]) {
    const a = filing.activity?.[part];
    if (!parts.has(part) || !a) continue;
    const missing = (a.missing ?? []).filter((g) => !startDay || g.to >= startDay).map((g) => (startDay && g.from < startDay ? { ...g, from: startDay } : g));
    out.push(...coverageLines(part, part === "us-board" ? { from: a.span?.from ?? null, failedSince: a.failedSince ?? null, missing }
      : { lastCompleteAt: a.lastCompleteAt ?? null, unverifiedSince: a.unverifiedSince ?? null }, { timeZone, warningsOnly: true }));
  }
  return out;
}

function activityLine(row, event, filing, startDay) {
  const late = event.late?.includes(row.key) ?? false;
  const twin = row.tiedTo && filing.activity[row.tiedTo.part]?.entries.find((r) => r.key === row.tiedTo.key);
  const paired = twin?.tiedTo?.part === event.part && twin.tiedTo.key === row.key;
  const sources = [...(row.sources ?? []), ...(paired ? twin.sources ?? [] : [])];
  // The saved history pairs only one Board entry with one matching prosecution entry.
  // Keep the Board's words and dates and both sources, whichever reader got there first.
  const useBoard = paired && row.tiedTo.part === "us-board";
  if (useBoard) row = twin;
  return {
    part: useBoard ? "us-board" : event.part, ref: row.ref ?? null, code: row.code ?? null, type: row.type ?? null, text: row.text ?? null,
    date: row.date ?? null, publishedOn: row.publishedOn ?? null, publishedLate: row.publishedLate === true,
    dates: (row.dates ?? []).map(({ label, date }) => ({ label: label ?? null, date })),
    ...(startDay && row.date ? { beforeStart: row.date < startDay, onStartDay: row.date === startDay } : {}),
    proceeding: row.proceeding ?? null, document: row.document ?? null, board: row.board ?? null,
    late, correction: row.correction === true, link: sourceLink(row.link),
    sources: sources.map(({ part, source, ref, link }) => ({ part, source, ref: ref ?? null, link: sourceLink(link) })),
    words: activityWords({ ...row, part: useBoard ? "us-board" : event.part, link: sourceLink(row.link), sources: [] }, { serial: filing.number }),
  };
}

/** Activity is office evidence. Only a separate, observed status transition gets a status sentence. */
export function activityPacket({ notice, items, company, timeZone = "UTC" }) {
  const grouped = new Map();
  for (const { filing, entry, openWatch, startDay } of items) {
    const key = `${filing.office}:${filing.number}`;
    if (!grouped.has(key)) {
      const owner = filing.lastGood?.owners?.[0] ?? null;
      grouped.set(key, { seen: new Set(), data: {
        office: filing.office, applicationNumber: filing.number, mark: filing.lastGood?.mark ?? null, owner,
        line: [company, `${filing.office} ${filing.number}`, owner].filter(Boolean).join(" · "),
        links: { openWatch, officeRecord: filing.lastGood?.officeRecord?.href ?? null },
        displayLinks: displayLinks(openWatch, filing.lastGood?.officeRecord?.href), changes: [], entries: [],
      }, filing, startDay, parts: new Set() });
    }
    const { data, seen } = grouped.get(key);
    if (entry.kind === "change") {
      const { title, sentence, values } = statusChangedPacket({ notice, filing, entry, company, timeZone });
      data.changes.push({ title, sentence, previous: values.previous, current: values.current, officeDate: values.officeDate });
      continue;
    }
    if (entry.kind !== "activity" || !entry.entries?.length) throw new Error("Missing activity event");
    const rows = new Map(filing.activity[entry.part].entries.map((row) => [row.key, row]));
    for (const id of entry.entries) {
      if (seen.has(id)) continue;
      const row = rows.get(id);
      if (!row || !(row.firstSeq > 0)) throw new Error("Missing activity evidence");
      const line = activityLine(row, entry, filing, startDay);
      data.entries.push(line);
      grouped.get(key).parts.add(line.part);
      seen.add(id);
    }
  }
  for (const g of grouped.values()) {
    const { data } = g;
    // Late entries can arrive after newer ones. Sort only the display lines,
    // with undated entries last. Keep the underlying evidence in event order.
    const ordered = [...data.entries].sort((a, b) => {
      if (a.date === b.date) return 0;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date.localeCompare(b.date);
    });
    data.lines = ordered.map((e) => ({ text: e.words.message, ...(e.part === "us-documents" && e.link?.href ? { href: e.link.href } : {}) }));
    data.coverage = noticeCoverage(g.filing, g.parts, g.startDay, timeZone);
    // Board record is the Board's own page for the proceeding, never another source's link.
    const board = data.entries.flatMap((e) => e.words.displayLinks).find((l) => l.label === "Board record");
    if (board) data.displayLinks = [...data.displayLinks, board];
    for (const e of data.entries) delete e.words;
  }
  const filings = [...grouped.values()].map(({ data }) => data);
  if (!filings.length || filings.some((f) => !f.entries.length)) throw new Error("No activity evidence");
  // The changes are in event order. A status change gives the filing's own latest status as the subject; activity
  // alone is `‹mark› · New activity`, or `‹N› filings · New activity` for several filings.
  const unworded = [];
  let title = filings.length === 1 ? filings[0].changes.at(-1)?.title ?? null : null;
  if (!title && filings.length > 1) title = `${filings.length} filings · ${ACTIVITY_TITLE}`;
  if (!title && filings.length === 1 && !filings[0].changes.length) title = filings[0].mark ? `${filings[0].mark} · ${ACTIVITY_TITLE}` : null;
  if (!title) unworded.push("title");
  return { kind: notice.kind, deliveryId: notice.id, recipient: notice.recipient, company, ...(title ? { title } : {}), filings, unworded, timeZone };
}

/** An interruption or a recovery: every filing one pass touched, for one person and company. */
export function episodePacket({ notice, items, company, timeZone = "UTC" }) {
  const resumed = notice.kind === "watch-checks-resumed";
  const status = resumed ? "Checks resumed" : "Checks interrupted";
  const count = new Set(items.map(({ filing }) => `${filing.office}:${filing.number}`)).size;
  const filings = items.map(({ filing, entry }) => {
    const mark = filing.lastGood?.mark ?? null;
    const lastValid = resumed ? null : entry.lastValidAt;
    const sentence = resumed
      ? `Checks resumed on ${day(entry.gap.to, timeZone, "long")}. Review the office record for activity during the interruption.`
      : `${lastCheckMessage(lastValid, timeZone)} Changes after that may be missing. We’ll keep trying.`;
    return {
      mark, office: filing.office, applicationNumber: filing.number,
      title: mark ? `${mark} · ${status}` : null,
      sentence,
      ...(resumed ? { resumedAt: entry.gap.to, uncovered: entry.gap } : { lastSuccessfulCheck: lastValid }),
      officeRecord: filing.lastGood?.officeRecord?.href ?? null,
      displayLinks: displayLinks(null, filing.lastGood?.officeRecord?.href),
    };
  });
  return {
    kind: notice.kind, deliveryId: notice.id, recipient: notice.recipient, company,
    title: count > 1 ? `${count} filings · ${status}` : filings[0]?.title ?? null,
    filings, unworded: [],
    timeZone,
  };
}

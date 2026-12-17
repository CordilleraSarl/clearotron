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

const day = (iso, timeZone, month = "short") => new Intl.DateTimeFormat("en-GB", { day: "numeric", month, ...(month === "short" ? { year: "numeric" } : {}), timeZone }).format(new Date(iso));
const clock = (iso, timeZone) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short", timeZone }).format(new Date(iso));
export const installationZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export const lastCheckMessage = (at, timeZone = installationZone()) =>
  `We last checked this filing successfully on ${day(at, timeZone, "long")} at ${clock(at, timeZone)}.`;

export const resumedMessage = (at, timeZone = installationZone()) =>
  `Checks resumed on ${day(at, timeZone, "long")}. Review the office record for activity while checks were stopped.`;

const wording = (p) => p?.text ?? (p?.key && /^[A-Z_]+$/.test(p.key) ? sentenceCase(p.key) : null);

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
    timeZone,
  };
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
    };
  });
  return {
    kind: notice.kind, deliveryId: notice.id, recipient: notice.recipient, company,
    title: count > 1 ? `${count} filings · ${status}` : filings[0]?.title ?? null,
    filings, unworded: [],
    timeZone,
  };
}

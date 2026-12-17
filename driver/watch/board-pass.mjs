// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE BOARD'S DAILY FILES IN A PASS: WHICH DAYS EACH FILING STILL NEEDS, AND ITS BOARD LIST FROM THE DAILY FEED.
//
// The Board publishes one file per data day, of the proceedings that changed that day; the daily feed fetches them and
// keeps only what followed filings need (sources/uspto-ttab-daily.mjs). A filing is checked on its own clock, so the
// days a pass asks for are chosen per filing from its own saved Board list:
//
//   - a filing with no Board list yet starts at the later of the day Board checks began on this installation and the
//     day its earliest current follower started, so a late file for a follower's start day is still theirs;
//   - after that, from the earliest day still unread within the last RETRY_DAYS, or else the day after its last day;
//   - through yesterday, the last data day that can have a file;
//   - a filing with no day left to ask for is skipped: its coverage stays as it is, neither renewed nor unverified.
//
// The feed is asked nothing until the pass first needs a Board list, so a pass with no US filing due lists nothing.
// It is then asked once per distinct span, for every US filing due in the pass that needs that span. A pass with no
// feed records each filing's Board list as not read, so nobody is told it was checked.

import { join } from "node:path";
import { readdirSync, rmSync } from "node:fs";
import { WATCHING_DIR, load, save } from "./store.mjs";

export const RETRY_DAYS = 14;
const DAY = 86_400_000;
const dayOf = (t) => new Date(t instanceof Date ? t.getTime() : Date.parse(t)).toISOString().slice(0, 10);
const shift = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export const boardStartFile = (root) => join(root, WATCHING_DIR, "board-coverage.json");

/** The day Board checks began on this installation: written by the first pass that reads the Board, then kept. */
export function boardStartDay(root, now) {
  const file = boardStartFile(root);
  const kept = load(file);
  if (kept?.since) return kept.since;
  const since = dayOf(now);
  save(file, { version: 1, since });
  return since;
}

/** The days this pass asks for one filing, or null when it has none left to ask for. */
export function boardSpanFor(filing, { startDay, now }) {
  const to = shift(dayOf(now), -1);
  const a = filing?.activity?.["us-board"];
  let from;
  if (!a?.span) {
    const starts = Object.values(filing?.followers ?? {}).map((f) => (typeof f.since === "string" ? f.since.slice(0, 10) : null)).filter(Boolean).sort();
    from = starts[0] && (!startDay || starts[0] > startDay) ? starts[0] : startDay;
    // Never further back than the retry window: coverage starts there, and nothing earlier is claimed.
    if (!from || from < shift(to, -RETRY_DAYS)) from = shift(to, -RETRY_DAYS);
  } else {
    const oldest = shift(to, -RETRY_DAYS);
    const gap = (a.missing ?? []).find((g) => g.to >= oldest);
    from = gap ? (gap.from > oldest ? gap.from : oldest) : shift(a.span.to ?? a.through ?? shift(a.span.from, -1), 1);
  }
  return from <= to ? { from, to } : null;
}

/**
 * The Board reader a pass hands the US source (`boardFor`). `feed` is the daily feed (`pass(span, serials)` giving a Map
 * of serial to Board list), or null where none is set up; `filings()` the US filings due in this pass, read when first
 * needed; `filingOf(serial)` one filing's saved record. Returns `async (serial) => part`.
 */
export function boardForPass({ feed = null, filings = () => [], filingOf, startDay, now }) {
  let lists = null;
  const preload = async () => {
    const bySpan = new Map();
    for (const f of filings()) {
      const span = boardSpanFor(f, { startDay, now: now() });
      if (!span) continue;
      const k = `${span.from}/${span.to}`;
      if (!bySpan.has(k)) bySpan.set(k, { span, serials: [] });
      bySpan.get(k).serials.push(f.number);
    }
    const out = new Map();
    for (const { span, serials } of bySpan.values()) for (const [n, part] of await feed.pass(span, serials)) out.set(n, part);
    return out;
  };
  return async (serial) => {
    if (!feed || typeof feed.pass !== "function") return { part: "us-board", failed: true, reason: "not-set-up" };
    const span = boardSpanFor(filingOf(serial), { startDay, now: now() });
    if (!span) return { part: "us-board", skipped: true };
    lists ??= preload();
    const found = (await lists).get(serial);
    if (found) return found;
    // A filing the pass did not expect to be due is asked for alone.
    return (await feed.pass(span, [serial])).get(serial) ?? { part: "us-board", failed: true, reason: "no-answer" };
  };
}

/**
 * Let go of the daily feed's day summaries no pass will ask for again: older than the retry window and a day more. A
 * day summary holds only what followed filings needed, and a filing followed later reads its days afresh anyway.
 */
export function pruneBoardDays(dir, now) {
  const oldest = shift(shift(dayOf(now), -1), -(RETRY_DAYS + 1));
  let names = [];
  try { names = readdirSync(dir); } catch { return 0; }
  let gone = 0;
  for (const n of names) {
    const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(n);
    if (m && m[1] < oldest) { rmSync(join(dir, n), { force: true }); gone += 1; }
  }
  return gone;
}

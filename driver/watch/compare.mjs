// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHAT ONE READ MEANS AGAINST THE LAST GOOD ONE.
//
// A status change is the event a watch reports, so the comparison decides what a person is told. It compares the
// office's code or named status (a read's `statusKey`), never its wording: a corrected sentence with the same code
// is no change. Each verdict:
//
//   first          the starting point: kept, and nothing is announced for history that came before it
//   unchanged      the same status again, whatever new document or history entry came with it
//   wording-only   the same code or named status in other words: the wording is updated, nothing is announced
//   stale          an older reply than the one already kept: an earlier office date, or a read made before it. It
//                  would roll the status backwards, and is ignored
//   changed        one or more transitions, oldest first. A → B → A is two transitions, and two on one date are two
//   source-changed the source changed and the two cannot be compared: nothing is announced, and the filing's history
//                  records that the source changed so a person checks the office record
//
// Transitions between two reads are reported only where the source's own history shows them; none is inferred.
// When a source gives the latest status alone, a change and its reversal between two checks cannot be seen, and
// the read's `latest-status-only` limitation says so.

/** Sources whose codes are the office's own. Codes compare across a source change only when both are. */
export const OFFICE_OWN_CODES = Object.freeze({ "uspto-tsdr": true, euipo: true });

const point = (r) => ({ key: r.statusKey, text: r.status?.text ?? null, code: r.status?.code ?? null, date: r.status?.date ?? null });

/** The office's events after `since` (a status point), as status points in date order, from a read's own history. */
function intervening(since, cur) {
  if (!Array.isArray(cur.history) || !since.date) return [];
  return cur.history
    .filter((h) => h && h.key && h.date && h.date > since.date && !(h.date === cur.status?.date && h.key === cur.statusKey))
    .map((h) => ({ key: h.key, text: h.text ?? null, code: h.code ?? h.key, date: h.date }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * The verdict for `cur`, a successful read (office-read.mjs), against `prev`, the last good one or null.
 * `{ kind, transitions? }`; each transition is `{ from, to, source, detectedAt }` with `from` and `to` status points.
 */
export function compareReads(prev, cur) {
  if (!prev) return { kind: "first" };
  if (cur.source !== prev.source && !(OFFICE_OWN_CODES[cur.source] && OFFICE_OWN_CODES[prev.source] && cur.office === prev.office))
    return { kind: "source-changed" };
  const was = point(prev), now = point(cur);
  if (was.date && now.date && now.date < was.date) return { kind: "stale", reason: "earlier-office-date" };
  if (cur.readAt && prev.readAt && cur.readAt < prev.readAt) return { kind: "stale", reason: "earlier-read" };
  const between = intervening(was, cur);
  if (now.key === was.key && between.length === 0) return { kind: now.text === was.text ? "unchanged" : "wording-only" };
  // The chain the evidence supports: the last kept status, each event the source's history reports after it, then
  // the status now. A repeated status in a row is one status, not a transition.
  const chain = [was];
  for (const p of [...between, now]) if (p.key !== chain[chain.length - 1].key) chain.push(p);
  if (chain.length === 1) return { kind: now.text === was.text ? "unchanged" : "wording-only" };
  const transitions = [];
  for (let i = 1; i < chain.length; i++) transitions.push({ from: chain[i - 1], to: chain[i], source: cur.source, detectedAt: cur.readAt });
  return { kind: "changed", transitions };
}

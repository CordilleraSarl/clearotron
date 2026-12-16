// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// HOW FAST THE BACKGROUND CHECKS READ EACH OFFICE, AND HOW LONG AN OFFICE THAT SAID "TOO MANY" IS LEFT ALONE.
//
// The figures, and where each comes from:
//
//   USPTO TSDR   60 requests per key per minute, "subject to change" (USPTO's TSDR API key guide, September 2020,
//                and the TSDR FAQ). A pass reads one filing every 1.25 seconds, at most 48 a minute, which leaves
//                room on the same key for a person finding a filing from the portal or an assistant: those run in
//                other processes, which this pace cannot see.
//   EUIPO        "defined by the subscription plan", and the plan's figures are not public. Until they are read from
//                the subscription, the pass reads at the US spacing. No daily figure is assumed here.
//
// A source not listed is read without spacing. Nothing here counts or keeps anything but times and request counts.

/** The least time between two reads of one source in the background checks, in ms, by source id. */
export const READ_SPACING_MS = Object.freeze({ "uspto-tsdr": 1_250, euipo: 1_250 });
export const spacingFor = (sourceId) => READ_SPACING_MS[sourceId] ?? 0;

/**
 * A pacer for the background checks: `await pace(sourceId)` before each read returns once that source's spacing has
 * passed since its previous read. It lives as long as the worker, so the spacing holds across passes too. `now` gives
 * a Date and `sleep(ms)` waits; both are handed in, so a test runs it on an invented clock.
 */
export function pacer({ now = () => new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), spacingOf = spacingFor } = {}) {
  const last = new Map();
  return async (sourceId) => {
    const gap = spacingOf(sourceId);
    if (gap > 0 && last.has(sourceId)) {
      const wait = last.get(sourceId) + gap - now().getTime();
      if (wait > 0) await sleep(wait);
    }
    last.set(sourceId, now().getTime());
  };
}

/**
 * When an office's Retry-After lets it be read again, in epoch ms: seconds, or an HTTP date. Null where it says
 * neither, and then the office is left alone for the rest of that pass only.
 */
export function retryAfterUntil(retryAfter, now) {
  const v = String(retryAfter ?? "").trim();
  if (!v) return null;
  const t = now instanceof Date ? now.getTime() : Number(now);
  if (/^\d+$/.test(v)) return t + Number(v) * 1000;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(t, at) : null;
}

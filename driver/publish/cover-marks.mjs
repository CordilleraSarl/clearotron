// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// cover-marks.mjs — the marks the delivery email lists under "Marks": the report's own conflicts, read from the run's
// report document, most serious first.
//
// The email shows a few of the conflicts the report lists and points to the report for the rest. Every value a row
// prints is the page's: the band is the finding's band, as the page's chip prints it; the holder is the record's owner
// where the run saved the record, as the page's list binds it; the countries are the codes the page files the conflict
// under; the classes are the card head's. The email adds no judgement of its own, so it cannot disagree with the report.
import { listedConflicts, keyCountryOrder, placeCodes, regionCode } from './conflict-countries.mjs';
import { COMMON_LAW } from './regions.mjs';
import { REC, ownerDisplayName } from '../registry-fidelity.mjs';
import { REPORT_PAGE as R } from './strings.mjs';

// A band's tone ranks it: the run's own ladder names the tone of each band word. A word the ladder does not hold ranks
// last, behind every rated band.
const TONE_RANK = Object.freeze({ severe: 0, high: 1, medium: 2, low: 3, minimal: 4 });

/** The tone of a band word on the run's ladder, or null where the ladder does not hold it. */
export function toneOfBand(word, bands = []) {
  const w = String(word ?? '').trim().toLowerCase();
  if (!w) return null;
  return (Array.isArray(bands) ? bands : []).find((b) => String(b?.label ?? '').trim().toLowerCase() === w)?.tone ?? null;
}

const sameName = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === String(b || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// The holder as the page's list prints it: the saved record's owner, chosen between its Latin and native forms by the
// shared rule, and otherwise the finding's own owner.
function holderOf(f, recordsByUri) {
  for (const r of (f.owner?.registrations || [])) {
    const rec = recordsByUri?.get?.(String(r?.uri || '').toLowerCase());
    if (!rec) continue;
    const o = ownerDisplayName({ raw: REC.owner(rec), native: REC.ownerNative(rec), resolved: f.owner?.name });
    if (o) return o;
  }
  return f.owner?.name || '';
}

/**
 * The email's mark rows. `shown` is the rows to print, most serious band first on the run's ladder and the report's
 * order within a band; `total` is how many conflicts the report lists. PURE.
 */
export function coverMarks(findings, { title = '', bands = [], recordsByUri = new Map() } = {}) {
  const listed = listedConflicts(findings, title);
  const order = keyCountryOrder(listed);
  const rank = (f) => TONE_RANK[toneOfBand(f.band, bands)] ?? Object.keys(TONE_RANK).length;
  const ranked = listed.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || (Number(a.f.ordinal) || 0) - (Number(b.f.ordinal) || 0) || a.i - b.i);
  const rows = ranked.map(({ f }) => {
    const holder = holderOf(f, recordsByUri);
    const codes = placeCodes(f, order);
    const where = codes.length ? codes.join(', ') : (regionCode(f) === COMMON_LAW ? R.key.commonLawGroup : '');
    const classes = [...new Set((f.owner?.registrations || []).flatMap((r) => (Array.isArray(r.classes) ? r.classes : [])))]
      .map(Number).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b).join('/');
    return {
      band: f.band != null ? String(f.band) : '—',
      tone: toneOfBand(f.band, bands),
      mark: String(f.mark ?? ''),
      detail: [holder && !sameName(holder, f.mark) ? holder : '', where, classes ? `Class ${classes}` : ''].filter(Boolean).join(' · '),
    };
  });
  return { rows, total: listed.length };
}

/**
 * How many of `total` items a short list shows, at most `cap`: one more where that leaves a single item over, so the
 * list never points to the report for one item it could have printed. PURE.
 */
export const shownCount = (total, cap) => (total <= cap + 1 ? total : cap);

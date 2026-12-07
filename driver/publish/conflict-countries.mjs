// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// conflict-countries.mjs — WHERE A CONFLICT STANDS, said the same way on every surface that names it: the card
// heading, the chart dot, the Rights-holders list beside the chart and the audit workbook's Findings row.
//
// A conflict's countries are the offices its own cited register records stand in. The Rights-holders list groups the
// report's conflicts by country and orders the countries by the lowest conflict number each holds. Every other surface
// lists a conflict's countries in that same order, so a reader who sees two countries on a card finds them in the
// list in the order the card gives, and the workbook says the same. Only a cited register record puts a country in:
// an owner's address or a market where the name is used never does.
//
// PURE (no node imports), so the page renderer and the workbook builder compute one answer from one rule.
import { COMMON_LAW, normRegion } from './regions.mjs';

const officeInAddress = (uri) => {
  const m = String(uri || '').match(/\/mark\/([a-z]{2,3})\//i) || String(uri || '').match(/\/([a-z]{2})\/[A-Za-z0-9]/);
  return m ? normRegion(m[1]) : null;
};

/** The office a registration's own record stands in: its jurisdiction field, else the office in its address. */
export function registrationOffice(reg) {
  if (reg?.jurisdiction) return normRegion(reg.jurisdiction);
  return officeInAddress(reg?.uri);
}

/** Every country the finding's own register records stand in, in the order the finding cites them, each once. */
export function registerRegionCodes(f) {
  const out = new Set();
  for (const reg of Array.isArray(f?.owner?.registrations) ? f.owner.registrations : []) {
    const code = registrationOffice(reg);
    if (code && code !== COMMON_LAW) out.add(code);
  }
  return [...out];
}

// regionCode(finding): where a finding is filed when it is filed in one place. registrations[0].jurisdiction → office
// from registrations[0].uri → common-law → owner.country → common-law. Codes are normalised (GB→UK, EM/EUTM→EU). The
// uri office is the path segment after `/mark/` (real shape) or the first 2-letter path segment before an id (the test
// shape `/us/3396572`); a leading `/` anchor keeps it from matching a 2-letter token in the host.
export function regionCode(f) {
  const reg = f?.owner?.registrations?.[0];
  if (reg?.jurisdiction) return normRegion(reg.jurisdiction);
  const office = officeInAddress(reg?.uri);
  if (office) return office;
  if (/^common-law/.test(f?.source?.source_type || '')) return COMMON_LAW;
  if (f?.owner?.country) return normRegion(f.owner.country);
  return COMMON_LAW;
}

// A RULED-OUT FINDING is one the writer marked ruled out, or an off-field register finding whose mark shares no word
// with the searched title. The report sets it apart and leaves it out of the chart and the Rights-holders list, so the
// list's order of countries is read without it on every surface.
export function isRuledOut(f, title) {
  if (!f) return false;
  if (f.ruled_out === true) return true;
  if (f.disposition !== 'off-field' || /^common-law/i.test(f.source?.source_type || '')) return false;
  const toks = (s) => (String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 2);
  const a = toks(f.mark), b = toks(title);
  if (!a.length || !b.length) return false;
  const shares = (x, y) => x === y || (y.length >= 4 && x.includes(y)) || (x.length >= 4 && y.includes(x));
  return !a.some((w) => b.some((v) => shares(w, v)));
}

/**
 * The report's conflicts grouped by country, in the Rights-holders list's order: [{ code, findings }]. A group's place
 * is its lowest conflict number. With everyRegisterCountry a finding is listed under each country its register records
 * stand in, once per country however many records it cites there, and one with no such record stays under regionCode's.
 * Two groups can then share their lowest finding; the country that finding is filed under elsewhere on the page comes
 * first, then the code, so the order never depends on how the findings were passed in.
 */
export function groupByCountry(findings, { everyRegisterCountry = false } = {}) {
  const map = new Map();
  for (const f of findings || []) {
    const codes = everyRegisterCountry && registerRegionCodes(f).length ? registerRegionCodes(f) : [regionCode(f)];
    for (const code of codes) {
      if (!map.has(code)) map.set(code, []);
      map.get(code).push(f);
    }
  }
  const minOrd = (g) => g.reduce((m, f) => Math.min(m, f.ordinal ?? Infinity), Infinity);
  const leads = (code, g) => { const first = g.find((f) => (f.ordinal ?? Infinity) === minOrd(g)); return first && regionCode(first) === code ? 0 : 1; };
  return [...map.entries()]
    .map(([code, g]) => ({ code, findings: g, min: minOrd(g), lead: leads(code, g) }))
    .sort((a, b) => a.min - b.min || a.lead - b.lead || a.code.localeCompare(b.code))
    .map(({ code, findings: g }) => ({ code, findings: g }));
}

/** The Rights-holders list's countries, in its order, for the conflicts the list shows. */
export const keyCountryOrder = (findings) => groupByCountry(findings, { everyRegisterCountry: true }).map((g) => g.code);

/**
 * The conflicts the Rights-holders list shows, out of a run's findings: a withdrawn finding renders nowhere, a ruled-out
 * one is set apart, and a context note is no conflict. The page and the workbook read the list's order from this set.
 */
export const listedConflicts = (findings, title) => (findings || [])
  .filter((f) => f && f.disposition !== 'withdrawn' && !f.isContextNote && !isRuledOut(f, title));

/** A finding's register countries in the list's order; a country the list does not hold keeps its citation order, last. */
export function countriesInOrder(f, order = []) {
  const at = (c) => { const i = order.indexOf(c); return i < 0 ? Infinity : i; };
  return registerRegionCodes(f).map((c, i) => [c, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(([c]) => c);
}

/**
 * Where a reader is told a conflict stands, as codes, on the card and in the workbook alike: every country its register
 * records stand in, in the list's order. A finding with no such record keeps the one place regionCode gives it, and a
 * common-law finding names none.
 */
export function placeCodes(f, order = []) {
  const codes = countriesInOrder(f, order);
  if (codes.length) return codes;
  const code = regionCode(f);
  return code && code !== COMMON_LAW ? [code] : [];
}

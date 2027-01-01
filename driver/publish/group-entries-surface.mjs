// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// group-entries-surface.mjs — WHERE THE BAND SHAPE CARRIES THE RULE (driver/group-entries.mjs), WHAT EACH SURFACE PRINTS OF
// IT: each later group's one answer, the decision step's rating and reason, and every band record once, with its group and
// whether its line is answered on its own. Engineering labels, for the register's preparation. A run without the rule gets
// null, and every surface prints what it printed before.
//
// WHAT A READER GETS OF IT is the workbook's Register Filings sheet alone: every band record once, under the published
// headers, with the Finding Reference of the finding that answers it. Each rated group already reaches the reader once, as
// its finding among the conflicts, so the page, its print, its Markdown and the data file carry no group table; a group's
// decision and its reason stay in the concern record.
import { setAsideKeysOf } from '../placement-form.mjs';
import { entryGroups, lineDisposition } from '../group-entries.mjs';
import { normalizeRecordUri } from '../registry-fidelity.mjs';
import { isLiveRecord } from '../band-shape.mjs';
import { concernOfFinding } from '../concern-record.mjs';

/** The engineering label of each group. */
export const GROUP_LABELS = Object.freeze({ a: 'a', b: 'b', c: 'c', d: 'd', rest: 'rest', no_goods: 'no goods', other_script: 'other script' });
/** The Register Filings columns: the published Knockout workbook's own headers, and the Finding Reference its sheets carry. */
export const FILING_COLUMNS = Object.freeze(['Trademark', 'Owner', 'Status', 'Classes', 'Territory', 'Filed', 'Registered', 'Record', 'Finding Reference']);
const LISTS = ['a', 'b', 'c', 'd', 'rest', 'no_goods'];

/**
 * @param shape      the run's band shape (_driver/band-shape.json)
 * @param positions  the run's register positions (_driver/register-positions.json `positions`)
 * @param decisions  each group's one answer, from the decision step (register-groups.mjs groupAnswers)
 * @param records    the band's records (register-named-band.json `enumerated`)
 * @returns null without the rule; else { entries, filings, counts }
 */
export function groupEntriesSurface({ shape = null, positions = null, decisions = [], records = [] } = {}) {
  const groups = shape?.groups;
  if (groups?.group_entries?.applies !== true) return null;
  const keyOf = setAsideKeysOf(Array.isArray(positions) ? positions : null);
  const settings = { bFloorLinesWithoutGoods: new Set(groups.group_entries.b_floor_lines_without_goods ?? []) };
  // Each line's group as the rule reads it: its own list for a line answered line by line, else its entry's group.
  const groupOfLine = new Map();
  for (const list of LISTS) for (const l of groups[list]?.list ?? []) {
    if (lineDisposition(l, list, { ...groups.group_entries.settings, ...settings }) === 'line') groupOfLine.set(l.key, { group: list, own: true });
  }
  for (const [g, eg] of Object.entries(entryGroups(groups))) for (const l of eg.list ?? []) if (!groupOfLine.has(l.key)) groupOfLine.set(l.key, { group: g, own: false });
  // The entries placement's form holds, and the lines each answers.
  const stored = new Map((Array.isArray(decisions) ? decisions : []).filter((d) => d?.kind === 'group' && d.rating).map((d) => [d.group, d]));
  const answered = new Map();
  for (const d of stored.values()) for (const k of d.covered_lines ?? []) answered.set(k, d.group);
  const lineOf = (r) => keyOf(r)?.line ?? null;
  const seen = new Set();
  const filings = [], entryRecords = {}, entryLive = {};
  for (const r of Array.isArray(records) ? records : []) {
    const id = normalizeRecordUri(r?.record_id) || String(r?.record_id ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const k = lineOf(r), at = k ? groupOfLine.get(k) : null;
    // Answered by its group's entry; on its own (kept line by line, or taken out of a group that has its entry); or in a
    // group that has no entry.
    const line = !at ? 'no line' : answered.has(k) ? 'entry' : at.own || stored.has(at.group) ? 'individual' : 'no entry';
    if (at && !at.own) { entryRecords[at.group] = (entryRecords[at.group] ?? 0) + 1; if (isLiveRecord(r)) entryLive[at.group] = (entryLive[at.group] ?? 0) + 1; }
    filings.push({ group: at ? (GROUP_LABELS[at.group] ?? at.group) : 'no line', line, trademark: r?.mark_text ?? null, owner: r?.owner_name ?? null,
      status: r?.status ?? null, classes: Array.isArray(r?.classes) ? r.classes.join(', ') : null,
      territory: Array.isArray(r?.jurisdictions) ? r.jurisdictions.join(', ') : null, filed: r?.application_date ?? null,
      registered: r?.registration_date ?? null, record: r?.record_id ?? null });
  }
  const counts = {};
  for (const f of filings) counts[f.group] = (counts[f.group] ?? 0) + 1;
  const entries = Object.entries(entryGroups(groups)).map(([g, eg]) => {
    const d = stored.get(g);
    // Its records are every record on its group's lines, as the Register Filings list labels them; the shape's own group
    // total counts a record by its own fields, and leaves out a record whose line is listed in another group.
    return { group: g, label: GROUP_LABELS[g] ?? g, rating: d?.rating ?? null, records: entryRecords[g] ?? 0, live: entryLive[g] ?? 0, lapsed: (entryRecords[g] ?? 0) - (entryLive[g] ?? 0), group_total: eg.group_total ?? eg.records, lines: eg.lines,
      answers: d ? Number(d.covers_lines ?? 0) : 0, reason: d?.ground ?? null };
  });
  return { entries, filings, counts };
}

const recordKey = (u) => String(normalizeRecordUri(u) || u || '').toLowerCase();

/**
 * Each band record's Finding Reference: the numbers of the findings that answer it. A record is answered by the concern
 * that holds it, in its own records or in one of its groups as the decisions left them (a filing a split took out of a
 * group is held by its own concern, and no longer by the group's), and a concern that joined another is answered by the
 * concern it joined, as far as the joins go. A finding answers the concern its `concern_key` names, else the one its
 * evidence names (concern-record.mjs concernOfFinding); a withdrawn finding answers nothing. A record no finding answers has
 * no entry. PURE.
 * @returns {Map<string, number[]>} record key (lower-case, normalised) -> the findings' numbers, ascending
 */
export function findingReferences(concernRecord, findings = []) {
  const concerns = Array.isArray(concernRecord?.concerns) ? concernRecord.concerns : [];
  const byKey = new Map(concerns.map((c) => [c?.concernKey, c]));
  const host = (c) => {
    const seen = new Set();
    let at = c;
    while (at?.decision?.outcome === 'joined' && !seen.has(at.concernKey)) { seen.add(at.concernKey); at = byKey.get(at.decision.into) ?? null; }
    return at?.decision?.outcome === 'joined' ? null : at;
  };
  const numbersOf = new Map();   // concern key -> the numbers of the findings that answer it
  for (const f of Array.isArray(findings) ? findings : []) {
    // A context note answers nothing, and nor does a finding the review withdrew: it does not stand.
    if (f?.ordinal == null || f?.isContextNote || f?.disposition === 'withdrawn') continue;
    const named = f?.concern_key && byKey.has(f.concern_key) ? byKey.get(f.concern_key) : f?.concern_key ? null : concernOfFinding(concernRecord, f);
    const h = named ? host(named) : null;
    if (h) numbersOf.set(h.concernKey, [...(numbersOf.get(h.concernKey) ?? []), Number(f.ordinal)]);
  }
  const out = new Map();
  const add = (u, c) => {
    const k = recordKey(u), h = host(c);
    if (!k || !h || !numbersOf.has(h.concernKey)) return;
    out.set(k, [...new Set([...(out.get(k) ?? []), ...numbersOf.get(h.concernKey)])].sort((a, b) => a - b));
  };
  for (const c of concerns) {
    for (const r of c?.evidence?.records ?? []) add(r?.uri, c);
    for (const g of c?.evidence?.groups ?? []) for (const u of g?.recordIds ?? []) add(u, c);
  }
  return out;
}

/**
 * The workbook's Register Filings rows, in its columns: every band record once, its own values, "—" where the record has
 * none, and the Finding Reference of each finding the Findings sheet prints that answers it (findingReferences), "—" where
 * none does. `printed` is the set of numbers the Findings sheet carries. PURE.
 */
export function registerFilingRows(surface, printed = null) {
  if (!surface) return null;
  const refs = surface.references ?? {};
  return surface.filings.map((f) => {
    const numbers = (refs[recordKey(f.record)] ?? []).filter((n) => !printed || printed.has(Number(n)));
    return { Trademark: f.trademark ?? '—', Owner: f.owner ?? '—', Status: f.status ?? '—', Classes: f.classes ?? '—', Territory: f.territory ?? '—',
      Filed: f.filed ?? '—', Registered: f.registered ?? '—', Record: f.record ?? '—', 'Finding Reference': numbers.length ? numbers.join(', ') : '—' };
  });
}

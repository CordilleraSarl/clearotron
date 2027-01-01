// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Clearance audit workbook renderer: findings.json (+ coverage) + the audit.md search-log -> a styled,
// four-tab .xlsx a lawyer can read (exceljs). The four tabs answer the two questions a reviewer opens the
// book with — what did you search (Summary + What was searched) and what did you conclude about each finding
// (Findings + Coverage & gaps). This is RE-PRESENTATION of data the run already assembled, not new analysis:
//   Findings          <- findings.json (one row per conflict; registrations joined, never split)
//   What was searched <- audit.md negatives (register + common-law, deduped to one row per term; where
//                        the log holds no common-law terms the sheet SAYS SO rather than omitting them)
//   Coverage & gaps   <- findings.json coverage[]
//   Summary           <- front-matter + the verdict + the coverage caveat + counts derived from the above
// The internal machinery the old six-tab book leaked (receipts / lint / tripwires / HTTP / cache / quadrant
// coordinates / meters) is DROPPED — but nothing lawyer-relevant is lost: the register-record fetch log
// becomes the "Record retrieved?" column, the confidence downgrades become the "from source / our read" tags,
// and any still-open integrity item becomes a plain line in Coverage & gaps + the Summary caveat. An
// ADVISORY gate (validateAudit) runs AFTER the workbook is written and only reports findings (e.g. banned
// vocabulary reaching a lawyer-visible cell) for the driver to log — it never suppresses the deliverable.
// exceljs is loaded lazily so this delivery-only dep can never break the driver's import.

import { BRAND, WORKBOOK_COLOURS as WB } from '../../shared/brand.mjs';
import { meterEvidence } from './evidence-words.mjs';
import { WORKBOOK as W, WORKBOOK_LABELS as LABELS } from './strings.mjs';
import { projectAssessmentField } from '../findings-model.mjs';
import { inputsLine } from '../framework-method.mjs';
import { deliveryVocabViolations } from '../predelivery-lint.mjs';
import { coverageUnitLabel } from '../coverage-ledger.mjs';
import { leftOpenFold } from './render.mjs';   // the gaps the report lists under Left open, one list for every surface
import { followUpKindsFrom } from '../follow-up-twins.mjs';
import { keyCountryOrder, listedConflicts, placeCodes } from './conflict-countries.mjs';   // where a conflict stands, as the card says it
import { regionName } from './regions.mjs';
import { registerFilingRows, FILING_COLUMNS } from './group-entries-surface.mjs';

const HEAD_FILL = WB.headerFill;
// plain-English coverage-state fills (the state words are relabelled for the reader; the fills key off them).
const STATE_FILL = { [W.state.clean]: WB.stateClean, [W.state.limited]: WB.stateLimited, [W.state.open]: WB.stateOpen, [W.state.note]: WB.stateNote };
const WIDE = {
  // Summary
  'Field': 26, 'Value': 96,
  // Findings
  '#': 5, 'Conflicting mark': 30, 'Owner': 40, 'Country': 22, 'Source': 14, 'Class': 12,
  'Registration(s)': 30, 'Status & key dates': 26, 'Record retrieved?': 30, 'Risk band': 14,
  'How we treated it': 40, 'Mark similarity': 18, 'Goods proximity': 18, 'Use': 16, 'Enforcer': 18, 'Link': 40,
  // What was searched. 'Result' is also the Knockout's Negative Results column, which holds a sentence.
  'Search term / variant': 40, 'Scope': 20, 'Result': 40, 'Outcome': 24, 'Note': 60,
  // Coverage & gaps
  'Area': 40, 'State': 12, 'What was done': 60, "What's left": 60,
  // The Knockout's sheets (knockout.mjs), whose long text wrapped in the 16-wide default: Findings, Negative Results,
  // Audit Trail and Working Notes. One table for both workbooks, so a header means one width wherever it appears.
  'Mark': 40, 'Finding Name': 40, 'Band': 40, 'Type': 40, 'Net': 60, 'Basis': 60, 'Evidence': 60,
  'Search Term': 40, 'Source / Context': 40, 'Notes': 60, 'Result Summary': 60,
  // A finding reference is the mark and the range of its ordinals, so it is as long as the mark.
  'Finding Reference': 40,
  // Register Counts and Register Filings: a worldwide scope's list of codes, the forms a close count was taken over,
  // a filing's mark, the form it matched, its classes and its record's address.
  'Territories': 60, 'Close variation forms': 60, 'Register': 24,
  'Matched form': 40, 'Trademark': 40, 'Classes': 40, 'Record': 60,
};
const width = h => WIDE[h] || 16;

// ── banned internal vocabulary — no lawyer-visible cell, header, or tab name may contain any of these ──────
// Exported so the OTHER delivery surface (the cover note) is judged by the same list its own tests run:
// the two surfaces enumerate the same machine-check lines, and a vocabulary rule that only one of them
// knows about is how the raw engine detail reached both in the first place.
export const BANNED = /\b(receipts?|lint|tripwires?|composite|quadrants?|scatter|coordinates?|https?|cache|has_more|meters?)\b/i;

// A10 rows are composed by predelivery-lint's projection table. If a caller hands this module a check
// object instead of a projected line, the row says nothing rather than saying the engine's words.
const A10_UNPROJECTED = W.checkNotPassed;
// The Summary rows A10 owns. validateAudit holds these to a HARD standard (see there) — the general
// BANNED scan over every cell stays advisory, because archived model-authored prose legitimately trips
// it and a republish must not lose its workbook over a word in a finding.
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const A10_FIELD_RE = new RegExp(`^(?:${reEscape(W.summary.checksFlagged)}|\\s+${reEscape(W.summary.check)} \\d+)$`);

// plainNote: fold the raw spine/model prose that reaches a reader cell down to plain English — strip markdown
// emphasis and rewrite the few engineering phrases that leak through the search log ("has_more:false"). The
// validateAudit gate is the backstop; this is the routine cleaner so the gate stays quiet on normal runs.
function plainNote(s) {
  return String(s ?? '')
    .replace(/\*\*/g, '')
    .replace(/has_more\s*:?\s*false/gi, 'completion')
    .replace(/\bhas_more\b/gi, 'enumeration')
    .replace(/\s+/g, ' ')
    .trim()
    // A note that opens with the ledger's state word opens with the report's instead (2026-11-18).
    .replace(/^coverage-limited — /, 'Partially covered — ')
    .replace(/^deferred — /, 'Not searched — ');
}

// A run stores its slice labels in the words of the build that wrote them, and both workbooks copy them into
// cells. Every cell says "main register search", as the workbook's own words do (2026-11-18). Lower case
// only, as readerWords: a capitalised word is a name and stays as written.
const inCellWords = (v) => (typeof v === 'string' ? v.replace(/\bmain register sweep\b/g, 'main register search') : v);

// a column is "empty" only when NO data row fills it. Dropping such a column honours the spec's
// "no dead schema" by construction (a common-law-only run simply omits Class / Registration(s) rather
// than shipping them blank) AND means the workbook never carries an empty column to trip a gate on.
// The drop is safe because every styleRow DECLARES the column it reads — it is handed the surviving
// column set and checks it — NOT because the styled columns are always populated. They are not, and
// the older claim here that they were (Link, Risk band, State, Field, Scope, Result "always populated,
// so never drop") cost a delivery: on a run whose search terms carried no class token, Scope was empty
// on all 17 rows and was dropped, and exceljs resolves an unknown `getCell('Scope')` KEY as a column
// LETTER — "Out of bounds. Excel supports columns from 1 to 16384" (col-cache l2n). buildAudit threw
// before it reached writeFile, the caller's last-resort catch swallowed the message, and the run
// delivered with no workbook at all. Link is the same shape and still reachable: a findings set whose
// every source carries no resolved link drops the Link column the Findings styler reads.
const cellEmpty = v => v == null || (typeof v === 'object'
  ? !(v.text ?? v.hyperlink ?? (v.richText || []).map(r => r.text).join('')) : !String(v).trim());
const nonEmptyColumns = (columns, rows) =>
  columns.filter(h => rows.some(r => !cellEmpty(r[h])));

export function addSheet(wb, name, columns, rows, styleRow) {
  // The tab and its headers read as the catalogue says; the code builds the rows on the keys.
  const ws = wb.addWorksheet(LABELS.sheets[name] ?? name, { views: [{ state: 'frozen', ySplit: 1 }] });
  const cols = nonEmptyColumns(columns, rows);
  columns = cols.length ? cols : columns;   // never drop EVERY column (empty sheet keeps its headers)
  ws.columns = columns.map(h => ({ header: LABELS.columns[h] ?? h, key: h, width: width(h) }));
  const kept = new Set(columns);            // what SURVIVED the drop — the set every styler is held to
  const hr = ws.getRow(1);
  hr.eachCell(c => {
    c.font = { bold: true, color: { argb: WB.headerText } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HEAD_FILL } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  hr.height = 26;
  for (const r of rows) {
    const row = ws.addRow(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, inCellWords(v)])));
    row.alignment = { vertical: 'top', wrapText: true };
    // a styler gets the written row, its SOURCE data, and the surviving columns. Each states its own
    // precondition against `kept`, so a dropped column makes that one rule a no-op and leaves every
    // other rule — and any genuinely wrong cell reference — still loud.
    if (styleRow) styleRow(row, r, kept);
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

// ── shared derivations ──────────────────────────────────────────────────────────────────────────────────

// source_type -> the plain word a lawyer reads. A register finding never wears a common-law label and back.
const sourceWord = st => /^register/.test(st) ? 'Register'
  : /^case-law/.test(st) ? W.sourceLayer.caseLaw
    : /marketplace/.test(st) ? W.sourceLayer.marketplace
      : /^common-law/.test(st) ? W.sourceLayer.web
        : st ? W.sourceLayer.web : '';

// /mark/ca/1693383 -> country "CA", number "1693383", "CA 1693383". Absent/odd shapes fall back gracefully.
const uriCountry = uri => (String(uri || '').match(/\/mark\/([a-z]{2})\//i)?.[1] || '').toUpperCase();
const uriNumber = uri => String(uri || '').match(/\/mark\/[a-z]{2,6}\/(.+)$/i)?.[1] || String(uri || '');
const regLabel = uri => { const c = uriCountry(uri); const n = uriNumber(uri); return c ? `${c} ${n}` : n; };

// THE CELL SAYS WHAT THE PAGE SAYS: the token, and the meter's evidence in the report's own words
// (evidence-words.mjs). An unknown value nobody checked reads "not checked" where the page has no word for it.
export const meterCell = (m, driver) => {
  if (!m || !m.token) return '';
  const word = meterEvidence(driver, m) || (m.token === 'unknown' && driver !== 'mark_similarity' ? W.notChecked : '');
  return `${m.token}${word ? ` · ${word}` : ''}`;
};

// disposition -> the plain "how we treated it" sentence.
const TREATMENT = W.treatment;
const treatmentCell = f => f?.disposition === 'withdrawn'
  ? W.withdrawn(plainNote(f.withdrawn_reason) || W.noReasonRecorded)
  : (f?.isContextNote ? W.contextNote : (TREATMENT[f?.disposition] || ''));

// Record retrieved? — the plain-English state of the register-record fetch for a finding, from the per-URI
// fetch-state map ({retrieved | failed | not-attempted}). A common-law finding (no registrations) is
// "n/a — live listing"; a failed fetch is VISIBLY unverified, never presented as confirmed.
export function retrievedCell(f, fetchState) {   // @internal — driven by its test
  const regs = f?.owner?.registrations || [];
  if (!regs.length) return W.liveListing;
  const st = uri => (fetchState && fetchState[String(uri || '').toLowerCase()]) || 'not-attempted';
  const states = regs.map(r => st(r.uri));
  if (states.every(s => s === 'retrieved')) return W.retrieved;
  const anyRead = states.some(s => s === 'retrieved');
  const anyFailed = states.some(s => s === 'failed');
  // no leg read: a fetch that FAILED (a 404) makes the registry values unverified — say so visibly; a leg
  // simply never pulled (off-field context) is the softer "not individually retrieved".
  if (!anyRead) return anyFailed ? W.notRetrievedUnverified : W.notIndividuallyRetrieved;
  // mixed — spell out which country legs were retrieved and which were not ("CA retrieved; US/AU not retrieved").
  const read = regs.filter(r => st(r.uri) === 'retrieved').map(r => uriCountry(r.uri)).filter(Boolean);
  const missing = regs.filter(r => st(r.uri) !== 'retrieved').map(r => uriCountry(r.uri)).filter(Boolean);
  const parts = [];
  if (read.length) parts.push(W.countriesRetrieved(read.join('/')));
  if (missing.length) parts.push(W.countriesNotRetrieved(missing.join('/')));
  return parts.join('; ') || W.notIndividuallyRetrieved;
}

// Status & key dates — a single representative line from the first registration whose record was read.
function statusDatesCell(f) {
  const regs = f?.owner?.registrations || [];
  const r = regs.find(x => x && (x.status || x.filed || x.expiry)) || null;
  if (!r) return '';
  return [r.status, r.filed && `filed ${r.filed}`, r.expiry && `exp ${r.expiry}`].filter(Boolean).join(' · ');
}

// Class — union of the bound registration classes, or blank for a common-law finding.
function classCell(f) {
  const cls = new Set();
  for (const r of (f?.owner?.registrations || [])) for (const c of (r.classes || [])) cls.add(String(c));
  return [...cls].join(', ');
}

const FINDING_COLS = ['#', 'Conflicting mark', 'Owner', 'Country', 'Source', 'Class', 'Registration(s)',
  'Status & key dates', 'Record retrieved?', 'Risk band', 'How we treated it',
  'Mark similarity', 'Goods proximity', 'Use', 'Enforcer', 'Link'];

function findingRows(findings, fetchState, recordLinks = null, method = null, countryOrder = []) {
  return (findings || []).map(f => {
    const regs = f?.owner?.registrations || [];
    const ctx = !!f.isContextNote;
    return {
      '#': f.ordinal ?? '',
      'Conflicting mark': f.mark || '',
      'Owner': f.owner?.name || '',
      // THE COUNTRY CELL NAMES WHAT THE CARD NAMES, in the report's Rights-holders order: every country the finding's own
      // register records stand in, else the one place the card gives, and none for a common-law finding. A context note
      // has no card and keeps its own country.
      'Country': ctx ? (f.owner?.country || '') : placeCodes(f, countryOrder).map((c) => regionName(c)).join(' \u00b7 '),
      'Source': sourceWord(f.source?.source_type || ''),
      'Class': classCell(f),
      'Registration(s)': regs.length ? regs.map(r => recordLinks?.get(String(r.uri || '').toLowerCase())?.label || regLabel(r.uri)).join('; ') : (ctx ? '—' : W.commonLawRegistration),
      'Status & key dates': statusDatesCell(f),
      'Record retrieved?': ctx ? W.notedOnly : retrievedCell(f, fetchState),
      // where the framework states a method, its inputs ride beside the band, as on the report card
      'Risk band': f.band ? [f.band, inputsLine(method, f.inputs)].filter(Boolean).join(' · ') : '—',
      'How we treated it': treatmentCell(f),
      // context notes are NOT rated conflicts — the four drivers read n/a and the four-drivers gate skips them.
      'Mark similarity': ctx ? 'n/a' : meterCell(f.meters?.mark_similarity, 'mark_similarity'),
      'Goods proximity': ctx ? 'n/a' : meterCell(f.meters?.goods_proximity, 'goods_proximity'),
      'Use': ctx ? 'n/a' : meterCell(f.meters?.use, 'use'),
      'Enforcer': ctx ? 'n/a' : meterCell(f.meters?.enforcer, 'enforcer'),
      'Link': f.source?.resolved_link || linkCellFor(regs, recordLinks),   // the office's own page, or why there is none
    };
  });
}

// ── What was searched — one row per search, register + common-law, deduped to one row per term ────────────
const SEARCH_COLS = ['#', 'Search term / variant', 'Scope', 'Result', 'Outcome', 'Note'];

const scopeFromTerm = (term, note) => {
  const m = `${term} ${note}`.match(/cl\.?\s*[\d]+(?:\s*[,/+&]\s*[\d]+)*/i);
  return m ? m[0].replace(/cl\.?\s*/i, 'cl. ').replace(/\s+/g, ' ') : '';
};
const HITY = /similar listing|found|products found|product found|account exists|brand account found|squatted|→\s*finding/i;
// THE SEARCH LOG'S OWN WORDS FOR A HIT. `gridNegativeRows` (audit-from-spine.mjs) writes an executed grid
// cell that came back with candidates as "<n> candidate(s) reviewed", and HITY above does not match that
// wording — so every web and marketplace hit on a run with a grid read "0 — clean" / "No conflict". The
// whole cell is matched, so a register row's prose that happens to mention candidates is never read as one.
const GRID_HIT = /^\d+ candidates? reviewed$/i;
const EXCL = /excluded|dropped|off-field|out of scope|distribution-partner|relevance/i;

// THE THIRD STATE. "This could not be searched" is not "this was searched and found nothing", and
// the workbook is the document a reviewing lawyer relies on for what was searched. The word is the one the
// SAME WORKBOOK already shows a client on its Coverage & gaps tab: STATE_WORD maps the typed
// `not-searched` coverage state to "Open". Reusing it keeps one vocabulary in front of the reader instead
// of inventing a second for the same fact.
const NOT_SEARCHED_OUTCOME = W.outcome.notSearched;
const NOT_SEARCHED_RESULT = W.couldNotBeSearched;

// A row is not-searched when it SAYS SO IN A FIELD, not when its prose happens to match a pattern.
// audit-from-spine.mjs stamps `searched:false` on every gaps[] row, because that function already knows
// which arm the row came from. The prose fallback is for the REGISTER spine, whose Negative-results table
// is model-authored markdown with an open vocabulary — at least four distinct phrasings reach this
// workbook today ("NOT SEARCHED — receipt deferred", "provider-rejected on both attempts", "not executed
// — coverage-limited", "Could not be searched") and no closed set is possible. So: the flag when there is
// one, the prose only when there is not.
const NOT_SEARCHED_PROSE = /\bnot searched\b|could not be searched|not executed|provider-rejected|receipt deferred|coverage-limited/i;
const notSearched = (row, result, note) => {
  if (row?.not_searched) return true;                       // the typed marker, whichever end it came from
  return NOT_SEARCHED_PROSE.test(`${result ?? ''} ${note ?? ''}`);
};

const outcomeFor = (result, note, row = null) => {
  const t = `${result} ${note}`;
  // Ahead of everything: a query that never ran cannot be a hit, an exclusion, or a clean sweep.
  if (notSearched(row, result, note)) return NOT_SEARCHED_OUTCOME;
  if (HITY.test(t) && !/no (similar|active|products|results|relevant)/i.test(result)) return W.outcome.findings;
  if (EXCL.test(t)) return W.outcome.excluded;
  // NO CATCH-ALL. `return 'No conflict'` as a fall-through was the defect: an unknown shape resolved to
  // the most reassuring answer available, so any Result this file has never seen became a closure claim.
  // An unrecognised row now says it is unrecognised, and a human reads the Result column beside it.
  if (!String(result ?? '').trim()) return W.outcome.noConflict;
  return /^(0|no |none\b|nothing\b|clean\b)/i.test(String(result).trim()) ? W.outcome.noConflict : W.outcome.recorded;
};

// term -> did it become a surviving finding? A PROVABLE join, never a guessed number: the term shares a
// distinctive substring (>=6 chars, so the shared "nova"/"pulse" flavour words never spuriously match)
// with a finding's mark, OR index.mjs supplied a URL-join (a common-law grid hit that resolves to a
// finding's own link). A term with listings but no join is honestly "reviewed, not carried as a conflict"
// — that is exactly the NOVAPULSA / PULSE case, where the search layer surfaced listings synthesis set aside.
const alpha = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
function joinsFinding(term, findings, joinedTerms) {
  const key = String(term || '').trim().toUpperCase();
  if (joinedTerms && joinedTerms.has(key)) return true;
  const ta = alpha(term);
  if (ta.length < 6) return false;
  for (const f of (findings || [])) {
    for (const tok of String(f.mark || '').split(/[^A-Za-z0-9]+/)) {
      const a = alpha(tok);
      if (a.length >= 6 && (ta.includes(a) || a.includes(ta))) return true;
    }
  }
  return false;
}

const COMMON_LAW_SECTION = W.commonLawSection;

// register negatives are already one row per term in the spine; common-law negatives arrive per-platform and
// collapse to one row per term with a distinct-surface count (the spec's dedup). The full per-surface grid
// is the run's own artifact; this is the reader's deduped view, not a claim the surfaces went unrecorded.
// Exported for test: the three-state logic is the deliverable's own claim about what was
// searched, and it is worth asserting directly rather than only through a rendered xlsx.
export function searchRows(auditParsed, { findings = [], joinedTerms = null, registerOnly = false, registerReach = null, registerScope = null } = {}) {
  const negs = (auditParsed?.negatives || []).filter(n => (n.search_term || '').trim() && (n.search_term || '').trim() !== '—');
  const reg = negs.filter(n => n.source_layer !== 'Common-law');
  const cl = negs.filter(n => n.source_layer === 'Common-law');

  const rows = [];
  let i = 0;
  const push = r => rows.push({ '#': ++i, ...r, Result: readerWords(r.Result), Note: readerWords(r.Note) }); // plain words, after each branch below has classified its row from the engine's own

  if (reg.length) {
    // THE REGISTER'S HEAD STATES THE SERVICE'S REACH, from the answer the run recorded beside its coverage line
    // (`register_reach` in the scope facts), so the two cannot disagree. An order that names its countries reads
    // "REGISTER" alone, and its rows say where (owner, 2026-11-19). A worldwide run that recorded no reach, or a
    // run whose record cannot say, keeps the head it always had.
    const head = registerReach ? W.registerSectionReach(registerReach.service, registerReach.offices)
      : registerScope === 'named' ? W.registerSectionNamed : W.registerSection;
    push({ 'Search term / variant': head, Scope: '', Result: '', Outcome: '', Note: '', _section: true });
    for (const n of reg) {
      const note = plainNote(n.notes);
      push({
        'Search term / variant': plainNote(n.search_term), Scope: scopeFromTerm(n.search_term, note),
        Result: plainNote(n.result) || '—', Outcome: outcomeFor(n.result, note, n), Note: note,
      });
    }
  }

  if (cl.length) {
    // group by term, preserving first-seen order; aggregate surfaces + whether any surface produced a hit.
    const order = [];
    const byTerm = new Map();
    for (const n of cl) {
      const key = (n.search_term || '').trim();
      if (!byTerm.has(key)) { byTerm.set(key, { plats: new Set(), results: new Set(), notes: [], gaps: new Set(), gapReasons: new Map() }); order.push(key); }
      const g = byTerm.get(key);
      if (n.platform) g.plats.add(n.platform);
      if (n.result) g.results.add(n.result);
      if (n.notes) g.notes.push(plainNote(n.notes));
      // — the surfaces that could NOT be searched are counted separately from the ones that came back
      // empty. The dedup unions results across platforms, so one gapped surface among many used to vanish
      // entirely into a term-level "0 — clean".
      // — THE REGISTER'S OWN WORDS, KEPT. A surface that could not be searched arrives here with the
      // reason it gave (`audit-from-spine` puts the gap's `error` into `notes`), and this row used to
      // record only that it was a gap. So a query a provider REFUSED — "content policy (HTTP 400)" —
      // and one that was simply never run rendered as the same sentence, and the reason was in the
      // workbook's hand the whole time. `audit.md` kept it; this file dropped it.
      if (notSearched(n, n.result, n.notes)) {
        const surface = n.platform || '?';
        g.gaps.add(surface);
        const said = plainNote(n.notes || '').trim();
        if (said) g.gapReasons.set(surface, said);
      }
    }
    push({ 'Search term / variant': COMMON_LAW_SECTION, Scope: '', Result: '', Outcome: '', Note: '', _section: true });
    for (const term of order) {
      const g = byTerm.get(term);
      const results = [...g.results];
      const anyHit = results.some(r => (HITY.test(r) || GRID_HIT.test(String(r).trim())) && !/^no /i.test(r));
      const n = g.plats.size;
      const scope = n ? W.surfaces(n) : '';
      // the deduped row lost its per-surface detail (that lives in the run's own grid); the Note states the
      // honest aggregate — how wide the sweep ran and where any hit went — never one cherry-picked surface
      // receipt (which, on a hit term, would read as "nothing found" beside a "found" result).
      const joined = anyHit && joinsFinding(term, findings, joinedTerms);
      // THREE STATES, not two. `anyHit` is a boolean, so "searched, nothing there" and "the search
      // errored" landed in the same arm and the row read `0 — clean` / `No conflict` / `no listing found`
      // — three separate claims that the term was searched and came back empty, for a term that was not
      // searched at all. The gap count is carried beside the hit flag, never folded into it.
      const gaps = [...g.gaps];
      const ran = Math.max(0, n - gaps.length);
      // A REFUSAL AND A DROP ARE DIFFERENT FACTS, and only one of them is about the register. Where the
      // surface said why, its words are quoted; where nothing was recorded, the row says that instead of
      // implying a reason it does not have. A reader deciding whether to re-run needs to know which:
      // a content-policy refusal will refuse again, a query that never ran may simply run.
      const said = gaps.map((s) => [s, g.gapReasons.get(s)]).filter(([, r]) => r);
      const silent = gaps.filter((s) => !g.gapReasons.has(s));
      const firstFour = (list) => `${list.slice(0, 4).join(', ')}${list.length > 4 ? ', …' : ''}`;
      const reasonNote = said.length ? W.reasonsGiven(said.length, said.map(([s, r]) => `${s} — ${r}`).join('; ')) : '';
      const silentNote = silent.length && said.length ? W.someGaveNoReason(silent.length, firstFour(silent))
        : silent.length ? W.noneGaveAReason : '';
      const gapNote = gaps.length ? `${W.notClosedAcross(gaps.length, firstFour(gaps))}${reasonNote}${silentNote}` : '';
      const outcome = anyHit ? (joined ? W.outcome.findings : W.outcome.reviewed)
        : gaps.length && !ran ? NOT_SEARCHED_OUTCOME          // nothing ran at all: never a closure claim
          : gaps.length ? W.outcome.partial                   // some ran clean, some never ran: say both
            : W.outcome.noConflict;
      const across = ran ? `~${ran}` : 'the';
      const note = (anyHit
        ? (joined ? W.checkedJoined(across) : W.checkedReviewed(across))
        : ran ? W.checkedClean(ran) : W.checkedNowhere) + gapNote;
      push({
        'Search term / variant': plainNote(term), Scope: scope,
        // The all-clean row is unchanged — a workbook that annotates every clean line teaches the reader to
        // ignore the annotation. It says "of N" only when some surface did NOT run.
        Result: anyHit ? W.similarFound
          : !ran ? NOT_SEARCHED_RESULT
            : gaps.length ? W.cleanOn(ran, n) : W.clean,
        Outcome: outcome, Note: note,
      });
    }
  } else if (!registerOnly) {
    // The search log carries no per-term common-law rows, and nothing about this run records it as
    // register-only. Omitting the block leaves a sheet that READS as a complete register-only search
    // — while the same workbook's "Coverage & gaps" tab rates common-law areas (Clean, on the run
    // that produced this) and its Summary says register AND common-law were searched. One tab would
    // certify coverage the other shows no search for. So the sheet STATES what it cannot evidence:
    // absence read as success is the exact failure this surface exists to prevent, and a gap the
    // reader can see is worth more than a tab that quietly looks complete. The row claims nothing
    // about what ran — only what this run's own search log does and does not hold.
    push({ 'Search term / variant': COMMON_LAW_SECTION, Scope: '', Result: '', Outcome: '', Note: '', _section: true });
    push({
      'Search term / variant': W.unlogged.term,
      Scope: '', Result: W.unlogged.result, Outcome: W.unlogged.outcome,
      Note: W.unlogged.note,
      _commonLawUnlogged: true,
    });
  }
  return rows;
}

// ── Coverage & gaps ─────────────────────────────────────────────────────────────────────────────────────
const COVERAGE_COLS = ['Area', 'State', 'What was done', "What's left"];
const STATE_WORD = { 'confirmed-clean': W.state.clean, 'coverage-limited': W.state.limited, open: W.state.open, 'not-searched': W.state.open, note: W.state.note };
// A coverage row is open where this tab shows it Open or Limited. The Summary's count and its caveat read the same
// rule, so a not-searched row, shown Open here, is never left out of the count the Summary leads with.
const isOpenCoverage = (c) => STATE_WORD[c?.state] === W.state.open || STATE_WORD[c?.state] === W.state.limited;

// split a coverage note into "what was done" / "what's left" at its natural prose seam. Open/limited areas
// describe the residual after a "; " or " — "; a clean area is all done and has nothing left.
function splitCoverageNote(note, state) {
  const n = plainNote(note);
  if (!n) return { done: '', left: '' };
  if (state === W.state.clean) return { done: n, left: '—' };
  const seam = n.search(/\s—\s|;\s/);
  if (seam > 0) {
    const done = n.slice(0, seam).trim();
    const left = n.slice(seam).replace(/^\s*(—|;)\s*/, '').trim();
    return { done, left: left || '—' };
  }
  // no clean seam — a residual-describing note reads as "what's left"; a clean note reads as "what was done".
  return state === W.state.open || state === W.state.limited ? { done: '', left: n } : { done: n, left: '—' };
}

// The two cells a coverage row's words go in.
function coverageCells(c, state) {
  // A row that says which cell its words belong in is not split: a reading turn's reason is one sentence,
  // and cut at its first `;` it read as half done and half left.
  return ('done' in c || 'left' in c)
    ? { done: plainNote(c.done ?? ''), left: plainNote(c.left ?? '') || '—' }
    : splitCoverageNote(c.note, state);
}

// `folded` is each written row the report prints in place of Follow-up rows, with those rows (buildAudit).
function coverageRows(coverage, folded = new Map()) {
  return (coverage || []).map(c => {
    const state = STATE_WORD[c.state] || W.state.note;
    const { done, left } = coverageCells(c, state);
    // A row's `detail` is the list its note counts, such as the territories a script's search did not complete in: it
    // is printed under the note, as the report prints it.
    const detail = Array.isArray(c.detail) && c.detail.length ? `\n${c.detail.map(plainNote).join(', ')}` : '';
    // What a folded Follow-up row says that this row does not, the reason its search did not complete, follows.
    const carried = (folded.get(c) ?? []).map((f) => coverageCells(f, STATE_WORD[f.state] || W.state.note).left)
      .filter((l, i, all) => l && l !== '—' && !left.includes(l) && all.indexOf(l) === i).map((l) => `\n${l}`).join('');
    // An area the engine named by its axis reads the reader's label, as the Summary's slices do.
    return { Area: plainNote(coverageUnitLabel(c.area)), State: state, 'What was done': done, "What's left": `${left}${detail}${carried}` };
  });
}

// ── Summary ─────────────────────────────────────────────────────────────────────────────────────────────
// The one-open-caveat + headline-honesty rule: the workbook must never read clean/complete while any
// coverage unit did not finish. This computes whether that condition holds and the plain caveat sentence.
function coverageOpen({ coverage = [], coverageJudgment = null, verdict = null, degradedParts = [] } = {}) {
  const openState = (coverage || []).some(isOpenCoverage) || (degradedParts || []).length > 0;
  const judgeUnsure = coverageJudgment && coverageJudgment.sufficient === false;
  const verdictCoverage = !!(verdict && verdict.kinds && verdict.kinds.coverage);
  return openState || judgeUnsure || verdictCoverage;
}

// A label under one of the Summary's headings is indented, as a spreadsheet has no other way to nest it.
const IND = '   ';
export function summaryRows(findings, coverage, fm, { mark, coverageJudgment, verdict, jurisdiction, registerOnly = false, commonLawUnlogged = false, clientGate = null, lintFailures = [], productName = null, degradedParts = [], assessmentNotCompleted = false } = {}) {
  const disp = d => findings.filter(f => f.disposition === d && !f.isContextNote).length;
  const rated = findings.filter(f => !f.isContextNote);
  // A part that failed and still shipped is open too, so the count and the caveat never read complete
  // beside its row on Coverage & gaps.
  const openCount = (coverage || []).filter(isOpenCoverage).length + (degradedParts || []).length;
  const verdictWord = (verdict && verdict.tier) || fm.overall_label || '';
  // THE ASSESSMENT NOT COMPLETED LEADS. With no assessment there is no verdict, no rated finding and no count of
  // them: the Summary says first what was left open, in the shipped gap row's own words, and prints no row whose
  // value would be a rating or a zero read as a result.
  // The shipped gap row for the Findings part, whose area is the deferral row's own: "Follow-up / Findings".
  const notCompletedRow = assessmentNotCompleted ? (degradedParts || []).find(d => /(^|\/ )Findings$/.test(String(d?.area ?? ''))) : null;
  const caveat = (notCompletedRow && plainNote(notCompletedRow.note)) || plainNote(coverageJudgment?.reason) ||
    (coverage || []).find(isOpenCoverage)?.note ||
    (degradedParts || [])[0]?.note ||
    W.summary.nothingOpen;

  const rows = [
    // — THE WORKBOOK NAMES THE SAME PRODUCT ITS REPORT DOES. This title was the literal
    // "Preliminary clearance — audit" on every run, so a Knockout search's workbook and a Full country
    // search's workbook carried one name between them, and neither matched the masthead of the report
    // they were downloaded from. The workbook is a delivery surface: its link rides the same cover note
    // that reaches a client principal. Null ⇒ the neutral title, never a product the run did not run.
    { Field: productName ? W.summary.title(productName) : W.summary.titleWithoutProduct, Value: W.summary.subtitle, _title: true },
    { Field: '', Value: '' },
    { Field: W.summary.mark, Value: mark || fm.title || '' },
    { Field: W.summary.matter, Value: fm.matter || '' },
    { Field: W.summary.classes, Value: fm.classes || '' },
    // compute-don't-author (PR-4, review issue 2): the driver-computed per-class register-coverage
    // line (scope-facts.mjs → `coverage_line:` front-matter) renders here so the workbook's headline
    // carries the honest per-class proportion ("Class 30: 76 of 99 slices fully searched — the
    // remaining 23 are non-Latin script forms", the spec-B4 plain form) beside the bare class
    // numbers. Conditional on the fm key: a republished ARCHIVED workbook (whose front-matter never
    // carried coverage_line) must not grow rows.
    ...(fm.coverage_line ? [{ Field: W.summary.registerCoverage, Value: fm.coverage_line }] : []),
    { Field: W.summary.jurisdiction, Value: jurisdiction || '' },
    { Field: W.summary.searched, Value: fm.searched || fm.run || '' },
    // The old single row printed the severity TIER under the label "Verdict" (a reader saw
    // "Verdict: High" — vocabulary conflation). With a composed statement the summary carries two
    // labelled rows: the band word and THE one risk statement. A legacy run (no statement) keeps its
    // single original row byte-identically — a republished archived workbook must not grow rows.
    ...(assessmentNotCompleted ? []
      : verdict && verdict.statement
        ? [{ Field: W.summary.riskBand, Value: verdictWord }, { Field: W.summary.verdict, Value: verdict.statement, _verdict: true }]
        : [{ Field: W.summary.verdict, Value: verdictWord, _verdict: true }]),
    { Field: W.summary.checkFirst, Value: caveat, _caveat: true },
    // The gap "What was searched" had to DECLARE rather than list, said again where the reader starts.
    // It is set when that sheet found no per-term common-law rows on a run nothing records as
    // register-only, and it exists because the only signal for this used to be an advisory line on
    // stdout: the run that hit it delivered a workbook-less report and the sheet's own gate finding
    // ("no common-law block") reached no reader at all. Same rule as the A10 rows below — the workbook
    // is the QC record the reviewing lawyer keeps, so a flag that matters to the reading belongs on it.
    //
    // This is the ONE place the module deliberately breaks its own archived-republish rule, so it is
    // worth naming what it costs. Absent ⇒ no row, so a run whose log did carry its common-law terms
    // is byte-identical (checked cell-by-cell against a full clearance run's archived artifacts). A
    // run in THIS state does grow rows on republish — and should: its old workbook either did not
    // exist, because the same defect threw before writeFile, or it silently read as a complete
    // register-only search. Reproducing that byte-for-byte would be reproducing the defect.
    ...(commonLawUnlogged
      ? [{ Field: W.summary.commonLaw, Value: W.summary.commonLawUnlogged, _caveat: true }]
      : []),
    // ONE report: the machine-QC checks enumerate their failures HERE — the
    // workbook is where they live now, and they decide nothing about who may read the report. The old
    // "⛔ Not released to the client" delivery language is retired with the split it narrated. Reasons
    // are the checks' own plain-language lines (no internal vocabulary); plainNote() folds any
    // engineering residue. No failed checks ⇒ no row, byte-identical workbook (archived republish safe).
    ...(clientGate && clientGate.released === false
      ? [{ Field: W.summary.machineQc, Value: W.summary.machineQcFailed((clientGate.reasons ?? []).length || W.summary.someChecks, ((clientGate.reasons ?? []).map(r => plainNote(r)).join(' · ')) || W.summary.checksNotEvaluated), _caveat: true }]
      : []),
    // A10 (addendum 2026-07-30) — the failing predelivery machine checks, ENUMERATED, whether or not
    // the gate closed: the workbook is the QC record the reviewing lawyer keeps, and a defect that
    // lived only in a _driver sink was a flag nobody read. One row per line. Empty ⇒ no rows — a clean
    // or archived-republish workbook never grows a header for nothing.
    // `lintFailures` is a string[] of ALREADY-PROJECTED lawyer lines (predelivery-lint
    // deliveryFlagLines, applied by publish/index.mjs). It is deliberately NOT the check objects: the
    // workbook is a delivery surface — its download link rides in the cover note that reaches a client
    // principal — so the raw `detail` may not arrive here at all, and a caller that passes a check
    // object gets a neutral row rather than that object's prose. validateAudit holds the same line.
    ...(Array.isArray(lintFailures) && lintFailures.length
      ? [{ Field: W.summary.checksFlagged, Value: W.summary.checksFlaggedCount(lintFailures.length), _caveat: true },
         ...lintFailures.map((f, i) => ({ Field: `${IND}${W.summary.check} ${i + 1}`, Value: plainNote(typeof f === 'string' ? f : A10_UNPROJECTED), _caveat: true }))]
      : []),
    { Field: '', Value: '' },
    { Field: W.summary.byTheNumbers, Value: '', _head: true },
    ...(assessmentNotCompleted ? [] : [
      { Field: `${IND}${W.summary.findingsRated}`, Value: String(rated.length) },
      { Field: `${IND}${W.summary.onField}`, Value: String(disp('adversarial')) },
      { Field: `${IND}${W.summary.distinguished}`, Value: String(disp('distinguished')) },
      { Field: `${IND}${W.summary.offField}`, Value: String(disp('off-field')) },
    ]),
    { Field: `${IND}${W.summary.areasAssessed}`, Value: String((coverage || []).length) },
    { Field: `${IND}${W.summary.openOrLimited}`, Value: String(openCount) },
    { Field: '', Value: '' },
    { Field: W.summary.howToRead, Value: '', _head: true },
    ...(assessmentNotCompleted ? []
      : [{ Field: `${IND}${W.summary.findingsTab}`, Value: W.summary.findingsTabIs }]),
    // the third form is not cosmetic. "every search we ran — register and common-law — so you can see
    // we looked everywhere" is a claim ABOUT THIS SHEET, and on a run whose common-law sweep never
    // reached the search log the sheet does not carry it, so the sentence was simply false.
    { Field: `${IND}${W.summary.searchedTab}`, Value: registerOnly
      ? W.summary.searchedTabIsRegisterOnly
      : commonLawUnlogged
        ? W.summary.searchedTabIsRegisterTerms
        : W.summary.searchedTabIsEverything },
    { Field: `${IND}${W.summary.coverageTab}`, Value: W.summary.coverageTabIs },
    { Field: `${IND}${W.summary.evidenceTags}`, Value: W.summary.evidenceTagsAre },
    { Field: `${IND}${W.summary.recordRetrieved}`, Value: W.summary.recordRetrievedIs },
  ];
  return rows;
}

// ── The STRUCTURED v5 rows, rendered as rows ────────────────────────────────────────────────────────────
// The report (frozen renderer) receives the deterministic string projection; the WORKBOOK is the surface
// that renders the typed rows themselves — per-class, per-market, the counter-registration list, the
// coverage-judgment slices and the corrections attestation. All three helpers are ADDITIVE AND
// CONDITIONAL on the structured forms being present: a legacy (string-form / row-less) record produces
// ZERO rows, so a republished archived workbook stays byte-identical.
function assessmentSummaryRows(ma) {
  if (!ma || (typeof ma.distinctiveness !== 'object' || ma.distinctiveness === null)
    && (typeof ma.connotation !== 'object' || ma.connotation === null)) return [];
  const rows = [{ Field: '', Value: '' }, { Field: W.markItself, Value: '', _head: true }];
  const field = (label, v) => {
    if (v == null) return;
    rows.push({ Field: `   ${label}`, Value: plainNote(projectAssessmentField(v)) });
    if (typeof v !== 'object') return;
    for (const r of (Array.isArray(v.per_class) ? v.per_class : []))
      rows.push({ Field: `      ${W.perClass(String(r.class).trim())}`, Value: plainNote(r.note) });
    for (const r of (Array.isArray(v.per_market) ? v.per_market : []))
      rows.push({ Field: `      ${plainNote(r.market)}`, Value: plainNote(r.note) });
    for (const r of (Array.isArray(v.counter_registrations) ? v.counter_registrations : []))
      rows.push({ Field: `      ${W.coexistingRegistration}`, Value: plainNote([r.mark, r.uri, r.owner, r.note].filter(Boolean).join(' — ')) });
  };
  field(W.distinctiveness, ma.distinctiveness);
  field(W.connotation, ma.connotation);
  return rows.length > 2 ? rows : [];
}
function coverageJudgmentSummaryRows(cj) {
  const rows = Array.isArray(cj?.rows) ? cj.rows : [];
  if (!rows.length) return [];
  return [{ Field: '', Value: '' }, { Field: W.howCoverageWasJudged, Value: '', _head: true },
    ...rows.map((r) => ({ Field: `   ${plainNote(r.areaLabel || r.area)}`, Value: plainNote(r.note) }))];
}
function correctionsSummaryRows(c) {
  const entries = Array.isArray(c?.entries) ? c.entries : [];
  if (!entries.length) return [];
  return [{ Field: '', Value: '' }, { Field: W.correctionsApplied, Value: '', _head: true },
    ...entries.map((r) => ({ Field: `   ${plainNote(r.entity)}`, Value: plainNote([r.disposition, r.note].filter(Boolean).join(' — ')) }))];
}

/**
 * Build the four-tab clearance audit workbook (Summary · Findings · What was searched · Coverage & gaps).
 * @param {object}  contract       parsed findings.json + sidecars: {findings, coverage, coverageJudgment,
 *                                  contextNotes, fetchState, verdict, jurisdiction}
 * @param {object}  auditParsed    parseAudit(audit.md) — the search log (negatives + audit trail)
 * @param {string}  outPath        .xlsx destination
 * @param {string}  mark           the mark text (fm.title fallback)
 * @param {object}  fm             report front-matter
 */
export async function buildAudit(contract, auditParsed, outPath, mark = '', fm = {}) {
  const ExcelJS = (await import('exceljs')).default;   // lazy — see header note
  const wb = new ExcelJS.Workbook();
  wb.creator = BRAND.name;
  wb.created = new Date(0); // deterministic

  // EVERY GAP THE REPORT LEAVES OPEN IS ON THIS SHEET, ONCE (design, 2026-11-20). The report's Left open list is the
  // run's open coverage rows, which this sheet already prints, and the local-script gaps the report composes from the
  // search record. A gap is added only where no coverage row already says it, word for word; the Summary's count and
  // caveat read the added rows like any other.
  //
  // A FOLLOW-UP ROW THE REPORT FOLDS INTO ITS WRITTEN TWIN IS FOLDED HERE TOO (design, 2026-11-21), by the report's own
  // rule (leftOpenFold), so the sheet prints that gap once, as the twin. What only the Follow-up row says stays on the
  // twin's row. A Follow-up row the report prints, with a different scope or no twin, stays its own row.
  const recorded = contract?.coverage || [];
  const { rows: leftOpen, twins } = leftOpenFold({ coverage: recorded, localScripts: contract?.localScripts ?? null,
    followUpKinds: followUpKindsFrom(contract?.followUpKinds) });
  const folded = new Map();
  for (const [followUp, twin] of twins) folded.set(twin, [...(folded.get(twin) ?? []), followUp]);
  const listed = [...recorded, ...leftOpen.filter((r) => !recorded.some((c) => c?.area === r?.area && c?.note === r?.note))];
  const coverage = listed.filter((c) => !twins.has(c));
  const coverageJudgment = contract?.coverageJudgment || null;
  const verdict = contract?.verdict || null;
  const fetchState = contract?.fetchState || {};
  const jurisdiction = contract?.jurisdiction || '';
  // The parts that failed and still shipped, as the shipped deferral row composes them at delivery. A part
  // whose row the report's own coverage already carries, word for word, is that row: printed once, folded or not.
  const degradedParts = (contract?.degradedParts || [])
    .filter((d) => !listed.some((c) => c?.area === d?.area && c?.note === d?.note));

  // context notes (famous-mark neighbours) ride the Findings tab as explicitly-not-rated rows, so the book
  // holds exactly four tabs and the "never dropped" promise still holds.
  const contextNotes = (contract?.contextNotes || []).map((n, i) => ({
    ordinal: '·', mark: n.mark || '', owner: { name: n.owner || '', country: n.country || '', registrations: [] },
    source: { source_type: n.source_type || 'common-law-web', resolved_link: n.link || n.url || '' },
    isContextNote: true,
  }));
  const findings = [...(contract?.findings || []), ...contextNotes];
  // The report's order of countries, read from the conflicts its Rights-holders list shows (conflict-countries.mjs).
  const countryOrder = keyCountryOrder(listedConflicts(contract?.findings, fm?.title ?? mark));

  // The search rows are assembled BEFORE the Summary, because the Summary has to be able to say what
  // this sheet could not evidence: where the run's search log holds no per-term common-law rows the
  // sheet declares the gap instead of listing the sweep, and the Summary carries the same statement.
  const registerOnly = contract?.registerOnly === true;
  const joinedTerms = contract?.commonLawJoinedTerms instanceof Set ? contract.commonLawJoinedTerms
    : Array.isArray(contract?.commonLawJoinedTerms) ? new Set(contract.commonLawJoinedTerms.map(s => String(s).toUpperCase())) : null;
  const searched = searchRows(auditParsed, { findings: contract?.findings || [], joinedTerms, registerOnly, registerReach: contract?.registerReach ?? null, registerScope: contract?.registerScope ?? null });
  const commonLawUnlogged = searched.some(r => r._commonLawUnlogged);

  // 1 · Summary
  addSheet(wb, 'Summary', ['Field', 'Value'],
    [...summaryRows(findings, coverage, fm, { mark, coverageJudgment, verdict, jurisdiction, registerOnly, commonLawUnlogged, clientGate: contract?.clientGate ?? null, lintFailures: contract?.lintFailures ?? [], productName: contract?.productName ?? null, degradedParts, assessmentNotCompleted: contract?.assessmentNotCompleted === true }),
      // The structured v5 rows (mark assessment / coverage-judgment slices / corrections
      // attestation) render as ROWS here; the report carries only their string projection. All three
      // are empty on legacy records, so a republished archived workbook never grows rows.
      ...assessmentSummaryRows(contract?.markAssessment ?? null),
      ...coverageJudgmentSummaryRows(coverageJudgment),
      ...correctionsSummaryRows(contract?.corrections ?? null)],
    (row, _d, kept) => { if (kept.has('Field')) row.getCell('Field').font = { bold: true }; });

  // 2 · Findings — one row per conflict; registrations joined; provenance folded into the driver tags.
  addSheet(wb, 'Findings', FINDING_COLS, findingRows(findings, fetchState, contract?.recordLinks instanceof Map ? contract.recordLinks : null, contract?.frameworkMethod ?? null, countryOrder), (row, _d, kept) => {
    if (kept.has('Link')) {
      const link = row.getCell('Link');
      const url = String(link.value || '').trim();
      if (/^https?:\/\//i.test(url)) { link.value = { text: W.view, hyperlink: url }; link.font = { color: { argb: WB.link }, underline: true }; }
    }
    if (kept.has('Risk band')) {
      const band = row.getCell('Risk band');
      if (String(band.value || '').trim() && band.value !== '—') { band.font = { bold: true }; band.alignment = { horizontal: 'center', vertical: 'top' }; }
    }
  });

  // 3 · What was searched — register + common-law, deduped; section header rows shaded. The header rows
  // are identified by the flag the row already carries, not re-derived from three of its cells: the
  // re-derivation needed Scope and Result to exist, which on a sparse run they do not.
  addSheet(wb, 'What was searched', SEARCH_COLS, searched, (row, data) => {
    if (data?._section) row.eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WB.sectionFill } }; });
  });

  // 4 · Coverage & gaps — the honest completeness ledger, state coloured.
  // ── A CONDITION THAT REACHED NO PAGE IS A GAP, AND IT BELONGS ON THE GAPS SHEET ──────────────────
  //
  // A report republished from a run recorded before conditions carried two texts can hold a condition
  // whose reader-facing sentence was never stored and cannot be composed. It is dropped rather than
  // printed in the engine's own words, and a drop nobody records is the disclosure closing quietly —
  // which is worse than the sentence it replaced. Ruled 2026-09-17: one row here, one line in the run
  // record, no new wording, and delivery never fails for it.
  //
  // THE ROW IS AN ORDINARY COVERAGE ROW, built by the same function as every other, so it carries the
  // same four columns and takes the same State colour. It is not a second shape and not a new sheet.
  // The words in it are the run record's own: nothing here composes prose.
  //
  // AND THE PROBES THE RUN DECIDED ON AND DID NOT MAKE, on the same footing. The recall net's owner
  // budget drops its excess with the party and the probe id recorded; until this row the excess reached
  // no reader, so a search that decided on nineteen ownership checks and made five read as one that
  // made the checks it wanted. Same builder, same four columns, same State colour: this is not a second
  // shape and not a new sheet, and the words are the run receipt's own.
  addSheet(wb, 'Coverage & gaps', COVERAGE_COLS,
    [...coverageRows(coverage, folded), ...coverageRows(degradedParts), ...coverageRows(contract?.droppedConditions || []),
     ...coverageRows(contract?.undispatchedProbes || []), ...coverageRows(contract?.withheldFamilies || []),
     ...coverageRows(contract?.releasedFamilies || []), ...(contract?.setAside || []).map((s) => ({ Area: plainNote(coverageUnitLabel(s.area)), State: 'Note', 'What was done': plainNote(s.note) || '—', "What's left": '—' }))], (row, _d, kept) => {
    if (!kept.has('State')) return;
    const st = row.getCell('State'); const f = STATE_FILL[String(st.value).trim()];
    if (f) { st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + f } }; st.font = { bold: true }; }
  });

  // ALWAYS write the workbook — the audit .xlsx is the deliverable and must never be suppressed. The gate
  // runs AFTER the file is written, and is ADVISORY only: its findings are returned for the driver to log,
  // never a reason to drop the Excel. (A gate that deletes the artifact it was meant to protect is the bug
  // this replaced: a legitimately-sparse run — e.g. no bound Class — must still ship its workbook.)
  // Where the band shape carries the rule of one entry per later group: every band record once, under the published
  // Knockout headers, with the Finding Reference of each finding this workbook's Findings sheet prints that answers it.
  const filingRows = registerFilingRows(contract?.groupEntries ?? null, new Set((findings || []).map((f) => Number(f?.ordinal)).filter(Number.isFinite)));
  if (filingRows) addSheet(wb, 'Register Filings', [...FILING_COLUMNS], filingRows);
  await wb.xlsx.writeFile(outPath);
  const gate = validateAudit(wb, { findings, coverage, coverageJudgment, verdict, registerOnly, degradedParts, registerFilingsSheet: Boolean(filingRows),
    assessmentNotCompleted: contract?.assessmentNotCompleted === true,
    registerPublishesRecordPages: contract?.registerPublishesRecordPages ?? null });
  return {
    sheets: wb.worksheets.map(w => w.name),
    findings: findings.length,
    coverage: coverage.length,
    searched: wb.getWorksheet(LABELS.sheets['What was searched'])?.rowCount - 1 || 0,
    gateViolations: gate.violations,
  };
}

// READER_WORDS — the plain word a reader of "What was searched" gets in place of each engine word BANNED
// names. That sheet's Result and Note cells carry the search log's own prose, model-authored and already
// written on every archived run, so the words are put right where each row is written (`push` in
// `searchRows()`) instead of being left to the advisory gate. The gate still runs; a hit on this sheet is
// now a name, or a word this table is missing.
//
// Lower case only. In these cells a capitalised or upper-case word is a name — a mark, an owner, a
// platform — and a rewritten name misstates what was searched, so names stay as written. HTTP keeps to
// that rule with one exception, which is never a name: before a status code it goes in any case, so
// "provider-rejected (HTTP 429)" reads "provider-rejected (429)" while a mark called HTTP HOUSE keeps its
// name. A web address loses its scheme in any case and keeps its host and path. has_more is plainNote's.
//
// Kept down here, below every line the rest of the tree cites in this file by number.
export const READER_WORDS = W.readerWords;
const READER_WORD = new RegExp(`\\b(?:${Object.keys(READER_WORDS).join('|')})\\b`, 'gi');

function readerWords(s) {
  return String(s ?? '')
    .replace(/\bhttps?:\/\//gi, '')
    .replace(/\bhttps?\s+(?=\d{3}\b)/gi, '')
    .replace(/\bhttps?\b\s*/g, '')
    .replace(READER_WORD, (w) => (w === w.toLowerCase() ? READER_WORDS[w] : w))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * validateAudit — the build gate. Reads the assembled workbook back and asserts the spec's MUST-BE-TRUE list.
 * Returns { ok, violations[] }. Exported so tests assert the same contract the build enforces.
 */
export function validateAudit(wb, { findings = [], coverage = [], coverageJudgment = null, verdict = null, registerOnly = false,
  registerPublishesRecordPages = null, degradedParts = [], assessmentNotCompleted = false, registerFilingsSheet = false } = {}) {
  const v = [];
  const sheets = wb.worksheets.map(w => w.name);

  // 1 — exactly four tabs, the four plain names, none saying "receipts".
  // Where the band shape carries the rule of one entry per later group, its Register Filings sheet follows the four, and
  // nothing else.
  const EXPECT = ['Summary', 'Findings', 'What was searched', 'Coverage & gaps'].map((n) => LABELS.sheets[n]);
  const tabs = registerFilingsSheet ? [...EXPECT, LABELS.sheets['Register Filings']] : EXPECT;
  if (sheets.length !== tabs.length) v.push(`expected ${tabs.length} tabs, got ${sheets.length} (${sheets.join(', ')})`);
  for (const name of EXPECT) if (!sheets.includes(name)) v.push(`missing tab "${name}"`);

  // 3 — banned internal vocabulary anywhere a lawyer can see (tab name, header, or any cell).
  // A LINK IS A CITATION, NOT VOCABULARY. The sources a finding cites are URLs a lawyer clicks, and `https`
  // inside one matched the list, so every published example workbook printed an advisory about its own
  // links. The address is taken out before the scan; "HTTP 404" written as prose is still found.
  const scan = (txt, where) => {
    const words = txt == null ? null : String(txt).replace(/\bhttps?:\/\/[^\s<>"')\]]+/gi, " ");
    if (words != null && BANNED.test(words)) v.push(`banned vocab "${words.match(BANNED)[0]}" in ${where}`);
  };
  for (const name of sheets) scan(name, `tab name "${name}"`);
  for (const ws of wb.worksheets) {
    ws.eachRow((row, rn) => row.eachCell(cell => {
      const val = cell.value && typeof cell.value === 'object'
        ? (cell.value.text ?? cell.value.hyperlink ?? (cell.value.richText || []).map(r => r.text).join('')) : cell.value;
      scan(val, `${ws.name} r${rn}`);
    }));
  }

  // 3b — the A10 machine-check rows, HARD. Everything above is advisory by design: the Findings and
  // What-was-searched sheets carry model-authored prose from runs that shipped months ago, and a
  // republish must not lose its workbook over a word in one of them. The A10 rows are different in
  // kind — they are composed by code, from a fixed projection table, on every run — so there is no
  // legitimate way for engine vocabulary to appear in one, and "advisory" was exactly why CI stayed
  // green while `HTTP 404 for uri=/mark/ch/06198` shipped in Summary r12. These rows are held to the
  // delivery house rules (predelivery-lint's list) AND to BANNED, and a hit is reported as a
  // violation the A10 tests assert to be empty.
  const summaryWs = wb.getWorksheet(LABELS.sheets['Summary']);
  if (summaryWs) {
    summaryWs.eachRow((row, rn) => {
      const cellText = (c) => { const val = c.value; return val && typeof val === 'object' ? (val.text ?? val.hyperlink ?? (val.richText || []).map(r => r.text).join('')) : val; };
      if (!A10_FIELD_RE.test(String(cellText(row.getCell(1)) ?? ''))) return;
      const value = String(cellText(row.getCell(2)) ?? '');
      const hits = deliveryVocabViolations(value);
      if (BANNED.test(value)) hits.push(`banned vocab "${value.match(BANNED)[0]}"`);
      if (hits.length) v.push(`machine-check row Summary r${rn} is not lawyer-language: ${hits.join(', ')}`);
    });
  }

  // 2 — no column entirely empty (dead schema). A column is empty if every data row's cell is blank.
  for (const ws of wb.worksheets) {
    const nCols = ws.columnCount;
    for (let c = 1; c <= nCols; c++) {
      let any = false;
      for (let r = 2; r <= ws.rowCount; r++) {
        const val = ws.getRow(r).getCell(c).value;
        const s = val && typeof val === 'object' ? (val.text ?? val.hyperlink ?? '') : val;
        if (String(s ?? '').trim()) { any = true; break; }
      }
      if (!any && ws.rowCount > 1) v.push(`empty column "${ws.getRow(1).getCell(c).value}" in ${ws.name}`);
    }
  }

  const findWs = wb.getWorksheet(LABELS.sheets['Findings']);
  const col = (ws, name) => { let idx = 0; ws.getRow(1).eachCell((c, i) => { if (c.value === (LABELS.columns[name] ?? name)) idx = i; }); return idx; };
  // A column addSheet DROPPED has no index here — col() returns 0, and exceljs refuses column 0 as hard
  // as it refuses column 16385, so the gate threw on exactly the workbooks it exists to judge. Reading a
  // dropped column as an EMPTY cell is not a softening: every check below already treats "" as the
  // failure it is, so a Findings sheet with no Link column reports "link does not resolve" once per row,
  // which is the truth about that workbook. What the gate must never do is throw — it runs after the
  // file is on disk, so its exception would destroy a deliverable that had already been written.
  const textAt = (row, idx) => {
    if (!idx) return '';
    const val = row.getCell(idx).value;
    return val && typeof val === 'object' ? String(val.text ?? val.hyperlink ?? '') : String(val ?? '');
  };

  // 5/6/7 — Findings integrity: one row per conflict; identity + source + treatment + working link; every
  // rated finding's four drivers tagged from-source/our-read; a failed fetch visibly unverified.
  if (findWs) {
    // 7 — one row per finding: NO ghost/continuation row — every data row carries its own mark (a split
    // multi-registration owner would leave blank-mark continuation rows, which is exactly what's forbidden).
    let ghost = 0;
    const cMark0 = col(findWs, 'Conflicting mark');
    for (let r = 2; r <= findWs.rowCount; r++) {
      if (!textAt(findWs.getRow(r), cMark0).trim()) ghost++;
    }
    if (ghost) v.push(`Findings has ${ghost} ghost/continuation row(s) with no mark (multi-registration owners must stay on one row)`);
    // the ordinal joins a row back to its finding's typed source; the record identity is office + number
    const cOrd = col(findWs, '#'), cReg = col(findWs, 'Registration(s)'), cCountry = col(findWs, 'Country');
    // ordinal → the finding's OWN typed source_type. Never pattern-matched off the Source cell, which is
    // display text: `sourceCell` composes it and a register row can read "EUIPO" or a vendor label.
    const srcTypeByOrdinal = new Map((Array.isArray(findings) ? findings : [])
      .filter((f) => f?.ordinal != null)
      .map((f) => [String(f.ordinal), String(f?.source?.source_type ?? '')]));
    const cMark = col(findWs, 'Conflicting mark'), cSrc = col(findWs, 'Source'), cTreat = col(findWs, 'How we treated it'),
      cLink = col(findWs, 'Link'), cRet = col(findWs, 'Record retrieved?'),
      cMs = col(findWs, 'Mark similarity'), cGp = col(findWs, 'Goods proximity'), cUse = col(findWs, 'Use'), cEnf = col(findWs, 'Enforcer'),
      cBand = col(findWs, 'Risk band');
    for (let r = 2; r <= findWs.rowCount; r++) {
      const row = findWs.getRow(r);
      const cellText = i => textAt(row, i);
      const mark = cellText(cMark).trim();
      if (!mark) continue; // blank spacer safety
      const isCtx = /not a rated conflict/i.test(cellText(cTreat));
      if (!cellText(cSrc).trim()) v.push(`Findings "${mark}": no source`);
      if (!cellText(cTreat).trim()) v.push(`Findings "${mark}": no treatment`);
      if (!cellText(cBand).trim()) v.push(`Findings "${mark}": no band/treatment marker`);
      // link resolves — but a famous-neighbour context note is knowledge-cited with no fetched record, so it
      // legitimately carries no link (its row is exempt, exactly as it is from the four-driver check below).
      //
      // WHAT A READER CAN DO WITH THE CITATION, not whether a URL is present. Some registers publish no
      // per-record page at all (`hasPublicRecordUrl: false`), and for those the engine's own publish step
      // EMPTIES any absolute record link a model wrote, because constructing a per-record URL for a
      // register that publishes none would be a fabricated citation on a legal deliverable. Demanding an
      // http(s) link of such a row asked for the one thing the engine is forbidden to supply, and reported
      // the whole register layer of a delivered workbook as defective: every register finding, every run,
      // scaling with how many register hits the matter had. So on such a run the record's IDENTITY is the
      // citation — the registration number and the office — and a row carrying it is followable.
      //
      // FAIL-CLOSED IN BOTH DIRECTIONS OF DOUBT. The exemption needs a register that positively declares
      // it has no record pages (`false`, never `null` — a legacy run with no fetch receipts cannot say
      // what its register publishes), the row's source type to come back `register*` from the findings
      // themselves, AND the row to actually carry the record identity. If the ordinal join misses, or the
      // identity columns are absent from this workbook, nothing is exempt and the row is reported exactly
      // as before.
      const linkVal = cLink ? row.getCell(cLink).value : null;
      const href = linkVal && typeof linkVal === 'object' ? linkVal.hyperlink : linkVal;
      if (!isCtx && !/^https?:\/\//i.test(String(href ?? ''))) {
        const isRegisterRow = String(srcTypeByOrdinal.get(cellText(cOrd).trim()) ?? '').startsWith('register');
        // The identity has to be a real one. `Registration(s)` is never blank — findingRows writes the
        // placeholder `— (common-law)` for a finding with no registrations at all — so a bare non-empty
        // test would have exempted exactly the register row that cites nothing.
        const regCell = cellText(cReg).trim();
        const citesRecord = Boolean(regCell && !regCell.startsWith('—') && cellText(cCountry).trim());
        if (registerPublishesRecordPages === false && isRegisterRow) {
          // The register has no record page. The number and the office ARE the citation; without them the
          // row cites nothing at all, which is a worse defect than a missing link and is named as itself.
          if (!citesRecord) v.push(`Findings "${mark}": no record link, and no registration number + office either — nothing identifies the record`);
        } else v.push(`Findings "${mark}": link does not resolve to http(s)`);
      }
      // fetch-failed visibly unverified
      const ret = cellText(cRet);
      if (/not retrieved/i.test(ret) && !/unverified/i.test(ret) && !/n\/a/i.test(ret) && !/read/i.test(ret)) {
        // "Not individually retrieved" is allowed; only a fetch-FAILURE must carry "unverified"
      }
      // 5 — rated findings: each driver says how its value is evidenced in the report's words, as the page does
      // (context notes exempt). Similarity carries no evidence word; Use carries only "inferred" or "not checked"; the
      // other two carry one of the four words or none; an unknown value nobody checked reads "not checked".
      if (!isCtx) {
        const WORDS = { 'mark similarity': null, 'goods proximity': /^(?:verified|not yet verified|inferred|not checked)$/i,
          use: /^(?:inferred|not checked)$/i, enforcer: /^(?:verified|not yet verified|inferred|not checked)$/i };
        for (const [cc, label] of [[cMs, 'mark similarity'], [cGp, 'goods proximity'], [cUse, 'use'], [cEnf, 'enforcer']]) {
          const t = cellText(cc);
          const word = t.includes(' · ') ? t.slice(t.lastIndexOf(' · ') + 3) : '';
          if (label === 'mark similarity') { if (word) v.push(`Findings "${mark}": the similarity driver carries an evidence word the report does not print (got "${t}")`); }
          else if (/^unknown\b/i.test(t) && !word) v.push(`Findings "${mark}": ${label} driver is unknown but says nothing about its evidence (got "${t}")`);
          else if (word && !WORDS[label].test(word)) v.push(`Findings "${mark}": ${label} driver's evidence word is not the report's (got "${t}")`);
        }
      }
    }
  }

  // 4 — common-law searches present in What was searched. On a REGISTER-ONLY run the expectation
  // inverts: the block must be ABSENT, because the sheet is built from the searches that actually ran
  // and a common-law block there would mean the workbook is claiming a sweep the run never did.
  //
  // The block alone is no longer the test. searchRows now emits the COMMON-LAW header plus a single
  // DECLARATION row when the run's search log holds no per-term common-law rows — honest on the
  // sheet, but it would flip a header-only check green and retire the one finding that named the
  // defect. So the count is of SEARCHED TERMS: a row whose term opens REGISTER/COMMON-LAW is a
  // section or that declaration, and anything else beneath the common-law header is a real term.
  // Zero of them on a run nothing records as register-only stays a violation, worded for the state
  // it is actually in — the sheet says so, which is not the same as the gap being closed.
  //
  // "no common-law block" is consequently no longer reachable from buildAudit: on a non-register-only
  // run searchRows always emits the header, with terms or with the declaration. It stays because this
  // gate is EXPORTED and a caller can hand it a workbook this builder did not assemble — a missing
  // block is still the right thing to say about such a workbook. Do not read its absence from the
  // build path as the check having been retired.
  const searchWs = wb.getWorksheet(LABELS.sheets['What was searched']);
  if (searchWs) {
    const cTerm = col(searchWs, 'Search term / variant') || 2;
    let inCommon = false, sawCommon = false, commonTerms = 0;
    searchWs.eachRow((row, rn) => {
      if (rn === 1) return;                                   // header
      const t = textAt(row, cTerm).trim();
      if (/^REGISTER\b/.test(t)) { inCommon = false; return; }
      if (/^COMMON-LAW\b/.test(t)) { sawCommon = true; inCommon = true; return; }
      if (inCommon && t) commonTerms++;
    });
    if (!registerOnly && !sawCommon) v.push('What was searched: no common-law block');
    if (!registerOnly && sawCommon && !commonTerms) v.push("What was searched: the common-law block carries no searched terms — the run's search log recorded none, so the sheet states the sweep rather than setting it out");
    if (registerOnly && sawCommon) v.push('What was searched: a common-law block on a register-only run — the workbook claims a sweep that did not run');
  }

  // 8/9 — Summary leads with verdict + caveat; and the headline is never clean while a unit did not finish.
  const sumWs = wb.getWorksheet(LABELS.sheets['Summary']);
  if (sumWs) {
    let hasVerdict = false, hasCaveat = false;
    sumWs.eachRow(row => {
      const f = String(row.getCell(1).value || '');
      if (/^Verdict$/.test(f)) hasVerdict = true;
      if (/check first/i.test(f)) hasCaveat = true;
    });
    // A run whose overall assessment was not completed has no verdict to state, and its Summary prints none.
    if (!hasVerdict && !assessmentNotCompleted) v.push('Summary: no Verdict row');
    if (coverageOpen({ coverage, coverageJudgment, verdict, degradedParts })) {
      if (!hasCaveat) v.push('Summary: coverage is open but no caveat row (headline-honesty)');
      const covWs = wb.getWorksheet(LABELS.sheets['Coverage & gaps']);
      let openRow = false;
      // by header, not by position: a dropped column shifts the second column to a different question,
      // and this check must read the State word or read nothing (and then say the caveat is missing).
      const cState = covWs ? col(covWs, 'State') : 0;
      covWs?.eachRow(row => { if (/^(Open|Limited)$/.test(textAt(row, cState).trim())) openRow = true; });
      if (!openRow) v.push('Coverage & gaps: coverage is open but no Open/Limited row (headline-honesty)');
    }
  }

  return { ok: v.length === 0, violations: v };
}

// Where the run's register publishes no record pages of its own, the Findings sheet shows each
// registration's office and number and links the office's own page (office-record-links.mjs). Kept down
// here, below every line the rest of the tree cites by number.
import { linkCellFor } from './office-record-links.mjs';

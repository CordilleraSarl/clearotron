// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// publish/knockout.mjs — the KNOCKOUT (Depth 1) publisher: the one-row-per-mark report table (the
// interactive skill's template-formatting.md, byte-faithful palette), the audit workbook (Findings /
// Negative Results / Audit Trail on every run, plus the conditional sheets buildKnockoutWorkbook adds —
// the trail built from the DRIVER's own sweep receipts, stronger than the interactive skill's
// self-reported trail), meta.json batch stamps, and the email composer. Deliberately separate from publishReport (single-clearance-shaped); shares the exported
// palette (TONE_TIER, resolved against the run's FROZEN framework) so driver and interactive output
// can never drift and a knockout never reads the clearance composer's module state.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { publishRun } from './shell.mjs';
import { plainDeferralReason, plainCause } from '../deferral-row.mjs'; import { knockoutStepFailures, PART_NAMES, RULED_WORDS, NOT_COMPLETED, linkNotOnRegisterSite } from '../degraded-parts.mjs'; import { ownersOwedACheck, composeOwnerQuery } from '../owner-use-check.mjs'; import { KNOCKOUT_WEB } from '../stages-knockout.mjs';   // — the reader's words for a search left open; and the parts that failed as a whole
import { join, dirname } from 'node:path';
import { recordFromSearchRow as signaSearchRow } from '../../providers/signa/src/core.js';   // a Signa search row is a whole record
import { EMAIL_TIER } from '../../shared/brand.mjs';
import { riskTier, TONE_TIER, regenIndex, regenSurfaces, auditRouteFor, markReportRouteFor, reportRouteFor, deliveryCard, cardText, cardMuted, cardHeading, cardSection, cardMarkRows, ratingTone } from './index.mjs';
import { runKnockoutLint, deliveryFlagLines } from '../predelivery-lint.mjs';
import { knockoutCorrectionChecks, readCorrectionRound } from '../knockout-correction-check.mjs';   // a corrected Knockout delivers its correction
import { note } from '../log.mjs';
import { addSheet } from './xlsx.mjs';
import { KNOCKOUT_EMAIL as KO, KNOCKOUT_WORKBOOK as KW, KNOCKOUT_PAGE as KP, EMAIL } from './strings.mjs';
import { hrefAttr } from './attr.mjs';   // an href is attribute-safe and http(s), or not a link
import { knockoutLeftOpen, knockoutLeftOpenOf } from './knockout-left-open.mjs';   // what the run left open, as each name's page lists it
import { COUNT_PREDICATES, COUNT_BASIS, countsForMark, countLine, countedMarks, variantFormsLine, disclosedFloor, moreThan, countNote } from '../register-count.mjs';
import { noneCarriedForward, recordsForMark, recordsLine, normalizeRegisterRecordLinks } from '../register-records.mjs';
import { reportIdentityFor, productCoverageNote, kebab } from '../search-policy.mjs';
import { batchMarkName } from '../mark-name.mjs';
import { DEGRADED_NOTE, territoriesLine, bandClassLines } from './render-knockout.mjs';
import { renderReport } from './render-report.mjs';   // the one report renderer: the document says which page it is
import { knockoutReportDocument, knockoutReportDataOf, knockoutWorkbookOf } from './report-document.mjs';   // the run's report as one document, and what it carries
import { readFrozenMethod, inputsLine, FROZEN_METHOD_FILE } from '../framework-method.mjs';
import { demoBannerMd } from './demo-marking.mjs';
import { readReportDocument } from './read-document.mjs';   // the one document reader: the reads every report makes, then the Knockout's
import { knockoutFindingViews, knockoutFindingRange } from '../findings-model.mjs';
import { knockoutReceipts, worstBand } from '../verify-knockout.mjs';

import { escapeAttr as esc } from '../../shared/html-escape.mjs';   // text and attribute values alike
// The http(s)-only link helpers that used to live here went with the MSO review table (2026-07-28) and
// had no caller left: this module writes workbook CELLS and a cover note that links the report, never a
// model-derived URL. The rule they carried is not gone — it is enforced where a research URL actually
// becomes an href, in publish/render-knockout.mjs (linkOrText), and pinned by that file's own tests.
// Band colours come from the FROZEN framework's tones — NEVER riskTier's module-global EMAIL_BANDS
// (set by the clearance email composer; empty or stale here, so a custom ladder would render gray or
// inherit a previous clearance run's palette in the same process — review 2026-07-17). Fallback for a
// label the frozen ladder doesn't know: riskTier's legacy five-word regexes, then neutral gray.
export function bandTier(framework, word) {
  const tone = framework?.bands?.find((b) => String(b.label).toLowerCase() === String(word ?? '').trim().toLowerCase())?.tone;
  if (tone && TONE_TIER[tone]) return { ...TONE_TIER[tone], label: String(word) };
  return riskTier(word) ?? { ...EMAIL_TIER.unrated, label: String(word ?? '—') };
}

// badge tone → the index's b-l* classes (regenIndex renders <span class="b b-<badge>">): map by tone
// so a customer ladder colours identically to the clearance rows.
const TONE_BADGE = { severe: 'l4', high: 'l3', medium: 'mh', low: 'l2', minimal: 'l1' };
export function bandBadge(framework, band) {
  const tone = framework?.bands?.find((b) => b.label.toLowerCase() === String(band ?? '').toLowerCase())?.tone;
  return TONE_BADGE[tone] ?? 'mh';
}

const bandCounts = (framework, marks) => {
  const ladder = (framework?.bands ?? []).map((b) => b.label);
  const counts = new Map(ladder.map((l) => [l, 0]));
  for (const m of marks) {
    const hit = ladder.find((l) => l.toLowerCase() === String(m.rating ?? '').toLowerCase());
    if (hit) counts.set(hit, counts.get(hit) + 1);
  }
  return [...counts].filter(([, n]) => n > 0);
};
export const knockoutStatement = (framework, marks) =>
  KP.statement(marks.length, bandCounts(framework, marks).map(([l, n]) => `${n} ${l}`).join(', ') || KP.noRatedMarks);

// The MSO review table and its bare-<div> page wrapper are DELETED (2026-07-28). They were a
// byte-faithful port of the interactive skill's Word template — `border:solid windowtext 1pt`, Calibri
// 11pt, no <!DOCTYPE>, no <head>, no <meta charset> — and they rendered a Depth 2 report as a grey
// spreadsheet with the register hit-counts the customer paid for buried in a table cell. The report now
// renders through publish/render-knockout.mjs in the product's own design language, off the same shared
// stylesheet and brand tokens as the clearance report.
//
// THE REVIEWER'S NOTES ARE ON THE REPORT SINCE 2026-09-07 (ruling). This
// paragraph used to end "internal working material (the purple staff notes, the model's registerEstimate)
// is not IN the report; it lives in the audit workbook". That is now true of `registerEstimate` only: the
// notes render on the page, labelled, and the workbook keeps its copy. See render-knockout.mjs's header
// for the ruling and reviewerNotesBlock for the shape.

// ── The workbook: the skill's three sheet names + columns, plus the conditional sheets below ────────
// ── ONE DRILL-THROUGH KEY: `<MARK> #<ordinal>`, per mark ──────────────────────────────────────
// This sheet used to number findings on a GLOBAL running counter while the typed record numbers per
// mark, so the report's "#2" and the workbook's "#2" were different findings and the Audit Trail's
// "Finding Reference" pointed at whichever finding of that mark happened to be counted first. The global
// counter is DELETED. The report prints `<MARK> #<ordinal>` beside every conflict, the Findings sheet
// carries the same string in its own column, and the Audit Trail names the mark's range.
//
// THE RANGE CELL IS A COUNT CLAIM (`<MARK> #1–#4` says four findings), which is why the ordinal is not
// the model's to choose: validateKnockoutFindings ranks and renumbers 1…N on the merged artifact,
// before publish ever sees it. Written when the numbering was the model's, this cell printed `#3–#7`
// over two findings.
//
// THE THREE DEAD READS ARE GONE. `f.source` ('Source / Platform'), `f.levelNotation` ('Risk Level') and
// `f.notes` ('Notes') appear in no contract the stage was ever given, so those three columns have
// shipped blank since the lane launched — three columns of `?? ''` that read as "nothing found" rather
// than "never asked for". 'Impact' goes with them: it was the second rating scale. What replaces them is
// what the typed record actually carries. A `—` means the shape that produced the row never had the
// field (an archived prose finding), which is a different fact from an empty cell.
// What a Knockout left open is drawn by the page (render-knockout.mjs), which reads it from the run's report document.
export { knockoutLeftOpen } from './knockout-left-open.mjs';

export async function buildKnockoutWorkbook(findings, receipts, outPath, registerCounts = null, qcFlags = [], framework = null, registerRecords = null, frameworkMethod = null, ownerChecks = [], degraded = {}, researchService = null) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const findingRows = [];
  const negativeRows = [];
  const refByMark = new Map();
  for (const m of findings.marks ?? []) {
    const range = knockoutFindingRange(m);
    if (range) refByMark.set(m.name, range);
    for (const v of knockoutFindingViews(m, { manifest: framework })) {
      findingRows.push({
        'Mark': m.name, 'Finding Reference': v.ref, 'Finding Name': v.name ?? '—', 'Owner': v.owner ?? '—',
        // where the framework states a method, its inputs ride beside the band, as on the report card
        'Band': v.band ? [v.band, inputsLine(frameworkMethod, v.inputs)].filter(Boolean).join(' · ') : '—',
        'Type': v.type ?? '—', 'Net': v.lead ?? '—', 'Basis': v.detail ?? '—',
        'Evidence': v.evidence.join('\n') || '—',
      });
    }
    for (const n of m.negatives ?? []) {
      negativeRows.push({ 'Mark': m.name, 'Search Term': n.term ?? '', 'Source / Context': n.source ?? '', 'Result': n.note ?? KW.noResults, 'Notes': '' });
    }
  }
  // EACH CELL'S QUERY, not just its spelling. Since the knockout's cells search the spelling followed by
  // the kind of use the frame named for that name, a row printing the bare spellings would say the run
  // searched something it did not. The frame's own word is appended to each spelling and nothing is
  // composed around it. A receipt with no use — an archived run, or a plan frozen before the field
  // existed — prints its spellings exactly as it did then.
  const searchedTerms = (r) => {
    const spellings = Array.isArray(r.spellings) && r.spellings.length ? r.spellings : [r.mark];
    const use = typeof r.use === 'string' ? r.use.trim() : '';
    return (use ? spellings.map((s) => `${s} ${use}`) : spellings).join(', ');
  };
  // WHICH SERVICE SEARCHED EACH ROW (1521): the one its own record names, else the one the run recorded, else Perplexity,
  // which is where every run before the choice searched. A row is never credited to a service that did not search it.
  const searchedBy = (own) => {
    const id = typeof own === 'string' && own.trim() ? own.trim() : researchService ?? WEB_RESEARCH_BEFORE_THE_SETTING;
    return Object.hasOwn(KW.searchService, id) ? KW.searchService[id] : id;
  };
  const trailRows = (receipts ?? []).map((r) => ({
    // A grid call's row names what it searched: the spellings with their kind of use, and the places each
    // was searched on. An archived run's rows print as they were delivered: the mark as the term, and on
    // its second web question the kinds of use it asked about, in the frame's words.
    'Mark': r.mark, 'Search Term': searchedTerms(r),
    'Source / Context': `${searchedBy(r.executor)} (${r.preset ?? ''})${Array.isArray(r.places) && r.places.length ? ` — ${r.places.join(', ')}` : r.question && r.inUseAs ? KW.inUseAs(r.inUseAs) : ''}`,
    'Result Summary': r.ok ? KW.callOk(r.bytes ?? 0) : KW.failed(plainCause(r.cause)),
    'Finding Reference': r.ok && refByMark.has(r.mark) ? refByMark.get(r.mark) : '',
  }));
  // AN OWNER LOOKUP THAT GOT NO ANSWER (ruling 498): the card still prints its use-check line, so the
  // failure is recorded here, in the trail's own columns and words, beside the web searches. Only a failed
  // lookup gets a row, so a run whose lookups all answered builds the workbook it built before. The reason
  // is the deferral row's reader's line; the raw cause stays in the run's owner-check record.
  for (const c of ownerChecks ?? []) {
    if (!c || c.ok) continue;
    trailRows.push({
      'Mark': c.mark, 'Search Term': c.query ?? '', 'Source / Context': `${searchedBy(c.service)} (${c.preset ?? ''})`,
      'Result Summary': KW.failed(plainCause(c.cause)),
      'Finding Reference': '',
    });
  }
  // THE PARTS THAT FAILED AS A WHOLE (ruled 2026-09-25, 537 and 539), in the trail's own columns: the
  // part's name where a search would be named, the reader's line for a part left open, and every other
  // cell `—`. A run with none of them builds the workbook it built before.
  const partRow = (name, reason) => ({ 'Mark': '—', 'Search Term': '—', 'Source / Context': name,
    'Result Summary': KW.failed(plainDeferralReason(reason)), 'Finding Reference': '—' });
  if (degraded.reading) trailRows.push(partRow(PART_NAMES.register, degraded.reading.reason));
  if (degraded.review) trailRows.push(partRow(RULED_WORDS.plainLanguageReview, degraded.review.reason));
  if (degraded.machineChecks) trailRows.push(partRow(PART_NAMES.machineChecks, degraded.machineChecks.reason));
  if (degraded.aboutThisRequest) trailRows.push(partRow(PART_NAMES.aboutThisRequest, degraded.aboutThisRequest.reason));
  // A search that ran and whose trail entry was never written. Its answer reached the report, so the row
  // says the record was not kept, and never that the search failed.
  for (const r of degraded.recordsNotKept ?? []) {
    trailRows.push({ 'Mark': r.mark, 'Search Term': '—', 'Source / Context': `${searchedBy(null)} (${r.preset ?? ''})`,
      'Result Summary': RULED_WORDS.recordNotKept, 'Finding Reference': '—' });
  }
  // WHAT THE SEARCH RETURNED AND THE RATING DID NOT CARRY, each with the ground the rater wrote (ruled
  // 2026-09-26). Set-aside reasons live in the audit workbook and never in the report, so this sheet is
  // their one reader-facing place, as it already is on a clearance. The label is the clearance's own and
  // the ground is the rater's words; nothing is composed around either. The row is not a degraded one:
  // reading a result and putting it down is the screen working, so it stands as OK.
  for (const m of findings.marks ?? []) {
    for (const s of m.setAside ?? []) {
      const url = String(s?.url ?? '').trim();
      const ground = String(s?.ground ?? '').trim();
      // A ROW WITHOUT ITS GROUND IS STILL A ROW. The validator refuses one on the way in, but this
      // function is also called directly on a re-render of an existing `knockout-findings.json`, with no
      // validator between — so a record from another build can arrive half-formed here. Dropping it
      // silently would print the mark as having set nothing aside, which is the absence-reads-as-a-pass
      // shape. The row stays, and it is marked Degraded, because part of this record genuinely is missing.
      //
      // ITS REASON CELL IS LEFT EMPTY, and that is deliberate rather than unfinished. The row's own
      // shipped line for a part left open says "it could not be completed this run" — and here the
      // set-aside WAS completed; only its reason is absent from the record another build wrote. Printing
      // that line would tell a client a step failed when none did, which is the defect this very sheet
      // was cleaned of. No shipped string says "the reason is not in this record", and writing one is a
      // new sentence a client reads, so it is not this function's to write. Empty says nothing untrue,
      // and the Degraded mark beside it is what carries the fact that something is missing.
      //
      // A row with no url has nothing to name and nothing to look up, so it is the one shape that
      // cannot be printed at all.
      if (!url) continue;
      trailRows.push({ 'Mark': m.name, 'Search Term': KW.setAside(url), 'Source / Context': '—',
        'Result Summary': ground,
        'Finding Reference': '—' });
    }
  }
  addSheet(wb, 'Findings', ['Mark', 'Finding Reference', 'Finding Name', 'Owner', 'Band', 'Type', 'Net', 'Basis', 'Evidence'], findingRows);
  addSheet(wb, 'Negative Results', ['Mark', 'Search Term', 'Source / Context', 'Result', 'Notes'], negativeRows);
  // The sweep's call number, its wall time and OK/Degraded are the engine's, not the lawyer's: they stay in the run
  // record and leave this sheet (2026-11-18).
  addSheet(wb, 'Audit Trail', ['Mark', 'Search Term', 'Source / Context', 'Result Summary', 'Finding Reference'], trailRows);
  // ── Depth 2: an EXTRA sheet, only when counts were taken ────────────────────────────────────────
  // Additive by design: the three sheets above are the interactive skill's exact contract and a
  // knockout without counts produces a byte-identical workbook. A count that could not be taken says
  // "not available" in the cell — never a blank and never a 0, because both read as "none found".
  // ── Working notes: the material that used to render PURPLE on the report ──────────────────────────
  // It is not stripped from the report any more, it is not IN the report — one report, and internal
  // working material belongs in the internal artifact. This sheet is where it lands, so nothing is lost:
  // the staff notes that framed a rating, and the model's register ESTIMATE (a guess about what the
  // registers hold), which never belonged beside a counted figure on a client-facing page.
  // Additive and conditional: a run with no working notes produces the same workbook it always did.
  const noteRows = [];
  // WHAT THE LOOK AT THE CORRECTED RECORD STILL FOUND, for the reviewing lawyer, in its own words. Not on the client's report.
  // Where the run could not close it, the note says why, so the lawyer can tell a repair that failed from a look that did not run.
  const OPEN_BECAUSE = KW.openBecause;
  for (const p of degraded.openPoints ?? []) noteRows.push({ 'Mark': p.mark, 'Type': KW.internalNote, 'Note': `${OPEN_BECAUSE[p.state] ?? ''}${p.problem}` });
  for (const m of findings.marks ?? []) {
    for (const n of m.purpleNotes ?? []) noteRows.push({ 'Mark': m.name, 'Type': KW.internalNote, 'Note': n });
    if (m.registerEstimate) noteRows.push({ 'Mark': m.name, 'Type': KW.registerEstimate, 'Note': m.registerEstimate });
  }
  if (noteRows.length) addSheet(wb, 'Working Notes', ['Mark', 'Type', 'Note'], noteRows);

  if (registerCounts?.marks?.length) {
    // A floor the register disclosed is its own figure, printed as the report prints it.
    const cell = (c) => (Number.isFinite(c?.total) ? c.total : disclosedFloor(c) !== null ? moreThan(disclosedFloor(c)) : KW.notAvailable);
    const countRows = (findings.marks ?? []).map((m) => {
      const e = countsForMark(registerCounts, m.name);
      const row = {
        'Mark': m.name,
        'Classes counted': (e?.classes ?? []).join(', ') || KW.allClasses,
        'Territories': (registerCounts.scope?.regions ?? []).join(', ') || KW.worldwide,
      };
      for (const p of COUNT_PREDICATES) row[p.column] = cell(e?.counts?.[p.key]);
      // WHICH FORMS the close column was counted over. Without it the aggregate is a number nobody can
      // check: two runs of the same mark under different rule tables produce different figures and the
      // sheet would show no reason why. An archived schema-1 row (no expansion cell) says so in words
      // rather than showing a blank, which on this sheet reads as "none".
      row['Close variation forms'] = variantFormsLine(e) ?? KW.formsNotRecorded;
      row['Register'] = registerCounts.providerLabel ?? registerCounts.provider ?? '';
      row['Basis'] = COUNT_BASIS;
      // The reader's line for anything missing. The provider's own reason, or an exception's message, stays
      // in the counts record where it was written (register-count.mjs, countNote).
      row['Notes'] = COUNT_PREDICATES
        .filter((p) => !Number.isFinite(e?.counts?.[p.key]?.total) && disclosedFloor(e?.counts?.[p.key]) === null)
        .map((p) => `${p.label}: ${countNote(e?.counts?.[p.key]) ?? KW.noCountRecorded}`)
        .join(' · ');
      return row;
    });
    addSheet(wb, 'Register Counts',
      ['Mark', 'Classes counted', 'Territories', ...COUNT_PREDICATES.map((p) => p.column), 'Close variation forms', 'Register', 'Basis', 'Notes'],
      countRows);
  }
  // ── part 5: the FILINGS behind the narrow counts ────────────────────────────────────────────
  //
  // Same conditional-sheet discipline as the counts sheet above, and one deliberate difference: the
  // condition is THE ARTIFACT EXISTING, not the rows existing. A run whose every fetch failed produces
  // an artifact with no records in it, and gating on `records.length` would give that run no sheet at
  // all — indistinguishable from a run that never listed, which is the absence-reads-as-a-pass defect
  // this lane keeps closing. The sheet is written and the rows say what happened.
  //
  // A run with NO artifact still produces a byte-identical workbook to yesterday's, which is what keeps
  // an archived republish honest.
  // A filing whose link was removed because its address is not on the register's own site (537): the
  // number stays in the Record cell, and the Note says why, in the shape of the notes above. The register
  // is named by the label its listing recorded; a listing that recorded none is left as it was delivered,
  // rather than naming the register by a setting's id.
  const dropped = new Set((degraded.droppedLinks ?? []).map((d) => `${d.mark}\u0000${d.recordId}`));
  const linkDropped = (mark, r) => dropped.has(`${mark}\u0000${r?.recordId ?? null}`);
  if (registerRecords) {
    const recordRows = [];
    // The cell says which question found the filing: `default` is the register's containing search. An owner search is no
    // question about the name, so it gets no word here. An archived listing names no predicate, so it reads as it did.
    const basisCell = (basis, predicate) => (predicate === 'default' ? KW.containingSearch : predicate === 'phonetic' ? KW.soundAlikeSearch
      : predicate === 'owner' ? '—' : basis === 'close' ? KW.closeVariation : KW.identical);
    for (const m of findings.marks ?? []) {
      const e = recordsForMark(registerRecords, m.name);
      if (!e) {
        recordRows.push({
          'Mark': m.name, 'Matched form': '—', 'Basis': '—', 'Trademark': KW.notListed,
          'Owner': '—', 'Status': '—', 'Classes': '—', 'Territory': '—', 'Filed': '—', 'Registered': '—',
          'Record': '—', 'Note': registerRecords.unavailable ?? KW.noListingRecorded,
        });
        continue;
      }
      for (const r of e.records ?? []) {
        recordRows.push({
          'Mark': m.name,
          // WHICH QUESTION FOUND IT, on every row. A filing on the name and a filing on a generated
          // variant are different facts, and a sheet that fuses them is a sheet that overstates.
          'Matched form': r.matchedForm ?? '—',
          'Basis': r.foundUnder ? '—' : basisCell(r.matchedBasis, (e.terms ?? []).find((t) => t.qid != null && t.qid === r.question)?.predicate),
          'Trademark': r.mark ?? '—', 'Owner': r.owner ?? '—', 'Status': r.status ?? '—',
          'Classes': (r.classes ?? []).join(', ') || '—', 'Territory': r.territory ?? '—',
          'Filed': r.applicationDate ?? '—', 'Registered': r.registrationDate ?? '—',
          'Record': r.officeLink?.href ?? r.officeLink?.label ?? r.url ?? r.recordId ?? '—', 'Note': r.officeLink && !r.officeLink.href ? reasonCellFor(r.officeLink)
            : !r.officeLink && linkDropped(m.name, r) && registerRecords.providerLabel ? linkNotOnRegisterSite(registerRecords.providerLabel) : '',
        });
      }
      // Every search that did NOT answer gets its own row. Without them a mark with two dead searches
      // and three filings reads as a mark with three filings. A search that failed says so in the
      // reader's words; its raw cause stays in the run's filings record and its ledger, where it was
      // written. A form the cap stopped before it was asked keeps its own sentence, which is its true cause.
      for (const t of e.terms ?? []) {
        if (t.ok) continue;
        recordRows.push({
          'Mark': m.name, 'Matched form': t.term, 'Basis': basisCell(t.basis, t.predicate),
          'Trademark': KW.notAvailable, 'Owner': '—', 'Status': '—', 'Classes': '—', 'Territory': '—',
          'Filed': '—', 'Registered': '—', 'Record': '—',
          'Note': !t.reason ? KW.searchDidNotRun : t.notAsked ? t.reason : plainCause(t.reason),
        });
      }
      // An added class's question that has no answer is on the sheet as what it is, with the reason where one was given.
      for (const t of e.terms ?? []) {
        if (!t.unresolved) continue;
        recordRows.push({
          'Mark': m.name, 'Matched form': t.term, 'Basis': KW.identical, 'Trademark': KW.notAvailable, 'Owner': '—', 'Status': '—', 'Classes': (t.classes ?? []).join(', ') || '—', 'Territory': '—',
          'Filed': '—', 'Registered': '—', 'Record': '—', 'Note': t.reason ?? KW.searchDidNotRun,
        });
      }
      if (!(e.records ?? []).length && (e.terms ?? []).every((t) => t.ok)) {
        // A count above zero that nothing read is not none: the register holds filings under it.
        recordRows.push({
          'Mark': m.name, 'Matched form': '—', 'Basis': '—', 'Trademark': noneCarriedForward(e) ? KW.noneCarriedForward : (e.terms ?? []).some((t) => t.setAside) ? KW.notAvailable : KW.noneFound,
          'Owner': '—', 'Status': '—', 'Classes': '—', 'Territory': '—', 'Filed': '—', 'Registered': '—',
          'Record': '—', 'Note': recordsLine(e) ?? '',
        });
      }
      if (e.capped) {
        recordRows.push({
          'Mark': m.name, 'Matched form': '—', 'Basis': '—', 'Trademark': KW.cappedAt(e.cap),
          'Owner': '—', 'Status': '—', 'Classes': '—', 'Territory': '—', 'Filed': '—', 'Registered': '—',
          'Record': '—', 'Note': recordsLine(e) ?? '',
        });
      }
    }
    addSheet(wb, 'Register Filings',
      ['Mark', 'Matched form', 'Basis', 'Trademark', 'Owner', 'Status', 'Classes', 'Territory', 'Filed', 'Registered', 'Record', 'Note'],
      recordRows);
  } else if (degraded.listing) {
    // THE LISTING THAT FAILED AS A WHOLE wrote no sidecar, so the sheet above is not built. One row per
    // mark in the sheet's own `not available` shape, with the reader's line for a part left open.
    addSheet(wb, 'Register Filings',
      ['Mark', 'Matched form', 'Basis', 'Trademark', 'Owner', 'Status', 'Classes', 'Territory', 'Filed', 'Registered', 'Record', 'Note'],
      (findings.marks ?? []).map((m) => ({
        'Mark': m.name, 'Matched form': '—', 'Basis': '—', 'Trademark': KW.notAvailable, 'Owner': '—', 'Status': '—',
        'Classes': '—', 'Territory': '—', 'Filed': '—', 'Registered': '—', 'Record': '—', 'Note': plainDeferralReason(degraded.listing.reason),
      })));
  }

  // ── The machine-check record (2026-07-31) ───────────────────────────────────────────────────────
  // / made the predelivery lint the workbook's QC record, and the workbook is the QC record the
  // reviewing lawyer keeps. Additive and CONDITIONAL, exactly like the two sheets above: no flags ⇒ no
  // sheet ⇒ a clean run's workbook is byte-identical to the one it produced yesterday (and an archived
  // republish never grows a sheet for nothing). The lines arrive ALREADY PROJECTED (deliveryFlagLines):
  // this is a delivery surface — its download link rides in the cover note — so the checks' own `detail`
  // may not reach it at all. Flags only: nothing here decides whether the workbook ships.
  const qcLines = (Array.isArray(qcFlags) ? qcFlags : []).filter((l) => typeof l === 'string' && l.trim());
  if (qcLines.length) {
    addSheet(wb, 'Machine Checks', ['Check', 'What it found'], [
      { 'Check': KW.checksFlagged, 'What it found': KW.checksFlaggedCount(qcLines.length) },
      ...qcLines.map((l, i) => ({ 'Check': KW.check(i + 1), 'What it found': l })),
    ]);
  }
  await wb.xlsx.writeFile(outPath);
}

// ── The email: a COVER NOTE. Headline band, one line per mark, the report link. Nothing else. ────────
// The report is the deliverable and the email points at it — the same doctrine the clearance lane
// follows. The old `delivery.email === 'table'` overlay inlined the full review table into the mail
// body, which put the findings in front of whoever the mail reached rather than whoever opened the
// report, and made a second rendering of them in a second dialect — a second thing to keep true.
// (That overlay's other charge, that it shipped an INTERNAL variant, no longer describes anything: the
// 2026-09-07 ruling put the reviewer's notes on the one report. The reason above is the load-bearing one
// and it is unaffected — the mail stays a cover note.) Per-lawyer client formatting is drafted by the assistant from the
// run's report-data.json, not by a template knob in here.
// `reports` is publishKnockout's own list — `[{mark, url}]`, one per published document — and
// `auditUrl` is composed by the publisher from the pool URL it already holds. Neither is derived here.
// The audit link used to be `url.replace(/report\.html$/, auditFile)`, a second derivation of a URL that
// silently produced nothing the moment a report stopped being called `report.html`; a batch's documents
// are `report-<slug>.html`, so that surgery would have shipped a broken workbook link on every batch.
/**
 * THE NAME A KNOCKOUT'S EMAIL AND RECORD GIVE THE PRODUCT: the product's own, read from the run's frozen policy, as its report
 * page and the staff list read it (owner's ruling, 2026-11-10). The subject, the email's first line and the pool's report.md
 * title all take it from here. Null where the registry no longer names the level: each surface then says less, as a
 * clearance's does, and never names a product the run may not have been.
 */
export const knockoutName = (searchPolicy) => reportIdentityFor(searchPolicy ?? null).identity || null;

/** The pool's report.md title: the product's name in capitals where it has one, then the run. Staff read it. */
export const knockoutRecordTitle = (searchPolicy, runId) =>
  `${[knockoutName(searchPolicy)?.toUpperCase(), 'REPORT'].filter(Boolean).join(' ')} — ${runId}`;

/**
 * The Knockout's cover email as the delivery sends it: the findings, the band ladder, the batch's band, the machine-check
 * lines, the register counts and the product's name from the run's report document where it has one, and as the lane holds
 * them where it has none (a run published before the document existed). The counts are the ones the page states, from the
 * run's saved count record, so the email cannot state figures the page does not, and a count the record lacks is left out
 * rather than read as none.
 */
export function composeKnockoutCoverNote(runDir, { findings, framework, overall, reports, auditUrl, job, registerCounts, qcFlags, productName }) {
  let document = null;
  try { document = readJson(paths(runDir).reportDocument); } catch { /* a run published before the document */ }
  if (!document) return composeKnockoutEmail({ findings, framework, overall, reports, auditUrl, job, registerCounts, qcFlags, productName, leftOpen: knockoutLeftOpen(null, findings?.marks ?? []) });
  return composeKnockoutEmail({
    findings: document.client.findings, framework: document.framework.manifest, overall: document.verdict.overall,
    reports, auditUrl, job, registerCounts: document.client.registerCounts, qcFlags: document.reviewer.qcFlags, productName: document.run.product.name,
    leftOpen: (document.client.findings?.marks ?? []).flatMap((_, at) => knockoutLeftOpenOf(document, at)),
  });
}

export function composeKnockoutEmail({ findings, framework, overall, reports = [], auditUrl = null, job, registerCounts = null, qcFlags = [], productName = null, leftOpen = [] }) {
  const marks = findings?.marks ?? [];
  const n = marks.length;
  const bands = framework?.bands ?? [];
  const urlByMark = new Map((reports ?? []).map((r) => [r.mark, r.url]).filter(([, u]) => u));
  // THE KNOCKOUT'S EMAIL IS THE CLEARANCE'S CARD (owner, 2026-12-07: "its consistent behaviour"), drawn from what the
  // Knockout's own record holds: each name's headline band and its class groups as its page prints them, the names
  // ranked, the batch's caveat, the counted scope and what the run left open. A Knockout writes no next steps (design's
  // rule, 2026-11-18), so the card has no items to close.
  // ONE LINK PER NAME, ON THE NAME. A batch has no single document, so the card links nothing above the names and says
  // how to read them instead: a "full report" link on a batch could only be one name standing for all of them.
  // A link is an http(s) address or a path on the report's own site, as a run published without a pool address gives;
  // anything else is not a link.
  const linkOf = (u) => (u ? hrefAttr(u) ?? (/^\/(?!\/)/.test(String(u)) ? esc(String(u)) : '') : '');
  const only = n === 1 ? linkOf(urlByMark.get(marks[0]?.name)) : '';
  const audit = linkOf(auditUrl);
  // — THE FIRST NON-BLANK caveat, never element 0: an array whose first entry is an empty string would put an empty line
  // where the conclusion stands, and the default exists so that line is never blank.
  const firstCaveat = (findings?.batch?.standardCaveats ?? []).map((c) => String(c ?? "").trim()).find(Boolean);
  // One band and its class lines (render-knockout.mjs bandClassLines), or where the evidence divides them, each group's
  // band and classes, as the page's band column prints them. The chip carries the headline band; a qualifier is the
  // page's own words for it.
  const classesOf = (classes) => (classes?.length ? KP.classes(classes.join(', ')) : '');
  const qualifierWords = (q) => (q ? (KP.qualifier[q] ?? KP.qualifierOther(q)) : '');
  const rank = { severe: 0, high: 1, medium: 2, low: 3, minimal: 4 };
  const rows = marks.map((m, i) => ({ m, i, tone: ratingTone(m.rating, bands) }))
    .sort((a, b) => (rank[a.tone] ?? 5) - (rank[b.tone] ?? 5) || a.i - b.i)
    .map(({ m, tone }) => {
      const groups = Array.isArray(m.classGroups) && m.classGroups.length
        ? m.classGroups.map((g) => [`${g.band}${g.ratingQualifier ? ` (${qualifierWords(g.ratingQualifier)})` : ''}`, classesOf(g.classes)].filter(Boolean).join(' — ')).join('; ')
        : [qualifierWords(m.ratingQualifier), ...bandClassLines(m)].filter(Boolean).join(' · ');
      const counted = registerCounts ? countLine(countsForMark(registerCounts, m.name)) : null;
      const href = n > 1 ? linkOf(urlByMark.get(m.name)) : '';
      return {
        band: String(m.rating ?? '\u2014'), tone, mark: String(m.name ?? ''),
        detail: [groups, counted, m.degraded ? KO.manualCheck : ''].filter(Boolean).join(' · '),
        link: href ? { href, label: KO.openThisReport } : null,
      };
    });
  const classList = [...new Set(marks.flatMap((m) => (Array.isArray(m.classesSearched) ? m.classesSearched : [])).map(Number).filter((c) => Number.isInteger(c)))].sort((a, b) => a - b);
  // What the run left open, as each name's page lists it, once per row however many names share it.
  const seen = new Set();
  const openLines = (leftOpen ?? []).filter((r) => r && r.note).filter((r) => {
    const key = `${r.area}\u0000${r.note}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((r) => `<b>${esc(r.area)}</b>: ${esc(r.note)}`);
  // A failing internal check is not a coverage gap and the reader cannot act on it: `qcFlags` reaches the workbook's
  // Machine Checks sheet and the run record, which the reviewing lawyer has, and this card does not render it.
  return deliveryCard({
    searchAndMatter: [productName, job?.ref].filter(Boolean).map((p) => esc(p)).join(' · '),
    eyebrow: classList.length ? EMAIL.classList(classList) : '',
    title: n === 1 ? String(marks[0]?.name ?? '') : KO.marks(n),
    pill: overall ? { text: `${EMAIL.overallRisk} ${overall}`, tone: ratingTone(overall, bands) } : null,
    blocks: [cardText(esc(firstCaveat || KO.defaultCaveat), { size: 15, lead: true }), registerCounts ? cardMuted(esc(territoriesLine(registerCounts))) : ''],
    report: only ? { href: only, label: KO.openReport } : null,
    beside: n > 1 ? esc(KO.onePerName) : '',
    audit: audit ? { href: audit, label: EMAIL.downloadAudit } : null,
    sections: rows.length ? [cardSection(cardHeading(EMAIL.marks) + cardMarkRows(rows))] : [],
    leftOpen: openLines,
  });
}

// ── The publisher ────────────────────────────────────────────────────────────────────────────────────
/**
 * THE REPORT DOCUMENT FOR A KNOCKOUT: every fact the batch's surfaces print, read from the run once.
 *
 * It is read before anything is written to the pool, and each surface prints from it: the workbook, each name's page
 * and data file, the pool's `report.md` and `meta.json`. It refuses a batch whose citations cannot be traced (the
 * receipts door below), and it writes the run's own lint receipt, as the publisher always did. It writes nothing to
 * the pool.
 *
 * It reads through the one document reader (read-document.mjs): the reads every report makes, then the Knockout's
 * own, in the order `KNOCKOUT_READS` lists them.
 */
export async function readKnockoutDocument({ runId, runDir, findings, plan, framework, overall, poolRoot, poolUrl, customerKey, searchPolicy, registerCounts = null }) {
  return readReportDocument(KNOCKOUT_READING, { runId, runDir, findings, plan, framework, overall, poolRoot, poolUrl, customerKey, searchPolicy, registerCounts });
}

// ── The Knockout's reads, in order ────────────────────────────────────────────────────────────────────────────────
//
// Each read is handed every fact read before it and returns the ones it adds (read-document.mjs). Each block below is
// the part of the one reader function it was, unchanged but for the facts it takes and returns: the stores, the
// catches, the order of the log lines and the lint receipt's write are as they were.
export const KNOCKOUT_READS = [
  readTheReceiptsDoor, readWhenSearched, readTheSweep, readTheRegister, readTheRequest, readTheRecordLinks,
  readTheMachineChecks, readThePartsNotCompleted, readTheProduct, readTheReports, readTheRunRecord,
];

// A Knockout always has its workspace, which is its directory for the run. Its issue time carries no zone.
const KNOCKOUT_READING = { base: ({ runDir }) => runDir, issuedZone: false, reads: KNOCKOUT_READS, result: knockoutRead };

/** The receipts door: every citation traced to this run's own research, or the publish refuses. */
function readTheReceiptsDoor({ runId, runDir, findings }) {
  // ── THE RECEIPTS DOOR ───────────────────────────────────────────────────────────────────────
  // BEFORE anything is written, and it can refuse. The live lane already gates the merged artifact
  // (pipeline-knockout.mjs → validateMergedFindings), so on that path this is belt-and-braces; the path
  // it exists for is REPUBLISH — publish/report-registry.mjs republishRun() reads an archived
  // knockout-findings.json and calls this function directly, running no validator at all. A re-render
  // that re-published a citation the driver cannot trace to held evidence would put a fabricated link
  // back in front of a client, months after the gate that should have caught it.
  //
  // It refuses rather than flags, and that is not the delivery-gate rule inverted: the predelivery lint
  // below decides nothing and never blocks, because it judges PROSE. This judges whether the document's
  // evidence is real. A knockout report whose links cannot be traced is not a report with a defect, it
  // is a different document — so no artifact is better than that artifact, and the message names every
  // failing citation so the run can be fixed rather than guessed at.
  //
  // Both this and the merged gate read the run WORKSPACE (research/<mark>.md), which archive() moves
  // whole and purge-runs.mjs removes whole — so a workspace that still exists to republish from still
  // holds the payloads that receipt it.
  const receipts = knockoutReceipts(runDir, findings?.marks ?? []);
  if (!receipts.ok) {
    throw new Error(`knockout publish REFUSED for ${runId}: ${receipts.failures.length} finding citation(s) could not be traced to this run's own research payloads.\n  `
      + receipts.failures.join('\n  '));
  }
  // A pass with nothing to check is not the same answer as a pass, so it is recorded rather than
  // assumed: `urls: 0` in the receipt below means no finding cited anything.
  note(`knockout receipts: ${receipts.checked.urls} citation(s) across ${receipts.checked.findings} finding(s) on ${receipts.checked.citing}/${receipts.checked.marks} mark(s) traced to held evidence`);
  return { receipts };
}

/** When the search ran, from the record (report-dates.mjs). */
function readWhenSearched({ dates }) {
  const searched = zurichStamp(dates.searchedAt);
  return { searched };
}

// THE SERVICE THE RUN SEARCHED WITH, as the run recorded it: "perplexity", or the run's own AI program's search, named
// as the Knockout's sweep names it ("own:claude", "own:codex"). A run with no record of the choice predates it and ran on
// Perplexity, as a resume treats it. It is the trail's fallback for a row whose own record names no service. The program
// is the run's own engine record, under web-research-install.mjs's names, lowercased; a test holds the two together.
export const OWN_SEARCH_PROGRAM = Object.freeze({ 'anthropic-agent': 'claude', 'openai-agent': 'codex' });
export function runResearchService(runDir) {
  const chosen = researchForRun(runDir) ?? WEB_RESEARCH_BEFORE_THE_SETTING;
  if (chosen !== 'own') return chosen;
  const rec = readRunChoices(runDir);
  const program = rec.state === 'recorded' ? OWN_SEARCH_PROGRAM[rec.engine] : null;
  return program ? `own:${program}` : 'own';
}

/** The sweep ledger, for the audit trail, and the service the run searched with. */
function readTheSweep({ runDir }) {
  // the SWEEP ledger → the audit trail. Named apart from the URL-receipts check above on purpose: one
  // is the record of what the driver called, the other is the check that the findings cite what it held.
  let sweepReceipts = [];
  try {
    sweepReceipts = readFileSync(paths(runDir).knockoutSweep, 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { /* fixture/degenerate runs may have none */ }
  return { sweepReceipts, researchService: runResearchService(runDir) };
}

/** What the register returned: its counts, its listed filings and their saved records, and the owner lookups. */
function readTheRegister({ runDir, registerCounts }) {
  // Depth 2's sidecar, read from the RUN DIR rather than taken on trust from the caller: the
  // publisher renders what the driver measured and wrote, and a republish of an archived run picks up
  // the same file. An absent sidecar publishes exactly today's knockout.
  // AN UNREADABLE SIDECAR IS NOT AN ABSENT ONE, and until now both arrived here as null. The
  // instructed-scope load eight lines down has told the two apart since it was written; these two had
  // the same catch and neither flag. A run whose counts file is present but corrupt therefore published
  // the sentence for a run that never took any counts.
  //
  // `registerCountsUnreadable` HAS NO CONSUMER YET, deliberately. The page's line for an absent counts
  // file says none could be taken, and there is no shipped sentence for a file that could not be read —
  // writing one is a decision about what a client is told, not a defect fix. The distinction is recorded
  // here so the decision has something to key on when it is made.
  let registerCountsUnreadable = false;
  if (!registerCounts) {
    try { registerCounts = readJson(paths(runDir).registerCounts); }
    catch { registerCounts = null; registerCountsUnreadable = existsSync(paths(runDir).registerCounts); }
  }
  // part 5 — the filings sidecar, read the same way and for the same reason: the publisher renders
  // what the driver measured and wrote, and a republish of an archived run picks up the same file. An
  // absent sidecar publishes exactly the counts-only knockout, with no filings section anywhere.
  let registerRecords = null, registerRecordsUnreadable = false;
  try { registerRecords = readJson(paths(runDir).registerRecords); }
  catch { registerRecords = null; registerRecordsUnreadable = existsSync(paths(runDir).registerRecords); }
  // Each listed filing's saved record, which its register record drop-down is built from. A run that saved no records
  // has none, and its table renders as before.
  const filingRecords = filingRecordBodies(runDir, registerRecords);
  // The owner lookups this run made, read the same tolerant way as the records above:
  // an archived run that predates the lane has no file, and its cards then render exactly as they were
  // delivered. The source line the report prints comes from HERE, not from anything the seat typed.
  let ownerChecks = [];
  try { ownerChecks = readJson(paths(runDir).ownerChecks).checks ?? []; }
  catch { ownerChecks = []; }
  return { registerCounts, registerCountsUnreadable, registerRecords, registerRecordsUnreadable, filingRecords, ownerChecks };
}

/** The request the run was given, and the frozen method. */
function readTheRequest({ runDir, framework }) {
  // The request the run was given, read the same tolerant way as the sidecars above and for the same
  // reason (A.1). It is what "About this request" states; a run archived before the
  // sidecar existed has none, and its page renders exactly as it was delivered.
  let instructedScope = null, scopeUnreadable = false;
  try { instructedScope = readJson(paths(runDir).instructedScope); }
  catch { instructedScope = null; scopeUnreadable = existsSync(paths(runDir).instructedScope); }
  // The run's frozen method, where its framework states one (framework-method.mjs): the report card and
  // the workbook's band cell show the framework's inputs beside the band. A run that froze none — every
  // run before the method existed among them — renders the band alone, as it was delivered.
  const frameworkMethod = readFrozenMethod(driverDir(runDir, FROZEN_METHOD_FILE), framework).method ?? null;
  return { instructedScope, scopeUnreadable, frameworkMethod };
}

/** Each listed filing's link, on its own register's host or its office's page. */
function readTheRecordLinks({ registerRecords }) {
  // ── — THIS LANE HAD NO RECORD-ORIGIN LOGIC AT ALL ─────────────────────────────────────────────
  //
  // gave the clearance lane a provider-derived record host and gave it a repair; the knockout
  // renderer never got either. `render-knockout.mjs` links whatever `record.url` holds, so a run on any
  // provider could cite a filing and link to a DIFFERENT registry — invisibly, because the link resolves
  // to a real page and nothing errors. The reader simply arrives at the wrong vendor.
  //
  // Here rather than in the renderer, and once rather than per surface: this sidecar feeds the workbook
  // (buildKnockoutWorkbook), the report and the batch entry alike, so normalising at the read is what
  // makes all three state the same link. A repair that reached the report and not the workbook would put
  // two different registers in one delivery — the clearance lane says so in the same words.
  //
  // KEYED ON THE RUN'S OWN RECEIPT. `register-records.json` carries the `provider` that produced it, so
  // an archived run republishes against the register IT searched. Reading CLEAROTRON_DATABASE would
  // judge a year-old run against whatever this box is configured for today.
  const recordLinksDropped = normalizeRegisterRecordLinks(registerRecords);
  if (recordLinksDropped.length) {
    note(`knockout record links: ${recordLinksDropped.length} URL(s) on a host ${registerRecords?.provider ?? 'this run'} `
      + `cannot produce reduced to the record number — ${recordLinksDropped.slice(0, 3).map((d) => d.was).join(', ')}`
      + `${recordLinksDropped.length > 3 ? ` and ${recordLinksDropped.length - 3} more` : ''}`);
  }
  // THE OFFICE'S OWN PAGE FOR EACH LISTED FILING, where the run's register publishes none of its own:
  // the addressing the clearance gives its register findings (office-record-links.mjs), set on the
  // sidecar here for the same reason the normalisation above is. Keyed on the run's own provider, and
  // the tally goes to meta.json, so numbers that never fit show as a count rather than as silence. A
  // sidecar that names no provider is left as it was, as the normalisation above leaves it.
  const officeLinks = addressListedFilings(registerRecords, declaredRecordOrigins(registerRecords?.provider));
  if (officeLinks) note(`[record-links] ${officeLinks.summary}`);
  return { recordLinksDropped, officeLinks };
}

/** The predelivery lint, and its receipt in the run's record. */
function readTheMachineChecks({ runDir, findings, receipts }) {
  // ── Predelivery lint — the APPLICABLE subset, FLAGS not FAILS (2026-07-31) ─────────────────────────
  // This lane wrote no lint receipt at all until now (docs/DELIVERY.md decision memo, updated in the
  // same change). It writes one here, on the publish path, so the workbook and the cover note have a QC
  // record to carry and a knockout defect reaches the lawyer holding the report. Three properties are
  // load-bearing and each is enforced by construction, not by care:
  //   1. It cannot block. runKnockoutLint decides nothing and this whole block is caught — a lint that
  //      throws costs a receipt, never the delivery. The hard gate on this lane is unchanged and lives
  //      where it always did (verify-knockout.mjs: the chunk validator + the merged permission-prose
  //      backstop, which still refuse the run BEFORE publish is ever called).
  //   2. Only REPORT-surface failures are projected. Every deliveryFlagLines sentence says "the report
  //      …", and the internal working prose (staff notes, the model's register estimate) is not in the
  //      reader's document — projecting a failure found there would tell the lawyer the report says
  //      something it does not.
  //   3. The receipt write is best-effort and idempotent. Re-publishing an ARCHIVED run recomputes the
  //      same result over the same frozen findings, so the write records this publish rather than
  //      rewriting history; where the run store is read-only it simply does not land.
  let qcFlags = [], machineChecksFailed = null;
  try {
    const lint = runKnockoutLint({ findings, correction: knockoutCorrectionChecks({ findings, round: readCorrectionRound(runDir) }) });
    qcFlags = deliveryFlagLines(lint.failures.filter((c) => c.surface === 'report'));
    try {
      ensureDriverDir(runDir);
      writeFileSync(paths(runDir).predeliveryLint, JSON.stringify({
        ts: new Date().toISOString(),
        lane: 'knockout',
        checks: lint.checks, failures: lint.failures.map((f) => f.id),
        // The third state, in the shape / settled: "did not happen" is never "not recorded".
        // A clearance check that cannot apply here is listed with its reason — never a passing row.
        notApplicable: lint.notApplicable,
        // What was judged, so an auditor can see the check counts are not a vacuous pass. Deliberately
        // NOT called `artifactSet`: that key has a clearance shape (surfaces / recordUris /
        // recordFetchFailures / skippedStages) that publish/index.mjs reads, and a same-named key of a
        // different shape is a collision waiting for a reader that spreads instead of type-checking.
        judged: { marks: (findings?.marks ?? []).length, findings: (findings?.marks ?? []).reduce((n, m) => n + (m?.findings?.length ?? 0), 0) },
        // — what the receipts door actually checked at THIS publish. A zero here is the honest
        // record of a vacuous pass, which is the reading the counts exist to make possible.
        receipts: receipts.checked,
      }, null, 2) + '\n');
    } catch (e) { note(`knockout lint receipt write failed (non-fatal): ${e.message}`); }
  } catch (e) { note(`knockout predelivery lint skipped (non-fatal): ${e.message}`); machineChecksFailed = { reason: NOT_COMPLETED }; }
  return { qcFlags, machineChecksFailed };
}

/** The parts that failed as a whole, for the workbook. */
function readThePartsNotCompleted({ runDir, plan, sweepReceipts, ownerChecks, registerRecords }) {
  // ── THE PARTS THAT FAILED AS A WHOLE, for the workbook only (degraded-parts.mjs): the report is as it was.
  // The owner lookups, when their step failed before any was recorded, become one failed lookup per owner
  // the listing owed a check, so the trail's owner-lookup row prints each; the cards never see them.
  const steps = knockoutStepFailures(runDir);
  const koPreset = sweepReceipts.find((r) => r?.preset)?.preset ?? KNOCKOUT_WEB.preset;
  let lookupsNotRun = [];
  if (steps.ownerChecks && !ownerChecks.length) {
    // An owner lookup is a question, asked on the owner lookups' own setting, not the web grid's.
    try { lookupsNotRun = ownersOwedACheck(registerRecords).map((o) => ({ ok: false, mark: o.mark, query: composeOwnerQuery(o), preset: KNOCKOUT_WEB.questionPreset, cause: steps.ownerChecks.cause })); }
    catch { lookupsNotRun = []; }
  }
  // A first web question whose answer is on disk and whose trail entry is not. Only the first question is
  // read: a second question's missing entry cannot be told from one that got no answer. A run with no
  // trail file at all was delivered before the trail existed, and republishes as it was delivered.
  const keptATrail = existsSync(paths(runDir).knockoutSweep);
  const recordsNotKept = (keptATrail ? (plan?.marks ?? []) : []).map((m) => String(m?.name ?? '')).filter((name) => name
    && existsSync(join(runDir, 'research', `${kebab(name)}.md`))
    && !sweepReceipts.some((r) => r?.mark === name && !r.question))
    .map((mark) => ({ mark, preset: koPreset }));
  const openPoints = (() => { try { return readJson(paths(runDir).knockoutCorrections).open ?? []; } catch { return []; } })();
  return { steps, lookupsNotRun, recordsNotKept, openPoints };
}

/** The product the run was sold as. */
function readTheProduct({ searchPolicy }) {
  // The run's report identity, off the SAME registry row that chose its machinery (search-policy.mjs
  // PRODUCT_POLICIES). Resolved from the frozen policy sidecar so an archived run re-renders under the
  // stage it was sold as, not under whatever today's registry calls that level.
  const identity = reportIdentityFor(searchPolicy ?? null);
  const probeRan = Boolean(searchPolicy?.components?.registerProbe);
  return { identity, probeRan };
}

/** One report per name, and each report's address. */
function readTheReports({ runId, findings, poolUrl }) {
  // ── ONE REPORT PER MARK ─────────────────────────────────────────────────────────────────────
  //
  // The knockout is the only product sold over more than one name, and it published ONE document for all
  // of them. A lawyer who sends eight candidates expects eight answers and reads them as eight; a batch
  // document breaks the funnel's unit of work, and it makes the per-name verdict something you extract
  // from a table rather than something you were handed.
  //
  // THE FAN-OUT IS AT PUBLISH, NOT IN THE ENGINE, and that is the issue's own ruling: the assess stage
  // chunks and merges because the per-name work genuinely is shared. What fans out is the OUTPUT. Every
  // mark already carries a complete answer — rating, qualifier, classes searched and driving, its
  // bullets and its typed findings — which is why one mark's slice of `findings` renders a whole report
  // with nothing missing. Verified against a real delivered knockout, not a fixture: five substantive
  // points and twelve typed evidence records on the one mark.
  //
  // THE FILENAME IS THE COUNT, and there is no fallback in it: one mark publishes `report.html`, several
  // publish `report-<slug>.html` each. That keeps every link already in a client's inbox resolving —
  // every knockout ever delivered is single-mark, and the Caddyfile's legacy-report rewrite plus
  // `readReport`'s fixed filename both speak that shape — while a batch gets no single document to be
  // the wrong link. `republishRun` re-renders through this same function, so an archived run re-renders
  // to the same path it was delivered at.
  //
  // The slug is `kebab(name)` and it is UNIQUE BY CONSTRUCTION: `kebabCollisions` refuses a batch whose
  // names collide under it at both admission doors (enqueue-schema.mjs, portal-service.mjs) and
  // again at the lane (pipeline-knockout.mjs). Two marks can never claim one file.
  //
  // A BATCH REPORT CARRIES NO BATCH SUMMARY. `batch.executiveSummary` is the assess chunk's prose and it
  // names every mark in the chunk, so putting it on each per-mark document is exactly the batch residue
  // this issue forbids ("each stands alone — own name, own coverage, own footer"). A single-mark run
  // keeps it, because there it IS that mark's summary and nothing else.
  const markRows = findings.marks ?? [];
  const single = markRows.length === 1;
  // THE ADDRESS IS A ROUTE, NEVER A FILENAME. The published documents sit side by side in the pool
  // directory, and it is very natural to link them the way they are stored — `<pool>/<runId>/<file>`.
  // The pool directory has not been the served site since the 2026-07-20 cutover. The edge claims two
  // shapes and 404s the rest: `/portal/…`, and the legacy rewrite, which is spelled `report.html` and
  // admits no other filename. So a file-shaped link is well-formed, obviously correct, and dead.
  //
  // That is, and it is the same defect email-audit-link.test.mjs records for the clearance lane —
  // "every audit link we have ever emailed died at the front door, silently". It came back here twice:
  // once as string surgery on the report URL, once as this function, and both spelled a pool path.
  //
  // A SINGLE MARK USED TO KEEP THE LEGACY SHAPE, on the reasoning that `<runId>/report.html` is what the
  // rewrite exists for and that it resolves. THAT IS FALSE ON PRODUCTION and the
  // paragraph is kept, corrected, because its warning is still the right instinct and only its premise
  // was wrong.
  //
  // Settled by the account owner against the live deployment, signed in as a delivered run's own owner:
  // the emailed link returned the portal application's own `{"error":"not_found"}` — the app answered, so
  // no rewrite touched the path — while the portal's own link for that run opened. The edge block this
  // reasoning rests on is not in this repository, and the transcription of it in the test tree describes
  // a host at the moment somebody wrote it down, not production today.
  //
  // The warning it ends with — changing a link that works to match one that did not — is why this was
  // checked against the live thing before being changed rather than after.
  const origin = poolUrl ? String(poolUrl).replace(/\/$/, '') : null;
  const reportUrlFor = (slug) => !origin ? null
    : single ? reportRouteFor(origin, runId)
    : markReportRouteFor(origin, runId, slug);
  return { markRows, single, origin, reportUrlFor };
}

/** The batch's statement, its names, and its organisation. */
function readTheRunRecord({ findings, framework, profile }) {
  const statement = knockoutStatement(framework, findings.marks ?? []);
  // THE NAME THE RUN IS ABOUT. This object carried `title` and no `markName` key at all, so the
  // portal's displayName() fell through to `title` exactly as designed, and every delivered knockout row
  // read "Knockout review — N marks" in a column whose whole job is to name a mark. A batch of them is a
  // list of identical rows distinguishable only by run codename — two of them can be different marks for
  // different purposes, and nothing on the page says which is which.
  //
  // The data was always there — status.json carries markName and marks[0].name sits in this very object.
  // It was simply never lifted to the field the UI reads. This is NOT the documented back-fill case: that
  // comment says null means "delivered before the stamp existed" and must never render as "no mark", but
  // for the knockout lane null was not staleness, it was permanent.
  //
  // One rule, both shapes: one mark is the mark, several is the first plus a count. Never the run type.
  // The rule itself now lives in mark-name.mjs, because this was one of TWO spellings of it — the live
  // lane wrote "(+N marks)" onto status.json for the same batch, so a run changed its name at delivery
  // and the browser, which threads reads on the name string, listed one batch as two different marks.
  const markNames = (findings.marks ?? []).map((m) => m.name).filter(Boolean);
  // WHICH ORGANISATION'S GENERIC this batch was filed under, from the frozen profile the shared reads hold, as the
  // clearance's is. Absent on a company's batch and on one filed before organisations existed: undefined here, null on a clearance.
  const organisation = typeof profile?.organisation === 'string' && profile.organisation ? profile.organisation : undefined;
  return { statement, markNames, organisation };
}

/** What readKnockoutDocument returns: the facts every read made, under the names the surfaces take them by. */
function knockoutRead(r) {
  const { receipts, dates, issued, searched, sweepReceipts, registerCounts, registerCountsUnreadable, registerRecords,
    registerRecordsUnreadable, filingRecords, logos, webPictures, ownerChecks, instructedScope, scopeUnreadable, frameworkMethod,
    recordLinksDropped, officeLinks, qcFlags, machineChecksFailed, steps, lookupsNotRun, recordsNotKept, openPoints,
    identity, probeRan, markRows, single, origin, reportUrlFor, demoData, served, statement, markNames, organisation,
    framework, overall, engineCommit } = r;
  return {
    receipts, dates, issued, searched, sweepReceipts, registerCounts, registerCountsUnreadable, registerRecords,
    registerRecordsUnreadable, filingRecords, logos, webPictures, ownerChecks, instructedScope, scopeUnreadable, frameworkMethod, recordLinksDropped,
    officeLinks, qcFlags, machineChecksFailed, steps, lookupsNotRun, recordsNotKept, openPoints, identity, probeRan,
    markRows, single, origin, reportUrlFor, demoData, served, statement, markNames, organisation,
    // WHICH BUILD produced this, read once for every surface that records it. null off a git checkout.
    engineCommit,
    // FACTS THE SURFACES STATE TWO WAYS, each way named, so every surface prints what it printed before. Which way is
    // right is for the owner to rule; nothing here chooses.
    // The issue date: `issued` above is the firm's date and time (Europe/Zurich), which each name's page prints;
    // meta.json keeps the date of the UTC instant, which differs from it near midnight.
    issuedDateUtc: dates.issuedAt.slice(0, 10),
    // The product's name in the run's record, with how many names, which meta.json and the staff index print; the
    // pool's report.md and the email print fixed Knockout wording instead.
    // The plural bug lived on this line: `${n} marks` with no guard, so every one-mark batch said
    // "1 marks". The sibling statement writer above has always guarded it; this never did.
    //
    // AND IT SPELT THE PRODUCT BY HAND. The literal was "Knockout review" — a product
    // retired — so every batch published under the live "Knockout search" stamped a name the offering
    // no longer sells into its own record, and the staff pool index rendered it in the Mark column
    // (publish/index.mjs anonMark(r.title)) on every knockout row, past and future. The identity is
    // resolved twenty lines up from the run's own frozen policy; this is that same string. A level the
    // registry cannot name says only how many marks, because a wrong product name is worse than none.
    title: [identity.identity, `${markNames.length} mark${markNames.length === 1 ? '' : 's'}`]
      .filter(Boolean).join(' — '),
    // The batch's badge, read once for report.md's front matter and meta.json.
    overallBadge: bandBadge(framework, overall),
  };
}

// `delivery`: the run's frozen delivery overlay, threaded to the template so the knockout obeys the
// SAME three-state confidentiality rule the clearance does. It defaults to null — the no-opinion state,
// which renders the plain marking this template always printed — so the ~15 fixtures in
// knockout-units.test.mjs that call this without one are unaffected by its arrival.
export async function publishKnockout(input) {
  return publishRun(KNOCKOUT_SHAPE, input);
}

// The Knockout's parts of the publishing order (shell.mjs publishRun).
const KNOCKOUT_SHAPE = {
  regenIndex, regenSurfaces,
  async read({ runId, codename, runDir, findings, plan, framework, overall, poolRoot, poolUrl, customerKey, searchPolicy, tokens, registerCounts: givenCounts = null, delivery = null }) {
    // `givenCounts`: counts the lane already holds; the document reads the run's own when none are given.
    const doc = await readKnockoutDocument({ runId, runDir, findings, plan, framework, overall, poolRoot, poolUrl, customerKey, searchPolicy, registerCounts: givenCounts });
    const { markRows, single, reportUrlFor } = doc;
    // Each name's report: its file, its address, and its band. `overall` on a one-mark document is that mark's rating,
    // never the batch's worst, or a clean name would inherit a blocking name's colour.
    const named = markRows.map((m) => {
      const slug = kebab(m.name);
      return { mark: m.name, slug, file: single ? 'report.html' : `report-${slug}.html`, url: reportUrlFor(slug), band: single ? overall : worstBand(framework, [m]) };
    });
    return { doc, named, runId, codename, runDir, findings, framework, overall, customerKey, searchPolicy, tokens, delivery };
  },
  keep({ copyRO }, { runDir }) {
    // ── THE RUN'S WORKING RECORD TRAVELS WITH THE REPORT ──────────────────────────────────────────────
    //
    // The delivered directory held the report, its data and the workbook, and nothing the engine itself
    // wrote. That is what a check of the delivered report needs to tell a line the ENGINE wrote from a line
    // the RENDERER invented: without it the check can still place a line as report text or as a sanctioned
    // label, so it passes — and cannot fail in the way it exists to fail. A clearance run's record is
    // `audit.md` and `findings.json`; this lane's own names are these two, and they are copied rather
    // than rebuilt so the pool carries the bytes the stages wrote.
    //
    // AN ABSENT ONE IS SAID, NOT SKIPPED. A run whose stage never wrote its assessment is a different
    // thing from a run that wrote one, and a publisher that copies what it finds and says nothing about
    // what it does not makes the two look identical to the next reader — which is the whole defect this
    // closes, one directory along.
    for (const name of ['knockout-findings.json', 'knockout-assessment.md']) {
      const src = join(runDir, name);
      if (existsSync(src)) {
        copyRO(src, name);
      } else {
        note(`knockout working record: ${name} is not in the run directory, so the delivered report has no engine text to be checked against`);
      }
    }
  },
  document: ({ doc, named, runId, codename, customerKey, findings, framework, overall, searchPolicy, tokens }) => knockoutReportDocument(doc, {
    runId, codename, customerKey, findings, framework, overall, searchPolicy: searchPolicy ?? null,
    depthNote: productCoverageNote(searchPolicy ?? null), tokens, reports: named,
  }),
  warn: (what, e) => note(what === 'not built'
    ? `knockout report document not built (non-fatal): ${e?.message ?? e}`
    : `knockout report document not written (non-fatal): ${e?.message ?? e}`),
  // A workbook that cannot be built no longer stops the batch: every name's report ships, and nothing names the workbook.
  workbook: ({ buildWorkbook }, reportDocument, { codename, runId }) => buildWorkbook(`knockout-audit-${codename ?? runId}.xlsx`, (at) => {
    const w = knockoutWorkbookOf(reportDocument);
    return buildKnockoutWorkbook(w.findings, w.sweepReceipts, at, w.registerCounts, w.qcFlags, w.framework, w.registerRecords, w.frameworkMethod, w.ownerChecks, w.parts, w.researchService);
  }),
  surfaces({ writeRO, writeDataFile, dropDataFile }, reportDocument, { doc: { markRows, single, reportUrlFor, filingRecords, registerRecords, logos, webPictures, demoData, origin, overallBadge }, named, runId, findings, overall, searchPolicy, delivery }, _kept, { auditFile }) {
    const reports = markRows.map((m, at) => {
      const { slug, file, band: markBand } = named[at];
      // The page reads the run's report document as written, for this name, with its surface beside it.
      writeRO(file, renderReport(pageDocument(reportDocument), {
        at, filingRecords, logos, webPictures, demoData, delivery,
        // The page's workbook control links the portal's audit route, the one the cover note links: the pool path to the
        // file reaches no handler. Null when the workbook could not be written, and then no control is drawn.
        auditHref: auditFile ? auditRouteFor(origin, runId) : null,
      }));
      // The run as data — what the assistant drafts client-facing mail from. One per report, so a per-mark
      // document's data is that mark's and not the batch's. A data file that cannot be written leaves this
      // name's report in place and the other names publishing; `dataFile` is null for it, so nothing points
      // at a file that is not there.
      const dataFile = writeDataFile(single ? 'report-data.json' : `report-data-${slug}.json`, () => knockoutReportDataOf(reportDocument, at));
      return { mark: m.name, slug, file, dataFile, url: reportUrlFor(slug), band: markBand ?? null };
    });
    // FILINGS IN THIS REPORT (watch-filings.mjs): each name's shown US and EU filings, from the same saved records, with the
    // document that shows them on a batch. Best-effort beside the data files; no saved records, no list, and an earlier
    // one is removed.
    if (filingRecords instanceof Map && filingRecords.size && registerRecords && !registerRecords.unavailable) {
      writeDataFile(WATCH_FILINGS_FILE, () => knockoutWatchFilings({ names: markRows.map((m, at) => ({ mark: m, slug: single ? null : named[at].slug })),
        registerRecords, filingRecords, issued: reportDocument?.run?.issued ?? null, issuedAt: reportDocument?.run?.issuedAt ?? null }));
    } else dropDataFile(WATCH_FILINGS_FILE);
    // report.md — front-matter compatible with archive greps (title/matter/overall_label)
    //
    // — AND IT NAMES THE DOCUMENTS (knockoutDocumentRoutes, below).
    const routes = knockoutDocumentRoutes(reports, { auditFile });
    writeRO('report.md', [
      '---',
      `title: "${knockoutRecordTitle(searchPolicy, runId)}"`,
      `matter: "${runId}"`,
      `overall_label: "${overall ?? ''}"`,
      `overall_badge: "${overallBadge}"`,
      '---',
      '',
      // — THE CROSS-MARK SURFACE, MARKED. The demo banner belongs on the page that groups every mark,
      // and there is no such page — this file's own header states that a multi-mark
      // run "writes no `report.html` AT ALL" and that report.md "is the ONLY file that names every mark
      // together". It is served from the pool and reachable by URL: it is the cross-mark document a
      // reader actually meets, and the banner goes on it.
      ...(demoBannerMd(demoData) ? [demoBannerMd(demoData).trimEnd(), ''] : []),
      `# Summary`,
      '',
      String(findings.batch?.executiveSummary ?? ''),
      ...routes,
    ].join('\n'));
    return { reports };
  },
  // The batch's record, from the document. A document that could not be built fails the publish here, after the pages
  // and before the record, as a throw in the record always has.
  meta: (reportDocument, { reports }) => knockoutMetaOf(reportDocument, { reports }),
  result({ read: { doc: { single, origin, statement, qcFlags, receipts }, runId }, pool: { poolRunDir }, workbook: { auditFile, auditError }, surfaces: { reports }, total }) {
    // `url` IS NULL FOR A BATCH, and that is the honest answer rather than a convenient one. A multi-name
    // knockout has no single report, so any one URL here would be the first name standing for all of them —
    // the very defect `reports` ended, re-entering through the delivery packet. Readers take `reports`; a
    // reader that only knows `url` gets null and fails visibly instead of linking one name in eight.
    const url = single ? reports[0]?.url ?? null : null;
    // qcFlags rides the result so the cover note enumerates the SAME projected lines the workbook does —
    // one projection, two surfaces (never a second one composed at the mail).
    // Composed HERE, from the pool URL this function already holds, so the mail never does string surgery
    // on a report URL to guess where the workbook is. One workbook per RUN — the batch's audit trail is one
    // document by design (it carries a Mark column), which is not the same question as the reports.
    //
    // `auditRouteFor`, not a pool path. Removing the string surgery fixed the DERIVATION and left the
    // DESTINATION exactly as dead — `<pool>/<runId>/<auditFile>` reaches no handler, on a batch and on a
    // single alike, which is every knockout ever delivered. `audit.xlsx` is the route literal; the portal
    // reads the run's real filename out of meta.json and sends it as the download name.
    const auditUrl = auditFile ? auditRouteFor(origin, runId) : null;
    return { runId, auditFile, auditError, auditUrl, url, reports, poolRunDir, statement, total, qcFlags, receipts: receipts.checked };
  },
};

/**
 * THE ROUTE FROM THE SUMMARY TO THE DOCUMENTS.
 *
 * On a multi-mark run `report.md` is the ONLY file that names every mark together, and it was a dead
 * end: nothing in it said the per-mark documents exist, let alone what they are called.
 *
 * That absence is what produced the reported defect, and the report was wrong about the cause. The claim
 * was that no register count reaches the client. Measured on the two runs it was about, `report.html`
 * carries "0 identical, 5 containing, 0 on close variations", and "Register search pending" — the
 * `registerEstimate` example wording — appears ZERO times in any delivered file, because registerEstimate
 * is workbook-only. What is true is that a multi-mark run writes no `report.html` AT ALL: the documents
 * are `report-<slug>.html`, one per mark. Look for the conventional name, find nothing, fall back to this
 * file, find prose with no counts. A filename convention read as a rendering defect.
 *
 * SO THIS RETURNS A ROUTE AND NEVER THE COUNTS. They are rendered once, in the documents named here. A
 * second render site for the same numbers is the drift this round has deleted four times over, and a
 * summary that restates a number it does not compute is the next thing to go stale.
 *
 * `report.md` is written into the served pool directory — reachable by URL though linked from nowhere —
 * so this doubles as the honest redirect for a reader who lands on it by mistake.
 *
 * Returns [] when there are no documents, so the caller appends nothing rather than an empty heading:
 * a "## Documents" section listing none would state an absence it cannot explain.
 * PURE.
 *
 * @param {Array<{mark:string, file:string, band:string|null}>} reports  one per published document
 * @param {{auditFile?:string|null}} [opts]
 * @returns {string[]} markdown lines to append, or []
 */
export function knockoutDocumentRoutes(reports, { auditFile = null } = {}) {
  const rows = (Array.isArray(reports) ? reports : []).filter((r) => r && r.file);
  if (!rows.length) return [];
  return [
    // — AN H1, BECAUSE IT IS A SIBLING SECTION AND NOT PART OF THE SUMMARY.
    // As `## Documents` this heading sat INSIDE the `# Summary` section: parseSections splits on /^# /m,
    // so `secs['Summary']` carried this list of pool filenames, and batchSummaryOf had to guess the
    // boundary by heading DEPTH instead of reading one. That guess is what broke the moment the summary
    // gained sub-headers of its own — it terminated the client's entry point at the first of them.
    // Promoted, the boundary is the section boundary, and both readers stop in the right place.
    '', `# ${KP.documents}`, '',
    ...rows.map((r) => `- **${r.mark ?? KP.unnamedMark}**${r.band ? ` — ${r.band}` : ''}: \`${r.file}\``),
    '',
    rows.length === 1
      ? KP.oneDocument
      : KP.manyDocuments,
    ...(auditFile ? [KP.receiptsIn(auditFile)] : []),
  ];
}

// The office's own page for each listed filing (office-record-links.mjs). Kept down here, below every
// line the rest of the tree cites by number.
import { addressListedFilings, reasonCellFor } from './office-record-links.mjs';
import { zurichStamp } from './report-dates.mjs';   // the dates a report prints, from its record
import { declaredRecordOrigins } from '../record-origins.mjs';
import { driverDir, ensureDriverDir, paths, readJson } from "../run-record.mjs";
import { researchForRun, readRunChoices } from '../engine/run-choices.mjs';   // the web-research service and engine the run recorded
import { WEB_RESEARCH_BEFORE_THE_SETTING } from '../web-research-names.mjs';
import { readRecordArtifacts, normalizeRecordUri } from "../registry-fidelity.mjs";
import { recordBodyFromLog } from "../../providers/_shared/ledger.mjs";   // the run record log's own index
import { knockoutWatchFilings, WATCH_FILINGS_FILE } from './watch-filings.mjs';   // Filings in this report, beside the data file

/**
 * The saved record of each filing the Knockout lists, by its normalised record id: the run's `_records/` copy where
 * there is one, else the body the run's record log holds. A filing whose record the run never saved is absent, and
 * its table row draws no register record. IMPURE: it reads the run.
 */
/**
 * The batch's record in the pool (meta.json), from the report document. `reports` is what publishing wrote for each
 * name, its data file included, which is publishing's own fact and not the run's.
 */
function knockoutMetaOf(document, { reports }) {
  if (!document) throw new Error('the report document could not be built, so the run record cannot be written');
  const { run, verdict, client, staff, build } = document;
  const { runId, codename, title, markNames, customerKey } = run;
  const served = client.servedModels, registerCounts = client.registerCounts, framework = document.framework.manifest;
  const tokens = build.tokens;
  return {
    runId, codename: codename ?? '', matter: runId,
    title,   // the product's name and how many names (readKnockoutDocument)
    markName: batchMarkName(markNames) ?? undefined,
    engineCommit: build.engineCommit,
    // The models that served the batch, named as a client may read them (tokens.mjs servedModels). Absent when
    // nothing was read, so a meta from before the record keeps its shape; [] when turns ran and named none a client may read.
    servedModels: served ?? undefined,
    client: null, customerKey: customerKey || 'generic',
    // WHICH ORGANISATION'S GENERIC this batch was filed under (readKnockoutDocument).
    organisation: run.organisation ?? undefined,
    issuedAt: run.issuedAt,
    renderedAt: build.renderedAt,
    kind: 'knockout-batch',
    marks: (client.findings?.marks ?? []).map((m) => ({ name: m.name, band: m.rating })),
    searchLevel: run.product.level ?? 'knockout',
    // The level's DISPLAY identity, stamped at publish exactly as the clearance lane stamps it. The
    // portal re-derived this from the level word because the knockout meta never carried it; a reader of
    // an archived meta had to know the registry by heart to tell Depth 1 from Depth 2.
    stageLabel: run.product.stageLabel ?? undefined,
    // `reportIdentity` WAS written here and read NOWHERE — one occurrence in the whole repository, this
    // one. A stored display label with no reader is not harmless: it is a second answer to "what is this
    // product called", frozen at publish, that would have started disagreeing with the registry the first
    // time a product was renamed — and nothing would have noticed, because nothing looks at it. The name
    // is derived on every render from `searchLevel`, which is right below and IS read. Deleted.
    // Depth 2 provenance — WHICH register was counted and when, so a reader of an archived run can
    // tell a screen that counted from one that did not without opening the workbook.
    registerCounts: registerCounts
      ? { provider: registerCounts.provider, takenAt: registerCounts.takenAt, marks: registerCounts.marks?.length ?? 0, counted: countedMarks(registerCounts) }
      : undefined,
    recordLinks: client.recordLinks?.tally ?? undefined,   // per office: linked, or cited by number and why; only where the register has no record pages
    recipe: run.provenance.recipe ?? undefined,
    enqueuedVia: run.provenance.enqueuedVia ?? undefined,
    parentRunId: run.provenance.parentRunId ?? undefined,
    tokens: tokens && (tokens.input || tokens.output) ? tokens : undefined,
    template: 'knockout',
    // `run` IS GONE. It carried the literal 'Knockout screen (Depth 1)' — a product name that is not the
    // product's name, at a rung of a ladder retired — into report-data.json, where nothing has ever
    // read it. The one `.run` reader in the tree parses report.html front matter and uses it as a DATE
    // fallback, so had this field ever been joined to that one it would have printed a product name where
    // a date belongs. The product is `meta.product`, written from the run's own frozen policy.
    overall: verdict.overall ?? '', badge: verdict.badge, date: run.issuedAt.slice(0, 10),
    auditFile: run.auditFile, statement: verdict.statement,
    // WHY THERE IS NO WORKBOOK, when the build threw. Absent when it built, so such a meta is unchanged.
    auditError: staff.auditError ?? undefined,
    framework: framework ? { key: framework.framework_key, title: framework.title, custom: framework.framework_key !== 'house-triage', bands: framework.bands.map((b) => ({ label: b.label, tone: b.tone })) } : undefined,
    // Present ⇒ this run has a report-data.json beside each name's report, in the Knockout's shape.
    // Stamped only when every name's data file wrote, as the clearance stamps it only when its one file wrote.
    reportSchema: reports.every((r) => r.dataFile) ? 'report-data/knockout-1' : undefined,
    // WHICH DOCUMENTS THIS RUN PUBLISHED, and for which name. Every reader that has to open,
    // serve or link a knockout's reports takes the list from here rather than deriving a filename: the
    // naming rule (one mark ⇒ `report.html`, several ⇒ `report-<slug>.html`) is written ONCE, above, and
    // nobody re-implements it. Absent on every pre-change meta, which is exactly the run that has one
    // report at `report.html` — so a reader that falls back to that name on absence is reading the
    // archive correctly, not guessing.
    // — `slug` RIDES. It was destructured away here while being computed twenty lines up, and
    // everything that links a batch's per-mark report needs it: reportsOf() reads it, the portal
    // builds `/portal/report/<runId>/<slug>/` from it, and resolveReportFile() matches on it. Without
    // it BOTH marks of a batch resolved to the run-level URL, which resolveReportFile answers null
    // for by design (a batch has no run-level document) — so every per-mark link 404'd, and the
    // clearances row printed a fallback saying the report was with us for a final read.
    reports: reports.map(({ mark, slug, file, dataFile, band, url }) => ({ mark, slug, file, dataFile, band, url })),
  };
}

// A REGISTER WHOSE SEARCH ROW IS A WHOLE RECORD (design, 2026-11-26: for the page only). Where the run saved no record
// body for a listed filing, the page reads the search row the run already holds, through the register's own normaliser.
// Nothing is written: what the rater reads (filing-goods.mjs, held bodies) is unchanged on both engines.
const SEARCH_ROW_RECORD = { signa: signaSearchRow };

/** The search rows the run's register units hold, by normalised record id. */
function searchRowsOf(runDir) {
  const out = new Map();
  let dir, names = [];
  try { dir = dirname(paths(runDir).registerBand('x')); names = readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return out; }
  for (const n of names) {
    let units = null;
    try { units = JSON.parse(readFileSync(join(dir, n), 'utf8')); } catch { continue; }
    for (const u of Array.isArray(units) ? units : [units]) {
      for (const row of Array.isArray(u?.records) ? u.records : []) {
        const key = normalizeRecordUri(row?.record_id);
        if (key && !out.has(key)) out.set(key, row);
      }
    }
  }
  return out;
}

export function filingRecordBodies(runDir, registerRecords) {
  const out = new Map();
  if (!runDir || !registerRecords) return out;
  const saved = readRecordArtifacts(runDir);
  const fromRow = SEARCH_ROW_RECORD[registerRecords.provider] ?? null;
  let rows = null;
  for (const m of Array.isArray(registerRecords.marks) ? registerRecords.marks : []) {
    for (const r of Array.isArray(m?.records) ? m.records : []) {
      const key = normalizeRecordUri(r?.recordId);
      if (!key || out.has(key)) continue;
      let body = saved.get(key) ?? recordBodyFromLog(paths(runDir).registerRecordBodies, r.recordId);
      if (!body && fromRow) { rows ??= searchRowsOf(runDir); const row = rows.get(key); body = row ? fromRow(row) : null; }
      if (body && typeof body === 'object' && !Array.isArray(body)) out.set(key, body);
    }
  }
  return out;
}

// THE PAGE READS THE RUN'S REPORT DOCUMENT AS WRITTEN: the JSON the run keeps, parsed back, so a page can read nothing
// the file does not hold. A document that could not be built leaves the pages nothing to read, and the publish stops.
function pageDocument(doc) {
  if (!doc) throw new Error('[report-document] not built, so the Knockout pages have nothing to read');
  return JSON.parse(JSON.stringify(doc));
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Pure-code publish step for the clearotron-driver: takes a finished run's two contract markdown files
// (report.md + audit.md, written by the report-synthesis / audit-emit stages) and renders + writes the
// delivery artifacts into the pool (`config.poolRoot`, which since has NO default — unset refuses),
// then regenerates the index.
//
// This is deterministic Node — NOT an LLM turn — so it cannot hang/timeout. The driver calls it directly
// (not via runStage). Run identity (runId/codename) comes from the driver's ctx.run; do NOT regenerate it.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, chmodSync } from 'node:fs';
import { grpRead, publishRun } from './shell.mjs';
import { join, dirname } from 'node:path';
import { readFold } from '../record-fold.mjs'; import { parseReport, parseAudit, stripInternal, parseCaseLawProfiles, parseCaseLawPreamble, joinCaseLawProfiles } from './parse.mjs';
import { renderReport } from './render-report.mjs'; import { emailConditionsOf } from './email-conditions.mjs';   // the box's conditions, read the same way by the delivery check
import { buildAudit } from './xlsx.mjs'; import { readDegradedPartRows, degradedPartRows, degradedAtPublish, storeStates, readDeliveredStores, mergeDegradedRows } from '../degraded-parts.mjs'; import { readDeclinations } from '../declination-tool.mjs'; import { frameSetAsideRows } from '../web-grid.mjs';   // — what synthesis set aside, with its grounds; and the stores the matter frame set aside, with its reason
import { parseFindingsJson, parseFindingsJsonLenient, deriveDisplayVerdict, projectCoverageJudgment, COVERAGE_AREA_STATES } from '../findings-model.mjs';
import { recordsOfDeliveredPositions } from '../declination-duty.mjs'; import { findingUris } from '../record-carry.mjs';   // — a position a finding delivers is not listed as set aside
import { readStore, requiredAbsent, nonClosingAbsences } from './publish-inputs.mjs'; import { coverageFormStamp, readCoverageForm } from '../coverage-form-io.mjs'; import { readReleasedFamilies, readWithheldFamilies } from '../withheld-families.mjs'; import { unitLabel } from '../coverage-form.mjs'; import { coverageUnitLabel } from '../coverage-ledger.mjs'; import { recallReceiptForOwnCompany } from '../recall-receipt.mjs';   // — and why an absence did not close; whose recall checks an audit lists
import { clearanceReportDocument, clearanceReportDataOf, clearanceRatingOf, clearanceWorkbookOf } from './report-document.mjs';
import { groupEntriesSurface, findingReferences } from './group-entries-surface.mjs';
import { groupAnswers } from '../register-groups.mjs';   // where the band shape carries the rule of one entry per later group   // the run's report as one document, and what it carries
import { searchDepthRecord, planTerritoriesOf, caseLawPassRecord, researchServices } from './search-depth.mjs'; import { readRunChoices } from '../engine/run-choices.mjs'; import { searchRecordsPath } from '../engine/mcp/own-search.mjs'; import { bandRecords } from '../named-band.mjs'; import { CASELAW_BRIDGES } from '../engine/mcp/gather-config.mjs';   // how much was read to reach the answer, as counts and tokens; and the case-law sources whose calls the court state reads
import { parseFrameworkManifest } from '../framework.mjs'; import { readFrozenMethod, FROZEN_METHOD_FILE } from '../framework-method.mjs';
import { rollupTokens } from '../tokens.mjs';
import { reportIdentityFor, productCoverageNote, isRegisterOnly, depthFor } from '../search-policy.mjs';
import { gradedWriteUpRung } from '../write-up-form.mjs';
import { readRecordArtifacts, bindFindingsToRecords, joinEvidenceStatus } from '../registry-fidelity.mjs';
import { SEARCHED_FORMS_CHECK, deliveredFailure } from '../predelivery-lint.mjs';
import { unrenderableConditions, clientStatement, clientConditions } from '../terminal-clamp.mjs';   // — the conditions that reach no client surface; the cover note's
import { runLog } from '../log.mjs';   // — one line in the run record when one does
import { PROVIDERS, config } from '../driver.config.mjs';
import { declaredRecordOrigins } from '../record-origins.mjs';
import { NEUTRAL_DELIVERY, loadProfiles } from '../profiles.mjs';
import { demoBannerMd } from './demo-marking.mjs';   // 2134 — every SURFACE
import { readReportDocument } from './read-document.mjs';   // the one document reader: the reads every report makes, then the clearance's
import { WARM_ROOT, WARM_ROOT_DARK, WARM_ROOT_DARK_EXPLICIT, THEME_INIT, THEME_INIT_EXPLICIT, FAVICON_LINK, BRAND, EMAIL_TIER, EMAIL_COLOURS as EC, EMAIL_CARD, EMAIL_CARD_FONT, emailCardCss, emailPillColours, BAND_BY_TONE } from '../../shared/brand.mjs'; import { TEXT_FONT_STYLE } from '../../shared/brand-fonts.mjs';   // the text face, carried in the page rather than fetched
import { NAV_CSS, siteNav, siteFab } from '../../shared/site-nav.mjs';
import { anonAssets, anonClient, anonMark } from '../../shared/anon-overlay.mjs';

import { escapeText as esc, escapeAttr as escAttr } from '../../shared/html-escape.mjs';
// esc for text, escAttr for an attribute's value: esc alone is quote-blind
const dateOf = run => (String(run).match(/\d{4}-\d{2}-\d{2}/) || ['undated'])[0];

// Newest-first run order for every pool listing (staff index, per-customer indexes, pool-admin list).
// Date-first, then the publish timestamp WITHIN the day, then matter. issuedAt must stay the tiebreaker
// inside a date — sorting on raw issuedAt||date would interleave displayed dates when a run dir was
// (re)created on a later day than its run date (live case: novapulse). Runs without issuedAt (pre-
// backfill metas) sort after stamped same-day runs, which only affects same-day legacy ties.
export const runOrder = (a, b) =>
  b.date.localeCompare(a.date) ||
  String(b.issuedAt || '').localeCompare(String(a.issuedAt || '')) ||
  a.matter.localeCompare(b.matter);

// The Run column's HH:mm (Europe/Zurich) from the persisted issuedAt — shown only when the Zurich date
// matches the meta date, so a backfilled timestamp from a dir created days later never displays a
// misleading time next to the run's own date.
function issuedTime(r) {
  if (!r || !r.issuedAt) return '';
  try {
    const d = new Date(r.issuedAt);
    if (Number.isNaN(d.getTime())) return '';
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    if (day !== r.date) return '';
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  } catch { return ''; }
}

// W-3 — the client-export gate: the ONE allowed hard structural refusal. Pure + exported so
// it is unit-tested in isolation. Returns { released, reasons }. The judgment "could the thing that failed
// realistically change the answer we give the client?" is encoded as DETERMINISTIC structural signals —
// any one firing CLOSES the client export (a loud CLOSE-BEFORE-FILING banner is stamped on it; the
// internal report always ships untouched). Honestly-DISCLOSED gaps (coverage-limited / deferred / open /
// envelope_note / unverified-URL) are flag-only and NEVER close — closing on a disclosed partial would
// fire on every routine run. Caller FAILS CLOSED: any throw here ⇒ closed with "gate-evaluation-error".
export function evaluateClientGate({ coverage = [], lintFailingIds = [], escalationFailed = [], findingsError = null, quarantined = [], findingsStale = [], inputsAbsent = [] } = {}) {
  const reasons = [];
  // A4 (2026-07-28 postmortem): every push site pairs its prose reason with a STABLE MACHINE CODE. The codes are
  // what the recovery ladder signs (failureSignature hashes the sorted unique code set), so wording or
  // row-count drift between attempts can never re-arm a per-signature park budget. Lint-derived codes
  // are the id FAMILY (`lint:<family>`), never per-ordinal — `correction-consistency:3` and `:client:2`
  // are the same defect class to the budget. Codes are additive: `reasons` keeps its exact prose.
  const reasonCodes = [];
  const push = (code, text) => { reasonCodes.push(code); reasons.push(text); };
  // (0) A1 — the reviewer's corrections did not reach the structured findings the client
  // surfaces render from (the corrective pass left findings.json stale after a followup demand):
  // the client cards may carry facts the review already corrected or killed.
  if (Array.isArray(findingsStale) && findingsStale.length)
    push("findings-stale", W.heldBecause.findingsStale(`${findingsStale.slice(0, 3).join(", ")}${findingsStale.length > 3 ? ", …" : ""}`));
  // (1) doc-35 close-the-loop: a core search layer in state "not-searched" NO LONGER closes the client
  // export. An in-scope channel a search layer CAN reach is a CLOSE target (run it) or a clean forward
  // action — never a ⛔ CLOSE-BEFORE-FILING banner. The gate now closes ONLY when the data cannot be
  // trusted or no reasoned view can be formed (reasons 2–5), not because a reachable search was skipped.
  // (2) a load-bearing escalation the system ITSELF raised did not complete (D1).
  // Plain English — these reasons are read by a lawyer, not the people who built the pipeline. The internal
  // axis ids stay in the run log / audit; the surfaced reason says what happened in words a reader understands.
  if (Array.isArray(escalationFailed) && escalationFailed.length)
    push("escalation-failed", W.heldBecause.escalationFailed);
  // (3) internally-inconsistent registration facts survive in the delivered report (A2). record-coverage
  // (an unverified/unfetched URL, E1) is flag-only — it cannot change the answer, it just isn't confirmed.
  const ids = (lintFailingIds || []).map(String);
  if (ids.includes('registry-record-match')) push('lint:registry-record-match', W.heldBecause.recordMismatch);
  if (ids.includes('registry-arithmetic')) push('lint:registry-arithmetic', W.heldBecause.countsDoNotAddUp);
  // (3b) A1 — a finding the reviewer WITHDREW still appears on a delivered surface after the
  // redo attempts (ids are per-ordinal: correction-consistency:<ord> / :client:<ord>): the reader
  // would see a conflict the review already killed.
  if (ids.some((id) => id.startsWith('correction-consistency:'))) push('lint:correction-consistency', W.heldBecause.withdrawnStillShown);
  // (3c) ION/copper-foundry (2026-07-22): the deliverable states a search tool was blocked/permission-denied.
  // That is not a disclosed gap — it is a false explanation for one, and it excused count-only sampling over
  // high-volume owner queries. It CANNOT be flag-only: a lawyer reading "the tool was blocked" reads
  // the missing coverage as unavoidable. The narrative is the reasoning BEHIND the report, not a filed
  // surface, so a narrative-only hit stays flag-only.
  // The predicate is the exact id family, not a bare prefix: the report surface's id IS the bare string, so
  // `startsWith` alone would hand the gate to any future id merely PREFIXED with it (an observability-only
  // `permission-prose-candidates` would silently start closing client exports).
  // The reason does NOT assert the claim is false: the lint fires on a co-occurrence of words, and the same
  // words appear when a tool genuinely did fail. Saying "that claim is false" to a lawyer over an honest
  // disclosure would put a falsehood in the CLOSE-BEFORE-FILING banner — the one surface that must not lie.
  // It says what the gate can prove from the id: on this configuration that explanation is normally a
  // by-design exclusion, and either way the coverage has to be re-established.
  const isPermissionProse = (id) => id === 'permission-prose' || id.startsWith('permission-prose:');
  if (ids.some((id) => isPermissionProse(id) && !id.startsWith('permission-prose:narrative')))
    push('lint:permission-prose', W.heldBecause.permissionProse);
  // (4) the machine findings could not be parsed — the data-driven surfaces are unverifiable.
  if (findingsError) push('findings-unreadable', W.heldBecause.findingsUnreadable);
  // (5) A3 — a malformed finding was quarantined (dropped from the rendered set): the client export must never
  // ship silently missing a finding, so it closes for review (the internal report shows the exclusion + the audit records it).
  if (Array.isArray(quarantined) && quarantined.length)
    push('finding-quarantined', W.heldBecause.findingQuarantined);
  // (6) — A PUBLISH INPUT WAS NOT THERE AT ALL. Distinct from (4): findingsError means the file was
  // present and could not be read back, this means it was never there, and until this arm existed the
  // second case set no signal whatsoever — an absent findings.json produced findings=[]/coverage=[] and
  // rode the success path, so a report built from nothing was byte-for-byte a report from a clean search.
  //
  // The list is RECORDED whatever the gating (it rides the return and lands on meta.json), and only a
  // store PUBLISH_INPUTS rules `required` closes. Every store is `optional` today — deliberately, so
  // that re-rendering an archived run cannot rewrite the released status of delivered client work — so
  // this push cannot fire on any live path. It is the tripwire for the first store ruled required, and
  // the recording above it is what actually does the work today.
  const closing = requiredAbsent(inputsAbsent);
  if (closing.length)
    push('publish-input-absent', W.heldBecause.inputAbsent(closing.join(', ')));
  return { released: reasons.length === 0, reasons, reasonCodes, inputsAbsent: [...(Array.isArray(inputsAbsent) ? inputsAbsent : [])], notClosing: nonClosingAbsences(inputsAbsent) };   // `notClosing` EXPLAINS a recorded absence that did not hold the release (publish-inputs.mjs nonClosingAbsences) — it decides nothing
}

// T3 (H3) — the machine-QC INPUT assembly. Mirrors publishReport's own reads exactly (the
// strict→lenient findings degrade + the _driver sinks) so an out-of-band evaluation (tests, tooling)
// judges with the same pair of eyes as publish. The pipeline preflight that used to call this is gone
// (one report) — publishReport's in-publish evaluation is the single live caller.
export function assembleReleaseInputs(reportMdPath, findingsJsonPath) {
  let coverage = [], quarantined = [], findingsError = null;
  const base = dirname(reportMdPath);
  const inputsAbsent = [];
  // — the SAME three-state read publishReport now uses, through the same helper. This mirror
  // carried the identical no-else defect, and a mirror maintained by inspection is what was: the
  // twin dies by construction here, not by someone remembering to patch both.
  const fj = readStore(base, 'findings.json',
    { path: (findingsJsonPath && existsSync(findingsJsonPath)) ? findingsJsonPath : null });
  if (fj.state === 'absent') inputsAbsent.push('findings.json');
  else if (fj.raw == null) findingsError = fj.error;   // present but unreadable — damaged, never a clean empty
  else {
    const raw = fj.raw;
    try { const v = parseFindingsJson(raw); coverage = v.coverage; }
    catch (e) {
      try {
        const v = parseFindingsJsonLenient(raw);
        if (v.quarantined.length && v.findings.length) { coverage = v.coverage; quarantined = v.quarantined; }
        else findingsError = e.message;
      } catch { findingsError = e.message; }
    }
  }
  const readSink = (name) => {
    const s = readStore(base, `_driver/${name}`);
    if (s.state === 'absent') inputsAbsent.push(`_driver/${name}`);
    return s.value;
  };
  const lintSink = readSink('predelivery-lint.json');
  const escSink = readSink('escalation-state.json');
  const correctionsSink = readSink('corrections-state.json');
  return {
    coverage,
    lintFailingIds: Array.isArray(lintSink?.failures) ? lintSink.failures.map(String) : [],
    escalationFailed: Array.isArray(escSink?.failed) ? escSink.failed : [],
    findingsError,
    quarantined,
    findingsStale: Array.isArray(correctionsSink?.stale) ? correctionsSink.stale : [],
    inputsAbsent,
  };
}

// Cordillera brand pack (locked): limestone-cream + crimson, Plus Jakarta Sans. Crimson is the only strong accent;
// health states use warm-palette tones. Brand tokens come from the shared brand.mjs module.
const INDEX_CSS = `
 ${WARM_ROOT}
 ${NAV_CSS}
 *{box-sizing:border-box}
 body{margin:0;font:15px/1.6 'Plus Jakarta Sans','Helvetica Neue',Helvetica,Arial,sans-serif;color:var(--ink);background:var(--bg)}
 .wrap{max-width:1000px;margin:0 auto;padding:24px 22px 60px}
 header.rep{background:transparent;color:var(--ink);border-bottom:1px solid var(--line);border-radius:0;padding:6px 0 20px;margin-bottom:22px}
 header.rep .tag{display:inline-flex;align-items:center;gap:10px;font-size:11px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:var(--crimson-mid)}
 header.rep h1{margin:.28em 0 .14em;font-size:30px;letter-spacing:-.02em;line-height:1.08;font-weight:700}
 header.rep .meta{font-size:13px;color:var(--muted);margin-top:6px}
 a{color:var(--crimson);text-decoration:none} a:hover{text-decoration:underline}
 code{font-family:'Fira Code',ui-monospace,Menlo,Consolas,monospace;font-size:12px;color:var(--muted)}
 table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;margin-bottom:8px}
 th,td{text-align:left;padding:11px 13px;border-bottom:1px solid var(--line);font-size:13.5px;vertical-align:top}
 th{background:var(--crimson-deep);color:#f0e8d8;font-size:11px;letter-spacing:.08em;text-transform:uppercase}
 tr:last-child td{border-bottom:none}
 .b{display:inline-block;color:#fff;font-weight:700;font-size:12px;padding:2px 9px;border-radius:999px}
 .b-clear{background:var(--clear);color:var(--clear-on)}.b-low,.b-l2{background:var(--low);color:var(--low-on)}.b-med,.b-mh,.b-l3{background:var(--med);color:var(--med-on)}.b-high,.b-l4{background:var(--high);color:var(--high-on)}.b-severe{background:var(--severe);color:var(--severe-on)}.b-l1{background:var(--h-grey)}
 .stmt{display:block;margin-top:3px;font-size:11.5px;color:var(--muted,#6b5d50);max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .hold{display:inline-block;background:var(--crimson);color:#fff;font-weight:700;font-size:11px;padding:1px 7px;border-radius:999px;margin-left:6px} .disc{display:inline-block;border:1px solid var(--line);color:var(--muted);font-size:11px;padding:1px 7px;border-radius:999px;margin-left:6px}
 .hpill{display:inline-block;color:#fff;font-weight:700;font-size:11.5px;padding:3px 11px;border-radius:999px;white-space:nowrap}
 .filterbar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 12px}
 .filterbar .flbl{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--crimson-mid);font-weight:700}
 .filterbar select{font:inherit;font-size:13px;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 9px}
 .filterbar input[type=search]{font:inherit;font-size:13px;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 11px;min-width:min(280px,100%)}
 .filterbar .nomatch{font-size:13px;color:var(--muted)}
 .pager{display:flex;align-items:center;gap:10px;margin:10px 0 4px}
 .pager button{font:inherit;font-size:12px;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:4px 10px;cursor:pointer}
 .pager button:disabled{opacity:.4;cursor:default}
 .pager .pcount{font-size:12px;color:var(--muted)}
 .rollup{display:inline-flex;flex-wrap:wrap;gap:6px 16px;align-items:center}
 details.archive-roll{background:var(--card);border:1px solid var(--line);border-radius:12px;margin-top:18px;padding:2px 16px}
 details.archive-roll>summary{cursor:pointer;list-style:none;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:13px 0;font-size:13.5px}
 details.archive-roll>summary::-webkit-details-marker{display:none}
 details.archive-roll>summary::before{content:"\\25B8";color:var(--crimson-mid);font-weight:700;margin-right:6px}
 details.archive-roll[open]>summary::before{content:"\\25BE"}
 details.archive-roll>summary .arch-h{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--crimson-mid);font-weight:700}
 details.archive-roll>summary .arch-n{font-size:12px;color:var(--muted)}
 details.archive-roll table{margin:4px 0 12px}
 nav.nav{display:flex;flex-wrap:wrap;gap:7px 14px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 16px;margin-bottom:14px;font-size:13px}
 nav.nav .nav-h{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--crimson-mid);font-weight:700}
 nav.nav .nav-sep{color:var(--muted);font-size:11px;letter-spacing:.08em;text-transform:uppercase;margin-left:4px}`;

function indexRows(runs, { reportFile, linkPrefix = '', showAudit = true, client = false }) {
  return runs.map(r => {
    // Machine-QC state (meta.clientGate is the historical stamp name): a STAFF-surface pill pointing the
    // reviewer at the audit workbook. It no longer decides anything — one report, always listed, always
    // linked; the delivery-language "⛔ on hold" pill is retired with the split.
    const qcFailed = !client && r.clientGate && r.clientGate.released === false;
    // Demo anonymisation (inert on the client-facing per-customer index — no overlay there): the matter
    // (slug) + project (title) are marks → blur; the report/audit links carry the slug in the runId → the
    // anchors are neutralised; the client column → aliased. Keyed by customerKey + runId so a demo run is
    // exempt and shows real.
    const ck = r.customerKey || '';
    const runAttrs = `data-anon-href data-anon-key="${attrValue(ck)}" data-anon-run="${attrValue(r.runId)}"`;
    const mark = anonMark(r.matter, { key: ck, run: r.runId });
    const matterCell = `<a ${runAttrs} href="${linkPrefix}${attrValue(r.runId)}/${reportFile}">${mark}</a>`;
    // Run cell: staff surfaces show date · HH:mm (Zurich, same-day issuedAt only) · codename; the
    // customer-facing per-customer index shows the date ONLY — codenames and timestamps are internal.
    const t = client ? '' : issuedTime(r);
    const runCell = client ? esc(r.date) : `${esc(r.date)}${t ? ` · ${esc(t)}` : ''} · <code>${esc(r.codename || '')}</code>`;
    return `    <tr data-client="${attrValue(ck)}">
      <td>${matterCell}</td>
      <td>${anonMark(r.title, { key: ck, run: r.runId })}</td>
      <td>${anonClient(r.client, ck)}</td>
      <td><span class="b b-${attrValue(bandClassOf(r))}">${esc(r.overall)}</span>${qcFailed ? ' <span class="hold" title="machine QC checks failed — see the audit workbook">⚠ QC</span>' : ''}${!client && !qcFailed && r.clientGate?.inputsAbsent?.length ? ` <span class="disc" title="${escAttr(`published without ${r.clientGate.inputsAbsent.join(', ')} — each declared optional, so the release stands; the report was built without it`)}">◦ built without an input</span>` : ''}${
        // The report's own conclusion beside the band pill (ruled 2026-09-22: the report is the master),
        // never a second summary. A meta.json written before the caption was kept shows the pill alone:
        // its stored statement could say "on hold", which was never true. The pill carries the rating,
        // the single headline on this short surface.
        r.caption ? `<span class="stmt" title="${escAttr(r.caption)}">${esc(r.caption)}</span>` : ''}</td>
      <td>${runCell}</td>${showAudit ? `
      <td>${r.auditFile ? `<a ${runAttrs} href="${linkPrefix}${attrValue(r.runId)}/${attrValue(r.auditFile)}">audit.xlsx</a>` : '—'}</td>` : ''}
    </tr>`;
  }).join('\n');
}

// ONE report: the "Review & iteration version · internal" / "Clean final version ·
// client-facing" header pills are retired with the split they printed on the page. Both indexes link the
// same report.html; what still differs between them is audience presentation (staff nav/filter/audit
// column vs the customer page's date-only rows and explicit-light theme), not the document.

// Client filter for the STAFF index: a dropdown that shows/hides table rows by their data-client (customerKey).
// MARKUP ONLY — the behaviour lives in the combined filter+pager script emitted unconditionally by indexPage
// (the old inline IIFE here cached the rows at parse time, BEFORE the table existed, so it filtered nothing).
// Omitted when there are fewer than two clients — nothing to filter. Labels are aliased in demo mode.
function clientFilterBar(clients) {
  if (!clients || clients.length < 2) return '';
  // data-anon="client" goes on the <option> itself (a span inside <option> is invalid) so the demo overlay
  // aliases the visible label in privacy mode; the value stays the raw customerKey that data-client matches.
  const opts = clients.map(c => `<option value="${attrValue(c.key)}" data-anon="client" data-anon-key="${attrValue(c.key)}">${esc(c.label)}</option>`).join('');
  return `<div class="filterbar"><label class="flbl" for="clientFilter">Client</label>` +
    `<select id="clientFilter"><option value="">All clients</option>${opts}</select></div>`;
}

// Pager chrome + the ONE combined filter/pager script, emitted unconditionally by indexPage (staff AND
// per-customer indexes — customer/generic already holds >20 runs). Ships `hidden`: no-JS pages degrade to
// the flat, fully-visible table with no dead buttons.
const PAGER_BAR = `<div class="pager" id="pager" hidden>
    <button type="button" id="pgPrev">&#8249; ${IX.previous}</button>
    <span class="pcount" id="pcount"></span>
    <button type="button" id="pgNext">${IX.next} &#8250;</button>
  </div>`;

// Report search — a text box that filters rows by their content (matter, project, verdict, date), composing
// with the client <select> and the pager. Ships `hidden`: no-JS pages degrade to the full flat table, and
// PAGER_SCRIPT reveals it only when the table is large enough to warrant searching (>8 rows). Emitted on every
// index (staff + per-customer), so it scales the client-facing matter history to many reports.
const SEARCH_BAR = `<div class="filterbar" id="repSearchBar" hidden>
    <label class="flbl" for="repSearch">${IX.search}</label>
    <input id="repSearch" type="search" placeholder="${IX.searchPlaceholder}" autocomplete="off" aria-label="${IX.searchLabel}">
    <span class="nomatch" id="repNoMatch" hidden>${IX.noMatch}</span>
  </div>`;

// One apply() = filter-then-page. Rows are queried LAZILY on every pass (the parse-time cache was the
// dead-filter bug) and partitioned by closest('details.archive-roll'): fold rows only ever filter-toggle,
// main-table rows additionally page (20/page). DISPLAY-TOGGLE ONLY — never clone/move nodes: the demo anon
// overlay caches per-node state and observes childList mutations; style.display writes are invisible to it.
// The single #pcount counter replaces the old fcount so the page never shows two competing numbers.
const PAGER_SCRIPT = `<script>(function(){
var PER=20,page=1;
var s=document.getElementById("clientFilter");
var q=document.getElementById("repSearch");
var sbar=document.getElementById("repSearchBar");
var nomatch=document.getElementById("repNoMatch");
var bar=document.getElementById("pager"),prev=document.getElementById("pgPrev"),next=document.getElementById("pgNext"),cnt=document.getElementById("pcount");
function apply(){
var v=s?s.value:"";
var query=q&&q.value?q.value.trim().toLowerCase():"";
var rows=[].slice.call(document.querySelectorAll("tr[data-client]"));
var main=[],fold=0;
rows.forEach(function(r){
var m=(!v||r.getAttribute("data-client")===v)&&(!query||(r.textContent||"").toLowerCase().indexOf(query)>=0);
if(r.closest("details.archive-roll")){r.style.display=m?"":"none";if(m&&(v||query))fold++;}
else if(m)main.push(r);
else r.style.display="none";
});
var M=main.length,P=Math.max(1,Math.ceil(M/PER));
if(page>P)page=P;if(page<1)page=1;
var a=(page-1)*PER,b=Math.min(page*PER,M);
main.forEach(function(r,i){r.style.display=(i>=a&&i<b)?"":"none";});
var paged=M>PER,active=v||query;
if(nomatch)nomatch.hidden=!(active&&M===0);
if(!bar)return;
bar.hidden=!paged&&!active;
prev.hidden=next.hidden=!paged;
prev.disabled=page<=1;next.disabled=page>=P;
var t=paged?(a+1)+"\\u2013"+b+${JSON.stringify(IX.of)}+M:String(M);
if(active)t+=${JSON.stringify(IX.shown)};
if(active&&fold)t+=" \\u00b7 "+fold+${JSON.stringify(IX.retired)};
cnt.textContent=(active||paged)?t:"";
}
if(sbar&&document.querySelectorAll("tr[data-client]").length>8)sbar.hidden=false;
if(s)s.addEventListener("change",function(){page=1;apply();});
if(q)q.addEventListener("input",function(){page=1;apply();});
if(prev)prev.addEventListener("click",function(){page--;apply();});
if(next)next.addEventListener("click",function(){page++;apply();});
apply();
})();</script>`;

// theme: 'staff' (default) = full theming — dark block WITH the @media auto-dark branch + the OS-aware
// pre-paint init (the toggle button arrives via the staff nav). 'client' = explicit choice ONLY — dark
// block WITHOUT any @media (first view is always light; 'prefers-color-scheme' must not appear in client
// output), the explicit-init variant, and a standalone toggle in the header (the page has no nav).
function indexPage({ heading, sub, rows, auditCol, filter = '', archive = '', nav = '', anon = { head: '', js: '' }, theme = 'staff' }) {
  const client = theme === 'client';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(heading)}</title>
${TEXT_FONT_STYLE}${FAVICON_LINK}${client ? THEME_INIT_EXPLICIT : THEME_INIT}
<style>${INDEX_CSS}${client ? WARM_ROOT_DARK_EXPLICIT : WARM_ROOT_DARK}</style>${anon.head}</head><body class="has-glow">${nav}<div class="wrap">
  <header class="rep"><div class="tag">${esc(BRAND.name)} · ${esc(BRAND.product)}</div><h1>${esc(heading)}</h1><div class="meta">${sub}</div></header>${client ? siteFab({ anon: false }) : ''}
  ${SEARCH_BAR}
  ${filter}
  <table>
    <tr><th>${IX.columns.matter}</th><th>${IX.columns.project}</th><th>${IX.columns.client}</th><th>${IX.columns.overall}</th><th>${IX.columns.run}</th>${auditCol ? `<th>${IX.columns.audit}</th>` : ''}</tr>
${rows}
  </table>
  ${PAGER_BAR}
  ${archive}
  ${PAGER_SCRIPT}
</div>${anon.js}</body></html>`;
}

// The curated-visibility tag store (sidecar at the pool root, NOT meta.json — meta.json is rewritten on every
// republish so a flag there would be lost). Shape: { archived: ["<runId>", ...] }. A run is VISIBLE unless its
// runId is listed → new runs appear automatically; archiving is an explicit act. Absent/garbled ⇒ empty set
// (today's flat-index behaviour). Re-exported so pool-admin.mjs and the portal read/write the SAME file the
// index renders from; the implementation moved to ./archive-tags.mjs so the portal service can read the
// sidecar without importing this renderer. Imported as well as re-exported — `export ... from` re-exports
// without binding the name in this module's scope, and regenIndex below calls readArchivedSet directly.
export { ARCHIVE_TAGS_FILE, readArchivedSet, updateArchived } from './archive-tags.mjs';
import { readArchivedSet } from './archive-tags.mjs'; import { attrValue, hrefAttr } from './attr.mjs';   // a quoted attribute, and an href

// Collapsible "Older / retired runs" fold for the STAFF index: a count in the summary (so viewers see how many
// runs we've done) with the names hidden until expanded. Named distinctly from the "Clearance reports" tab so
// the fold isn't confused with the page itself. Returns '' when nothing is retired (index stays a flat table).
function archiveBlock(archivedRuns) {
  if (!archivedRuns.length) return '';
  return `<details class="archive-roll">
    <summary><span class="arch-h">Older / retired runs</span><span class="arch-n">${archivedRuns.length} run(s)</span></summary>
    <table>
      <tr><th>Matter</th><th>Project</th><th>Client</th><th>Overall</th><th>Run</th><th>Audit</th></tr>
${indexRows(archivedRuns, { reportFile: 'report.html', showAudit: true })}
    </table>
  </details>`;
}

// The floating cross-page nav (Archive · Run status + client views) is the shared siteNav from
// ../../site-nav.mjs — rendered on the STAFF index only (the customer pages are otherwise unreachable),
// NEVER on a client-facing per-customer index. Active page = 'index'.

// Rebuild the pool index from every run's meta.json (newest first): the STAFF all-runs index (links
// report.html + audit) AND, additively (D3), one per-customer index per account linking the SAME
// report.html — one report; the per-customer pages differ in chrome, not document.
export function regenIndex(poolDir) {
  const runs = readdirSync(poolDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'customer' && existsSync(join(poolDir, d.name, 'meta.json')))
    // Normalize customerKey ONCE at the read boundary so every consumer (rows' data-client, byCustomer,
    // clientList, siteNav) sees the same canonical key — historical metas predate the field and used to
    // land as data-client="" rows no filter option could ever match.
    .map(d => { const m = readJson(join(poolDir, d.name, 'meta.json')); m.customerKey = m.customerKey || 'generic'; return m; })
    .sort(runOrder);

  // Staff all-runs index — every run, links report.html + audit (employees keep full access).
  // Curated visibility (sidecar archive-tags.json): the visible runs lead the table; archived runs collapse
  // into a count-only "Archive" fold at the bottom. Absent tags ⇒ everything visible (unchanged behaviour).
  // The partition preserves the newest-first sort (both slices are taken from the already-sorted `runs`).
  const archivedSet = readArchivedSet(poolDir);
  const visible = runs.filter(r => !archivedSet.has(r.runId));
  const archivedRuns = runs.filter(r => archivedSet.has(r.runId));

  // Bucket by customer up front — the per-customer indexes consume it AND the staff nav links each one (the
  // customer pages are otherwise unreachable from the staff index). customerKey DEFAULTS to
  // 'generic' for historical metas that predate the field — one undefaulted old meta would otherwise break
  // the bucketing for EVERY index.
  const byCustomer = new Map();
  for (const r of runs) {
    const key = r.customerKey || 'generic';
    if (!byCustomer.has(key)) byCustomer.set(key, []);
    byCustomer.get(key).push(r);
  }

  // Distinct clients (customerKey → a representative display label) for the in-page client filter, sorted by
  // label. Built from byCustomer so it covers every account with a run (visible or retired).
  const clientList = [...byCustomer.entries()]
    .map(([key, crs]) => ({ key, label: (crs.find(r => r.client)?.client) || key }))
    .sort((a, b) => a.label.localeCompare(b.label));

  // Display names for the nav's Clients dropdown + the per-customer headings: profile .name first, then the
  // runs' client string (the filter label), then the raw key. Loaded BEFORE the staff index write so the
  // staff nav lists display names, not internal key slugs.
  let profileNames = new Map();
  try { profileNames = loadProfiles(); } catch { /* profiles unreadable ⇒ fallbacks below */ }
  const labelOf = new Map(clientList.map(c => [c.key, c.label]));
  const displayOf = new Map([...byCustomer.keys()].map(k => [k, profileNames.get(k)?.name || labelOf.get(k) || k]));

  const idx = join(poolDir, 'index.html');
  writeFileSync(idx, indexPage({
    heading: 'Clearance reports',
    sub: archivedRuns.length
      ? `${visible.length} shown · ${archivedRuns.length} retired · ${runs.length} report(s) total · access-controlled · noindex. Behind the deployment's auth proxy in production.`
      : `${runs.length} report(s) · access-controlled · noindex. Behind the deployment's auth proxy in production.`,
    rows: indexRows(visible, { reportFile: 'report.html', showAudit: true }),
    auditCol: true,
    filter: clientFilterBar(clientList),
    archive: archiveBlock(archivedRuns),
    // The nav's "Clients" dropdown links per-customer PAGES; exclude 'generic' — it has no client-facing page
    // (leak-#9 fix above), so a link to customer/generic/index.html would 404. The staff row filter keeps it.
    nav: siteNav(poolDir, 'index', [...byCustomer.keys()].filter(k => k !== 'generic'), '', { labels: displayOf }),
    anon: anonAssets(),                          // demo anonymisation — STAFF index only (never the client export)
  }));
  try { chmodSync(idx, 0o640); } catch { /* best-effort; group-read via set-gid pool */ }

  // D3 — per-customer indexes at customer/<key>/index.html: only that account's runs, linking THE report
  // (report.html — one report) two levels up. The page is template-identical to the
  // staff index minus the staff chrome. NO staff nav here — internal surfaces never reach a
  // customer-facing page.
  // Do NOT chmod the customer dirs: they inherit the set-gid pool group (an explicit dir chmod here was the
  // 2026-06-02→-06-08 Caddy-403 bug — see the publishReport comment). Only the index FILES get 0o640.
  // The page heading speaks the customer's DISPLAY name (profile .name), never the internal key slug —
  // "Trademark clearance — foxglade" read as an internal id on a client-facing page. Best-effort: profiles
  // unreadable ⇒ fall back to the filter label (the runs' client string) ⇒ the key (displayOf, built above).
  for (const [key, crs] of byCustomer) {
    // LEAK-#9 fail-closed: NEVER emit a client-facing customer/generic/index.html. 'generic' is the shared
    // bucket for runs with no resolved customer — a per-customer *client* page for it would co-list multiple
    // real customers' matters on one "client-facing" index. Uncustomered runs stay on the STAFF index only;
    // they get no client-facing page here and are invisible to the client-access host (service.mjs filters
    // them too). (Owner decision 2026-07-10: unkeyed/generic invisible to every client surface.)
    if (key === 'generic') continue;
    const dir = join(poolDir, 'customer', key);
    mkdirSync(dir, { recursive: true });   // inherits the set-gid group; never chmod the dir
    const cidx = join(dir, 'index.html');
    // ONE report: a run you have rights to is always listed and always linked. The
    // old clientGate suppression (a held run vanished from this page) is gone — the machine checks live
    // on the audit workbook now and decide nothing about who may read. The precedent is the knockout
    // lane's own collapse note: two renderings of one run is how the wrong link gets sent.
    writeFileSync(cidx, indexPage({
      heading: IX.heading(displayOf.get(key) || key),
      sub: IX.subheading(crs.length),
      rows: indexRows(crs, { reportFile: 'report.html', linkPrefix: '../../', showAudit: false, client: true }),
      auditCol: false,
      theme: 'client',                           // explicit-light: toggle only, NO @media auto-dark on a customer page
    }));
    try { chmodSync(cidx, 0o640); } catch { /* best-effort */ }
  }
  writeChromeAsset(poolDir);   // D — refresh the linked chrome stylesheet the internal reports reference
  return runs.length;
}

// Make a just-written path group-readable (Caddy serves via the caddy group; the pool dir is set-gid).

// D — the shared chrome stylesheet: the nav + toggle + floating-fab CSS written ONCE to <pool>/assets/chrome.css
// so the INTERNAL report.html can <link> it (chromeHref) instead of inlining. A cosmetic nav/theme tweak then
// reaches every already-published internal report on the next view (Caddy revalidates via ETag) with NO
// re-render. UNHASHED on purpose — a hashed filename would leave old reports pointing at the stale file and
// defeat the inheritance. Hubs keep NAV_CSS inline (they regen every publish, so they inherit already). Written on every regenIndex, so every
// publish + every `pool-admin regen/archive/rerender-all` refreshes it. The assets/ dir inherits the set-gid
// caddy group from the pool root (like the run dirs) — never chmod the dir, only the file (0640, Caddy-readable).
function writeChromeAsset(poolDir) {
  const dir = join(poolDir, 'assets');
  mkdirSync(dir, { recursive: true });
  const p = join(dir, 'chrome.css');
  writeFileSync(p, NAV_CSS);
  grpRead(p, 0o640);
}

// Re-render the staff surfaces from the live stores. Shared by publishReport AND pool-admin, so every
// pool-mutation path leaves the same on-disk result as a full publish — pool-admin used to call only
// regenIndex and left the page stale until the next report.
//
// CURRENTLY A NO-OP, AND THAT IS THE HONEST STATE, not an oversight. retired the quality subsystem
// and took its hub page with it. The Run-status page had one writer, a status-page module that this
// product has never shipped (see driver/test/regen-surfaces.test.mjs) and that lived in a separate repo;
// removed the dynamic import of it, because an import that can never resolve, wrapped in a bare
// catch, is a silent no-op wearing the costume of a feature.
//
// The seam is kept — the call sites and the contract "a pool mutation regenerates the staff surfaces"
// are unchanged — so a real status-page writer has one place to land. Give it a name that says what it
// does, and let its absence be loud rather than caught.
//
// The pool root is still the parameter, unused only because there is nothing left to write into it.
// eslint-disable-next-line no-unused-vars
export async function regenSurfaces(poolRoot) {}

/**
 * — reduce every record link that names a host this run's register does not publish.
 *
 * WHICH FIELDS ARE RECORD LINKS IS NOT A JUDGEMENT MADE HERE. It is findings-model.mjs's, reused
 * verbatim so the two cannot drift: `owner.registrations[].uri` unconditionally, and
 * `source.resolved_link` ONLY when the source type starts with "register". A common-law finding's
 * resolved_link is a marketplace or a company site by definition, and `use_check.source`,
 * `own_rights.source` and every meter source point at arbitrary evidence — none of them is touched.
 * Nothing here pattern-matches a URL to decide what it is; the field decides.
 *
 * @param {object[]} findings  parsed findings — MUTATED in place, and WHERE THAT LANDS IS CHECKED, not
 *                             assumed: `copyRO(fjPath, 'findings.json')` runs on the parse above, BEFORE
 *                             this, so the pool's findings.json keeps the model's original bytes for
 *                             forensics. Everything built from the array afterwards — report.html,
 *                             audit.xlsx (buildAudit) and report-data.json — takes the reduced values, so
 *                             all three client surfaces state the same link. That agreement is the point:
 *                             a repair that reached the report and not the workbook would put two
 *                             different registers in one delivery.
 * @param {string[]|null} origins  declaredRecordOrigins(the run's own provider). `null` = the run has no fetch
 *                             receipts (legacy/archived): a NO-OP, byte-identical output, because a run
 *                             that never named its register cannot be judged against one. `[]` is a
 *                             different answer — this provider publishes no per-record page at all, so no
 *                             absolute record URL is legitimate on it.
 * @returns {{ordinal:number,field:string,was:string}[]} what was reduced, for the log line.
 *
 * WHAT REPLACES A FOREIGN VALUE, and why it is not an origin swap:
 *   registration.uri  → its own path. `/mark/<cc>/<number>` IS the canonical record identity this system
 *                       stores, and render.mjs already composes path + the run provider's origin for it.
 *                       So a provider WITH a public record page gets a correct link, and one without gets
 *                       the number in plain text beside the office label — word for word the remedy the
 * refusal message prescribes. Swapping the origin instead would invent a URL
 *                       nobody fetched, and for the free tier (two offices, one composite) there is no
 *                       single origin to swap TO.
 *   source.resolved_link → "". This one is the provenance line's href and it is printed VERBATIM by
 *                       render.mjs — a path there renders as a relative anchor, which inside the portal's
 *                       null-origin frame is a fresh dead link. Empty is the shape that already means
 *                       "no provenance link": the line renders as `audit ref F<n>` and nothing else.
 * Clearing it also empties render.mjs's provOrigin fallback, which is the mechanism that was absolutizing
 * every registration path onto the wrong vendor whenever the run's own provider declared no origin.
 *
 * IT ALSO CHANGES WHAT A CARD SAYS, NOT ONLY WHERE IT POINTS — the one consequence here that is not about
 * hrefs, and the reason this note exists rather than a one-line comment. The run's record set is a Map keyed
 * by the `/mark/<cc>/<n>` PATH (registry-fidelity.readRecordArtifacts) and `bindFindingsToRecords` runs AFTER
 * this call, so a registration the run genuinely FETCHED but which the model cited as an absolute vendor URL
 * used to MISS that map: the bind took its "cited, not fetched" branch, dropped the model's fields, and the
 * card rendered a bare "(register-index entry)". Reduced to its path, the same uri hits. Measured on a
 * clarivate republish of demo with one registration rewritten onto a vendor host:
 *   before  <li><b><a href="https://…/mark/eu/000692913">…</a></b> <i>(register-index entry)</i></li>
 *   after   <li><b>/mark/eu/000692913</b> · REGISTERED (app. …, reg. …; filed 1997, registered 1999) · EU
 *           · <i class="receipt">verified — Clarivate Compumark record fetched …</i></li>
 * That is a delivered report saying MORE on republish than it said when delivered, and doRepublish()
 * re-renders archives — so it is stated, and pinned by report-record-link-host.test.mjs, rather than left to
 * be found. It is the right direction: the record was fetched, the receipt is on file, and the old card
 * understated the run's own evidence. Nothing is invented — the fields come from the artifact, and a uri
 * with no artifact behind it still renders as an index entry.
 *
 * WHAT THE FREE TIER PAYS FOR THAT, measured rather than reasoned about, because the composite is the case
 * a change here is most likely to hurt. `free-tier` is hasPublicRecordUrl:true with publicRecordOrigin:null
 * (two offices, no single host), so the `recordOrigin` derivation below hands render.mjs a null and its relative
 * registration uris have ALWAYS resolved through provOrigin — i.e. through whatever host the model happened
 * to write. Republishing demo as a free-tier run: with the model's own EUIPO links, 27 record
 * anchors before and 27 after, byte-identical. With a foreign link, 18 anchors on the wrong vendor before,
 * and after, the registration numbers as text. So the tier loses a link only in the case where the link it
 * had was wrong, and no link beats a link to the wrong registry. It is still a loss and it is stated here
 * rather than discovered later.
 *
 * WHAT THIS DOES NOT REACH, so the next reader does not assume it does:
 *   · the run's PROSE. `- Source: [EUIPO · 099999992](https://euipo.europa.eu/…)` is markdown the synthesis
 *     wrote and renderProse links it like any other markdown. No field distinguishes a prose register
 *     citation from a prose evidence citation, so the only way to catch it is to pattern-match the URL —
 *     which is the move that produced this defect class in the first place.
 *   · WHICH office within a composite. On free-tier a relative `/mark/us/…` can absolutize onto the EU
 *     office's host and pass every check here, because render.mjs picks one origin and never consults the
 *     registration's own `jurisdiction`. The data DOES carry the distinction; the renderer ignores it, and
 *     the renderer is frozen.
 */
export function normalizeRecordLinks(findings, origins) {
  if (origins == null) return [];
  const dropped = [];
  /** The URL, if `v` is an absolute http(s) URL on a host `origins` does not allow. Relative values are not
   *  host claims (findings-model says so in the same words) and are left exactly as written. */
  const foreign = (v) => {
    const s = String(v ?? '').trim();
    if (!/^https?:\/\//i.test(s)) return null;
    let u; try { u = new URL(s); } catch { return null; }
    return origins.includes(u.origin) ? null : u;
  };
  for (const f of Array.isArray(findings) ? findings : []) {
    for (const r of f?.owner?.registrations ?? []) {
      const u = foreign(r.uri);
      if (!u) continue;
      dropped.push({ ordinal: f.ordinal, field: 'registration.uri', was: String(r.uri) });
      r.uri = `${u.pathname}${u.search}${u.hash}`;
    }
    const src = f?.source;
    if (src && String(src.source_type ?? '').startsWith('register') && foreign(src.resolved_link)) {
      dropped.push({ ordinal: f.ordinal, field: 'source.resolved_link', was: String(src.resolved_link) });
      src.resolved_link = '';
    }
  }
  return dropped;
}

/**
 * THE REPORT DOCUMENT FOR A CLEARANCE: every fact the run's surfaces print, read from the run once.
 *
 * It is read before anything is written to the pool, and each surface prints from it: the pool's `report.md`, the
 * workbook, the page, the data file and `meta.json`. Where two surfaces state one fact two ways today, each way is its
 * own field, so every surface prints what it printed before; which way is right is not this function's to decide. It
 * writes nothing to the pool. It does append to the run's own log what the read found dropped or missing, as before.
 *
 * It reads through the one document reader (read-document.mjs): the reads every report makes, then the clearance's
 * own, in the order `CLEARANCE_READS` lists them.
 */
export async function readClearanceDocument({ runId, reportMd, auditMd, findingsJson, poolRoot, poolUrl, customerKey, delivery, runDir }) {
  return readReportDocument(CLEARANCE_READING, { runId, reportMd, auditMd, findingsJson, poolRoot, poolUrl, customerKey, delivery, runDir });
}

// ── The clearance's reads, in order ───────────────────────────────────────────────────────────────────────────────
//
// Each read is handed every fact read before it and returns the ones it adds (read-document.mjs). Each block below is
// the part of the one reader function it was, unchanged but for the facts it takes and returns: the stores, the base
// directories, the catches and the order of the log lines are as they were.
export const CLEARANCE_READS = [
  readTheReport, readTheAssessment, readTheRecords, readTheVerdict, readTheChecksNotMade, readTheFramework, readTheScope,
  readTheCaseLaw, readTheEvidence, readTheReviewReceipts, readTheRecordFetches, readTheProduct, readTheCommonLawJoin,
  readTheProductName, readThePartsAtPublish, readTheSearchDepth, readTheRunRecord, readTheGroupEntries,
];

/**
 * Where the band shape carries the rule of one entry per later group: every band record with its group, and the findings
 * that answer it, for the workbook's Register Filings sheet. null on every run without the rule, and on a run whose
 * assessment was not completed. A store that cannot be read leaves the surface out; it never blocks the report.
 */
function readTheGroupEntries({ runDir, reportMd, findings }) {
  const base = runDir ?? dirname(reportMd);
  const shape = readStore(base, '_driver/band-shape.json');
  if (shape.state !== 'read' || shape.value?.groups?.group_entries?.applies !== true || readStore(base, '_driver/not-completed/assessment.json').state !== 'absent') return { groupEntries: null };
  try {
    const record = readStore(base, 'concern-record.json').value;   // each group's one answer, and the concern each filing is in
    const surface = groupEntriesSurface({ shape: shape.value, positions: readStore(base, '_driver/register-positions.json').value?.positions ?? null,
      decisions: groupAnswers(record, readStore(base, '_driver/register-groups.json').value), records: readStore(base, 'register-named-band.json').value?.enumerated ?? [] });
    // Each filing's Finding Reference: the findings that answer it, through its own concern, the one it joined, or its group.
    return { groupEntries: surface && { ...surface, references: Object.fromEntries(findingReferences(record, findings)) } };
  } catch (e) { console.warn(`[group-entries] not printed: ${String(e?.message ?? e).slice(0, 160)}`); return { groupEntries: null }; }
}

// A republish from a report directory has no workspace, so the clearance's directory for the run is then the report's.
// Its issue time carries the zone.
const CLEARANCE_READING = { base: ({ runDir, reportMd }) => runDir ?? dirname(reportMd), issuedZone: true, reads: CLEARANCE_READS, result: clearanceRead };

/** The report the synthesis wrote, the delivery overlay, the publish's own clock, and the report.md demo note. */
function readTheReport({ reportMd, delivery, demoData }) {
  const parsed = parseReport(reportMd);
  const { fm } = parsed;
  const deliv = delivery || NEUTRAL_DELIVERY;
  const asOf = new Date().toISOString();   // C2 — publish-time clock for the priority-window flag (render stays pure)

  // T6 (H7): the POOL copy of report.md is written through the stripInternal choke point —
  // markers consumed, internal tails labelled "[internal]" — so no raw ::p:: token ever reaches a
  // reader surface. The RAW report.md stays in the
  // run dir as the render/audit source of truth.
  // ── — THE MARKING IS RESOLVED ABOVE THE FIRST CLIENT SURFACE ─────────────────────────
  //
  // IS THIS RUN DEMO DATA? (; moved to publish/demo-marking.mjs for 2122.) The
  // resolution and the whole argument for it — why the roster is RE-READ rather than trusted from the
  // frozen sidecar, and why either source marks while neither un-marks — live in that one module,
  // because the knockout publisher never asked this question at all and shipped an unmarked demo report
  // as a result.
  //
  // IT USED TO SIT BESIDE report.html, THREE HUNDRED LINES BELOW THIS WRITE, and that is the whole
  // defect 2134 was raised on: report.md is written FIRST, so the only surface that had an answer was
  // the one the answer happened to be next to. Measured on the delivered leg-2 capture — report.html
  // carried "Demonstration report" in its hero, report.md carried it zero times, and both files sit in
  // the same served pool directory. Resolved once, above every client surface, so a surface added later
  // cannot be written before the question is asked.
  // It is resolved with the reads every report makes (read-document.mjs), ahead of this one.
  const demoMd = demoBannerMd(demoData);
  return { parsed, fm, deliv, asOf, demoMd };
}

/** The assessment the run delivers, its coverage rows, and the stores this publish did not find. */
function readTheAssessment({ runDir, reportMd, findingsJson }) {
  // The per-finding machine contract drives the data-driven report + Excel. BEST-EFFORT — a bad or
  // absent findings.json never blocks the report (the render degrades to a structured-light report); the
  // defect is surfaced as findingsError, never as raw QC on a client surface.
  let findings = [], coverage = [], contextNotes = [], quarantined = [], findingsError = null, coverageJudgment = null, markAssessment = null, actionsRegister = null, askAnswers = null, correctionsDoc = null, fourAnswers = null;
  // — the DECLARED findings contract version, threaded to the renderer so the grouped
  // reasoned-negative section fires only on a v6 record. Stays null on the lenient/error paths: fail
  // closed, an unknown version renders the pre-change section.
  let findingsSchemaVersion = null;
  // — THE STORES THIS PUBLISH DID NOT FIND. Declared in publish/publish-inputs.mjs, read through
  // its three-state helper, and recorded onto meta.clientGate below. Before this list existed an absent
  // input left NO trace anywhere: findings=[]/coverage=[]/findingsError=null is exactly what a search
  // that ran and found nothing produces, so "we read nothing" and "we read everything and it was clean"
  // were the same delivered artifact. Recording is the whole fix here — the gate withholds nothing
  // and the report's own face is the frozen renderer's, not this file's.
  const inputsAbsent = [];
  // THE OVERALL ASSESSMENT NOT COMPLETED (driver/parts-not-completed.mjs). A stated state, read from the run's own
  // record and never inferred from an absence: the report is built from what the run held, with no rating, no
  // finding and no verdict word on any surface. Read once, here, above every surface, so a republish gives the same
  // report. A record that is there and damaged still states it: its presence is the state.
  const assessmentNotCompleted = readStore(runDir ?? dirname(reportMd), '_driver/not-completed/assessment.json').state !== 'absent';
  // In that state no assessment is read, even one an earlier pass left behind: its findings failed the checks that
  // make them deliverable, or were never written.
  const fj = assessmentNotCompleted ? { state: 'absent', path: null, raw: null }
    : readStore(dirname(reportMd), 'findings.json',
      { path: (findingsJson && existsSync(findingsJson)) ? findingsJson : null });
  const fjPath = fj.path;
  let findingsKept = null;   // the findings.json the pool keeps beside the report, when it was read
  if (fj.state === 'absent') {
    inputsAbsent.push('findings.json');
  } else if (fj.raw == null) {
    // present but unreadable (a permissions/IO fault, not a parse one). This used to throw straight out
    // of publishReport; the stated contract two comments up is that a bad findings.json never blocks the
    // report, so it degrades to findingsError like every other unreadable form of the same file.
    findingsError = fj.error;
  } else {
    const raw = fj.raw;
    try { const v = parseFindingsJson(raw); findings = v.findings; coverage = v.coverage; contextNotes = v.contextNotes || []; coverageJudgment = v.coverageJudgment || null; markAssessment = v.markAssessment || null; actionsRegister = v.actions || null; askAnswers = v.askAnswers || null; correctionsDoc = v.corrections || null; fourAnswers = v.fourAnswers || null; findingsSchemaVersion = v.schemaVersion ?? null; findingsKept = fjPath; }
    catch (e) {
      // A3 — strict parse failed: fall back to the lenient parse so ONE malformed finding degrades to "the rest
      // delivers + a loud banner + client export blocked" instead of dropping ALL structured findings. A top-level
      // defect (unparseable / unknown key) still yields nothing parseable → findingsError (legacy behaviour).
      try {
        const v = parseFindingsJsonLenient(raw);
        if (v.quarantined.length && v.findings.length) {
          findings = v.findings; coverage = v.coverage; contextNotes = v.contextNotes || []; coverageJudgment = v.coverageJudgment || null; markAssessment = v.markAssessment || null; actionsRegister = v.actions || null; askAnswers = v.askAnswers || null; correctionsDoc = v.corrections || null; fourAnswers = v.fourAnswers || null; quarantined = v.quarantined;
          // — deliberately NOT set on the quarantine path. This document already failed the strict
          // contract; grouping its negatives by grounds the parser never verified would dress a
          // half-validated record as a fully-reasoned one.
          findingsKept = fjPath;   // keep the ORIGINAL findings.json (with the bad finding) for forensics
        } else { findingsError = e.message; }
      } catch { findingsError = e.message; }
    }
  }
  // THE COVERAGE ROWS, IN THAT STATE, ARE THE RUN'S OWN RECORDS. The assessment normally copies them into
  // findings.json; with no assessment the delivery read them from the register's coverage ledger and wrote them in
  // the row shape the report renders, each with its recorded status and no coverage judgment.
  if (assessmentNotCompleted) {
    const rows = readStore(runDir ?? dirname(reportMd), '_driver/not-completed/assessment-coverage.json').value?.rows;
    coverage = Array.isArray(rows)
      ? rows.filter((r) => r && typeof r.area === 'string' && r.area.trim() && COVERAGE_AREA_STATES.includes(r.state))
      : [];
  }
  coverage = withoutRepeatedRows(coverage);   // one recorded row, repeated, prints once (see withoutRepeatedRows)
  // The STRING PROJECTION for coverage_judgment stays. mark_assessment is NO LONGER
  // projected on the RENDER path: render.mjs takes the structured object and shows
  // the one-sentence `read` with the typed rows collapsed. projectAssessmentField/projectMarkAssessment
  // remain the projection for the workbook, report-data's client text, the lint and legacy string runs.
  const coverageJudgmentDisplay = projectCoverageJudgment(coverageJudgment);
  return { findings, coverage, contextNotes, quarantined, findingsError, coverageJudgment, markAssessment, actionsRegister, askAnswers, correctionsDoc, fourAnswers, findingsSchemaVersion, inputsAbsent, assessmentNotCompleted, findingsKept, coverageJudgmentDisplay };
}

/** The register records the run fetched, its fetch receipts, and the record links its register publishes. */
function readTheRecords({ runDir, findings }) {
  // doc-31 Tier-2 — bind each finding's structured registry fields (classes/status/filed/expiry/jurisdiction)
  // + owner from the run's fetched record set BEFORE the audit + render read them, so NO delivery artifact
  // (report.html OR audit.xlsx) carries a model-typed/​invented value. Loaded from the SOURCE runDir/_records/
  // (materialized by the lint-pass assembleRunRecords); absent ⇒ empty map ⇒ a NO-OP (back-compat: archived /
  // replay runs with no record set keep the model's fields). The persisted findings.json copy above is the
  // model's original (kept for forensics); the records are archived alongside in _records/.
  const recordsByUri = runDir ? readRecordArtifacts(runDir) : new Map(), followUpKinds = followUpKindsOf(runDir);
  // WP-receipts W2 — the run's fetch-receipt index (written by assembleRunRecords). Its `provider` names
  // the register THIS run actually used — the link origin + label come from THAT provider's config, never
  // the currently-configured one (a re-published archive keeps its own register). Legacy runs: null ⇒
  // render keeps the resolved_link inference and prints no receipt lines (byte-identical output).
  let fetchReceipts = null;
  try { const rj = readJson(paths(runDir).receipts); if (Array.isArray(rj?.receipts) && rj.receipts.length) fetchReceipts = rj.receipts; } catch { /* legacy run */ }
  const runProviderConf = fetchReceipts ? PROVIDERS[String(fetchReceipts[0]?.provider ?? '').toLowerCase()] : null;
  const recordOrigin = runProviderConf?.hasPublicRecordUrl ? (runProviderConf.publicRecordOrigin ?? null) : null;
  const providerLabel = runProviderConf?.label ?? null;
  // — THE RECORD LINK A READER CLICKS MUST BELONG TO THE REGISTER THIS RUN SEARCHED.
  //
  // built the allow-list and the gate, and wired the gate into verify.mjs. It never reached HERE:
  // the publish path's own `parseFindingsJson(raw)` above passes NO recordOrigins, so the gate is inactive by
  // construction — and it must stay that way (a throw here lands in the lenient/quarantine branch, which
  // turns a wrong href into a degraded delivery, and verify.mjs's never-withhold rule forbids exactly
  // that). Measured on this tree before the line below existed: a run whose receipts say `clarivate`
  // republished 28 absolute record anchors, every one of them on a host clarivate does not publish.
  //
  // So this REPAIRS rather than refuses, keyed on the RUN's own provider (the receipts above), never on
  // today's CLEAROTRON_DATABASE — a republished archive keeps its own register.
  // Receipts that name no provider are read as no receipts: the gate is off, as it is for a legacy run.
  const runOrigins = fetchReceipts ? declaredRecordOrigins(fetchReceipts[0]?.provider) : null;
  const foreignRecordLinks = normalizeRecordLinks(findings, runOrigins);
  // — the SAME list reaches the renderer. normalizeRecordLinks repairs foreign ABSOLUTE links on
  // register-sourced findings; render.mjs separately CONSTRUCTS links from bare record paths, and until
  // now it did that from a scraped origin rather than from this list. One list, both consumers.
  if (foreignRecordLinks.length)
    console.warn(`[record-link-host] ${foreignRecordLinks.length} record link(s) named a host ${providerLabel ?? 'this provider'} does not publish and were reduced to the record's own path: ${foreignRecordLinks.slice(0, 5).map(d => `F${d.ordinal} ${d.field}=${d.was.slice(0, 60)}`).join(' | ')}`);
  return { recordsByUri, followUpKinds, runProviderConf, recordOrigin, providerLabel, runOrigins };
}

/** The senior-right rows, the verdict record, and the conditions that reach no page. */
function readTheVerdict({ runDir, assessmentNotCompleted }) {
  // WP-receipts W3/W4 — the senior-right sidecar: the render code-adds the plain-English open item on
  // any verdict-driving card whose senior right went unverified. Absent on legacy runs → no lines.
  let seniorRights = null;
  if (!assessmentNotCompleted) try { const sr = readJson(paths(runDir).seniorRights); if (Array.isArray(sr?.rows)) seniorRights = sr.rows; } catch { /* legacy run */ }
  // D1 — the code-carried verdict + clamp reasons/kinds (A2 sidecar): the report bound line
  // distinguishes a machinery/coverage-clamped CONDITIONAL from a genuine legal read (which lives in
  // the narrative, never in a status line). Best-effort; legacy runs have no sidecar.
  let verdictInfo = null;
  if (!assessmentNotCompleted) try { verdictInfo = readJson(paths(runDir).verdict); } catch { /* legacy */ }
  // Every surface below reads the statement from here, so its count of further conditions is made true here, to
  // the list the client reads (terminal-clamp.mjs clientStatement). The stored record is not touched.
  if (typeof verdictInfo?.statement === 'string') verdictInfo = { ...verdictInfo, statement: clientStatement(verdictInfo) };
  // ── THE CONDITIONS THAT REACH NO PAGE, RECORDED RATHER THAN LOST ────────────────────────────────
  //
  // A condition whose reader-facing sentence was never stored and cannot be composed from the run
  // record's own counts is dropped instead of printed in the engine's words. That is right for the
  // reader and it is a silent loss for everyone else, so the drop reports itself twice: an ordinary
  // row on the workbook's gaps sheet, and one line in the run record here.
  //
  // THE WORDS ARE THE RUN RECORD'S OWN. The reason is what the clamp site wrote; the state word and the
  // column headings are the gaps sheet's. Nothing on this path composes a sentence.
  //
  // A FRESH RUN NEVER REACHES THIS. Every clamp site stores its clause, so the list is empty and the
  // sheet grows no row and the log gains no line. It bites on a republished archive, which is exactly
  // where the operator has no other way to learn the page is short of a point.
  const droppedConditions = unrenderableConditions(verdictInfo || {}).map((reason) => ({
    area: 'Conditions', state: 'open', note: reason,
  }));
  // Best-effort, in the house pattern: a publish never fails for want of a log line, and a republish
  // from a directory this process cannot write is still a publish.
  if (droppedConditions.length && runDir) {
    try {
      runLog(runDir, { event: 'client-condition-dropped', n: droppedConditions.length,
        reasons: droppedConditions.map((c) => c.note) });
    } catch { /* the workbook row is the record that matters; this line is the second copy */ }
  }
  return { seniorRights, verdictInfo, droppedConditions };
}

/** The checks the run decided on and did not make, the families withheld, and the records set aside. */
function readTheChecksNotMade({ runDir, reportMd, assessmentNotCompleted, findings }) {
  // ── THE CHECKS THE RUN DECIDED ON AND DID NOT MAKE ─────────────────────────────────────────────
  //
  // A run from before the recall store's removal (2026-09-24) carries its recall receipt; a newer run
  // writes none, so on it this reads nothing. The recall net minted a probe per remembered conflict and
  // a probe per owner behind one, then dispatched at most five owner probes. The excess was recorded in
  // the run's own receipt and nothing
  // downstream carried it to a reader, so a search that decided on nineteen ownership checks, made five
  // and said nothing about the other fourteen read as a search that made the checks it wanted.
  //
  // The cap is not the defect: it is deliberate and the rows it drops are ranked material-first, so the
  // five that run are the five that matter most. What was missing is the disclosure, and it lands where
  // the 2026-09-17 ruling put the same class of fact — an ordinary row on the workbook's gaps sheet and
  // one line in the run record. Nothing reaches the report page: the approved boards draw a forward
  // decision and an open question back to the client, and a check nobody made is neither.
  //
  // THE WORDS ARE THE RECEIPT'S OWN. The party and the probe id are read from it verbatim; "over the
  // cap" and "never dispatched" are the vocabulary the ask ledger already ships for these same rows.
  // Nothing here composes a sentence, and the note carries no seam, so the gaps sheet's own splitter
  // leaves "What was done" empty — which is the fact: nothing was done.
  // READ THROUGH THE DECLARED HELPER, three states and not two. An absent receipt is a run whose recall
  // net minted nothing — env-gated off, a matter with no remembered conflict, or any run after the
  // removal — and there is nothing
  // to disclose. A DAMAGED one is a different fact: the probes may have overflowed and this publish
  // cannot tell, so it says so in the run record instead of shipping the same empty sheet an
  // everything-dispatched run ships. Collapsing those two is the defect publish-inputs.mjs exists for.
  //
  // NOT PUSHED ONTO `inputsAbsent`. That list rides meta.json's clientGate record, whose own note two
  // hundred lines down is that it stays undefined when every store was found so a complete run's meta
  // is byte-identical to one written before the list existed. Most runs have no recall receipt, so
  // adding this store to it would change the meta of every archived run on re-render for a store that
  // feeds a workbook row and not the gate -- the same reason the other presentation-only stores are
  // not on it either.
  // `runDir ?? dirname(reportMd)`, the same base its neighbours take and not a defensive flourish:
  // publishReport's `runDir` is OPTIONAL, and a bare `readStore(runDir, …)` throws TypeError on an
  // undefined base rather than reporting an absent store. Caught in CI by the graceful-stop runner arm,
  // which publishes without one: the throw left publishReport at `published → null` and the runner
  // exited 1. Reading from the report's own directory is also the right answer for a republish.
  const recallStore = readStore(runDir ?? dirname(reportMd), '_driver/register-recall.json');
  const undispatchedProbes = undispatchedProbeRows(recallReceiptForOwnCompany(recallStore.value));   // never another company's remembered conflict
  if (recallStore.state === 'damaged' && runDir) {
    try {
      runLog(runDir, { event: 'probe-over-cap-unreadable', store: recallStore.name, error: recallStore.error });
    } catch { /* best-effort, as below */ }
  }
  // Best-effort, as above: a publish never fails for want of a log line.
  if (undispatchedProbes.length && runDir) {
    try {
      runLog(runDir, { event: 'probe-over-cap-undispatched', n: undispatchedProbes.length,
        parties: undispatchedProbes.map((p) => p.area) });
    } catch { /* the workbook row is the record that matters; this line is the second copy */ }
  }

  // ── THE WAITING FAMILIES THE READING TURN WITHHELD (withheld-families.mjs) ───────────────────────
  //
  // Ruled 2026-09-22: a family the reading turn chose not to ask is recorded with its reason in the run's
  // record and in the audit workbook, and NOT in the report. The coverage form keeps these rows out of
  // the ledger the report is built from, so this sheet is their one reader-facing place. Same builder,
  // same four columns and the same state as the probes above; the area is the driver's own label and the
  // words are the reading turn's reason. The stores the matter frame set aside join them the same way (web-grid.mjs).
  const withheldFamilies = [...withheldFamilyRows(runDir ?? dirname(reportMd)), ...frameSetAsideRows(runDir ?? dirname(reportMd))]; // The records the assessment set aside are the assessment's own: in the state where it did not complete, an earlier
  // draft's set-asides are not its answer, so none is listed.
  const setAside = assessmentNotCompleted ? [] : setAsideRows(runDir ?? dirname(reportMd), { findings });
  return { undispatchedProbes, withheldFamilies, setAside };
}

/** The frozen framework and method, and the display fields an older verdict record gains from them. */
function readTheFramework({ runDir, findings, verdictInfo }) {
  // doc 50 — the run's FROZEN framework manifest (band vocabulary). Present on band-doctrine runs;
  // absent on every archived run (they render byte-identically on the legacy paths).
  let framework = null, frameworkMethod = null;   // + the frozen method, where the framework states one (framework-method.mjs): the card and workbook show its inputs
  try { framework = parseFrameworkManifest(readFileSync(paths(runDir).framework, 'utf8')); frameworkMethod = readFrozenMethod(driverDir(runDir, FROZEN_METHOD_FILE), framework).method ?? null; } catch { /* legacy run */ }
  // T2 (H5): a pre-49 sidecar ({verdict,reasons,kinds} — copper-spire's shape) gains the derived
  // display fields HERE, so a re-published archived run joins the same single authority as a fresh one.
  // No sidecar at all (pre-A2 runs) ⇒ legacy fm rendering, byte-stable.
  if (verdictInfo && verdictInfo.tier == null) {
    const d = deriveDisplayVerdict({ verdict: verdictInfo.verdict, reasons: verdictInfo.reasons, kinds: verdictInfo.kinds, findings,
      manifest: findings.some((f) => f?.band != null) ? framework : null });
    // band carries the EXACT verdict band identity (label/rankFromTop/scale) through the pre-49 enrichment —
    // gaugeIndex is a lossy tone-stop (Manageable and Low both → 1) and cannot place a marker on a
    // framework ladder; legacy composite sidecars have no band ⇒ null, and render treats null as before.
    verdictInfo = { ...verdictInfo, tier: d.tier, badge: d.badge, gaugeIndex: d.gaugeIndex, maxComposite: d.maxComposite, band: d.band ?? null };
  }
  return { framework, frameworkMethod, verdictInfo };
}

/** What was searched: the plan's territories, the scope basis, and the register service's reach. */
function readTheScope({ runDir, reportMd }) {
  // T6 (D4) — the SEARCHED jurisdiction set, derived from the authoritative machine artifacts:
  // the frozen register plan's per-entry regions (what the executor actually ran), falling back to the
  // instructed scope. copper-spire's header showed "CN/EU" (a per-finding fallback) while its methodology
  // named 12 searched jurisdictions — the header now states what was searched. Archived runs without
  // these sidecars keep the legacy coverage-regex/finding fallback inside the render.
  // scopeBasis — 'worldwide' when the plan says the matter named no territory limit (register-plan's
  // scope_basis). It is the DETERMINISTIC answer to "did this sweep run worldwide?", which the render
  // previously had to infer by regexing the word out of the coverage ledger's model-written prose.
  // Needed as data now that a regions-required provider compiles worldwide to its FULL office list:
  // by shape alone that is indistinguishable from a matter that hand-picked 186 territories, and the
  // two must not render the same way. Null on archived runs ⇒ render keeps the prose fallback.
  let scopeBasis = null;
  let searchedJurisdictions = [];
  // WHAT WAS SEARCHED IS THE PLAN'S ANSWER, NOT THE ARCHIVE'S, and it is carried separately from the
  // header's list below because the two are used for different things and one of them is deliberately
  // emptied. The coverage presentation asks which territories the run searched and which it could not
  // reach; the plan compiles both — entries carry the regions it will query, `deferred_coverage` carries
  // the ones this provider does not cover with the reason each. A register that archives no records
  // still has both, which is the whole point: keyed off the record store, a provider that keeps nothing
  // looked like a provider nobody asked.
  //
  // THREE-VALUED like the record listing above it: null means there is no plan to read, so the run
  // cannot say — an archived or legacy run — and it must not be confused with a plan that named nothing.
  let planTerritories = null;
  try {
    const plan = readJson(paths(runDir ?? dirname(reportMd)).registerPlan);
    if (plan?.scope_basis === 'worldwide') scopeBasis = 'worldwide';
    searchedJurisdictions = [...new Set((plan?.entries ?? []).flatMap((e) => Array.isArray(e.regions) ? e.regions : []))];
    if (!searchedJurisdictions.length && Array.isArray(plan?.regions)) searchedJurisdictions = [...new Set(plan.regions)];
    // Derived here, BEFORE the worldwide clearing below — that clearing exists for the header and would
    // otherwise empty this on exactly the runs that cover the most ground.
    planTerritories = planTerritoriesOf(plan, readStore(runDir ?? dirname(reportMd), '_driver/plan-execution.json').value ?? null);
  } catch { /* no plan sidecar — try the instructed scope */ }
  if (!searchedJurisdictions.length) {
    try {
      const scope = readJson(paths(runDir ?? dirname(reportMd)).instructedScope);
      if (Array.isArray(scope?.jurisdictions)) searchedJurisdictions = scope.jurisdictions;
      else if (typeof scope?.jurisdictions === 'string') searchedJurisdictions = scope.jurisdictions.split(/[,·;\s]+/).filter(Boolean);
    } catch { /* legacy run — render falls back */ }
  }
  // A worldwide sweep states itself as "worldwide", never as its office list — so the searched-set
  // never drives the header on one. Corsearch already arrived here empty (an absent region clause IS
  // its worldwide); clarivate arrives with all 186 codes, which would otherwise become 186 header
  // chips and a slash-joined wall of codes on the Summary's Jurisdiction line. Clearing it LAST (after
  // the instructed-scope fallback, which must not re-populate it either) gives both providers the
  // rendering worldwide runs have always had: chips from the coverage ledger and the findings' own
  // regions — the citation focus, which is exactly what the worldwide notes beneath them promise.
  if (scopeBasis === 'worldwide') searchedJurisdictions = [];
  // THE REGISTER SERVICE'S REACH, as the run recorded it when it stamped the coverage line (scope-facts.mjs): the
  // service and how many offices it searched. Read, never recomputed, so a republish states what the line states.
  // Null when the run recorded none, which is every run before the record and every service with no office list.
  let registerReach = null;
  {
    const r = readStore(runDir ?? dirname(reportMd), '_driver/scope-facts.json').value?.register_reach;
    if (typeof r?.service === 'string' && r.service && Number.isInteger(r.offices) && r.offices > 0) registerReach = { service: r.service, offices: r.offices };
  }
  // WHAT THE ORDER COVERED, for the register rows' head: 'worldwide', or 'named' for an order that names its
  // countries, so the head does not call that search worldwide. Read from the same plan and instructed scope as the
  // searched set above; null when the run's record cannot say.
  const registerScope = scopeBasis === 'worldwide' ? 'worldwide'
    : searchedJurisdictions.length && searchedJurisdictions.every((j) => !/^(worldwide|world|ww|global)$/i.test(String(j).trim())) ? 'named'
      : null;
  return { scopeBasis, searchedJurisdictions, planTerritories, registerReach, registerScope };
}

/** The case-law layer and the enforcement telemetry. */
function readTheCaseLaw({ runDir, reportMd, findings }) {
  // T7 (E5) — the case-law layer joins DETERMINISTICALLY (was: a prompt fished in the md and
  // hit 2 of 3 copper-spire cards): parse the grounded profiles, join by ordinal (fresh runs dictate
  // "- ord:") falling back to mark/owner (archived runs) — every matched card gets its strand.
  let caseLawByOrdinal = new Map();
  let caseLawNotice = '';
  try {
    const clPath = join(dirname(reportMd), 'case-law-findings.md');
    if (existsSync(clPath)) {
      const clMd = readFileSync(clPath, 'utf8');
      caseLawByOrdinal = joinCaseLawProfiles(parseCaseLawProfiles(clMd), findings, readFold(runDir ?? dirname(reportMd))?.map?.modelToFolded ?? null);
      caseLawNotice = parseCaseLawPreamble(clMd);   // session-wide outage notice — kept in the report document; no page prints it
    }
  } catch { /* no case-law layer this run */ }
  // T7 (E6) — the Corsearch enforcement telemetry (onomaticsAggression/oppositions, extracted
  // to _driver/enforcer-signals.json since D2) finally reaches the render: the declared WS6
  // extension point. Presentation-only — a provider-recorded fact beside the meter, never a restamp.
  let enforcerSignals = [];
  try {
    const esPath = paths(runDir ?? dirname(reportMd)).enforcerSignals;
    if (existsSync(esPath)) { const es = readJson(esPath); if (Array.isArray(es)) enforcerSignals = es; }
  } catch { /* absent — no telemetry lines */ }
  return { caseLawByOrdinal, caseLawNotice, enforcerSignals };
}

/** Each finding bound to its records, its office links, and its evidence status. */
function readTheEvidence({ reportMd, findings, recordsByUri, runOrigins }) {
  const officeLinks = officeLinksFor(findings, recordsByUri, runOrigins); bindFindingsToRecords(findings, recordsByUri);
  // 404-card caveat (2026-07-22): the V4-2 closure pass persisted every cited record its targeted
  // fetch definitively could not retrieve (predelivery-lint.json artifactSet.recordFetchFailures);
  // the evidence join stamps `_recordFetchFailure` from it so the card render carries the
  // deterministic unverified-caveat line (client render included). Best-effort — absent sink
  // (archived/legacy runs) means no stamp, byte-identical legacy render.
  let recordFetchFailures = null;
  try {
    const sink = readJson(paths(dirname(reportMd)).predeliveryLint);
    if (Array.isArray(sink?.artifactSet?.recordFetchFailures)) recordFetchFailures = sink.artifactSet.recordFetchFailures;
  } catch { /* legacy run — no failure list */ }
  // A4 — derive per-meter evidence status by machine join (verified needs a receipt; a
  // register mirror is never use evidence). Display-only mutation; the demotion IS the fix (
  // T4/F2: it no longer ALSO shouts on a banner — the receipt rides the audit workbook).
  const evidenceFlags = joinEvidenceStatus(findings, recordsByUri, recordFetchFailures);
  return { officeLinks, evidenceFlags };
}

/** The delivery sinks, the review receipts the workbook carries, and the machine QC. */
function readTheReviewReceipts({ runDir, reportMd, inputsAbsent, evidenceFlags, coverage, findingsError, quarantined }) {
  // T4 (H1/H2): the _driver sinks feed the AUDIT surfaces and the client gate — never a
  // rendered caveat. The old integrityFlags/lintFlags "verify before relying" review-bar assembly is
  // dead; the same receipts now land on the audit workbook's Review-receipts sheet below and stay in
  // the sinks for the audit surfaces. Best-effort reads: an absent sink means that signal can't fire.
  // — the four gate-feeding sinks read through the declared three-state helper, so an absent one
  // is recorded rather than folded into the same `null` a damaged one produces. Same reads, same base,
  // same degrade-to-null behaviour for the consumers below; what is new is that the absence is kept.
  // The presentation-only stores above (receipts, framework, register-plan, …) still read as they did:
  // routing every one of them through the helper would force a single base directory on reads that
  // deliberately use three different ones (runDir, dirname(reportMd), and runDir ?? dirname(reportMd)),
  // and unifying those is a behaviour change that does not belong inside a guard commit.
  const readSink = (name) => {
    const s = readStore(dirname(reportMd), `_driver/${name}`);
    if (s.state === 'absent') inputsAbsent.push(`_driver/${name}`);
    return s.value;
  };
  const lintSink = readSink('predelivery-lint.json');
  const escSink = readSink('escalation-state.json');
  const integritySink = readSink('reasoning-integrity.json');
  const correctionsSink = readSink('corrections-state.json');   // A1
  const lintFailingIds = Array.isArray(lintSink?.failures) ? lintSink.failures.map(String) : [];
  const findingsStale = Array.isArray(correctionsSink?.stale) ? correctionsSink.stale : [];
  const reviewReceipts = {
    // `family` rides along for deliveryFlagLines' fallback: a check whose id is not in the projection
    // table still projects to its family's sentence rather than to anything the engine wrote.
    // ONE CHECK IS DELIBERATELY NOT PROJECTED. `client-condition-dropped` has no sentence of its own
    // in the projection table, so it fell through to its family's — "the delivered outcome and the
    // report's own text do not agree" — which describes a contradiction. This is an omission: the
    // outcome and the text agree perfectly and both are short of a point. It says what happened on the
    // gaps sheet and in the run record now, in the run record's own words, so the borrowed sentence
    // comes off rather than being replaced by a better one (ruled 2026-09-17).
    // ONE MORE IS NOT: a line still calling a searched form unsearched after the writer's or the overview's repair
    // (predelivery-lint.mjs searchedFormsChecks). Its request and its result stay in the run's record; no reader line is added.
    lint: (lintSink?.checks ?? []).filter(c => deliveredFailure(c) && c.id !== 'client-condition-dropped' && c.id !== SEARCHED_FORMS_CHECK)
      .map(c => ({ id: c.id ?? '', family: c.family ?? '', detail: c.detail ?? '' })),
    engagement: integritySink?.engagement ?? null,
    registryCorrections: Array.isArray(integritySink?.registryCorrections)
      ? integritySink.registryCorrections.filter((c) => c && c.from != null && c.to != null) : [],
    tripFlags: (integritySink?.tripFlags ?? []).map(String),
    evidenceDemotions: evidenceFlags.map(String),
    findingsStale,
    escalationFailed: Array.isArray(escSink?.failed) ? escSink.failed : [],
    machineLedgerNote: (() => { try { return readJson(join(runDir ?? dirname(reportMd), 'status.json'))?.machineLedgerNote ?? null; } catch { return null; } })(),
  };

  // Machine QC (the evaluateClientGate checks — arithmetic, record fidelity, stale corrections). The
  // checks SURVIVE; what they decide is gone: one report, so they no longer choose
  // who may read anything. Evaluated HERE — before the audit workbook build — because the workbook is
  // where their result lands (a plain internal QC row) alongside the run telemetry; failures also stamp
  // meta.json for the staff index's ⚠ QC pill. The rendered report carries no banner either way, and a
  // defect that changes the LEGAL ANSWER is the verdict clamp's job — it rides the report as a fact
  // about the mark, never as a warning about the document.
  let clientGate;
  try {
    clientGate = evaluateClientGate({ coverage, lintFailingIds, escalationFailed: escSink?.failed ?? [], findingsError, quarantined, findingsStale, inputsAbsent });
  } catch (e) {
    // Mirror the pipeline preflight's catch exactly: the stable code rides along so the post-publish
    // path can tell "the gate JUDGED this factual" from "the gate could not evaluate" — the latter
    // must keep the one honest "unknown" park instead of being terminal-on-sight.
    // — inputsAbsent rides this arm TOO. It is assembled before the gate is called and is a fact
    // about what publish read, not about what the gate decided, so dropping it on the one path where
    // the gate could not evaluate would lose the absence record exactly where the run is least
    // understood — an absence reading as nothing, inside the guard against absences reading as nothing.
    clientGate = gateCouldNotEvaluate(e, inputsAbsent);
  }
  return { reviewReceipts, clientGate };
}

/** Whether each cited record was retrieved, for the workbook. */
function readTheRecordFetches({ findings, recordsByUri, seniorRights, reviewReceipts }) {
  // ── audit-workbook inputs (all from artifacts already loaded above) ──────────────────────────────────
  // Record-fetch state per cited URI, for the Findings "Record retrieved?" column: a record we actually
  // pulled is `retrieved`; a URI named in a fetch-failure cause (senior-rights) or the record-coverage lint
  // detail is `failed` (its registry values ship visibly unverified); any other cited URI is `not-attempted`.
  const fetchState = {};
  for (const uri of recordsByUri.keys()) fetchState[String(uri).toLowerCase()] = 'retrieved';
  const failedUris = new Set();
  for (const row of (Array.isArray(seniorRights) ? seniorRights : [])) {
    if (row?.fetchFailureCause) for (const u of (String(row.fetchFailureCause).match(/\/mark\/[a-z]{2,6}\/[a-z0-9][a-z0-9_-]*/ig) || [])) failedUris.add(u.toLowerCase());
  }
  const covLint = (reviewReceipts.lint || []).find(c => c.id === 'registry-record-coverage');
  if (covLint) for (const u of (String(covLint.detail).match(/uri=\/mark\/[a-z]{2,6}\/[a-z0-9][a-z0-9_-]*/ig) || [])) failedUris.add(u.replace(/^uri=/, '').toLowerCase());
  for (const u of failedUris) if (fetchState[u] !== 'retrieved') fetchState[u] = 'failed';
  for (const f of findings) for (const r of (f.owner?.registrations || [])) { const u = String(r.uri || '').toLowerCase(); if (u && !fetchState[u]) fetchState[u] = 'not-attempted'; }
  return { fetchState };
}

/** The frozen product shape, and the Summary's jurisdiction line. */
function readTheProduct({ runDir, searchedJurisdictions, profile }) {
  // The frozen product shape. Read HERE rather than at the meta.json write below, because the Summary's
  // jurisdiction line is composed before that point and must not claim a surface this run never touched.
  let searchPolicy = null;
  try { searchPolicy = runDir ? readJson(paths(runDir).searchPolicy) : null; } catch { /* legacy run */ }
  // A run whose frozen policy predates the component reads as grid-ran — archived reports never change.
  // THE ENGINE'S PREDICATE, not a copy of it. This line used to re-implement isRegisterOnly by
  // hand without importing it, so the predicate whose own doc comment calls it "the ONE predicate every
  // consumer joins on" had a consumer it did not know about — and the whole xlsx branch below hung off
  // the copy. The register-only LEVEL is retired, so no new run reaches this true; a run that already
  // did still must, or its workbook would claim a sweep that never ran.
  const registerOnly = isRegisterOnly(searchPolicy);
  // A RUN WHOSE COMPANY PICKED NO MARKETPLACES (the owner's ruling of 2026-09-23). Marketplaces were still
  // covered by the general web search, and by any stores the engine chose for the matter, so the lines that
  // describe the common-law layer say that instead of naming a marketplace search nobody picked. Read from
  // the frozen profile, which is the list the run actually searched; absent (a legacy run) reads as picked.
  // The frozen profile is the shared reads' (read-document.mjs); none, on a legacy run, keeps its wording.
  const noMarketplacesPicked = Array.isArray(profile?.platforms) && profile.platforms.length === 0;

  // Jurisdiction line for the Summary — searched register scope + the common-law surface layer.
  const regScope = (searchedJurisdictions && searchedJurisdictions.length) ? searchedJurisdictions.join('/') : W.jurisdictionLine.worldwide;
  const jurisdiction = registerOnly
    ? W.jurisdictionLine.registerOnly(regScope)
    : noMarketplacesPicked
      ? W.jurisdictionLine.noMarketplaces(regScope)
      : W.jurisdictionLine.withCommonLaw(regScope);
  // Whether the product lets the writer leave a finding as a short entry; a run with no frozen policy reads as one that does not.
  const gradedWriteUps = gradedWriteUpRung(depthFor(searchPolicy));
  return { searchPolicy, registerOnly, noMarketplacesPicked, jurisdiction, gradedWriteUps };
}

/** Which common-law search terms became findings. */
function readTheCommonLawJoin({ runDir, reportMd, findings }) {
  // Common-law URL-join: a grid hit whose candidate URL resolves to a finding's own link PROVES that search
  // term became a finding (rescues an anchor term whose finding wears a different name). Best-effort; absent
  // grid ⇒ the workbook falls back to the pure token-join. Never a guessed finding number.
  let commonLawJoinedTerms = null;
  try {
    const grid = readJson(join(runDir ?? dirname(reportMd), 'common-law-grid.json'));
    const links = new Set(findings.map(f => f.source?.resolved_link).filter(Boolean));
    commonLawJoinedTerms = new Set();
    for (const c of (grid.cells || [])) for (const cand of (c.candidates || [])) if (cand?.url && links.has(cand.url)) commonLawJoinedTerms.add(String(c.term).toUpperCase());
  } catch { /* no grid this run — token-join only */ }
  return { commonLawJoinedTerms };
}

/** The product's name, stage label and coverage note, off today's registry row for the level that ran. */
function readTheProductName({ runDir }) {
  // The audit workbook is BEST-EFFORT: the try/catch is a last-resort guard for a genuine EXCEPTION (a real
  // bug), never a quality gate. buildAudit ALWAYS writes the .xlsx and returns any advisory gate findings in
  // `gateViolations` — those are LOGGED for observability but never a reason to drop the download. (An earlier
  // version made the gate fatal, so a legitimately-sparse run — e.g. no bound Class — silently lost its Excel.)
  // The run's REPORT IDENTITY, off the same registry row that chose its machinery. The FROZEN policy
  // sidecar names WHICH level ran; the registry names what that level is called TODAY (one
  // numbering system — reportIdentityFor is registry-first, sidecar label only for a level the registry
  // no longer knows). So a republished pre-renumber run renders under the current scale, deliberately.
  // A run with no sidecar (every run older than the level registry) yields undefined and renders
  // byte-identically to before — which is the proof obligation for touching the frozen renderer at all.
  let stageLabel, depthNote, productName;
  try {
    const pol = readJson(paths(runDir).searchPolicy);
    stageLabel = reportIdentityFor(pol).stageLabel ?? undefined;
    // — THE PRODUCT NAME THE DOCUMENT PRINTS. `.identity`, never `.banner`: banner leads with
    // `stageLabel`, which on a retired row is "Depth 4" and on a level the registry has forgotten is
    // whatever rung the sidecar last recorded. No depth number reaches a client surface.
    //
    // NOT re-derived from pipeline + scope here, and that is the whole ruling. `productFor` needs the
    // RESOLVED territories, and publish does not have them: the frozen sidecar carries level/pipeline/
    // components and no territory list, `register-plan.json`'s `scope_basis` is a conditional spread
    // that is absent (not false) on every archived run, and `searchedJurisdictions` is deliberately
    // EMPTIED on a worldwide sweep — so a count taken here reads 0 for the one scope that most needs
    // naming. resolveSearchPolicy already asked productFor the question at plan time, against the
    // territories as they actually resolved, and froze the answer as `level`. Asking again from worse
    // data would not be a second opinion, it would be a worse one.
    //
    // The NAME is still never stored: the sidecar holds the product ID, and the string comes off
    // today's registry row on every render — which is what lets a renamed product re-render honestly.
    productName = reportIdentityFor(pol).identity ?? undefined;
    // The masthead names what this depth covers and what it omits (2026-07-30),
    // from the run's OWN frozen components. No sidecar ⇒ undefined ⇒ no strip (archived byte-identity).
    depthNote = productCoverageNote(pol) ?? undefined;
  } catch { stageLabel = undefined; depthNote = undefined; productName = undefined; }
  return { stageLabel, depthNote, productName };
}

/** The parts only publishing sees, the audit log, and the workbook's two further reads. */
function readThePartsAtPublish({ runDir, reportMd, auditMd }) {
  // DERIVED BEFORE THE WORKBOOK, not after: buildAudit below reads productName, and this block used
  // to sit under it. A `let` read above its declaration is a temporal-dead-zone throw, and the one
  // test that exercises publishReport has no findings — so buildAudit was skipped and the suite went
  // green on a publish path that would have thrown on every run that actually has a workbook.
  // THE PARTS ONLY PUBLISHING SEES (degraded-parts.mjs degradedAtPublish): a store present and unreadable
  // now, or one delivery read and a republish finds missing. Their rows follow delivery's, one per name,
  // and they are recorded in meta.json and the run log beside them; delivery's own record is never
  // rewritten, because it is the state at delivery.
  const publishParts = degradedAtPublish(storeStates(runDir ?? dirname(reportMd)), readDeliveredStores(runDir ?? dirname(reportMd)));
  if (publishParts.length && runDir) {
    try { runLog(runDir, { event: 'degraded-parts-at-publish', parts: publishParts.map((d) => ({ part: d.part, cause: d.cause })) }); }
    catch { /* the workbook row is the record that matters; this line is the second copy */ }
  }
  const auditParsed = (auditMd && existsSync(auditMd)) ? parseAudit(auditMd) : null;
  // The workbook's two further reads, made here with the rest. Neither throws.
  const degradedRows = mergeDegradedRows(runDir ? readDegradedPartRows(runDir) : [], degradedPartRows(publishParts));
  const releasedFamilies = releasedFamilyRows(runDir ?? dirname(reportMd));
  return { publishParts, auditParsed, degradedRows, releasedFamilies };
}

/** How much was read to reach the answer. */
async function readTheSearchDepth({ runDir, reportMd, auditMd, recordsByUri, noMarketplacesPicked }) {
  // ── HOW MUCH WAS READ TO REACH THE ANSWER ──────────────────────────────────────────────────────
  // Derived here rather than in a stage so a REPUBLISH of an archived run picks the fields up with no
  // re-run: every source below is something the run already wrote. Best-effort per source, in the house
  // pattern — a run with no grid or no case-law layer still gets its register counts, and the absent
  // ones report themselves as zero or `not-in-scope` rather than as a gap nobody can see.
  let searchDepth = null;
  // HOW DEEP THE LOCAL-LANGUAGE INVESTIGATION WENT, and it is derived by the one author of that
  // question rather than re-read here. The import is LAZY and gated on the run's own sidecar existing,
  // which keeps the property the pipeline's own fold keeps: a plain clearance never loads the jx
  // machinery at all. No sidecar means the component never ran, which the fold reports as not-in-scope.
  let laneDepthVerdicts = null;
  try {
    const jxSidecar = paths(runDir ?? dirname(reportMd)).jxLanes;
    if (existsSync(jxSidecar)) {
      const sidecar = readJson(jxSidecar);
      const { laneDepthOfRun } = await import('../jx.mjs');
      let units = null;
      try { units = readJson(paths(runDir ?? dirname(reportMd)).jxUnits); } catch { /* the statement handles an absent units file */ }
      // THE RUN ALREADY ANSWERED THIS, AND THE STAMPED ANSWER IS THE ONE THAT COUNTS.
      //
      // `deriveJxSliceStatement` writes `fold.depth` at delivery, from the run's OWN environment, for the
      // reason the seam exists at all: the arms are environment, so a verdict derived later can only speak
      // for the box it is derived on. Publishing re-derived it here — a second author for a fact the run
      // had already stated — and the two disagreed on a delivered client report.
      //
      // The disagreement was not subtle. This call passed `deriveJxSliceStatement`'s whole return,
      // `{executes, slices}`, where the function reads `slices.candidates` — so the lookup found nothing,
      // every lane's `ran` came back null whatever it had really done, and a full-country JP run that
      // searched in Japanese printed "Local-language investigation · Not run this run". The stamped
      // verdict on the same run's sidecar said `ran: "candidates"`, correctly.
      //
      // So: read what the run stated, and derive only for a run delivered before the stamp existed.
      laneDepthVerdicts = laneDepthOfRun({ sidecar, units });
    }
  } catch { /* an unreadable sidecar reports as not-in-scope rather than failing a publish */ }
  try {
    const runBase = runDir ?? dirname(reportMd);
    const recDir = join(runBase, '_records');
    const rdText = (p2) => { try { return readFileSync(p2, 'utf8'); } catch { return ''; } };
    const rdJson = (p2) => { try { return readJson(p2); } catch { return null; } };
    searchDepth = searchDepthRecord({
      auditMd: (auditMd && existsSync(auditMd)) ? rdText(auditMd) : '',
      recordIndex: recordsByUri ?? {},
      // null, NOT []: a run whose provider archives no records has no `_records/` at all, and an empty
      // array is a register that was searched and returned nothing. They are different facts and the
      // page says different things about them, so the distinction this line already computes is kept
      // rather than thrown away one character later.
      recordFileNames: existsSync(recDir) ? readdirSync(recDir) : null,
      // …and where there is no archive, what the register returned: the band's own record ids.
      bandRecordIds: existsSync(recDir) ? null : (() => { try { const b = rdJson(join(runBase, 'register-named-band.json')); return b ? bandRecords(b).map((r) => r?.record_id).filter(Boolean) : null; } catch { return null; } })(),
      commonLawGrid: rdJson(join(runBase, 'common-law-grid.json')),
      caseLawText: rdText(join(dirname(reportMd), 'case-law-findings.md')),
      // The pass's own record, which decides the court state wherever the run kept one: its last attempt,
      // its retrieval record, and the calls its sources answered. The file's words decide only without it.
      caseLawRecord: (() => {
        const ledger = readStore(runBase, 'case-law-citations.json');
        return caseLawPassRecord({
          attemptsJsonl: rdText(paths(runBase).caseLawRecord) || null,
          ledgerRaw: ledger.state === 'absent' ? null : (ledger.raw ?? ''),
          readingLogJsonl: rdText(paths(runBase).readingLog) || null,
          bridges: CASELAW_BRIDGES,
        });
      })(),
      registerPlan: rdJson(paths(runBase).registerPlan), planExecution: readStore(runBase, '_driver/plan-execution.json').value ?? null,
      laneDepthVerdicts,
      noMarketplacesPicked,
      // Which service ran the web searches and the follow-up questions, each read from its own records.
      researchBy: (() => {
        const choices = readRunChoices(runBase);
        const rec = choices.state === 'recorded' && Object.hasOwn(choices, 'research') ? choices : null;
        return researchServices({ readingLogJsonl: rdText(paths(runBase).readingLog), ownSearchJsonl: rdText(searchRecordsPath(runBase)),
          recordedResearch: rec?.research ?? null, recordedEngine: rec?.engine ?? null });
      })(),
    });
  } catch { /* the depth record is additive — a publish never fails for want of it */ }
  return { searchDepth };
}

/** The run's dates, the mark as typed, its project and organisation, and its token rollup. */
function readTheRunRecord({ runDir, dates, profile }) {
  // Write-once publish timestamp: the index sorts same-day runs by it, and a republish (same runId) keeps the FIRST
  // issue time so re-rendering an old run never bumps it to the top. The render's own time is `renderedAt`.
  const { issuedAt, renderedAt } = dates;
  // Search-depth spine — the run's PRODUCT IDENTITY + attribution stamps, read from
  // the frozen _driver sidecars (never re-derived). Legacy runs simply lack them (regenIndex re-reads every
  // historical meta.json, so consumers null-guard: absent kind reads as 'clearance', the customerKey||
  // 'generic' discipline). tokens is the TOKENS-ONLY rollup (owner rule: no currency anywhere) — stamped at
  // publish so per-recipe usage is joinable later without touching run dirs.
  // (searchPolicy is read once, above the Summary's jurisdiction line, which needs it earlier.)
  // THE MARK AS TYPED, carried into the pool.
  //
  // `fm.title` is model-authored front matter, and it is not the mark. A real delivered run has
  // title = "AquaPlus — US Preliminary Trademark Clearance" while the name the user actually typed is
  // "AquaPlus". Anything downstream that treats title as the mark therefore (a) shows a headline where a
  // name belongs, and (b) cannot group two reads of one mark, because the headline varies per run while
  // the mark does not.
  //
  // The typed name has always existed in the run's own status.json — it simply never crossed into the
  // pool, and status.json does not travel with a pool dir. Copying it at publish is what makes "reads on
  // one name" possible for delivered runs at all. Legacy runs published before this get it on republish
  // (pool-admin doRepublish sources the same workspace), and until then consumers fall back to title.
  let markName = null;
  try { markName = runDir ? (readJson(join(runDir, 'status.json')).markName ?? null) : null; } catch { /* no status sidecar */ }
  // WHICH PROJECT THIS RAN UNDER, carried into the pool — the same move as markName above, and for the
  // same reason: the fact exists on the way IN and was lost on the way out.
  //
  // The composer has a project picker, portal-service stamps `projectKey` onto the job, and freezeProfile
  // records the key AND the resolved name in _driver/profile.json. The sidecar does not travel
  // with a pool dir, so once a run was delivered nothing could say which matter it belonged to — not the
  // run list, not Clearances, not a report. "What was I working on" had no answer anywhere in the portal.
  //
  // Read from the frozen sidecar, never re-resolved: the sidecar is what actually rated the run, and a
  // project renamed or archived afterwards must not retitle history. Runs published before this stamp
  // carry neither field and consumers null-guard, exactly as they do for markName — a delivered run does
  // not gain a project retroactively, it gains one on republish or not at all.
  let project = null;
  let organisation = null;
  {
    const frozen = profile;   // the shared reads' frozen profile (read-document.mjs): none on a pre-WS-B run, or a republish with no workspace
    if (frozen?.projectKey) project = { key: String(frozen.projectKey), name: String(frozen.projectName ?? frozen.projectKey) };
    if (typeof frozen?.organisation === 'string' && frozen.organisation) organisation = frozen.organisation;
  }
  let tokenRollup;
  try { tokenRollup = runDir ? rollupTokens(runDir) : undefined; } catch { tokenRollup = undefined; }
  return { issuedAt, renderedAt, markName, project, organisation, tokenRollup };
}

/** What readClearanceDocument returns: the facts every read made, under the names the surfaces take them by. */
function clearanceRead(r) {
  const { parsed, fm, deliv, dates, issued, asOf, demoData, demoMd, inputsAbsent, findings, coverage, contextNotes,
    quarantined, findingsError, coverageJudgment, markAssessment, actionsRegister, askAnswers, correctionsDoc,
    fourAnswers, findingsSchemaVersion, findingsKept, assessmentNotCompleted, coverageJudgmentDisplay, recordsByUri,
    logos, webPictures, followUpKinds, runProviderConf, recordOrigin, providerLabel, runOrigins, seniorRights, verdictInfo,
    droppedConditions, undispatchedProbes, withheldFamilies, setAside, framework, frameworkMethod, scopeBasis,
    searchedJurisdictions, registerReach, registerScope, planTerritories, caseLawByOrdinal, caseLawNotice,
    enforcerSignals, officeLinks, reviewReceipts, clientGate, fetchState, searchPolicy, registerOnly, gradedWriteUps,
    noMarketplacesPicked, jurisdiction, commonLawJoinedTerms, stageLabel, depthNote, productName, publishParts,
    auditParsed, degradedRows, releasedFamilies, served, searchDepth, issuedAt, renderedAt, markName, project,
    organisation, tokenRollup, runDir, reportMd, poolUrl, runId, engineCommit, groupEntries } = r;
  return {
    parsed, fm, deliv, dates, issued, asOf, demoData, demoMd, inputsAbsent, findings, coverage, contextNotes,
    quarantined, findingsError, coverageJudgment, markAssessment, actionsRegister, askAnswers, correctionsDoc,
    fourAnswers, findingsSchemaVersion, findingsKept, assessmentNotCompleted, coverageJudgmentDisplay, recordsByUri, logos, webPictures, followUpKinds,
    runProviderConf, recordOrigin, providerLabel, runOrigins, seniorRights, verdictInfo, droppedConditions,
    undispatchedProbes, withheldFamilies, setAside, framework, frameworkMethod, scopeBasis, searchedJurisdictions, registerReach, registerScope,
    planTerritories, caseLawByOrdinal, caseLawNotice, enforcerSignals, officeLinks, reviewReceipts, clientGate,
    fetchState, searchPolicy, registerOnly, gradedWriteUps, noMarketplacesPicked, jurisdiction, commonLawJoinedTerms, stageLabel,
    depthNote, productName, publishParts, auditParsed, degradedRows, releasedFamilies, served, searchDepth, issuedAt,
    renderedAt, markName, project, organisation, tokenRollup, ...(groupEntries ? { groupEntries } : {}),
    // WHICH BUILD produced this, read once for every surface that records it. null off a git checkout.
    engineCommit,
    // THE REPORT'S LINK, ONE WAY: the portal route the email, the run record and the data file all name. The data file
    // used to name the pool path, which production serves as "not found" (see reportRouteFor).
    reportRoute: reportRouteFor(poolUrl, runId),

    // The product's stage label as frozen with the run, which meta.json keeps; `stageLabel` above is today's registry's.
    frozenStageLabel: searchPolicy?.stageLabel,
    // The rating word and its badge for meta.json, falling back to the report's front matter on a run older than the
    // verdict record, as the page does; the data file takes the verdict record's alone. None where the assessment was not
    // completed.
    ratingWord: assessmentNotCompleted ? undefined : (verdictInfo?.tier ?? fm.overall_label),
    ratingBadge: assessmentNotCompleted ? undefined : (verdictInfo?.badge ?? fm.overall_badge),
    // The headline caption as the front matter states it, empty as null. The email, the data file, meta.json and the run
    // record take it; the page takes the report's Summary instead (render.mjs).
    caption: fm.overall_caption || null,
    // The verdict record as written, which the cover email reads. `verdictInfo` above is the record as the page reads it:
    // the two differ on a record older than the derived display fields, and where the assessment was not completed.
    verdictWritten: (() => { try { return readJson(paths(runDir ?? dirname(reportMd)).verdict); } catch { return null; } })(),
  };
}

/**
 * Publish a finished run to the pool.
 * @param {object} a
 * @param {string} a.runId     - driver run identity, e.g. "tmp2201-novapulse-2026-06-01-teal-spire"
 * @param {string} a.codename  - driver codename (display only), e.g. "teal-spire"
 * @param {string} a.reportMd  - absolute path to report.md (from report-synthesis stage)
 * @param {string} [a.auditMd] - absolute path to audit.md (from audit-emit stage); optional
 * @param {string} a.poolRoot  - config.poolRoot (no default since; the deployment's CLEAROTRON_REPORTS_DIR)
 * @param {string} [a.poolUrl] - config.poolUrl (https://trademark.example.com) for the returned link
 * @returns {Promise<{runId,auditFile,counts,total,url,poolRunDir}>}
 */
// skipRegen — do NOT re-render index.html + the staff pages at the end. The batch backfill passes this and does
//   ONE regen after the whole loop instead of N redundant ones (per-run publish leaves it false, as before).
// (skipClient is retired with report.client.html — one report.)
export async function publishReport(input) {
  return publishRun(CLEARANCE_SHAPE, input);
}

// The clearance's parts of the publishing order (shell.mjs publishRun).
const CLEARANCE_SHAPE = {
  regenIndex, regenSurfaces,
  read: async ({ runId, reportMd, auditMd, findingsJson, poolRoot, poolUrl, customerKey, delivery, runDir, codename }) => ({
    doc: await readClearanceDocument({ runId, reportMd, auditMd, findingsJson, poolRoot, poolUrl, customerKey, delivery, runDir }),
    runId, codename, customerKey, reportMd, auditMd,
  }),
  keep({ writeRO, copyRO, copyPart }, { doc: { demoMd, findingsKept }, reportMd, auditMd }) {
    // The pool's copy of report.md, marked as demo data where the document says it is (the answer and its argument are
    // with `demoData` in readClearanceDocument). A group's rated finding is among its findings; no group table follows.
    writeRO('report.md', (demoMd ? `${demoMd}\n` : '') + stripInternal(readFileSync(reportMd, 'utf8'), { client: false }));
    // The findings.json the document read, kept beside the report for forensics. A copy that fails leaves the report in
    // place and is recorded, as a data file is (shell.mjs).
    if (findingsKept) copyPart(findingsKept, 'findings.json');
    if (auditMd && existsSync(auditMd)) copyRO(auditMd, 'audit.md');   // durable source (kept even if the xlsx fails)
  },
  document: ({ doc, runId, codename, customerKey }) => clearanceReportDocument({ ...doc, runId }, { codename, customerKey }),
  warn: (what, e) => console.warn(`[report-document] ${what}: ${e?.message ?? e}`),
  async workbook({ buildWorkbook }, reportDocument, { doc: { findings, auditParsed, assessmentNotCompleted }, runId }) {
    // In the state the workbook is built even with no finding and no search log: it carries the part that was not
    // completed, and the coverage the run did record.
    if (!(findings.length || auditParsed || assessmentNotCompleted)) return { auditFile: null, auditError: null, built: null };
    return buildWorkbook(`${runId}-audit.xlsx`, async (at) => {
      // A10 — the failing predelivery checks ride into the workbook and are ENUMERATED on its Summary
      // sheet (with the cover note, the delivery surfaces that reach the reviewing lawyer), as their delivery
      // lines (clearanceWorkbookOf).
      const w = clearanceWorkbookOf(reportDocument);
      const built = await buildAudit(w.contract, w.audit, at, w.title, w.frontMatter);
      if (built?.gateViolations?.length) console.warn(`[audit-workbook] advisory: ${built.gateViolations.join(' | ')}`);
      return built;
    });   // a REAL exception only — the report ships without the workbook, and nothing names it
  },
  surfaces({ writeRO, writeDataFile, dropDataFile }, reportDocument, { doc: { searchDepth, recordsByUri, logos, webPictures, deliv, demoData } }) {
    // THE report. The render receives no QC flags — the report a lawyer signs carries no
    // caveat banner (H1/H2); the receipts live on audit.xlsx. The machine QC above decides nothing
    // about this write.
    // homeHref — the floating "← All reports" pill returns to the listing (the staff index one level up).
    // NO SITE NAV IS BUILT FOR A REPORT. One was, from a walk of the pool on every publish, and handed to a
    // renderer that never read it; reports published before that carry one, and the portal still strips it.
    // How much was read to reach the answer, written where the document holds it (an additive record: a publish never
    // fails for want of it).
    if (searchDepth) { try { writeRO('search-depth.json', JSON.stringify(searchDepth, null, 2)); } catch { /* additive */ } }

    writeRO('report.html', renderReport(pageDocument(reportDocument), { recordsByUri, logos, webPictures, homeHref: '../index.html', chromeHref: '../assets/chrome.css', delivery: deliv, demoData }));   // the page reads the report document, with its surface beside it
    // ONE report: report.client.html is no longer written. The knockout lane's own
    // collapse note is the precedent: "two renderings of one run is how the wrong link gets sent". The
    // client host serves the same report.html through the portal's readReport() (cleaning built in) — its
    // repoint deployed before this change merged.
    //
    // The four-answers panel was once passed to BOTH renders. There is one render now, so `fourAnswers`
    // rides the one call — the panel reaches the client through the same cleaning path as every other
    // reader-facing block.
    // The clearance run as data: the client-cut projection the assistant drafts mail from, built from the
    // document (clearanceReportDataOf). BEST-EFFORT with a hard receipt rule: meta.reportSchema is stamped ONLY when the
    // file actually wrote, so a meta never names a data file that is not there. A producer throw never blocks the
    // report (the baked HTML above is already on disk).
    const reportSchema = writeDataFile('report-data.json', () => clearanceReportDataOf(reportDocument)) ? 'report-data/clearance-1' : null;
    // FILINGS IN THIS REPORT (watch-filings.mjs): the US and EU filings its findings cite, from the same saved records,
    // beside the data file and best-effort like it. No saved records, no list, and an earlier one is removed.
    if (recordsByUri instanceof Map && recordsByUri.size) {
      writeDataFile(WATCH_FILINGS_FILE, () => clearanceWatchFilings({ findings: reportDocument?.client?.findings, recordsByUri,
        issued: reportDocument?.run?.issued ?? null, issuedAt: reportDocument?.run?.issuedAt ?? null }));
    } else dropDataFile(WATCH_FILINGS_FILE);
    return { reportSchema, template: deliv?.template ?? 'standard' };
  },
  // The run's record, from the document. A document that could not be built fails the publish here, after the page
  // and before the record, as a throw in the record always has.
  meta: (reportDocument, { template, reportSchema }) => clearanceMetaOf(reportDocument, { template, reportSchema }),
  result: ({ read: { doc: { reportRoute, findingsError, clientGate, caption }, runId, customerKey }, pool: { poolRunDir }, workbook: { auditFile, auditError, built: counts }, total }) => ({
    // THE PORTAL ROUTE, not the pool's directory layout. This was
    // `<origin>/<runId>/report.html` — where the documents sit on disk, which is not an application route.
    // Composed rather than spelled here so the report link is built the same way the audit link always was.
    runId, auditFile, counts, total, url: reportRoute, poolRunDir, auditError, findingsError, customerKey: customerKey || 'generic', clientGate,
    caption,   // the report's own conclusion, for the run record's short surfaces
  }),
};

/**
 * The run's record in the pool (meta.json), from the report document. `template`, the delivery's named variant, and
 * `reportSchema`, whether the data file wrote, are publishing's own facts and not the run's.
 */
function clearanceMetaOf(document, { template, reportSchema }) {
  if (!document) throw new Error('the report document could not be built, so the run record cannot be written');
  const { run, verdict, client, reviewer, staff, build } = document;
  const fm = document.prose.frontMatter;
  const { runId, codename, markName, project, organisation, customerKey, issuedAt, auditFile } = run;
  const { renderedAt } = build;
  const served = client.servedModels, framework = document.framework.manifest, clientGate = reviewer.clientGate;
  const verdictInfo = verdict.record, assessmentNotCompleted = verdict.assessmentNotCompleted;
  // The rating word and its badge as the page states them (clearanceRatingOf). The headline caption, empty as null.
  const { word: ratingWord, badge: ratingBadge } = clearanceRatingOf(document);
  const caption = fm.overall_caption || null;
  return {
    runId, codename: codename || '', matter: fm.matter, title: fm.title, client: fm.client,
    // The mark as typed — see above. Distinct from `title`, which is the report's own headline.
    markName: markName ?? undefined,
    // The project (engagement) this run was rated under, and what it is called. `undefined` on a run
    // with no project, so a no-project meta stays byte-identical to a pre-stamp one.
    projectKey: project?.key ?? undefined,
    projectName: project?.name ?? undefined,
    customerKey: customerKey || 'generic',
    // WHICH ORGANISATION'S GENERIC this run was filed under, read from the frozen sidecar like the
    // project. Absent on a company's run and on one filed before organisations existed, so such a meta
    // stays byte-identical to a pre-stamp one.
    organisation: organisation ?? undefined,
    issuedAt,
    renderedAt,
    // WHICH BUILD produced this. null off a git checkout — a provenance stamp never fails a publish.
    engineCommit: build.engineCommit,
    // The models that served the run, named as a client may read them (tokens.mjs servedModels). Absent when
    // nothing was read, so a meta from before the record keeps its shape; [] when turns ran and named none a client may read.
    servedModels: served ?? undefined,
    kind: 'clearance', recordLinks: client.recordLinks?.tally ?? undefined,   // per office: linked, or cited by number and why; only where the register has no record pages
    searchLevel: run.product.level ?? undefined,
    // Display-only face of the level ("Depth 4"), frozen alongside it so the list can show which reads
    // have run on a name without the browser having to know the level registry.
    stageLabel: run.product.frozenStageLabel ?? undefined,
    recipe: run.provenance.recipe ?? undefined,
    enqueuedVia: run.provenance.enqueuedVia ?? undefined,
    enqueuedBy: run.provenance.enqueuedBy ?? undefined,
    parentRunId: run.provenance.parentRunId ?? undefined,
    tokens: (() => { const t = build.tokens; return t && (t.input || t.output || t.cacheRead || t.cacheWrite) ? t : undefined; })(),
    // delivery.template: the named deliverable-template variant this run used. Default "standard"
    // (today's render). Recorded here so the choice is observable + a live consumer of the profile field
    // (not a dead knob); the registry currently holds one variant, ready to grow when a 2nd format ships.
    template,
    // T2 (H5): the derived display verdict is THE authority when the sidecar exists; the
    // model-authored fm fields are the pre-A2 legacy fallback only.
    // No rating at all in the state where the assessment was not completed, whatever a report's front matter says.
    overall: ratingWord,
    badge: ratingBadge, run: fm.run, date: dateOf(fm.run), auditFile,
    // WHY THERE IS NO WORKBOOK, when the build threw. Absent when it built, so such a meta is unchanged.
    auditError: staff.auditError ?? undefined,
    // THE PARTS PUBLISHING FOUND DEGRADED, with their raw causes, which no cell carries. Absent when none.
    degradedAtPublish: staff.publishParts.length ? staff.publishParts.map((d) => ({ part: d.part, name: d.name, cause: d.cause })) : undefined,
    // THE one risk statement (band + stance in one sentence, composed once by the sidecar
    // writer). Absent on legacy runs — regenIndex re-reads every historical meta.json, so consumers
    // null-guard and old rows render byte-identically.
    statement: verdictInfo?.statement ?? undefined,
    caption: caption ?? undefined,   // the report's own conclusion, which the run list quotes
    // The run's overall assessment could not be completed, so it carries no rating: a stated state, for every reader
    // of the pool that has no run directory. Absent on every other run, so its meta is unchanged.
    assessment: assessmentNotCompleted ? 'not-completed' : undefined,
    review: verdictInfo?.verdict ? { signoff: verdictInfo.verdict } : undefined,   // the reviewer's sign-off, not the clearance's answer (ruled 2026-09-22)
    // doc 50 — which framework rated this run (custom vs Generic default) + its ladder, for the archive
    // card, the email table sort/colour and the per-customer index; absent on archived runs forever.
    framework: framework ? { key: framework.framework_key, title: framework.title,
      custom: framework.framework_key !== 'house-default',
      bands: framework.bands.map((b) => ({ label: b.label, tone: b.tone })) } : undefined,
    // Machine-QC record (historical stamp name kept so old and new metas read uniformly). Observability
    // only — the staff index's ⚠ QC pill reads it; NOTHING gates who may read on it any more.
    // — `inputsAbsent` names WHICH declared stores were not there. `undefined` (so JSON drops the
    // key) when every store was found, which keeps a complete run's meta byte-identical to a pre-
    // one — the same absent-key discipline markName/projectKey use, and what lets an archived run be
    // re-rendered without its meta changing shape. When it IS present it is the durable record that
    // this report was assembled without those stores, which the run previously kept nowhere at all.
    clientGate: { released: clientGate.released, reasons: clientGate.reasons,
      inputsAbsent: clientGate.inputsAbsent?.length ? clientGate.inputsAbsent : undefined, notClosing: clientGate.notClosing?.length ? clientGate.notClosing : undefined,
      evaluationError: clientGate.evaluationError ?? undefined },
    // Present ⇒ report-data.json is beside the report, in the shape the string names
    // (`report-data/clearance-1`; a Knockout stamps `report-data/knockout-1`). undefined on a producer
    // miss, so the meta never advertises a file that is not there.
    reportSchema: reportSchema ?? undefined,
  };
}

// Compose the notification email body — MARKDOWN (the mail tool renders markdown→HTML; raw HTML gets escaped).
// Pulls the curated report's # Summary verbatim + the access-controlled link. Deterministic; notify only sends it.
// `auditFile` (optional) is the xlsx filename in the same run dir → rendered as a second download link.
const BADGE_EMOJI = { l4: '🔴', l3: '🟠', mh: '🟠', l2: '🟢', l1: '⚪' };

// The access note names the identity domain the pool's Cloudflare Access app admits. It is deployment
// config, NOT a literal: this string was hardcoded, so the 2026-07-17 repo split rewrote it to a
// example.com domain and both 2026-07-19 deliveries told the reader to sign in with an account that
// does not exist. Unset ⇒ NO note: silence beats confidently wrong sign-in instructions.
import { EMAIL, CLIENT_INDEX as IX, WORKBOOK as W } from './strings.mjs'; import { coverMarks, shownCount } from './cover-marks.mjs'; import { coverageLineComplete } from '../scope-facts.mjs';   // kept down here, below every line the tree cites in this file by number; the marks the email lists, as the page lists them; whether the coverage line leaves anything open
export function accessNoteMd(domain = config.accessDomain) {
  return domain ? `*${EMAIL.accessNote(`**${domain}**`)}*` : '';
}
export function accessNoteHtml(font, domain = config.accessDomain) {
  return domain
    ? `<p class="ct-muted" style="${font};font-size:12px;line-height:1.5;color:${EMAIL_CARD.light.muted};margin:14px 0 0;padding:0 8px;text-align:center">${EMAIL.accessNote(`<b>${domain}</b>`)}</p>`
    : '';
}

/**
 * The "Download audit (Excel)" link, as a URL that actually resolves.
 *
 * It used to be built by swapping the filename on the report URL — `<pool>/<runId>/<runId>-audit.xlsx`,
 * "next to report.html in the same pool run dir", which was true of the ARCHIVE DIRECTORY and has never
 * been true of the SERVED SITE. At the 2026-07-20 portal cutover the edge stopped serving that archive
 * as files and kept exactly one legacy path alive:
 *
 *     path_regexp ^/([A-Za-z0-9][A-Za-z0-9._-]{0,180})/report\.html$   →  /portal/report/<runId>
 *
 * `report.html` and nothing else. The workbook URL matched no handler, fell into the host's catch-all
 * `respond "Not found" 404`, and every audit link we have ever emailed died at the front door — silently,
 * because a 404 on a link nobody reports is indistinguishable from a link nobody clicked.
 *
 * So address the workbook where the portal actually serves it. That route resolves the filename from the
 * run's own meta.json (the URL contributes only the run id, which is validated as a single path segment),
 * checks ownership, and answers 404 for a run the caller does not own — the same door the report goes
 * through. The literal `audit.xlsx` here is the ROUTE, not the file: the response still carries the run's
 * real `<runId>-audit.xlsx` as its download filename.
 *
 * Derived from the report URL rather than from config so the two links can never point at different
 * deployments. Anything that is not a recognisable report URL yields null — an absent link beats a
 * confidently wrong one, the same posture as accessNoteMd's unset domain.
 *
 * The path is matched against the PARSED pathname, not against the whole URL string. A pattern applied to
 * the raw string can satisfy its own `/<segment>/` by eating a slash out of `https://` — "https://x/report.html"
 * parsed that way yields the run id "x" and a link to a host that does not exist. The pathname pattern is
 * the edge's own legacy-report regexp character for character, so this function admits exactly the URLs the
 * deployment admits and no others.
 */
// ── TWO SHAPES, AND THE SECOND ONE IS HISTORY ────────────────────────────────────────────────────────
//
// The block quoted above describes an edge rewrite that IS NOT IN FORCE ON PRODUCTION. Settled by the
// account owner against the live deployment, signed in as a delivered run's own owner: the emailed link
// returned the portal application's own `{"error":"not_found"}` — the app answered, so nothing rewrote
// the path ahead of it — while the portal's own link for that same run opened. The prose above, and the
// notes in portal-service.mjs and publish/knockout.mjs that lean on it, describe a config that does not
// live in this repository and were transcribed when it was true somewhere. A transcription is a claim
// about a host at the moment somebody wrote it down, not a fact about the host today.
//
// So reports are addressed at the portal route now (reportRouteFor), and this pattern keeps matching the
// LEGACY shape as well for one reason: `auditUrlFor` derives the workbook link by parsing the report URL,
// and an archived run re-published from its stored legacy URL must not silently lose its audit link. The
// two alternatives are read in one place so a future reader cannot fix one and miss the other.
const REPORT_PATH_RE = /^\/(?:portal\/report\/([A-Za-z0-9][A-Za-z0-9._-]{0,180})\/?|([A-Za-z0-9][A-Za-z0-9._-]{0,180})\/report\.html)$/;

// The run id as the edge and the portal both spell it: one path segment, no separators, no traversal.
// Same character class as REPORT_PATH_RE's capture and as portal-service's own slug gate, because a
// composer that admits more than the route does builds links the route refuses.
const RUN_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;

/**
 * THE WORKBOOK'S ROUTE, from an origin and a run id.
 *
 * Split out of auditUrlFor because the knockout batch has no report URL to derive from — a batch
 * publishes no run-level document, so `url` is null by design and a derivation keyed on the
 * report link yields null for exactly the runs that still have a workbook. The rule is the same one
 * the long comment above argues for; only the input differs.
 */
export function auditRouteFor(origin, runId) {
  if (!origin || !runId || !RUN_SEGMENT_RE.test(String(runId))) return null;
  return `${String(origin).replace(/\/$/, '')}/portal/report/${runId}/audit.xlsx`;
}

/**
 * THE REPORT'S ROUTE, from an origin and a run id.
 *
 * The delivered link used to be the pool's directory layout pasted behind the public origin —
 * `<origin>/<runId>/report.html` — which is where the documents sit on disk and is not an application
 * route. It resolved only where an edge rewrite happened to claim it, and on production no such rewrite
 * is in force: the emailed link returned the portal's own `{"error":"not_found"}` for the run's OWN
 * owner. Every delivered report on both lanes carried it, on all three surfaces that quote the URL.
 *
 * Composed here, beside auditRouteFor and markReportRouteFor, so the three links a delivery carries are
 * built by three functions with one idea of where the portal lives. That is the property worth having:
 * the audit link has been correct throughout precisely because it was composed against the route instead
 * of derived from the file layout, and this makes the report link the same kind of thing.
 *
 * A link the portal will refuse is worse than none, so an unconfigured origin or a run id that is not a
 * single clean path segment yields null — the same posture auditRouteFor takes, and the caller already
 * treats null as "no link on any surface".
 */
export function reportRouteFor(origin, runId) {
  if (!origin || !runId || !RUN_SEGMENT_RE.test(String(runId))) return null;
  return `${String(origin).replace(/\/$/, '')}/portal/report/${runId}/`;
}

/**
 * ONE MARK'S DOCUMENT in a batch, at the address the portal serves it from.
 *
 * `/portal/report/<runId>/<slug>/` — portal-service.mjs resolves the slug against the run's own
 * `meta.reports` and never builds a path from it, so a slug that names nothing simply 404s.
 *
 * THIS EXISTS BECAUSE A FILENAME IS NOT AN ADDRESS. The batch's documents are `report-<slug>.html` in
 * the pool directory, and the pool directory stopped being the served site at the 2026-07-20 cutover.
 * The legacy rewrite claims one filename, `report.html`, and nothing else — so a link naming the file
 * is well-formed, obviously right, and reaches no handler at all.
 *
 * THE SLUG IS NOT PERCENT-ENCODED, AND THAT IS THE CAREFUL CHOICE. The portal matches the raw segment
 * off `path.split("/")` and never decodes it, so an encoded slug would not match the run's own list —
 * the same shape of defect as the one above, one level down, and just as silent. `kebab()` emits
 * `[a-z0-9-]` and nothing else, so today there is nothing to encode; this refuses rather than encodes
 * if that ever stops being true. An absent link beats a confidently wrong one, exactly as auditUrlFor
 * argues for an unrecognisable report URL.
 */
const SLUG_SEGMENT_RE = /^[a-z0-9][a-z0-9-]*$/;

export function markReportRouteFor(origin, runId, slug) {
  if (!origin || !runId || !slug || !RUN_SEGMENT_RE.test(String(runId))) return null;
  if (!SLUG_SEGMENT_RE.test(String(slug))) return null;
  return `${String(origin).replace(/\/$/, '')}/portal/report/${runId}/${slug}/`;
}

export function auditUrlFor(reportUrl, auditFile) {
  if (!auditFile || !reportUrl) return null;
  let u;
  try { u = new URL(String(reportUrl)); } catch { return null; }
  const m = REPORT_PATH_RE.exec(u.pathname);
  // Group 1 is the portal shape, group 2 the legacy one — exactly one of them matches.
  return m ? auditRouteFor(u.origin, m[1] ?? m[2]) : null;
}

/**
 * THE DELIVERY EMAIL'S SUBJECT LINE. One definition, because it is written twice.
 *
 * pipeline.mjs composes the outbox packet's `subject`, and stages.mjs INSTRUCTS the notify agent with a
 * subject in the same breath ("Subject: ..."). Both spelled `Preliminary clearance — <mark>` by hand, so
 * the product name on the most-forwarded surface we have was a literal in two files that nothing joined.
 * A client who bought a Full country search was mailed a subject naming a product that no longer exists.
 *
 * Null name ⇒ the mark alone. A run whose product cannot be resolved gets a subject that says less, never
 * one that names the wrong search — the same rule the report's masthead follows.
 */
export function deliverySubject(productName, job = {}) {
  const mark = job.markName ?? job.name ?? job.ref ?? 'matter';
  return [productName || null, mark].filter(Boolean).join(' — ');
}

export function composeEmailBody(reportMdPath, url, auditFile, productName = null) {
  const { fm, secs } = parseReport(reportMdPath);
  const summary = (secs['Summary'] || '').trim();
  const dot = BADGE_EMOJI[fm.overall_badge] || '•';
  const auditUrl = auditUrlFor(url, auditFile);

  // A scannable meta line — only the fields that are present.
  const meta = [
    fm.client && `**${EMAIL.client}** ${fm.client}`,
    fm.classes && `**${EMAIL.classes}** ${fm.classes}`,
    fm.run && `**${EMAIL.basis}** ${fm.run}`,
  ].filter(Boolean).join('  ·  ');

  const links = [
    url && `[**${EMAIL.openReport}**](${url})`,
    auditUrl && `[${EMAIL.downloadAudit}](${auditUrl})`,
  ].filter(Boolean).join('  ·  ');

  return [
    `### ${[productName, fm.title || ''].filter(Boolean).join(' — ')} (${fm.matter || ''})`,
    // Lint flags are NOT rendered on the chat/email surfaces (2026-06-12): document-QA notes read as
    // machinery to the lawyer and the report carries them regardless. The email keeps the at-a-glance
    // "searches did not finish" signal but as a FIXED plain sentence — the detailed open-floor list is
    // internal-axis codenames (`<axis> / <scope>`, e.g. "primary-sweep / NOVA root"), so it stays on the
    // internal lane only (report front-matter / status.json / run log).
    //
    // — THE SECOND HALF OF THIS SENTENCE POINTED AT NOTHING, AND THE COMMENT ABOVE IT VOUCHED FOR
    // THE THING THAT DOES NOT EXIST. It read "— each is listed under Coverage in the report", and there
    // is no Coverage section: `renderHtml` carries no reference to `envelope_note` at all, the
    // front-matter renderer emits known keys only, and "Coverage" reaches the client document twice, both
    // times as model prose about something else. A reader was told some searches remained open, told
    // where to see which ones, and found neither the section nor the list. The old comment asserted that
    // section "already renders every open floor in plain language" — it was never built, and the pointer
    // had been promising it since.
    //
    // RULING 2026-08-19 (relayed): drop the claim; no Coverage section is being designed. So the
    // sentence states the fact and stops. It is deliberately not replaced with a different pointer — the
    // failure mode here was a pointer written before its target, and one true sentence beats two where
    // the second is a promise. When a surface exists that renders open floors in client language, this is
    // where the pointer to it belongs.
    fm.envelope_note ? `**${EMAIL.scopeLabel}** ${EMAIL.scopeOpen}` : '',
    fm.overall_label
      ? `${dot} **${EMAIL.overallRisk} ${fm.overall_label}**${fm.overall_caption ? `\n\n${fm.overall_caption}` : ''}`
      : '',
    meta || '',
    links || '',
    '---',
    summary,
    '---',
    accessNoteMd(),
  ].filter(Boolean).join('\n\n');
}

// ---------------------------------------------------------------------------------------------------
// composeEmailHtml — the delivery email: a card that quotes the report (its rating, its conclusion, its marks and the
// first items only the client can close) and links to it. Returns ONE HTML fragment that BEGINS WITH A TAG, so the mail
// tool's markdownToHtml passes it through unchanged: a markdown/HTML mix would be escaped.
// ---------------------------------------------------------------------------------------------------

// 5-tier risk scheme on the report's ramp (shared/brand.mjs EMAIL_TIER) — the whole left "NAME / RISK RATING"
// cell takes the bg colour, and `txt` colours a band's word on a light ground.
// `txt` = a readable text-colour version of the tier (for the EXECUTIVE SUMMARY risk phrase, where a bright
// fill like yellow/red is unreadable as text). Order matters: VERY HIGH before HIGH.
const tier = (t, label) => ({ bg: t.bg, fg: t.fg, label, txt: t.txt });
export const RISK_TIERS = [
  [/VERY[\s-]?HIGH/, tier(EMAIL_TIER.veryHigh, EMAIL.tiers.veryHigh)],
  [/HIGH/,           tier(EMAIL_TIER.high, EMAIL.tiers.high)],
  [/MEDIUM/,         tier(EMAIL_TIER.medium, EMAIL.tiers.medium)],
  [/MANAGEABLE/,     tier(EMAIL_TIER.manageable, EMAIL.tiers.manageable)],
  [/LOW/,            tier(EMAIL_TIER.low, EMAIL.tiers.low)],
];
// doc 50 — the run's band LADDER (from opts.bands / meta.framework.bands): per-run vocabulary with the
// same template palette keyed by TONE, so "Moderate" (house) and "Medium" (a customer ladder) both colour correctly
// and a 5-band matrix framework (incl. "Low") lands on the same ramp. Set per compose; null = legacy.
let EMAIL_BANDS = null;
// THE INDEX'S BAND PILL TAKES THE REPORT'S RAMP: the run's band, its tone on the run's own frozen ladder, then
// that tone's stop (2026-11-18). A run recorded before its ladder was kept falls back to its badge, a coarser
// step: l2 reads as the low stop, l3 as medium, l4 as high, and l1, no rated band, stays grey.
function bandClassOf(r) {
  const word = String(r?.overall ?? '').trim().toLowerCase();
  const tone = (Array.isArray(r?.framework?.bands) ? r.framework.bands : []).find((b) => String(b?.label ?? '').toLowerCase() === word)?.tone;
  return BAND_BY_TONE[tone] ?? r?.badge;
}
export const TONE_TIER = {
  severe:  EMAIL_TIER.veryHigh,
  high:    EMAIL_TIER.high,
  medium:  EMAIL_TIER.medium,
  low:     EMAIL_TIER.manageable,
  minimal: EMAIL_TIER.low,
};
/**
 * The gaps-sheet rows for the recall probes a run left over the cap. The probe id is the engine's: it stays in the
 * receipt and the run record, and the cell gets nothing in its place.
 */
export function undispatchedProbeRows(receipt) {
  return (receipt?.overflow ?? [])
    .filter((o) => o && (o.term || o.qid))
    .map((o) => ({ area: String(o.term ?? o.qid), state: 'not-searched', note: W.overTheCap }));
}
export function riskTier(word) {
  const u = String(word || '').toUpperCase();
  if (EMAIL_BANDS) {
    const b = EMAIL_BANDS.find((x) => String(x.label).toUpperCase() === u);
    if (b) return { ...(TONE_TIER[b.tone] ?? TONE_TIER.medium), label: u };
  }
  if (/NO RATED CONFLICTS/.test(u)) return tier(EMAIL_TIER.low, u);
  for (const [re, t] of RISK_TIERS) if (re.test(u)) return t;
  return tier(EMAIL_TIER.unrated, u || '—');
}
// minimal inline markdown -> HTML for a table cell (escape FIRST; drop any stray internal ::p:: defensively)
function cell(s) {
  let t = esc(String(s ?? '').replace(/::p::[\s\S]*$/i, '').trim());
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');         // links -> plain text in the client table
  return t;
}

// a short markdown block (the "Reviewer's open questions" list) -> simple paragraphs
// T6 (H7): routed through the stripInternal choke point — no raw::p:: on the email.
function mdBlock(block) {
  return stripInternal(String(block), { client: false }).trim().split('\n').filter(Boolean)
    .map((ln, i) => `<p style="margin:${i ? '0 0 2px' : '0 0 4px'};${i ? 'padding-left:10px' : ''}">${cell(ln)}</p>`)
    .join('');
}

// THE REPORT IS THE ONE MASTER DOCUMENT, and the email quotes it. No stage writes a client body for the email and no
// profile knob inlines a second review table: a findings surface re-voiced beside the report let per-conflict tiers
// diverge from it. Bespoke client mail is drafted by the assistant from the run's report-data.json, where judgement
// lives. The marks and items the email lists are the report's own, read from its document (cover-marks.mjs,
// email-conditions.mjs), so a row cannot carry a band or a word the page does not.
// 2026-08-01 — `clientSummaryPath` is GONE from the signature. It had already stopped being READ here
// (wp50 deleted the client body; the headline tier comes from the verdict sidecar via opts.statement /
// opts.tier, else the report front-matter, and the conditions from the report's own `# Actions`), and
// the note that used to stand here claiming the parameter was "retained because client-summary.md is
// still a first-class artifact" outlived its own truth: the stage is retired and nothing writes the file.
/**
 * THE EMAIL'S OPTIONS, read from the run's frozen files: the product's name off the frozen search policy, the verdict
 * record's sign-off word, conditions, rating and statement as the record wrote them, and the band ladder of the frozen
 * framework. The cover email reads them for a run published before the report document existed (coverNoteInputs). The
 * statement is the record's own, which the run's status keeps; the report's surfaces print the client form. Never throws: a
 * file it cannot read leaves its options out.
 */
export function coverNoteOptions(runDir, { title = '' } = {}) {
  const frozen = (key, parse = JSON.parse) => { try { return parse(readFileSync(paths(runDir)[key], 'utf8')); } catch { return null; } };
  const opts = { productName: reportIdentityFor(frozen('searchPolicy')).identity ?? undefined };
  // The run's own record that its assessment did not complete decides, as it does for the page: then no verdict saved
  // by that assessment supplies a rating, and the rating stays unknown.
  if (readStore(runDir, '_driver/not-completed/assessment.json').state !== 'absent') Object.assign(opts, frameworkBands(frozen), { assessmentNotCompleted: true, rating: null });
  else {
    const v = frozen('verdict');
    if (v) Object.assign(opts, { verdict: v.verdict, conditions: clientConditions(v), tier: v.tier, statement: v.statement ?? null });
    Object.assign(opts, frameworkBands(frozen));
  }
  // The marks the email lists, from the run's findings as the page reads them, and the offices the register reached, as
  // the run recorded them when it stamped the coverage line. A run with neither file lists no marks.
  const findings = frozen('findings', (raw) => parseFindingsJson(raw).findings);
  if (Array.isArray(findings)) {
    const recordsByUri = readRecordArtifacts(runDir);
    bindFindingsToRecords(findings, recordsByUri);   // the classes and status each saved record carries, as publish binds them
    opts.marks = coverMarks(findings, { title, bands: opts.bands ?? [], recordsByUri });
  }
  const offices = readStore(runDir, '_driver/scope-facts.json').value?.register_reach?.offices;
  if (Number.isInteger(offices) && offices > 0) opts.offices = offices;
  return opts;
}

/** The run's band ladder for the email, from its frozen framework; nothing where it has none. */
function frameworkBands(frozen) {
  const framework = frozen('framework', parseFrameworkManifest);
  return framework ? { bands: framework.bands.map((b) => ({ label: b.label, tone: b.tone })) } : {};
}

export function composeEmailHtml(reportMdPath, url, auditFile, names = [], delivery = NEUTRAL_DELIVERY, opts = {}) {
  return composeEmailHtmlFrom(parseReport(reportMdPath), url, auditFile, names, delivery, opts);
}

/**
 * The cover email for a run, as the delivery sends it, from what coverNoteInputs read. `productName` is the name the
 * subject takes, which the caller resolves.
 */
export function composeCoverNote({ report, opts }, { url, auditFile, names = [], delivery = NEUTRAL_DELIVERY, productName } = {}) {
  return composeEmailHtmlFrom(report, url, auditFile, names, delivery, { ...opts, productName });
}

/**
 * What the cover email reads: the report's front matter and sections, and its options. From the run's report document
 * where it has one, and from the run's own files where it has none (a run published before the document existed).
 */
export function coverNoteInputs(runDir) {
  let document = null;
  try { document = readJson(paths(runDir).reportDocument); } catch { /* a run published before the document */ }
  // A document written before it carried the verdict record as written is read from the files too.
  if (!document || !('written' in (document.verdict ?? {}))) {
    const report = parseReport(join(runDir, 'report.md'));
    return { report, opts: coverNoteOptions(runDir, { title: report.fm.title ?? '' }) };
  }
  return { report: { fm: document.prose.frontMatter, secs: document.prose.sections }, opts: coverNoteOptionsOf(document, readRecordArtifacts(runDir)) };
}

/**
 * coverNoteOptions, read from the document: the verdict record and the rating as the page reads them, and the run's band
 * ladder. An older record gains its derived rating, as on the page, and a run whose assessment was not completed has no
 * record, so a verdict saved from that assessment raises neither a rating nor the close-box, and leaves the run's status no
 * statement. Where there is a record, the statement is the record's as written, which the run's status keeps.
 */
function coverNoteOptionsOf(document, recordsByUri = new Map()) {
  const opts = { productName: document.run.product.name ?? undefined };
  if (document.verdict.assessmentNotCompleted === true) opts.assessmentNotCompleted = true;
  const v = document.verdict.record;
  if (v) Object.assign(opts, { verdict: v.verdict, conditions: clientConditions(v), tier: v.tier, statement: document.verdict.written?.statement ?? null });
  opts.rating = clearanceRatingOf(document).word ?? null;
  const framework = document.framework.manifest;
  if (framework) opts.bands = framework.bands.map((b) => ({ label: b.label, tone: b.tone }));
  // The marks the email lists and the offices the register reached, as the page reads them.
  opts.marks = coverMarks(document.client?.findings ?? [], { title: document.prose.frontMatter?.title ?? '', bands: opts.bands ?? [], recordsByUri });
  const offices = document.scope?.registerReach?.offices;
  if (Number.isInteger(offices) && offices > 0) opts.offices = offices;
  return opts;
}

function composeEmailHtmlFrom({ fm, secs }, url, auditFile, names = [], delivery = NEUTRAL_DELIVERY, opts = {}) {
  EMAIL_BANDS = Array.isArray(opts?.bands) && opts.bands.length ? opts.bands : null;   // doc 50 — per-run vocabulary
  const auditUrl = auditUrlFor(url, auditFile);
  const reportHref = hrefAttr(url);
  const auditHref = reportHref ? hrefAttr(auditUrl) : '';

  // THE EMAIL IS A CARD THAT QUOTES THE REPORT (owner, 2026-12-07, design A, neutral). It carries the report's rating,
  // its conclusion, its marks with their bands, and the first of the items only the client can close, and links to the
  // report for the rest. Every value is the report's own, read from the run's report document: no stage writes for the
  // email, and nothing here composes a sentence about the matter. That is what the earlier rule protected when it kept
  // findings off the cover (a second findings surface, re-voiced by a model, let per-conflict tiers drift from the
  // report): a row here prints the band the page's chip prints, so the two cannot disagree. The Knockout's email is the
  // same card (owner, 2026-12-07), drawn by deliveryCard below from the Knockout's own record.

  // The rating as the page states it where the options carry it (from the report document); otherwise the record's, then
  // the front matter's, as a run published before the document reads.
  const rating = opts && 'rating' in opts ? opts.rating : (opts?.tier ?? fm.overall_label);
  // The report's own conclusion, verbatim (ruling 244); with no rating recorded, it stands alone. A handling note, and a
  // customer named after the analysis was written (B5b checkpoint 4), ride under it.
  const blocks = [
    fm.overall_caption ? cardText(cell(fm.overall_caption), { size: 15, lead: true }) : '',
    fm.handling_note ? cardWarn(`<b>${EMAIL.handlingNote}</b> ${cell(fm.handling_note)}`) : '',
    fm.late_bind_note ? cardWarn(`<b>${EMAIL.applicantMidRun}</b> ${cell(fm.late_bind_note)}`) : '',
  ];

  // The line over the mark: the classes searched and the registers that searched them. WORLDWIDE NAMES THE SERVICE THAT
  // SEARCHED IT (owner, 2026-09-18): the registers are the coverage line's own clause, "registers: <service>, <N> offices",
  // as the email has always printed it, up to any market it names as not covered, which the "Left open" box carries with
  // the whole line. A run whose coverage line names no registers states the offices the register reached, where known.
  const classList = [...new Set(String(fm.classes ?? '').match(/\d+/g) ?? [])].map(Number).sort((a, b) => a - b);
  const offices = Number.isInteger(opts?.offices) && opts.offices > 0 ? opts.offices : null;
  const coverage = String(fm.coverage_line ?? '');
  const registersAt = coverage.indexOf(' · registers: ');
  const registers = registersAt < 0 ? '' : coverage.slice(registersAt + 3).split('; ')[0];
  const eyebrow = [classList.length ? EMAIL.classList(classList) : '', registers || (offices ? EMAIL.offices(offices) : '')].filter(Boolean).join(' · ');

  // THE REPORT'S MARKS, most serious band first (cover-marks.mjs). A run published before the report document has none to
  // read, and its email lists none.
  const marks = opts?.marks && Array.isArray(opts.marks.rows) ? opts.marks : null;
  const sections = [];
  if (marks && marks.rows.length) {
    const shown = marks.rows.slice(0, shownCount(marks.total, 4));
    const more = marks.total - shown.length;
    sections.push(cardSection(cardHeading(EMAIL.marks) + cardMarkRows(shown) + (more > 0 ? cardMoreLink(EMAIL.moreMarks(more), reportHref) : '')));
  }

  // THE ITEMS ONLY THE CLIENT CAN CLOSE, in the report's words and under its heading (doc-52), never the engine's clamp
  // reasons. A conditional result always shows the list: where the report names no item, one plain line says the report
  // sets them out. A blocking result shows the report's items where it names any (ruled 2026-10-27). An assessment that
  // did not complete has no result to condition (2026-11-19): its list is what the report lists under "Before you can
  // rely on this result", under that heading, and is left out where the report names nothing there. The delivery check
  // reads the same list (email-conditions.mjs).
  const notCompleted = opts?.assessmentNotCompleted === true;
  const emailConditions = emailConditionsOf(secs['Actions'], opts?.verdict, { assessmentNotCompleted: notCompleted });
  const actionList = (items, head) => {
    const shown = items.slice(0, shownCount(items.length, 3));
    const more = items.length - shown.length;
    return cardSection(cardHeading(head) + cardNumbered(shown.map((r) => cell(String(r)))) + (more > 0 ? cardMoreLink(EMAIL.moreItems(more), reportHref) : ''));
  };
  sections.push(notCompleted
    ? (emailConditions.length ? actionList(emailConditions, EMAIL.beforeYouCanRely) : '')
    : opts?.verdict === 'CONDITIONAL'
      ? (emailConditions.length
        ? actionList(emailConditions, EMAIL.onlyYouCanClose)
        : cardSection(cardHeading(EMAIL.onlyYouCanClose) + cardText(cell(EMAIL.onlyYouCanCloseDefault), { size: 14, last: true })))
      : opts?.verdict === 'BLOCKING' && emailConditions.length ? actionList(emailConditions, EMAIL.onlyYouCanClose) : '');

  // WHAT THE SEARCH LEFT OPEN. The scope line is a FIXED plain sentence, never the raw envelope_note: that note lists the
  // open floor in internal codenames, which stay on the run record. The register coverage line is the driver's computed
  // fact (scope-facts.mjs), quoted whole where it says some class or market was not fully searched; a line that says
  // every class was searched is carried by the line over the mark. Facts about what ran, never a caveat. A failing
  // internal check never rides here: the reader cannot act on it, and the reviewing lawyer has every line in the audit
  // workbook's Machine Checks sheet and the run record.
  const leftOpen = [
    fm.envelope_note ? EMAIL.scopeOpen : '',
    fm.coverage_line && !coverageLineComplete(fm.coverage_line) ? cell(fm.coverage_line) : '',
  ];

  // No "Rated under" line: the report a client reads is cleaned of it (2026-11-18). The reviewer's open points do not
  // ride the cover (owner ruling, 2026-10-01): they stay on the run, beside the report, for the reviewing lawyer.
  return deliveryCard({
    searchAndMatter: [opts?.productName ? esc(String(opts.productName)) : '', esc(fm.matter || '')].filter(Boolean).join(' · '),
    eyebrow, title: fm.title || '', pill: rating ? { text: `${EMAIL.overallRisk} ${rating}`, tone: ratingTone(rating) } : null,
    blocks, report: reportHref ? { href: reportHref, label: EMAIL.openReportButton } : null,
    audit: auditHref ? { href: auditHref, label: EMAIL.downloadAudit } : null, sections, leftOpen,
  });
}

// ── THE DELIVERY CARD, shared by the clearance's email and the Knockout's ─────────────────────────────────────────────
// Each piece draws its light colours inline and carries a class the style block (emailCardCss) gives a dark colour and a
// phone layout. Values arrive as HTML the caller has escaped, except where a parameter says plain text.
const C = EMAIL_CARD.light;
/** A paragraph of the card's body text; `lead` is the conclusion under the pill. */
export const cardText = (html, { size = 14, lead = false, last = false } = {}) =>
  `<p class="ct-text" style="margin:0 0 ${last ? 0 : 14}px;font-size:${size}px;line-height:${lead ? 1.6 : 1.5};color:${C.text}">${html}</p>`;
/** A quiet paragraph: a fact about the search, set smaller. */
export const cardMuted = (html) => `<p class="ct-muted" style="margin:0 0 14px;font-size:13px;line-height:1.5;color:${C.muted}">${html}</p>`;
/** A note the reader must not miss: the handling note, the late-bind note. */
export const cardWarn = (html) => `<p class="ct-warn" style="margin:0 0 14px;font-size:14px;line-height:1.5;color:${C.warning}">${html}</p>`;
/** A section's heading, small capitals. `text` is plain. */
export const cardHeading = (text) => `<h2 class="ct-muted" style="font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${C.muted};margin:0 0 8px">${esc(text)}</h2>`;
/** A section of the card, padded as the card's other sections. */
export const cardSection = (inner) => `<tr><td class="ct-pad" style="padding:18px 32px 4px">${inner}</td></tr>`;
/** A link to the report for what the list leaves out, or the same words as text where there is no link. `text` is plain. */
export const cardMoreLink = (text, href) => (href
  ? `<a class="ct-link" href="${href}" style="display:inline-block;margin:8px 0 0;font-size:13px;font-weight:600;color:${C.accent};text-decoration:none">${esc(text)}</a>`
  : `<div class="ct-muted" style="margin:8px 0 0;font-size:13px;font-weight:600;color:${C.muted}">${esc(text)}</div>`);
/** A numbered list; each item is HTML. */
export const cardNumbered = (items) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items.map((html, i) =>
  `<tr><td class="ct-accent" width="18" valign="top" style="width:18px;padding:0 10px 10px 0;color:${C.accent};font-weight:800;font-size:14px;line-height:1.5">${i + 1}</td>`
  + `<td class="ct-text" valign="top" style="padding:0 0 10px;font-size:14px;line-height:1.5;color:${C.text}">${html}</td></tr>`).join('')}</table>`;
/**
 * The mark rows: each a band chip, the mark, and the line under it. `band`, `mark` and `detail` are plain; `tone` keys the
 * chip's colours; `link`, where a row has one, is `{ href, label }` with an attribute-safe href and a plain label.
 */
export function cardMarkRows(rows) {
  const body = rows.map((m) => {
    const chip = EMAIL_CARD.chip.light[m.tone] ?? EMAIL_CARD.chip.light.unrated;
    return `<tr><td class="ct-rule" style="padding:12px 0;border-bottom:1px solid ${C.rule}">`
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + `<td width="88" valign="middle" style="width:88px"><div class="ct-chip-${m.tone ?? 'unrated'}" style="background:${chip.fill};color:${chip.text};font-weight:700;font-size:12px;line-height:1.3;padding:4px 6px;border-radius:999px;text-align:center">${esc(m.band)}</div></td>`
      + `<td valign="middle" style="padding:0 0 0 12px"><div class="ct-text" style="font-weight:700;font-size:15px;line-height:1.35;color:${C.text}">${esc(m.mark)}</div>`
      + (m.detail ? `<div class="ct-muted" style="font-size:13px;line-height:1.45;color:${C.muted}">${esc(m.detail)}</div>` : '')
      + (m.link?.href ? `<a class="ct-link" href="${m.link.href}" style="font-size:13px;font-weight:600;color:${C.accent};text-decoration:none">${esc(m.link.label)}</a>` : '')
      + `</td></tr></table></td></tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="ct-rule" style="border-top:1px solid ${C.rule};font-size:0;line-height:0">&nbsp;</td></tr>${body}</table>`;
}

/**
 * THE CARD. `searchAndMatter` is HTML (escaped) for the header and, on a phone, the line over the mark; `eyebrow`, `title`
 * and `pill.text` are plain; `blocks` are paragraphs under the pill; `report` and `audit` are `{ href, label }` with an
 * attribute-safe href, either absent; `beside` is HTML set where the report button would stand when there is none;
 * `sections` are cardSection rows; `leftOpen` are HTML lines for the "Left open" box, which is left out when none is set.
 */
export function deliveryCard({ searchAndMatter = '', eyebrow = '', title = '', pill = null, blocks = [], report = null, audit = null, beside = '', sections = [], leftOpen = [] }) {
  const eyebrowStyle = `font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${C.muted};margin:0 0 4px`;
  const pillHtml = pill
    ? `<div style="margin:0 0 14px"><span class="ct-pill-${pill.tone ?? 'unrated'}" style="display:inline-block;background:${pillColours(pill.tone).bg};color:${pillColours(pill.tone).fg};font-weight:800;font-size:14px;line-height:1.2;padding:7px 14px;border-radius:999px">${esc(pill.text)}</span></div>`
    : '';
  const second = audit?.href ? `<a class="ct-link" href="${audit.href}" style="color:${C.accent};font-weight:600;font-size:14px;text-decoration:none">${esc(audit.label)}</a>` : '';
  const buttons = report?.href || beside || second
    ? `<table role="presentation" class="ct-cta" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:4px 0 0"><tr>`
      + (report?.href
        ? `<td class="ct-btn" bgcolor="${C.button}" style="background:${C.button};border-radius:10px;text-align:center"><a class="ct-btn-a" href="${report.href}" style="display:block;padding:14px 22px;color:${C.buttonText};font-weight:700;font-size:15px;line-height:1.2;text-decoration:none">${esc(report.label)}</a></td>`
        : (beside ? `<td class="ct-text" style="font-size:14px;line-height:1.5;color:${C.text}">${beside}</td>` : ''))
      + (second ? `<td class="ct-second" style="padding:0 0 0 ${report?.href || beside ? 16 : 0}px;text-align:center">${second}</td>` : '')
      + `</tr></table>`
    : '';
  // On a phone, the search and the matter stand above the line over the mark, as the header there carries the product
  // name alone.
  const hero = `<tr><td class="ct-pad" style="padding:28px 32px 8px">`
    + (searchAndMatter ? `<div class="ct-muted ct-narrow" style="display:none;max-height:0;overflow:hidden;mso-hide:all;${eyebrowStyle}">${searchAndMatter}</div>` : '')
    + (eyebrow ? `<div class="ct-muted" style="${eyebrowStyle}">${esc(eyebrow)}</div>` : '')
    + `<h1 class="ct-text ct-h1" style="margin:0 0 14px;font-size:34px;line-height:1.1;font-weight:800;color:${C.text}">${esc(title)}</h1>`
    + pillHtml + blocks.filter(Boolean).join('') + buttons
    + `</td></tr>`;
  const lines = leftOpen.filter(Boolean);
  const leftOpenBox = lines.length
    ? `<tr><td class="ct-pad" style="padding:18px 32px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="ct-box" style="background:${C.box};border-radius:10px;padding:14px 16px">`
      + `<div class="ct-muted" style="font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${C.muted};margin:0 0 4px">${EMAIL.leftOpen}</div>`
      + lines.map((t) => `<div class="ct-text" style="font-size:13px;line-height:1.5;color:${C.text}">${t}</div>`).join('')
      + `</td></tr></table></td></tr>`
    : `<tr><td style="height:24px;font-size:0;line-height:0">&nbsp;</td></tr>`;
  const header = `<tr><td class="ct-bar" bgcolor="${C.bar}" style="height:4px;line-height:4px;font-size:0;background:${C.bar}">&nbsp;</td></tr>`
    + `<tr><td class="ct-pad ct-rule" style="padding:14px 32px;border-bottom:1px solid ${C.rule}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td class="ct-text" style="font-weight:800;font-size:15px;letter-spacing:.02em;color:${C.text}">${esc(BRAND.name)}</td>`
    + (searchAndMatter ? `<td class="ct-muted ct-wide" align="right" style="font-size:12px;color:${C.muted};text-align:right">${searchAndMatter}</td>` : '')
    + `</tr></table></td></tr>`;
  const card = `<table role="presentation" class="ct-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${C.card};border:1px solid ${C.cardLine};border-radius:14px;border-collapse:separate;overflow:hidden">`
    + header + hero + sections.filter(Boolean).join('') + leftOpenBox + `</table>`;
  return `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>${emailCardCss()}</style>`
    + `<div class="ct-page" style="${CARD_FONT};color-scheme:light dark;background:${C.page};color:${C.text};margin:0;padding:24px 0">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" class="ct-outer" style="padding:0 12px">`
    + card + accessNoteHtml(CARD_FONT)
    + `</td></tr></table></div>`;
}

// The card's face, its style block and its pill's colours live with the other colours (shared/brand.mjs).
const CARD_FONT = EMAIL_CARD_FONT;
const pillColours = emailPillColours;

/** A rating's tone: its band on the run's ladder (`bands`, else the ladder this compose set), and for a run with no ladder the tier its word names. */
export function ratingTone(word, bands = EMAIL_BANDS) {
  const u = String(word || '').toUpperCase();
  if (Array.isArray(bands) && bands.length) {
    const b = bands.find((x) => String(x?.label ?? '').toUpperCase() === u);
    if (b && TONE_TIER[b.tone]) return b.tone;
  }
  if (/NO RATED CONFLICTS/.test(u)) return 'minimal';
  if (/VERY[\s-]?HIGH/.test(u)) return 'severe';
  if (/HIGH/.test(u)) return 'high';
  if (/MEDIUM|MODERATE/.test(u)) return 'medium';
  if (/MANAGEABLE/.test(u)) return 'low';
  if (/LOW/.test(u)) return 'minimal';
  return null;
}

// ── The office's own page for each fetched record, where the run's register publishes none of its own ──
// Addressed from the record's numbers (office-record-links.mjs), never from the model or the handle, and
// null on every register that publishes pages of its own, so those runs publish exactly as before. Which
// registers those are is `runOrigins`, the same answer the record-URL normalisation above keys on, so the
// two cannot disagree about one register. The tally goes to meta.json and the log, so a register whose
// numbers never fit shows up as a count rather than as silence. Kept down here, below every line the rest
// of the tree cites by number.
import { recordLinksFor } from './office-record-links.mjs';
import { driverDir, paths, readJson } from "../run-record.mjs";
import { followUpKindsOf } from "../follow-up-twins.mjs";   // the search each deferred directive recorded
import { clearanceWatchFilings, WATCH_FILINGS_FILE } from './watch-filings.mjs';   // Filings in this report, beside the data file
function officeLinksFor(findings, recordsByUri, runOrigins) {
  const links = recordLinksFor(findings, recordsByUri, runOrigins);
  if (links) console.log(`[record-links] ${links.summary}`);
  return links;
}

/**
 * The coverage form's family rows judged withheld, as audit-workbook coverage rows. Never throws.
 *
 * A family judged withheld is a recorded judgment and not open work: it takes the shipped `Note` presentation a
 * released family's row has. Its reason is the reading turn's, read from the turn's own record, never the words a
 * later digest gave the form's row; a family the turn left unrecorded, which the form itself settled, keeps the
 * form's reason. That is the same set the register coverage line and the reviewer's table count as withheld
 * (waitingFamilyStates), so the workbook never calls open work what the class line has already left out of it.
 * A family the turn released after the form settled it ran: its own row, from the release record, says so, and
 * the form's stale withheld row is not shown beside it.
 */
export function withheldFamilyRows(runDir) {
  try {
    const { rows } = readCoverageForm(runDir, coverageFormStamp(runDir).formName);
    const judged = readWithheldFamilies(runDir);
    const released = readReleasedFamilies(runDir);
    return (rows ?? []).filter((r) => r?.kind === 'family' && r.status === 'withheld-by-judgment' && r.reason && !Object.hasOwn(released, String(r.qid ?? '')))
      .map((r) => {
        const reason = String(judged[String(r.qid ?? '')]?.reason ?? r.reason).trim();
        return { area: coverageUnitLabel(r.unit), state: 'note', note: reason, done: reason, left: '' };
      });
  } catch { return []; }
}

/**
 * The waiting families the reading turn RELEASED, as Coverage & gaps rows beside the withheld ones: the
 * driver's label for the family, the shipped `Note` state, and the turn's reason, why looking wider would
 * change what the client is told. They ran, so their records are in the findings and the search log; this
 * row is where the reason is read. The label is the one a withheld family's row
 * carries, composed from the frozen plan's entry; with no plan it falls back to the axis.
 */
export function releasedFamilyRows(runDir) {
  try {
    const released = readReleasedFamilies(runDir);
    let entries = [];
    try { entries = readJson(paths(runDir).registerPlan)?.entries ?? []; } catch { /* no frozen plan */ }
    const byQid = new Map((Array.isArray(entries) ? entries : []).map((e) => [e?.qid, e]));
    return Object.entries(released).map(([qid, r]) => ({ area: coverageUnitLabel(unitLabel(r.axis, byQid.get(qid))), state: 'note', note: String(r.reason), done: String(r.reason), left: '' }));
  } catch { return []; }
}

/**
 * What synthesis set aside, record or page, each with the ground it wrote — as audit-workbook coverage
 * rows. Set-aside reasons live in the audit workbook and never in the report, so this sheet is their one
 * reader-facing place. The label is the driver's; the ground is the AI's own words. Never throws.
 *
 * A POSITION A FINDING DELIVERS IS NOT SET ASIDE. The ledger keeps the last decision per record, and a finding is
 * not a decision it records, so a declination stays in it after a later pass delivers the same position. The run's
 * trace reads that position as delivered with its finding, and so does this sheet: `findings` are the ones the
 * report carries, read from the run when not passed. A withdrawn finding is not one of them, so a position only it
 * names stays set aside. A position is the declination spec's row, with every record of its entry; with no spec, only
 * the declined record itself is matched. Pages are listed as before.
 */
export function setAsideRows(runDir, { findings = null } = {}) {
  try {
    const d = readDeclinations(runDir);
    if (!d.present) return [];
    const read = (f) => { try { return readJson(driverDir(runDir, f)); } catch { return null; } };
    let delivered = findings;
    if (!Array.isArray(delivered)) {
      try { delivered = parseFindingsJsonLenient(readFileSync(join(runDir, 'findings.json'), 'utf8')).findings ?? []; } catch { delivered = []; }
    }
    const ended = recordsOfDeliveredPositions(read('declination-spec.json')?.rows ?? [], [...findingUris(delivered.filter((f) => f?.disposition !== 'withdrawn')).keys()]);
    const label = (x) => [x.mark, x.owner].filter((v) => typeof v === 'string' && v.trim()).join(' — ') || x.uri;
    return [
      ...[...d.byUri.entries()].filter(([u]) => !ended.has(u)).map(([, x]) => ({ area: W.setAside(label(x)), note: String(x.grounds ?? '') })),
      ...[...d.byPage.values()].map((x) => ({ area: W.setAside(x.url ?? x.page), note: String(x.grounds ?? '') })),
    ];
  } catch { return []; }
}

/**
 * THE MACHINE QC RESULT WHEN THE CHECKS THEMSELVES THREW. Nothing was judged, so no reason is given: the
 * workbook's Machine QC row prints its own line for checks that could not be evaluated. The stable code
 * still rides along, and the exception's text is kept for the run's record (meta.json and the run log),
 * never for a reader's cell.
 */
export const gateCouldNotEvaluate = (e, inputsAbsent = []) => ({ released: false, reasons: [], reasonCodes: ["gate-evaluation-error"],
  inputsAbsent, evaluationError: String(e?.message ?? e).slice(0, 80) });

/**
 * THE SAME RECORDED COVERAGE ROW, TWICE, IS ONE ROW. A run's record can carry one row repeated, its area, state and
 * note all equal (measured on the full country demo, 2026-11-11: one Japanese spelling's row, twice), and the report,
 * the data file and the workbook each printed it twice. Only an exact repeat goes, the first one kept in place: rows
 * that differ in area, state or note stand, however alike they read (design's ruling, 2026-11-11). PURE.
 */
export function withoutRepeatedRows(rows) {
  if (!Array.isArray(rows)) return rows;
  const seen = new Set();
  return rows.filter((r) => {
    const key = JSON.stringify([r?.area ?? null, r?.state ?? null, r?.note ?? null]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// THE PAGE READS THE RUN'S REPORT DOCUMENT AS WRITTEN: the JSON the run keeps, parsed back, so the page can read nothing
// the file does not hold. A document that could not be built leaves the page nothing to read, and the publish stops
// there rather than print a page from another source.
function pageDocument(doc) {
  if (!doc) throw new Error('[report-document] not built, so report.html has nothing to read');
  return JSON.parse(JSON.stringify(doc));
}

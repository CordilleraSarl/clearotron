// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// scope-facts.mjs — the per-class scope truth the masthead never had (compute-don't-author core).
//
// The 2026-07-28 postmortem run shipped a masthead whose `classes:` line said "searched as advisory adds" while three
// machine stores (coverage[].state:"open", coverage_judgment.sufficient:false, the frozen plan's own
// join) said dispatched-but-not-enumerated. The defect was never the stores — it was that NOTHING
// JOINED THEM: the front-matter classes line was model-typed (stages.mjs dictation) and nothing
// validated it. This module IS that join, and _driver/scope-facts.json is its sidecar: every scope
// number a delivered surface shows is computed here from the run record, then stamped into the
// report front-matter by applyScopeFrontMatter (pipeline) — the model authors none of it.
// Delivered consumers of `coverage_line:` (the frozen report renderer renders only KNOWN keys, so
// the fm field alone reaches no reader): the email cover note (publish/index.mjs composeEmailHtml)
// and the audit workbook Summary (publish/xlsx.mjs summaryRows) both render it.
//
// PURE (no node imports — tests offline). Inputs are the four machine stores, already parsed:
//   instructedScope — _driver/instructed-scope.json (what the JOB said, written before any model)
//   plan            — _driver/register-plan.json (the frozen deterministic plan; entries carry
//                     qid + nice_classes + regions; provider-NEUTRAL by construction)
//   planExecution   — _driver/plan-execution.json (joinPlanToBands: executed[{qid,state}] /
//                     missing[] / skipped[] / deferred[{qid,reason}] — the band states)
//   coverageRows    — loadCoverageLedger(...).rows (axis/scope/status/reason [+ optional classes[]])
//
// Never a sufficiency judgment: like deriveCoverageSkeleton this states what RAN, per instructed
// Nice class — judgment (coverage_judgment) stays Layer B. Provider-agnostic by construction: it
// keys only on the neutral plan/band vocabulary, never a vendor name or vendor-shaped field.

import { classTokensFromScopeText, isCapabilityGapReason } from "./coverage-ledger.mjs";
import { capabilitiesFor } from "./register-capabilities.mjs";
import { registerReach } from "./register-reach.mjs";
import { regionName } from "./publish/regions.mjs";

const clsStr = (c) => String(c ?? "").trim();

// Per-class execution state, mirroring deriveCoverageSkeleton's vocabulary (missing ⇒ unexecuted
// outranks deferred outranks incomplete outranks executed), plus "unplanned" for an instructed class
// no plan entry carries — the honest word for "the register layer never aimed at it". SIDECAR
// vocabulary only: the reader-facing coverage_line is built from the COUNTS (buildCoverageLine),
// never from this word, so a state label never reaches a delivered surface.
function classState(a) {
  if (!a.entries) return "unplanned";
  if (a.missing.length) return "unexecuted";
  if (a.deferred.length) return "deferred";
  if (a.incomplete) return "incomplete";
  if (a.enumerated) return "executed";
  // PR-11: a class whose entries were ALL guard-skipped (nothing dispatched, nothing enumerated) is
  // "skipped", not "executed" — the same fail-closed reading deriveCoverageSkeleton now takes. It used
  // to claim "searched" on the masthead for a class the register layer never actually queried.
  // A taken crowd-context count is DISPATCHED work (audit 2 (d)) — a count-only class must not read
  // "unexecuted" — but it is never "executed": a count enumerates nothing.
  return a.dispatched_qids.length || a.counts_taken ? "dispatched" : (a.skipped ? "skipped" : "unexecuted");
}

// A slice term written in a script other than Latin (Chinese, Cyrillic, Arabic, …) — detected from
// the plan entry's own term, never from a vendor field, so the coverage line can say WHAT the
// unsearched remainder is ("non-Latin script forms") in the reader's language.
const NON_LATIN_LETTER_RE = /(?!\p{Script=Latin})\p{L}/u;
const entryTerms = (e) => (Array.isArray(e?.terms) ? e.terms : [e?.term]).map((t) => String(t ?? "")).filter((t) => t);
const entryIsNonLatinScript = (e) => {
  const ts = entryTerms(e);
  return ts.length > 0 && ts.every((t) => NON_LATIN_LETTER_RE.test(t));
};

/**
 * The join: instructed classes × the frozen plan × band states × coverage-ledger reasons.
 * Returns { instructed, per_class, searched_jurisdictions, scope_basis?, classes_line, coverage_line }.
 * Missing inputs degrade honestly (a null plan yields per_class states "unplanned", never a claim);
 * `classes_line`/`coverage_line` are null when there is genuinely nothing to compute — the caller
 * (applyScopeFrontMatter) then leaves the surface untouched rather than stamping an empty claim.
 */
export function deriveScopeFacts({ instructedScope = null, plan = null, planExecution = null, coverageRows = [], withheldQids = [], markets = [] } = {}) {
  const instructedClasses = (Array.isArray(instructedScope?.classes) ? instructedScope.classes : (plan?.nice_classes ?? []))
    .map(clsStr).filter((c) => c);
  const entries = Array.isArray(plan?.entries) ? plan.entries : [];

  const stateByQid = new Map((planExecution?.executed ?? []).map((x) => [x.qid, String(x.state ?? "").toLowerCase()]));
  // WHAT THE SLICE RETURNED, KEPT. `joinPlanToBands` writes `total_hits` three-valued — a number or null,
  // never a zero standing in for an absence — precisely so a count that failed is not read as a count of
  // nothing. This reader took the state and dropped the number, and the coverage line then described a
  // slice that found nothing as one that "returned more records than could be listed in full".
  const hitsByQid = new Map((planExecution?.executed ?? []).map((x) => [x.qid, Number.isFinite(x.total_hits) ? x.total_hits : null]));
  // A slice that ran and that the executor deferred: the register could not answer it (an owner name it never
  // resolved), which is positive evidence it was not an overflow. See the producer.
  const deferredExecutedSet = new Set((planExecution?.executed ?? []).filter((x) => x?.deferred === true).map((x) => x.qid));
  const missingSet = new Set(planExecution?.missing ?? []);
  // The skip's own reason: why the broader search did not enumerate. See the producer.
  const skippedByQid = new Map((planExecution?.skipped ?? []).map((x) => [x.qid, { state: String(x.parent_state ?? ""), error: x.parent_error === true }]));
  const skippedSet = new Set(skippedByQid.keys());
  const deferredByQid = new Map((planExecution?.deferred ?? []).map((x) => [x.qid, String(x.reason ?? "")]));
  // A WAITING FAMILY THAT NEVER BECAME A SEARCH OF ITS OWN LEAVES THE COUNT. One the reading turn asked
  // was answered by the entry that asked it, which is counted where it ran. One the turn withheld, with
  // its reason on record, was a judgment not to search, and the report's coverage table leaves those out
  // too. In no bucket, both fell to the fail-closed "missing" below and printed as searches that "did not
  // complete", which none of them was. A waiting family nobody judged stays there: it is still unread.
  const askedSet = new Set((planExecution?.asked ?? []).map((x) => x.qid));
  // A follow-up the run's allowance refused could not be searched: said in the words the remainder already uses.
  const outstandingSet = new Set((planExecution?.outstanding ?? []).map((x) => x.qid));
  const withheldSet = new Set(Array.isArray(withheldQids) ? withheldQids : []);

  // ledger rows joined per class: structured classes[] wins; a legacy free-text row falls back to the
  // conservative class-token scan over its scope+reason cells. A gap row naming NO class is run-level
  // (open_gaps below), never smeared across every class.
  const rowClasses = (r) => (Array.isArray(r?.classes) && r.classes.length
    ? r.classes.map(clsStr)
    : classTokensFromScopeText(`${r?.scope ?? r?.unit ?? ""} ${r?.reason ?? ""}`));
  const gapRows = (coverageRows ?? []).filter((r) => r && (r.status === "coverage-limited" || r.status === "deferred"));

  const per_class = {};
  for (const c of instructedClasses) {
    const a = { entries: 0, dispatched_qids: [], enumerated: 0, incomplete: 0, deferred: [], missing: [], skipped: 0, deferred_script: 0, outstanding: 0,
      count_slices: 0, counts_taken: 0, count_deferred: [], withheld: 0, asked_elsewhere: 0,
      // The three splits, each read off a reason the run recorded and this reader used to discard.
      skipped_after_failure: 0, incomplete_found_nothing: 0 };
    for (const e of entries) {
      if (!(e?.nice_classes ?? []).map(clsStr).includes(c)) continue;
      if (askedSet.has(e.qid)) { a.asked_elsewhere++; continue; }
      if (withheldSet.has(e.qid)) { a.withheld++; continue; }
      a.entries++;
      // F2 doctrine (post-merge audit 2 (d)): an expected_kind:"count" descriptor is CROWD CONTEXT,
      // not coverage — it enumerates nothing by construction, so its band state is "incomplete" on
      // every run that ever takes it. Pooled with the enumerate slices it made bare "searched"
      // unreachable for any class carrying a count probe, and its by-construction incomplete rode the
      // enumerate bucket's phrasing ("returned more records than could be listed in full" — false for
      // a probe whose whole job is the number). Counts are tallied on their own: taken, or not — a
      // deferred count keeps its reason for the sidecar's open_reasons (info preserved, never quieter).
      if (String(e?.expected_kind ?? "") === "count") {
        a.count_slices++;
        if (deferredByQid.has(e.qid)) { a.count_deferred.push(e.qid); continue; }
        if (stateByQid.has(e.qid)) a.counts_taken++;
        continue;
      }
      if (skippedSet.has(e.qid)) {
        a.skipped++;
        // A skip keeps the crowd's words only when the broader search actually crowded. `incomplete` is the
        // band state for a listing that overflowed; a RECORDED state that is anything else — a provider
        // error, a slice that never ran — is a search that could not be made rather than one held back.
        //
        // AN ABSENT STATE IS NOT EVIDENCE, and this is the same trap as the count below: a receipt written
        // before the producer carried the parent's state says nothing about why, and reading its silence as
        // a failure would relabel every archived run's skips. Silence leaves the line as it was.
        //
        // AND `incomplete` IS NOT EVIDENCE OF A CROWD ON ITS OWN: the executor writes a provider error as an
        // `incomplete` band with `error: true` beside it, and the producer now carries that flag with the skip.
        const parent = skippedByQid.get(e.qid);
        if (parent && (parent.error || (parent.state && parent.state !== "incomplete"))) a.skipped_after_failure++;
        continue;
      }
      if (outstandingSet.has(e.qid)) { a.outstanding++; continue; }
      if (missingSet.has(e.qid)) { a.missing.push(e.qid); continue; }
      if (deferredByQid.has(e.qid)) {
        a.deferred.push(e.qid);
        // A NON-LATIN FORM IS ONLY A SCRIPT REASON WHEN THE SCRIPT IS THE REASON. This counted on the
        // entry's shape alone, so a script form the register FAILED on was described to the client as a
        // script form left unsearched — blaming the alphabet for the register's failure. The reason is in
        // the same map this branch already consults, and a provider error does reach this bucket: the
        // executor stamps `deferred: true` beside `error: true` when a call stalls, and that reason opens
        // "provider error".
        //
        // THE TEST IS THE ONE THIS TREE ALREADY MAINTAINS, and it is positive: `isCapabilityGapReason`
        // names the producers' own strings, the script refusal among them. A hand-rolled list of FAILURE
        // words was written here first and it was wrong in a way that reads as right — the script
        // refusal's own text says the characters "would return 0 with no error", and a substring match
        // found "error" inside that negation, so every honest script deferral was reclassified as a
        // failure. The private control caught it; nothing public could.
        //
        // Positive evidence, then, for the same reason the clean negative needs it: the script claim says
        // WHY a search did not happen, and it may only be made where the run recorded that reason. Both
        // strings the script refusal can produce carry the marker this test reads — the executor prefixes
        // them — and one matches by phrase as well, so an archived run keeps its line.
        if (entryIsNonLatinScript(e) && isCapabilityGapReason(deferredByQid.get(e.qid))) a.deferred_script++;
        continue;
      }
      if (stateByQid.has(e.qid)) {
        a.dispatched_qids.push(e.qid);
        const s = stateByQid.get(e.qid);
        if (s === "enumerated") a.enumerated++;
        else if (s === "incomplete") {
          a.incomplete++;
          // A LISTING THAT OVERFLOWED RETURNED MORE THAN IT COULD LIST. One that came back with ZERO
          // returned nothing — the register could not match what was asked, so the search found nothing
          // rather than too much. Only a MEASURED zero demotes it: a null is a count that could not be
          // taken, which is not evidence either way, and reading absence as evidence is the defect this
          // whole file keeps meeting.
          // An owner sweep the executor deferred is the same fact reached another way: the register could not
          // resolve the name, so the search found nothing to list, and there is no count to measure.
          if (hitsByQid.get(e.qid) === 0 || deferredExecutedSet.has(e.qid)) a.incomplete_found_nothing++;
        }
      } else {
        // a plan entry in NO execution bucket is UNACCOUNTED — the fail-closed reading is "missing"
        // (joinPlanToBands puts block-less qids there; a torn receipt must not upgrade a class to
        // "searched" on absence of evidence).
        a.missing.push(e.qid);
      }
    }
    const open_reasons = [
      ...a.deferred.map((qid) => `${qid}: ${deferredByQid.get(qid)}`.trim().replace(/:\s*$/, ": capability gap")),
      ...a.count_deferred.map((qid) => `${qid}: ${deferredByQid.get(qid)}`.trim().replace(/:\s*$/, ": capability gap")),
      ...gapRows.filter((r) => rowClasses(r).includes(c))
        .map((r) => `${r.axis}: ${r.status}${r.reason ? ` — ${String(r.reason).slice(0, 200)}` : ""}`),
    ];
    per_class[c] = {
      // `total` stays every planned slice (counts included) — the sidecar's planned-work denominator.
      // The searched-denominator the coverage line renders is total − count_slices (classClause).
      total: a.entries,
      dispatched_qids: a.dispatched_qids,
      enumerated: a.enumerated,
      incomplete: a.incomplete,
      deferred: a.deferred.length,
      deferred_script_forms: a.deferred_script,
      missing: a.missing.length,
      skipped: a.skipped,
      skipped_after_failure: a.skipped_after_failure,
      incomplete_found_nothing: a.incomplete_found_nothing,
      ...(a.outstanding ? { outstanding: a.outstanding } : {}),
      count_slices: a.count_slices,
      counts_taken: a.counts_taken,
      state: classState(a),
      open_reasons,
      ...(a.withheld ? { withheld: a.withheld } : {}),
      ...(a.asked_elsewhere ? { asked_elsewhere: a.asked_elsewhere } : {}),
    };
  }

  const searched_jurisdictions = Array.isArray(plan?.regions) ? plan.regions.map(String) : [];
  const scope_basis = plan?.scope_basis === "worldwide" ? "worldwide" : null;
  const register_service = registerServiceOf(plan);
  // A worldwide order's reach, against the markets the order is for (register-reach.mjs). Null for a named list, and for
  // a service that declares no office list, which keep the lines they had.
  const register_reach = scope_basis === "worldwide" ? registerReach(plan?.provider, markets) : null;

  const classes_line = instructedClasses.length ? instructedClasses.join(", ") : null;
  const coverage_line = instructedClasses.length && entries.length
    ? buildCoverageLine(instructedClasses, per_class, { searched_jurisdictions, scope_basis, instructedScope, register_service, register_reach })
    : null;

  return {
    instructed: {
      marks: instructedScope?.marks ?? null,
      classes: instructedClasses,
      jurisdictions: instructedScope?.jurisdictions ?? null,
    },
    per_class,
    searched_jurisdictions,
    ...(scope_basis ? { scope_basis } : {}),
    ...(register_reach ? { register_reach } : {}),
    classes_line,
    coverage_line,
  };
}

// The single-line register-coverage disclosure the front-matter carries (coverage_line:). Facts that
// state what was bought, never doubt about what was delivered — per user decision 2 these disclosure
// rows are NOT caveats. Deterministic; numeric class order; jurisdictions tail capped for readability.
//
// Plain language, spec B4 (2026-07-30): the line carries the PROPORTION the join already computed —
// "Class 5: 76 of 99 slices fully searched — the remaining 23 are non-Latin script forms" — instead
// of one worst-state-wins word per class. THE CONSTRAINT HOLDS: more accurate, never less alarming.
// "Searched" with no qualifier is claimable ONLY when every planned ENUMERATE slice fully enumerated
// (stricter than before: a class that also carried skipped/unjoined slices used to read bare
// "searched"); every other planned class states how many of its slices completed and, in one clause,
// what the remainder is. Crowd-context count descriptors ride their own per-class trailing clause
// (classClause — audit 2 (d)), never the searched denominator. An untouched class (nothing planned,
// or every slice guard-skipped) keeps fail-closed "not searched" wording. Engine and vendor
// vocabulary stay in the sidecar: no "enumerated", "dispatched", "deferred", "provider" or "gap" on
// the line a reader sees.
// — THE SAME SENTENCE FOUR TIMES IS NOT FOUR FACTS. A delivered cover note carried the identical
// 20-word clause once per class, because the numbers behind them were identical per class. Classes whose
// clause is word-for-word the same are stated ONCE, over the classes they are about. Nothing is pooled
// and no number moves: the grouping is on the rendered text, so two classes only share a line when the
// line they would each have printed is already the same string.
function buildCoverageLine(classes, per_class, { searched_jurisdictions = [], scope_basis = null, instructedScope = null, register_service = null, register_reach = null } = {}) {
  const sorted = [...classes].sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
  const byBody = new Map();
  for (const c of sorted) {
    const body = classClause(c, per_class[c]).replace(/^Class [^:]*: /, "");
    if (byBody.has(body)) byBody.get(body).push(c);
    else byBody.set(body, [c]);
  }
  // Map preserves insertion order, so the groups come out in the numeric order of their FIRST class and
  // the class list inside each group is numeric. Non-adjacent duplicates group too — 5, 9, 32 with
  // bodies A, B, A renders "Classes 5 and 32: A; Class 9: B", not A twice.
  const groups = [...byBody.entries()].map(([body, classes]) => ({ body, classes }));
  const head = (cs) => (cs.length === 1 ? `Class ${cs[0]}` : `Classes ${joinAnd(cs.map(String))}`);
  return `${groups.map((g) => `${head(g.classes)}: ${g.body}`).join("; ")}${jurisdictionTail({ searched_jurisdictions, scope_basis, instructedScope, register_service, register_reach })}`;
}

/**
 * Whether a coverage line says every class was searched and no market was left uncovered: the one line the delivery
 * email does not list under "Left open". Read from the forms this file writes (classClause, jurisdictionTail), beside
 * them, so the two cannot drift apart unseen. An empty line is not complete. PURE.
 */
export function coverageLineComplete(line) {
  const text = String(line ?? "").trim();
  if (!text) return false;
  const at = text.indexOf(" · registers: ");
  const classes = at < 0 ? text : text.slice(0, at);
  const tail = at < 0 ? "" : text.slice(at);
  const searched = /^Class(?:es)? [^:]+: searched(?: · \d+ oversized result (?:set was|sets were) counted rather than listed)?$/;
  return classes.split("; ").every((g) => searched.test(g)) && !/ not covered$/.test(tail);
}

// One plain-language clause per class, routed on the COUNTS (state-agnostic), not on the state label.
// Crowd-context count descriptors (audit 2 (d)) leave the fully-searched denominator — they are
// 'incomplete' by construction, so pooling them made bare "searched" unreachable and mis-narrated a
// small-total probe as "returned more records than could be listed in full". They get their own
// honest trailing clause instead: taken in full ("N crowd-context counts taken") or short ("N of M…")
// — more accurate, never quieter: every planned count is still on the line.
function classClause(c, pc) {
  const countSlices = pc?.count_slices ?? 0;
  const countsTaken = pc?.counts_taken ?? 0;
  // — "crowd-context counts" is engine vocabulary. What it means to the reader is a result set too
  // large to list, which was sized instead. Same fact, same numbers, said in the reader's words.
  const countsTail = countSlices
    ? ` · ${countsTaken === countSlices
      ? `${countSlices} oversized result ${countSlices === 1 ? "set was" : "sets were"} counted rather than listed`
      : `${countsTaken} of ${countSlices} oversized result sets were counted rather than listed`}`
    : "";
  const total = Math.max(0, (pc?.total ?? 0) - countSlices);
  const done = pc?.enumerated ?? 0;
  // Untouched — the register plan never aimed at this class. Fail-closed, as before.
  if (!pc || (!total && !countSlices)) return `Class ${c}: not searched on the registers`;
  // Counts only — a class the plan sized but never searched record-by-record: never a searched claim.
  if (!total) return `Class ${c}: not searched on the registers${countsTail}`;
  // Complete — every planned enumerate slice fully enumerated. The only shape that may read as a bare claim.
  if (done === total) return `Class ${c}: searched${countsTail}`;
  // Untouched — planned, but every slice was guard-skipped: nothing was ever dispatched (PR-11).
  // Same claim, same correction: this says every search was held back by a crowd, which is false when the
  // broader search failed. A class where any skip followed a failure reads as searches that could not be
  // made, in the words the remainder buckets use.
  if (!done && (pc.skipped ?? 0) === total) {
    return (pc.skipped_after_failure ?? 0) > 0
      ? `Class ${c}: not searched — every planned search could not be searched${countsTail}`
      : `Class ${c}: not searched — every planned search was skipped after a broader search came back crowded${countsTail}`;
  }
  // Partial — the proportion plus the one-line reason for the remainder, worst bucket first.
  const remaining = Math.max(0, total - done);
  const buckets = remainderBuckets(pc, remaining);
  const reason = buckets.length === 1
    ? `the remaining ${buckets[0]}`
    : `of the remaining ${remaining}, ${joinAnd(buckets)}`;
  return `Class ${c}: ${done} of ${total} searches completed — ${reason}${countsTail}`;
}

// Counted plain-language fragments for the not-fully-searched remainder of a class, fail-closed rank
// first (never-ran outranks could-not-run outranks ran-but-crowded). Arithmetic identity with the
// join, over the ENUMERATE slices (count descriptors carry their own clause): unfinished + deferred +
// skipped + incomplete === remaining; a shape the join never produces still degrades to "did not
// complete", never to silence. "Returned more records than could be listed in full" is now true by
// construction — only an enumerate slice that genuinely overflowed its listing can reach it.
function remainderBuckets(pc, remaining) {
  const dispatched = Array.isArray(pc.dispatched_qids) ? pc.dispatched_qids.length : 0;
  const unfinished = Math.max(0, dispatched - (pc.enumerated ?? 0) - (pc.incomplete ?? 0)) + (pc.missing ?? 0);
  const script = Math.min(pc.deferred ?? 0, pc.deferred_script_forms ?? 0);
  const deferredOther = Math.max(0, (pc.deferred ?? 0) - script);
  // THE THREE SPLITS, each folded into the bucket that already carries the honest words. Nothing new is
  // written: "could not be searched" is the phrase this function has always used for a search that could
  // not be made, and it now also carries the script forms that failed, the skips that followed a failure
  // rather than a crowd, and the listings that came back with nothing rather than with too much.
  const skippedAfterCrowd = Math.max(0, (pc.skipped ?? 0) - (pc.skipped_after_failure ?? 0));
  const overflowed = Math.max(0, (pc.incomplete ?? 0) - (pc.incomplete_found_nothing ?? 0));
  const couldNotBeSearched = deferredOther + (pc.skipped_after_failure ?? 0) + (pc.incomplete_found_nothing ?? 0) + (pc.outstanding ?? 0);
  const parts = [];
  if (unfinished) parts.push(`${unfinished} did not complete`);
  if (couldNotBeSearched) parts.push(`${couldNotBeSearched} could not be searched`);
  if (script) parts.push(script === 1 ? "1 is a non-Latin script form" : `${script} are non-Latin script forms`);
  if (skippedAfterCrowd) parts.push(`${skippedAfterCrowd} ${skippedAfterCrowd === 1 ? "was" : "were"} skipped after a broader search came back crowded`);
  if (overflowed) parts.push(`${overflowed} returned more records than could be listed in full`);
  if (!parts.length && remaining) parts.push(`${remaining} did not complete`);
  return parts;
}

const joinAnd = (parts) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

// §L jurisdiction ruling (Reviewer, 2026-07-30): a specific list OR worldwide, NEVER both — "worldwide +
// EU US CH WO doesn't make sense". A worldwide-scoped plan (scope_basis, or a worldwide token riding
// an instructed list) collapses the tail to the one word; only a genuinely named list is listed.
const WORLDWIDE_TOKEN_RE = /^(worldwide|world|ww|global)$/i;

// WORLDWIDE NAMES THE SERVICE THAT SEARCHED IT (owner, 2026-09-18). "Worldwide" is eleven registers on one
// installation and 186 on another, and a reader can only tell which by being told the service. The name is
// the provider's own label from its capabilities contract — the same name the order form shows — read off
// the provider the frozen plan records. A plan that records none, or one this build does not know, keeps
// the bare word: a guessed name would be worse than none.
// AND NOW ITS REACH (owner, 2026-11-18, replacing "never a list of offices, never a count"): where the service
// declares its office list, the line states how many offices it searched and names the order's markets outside them,
// "registers: Signa, 15 offices; <the markets, by name> not covered", and ends after the count when none is.
// THE ARTICLE, IN THIS LINE ONLY (owner, 2026-11-18). The shared country names carry none, so the approved line
// "Japan, the Philippines, Indonesia and Vietnam not covered" printed "Philippines". A name that takes "the" in English
// gets it here: a union or kingdom of states, a group of islands, a republic or territory named as one, and the plural
// names. The test is on the name, not the code, so a name the shared table changes still reads right. Rows and
// other surfaces keep the bare name.
const TAKES_THE = /^(United |(Philippines|Bahamas|Gambia|Maldives|Comoros|Seychelles|European Union|Isle of Man)$)|(Islands|Republic|Netherlands|Territories|Territory)$/;
const withArticle = (name) => (TAKES_THE.test(name) ? `the ${name}` : name);

function registerServiceOf(plan) {
  if (!plan?.provider) return null;
  try { return capabilitiesFor(plan.provider).label ?? null; } catch { return null; }
}

function jurisdictionTail({ searched_jurisdictions = [], scope_basis = null, instructedScope = null, register_service = null, register_reach = null } = {}) {
  const list = (searched_jurisdictions.length
    ? searched_jurisdictions
    : (Array.isArray(instructedScope?.jurisdictions) ? instructedScope.jurisdictions : [])).map((j) => String(j).trim()).filter((j) => j);
  if (scope_basis === "worldwide" || list.some((j) => WORLDWIDE_TOKEN_RE.test(j))) {
    if (register_reach) {
      const outside = register_reach.uncovered.map((c) => withArticle(regionName(c)));
      return ` · registers: ${register_reach.service}, ${register_reach.offices} office${register_reach.offices === 1 ? "" : "s"}${outside.length ? `; ${joinAnd(outside)} not covered` : ""}`;
    }
    return ` · registers: worldwide${register_service ? ` (${register_service})` : ""}`;
  }
  if (!list.length) return "";
  // 2–3-letter office codes display uppercase ("us" reads as a pronoun, "US" as a jurisdiction);
  // longer names pass through untouched.
  const named = list.map((j) => (/^[a-z]{2,3}$/i.test(j) ? j.toUpperCase() : j));
  const shown = named.slice(0, 12);
  return ` · registers: ${shown.join(", ")}${named.length > shown.length ? ` +${named.length - shown.length} more` : ""}`;
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// ── WS2 (B5) — THE default register executor, as a provider-agnostic kernel ─────────────────
//
// Lifted from providers/corsearch/src/core.js. execute_plan runs the frozen register plan's entries for
// ONE axis and writes the named band ITSELF (the grid_spec_path move): the band JSON never round-trips
// the model's bounded turn output, and the qid stamping cannot be mis-typed — the transcription defect
// class dies at the source. Two-pass: guard-free entries first, then `when`-guarded entries only if their
// parent block enumerated ( crowd bound, enforced at execution as well as at compile). Called by every
// plan-mode register unit via the driver engine's MCP bridge (ONE call per axis, stages.mjs); gateway chat
// agents deliberately don't carry it — no run-dir plan artifacts to execute.
//
// LOAD-BEARING and preserved EXACTLY: the MERGE semantics (preserve un-owned blocks and no-qid judgment
// blocks, replace owned qids, drop stale skipped-fringe blocks, temp+rename write), the error:true stamp
// (a provider error is never confusable with a sanctioned crowd), and the one in-tool retry per call.

import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { nativeScriptIndexGap } from "./script-form.mjs"; import { floorOf, moreThan } from "../../shared/register-floor.mjs";
import { entryTermIssues, goodsTermsList } from "./term-shape.mjs";
import { awaitsReadingTurn, releasedFamiliesFile } from "./plan-guards.mjs";
import { FOLLOW_UP_SEARCH_LIMIT, runDriverDirOf, followUpRoom, followUpClass, identicalMarkTerms, recordFollowUpSearch, recordOutstanding } from "./follow-up-searches.mjs";
import { bandWithSlicesOut, slicesTakenOutByAxis } from "../../shared/slices-taken-out.mjs";
import { pathInRun } from "../../shared/inside-run.mjs";   // a plan or a band path is served only inside this run
import { pastSendUntil } from "./send-until.mjs";   // a call past its time to stop sending sends no new question   // a band read as answers, with the slices a check could not prove ran taken out

/** How soon after an answer lands it is written to the band, while the call goes on (see `keepAnswers` below). */
export const KEEP_ANSWERS_AFTER_MS = 2000;
import { faultText, guardToolCall } from "./transport-guard.mjs";
import { clipProviderText } from "./provider-text.mjs";   // — keep the discriminator
import { isGatewayStall, isGatewayTimeout, isUnresolvedCount } from "./enumerate.mjs";   // a question that timed out on both halves of its regions; and the one definition of a count the reading step must still decide

// plan predicate → provider query params. "wildcard" patterns compile to the provider's anchored
// modes (trailing * → starts_with, leading * → ends_with); there is deliberately NO `contains`
// mode — a contains-style slice is the provider default (the compiler never emits `contains`).
export function planPredicateParams(entry) {
  const pred = String(entry?.predicate ?? "default");
  if (pred === "exact") return { match_mode: "exact" };
  if (pred === "phonetic") return { match_mode: "phonetic" };
  if (pred === "wildcard") {
    const t = String(entry?.term ?? "");
    if (t.endsWith("*") && !t.startsWith("*")) return { match_mode: "starts_with", __term: t.slice(0, -1) };
    if (t.startsWith("*") && !t.endsWith("*")) return { match_mode: "ends_with", __term: t.slice(1) };
    return {};   // both/neither anchored — provider default over the raw pattern
  }
  // owner sweep (copper-lattice cross-check): the entry's term is an OWNER name, not a mark — the
  // query carries {owner} instead of a name clause. Doctrine 2: a provider whose owner field is
  // missing must FAIL LOUD and defer this row — never search an owner name as mark text.
  if (pred === "owner") return { __owner: true };
  return {};
}

// ── THE CAPABILITY-GAP MARKER — the deferral lane the doctrine promised and the code did not have ──
//
// Review finding 10 caught the deeper half of the jurisdiction defect: the comments here and in
// gather-config.mjs promise that a capability the active provider lacks "becomes a deferred coverage
// row", but there was no such lane. An `unsupported` slice produced an error:true block → joinPlanToBands
// counted it MISSING → the fan-in gate threw StageFailure. So the doctrine-2 path (fail loud, defer the
// row) was in fact a RUN-KILLER, and every repair rung re-ran the identical deterministic refusal.
//
// The missing distinction is TRANSIENT vs DETERMINISTIC:
//   * a 502, a rate-limit window, a torn response — retrying is exactly right, and a clean must never
//     ship over it. That stays `error:true` → MISSING → the repair ladder → an honest StageFailure.
//   * a capability the provider genuinely does not have (a predicate with no mapping, an office outside
//     its vocabulary, a term its query language cannot express) — retrying is pointless and the answer
//     will never change. This is a GAP TO DISCLOSE. It must never be a clean negative, and it must never
//     be an executed slice, but it must also not kill a run that can still be delivered with the gap on
//     its face.
// Blocks in the second class carry `deferred: true` alongside `error: true` (the error stamp is KEPT so
// no existing consumer starts reading them as sanctioned crowds). joinPlanToBands routes them to its own
// `deferred` bucket; the coverage skeleton gives the axis its own `deferred` state, which the
// confirmed-clean gate treats exactly as strictly as `unexecuted`.
//
// Providers signal the deterministic class by prefixing their failure reason with this marker — used for
// CLIENT-SIDE REFUSALS ONLY (the request was never sent, so there is nothing a retry could change).
export const CAPABILITY_GAP_MARKER = "capability-gap:";
export const isCapabilityGap = (reason) => String(reason ?? "").includes(CAPABILITY_GAP_MARKER);

// ── A SEARCH THE CLIENT REFUSED BEFORE SENDING IS NOT A PROVIDER ERROR ────────────────────────────────
//
// The marker above is not proof that nothing was sent: a provider also stamps it on a query the register
// itself refused as written, which will be refused the same way again. So a provider that refuses a
// request before sending it says so as well, with this token after the marker, and the executor writes
// the slice's reason as `refused before sending: capability-gap: <the client's words>`. Before, it framed
// those words as a provider error after an in-tool retry, though no request had been sent and the retry
// sent none either. The marker stays in the reason, so every reader that classifies a deferral reads it
// as before, and the block keeps `error` and `deferred`.
export const REFUSED_BEFORE_SENDING = "refused before sending:";
/** The block reason for a refusal made before sending, or null when `text` carries no such refusal. PURE. */
export function refusedBeforeSendingReason(text, limit = 240) {
  const s = String(text ?? "");
  const at = s.indexOf(REFUSED_BEFORE_SENDING);
  if (at < 0 || !isCapabilityGap(s)) return null;
  return `${REFUSED_BEFORE_SENDING} ${CAPABILITY_GAP_MARKER} ${clipProviderText(s.slice(at + REFUSED_BEFORE_SENDING.length).trim(), limit)}`;
}

// ── A ZERO-HIT BARE-OWNER COUNT IS UNVERIFIED, NEVER THE NUMBER ZERO ──────────────────────────────
//
// A `predicate:"owner"` count descriptor asks one question — how large is this owner's portfolio in
// scope — and the answer is read as a fact about the owner: the size of a filer's estate is evidence
// of enforcement appetite, and a small one reads as a small threat. A ZERO is the most consequential
// answer the question has, because a named incumbent with no filings at all is a competitor the matter
// can stop worrying about.
//
// It is also the answer most easily manufactured by asking the wrong question. An owner field is not a
// register-wide free-text index: it matches the applicant NAME STRING the office recorded, and the
// manifest names an owner the way the world writes it, not the way the register spells it. Where the
// two disagree the query is well-formed, the provider answers HTTP 200, and the count is 0 — the same
// false-clean shape as a term an index cannot hold, with nothing anywhere saying so.
//
// A provider that can resolve a loose company name to the register's OWN applicant styling can tell
// these apart, and it is the only thing that can. So the discrimination hangs off the resolution the
// provider reports, not off a vendor name and not off the number:
//
//   * the vocabulary produced styling that backed this sweep  → the zero was asked properly. A real,
//     counted zero, and it stays a counted zero.
//   * the vocabulary produced nothing, or produced only names this provider's query language cannot
//     express so that none of them reached the wire, or the sweep degraded back to the caller's raw
//     term  → the register's own spelling of this owner was never asked. The zero is UNVERIFIED.
//
// A provider with no owner-resolution surface at all reports no note, and this predicate is not
// consulted — its blocks are byte-identical to before. That leaves the same question open there, and
// it is open ON PURPOSE rather than answered by guessing: with no resolution surface there is no
// evidence either way, and inventing an unverified stamp for every bare-owner zero on such a provider
// would defer coverage the run may well have.

const lc = (v) => String(v ?? "").trim().toLowerCase();

/**
 * Did the provider's OWN owner vocabulary stand behind this sweep? PURE.
 *
 * @param res  the provider's owner-resolution note ({raw_terms, resolved[], swept[],
 *             unsearchable_resolved?, degraded_to_unresolved_sweep?}), or null/undefined.
 * @returns true when register-side applicant styling backed the query — either because a resolved name
 *          was added to the sweep, or because the caller's own term already WAS the styling the
 *          register holds (resolution dedupes an exact match, so the swept list does not grow and the
 *          absence of growth is not evidence of failure). false when nothing register-side backed it.
 */
/**
 * Whether an answer to an entry falls under the owner floor (item 32): an owner-scoped entry, an enumerated answer with no
 * record, and a resolution attempt the provider reported that produced no register-side styling. PURE.
 */
export function ownerFloorHolds(e, parsed) {
  const ownerEntry = Boolean(e?.predicate === "owner" || e?.owner || (Array.isArray(e?.owners) && e.owners.length));
  const emptyEnumerate = parsed?.state === "enumerated"
    && !(Array.isArray(parsed.records) ? parsed.records.length : (parsed.total_hits ?? 0));
  return ownerEntry && emptyEnumerate && parsed.owner_resolution != null && !ownerNameResolved(parsed.owner_resolution);
}

export function ownerNameResolved(res) {
  if (!res || typeof res !== "object") return false;
  // The documented additive-invariant fallback: the expanded stack was rejected on the wire and the
  // sweep re-ran on the caller's raw term alone. Named on the note precisely so this is visible.
  if (res.degraded_to_unresolved_sweep === true) return false;
  const resolved = Array.isArray(res.resolved) ? res.resolved : [];
  if (!resolved.length) return false;
  const raw = new Set((Array.isArray(res.raw_terms) ? res.raw_terms : []).map(lc));
  const addedToTheSweep = (Array.isArray(res.swept) ? res.swept : []).some((t) => !raw.has(lc(t)));
  const callerTermIsTheStyling = resolved.some((c) => raw.has(lc(c?.applicant_name)));
  return addedToTheSweep || callerTermIsTheStyling;
}

/**
 * The descriptor for a bare-owner count that came back 0 over an owner this provider's owner
 * vocabulary did not recognise. Kept under the 400-char reason cap that several consumers slice at;
 * the `covered_by` qids ride the block's own key as well, so the pointer survives any truncation.
 * PURE.
 */
/**
 * The descriptor for an ENUMERATE that came back with NO RECORDS over an owner this provider's own owner
 * vocabulary did not recognise (item 32, part 1).
 *
 * This is the worse half of the pair the count arm already guards, and it stayed open when closed
 * that one. `enumerated` is the ONE state the owner screen lets a negative rest on: a zero-record
 * `enumerated` block reads as "we looked at this competitor's portfolio and there is nothing there",
 * about a NAMED company, in a lawyer-facing report. If the applicant styling was never resolved, the
 * search that produced that zero was an implicit token-AND over a name the register may simply not spell
 * that way — so the honest answer is a declared gap, and a declared gap is the floor: when a name cannot
 * be resolved the answer is never a clean negative. PURE.
 */
export const unresolvedOwnerEnumerateReason = (term, coveredBy) =>
  `owner sweep returned NO RECORDS — UNVERIFIED, never a clean negative about this owner`
  + (coveredBy?.length
    ? ` (coverage is ${coveredBy[0]}${coveredBy.length > 1 ? ` +${coveredBy.length - 1} more` : ""})`
    : "")
  + `: this provider's owner vocabulary never produced a register applicant styling for ${JSON.stringify(String(term ?? "").slice(0, 80))}, `
  + `and APPLICANT_NAME EQUALS is an implicit token-AND — one token the register does not hold and the whole `
  + `conjunction is empty. An empty conjunction is not an empty portfolio. Disclosed as a coverage gap.`;

export const unresolvedOwnerCountReason = (term, coveredBy) =>
  `bare-owner portfolio count — UNVERIFIED, never the number zero`
  // the pointer sits EARLY, not in the tail: a reader who is told the number is untrustworthy has to be
  // told in the same breath where this owner IS covered, and a 400-char slice downstream must not be
  // able to take that half away. (The qids ride the block's own `covered_by` key as well.)
  + (coveredBy?.length
    ? ` (coverage is ${coveredBy[0]}${coveredBy.length > 1 ? ` +${coveredBy.length - 1} more` : ""})`
    : "")
  + `: this provider's owner vocabulary returned no applicant styling for `
  + `${JSON.stringify(String(term ?? "").slice(0, 40))}, so only the name as written was swept and it answered 0. `
  + `That is indistinguishable from an owner filing under a styling this query never named — not a `
  + `portfolio size, not a clean negative.`;

/**
 * The bare-owner portfolio descriptor's reason —.
 *
 * EXPORTED so the producer and its arm read ONE string. The previous version lived inline here and a
 * TRUNCATED copy lived in a test fixture; the arm asserted the copy, the product kept the original, and
 * the divergence went unnoticed until it was measured against real runs. A reason a test builds for
 * itself cannot see the reason the product writes.
 *
 * WHAT IT NO LONGER CLAIMS. It used to say "this owner is answered record-by-record by the owner×term
 * slice(s) …". `covered_by` is stamped at PLAN COMPILE time and names the slices that were DICTATED for
 * this owner — it says nothing about whether they enumerated. Measured across a delivered round, it was
 * true for a minority of owners and false for the rest, and the hits it covered were the largest single
 * class in the artifact. The descriptor was asserting coverage it is not in a position to observe.
 *
 * The pointer is the part worth keeping, so it stays and the CLAIM around it goes: these are where the
 * records were sought, and their own state is what says whether they were found. PURE.
 */
export const ownerPortfolioDescriptorReason = (coveredBy) => (coveredBy?.length
  ? `count-only owner-portfolio descriptor (plan-dictated) — CROWD CONTEXT, never coverage. This owner's `
    + `records are SOUGHT record-by-record by the owner×term slice(s) ${coveredBy.join(", ")}; whether those `
    + `slices landed is THEIR state to read, not this descriptor's to assert — a dictated slice can itself `
    + `come back a crowd, deferred or errored. Size the crowd here; read the records, and their state, `
    + `there. "Portfolio too large, noted" is not a finding.`
  : "count-only crowd descriptor (plan-dictated)");

/**
 * THE MARK TEXT A BUILT QUERY WILL ACTUALLY CARRY — the input to the script-form guard below.
 *
 * `name`/`names` is the kernel's own shape and what both live providers' builders emit, and reading the
 * BUILT query (rather than the entry) is what lets a romanisation-index provider rescue a native-script
 * slice by substituting `romanizedTerms` before the guard ever sees it.
 *
 * But a builder is free to spell mark text some other way entirely — signa's request is a single
 * `query` string — and a query with no recognised mark field would present the guard with NOTHING to
 * check and sail straight through. That is fail-OPEN, and it would land on precisely the provider whose
 * script declaration is an undeclared `null`. So with no recognised field the guard falls back to the
 * ENTRY's own terms: the question that was asked, however a builder chose to spell it.
 *
 * `owner` slices are exempt, exactly as term-shape.mjs exempts them: owner names ride their own field
 * and their own rules, and a non-Latin owner name is a different question from a non-Latin mark.
 */
export function queryMarkTerms(e, query) {
  if (String(e?.predicate ?? "default") === "owner") return [];
  if (Array.isArray(query?.names)) return query.names;
  if (query?.name != null) return [query.name];
  return Array.isArray(e?.terms) ? e.terms : e?.term != null ? [e.term] : [];
}

// The goods words ride after the class tag (close-verify reads that tag): a goods-narrowed question shares
// predicate, term and classes with the identical one, and without them the two read as the same question.
export const describePlanEntry = (e) =>
  `${e.predicate} ${e.terms ? e.terms.join(" OR ") : e.term}`
  + `${typeof e.owner === "string" && e.owner.trim() && String(e.predicate ?? "") !== "owner" ? ` owner:${e.owner.trim()}` : ""}`
  + ` [cl ${(e.nice_classes ?? []).join(",")}]`
  + `${goodsTermsList(e).length ? ` goods:${goodsTermsList(e).join(" OR ")}` : ""}`;

// Compile one plan entry + its predicate params into the provider's query params (corsearch shapes by
// default: names/name/owners/owner + nice_classes + regions).
//
// F1 (owner-as-scope-field): a mark-text entry may ALSO carry `owner` — the owner×term INTERSECTION
// slice (the watchlist-coverage answer: the owner's filings, already narrowed to the dangerous term
// band). It rides the query as an additional owner filter next to the name clause; both live providers
// AND-compose them natively (corsearch: space-joined clauses; clarivate: AND-ed searchFields — where
// the owner-resolution machinery then applies to the owner value exactly as on a bare owner
// sweep, expansion and degrade-to-unresolved included). A provider that cannot intersect them declares
// `ownerTermIntersection` false and the entry is refused BEFORE the query is built (runEntry below) —
// never silently widened into an owner-less sweep.
export function defaultBuildEntryQuery(e, pp) {
  const { __term, __owner, ...modeParams } = pp;
  return {
    ...(__owner ? (e.terms ? { owners: e.terms } : { owner: e.term })
                : (e.terms ? { names: e.terms } : { name: __term ?? e.term })),
    // A non-Latin entry's Latin-script equivalent, when the minting lane knows one. Carried for the
    // provider to USE OR IGNORE: corsearch has a real native-script index and ignores it; clarivate
    // indexes non-Latin marks by their transliteration ONLY and substitutes it (see its
    // buildEntryQuery). Never a filter and never a narrowing — an absent field changes nothing.
    ...(Array.isArray(e.romanizedTerms) && e.romanizedTerms.length && !__owner
      ? { romanized_names: e.romanizedTerms } : {}),
    // F1 owner×term intersection: a mark-text entry carrying `owner` rides it as an additional
    // owner filter beside the name clause (see the doc block above defaultBuildEntryQuery).
    ...(!__owner && typeof e.owner === "string" && e.owner.trim() ? { owner: e.owner.trim() } : {}),
    // The goods-and-services narrowing, carried the same way and for the same reason as `owner`: an
    // extra FIELD on the same request, never a second query. A provider that cannot send it declares
    // `goodsTextSearch` false and the entry is refused before the query is built (goodsTextGap), so
    // this line never reaches a connector that would quietly drop the clause and run the wide sweep.
    ...(goodsTermsList(e).length ? { goods_text: goodsTermsList(e) } : {}),
    // …and the DISTANCES those words stood at. The compiler stripped the register's operator words
    // once and stored what will be asked, so a term arrives here with nothing left to strip: without
    // the gaps a connector would join "controllers peripherals" as a plain adjacency, which is the
    // query that matches nothing. The plan states the distances; this carries them.
    ...(Array.isArray(e?.goods_text_gaps) && e.goods_text_gaps.length ? { goods_text_gaps: e.goods_text_gaps } : {}),
    ...modeParams,
    nice_classes: (e.nice_classes ?? []).map(Number).filter(Number.isFinite),
    ...(Array.isArray(e.regions) && e.regions.length ? { regions: e.regions } : {}),
  };
}

/**
 * The buildEntryQuery for a provider whose regions[] is MANDATORY (capabilities.regionsRequired).
 *
 * Review finding 7/14: several lanes mint plan entries with `regions: []` — the cross-run recall
 * probes and the common-law→register cross-check (pipeline.mjs), frame-diff remedies
 * (frame-diff-model.mjs), and model-proposed supplementals (engine/mcp/supplemental.mjs). That shape is
 * harmless on corsearch (no region clause = a worldwide sweep) and so it is the natural habit; on a
 * provider that hard-throws without regions it made every one of those lanes fail 100% of the time,
 * MISLABELLED as a provider/tool-absence coverage row ("provider error …" matches coverage-ledger's
 * TOOL_ABSENCE_RE) when in fact we simply never built the query.
 *
 * The fix is not to invent scope: it is to apply the scope the FROZEN PLAN already carries. plan.regions
 * IS the matter's territorial scope, translated into this provider's office vocabulary at compile time,
 * and an entry that declares none is asking for "the matter's territories", not "the world". Backfilling
 * from it is therefore narrower-or-equal to nothing and exactly what was asked. If the plan ALSO carries
 * no regions there is nothing honest to fall back to and the provider still fails loud — the entry never
 * silently becomes a differently-scoped search.
 */
export function makeRegionRequiredBuildEntryQuery(inner = defaultBuildEntryQuery) {
  return function buildEntryQuery(e, pp, plan) {
    return withPlanRegions(inner(e, pp, plan), plan);
  };
}

/**
 * A query that names no regions takes the plan's: the matter's territories in this provider's own
 * vocabulary, the list every compiled entry already carries. A query that names regions keeps them, and
 * a plan with none (a worldwide order on a register that needs no office) leaves the query as it is. PURE.
 */
export function withPlanRegions(q, plan) {
  if (Array.isArray(q?.regions) && q.regions.length) return q;
  const planRegions = (Array.isArray(plan?.regions) ? plan.regions : []).map((r) => String(r).trim()).filter(Boolean);
  return planRegions.length ? { ...q, regions: planRegions } : q;
}

/**
 * Build the execute-plan primitive for one provider.
 *
 * @param deps.search    (auth, params, tctx) => toolResult  — used for expected_kind:"count" descriptors.
 * @param deps.enumerate (auth, params, tctx) => toolResult  — the kernel enumerate for this provider.
 * @param deps.predicateParams / deps.buildEntryQuery / deps.describeEntry — shape adapters.
 * @param deps.countParams — params merged for a count-only descriptor probe (corsearch: { limit: 1 }).
 */
/**
 * The per-office counts a count answer carried, as a block's `per_office_counts`, or nothing. Only finite, non-negative
 * numbers are kept; an answer with none gives no field at all, so an office without a count is never read as a zero.
 */
export function perOfficeCountsOf(parsed) {
  const raw = parsed?.per_office ?? parsed?.per_office_counts;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const kept = Object.fromEntries(Object.entries(raw).filter(([office, n]) => String(office).trim() && typeof n === "number" && Number.isFinite(n) && n >= 0));
  return Object.keys(kept).length ? { per_office_counts: kept } : {};
}

export function makeExecutePlan(deps) {
  const {
    search: rawSearch,
    enumerate: rawEnumerate,
    predicateParams = planPredicateParams,
    buildEntryQuery = defaultBuildEntryQuery,
    describeEntry = describePlanEntry,
    countParams = { limit: 1 },
    // The provider's declared capability contract (providers/<id>/src/capabilities.js). Used ONLY for
    // declaration-driven refusals (owner×term and script form, both below) — never to vary query
    // semantics. Optional, and the two refusals read an absent contract differently ON PURPOSE:
    //   * owner×term keeps its historical shape — no contract supplied ⇒ no refusal, because the
    //     compile/mint-time stamps are the primary guard there and were the pre-phase-3 behaviour.
    //   * script form treats an absent contract exactly like an undeclared one: it DEFERS. The whole
    //     point of that rule is that "nobody declared what this index holds" may never resolve to a
    //     silent zero, and a caller who wired an executor without a contract has declared even less
    //     than one who left the field null.
    capabilities = null,
    // What a question asked in another form (`exact_substituted`) takes from the answers the run already holds, or null
    // to send it: (compiled query, [{entry, query, block}], entry) → a block. A provider with no such reader always sends.
    answerFromHeld = null,
  } = deps;

  // ── the I/O seam (see ./transport-guard.mjs) ──────────────────────────────────────────────────────
  // Guarding `enumerate` here is NOT redundant with the enumerate kernel's own guard: a provider's
  // EXPORTED enumerate may do live work outside that kernel — clarivate resolves an owner name against
  // /resolution/company before it enumerates anything — and a rejection from that call reaches this
  // layer and nothing else. That is the seam the most recent live run needed. The same is now true of
  // `search`: the count arm below dispatches through it, and that arm's owner-bearing queries resolve
  // the applicant name too, so a rejection from THAT call lands here as well.
  const search = guardToolCall(rawSearch, "search");
  const enumerate = guardToolCall(rawEnumerate, "enumerate");

  // The question with the forms it carries (`also`), as one request: every spelling each form would have been sent as on
  // its own, by this provider's own builder, beside the question's. A form this register's index cannot hold is left
  // out, as it would be refused alone. Null when the entry carries none that can be asked, or is not a listing.
  // `asked` is the same question in words: each form, with the spellings it was sent as where those are not the form.
  const spelled = (term, sent) => (sent.length === 1 && sent[0] === term ? term : `${term} (${sent.join(", ")})`);
  const besideQuery = (e, query, plan) => {
    if (!Array.isArray(e?.also) || e.expected_kind === "count") return null;
    const names = [...queryMarkTerms(e, query)], forms = [], asked = [spelled(e.term, names)];
    for (const f of e.also) {
      if (typeof f?.term !== "string" || !f.term.trim()) continue;
      const one = { ...e, term: f.term, romanizedTerms: f.romanizedTerms };
      const sent = queryMarkTerms(one, buildEntryQuery(one, predicateParams(one), plan));
      if (!sent.length || nativeScriptIndexGap(capabilities, sent)) continue;
      forms.push(f.term);
      asked.push(spelled(f.term, sent));
      names.push(...sent);
    }
    if (!forms.length) return null;
    const { name: _name, names: _names, ...rest } = query;
    return { forms, asked, query: { ...rest, names: [...new Set(names)], whole: true } };
  };

  return async function executePlan(auth, params, tctx) {
    const planPath = String(params?.plan_path ?? "");
    const axis = String(params?.axis ?? "").trim();
    const outPath = String(params?.output_path ?? "");
    if (!planPath || !axis || !outPath)
      return { type: "text", text: "ERROR: plan_path, axis and output_path are all required." };
    // THIS RUN'S PLAN, AND THIS RUN'S BAND (shared/inside-run.mjs). The run is the one its record log names, never the
    // call's; a search outside a run has none to confine it to.
    const runOf = runDriverDirOf(tctx?.recordLog);
    if (runOf) {
      const run = dirname(runOf);
      if (pathInRun(run, planPath) === null) return { type: "text", text: "ERROR: plan_path is outside this run's folder. Use the frozen plan path the driver gave you." };
      if (pathInRun(run, outPath) === null) return { type: "text", text: "ERROR: output_path is outside this run's folder. Use the band path the driver gave you." };
    }
    let plan;
    try { plan = JSON.parse(readFileSync(planPath, "utf8")); }
    catch (err) { return { type: "text", text: `ERROR: cannot read the plan at ${planPath}: ${err.message}` }; }
    const entries = (Array.isArray(plan?.entries) ? plan.entries : []).filter((e) => e?.axis === axis);
    if (!entries.length) return { type: "text", text: `ERROR: the plan carries no entries for axis "${axis}".` };

    // Optional `qids` filter (repair-first): the driver's plan-direct-execute repair re-runs
    // ONLY the dictated slices that own no band block, without an agent turn. Two merge-safety rules:
    // (1) `owned` below is built from the TARGETED entries only, so untargeted entries' existing blocks
    // are never dropped by a targeted call; (2) stateByQid is SEEDED from the existing band so a
    // when-guarded entry in the subset evaluates runs_if_enumerated against its parent's PRIOR result
    // when the parent is not being re-run. Seeded states never appear in the response's `states`.
    const qidsFilter = Array.isArray(params?.qids) && params.qids.length ? new Set(params.qids.map(String)) : null;
    const targeted = qidsFilter ? entries.filter((e) => qidsFilter.has(e.qid)) : entries;
    if (!targeted.length) return { type: "text", text: `ERROR: no dictated entries on axis "${axis}" match qids [${[...qidsFilter].join(", ")}].` };

    // THE FAMILIES THE READING TURN RELEASED on this axis, from its record beside the frozen plan. A waiting
    // family runs once it is named there, and never otherwise; a missing or unreadable record releases none.
    let released = new Set();
    try { released = new Set(Object.keys(JSON.parse(readFileSync(join(dirname(planPath), releasedFamiliesFile(axis)), "utf8"))?.families ?? {})); }
    catch { released = new Set(); }

    // THE SAFETY NET UNDER THE FOLLOW-UP SEARCHES (follow-up-searches.mjs). Read before each follow-up is sent, which
    // counts it once: a follow-up met with the count at its limit is not sent, is recorded as outstanding, and keeps any
    // answer it already had. The run's folder comes from its record log; a search outside a run has no net.
    const driverDir = runDriverDirOf(tctx?.recordLog);
    let identicalTerms = identicalMarkTerms(plan);
    if (driverDir && !identicalTerms.size) {
      try { identicalTerms = identicalMarkTerms(JSON.parse(readFileSync(join(driverDir, "register-plan.json"), "utf8"))); } catch { /* no frozen plan: no identical terms known */ }
    }
    const refused = [];
    // THE BAND AS ANSWERS, for the checks below that read it so: a slice the run's searches record took out of the band,
    // because a check could not prove it ran, is read as the open slice it was delivered as, whatever wrote the band
    // since (shared/slices-taken-out.mjs). The run is the band's own, as the propose tool reads it. The writes below
    // still merge the file as it stands.
    const asAnswers = (file) => {
      const prior = JSON.parse(readFileSync(file, "utf8"));
      return Array.isArray(prior) ? bandWithSlicesOut(prior, slicesTakenOutByAxis(dirname(dirname(outPath))).get(axis)).blocks : prior;
    };
    const bandAsAnswers = () => asAnswers(outPath);
    // The follow-ups this axis's band already answers, read once and only when the net meets a question sent before:
    // an answered one adds nothing when it is sent again, and a failed one counts again, as does one taken out. A unit
    // whose pass was killed at its time limit is parked: its band is renamed (`<band>.tainted-<n>`) so the resume runs the
    // unit again, and the re-run sends the same follow-ups. Their answers are in the renamed band, so they count nothing
    // either. Every band on record is read as answers, so a slice taken out counts again whichever band holds it.
    let answeredQids = null;
    // This axis's band, and the bands a parked pass left (`<band>.tainted-<n>`), oldest first and the band's own last.
    const bandsOnRecord = () => {
      let parked = [];
      try { parked = readdirSync(dirname(outPath)).filter((f) => /^\.tainted-\d+$/.test(f.slice(basename(outPath).length)) && f.startsWith(basename(outPath))); }
      catch { parked = []; }
      const n = (f) => Number(f.slice(f.lastIndexOf("-") + 1));
      return [...parked.sort((a, b) => n(a) - n(b)).map((f) => join(dirname(outPath), f)), outPath];
    };
    const answeredBefore = (qid) => {
      if (!answeredQids) {
        answeredQids = new Set();
        for (const band of bandsOnRecord()) {
          try {
            const prior = asAnswers(band);
            for (const b of Array.isArray(prior) ? prior : []) if (b?.qid && b.error !== true) answeredQids.add(String(b.qid));
          } catch { /* no band yet: nothing answered */ }
        }
      }
      return answeredQids.has(qid);
    };
    // ── A QUESTION THAT TIMED OUT AT THE GATEWAY IS ASKED AGAIN ONCE, AT THE ENVELOPE CLOSE, AND ON NO OTHER RUNG ──
    // A timeout is not answered by asking the same slow question again soon: on a test run of a crowded matter, 11
    // questions timed out 24 times, at two minutes each, as the unit's cold retry, the envelope close and the review
    // each sent them again, and only the envelope close's ask ever answered. So a question whose latest answer on
    // record is a gateway timeout is not sent: its answer stands, carried into this call as it is. A unit's retry
    // after its pass was parked reads the parked band, so it does not ask it either. The envelope close's dispatch,
    // and only that, asks it again (`reaskTimedOut` on the driver's own call context, which no tool argument
    // reaches), once per run (envelope-settle.mjs, settle_tried).
    let latestByQid = null;
    // ── A QUESTION THIS RUN ALREADY HOLDS AN ANSWER TO IS NOT SENT AGAIN (ruled 2026-11-11) ─────────────────────────
    // A register answer is paid for, and it does not change within the run. A unit runs its plan again when its pass was
    // parked, when a stage whose record of what it read is missing runs again, or when a call is made twice; each of those
    // sent every question again, answered or not. A held answer now stands for its question, from this axis's band or
    // from a band a parked pass left, on three conditions. It answered the same question: each block records what was
    // sent for it (`sent`, the provider and the query as built), and a question that would now send anything else is a
    // new question. It completed: a failed answer, and a slice a check took out of the band, are unfinished work and are
    // asked again. And the executor wrote it: a block with no record of what was sent cannot show it answered this
    // question. A reused answer is not a new search, so it counts nothing against the follow-up allowance.
    const sentKeyOf = (e) => {
      try {
        const query = withPlanRegions(buildEntryQuery(e, predicateParams(e), plan), plan);
        const also = besideQuery(e, query, plan)?.query.names;
        return createHash("sha256").update(JSON.stringify({ provider: capabilities?.id ?? null, kind: e?.expected_kind === "count" ? "count" : "enumerate", query, ...(also ? { also } : {}) }))
          .digest("hex").slice(0, 16);
      } catch { return null; }   // a question that cannot be built is not matched to any answer
    };
    let completedOnRecord = null;
    const answerOnRecord = (e) => {
      const key = sentKeyOf(e);
      if (!key) return null;
      if (!completedOnRecord) {
        completedOnRecord = new Map();
        for (const band of bandsOnRecord()) {
          try {
            for (const b of asAnswers(band)) {
              if (b?.qid && b.error !== true && (b.state === "enumerated" || b.state === "incomplete") && typeof b.sent === "string") {
                const of = completedOnRecord.get(String(b.qid)) ?? [];
                of.push(b);
                completedOnRecord.set(String(b.qid), of);
              }
            }
          } catch { /* no band, or one that cannot be read: nothing held from it */ }
        }
      }
      return (completedOnRecord.get(String(e?.qid)) ?? []).filter((b) => b.sent === key).at(-1) ?? null;
    };
    const timedOutBefore = (qid) => {
      if (!latestByQid) {
        latestByQid = new Map();
        for (const band of bandsOnRecord()) {
          try {
            const prior = JSON.parse(readFileSync(band, "utf8"));
            for (const b of Array.isArray(prior) ? prior : []) if (b?.qid) latestByQid.set(String(b.qid), b);
          } catch { /* no band yet: nothing on record */ }
        }
      }
      const b = latestByQid.get(String(qid));
      return b && b.error === true && b.gateway_timeout === true ? b : null;
    };
    const stateByQid = new Map();
    const seeded = new Set();
    if (qidsFilter) {
      try {
        const existing = bandAsAnswers();   // a parent taken out of the band releases no child
        if (Array.isArray(existing)) {
          for (const b of existing) {
            if (b && typeof b === "object" && b.qid && typeof b.state === "string" && !qidsFilter.has(b.qid)) {
              stateByQid.set(b.qid, b.error ? "error" : b.state);
              seeded.add(b.qid);
            }
          }
        }
      } catch { /* no/unreadable prior band — when-guards fall back to skip (parent state unknown) */ }
    }
    const blocks = [];
    // A CALL CUT OFF MID-WAY KEEPS THE ANSWERS IT HAD. The band used to be written once, when the call ended, so a
    // call that never ended lost every answer it had received. On a test run of a crowded matter a follow-up call
    // answered four questions, then kept retrying a search the register's gateway timed out until the worker's time
    // limit ended it, and the worker's retry asked the four again. Shortly after an answer lands, the band is now
    // written with every answer the call holds, merged as the final write merges, at most once per interval. The
    // final write below still applies the whole rule.
    let keepTimer = null;
    const keepAnswers = () => {
      keepTimer = null;
      if (!blocks.length) return;
      try {
        const have = new Set(blocks.map((b) => b?.qid).filter(Boolean));
        let others = [];
        try {
          const existing = JSON.parse(readFileSync(outPath, "utf8"));
          if (Array.isArray(existing)) others = existing.filter((b) => b && typeof b === "object" && !have.has(b.qid));
        } catch { /* no band yet */ }
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(`${outPath}.tmp`, JSON.stringify([...blocks, ...others], null, 2) + "\n");
        renameSync(`${outPath}.tmp`, outPath);
      } catch { /* keeping answers early must never break a search: the final write still runs */ }
    };
    const keepAnswersSoon = () => {
      if (keepTimer || !blocks.length) return;
      keepTimer = setTimeout(keepAnswers, KEEP_ANSWERS_AFTER_MS);
      keepTimer.unref?.();
    };
    const dispatchEntry = async (e) => {
      const base = { qid: e.qid, query: describeEntry(e) };
      const timedOut = tctx?.reaskTimedOut === true ? null : timedOutBefore(e.qid);
      if (timedOut) {
        blocks.push({ ...timedOut });
        stateByQid.set(e.qid, "error");
        return;
      }
      // ── phase 3: a slice the ACTIVE PROVIDER CANNOT EXECUTE never becomes a weaker query ──────────
      // The compiler stamped `unsupported` (predicate with no mapping on this provider, or a
      // jurisdiction outside its coverage — see register-plan.mjs). Defense in depth for doctrine
      // rule 2: build NOTHING, call NOTHING, and emit an error:true block so the plan join counts the
      // dictated slice as MISSING (→ the deferred coverage row) rather than an executed clean. This
      // branch is purely ADDITIVE and touches none of the merge / temp+rename semantics below.
      if (e?.unsupported === true) {
        blocks.push({ state: "incomplete", ...base, total_hits: 0, fetched: 0, sample: [], error: true, deferred: true,
          reason: String(e.unsupported_reason ?? "the active register provider does not support this slice — provider capability absent").slice(0, 400) });
        stateByQid.set(e.qid, "error");
        return;
      }
      // ── A1 defence-in-depth: a PLAN DEFECT is refused at dispatch, never searched literally ──────
      // The frozen plan is supposed to be lint-clean (validatePlanFeasibility + the proposal mint run
      // the same rules), but this executor is the LAST hands on the query: a term that disagrees with
      // its predicate (an anchored-`*` under exact) or a label/prose-shaped
      // term would dispatch as a nil search and come back a schema-level confident clean. That is a
      // FALSE CLEAN, strictly worse than no block. So the entry is refused: error:true, NOT deferred
      // (deferral is for capabilities the provider honestly lacks; this is a defect in the plan
      // itself) — the join counts it MISSING, and the "plan-defect" token classifies deterministic
      // (repairs.mjs DETERMINISTIC_RE): no park ladder grinds against an answer that cannot change.
      const planDefects = entryTermIssues(e);
      if (planDefects.length) {
        blocks.push({ state: "incomplete", ...base, total_hits: 0, fetched: 0, sample: [], error: true,
          reason: `plan-defect: ${planDefects[0].issue} — slice NOT dispatched (a literal search here would be a false clean)`.slice(0, 400) });
        stateByQid.set(e.qid, "error");
        return;
      }
      // F1 defence-in-depth: an owner×term entry on a provider whose contract does not declare the
      // intersection is a capability gap — deferred/disclosed like any unsupported stamp (retrying is
      // pointless; dropping the owner filter would be a silently different search).
      if (capabilities && capabilities.ownerTermIntersection !== true
          && typeof e?.owner === "string" && e.owner.trim() && String(e?.predicate ?? "default") !== "owner") {
        blocks.push({ state: "incomplete", ...base, total_hits: 0, fetched: 0, sample: [], error: true, deferred: true,
          reason: `owner×term intersection is not supported by the active register provider (${capabilities.id ?? "unknown"}) — the owner scope field cannot be combined with mark text there, so this search was never carried out. It is a deferred gap for judgment, never a clean negative.` });
        stateByQid.set(e.qid, "error");
        return;
      }
      // EVERY QUESTION IS ASKED TO THE ORDER'S SCOPE (ruled 2026-09-26). An entry minted with no regions (a
      // proposal, a cross-check, a recall probe) asks for the matter's territories, and only a provider
      // whose regions are mandatory used to fill them in. On every other register such an entry searched
      // the whole register on an order that named its countries, while the fold's question key read it
      // as the plan's regions: the key and the query described two different searches. Every provider now
      // fills them the same way (withPlanRegions); a worldwide plan has none to fill.
      const query = withPlanRegions(buildEntryQuery(e, predicateParams(e), plan), plan);
      // ── SCRIPT FORM, declaration-driven: a term this index cannot HOLD is refused, not sent ──────
      // The parity half of the transliteration defect. One provider refused native-script
      // mark text inside its own request builder, because its index holds the romanisation and the
      // characters would answer 0 with no error — a false clean. No other provider had any such check,
      // so the identical thirteen terms would have gone to the wire there and come back a confident
      // zero on the axis most likely to carry a real obstacle.
      //
      // The fix is NOT a blanket ban: on a register that genuinely indexes characters, native script is
      // a legitimate and evidenced query, and banning it would destroy real coverage. So the rule hangs
      // off the DECLARATION (capabilities.nativeScriptIndex) and never off the vendor name, and an
      // UNDECLARED provider takes the fail-loud reading — "nobody probed it" must cost a disclosed
      // deferral, not a silent zero. See providers/_shared/script-form.mjs.
      //
      // Checked on the BUILT query, deliberately: a romanisation-indexed provider substitutes the
      // entry's `romanizedTerms` in its own buildEntryQuery, and a slice rescued that way IS answerable.
      // Checking the entry's raw term instead would refuse exactly the slices the rescue exists to save.
      // Mark text only — owner names ride their own field and their own rules (see queryMarkTerms,
      // which also closes the fail-open corner where a builder spells mark text some other way).
      const scriptGap = nativeScriptIndexGap(capabilities, queryMarkTerms(e, query));
      if (scriptGap) {
        blocks.push({ state: "incomplete", ...base, total_hits: 0, fetched: 0, sample: [], error: true, deferred: true,
          reason: `${CAPABILITY_GAP_MARKER} ${scriptGap}` });
        stateByQid.set(e.qid, "error");
        return;
      }
      // T1 (J6): a PROVIDER ERROR is never confusable with a sanctioned crowd. Error blocks are
      // stamped `error:true` so the plan join (register-plan.mjs) counts the dictated slice as MISSING —
      // it then rides the warm-followup → honest-fail ladder instead of shipping as "executed(incomplete)".
      // Each errored call is retried ONCE in-tool first (transients die here, cheaply).
      if (e.expected_kind === "count") {
        // count-only crowd descriptor — describes the crowd for judgment, enumerates nothing.
        // F2 owner lane: a descriptor carrying `covered_by` is the bare-owner portfolio
        // count, and its reason POINTS AT the owner×term slice qids that are the owner's actual
        // record-by-record coverage — so no reader can mistake the size of the portfolio for the
        // answer, and "portfolio too large, noted" has nowhere to grow from. The number itself keeps
        // the register-count doctrine verbatim: code took it, a count we could not take is never
        // zero (error:true, total untrusted), and nothing here bands it.
        const coveredBy = Array.isArray(e.covered_by) && e.covered_by.length ? e.covered_by : null;
        // — built by the exported helper, never inlined, so a test can read the PRODUCT's sentence.
        const descriptorReason = ownerPortfolioDescriptorReason(coveredBy);
        let r = await search(auth, { ...query, ...countParams }, tctx);
        let parsed = (!r?.isError && typeof r?.text === "string" && !r.text.startsWith("ERROR")) ? (() => { try { return JSON.parse(r.text); } catch { return null; } })() : null;
        if (!parsed) {
          r = await search(auth, { ...query, ...countParams }, tctx);
          parsed = (!r?.isError && typeof r?.text === "string" && !r.text.startsWith("ERROR")) ? (() => { try { return JSON.parse(r.text); } catch { return null; } })() : null;
        }
        // The deferral lane exists on THIS arm too (audit item 5a): a count-descriptor refusal carrying
        // the capability-gap marker is a CLIENT-SIDE, deterministic no — the request was never sent and
        // no rung of the repair ladder can change the answer. It used to ride the ladder anyway (only
        // the enumerate arm below called isCapabilityGap), grinding a deliverable run toward StageFailure
        // over a refusal that re-derives identically. Same classification, same stamps as the enumerate
        // arm: error kept (never a sanctioned crowd), deferred added (joinPlanToBands' disclosed bucket).
        const countGap = !parsed && isCapabilityGap(String(r?.text ?? ""));
        const countTimedOut = !parsed && isGatewayTimeout(String(r?.text ?? ""));
        // ── the UNVERIFIED bare-owner zero (see ownerNameResolved above) ─────────────────────────
        // Only a BARE-owner descriptor (the entry's own predicate, so this reads the question that was
        // asked rather than guessing from the built query), only a counted 0, and only where the
        // provider reported a resolution that did not stand behind the sweep. The stamps are the
        // executor's existing deterministic-gap pair and are chosen for exactly what each one buys:
        //   error:true    — this is not a sanctioned crowd. joinPlanToBands must never let a clean rest
        //                   on it, and owner-screen.mjs's `portfolio.counted` must read false.
        //   deferred:true — re-running the identical entry re-derives the identical zero and the
        //                   identical failed resolution. Without it the block joins MISSING, the warm
        //                   followup grinds, and a run that is perfectly deliverable-with-a-disclosed-
        //                   gap dies at the fan-in gate instead. That trade is the one the deferral
        //                   lane was built for; the gap is disclosed either way.
        // total_hits is NULL, not 0, on the same rule the count kernel states for a count that could
        // not be taken: nothing here may hand a downstream reader a number to print as a portfolio.
        // `Number.isFinite` first, deliberately: a provider that answered but could not count reports
        // total_hits NULL, and `Number(null)` is 0. Reading that as a counted zero would hang this
        // owner-styling story on a probe that counted nothing — the right stamp for the wrong reason,
        // which is how a diagnosis rots. A counted zero has to BE a number.
        const ownerUnverified = !!parsed && String(e?.predicate ?? "") === "owner"
          && Number.isFinite(parsed.total_hits) && Number(parsed.total_hits) === 0
          && parsed.owner_resolution != null && !ownerNameResolved(parsed.owner_resolution);
        const counted = !!parsed && !ownerUnverified;
        // A floor ("at least 10,000") is the register's answer: the total stays null and its figure rides beside
        // it, never a 0 (ruled 2026-10-02; shared/register-floor.mjs). An answer that carried no number at all
        // keeps a null total as well. `?? 0` wrote it down as a counted zero, which read as an empty field and
        // hid it from the band shape's uncountable-slice reading. A call that failed keeps the 0 it always had
        // beside error:true, the placeholder every refused slice carries.
        const floor = floorOf(parsed);
        const untotalled = counted && !Number.isFinite(parsed.total_hits);
        blocks.push({ state: "incomplete", ...base,
          total_hits: ownerUnverified || floor !== null || untotalled ? null : (parsed?.total_hits ?? 0), fetched: parsed?.results?.length ?? 0,
          ...(floor !== null ? { total_floor: floor, crowd_basis: "register-floor" } : {}),
          sample: (parsed?.results ?? []).slice(0, 5),
          ...(counted ? {} : { error: true }),
          ...(countGap || ownerUnverified || countTimedOut ? { deferred: true } : {}),
          ...(countTimedOut ? { gateway_timeout: true } : {}),
          ...(coveredBy ? { covered_by: coveredBy } : {}),
          // the resolution the sweep actually ran on, verbatim — a reader must be able to see WHICH
          // applicant styling was asked for, on a verified zero as much as on an unverified one.
          ...(parsed?.owner_resolution ? { owner_resolution: parsed.owner_resolution } : {}),
          // what the counted total counts, when the register said (enumerate.mjs, "what the total counts")
          ...(counted && typeof parsed?.total_counts === "string" ? { total_counts: parsed.total_counts } : {}),
          // THE REGISTER'S OWN PER-OFFICE COUNTS, where its answer had them: the same field an over-ceiling enumeration keeps.
          // The count call returns them in the answer that carries the total, so keeping them asks the register nothing more;
          // dropping them left a count over every office together where the register had said how many in each. Where the
          // answer had none the field is absent, never zeros.
          ...(counted ? perOfficeCountsOf(parsed) : {}),
          reason: ownerUnverified ? unresolvedOwnerCountReason(e.term ?? (e.terms ?? [])[0], coveredBy)
            : parsed ? descriptorReason
            : refusedBeforeSendingReason(r?.text)
            ?? `provider error on the count probe (after one in-tool retry): ${clipProviderText(r?.text ?? "", 100)}` });
        stateByQid.set(e.qid, counted ? "incomplete" : "error");
        return;
      }
      // enumerate launders a provider error into a VALID {state:"incomplete", reason:"provider error…"}
      // (its own mid-loop degrade) — detect that shape too, or a 502 ships indistinguishable from a crowd.
      const providerErrored = (p) => !p || typeof p !== "object" || !p.state
        || (p.state === "incomplete" && /provider error/i.test(String(p.reason ?? "")));
      const runEnumerate = async (q = query) => {
        const rr = await enumerate(auth, { ...q, in_scope_classes: q.nice_classes }, tctx);
        try { return { r: rr, parsed: JSON.parse(rr?.text ?? "") }; } catch { return { r: rr, parsed: null }; }
      };
      // THE FORMS A SCRIPT QUESTION CARRIES ARE ASKED WITH IT, IN ONE REQUEST (register-plan.mjs, formsBesideQuestions),
      // and only a complete answer to all of them stands for all of them. When that answer is too large to read, refused
      // or fails, the question is asked in its first form alone, exactly as it was before it carried any, so carrying
      // the others can never cost the search that was already made. The block says which forms were asked, or which were
      // not read and how many records they counted together. It is asked once: the plain question behind it is its retry.
      const together = besideQuery(e, query, plan);
      let beside = {};
      if (together) {
        const { parsed: all } = await runEnumerate(together.query);
        // The owner floor below holds for the question with its forms as for the question alone: an empty answer on an owner
        // the register never resolved is an unverified gap, whatever forms rode with it.
        if (all?.state === "enumerated" && ownerFloorHolds(e, all)) {
          const coveredBy = Array.isArray(e.covered_by) && e.covered_by.length ? e.covered_by : null;
          blocks.push({ ...all, ...base, query: describeEntry({ ...e, term: undefined, terms: [e.term, ...together.forms] }), state: "incomplete",
            total_hits: null, deferred: true, also_asked: together.forms, ...(coveredBy ? { covered_by: coveredBy } : {}),
            reason: unresolvedOwnerEnumerateReason(e.term ?? (e.terms ?? [])[0] ?? e.owner, coveredBy) });
          stateByQid.set(e.qid, "incomplete");
          return;
        }
        if (all?.state === "enumerated") {
          blocks.push({ ...all, ...base, query: describeEntry({ ...e, term: undefined, terms: [e.term, ...together.forms] }), state: all.state, also_asked: together.forms });
          stateByQid.set(e.qid, all.state);
          return;
        }
        const failed = providerErrored(all);
        beside = { also_not_read: { forms: together.forms, query: describeEntry({ ...e, term: undefined, terms: together.asked }),
          total_hits: !failed && Number.isFinite(all.total_hits) ? all.total_hits : null, ...(failed ? { error: true } : {}),
          reason: clipProviderText(all?.reason ?? "the register gave no usable answer", 240) } };
      }
      let { r, parsed } = await runEnumerate();
      // A question that timed out on both halves of its regions, or on the one region a split came down to,
      // is not asked again here: a smaller question already did not answer, so the retry would only repeat
      // the wait (the shared kernel's region split).
      const stalled = (p) => isGatewayStall(p?.reason);
      if (providerErrored(parsed) && !stalled(parsed)) ({ r, parsed } = await runEnumerate());
      if (providerErrored(parsed)) {
        const detail = parsed?.reason ?? clipProviderText(r?.text ?? "", 120);
        // A CLIENT-SIDE refusal (the provider's own query language cannot express this slice — the
        // request was never sent) is deterministic: no rung of the repair ladder can change it. Defer it
        // as a disclosed gap instead of grinding the run to a StageFailure over an answer that will
        // never differ. Everything else keeps the transient reading and rides the ladder.
        // …and like a capability gap it is deferred, disclosed, and the run goes on: asking the same slow
        // question again on a later rung would meet the same wall.
        const gap = isCapabilityGap(detail) || stalled(parsed);
        // A question that timed out at the gateway, after its one in-tool retry or as a stall, is deferred like a stall,
        // so no rung of the repair ladder sends it again; the envelope close asks it once (timedOutBefore, above).
        const timedOut = stalled(parsed) || parsed?.gateway_timeout === true || isGatewayTimeout(detail);
        blocks.push({ state: "incomplete", ...base, ...beside,
          total_hits: parsed?.total_hits ?? 0, fetched: parsed?.fetched ?? 0, sample: (parsed?.sample ?? []).slice(0, 5),
          error: true, ...(gap || timedOut ? { deferred: true } : {}), ...(timedOut ? { gateway_timeout: true } : {}),
          reason: refusedBeforeSendingReason(detail)
            ?? `${stalled(parsed) ? "provider error (not asked again)" : "provider error (after one in-tool retry)"}: ${clipProviderText(detail, 240)}` });
        stateByQid.set(e.qid, "error");
        return;
      }
      // ── item 32 part 1 — THE FLOOR: an unresolved name never yields a clean negative ───────────────
      // The count arm above has guarded this since. The enumerate arm did not, and it is the worse
      // half: `enumerated` is the one state the owner screen lets a negative REST on, so a zero-record
      // enumerated block ships as "we looked at this named competitor's portfolio and it is empty".
      // If the provider's owner vocabulary never produced a register applicant styling, that zero came
      // out of an implicit token-AND over a name the register may not spell our way — an empty
      // conjunction, not an empty portfolio. Same discriminator, same three-valued answer: total_hits
      // null (never 0), deferred so it reads as a disclosed coverage row, and the resolution note kept
      // verbatim so a reader sees WHICH styling was asked for.
      //
      // Deliberately narrow: only an owner-predicate entry, only a genuinely EMPTY result, and only
      // when the provider actually reported a resolution attempt that produced nothing register-side.
      // A resolved-and-empty sweep is a real negative and stays one — this must not turn every quiet
      // owner into a caveat.
      if (ownerFloorHolds(e, parsed)) {
        const coveredBy = Array.isArray(e.covered_by) && e.covered_by.length ? e.covered_by : null;
        blocks.push({ ...parsed, ...base, state: "incomplete", total_hits: null, deferred: true,
          ...(coveredBy?.length ? { covered_by: coveredBy } : {}),
          reason: unresolvedOwnerEnumerateReason(e.term ?? (e.terms ?? [])[0] ?? e.owner, coveredBy) });
        stateByQid.set(e.qid, "incomplete");
        return;
      }
      blocks.push({ ...parsed, ...base, ...beside, state: parsed.state });
      stateByQid.set(e.qid, parsed.state);
    };

    // ── ONE ENTRY CAN NEVER ABORT THE PLAN — the last backstop ───────────────────────────────────────
    // The dependency guards above convert the fault class that actually occurs (a network rejection out
    // of search/enumerate/screen). This catches everything else that could still throw between entries:
    // building the query for a malformed entry, describing it, a provider adapter raising on a shape it
    // did not expect. A register plan carries tens of dictated slices and they are INDEPENDENT — losing
    // the other thirty because the eleventh threw is never the right trade. The failed slice degrades
    // exactly like a provider error: error:true → the plan join counts it MISSING → the repair ladder,
    // and the remaining entries still execute and still get written.
    //
    // NOT `deferred`: deferral is for a capability the provider honestly lacks, where no retry can
    // change the answer. An unhandled fault here is an unknown of unknown durability, so it keeps the
    // transient reading. The reason names it an EXECUTOR fault so it is never read as something the
    // register said — a block that fabricated a provider response would be the worse defect.
    // PAST ITS TIME TO STOP SENDING, A CALL SENDS NO NEW QUESTION (send-until.mjs). The question is not reached by
    // this call and keeps whatever block the band holds for it; the call returns what it has, naming it.
    const notReached = [];
    // ── A QUESTION ASKED IN ANOTHER FORM READS THE RUN'S ANSWERS FIRST (ruled 2026-11-05) ─────────────────────────────
    // Every answer on record: this call's, and every band in this run's folder, taken-out slices read as open. Axes run in
    // parallel, so an answer that lands later is not seen and the question is sent: that costs its request and loses nothing.
    const heldOnRecord = () => {
      const folder = dirname(outPath);
      let names = [];
      try { names = readdirSync(folder); } catch { names = []; }
      const byQid = new Map();
      const addEntries = (doc) => { for (const x of Array.isArray(doc?.entries) ? doc.entries : []) if (x?.qid && !byQid.has(x.qid)) byQid.set(x.qid, x); };
      addEntries(plan);
      const read = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
      if (driverDir) addEntries(read(join(driverDir, "register-plan.json")));
      for (const f of names.filter((n) => n.endsWith("-supplemental-plan.json"))) addEntries(read(join(folder, f)));
      const answers = new Map();
      const takenOut = slicesTakenOutByAxis(dirname(folder));
      for (const f of names.filter((n) => n.endsWith("-band.json"))) {
        const prior = read(join(folder, f));
        const ofAxis = takenOut.get(f.slice(0, -"-band.json".length));
        for (const b of Array.isArray(prior) ? bandWithSlicesOut(prior, ofAxis).blocks : []) if (b?.qid) answers.set(b.qid, b);
      }
      for (const b of blocks) if (b?.qid) answers.set(b.qid, b);
      return [...answers.values()].map((block) => ({ entry: byQid.get(block.qid), block })).filter((h) => h.entry);
    };
    const heldAnswer = (e) => {
      if (!e?.exact_substituted || typeof answerFromHeld !== "function") return null;
      try {
        const compile = (x) => withPlanRegions(buildEntryQuery(x, predicateParams(x), plan), plan);
        const held = heldOnRecord().filter((h) => h.entry.qid !== e.qid).flatMap((h) => {
          try { return [{ ...h, query: compile(h.entry) }]; } catch { return []; }
        });
        return answerFromHeld(compile(e), held, e);
      } catch { return null; }   // a question that cannot be read against the record is still a question: it is sent
    };
    const runEntry = async (e) => {
      const held = heldAnswer(e);
      if (held) {
        blocks.push({ ...held, qid: e.qid, query: describeEntry(e), ...(held.error ? {} : { sent: sentKeyOf(e) }) });
        stateByQid.set(e.qid, held.error ? "error" : held.state);
        keepAnswersSoon();
        return;
      }
      const kept = answerOnRecord(e);
      if (kept) {
        blocks.push({ ...kept });
        stateByQid.set(e.qid, kept.state);
        keepAnswersSoon();
        return;
      }
      if (pastSendUntil(tctx)) { notReached.push(e.qid); return; }
      if (driverDir && followUpClass(e, { identicalTerms }) === "counted") {
        const room = followUpRoom(driverDir, FOLLOW_UP_SEARCH_LIMIT, e, { answered: answeredBefore });
        if (!room.open) {
          refused.push(e.qid);
          let query = String(e?.qid ?? "");
          try { query = describeEntry(e); } catch { /* the qid stands for it */ }
          recordOutstanding(driverDir, { qid: e.qid, axis, query, sent: room.sent, limit: room.limit, ...(room.unreadable ? { unreadable: true } : {}) });
          return;
        }
        // A question the run has asked and answered already is sent as before and adds nothing; one whose earlier send
        // failed counts again, under a line of its own.
        if (!room.repeat) recordFollowUpSearch(driverDir, { qid: e.qid, axis,
          ...(Array.isArray(e.romanizedTerms) && e.romanizedTerms.length ? { romanized: e.romanizedTerms.map(String) } : {}),
          ...(room.retry ? { retry: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` } : {}) });
      }
      const at = blocks.length;
      try {
        await dispatchEntry(e);
        // What was sent is recorded on a completed answer only: a failed one is asked again whatever it records.
        for (const b of blocks.slice(at)) if (b?.qid === e.qid && b.error !== true) b.sent = sentKeyOf(e);
      } catch (err) {
        // `describeEntry` is itself one of the things that can throw here, so the recovery block must
        // not depend on it succeeding — a backstop that can fail is not a backstop.
        let query = String(e?.qid ?? "");
        try { query = describeEntry(e); } catch { /* keep the qid as the only honest description */ }
        blocks.push({ state: "incomplete", qid: e?.qid, query, total_hits: 0, fetched: 0, sample: [], error: true,
          reason: `provider error — unhandled executor fault on this entry, which was degraded so the rest of the plan could run: ${faultText(err, "plan entry")}`.slice(0, 400) });
        stateByQid.set(e?.qid, "error");
      }
      keepAnswersSoon();
    };

    // A question asked in another form goes last, so it can read what the others answered.
    for (const e of [...targeted.filter((x) => !x.when && !x.exact_substituted), ...targeted.filter((x) => !x.when && x.exact_substituted)]) await runEntry(e);
    const skipped = [];
    for (const e of targeted.filter((x) => x.when)) {
      // A CROWD IS WHAT HOLDS A CHILD BACK, and only a crowd. `enumerated` is the state of a question
      // that was answered — with records or with none: the ordinary search path returns it for a
      // zero-record answer too, so a clean zero has always released its children here.
      //
      // Where that stopped being true was the RESCUE paths, and it is fixed there rather than here: a
      // per-term or per-class stack in which every member came back a verified zero was falling through
      // to `incomplete`, which says nobody answered. See enumerate.mjs — a fully resolved stack is a
      // complete band whose answer is zero. `verified-zero` is a per-term DISPOSITION and never a band
      // state (named-band.mjs BAND_STATES), so a guard testing for it here could never fire.
      // THE READING-TURN WAIT: a family awaiting the reading turn is never released by a RESULT, so there is no
      // state to read here and no seeded prior state that could release it on a warm followup either.
      // It runs when the reading turn has RELEASED it — decided, with its reason, that looking wider would
      // change what the client is told (the record read above) — and otherwise stands in the plan as the
      // record of a question not asked. The turn may still ask a question of its own as a supplemental.
      if (awaitsReadingTurn(e.when)) { if (released.has(e.qid)) await runEntry(e); else skipped.push(e.qid); continue; }
      if (stateByQid.get(e.when.runs_if_enumerated) === "enumerated") await runEntry(e);
      else skipped.push(e.qid);   // crowd/failed parent is TERMINAL for the fringe — by design, never an error
    }

    // MERGE, never clobber: the call is idempotent and judgment survives it. Output = this axis's
    // fresh plan blocks (plan order) + every existing block this plan does NOT own — blocks with no
    // qid (the model's judgment additions) and blocks whose qid belongs to another axis/plan. An
    // owned qid's old block is replaced by the fresh result; an owned-but-SKIPPED qid (crowd-gated
    // fringe) gets no block and any stale one is dropped (a fringe slice must never outlive its
    // parent's crowd verdict). This makes the initial call and every warm followup the SAME call.
    // A follow-up the net did not send is not owned by this call: whatever answer it already had stands.
    const refusedSet = new Set(refused), notReachedSet = new Set(notReached);
    const owned = new Set(targeted.map((e) => e.qid).filter((q) => !refusedSet.has(q) && !notReachedSet.has(q)));
    let preserved = [];
    try {
      const existing = JSON.parse(readFileSync(outPath, "utf8"));
      if (Array.isArray(existing)) preserved = existing.filter((b) => b && typeof b === "object" && !owned.has(b.qid));
    } catch { /* no/unreadable prior band — fresh write */ }

    if (keepTimer) { clearTimeout(keepTimer); keepTimer = null; }
    mkdirSync(dirname(outPath), { recursive: true });
    // temp+rename: a fail-closed reader sees the old complete band or the new one, never a torn write.
    writeFileSync(`${outPath}.tmp`, JSON.stringify([...blocks, ...preserved], null, 2) + "\n");
    renameSync(`${outPath}.tmp`, outPath);
    // EACH SPELLING'S COUNT, IN THE REPLY. A crowded stack comes back counted and unread, and the reading
    // step decides which spellings to read, narrow or leave (ruled 2026-09-26), so it is handed the counts
    // here rather than left to find them in the band file: a number for a spelling counted and not read,
    // 0 for a verified zero, "crowd N" for one over the ceiling, "error" for a count that failed. A spelling the
    // register answered with a floor reads "crowd more than 10,000", its figure as every page prints it.
    //
    // THE GATE IS "ANYTHING LEFT TO DECIDE", not one disposition, and that is the whole of this block's
    // correctness. Keyed on `unenumerated` alone it dropped the two stacks the rule exists for: one where
    // EVERY spelling is itself over the ceiling, and one where every count failed. Both came back with a
    // full `term_counts` and this filter then handed the reading step nothing — the rule landed without its
    // main instance, and a step told nothing reads exactly like a step told there is nothing.
    //
    // `isUnresolvedCount` is IMPORTED from the rescue that writes these dispositions, and is the same
    // predicate both rescues there decide completeness with — one definition, three call sites. It was a
    // local copy with a comment claiming the two could not drift, which the code did not do: nothing
    // coupled them. A stack whose every spelling verified zero is resolved and is deliberately still
    // absent here, because there is nothing for the reading step to read or narrow.
    const spellingCounts = Object.fromEntries(blocks
      .filter((b) => b?.term_counts && Object.values(b.term_counts).some(isUnresolvedCount))
      .map((b) => [b.qid, Object.fromEntries(Object.entries(b.term_counts).map(([t, v]) => [t,
        v?.disposition === "crowd" ? `crowd ${Number.isFinite(v.total_floor) ? moreThan(v.total_floor) : v.total_hits}` : v?.disposition === "error" ? "error" : (v?.total_hits ?? "error")]))]));
    // THE FORMS A SCRIPT QUESTION CARRIED AND COULD NOT READ, with the count they made together, in the reply for the
    // same reason: the first form's answer is complete, and nothing else would say the others were left.
    const alsoNotRead = Object.fromEntries(blocks.filter((b) => b?.also_not_read).map((b) => [b.qid, { forms: b.also_not_read.forms, total_hits: b.also_not_read.total_hits }]));
    return { type: "text", text: JSON.stringify({
      written: outPath, blocks: blocks.length + preserved.length, executed: blocks.length, preserved: preserved.length, skipped,
      states: Object.fromEntries([...stateByQid].filter(([q]) => !seeded.has(q))),
      ...(Object.keys(spellingCounts).length ? { spelling_counts: spellingCounts } : {}),
      ...(Object.keys(alsoNotRead).length ? { also_not_read: alsoNotRead } : {}),
      ...(refused.length ? { outstanding: refused } : {}),
      ...(notReached.length ? { not_reached: notReached } : {}),
    }, null, 2) };
  };
}

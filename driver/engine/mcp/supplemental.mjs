// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// supplemental.mjs — the mint-and-execute seam for MODEL-PROPOSED register queries (the re-route that
// closes the last hand-transcription lane; copper-lattice 2026-07-08).
//
// Before this, the register-unit funnel ran "judgment additions" by hand: free register_enumerate
// calls, results hand-appended as qid-less band blocks — the lane where a SIGKILLed pass's false
// 0/clean shipped. Now the model PROPOSES queries and this module, in ONE synchronous tool call:
//   1. MINTS each proposal as a qid'd plan entry (deterministic qid ⇒ a retried session re-proposing
//      the same query mints the same entry — idempotent), validated against the same feasibility
//      rules the compiler enforces (predicate vocabulary, OR-width ≤ PLAN_MAX_OR_WIDTH — reject wide,
//      never chunk-rescue a proposal; non-empty numeric classes; no `when` guards on supplementals);
//   2. PERSISTS them to the PER-AXIS supplemental plan (register-units/<axis>-supplemental-plan.json —
//      axes run in parallel, one writer per file; the frozen shared plan is NEVER touched from a tool);
//   3. EXECUTES them through doExecutePlan pointed at that file (zero executor fork: count-first,
//      chunking, ceiling, in-tool retry, error:true stamping, merge-never-clobber all inherited —
//      CODE writes the band, qids stamped);
//   4. RETURNS a reasoning payload READ BACK FROM THE BAND (never model-transcribed): per-qid state,
//      counts, term_counts, and a bounded records preview — enough to iterate (propose → read counts →
//      propose narrower) inside the same turn.
// The driver folds the supplemental files into the run plan at fan-in (foldSupplementalProposals), so
// every supplemental is skeleton-tracked and receipt-durable like a dictated entry.
//
// NO CAP ON HOW FAR IT WIDENS (ruled 2026-09-25). It took at most 12 new questions a call and 24 an axis a
// run, and refused the rest whatever the reading said: a stop with no reason, where the design lets
// widening need none. The reading step decides now; every proposal is minted or refused on its own
// merits. `mintSupplementalEntries` still takes a cap from a caller that sets one, and none does.
//
// Pure orchestration with injected IO/executor (deps) so it tests offline; the corsearch mount's handler
// binds the live doExecutePlan.

import { writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { paths, readJson } from "../../run-record.mjs";   //
import { PLAN_PREDICATES, PLAN_MAX_OR_WIDTH, PLAN_MAX_NAME_LENGTH, planExactOrWidth, planPhoneticOrWidth, fingerprint, exactOperatorEntries, ownerIntersectionGap, goodsTextGap, resolveRegions, scriptFormsOnTheWire, houseElementOf, withoutHouseElementTerms, containsFormSubstitution } from "../../register-plan.mjs";
import { entryTermIssues } from "../../../providers/_shared/term-shape.mjs";
import { OUTSTANDING_REASON, runDriverDirOf } from "../../../providers/_shared/follow-up-searches.mjs";
import { pathInRun } from "../../../shared/inside-run.mjs";   // the band path is served only inside this run
import { heldAnswers, questionKey } from "./held-answers.mjs";
import { bandWithSlicesOut, slicesTakenOutByAxis } from "../../../shared/slices-taken-out.mjs";
import { readWithheldFamilies } from "../../withheld-families.mjs";
import { addedClassBound, boundAddedClasses } from "../../frame-diff-model.mjs";   // an added class takes one question, the identical mark
import { nonLatinScriptsOf, scriptQuestionsByMarket } from "../../registration-scripts.mjs";   // one script question per market on the plan's list
import { isNonLatinTerm, romanizationRefusal, romanizationSpellings, nativeScriptIndexGap } from "../../../providers/_shared/script-form.mjs";

// THE ONE SENTENCE THE MODEL READS WHEN THE RUN'S SAFETY NET HOLDS A FOLLOW-UP BACK (follow-up-searches.mjs). It names
// no limit and no cost: the model is never told of the net. It rides the reply whenever a question was not sent, now
// or by an earlier decision held for the run.
export const OUTSTANDING_NOTE = "Not asked in this run. Keep it as an open question with your reason, and continue with what you have read.";

const slug = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "q";

const PREVIEW_FIELDS = ["record_id", "mark_text", "classes", "status", "owner_name", "owner_country", "screen_verdict"];
const preview = (records) => (Array.isArray(records) ? records : []).slice(0, 25)
  .map((r) => Object.fromEntries(PREVIEW_FIELDS.map((k) => [k, r?.[k] ?? (k === "screen_verdict" ? r?.screen?.screen_verdict ?? null : null)])));

/** Compact copy of a proposal for the rejected[] rows — enough to reconstruct WHAT was asked
 *  (the ask ledger renders it), never the whole object. PURE. */
const compactProposal = (p) => ({
  ...(p?.predicate != null ? { predicate: String(p.predicate).slice(0, 40) } : {}),
  ...(typeof p?.term === "string" ? { term: p.term.slice(0, 120) } : {}),
  ...(Array.isArray(p?.terms) ? { terms: p.terms.map((t) => String(t ?? "").slice(0, 120)).slice(0, 12) } : {}),
  ...(Array.isArray(p?.nice_classes) ? { nice_classes: p.nice_classes.map(String).slice(0, 20) } : {}),
  ...(typeof p?.owner === "string" ? { owner: p.owner.slice(0, 80) } : {}),
  ...(typeof p?.rationale === "string" && p.rationale.trim() ? { rationale: p.rationale.trim().slice(0, 200) } : {}),
});

/** C3 (the postmortem cap-ordering miss): does a proposal intersect the priority (in-scope) classes? PURE. */
const inPriority = (p, prio) =>
  (Array.isArray(p?.nice_classes) ? p.nice_classes : []).some((c) => prio.has(String(c).trim()));

// A BATCH OF SPELLINGS GOES AS THE PLANNER'S LISTS where the register takes one: exact spellings up to
// `exactOrWidth`, sound-alike ones up to `phoneticOrWidth` within the register's word budget (ruled 2026-10-09
// for sound-alikes; the exact width is the one the plan's own spelling band already uses), each spelling long
// enough for the ranked search. A spelling below that floor is its own question, and so is every name of a batch
// with an owner or on any other predicate, as before. Each list is one question with one receipt row, so a list
// that crowds or fails takes no other list down with it. PURE.
function splitBatch(p, names, capabilities) {
  const { terms: _batch, ...rest } = p;
  const single = (t) => ({ ...rest, term: t });
  const predicate = String(p?.predicate ?? "");
  const width = predicate === "exact" ? planExactOrWidth(capabilities) : predicate === "phonetic" ? planPhoneticOrWidth(capabilities) : 1;
  if (!(width >= 2) || (typeof p?.owner === "string" && p.owner.trim())) return names.map(single);
  const floor = Number(capabilities?.rankedMinLength) || 0;
  const budget = predicate === "phonetic" ? (Number(capabilities?.listWordBudget) || Infinity) : Infinity;
  const words = (t) => t.split(/\s+/).filter(Boolean).length;
  const folded = (t) => [...t.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "")].length;
  const out = [];
  let list = [];
  const close = () => { if (list.length) out.push(list.length === 1 ? single(list[0]) : { ...rest, terms: list }); list = []; };
  for (const t of names) {
    if (folded(t) < floor) { out.push(single(t)); continue; }
    if (list.length >= width || list.reduce((n, x) => n + words(x), 0) + words(t) > budget) close();
    list.push(t);
  }
  close();
  return out;
}

export function mintSupplementalEntries(axis, proposals, { existingQids = new Set(), perCall = Infinity, axisMax = Infinity, existingCount = 0, capabilities = null, priorityClasses = [] } = {}) {
  const minted = [], reused = [], rejected = [], enriched = [], narrowed = [];
  let budget = Math.max(0, axisMax - existingCount);
  // C3 — the Cl.30 SLUSH lesson: the per-axis cap rejected a coverage-relevant retry while earlier
  // out-of-priority proposals held the budget. STABLE-sort the batch by intersection with the
  // priority (in-scope) classes BEFORE budget assignment — priority proposals compete for the caps
  // first, non-priority ones keep their relative order behind them. With no cap set, which is every
  // production call, every proposal is minted whatever its order.
  const prio = new Set((priorityClasses ?? []).map((c) => String(c).trim()).filter(Boolean));
  // ONE QUESTION PER GOODS WORD where the register cannot offer alternatives in one goods clause — the
  // compiler's own rule for such a register (register-plan.mjs, goodsTextListOr). Joined, the words would
  // be intersected and the answer would narrow as the list grew; the connector refuses that shape
  // outright. Each word keeps the proposal's index, so a refusal still names the proposal it came from.
  const perWord = capabilities?.goodsTextSearch === true && capabilities?.goodsTextListOr === false;
  // ONE QUESTION PER NAME where the register has no OR at all (maxOrWidth 1) — the compiler's own width
  // for such a register. A batch of names went out as windows of one name each under ONE question, and
  // the enumerate kernel stopped the whole batch at the first name that crowded or failed, so every name
  // after it was never sent. Split, each name is its own question: its own count, its own crowd decision
  // and its own receipt row. The names of one batch still spend ONE slot of the per-call and per-axis
  // caps between them, as the batch did; `split_of` names the batch so the next call counts it once.
  const perName = Number(capabilities?.maxOrWidth) === 1;
  const indexed = (proposals ?? []).flatMap((p, i) => {
    const names = perName && Array.isArray(p?.terms) ? p.terms.map((t) => String(t ?? "").trim()).filter(Boolean) : [];
    const splitOf = names.length > 1 && names.length <= PLAN_MAX_OR_WIDTH
      ? fingerprint({ axis, predicate: String(p?.predicate ?? "default"), names: [...names].sort(), i }) : null;
    const byName = splitOf ? splitBatch(p, names, capabilities) : [p ?? {}];
    // An exact phrase this register cannot state takes its own entry, on its words in order (exactOperatorEntries).
    return byName.flatMap((b) => exactOperatorEntries(b, capabilities) ?? [b]).flatMap((q) => {
      const words = perWord && Array.isArray(q?.goods_words) ? q.goods_words.map((w) => String(w ?? "").trim()).filter(Boolean) : [];
      return words.length > 1
        ? words.map((w, k) => ({ p: { ...q, goods_words: [w] }, i, slot: `${i}:${k}`, splitOf }))
        : [{ p: q, i, slot: `${i}:0`, splitOf }];
    });
  });
  const slots = new Set();
  const ordered = prio.size
    ? [...indexed.filter(({ p }) => inPriority(p, prio)), ...indexed.filter(({ p }) => !inPriority(p, prio))]
    : indexed;
  for (const { p, i, slot, splitOf } of ordered) {
    const issue = (msg) => rejected.push({ index: i, issue: msg, proposal: compactProposal(p) });
    if (!slots.has(slot) && slots.size >= perCall) { issue(`per-call cap ${perCall} reached`); continue; }
    const predicate = String(p.predicate ?? "default");
    if (!PLAN_PREDICATES.includes(predicate)) { issue(`unknown predicate "${predicate.slice(0, 20)}" (one of: ${PLAN_PREDICATES.join(", ")})`); continue; }
    const terms = Array.isArray(p.terms) ? p.terms.map((t) => String(t ?? "").trim()).filter(Boolean) : null;
    const term = typeof p.term === "string" ? p.term.trim() : "";
    if ((terms && term) || (!terms && !term)) { issue("exactly one of term|terms is required"); continue; }
    if (terms && terms.length > PLAN_MAX_OR_WIDTH) { issue(`OR-stack ${terms.length} exceeds the ${PLAN_MAX_OR_WIDTH}-name bound — split the proposal, never rely on chunk-rescue`); continue; }
    if (terms && terms.some((t) => t.length > PLAN_MAX_NAME_LENGTH)) { issue(`a term exceeds ${PLAN_MAX_NAME_LENGTH} chars`); continue; }
    if (!terms && term.length > PLAN_MAX_NAME_LENGTH) { issue(`term exceeds ${PLAN_MAX_NAME_LENGTH} chars`); continue; }
    const nice = (Array.isArray(p.nice_classes) ? p.nice_classes : []).map((c) => String(c).trim()).filter((c) => /^\d+$/.test(c));
    if (!nice.length) { issue("nice_classes must be a non-empty numeric list (an unscoped all-class sweep is forbidden)"); continue; }
    if (p.when != null) { issue("supplemental entries never carry `when` guards"); continue; }
    // F1 — `owner` is a SCOPE FIELD on a mark-text proposal (the owner×term intersection slice, the
    // watchlist-coverage answer). A bare owner sweep stays predicate:"owner" with the owner name as
    // its term — an owner field ON that predicate would be the same value twice, so it is rejected
    // rather than guessed about.
    const owner = typeof p.owner === "string" ? p.owner.trim() : "";
    if (p.owner != null && !owner) { issue("owner, when present, must be a non-empty string"); continue; }
    if (owner && predicate === "owner") { issue(`predicate "owner" carries the owner name as its term — the owner scope field rides a MARK-TEXT predicate ({predicate:"default", term:"WAVO", owner:"…"})`); continue; }
    // ── romanization (2026-07-30 review round — the enforcement-without-invitation fix) ────────────
    // Half the live incident's non-Latin deferrals were supp: entries, because the guard's remediation
    // ("supply the romanisation on the entry's romanizedTerms") pointed at a field this proposing
    // surface could not set. The proposal now states it, validated by the SAME vocabulary as the
    // manifest's (script-form.mjs): plain ASCII, on a single non-Latin term only — an OR-stack is
    // chunked, never substituted, and an owner name rides its own rules. Rejections teach in-turn
    // (deterministic qids make the corrected re-proposal free).
    const romanRaw = typeof p.romanization === "string" ? p.romanization.trim() : "";
    if (p.romanization != null && !romanRaw) { issue("romanization, when present, must be a non-empty string"); continue; }
    let romanizedTerms = null;
    if (romanRaw) {
      if (terms) { issue("an OR-stack proposal cannot carry a romanization — one member's Latin form must never substitute a whole chunk's names; propose the non-Latin member as its own single-term entry"); continue; }
      if (predicate === "owner") { issue("a romanization never rides an owner sweep — owner names ride their own field and their own rules"); continue; }
      const refusal = romanizationRefusal(romanRaw);
      if (refusal) { issue(`romanization rejected: ${refusal}`); continue; }
      if (!isNonLatinTerm(term)) { issue(`a romanization belongs ONLY on a non-Latin term — "${term.slice(0, 40)}" is already Latin script, so this romanization transliterates a DIFFERENT string; drop it or fix the term`); continue; }
      romanizedTerms = romanizationSpellings(romanRaw);
    }
    // THE GOODS NARROWING, validated where every other field is. Whole words or short phrases as a
    // specification writes them; a wildcard is a hard refusal on this field at the register, and an
    // operator word inside an item is stripped downstream by the shared reader, so nothing here needs
    // to invent a second rule for either.
    const goodsWords = (Array.isArray(p.goods_words) ? p.goods_words : (typeof p.goods_words === "string" ? [p.goods_words] : []))
      .map((w) => String(w ?? "").trim()).filter(Boolean);
    if (p.goods_words != null && !goodsWords.length) { issue("goods_words, when present, must carry at least one word"); continue; }
    if (goodsWords.some((w) => /[*?]/.test(w))) { issue("a goods word carries a wildcard, which this register refuses on that field"); continue; }
    if (goodsWords.length && predicate === "owner") { issue("goods_words narrows a MARK-TEXT question; on predicate:owner the owner name is the term"); continue; }
    const term_literal = p.term_literal === true;
    // A1 — the same term-shape/term-predicate lint the plan freeze enforces, at the PROPOSAL seam:
    // the model gets the reason IN-TURN (rejected[]) and can re-propose the mark-shaped term — a
    // label or a wildcard-under-exact never becomes a frozen qid in the first place.
    const shapeIssues = entryTermIssues({ predicate, ...(terms ? { terms } : { term }), term_literal });
    if (shapeIssues.length) { issue(shapeIssues[0].issue); continue; }
    // ── A5 (addendum 2026-07-30): SCREEN BEFORE DISPATCH, against the test that produced the
    // original deferral ───────────────────────────────────────────────────────────────────────────
    //
    // The corrective cycle exists to REMOVE deferrals. On the 2026-07-30 evidence run it produced
    // them: six of the eight qids still deferred at the end had been proposed by the corrective cycle
    // itself, every one refused for the identical reason the deferral it was answering had been
    // refused for — the provider's index cannot hold that script. 277 seconds and a paid turn spent
    // manufacturing more of the thing the pass was there to clear.
    //
    // The refusal is DETERMINISTIC and client-side: the executor's own `nativeScriptIndexGap` decides
    // it from the declared capability contract, before any request is built. So the mint runs the SAME
    // test here, one seam earlier, and the answer arrives IN-TURN in rejected[] where the model can act
    // on it — instead of one paid dispatch later as a band block nobody can fix.
    //
    // Screen, then ENRICH: this fires only when no usable `romanization` was supplied. gave the
    // proposal surface that field (the enforcement-without-invitation fix), so the rejection names the
    // remedy the proposer can actually apply, and a re-proposal carrying it mints and executes — the
    // rescue path stays wide open. It is never "reject non-Latin proposals": on a provider that
    // declares a native-script index the gap is null and nothing here fires at all.
    //
    // Deliberately NOT extended to the owner×term gap: that one is minted `unsupported` on purpose
    // (below), because there the gap itself is the finding and it belongs on the coverage record.
    //
    // Mark text only, exactly like queryMarkTerms at the executor seam: owner names ride their own
    // field and their own rules, and a non-Latin owner name is a different question from a non-Latin mark.
    // With NO capability contract in hand there is no deterministic answer to screen against, so the
    // mint stays out of it and the executor's own guard decides (fail-loud, unchanged).
    const screenTerms = (!capabilities || predicate === "owner") ? [] : (romanizedTerms?.length ? romanizedTerms : (terms ?? [term]));
    const scriptGap = nativeScriptIndexGap(capabilities, screenTerms);
    if (scriptGap) {
      // THE REMEDY MUST BE FOLLOWABLE (2026-07-31 review round). "Supply it as this proposal's
      // `romanization` field and re-propose" is a DEAD END on an OR-stack: the romanization guard
      // above refuses a `terms` proposal outright ("an OR-stack proposal cannot carry a
      // romanization"), so a model that does exactly what it was told earns a second, guaranteed
      // rejection — and on a mixed stack the Latin members the provider WOULD have answered are
      // lost with it. The stack's remedy is the SPLIT the other guard already names, given here
      // directly, so one corrected re-proposal clears it.
      if (terms) {
        const native = terms.filter((t) => isNonLatinTerm(t));
        const latin = terms.filter((t) => !isNonLatinTerm(t));
        issue(`${scriptGap} This is an OR-stack, so the romanisation cannot ride it — one member's Latin form must never substitute a whole chunk's names. SPLIT it instead, in one re-proposal: ` +
          (latin.length ? `keep ${JSON.stringify(latin)} as ${latin.length > 1 ? "this OR-stack" : "a single-term entry"} (the provider answers ${latin.length > 1 ? "them" : "it"} as-is), and ` : "") +
          `propose ${native.map((t) => JSON.stringify(t.slice(0, 40))).join(", ")} as ${native.length > 1 ? "their own single-term entries, each" : "its own single-term entry"} carrying the "romanization" field. Re-proposing the stack unchanged, or with a romanization added to it, would only re-derive a refusal.`);
        continue;
      }
      issue(`${scriptGap} Supply it as this proposal's "romanization" field and re-propose — the identical query then mints and executes. Proposing it again unchanged would only re-derive the same refusal.`);
      continue;
    }
    const regions = (Array.isArray(p.regions) ? p.regions : []).map((r) => String(r).trim()).filter(Boolean);
    // ── item 19 — SCREEN AGAINST EVERY DETERMINISTIC REFUSAL, not just the script one ───────────────
    //
    // The A5 screen above proved the principle on one class: a refusal the executor will reach
    // client-side, from the declared capability contract, before any request is built, can be reached
    // here instead — one seam earlier, in-turn, where the model can act on it. The corrective cycle
    // exists to REMOVE deferrals and was manufacturing them, six of eight on the evidence run.
    //
    // But the script gap was never the only such class. A region the provider's office vocabulary does
    // not hold is refused by exactly the same kind of test (resolveRegions → uncoveredJurisdictionReason),
    // reaches the same dead end, and costs the same paid turn to discover. Screening it here closes the
    // class rather than the instance, which is what the A5 finding taught.
    //
    // The bound is unchanged and it is what keeps this honest: only refusals that are DETERMINISTIC and
    // CLIENT-SIDE may be screened. A transient provider error must still ride the repair ladder — a
    // screen that pre-empted those would turn a retryable failure into a permanent gap. And with no
    // capability contract in hand there is nothing to screen against, so the mint stays out of it and
    // the executor's own guard decides, exactly as before.
    //
    // Still deliberately NOT screened: the owner×term composition gap, which is minted `unsupported` on
    // purpose because there the gap itself is the finding and belongs on the coverage record.
    if (capabilities && regions.length) {
      const { deferred: uncovered } = resolveRegions(regions, capabilities);
      if (uncovered.length === regions.length) {
        issue(`every region on this proposal is outside the active register provider's office vocabulary `
          + `(${uncovered.map((d) => d.jurisdiction).join(", ")}), so the query cannot be expressed at all and would be `
          + `deferred unexecuted one dispatch from now. Propose it against a region the provider covers, or leave the `
          + `territory to the coverage ledger as a disclosed gap — re-proposing it unchanged would only re-derive this refusal.`);
        continue;
      }
      if (uncovered.length) {
        // A PARTIAL gap is not a refusal: the covered regions are a real query and the uncovered ones
        // are a coverage row. Narrow rather than reject — rejecting would lose the searchable half,
        // which is the same "one member takes the whole stack down" failure the OR-stack split above fixes.
        const covered = regions.filter((r) => !uncovered.some((d) => d.jurisdiction === String(r).toUpperCase()));
        narrowed.push({ index: i, kept: [...covered], dropped: uncovered.map((d) => d.jurisdiction),
          issue: `narrowed to ${JSON.stringify(covered)} — ${uncovered.map((d) => d.jurisdiction).join(", ")} `
            + `${uncovered.length > 1 ? "are" : "is"} outside the active register provider's office vocabulary and `
            + `${uncovered.length > 1 ? "stay" : "stays"} a disclosed coverage gap. The proposal still runs on what the provider covers.`,
          proposal: compactProposal(p) });
        regions.length = 0;
        for (const r of covered) regions.push(r);
      }
    }
    // A CONTAINS-FORM PROPOSAL ON A TERM SHORTER THAN THE REGISTER'S FLOOR is asked on the exact form,
    // the rule the compiler applies to its own goods-narrowed questions and saturation probes: the
    // register refuses the contains form for a term that short, so the question as proposed would come
    // back as an error rather than an answer. Same classes, goods words and scope, one entry for one,
    // and the entry says so. Decided BEFORE the fingerprint, so the qid names the question actually
    // asked. A stack is switched only when every member is below the floor; a mixed stack keeps the
    // form the model chose, and its short members are refused and disclosed on their own.
    let askedPredicate = predicate;
    let substituted = null;
    if (predicate === "default") {
      const subs = (terms ?? [term]).map((t) => containsFormSubstitution(t, capabilities));
      if (subs.length && subs.every(Boolean)) { askedPredicate = "exact"; substituted = subs[0]; }
    }
    const anchor = terms ? terms[0] : term;
    // The fingerprint (⇒ the qid) deliberately EXCLUDES the romanization: the qid names the QUESTION
    // (which term, which predicate, which scope) and the romanisation is carriage, not a different
    // question. Including it would mint a DUPLICATE entry when the model re-proposes the same term
    // with the Latin form added — the exact wedge shape the regions inheritance above exists to kill.
    // Instead a re-proposal that adds a romanisation to a stored bare qid ENRICHES it (below), the
    // same field-level, never-term-changing merge extendRegisterPlan applies to the dictated plan.
    // …and it deliberately INCLUDES the goods narrowing, for the opposite reason. A goods-limited
    // re-ask of a crowded question is the same term, predicate, classes and scope — it differs only by
    // what the filings must cover. Excluded, it would mint the crowd's own qid and be read as a
    // re-proposal of the question it exists to replace, so the first move against a crowd would
    // silently become no move at all.
    const fp = String(fingerprint({ predicate: askedPredicate, term: term || null, terms: terms || null, nice_classes: nice, regions,
      ...(owner ? { owner } : {}), ...(goodsWords.length ? { goods: [...goodsWords].sort() } : {}) })).replace(/^fnv1a:/, "");
    const qid = `supp:${axis}:${askedPredicate}:${slug(anchor)}:${fp.slice(0, 8)}`;
    if (existingQids.has(qid) || minted.some((e) => e.qid === qid)) {
      reused.push(qid);
      if (romanizedTerms && existingQids.has(qid)) enriched.push({ qid, term, romanizedTerms });
      continue;
    }
    if (!slots.has(slot)) {
      if (budget <= 0) { issue(`per-axis cap ${axisMax} reached — assess whether an existing supplemental already covers this`); continue; }
      budget -= 1;
    }
    slots.add(slot);
    const entry = {
      qid, axis, predicate: askedPredicate,
      ...(substituted ? { contains_substituted: substituted } : {}),
      ...(p.exact_substituted ? { exact_substituted: p.exact_substituted } : {}),
      ...(terms ? { terms } : { term }),
      ...(romanizedTerms ? { romanizedTerms } : {}),
      ...(owner ? { owner } : {}),
      // Carried as `goods_text`, the field the plan and every connector already speak — the tool calls
      // it `goods_words` because that is what the manual and the manifest call it to the model.
      ...(goodsWords.length ? { goods_text: goodsWords } : {}),
      // What this question REPLACED. The ledger shows the crowd and its narrowing together, each with
      // its own count, so a crowd never reads as a question nobody answered.
      ...(typeof p.narrows === "string" && p.narrows.trim() ? { narrows: p.narrows.trim().slice(0, 200) } : {}),
      ...(term_literal ? { term_literal: true } : {}),
      nice_classes: nice, regions,
      expected_kind: predicate === "owner" ? "count" : "enumerate",   // an owner's name alone is crowd context: counted, never read as a portfolio
      origin: "supplemental",
      ...(splitOf ? { split_of: splitOf } : {}),
      ...(typeof p.rationale === "string" && p.rationale.trim() ? { rationale: p.rationale.trim().slice(0, 200) } : {}),
    };
    // F1 — an owner×term slice on a provider that cannot intersect them is minted as an UNSUPPORTED
    // entry (→ the executor's deferred lane → a disclosed coverage row), exactly like a missing
    // predicate at compile time. Never rejected (the gap belongs on the record) and never silently
    // widened into an owner-less sweep.
    // …and a goods narrowing on a register that cannot search goods text is the same kind of gap, with
    // the compiler's own reason (goodsTextGap): recorded, never run on the class alone, which would ask the
    // crowd the narrowing exists to cut.
    const gap = ownerIntersectionGap(entry, capabilities) ?? goodsTextGap(entry, capabilities);
    if (gap) { entry.unsupported = true; entry.unsupported_reason = gap; }
    minted.push(entry);
  }
  return { minted, reused, rejected, enriched, narrowed };
}

/** The per-axis cap's count of what is already on file: the names of one split batch are one slot. PURE. */
export function supplementalSlots(entries) {
  const batches = new Set();
  let n = 0;
  for (const e of (entries ?? [])) {
    if (e?.split_of) { if (!batches.has(e.split_of)) { batches.add(e.split_of); n += 1; } }
    else n += 1;
  }
  return n;
}

/**
 * Append mint-rejection rows to a supplemental-plan doc's `rejected[]` (append-only, beside
 * entries[] — one sidecar per axis holds BOTH what folded into the plan and what died at the seam,
 * so no proposal ever evaporates in a tool response again). Returns a NEW doc. PURE.
 */
export function withRejected(supp, rejected, { ts = null, origin = "propose-tool" } = {}) {
  if (!rejected?.length) return supp;
  const rows = rejected.map((r) => ({
    ts, origin, issue: String(r?.issue ?? "rejected").slice(0, 300),
    ...(r?.proposal ? { proposal: r.proposal } : {}),
  }));
  return { ...supp, rejected: [...(Array.isArray(supp?.rejected) ? supp.rejected : []), ...rows] };
}

// — NO CREDENTIAL PARAMETER. This took a credential first and threaded it, untouched, into the
// injected `executePlan` below. Every caller passed a secret into it: AUTH objects (euipo, free-tier,
// uspto-local), a raw API key (clarivate, signa), a session cookie (corsearch). Five discarded it in a
// `_auth` wrapper and corsearch did NOT — so one live cookie really did travel through this kernel, in
// a parameter whose name said session key, and a future `log(...)` here would have leaked it.
//
// DROPPED rather than renamed: a parameter named `auth` still accepts a credential from whoever wires
// the seventh provider. The executor is now bound at each server, where the secret already lives and
// never leaves. driver/test/no-credential-rides-the-supplemental-mint.test.mjs holds the line.
export async function proposeSupplemental(params, tctx, deps) {
  const { executePlan } = deps;
  const axis = String(params?.axis ?? "").trim();
  const outPath = String(params?.output_path ?? "");
  const proposals = Array.isArray(params?.proposals) ? params.proposals : null;
  if (!axis || !outPath || !proposals || !proposals.length)
    return { type: "text", text: "ERROR: axis, output_path and a non-empty proposals[] are all required." };
  // The supplemental plan is written beside the band, so the band path must be this run's before anything is written.
  const runOf = runDriverDirOf(tctx?.recordLog);
  if (runOf && pathInRun(dirname(runOf), outPath) === null)
    return { type: "text", text: "ERROR: output_path is outside this run's folder. Use the band path the driver gave you." };

  const suppPath = join(dirname(outPath), `${axis}-supplemental-plan.json`);
  // ── the supplemental plan INHERITS the frozen plan's regions (review findings 4/12) ───────────────
  // `regions` is optional on a proposal, and on corsearch omitting it is a harmless worldwide sweep —
  // so omitting it is the model's natural habit and neither the tool schema nor the skill said
  // otherwise. On a provider whose regions[] is MANDATORY, every such proposal became a permanent
  // error:true / MISSING band block: the qid is persisted to this file, folded into the run plan at
  // fan-in, preserved by the executor's merge (no later call owns it), and a corrected re-proposal
  // mints a DIFFERENT qid because regions are part of the fingerprint — so one reasonable model call
  // wedged the whole axis into the honest-fail ladder, permanently.
  // The plan-level `regions` here is the matter's territorial scope, read from the run's own FROZEN
  // plan (siblings by construction: <run>/register-units/<axis>-band.json and
  // <run>/_driver/register-plan.json — the same relative resolution driver/verify.mjs uses). The
  // execute-plan kernel fills every entry that declares none from the plan's regions, on every provider
  // (withPlanRegions). A proposal that DOES declare regions is untouched, and qid fingerprints are
  // unchanged.
  let planRegions = [], planClasses = [], house = null, bound = { addedClasses: [], addedClassQuestions: [] }, scriptMarkets = null, scriptQuestionsAsked = [];
  try {
    const frozen = readJson(paths(dirname(dirname(outPath))).registerPlan);
    house = houseElementOf(frozen);
    bound = addedClassBound(frozen);
    if (Array.isArray(frozen?.script_markets)) { scriptMarkets = frozen.script_markets; scriptQuestionsAsked = Array.isArray(frozen?.script_questions_asked) ? frozen.script_questions_asked : []; }
    planRegions = (Array.isArray(frozen?.regions) ? frozen.regions : []).map((r) => String(r).trim()).filter(Boolean);
    // C3 — the frozen plan's own class list is the priority set: proposals intersecting it compete
    // for any cap a caller sets first (mintSupplementalEntries stable-sorts; this tool sets none).
    planClasses = (Array.isArray(frozen?.nice_classes) ? frozen.nice_classes : []).map((c) => String(c).trim()).filter(Boolean);
  } catch { /* no frozen plan (a bare-band test/legacy layout) — proposals then supply their own regions */ }

  let supp = { schema: "register-plan/1", plan_version: 1, derived_from: { job_key: `supplemental:${axis}`, variants_fingerprint: "supplemental" }, regions: planRegions, entries: [] };
  if (existsSync(suppPath)) {
    try {
      const prior = readJson(suppPath);
      if (prior && Array.isArray(prior.entries)) supp = { ...prior, regions: (Array.isArray(prior.regions) && prior.regions.length) ? prior.regions : planRegions };
    } catch { /* a torn supplemental file is rebuilt — minted qids are deterministic, nothing is lost */ }
  }
  // ── THE CLIENT'S OWN ELEMENT IS LEFT OUT BEFORE ANYTHING RUNS ───────────────────────────────────
  //
  // This tool EXECUTES what it mints, before the fold adds it to the plan, so the fold's own exclusion
  // (`houseElementOf` in register-plan.mjs) comes too late here: the query would already have run. On
  // the first live run that proposed an exclusion, this session proposed an exact search on the bare
  // house element the compile had set aside. The same rule is applied here, before the mint. Not a
  // rejection: rejected[] becomes an OPEN ask on the report, and the element is not an open question.
  const excludedHouse = [];
  const offered = [];
  for (const p of proposals) {
    const kept = house ? withoutHouseElementTerms({ ...(p ?? {}), predicate: String(p?.predicate ?? "default") }, house) : p;
    if (!kept) { excludedHouse.push(String(p?.term ?? p?.terms?.[0] ?? "")); continue; }
    offered.push(kept === p || !Array.isArray(kept.terms) ? p : { ...p, terms: kept.terms });
  }
  // ── AN ADDED CLASS TAKES ONE QUESTION, THE IDENTICAL MARK, AND THE PLAN ALREADY ASKS IT ─────────────────────
  //
  // The frame may add a class the client's goods reach, and the plan compiler asks one question there: the identical
  // mark (the bounded class widening, ruled 2026-09-21). The re-sweep keeps to that bound (deriveDirectiveRemedy); this
  // tool did not, so on a test run of a crowded matter the review's send-back asked script and sound-alike questions in
  // an added class. The same bound applies here, before the mint: an added class comes off a proposal that also names
  // an instructed one; a proposal naming only added classes becomes the plan's own question there, which the held
  // answers then serve; and one in an added class the plan asks nothing in is left out. Like the client's own element,
  // a question left out here is not an open question, so it does not reach rejected[].
  const excludedAddedClass = [];
  const bounded = [];
  const added = new Set(bound.addedClasses);
  for (const p of offered) {
    const classes = Array.isArray(p?.nice_classes) ? p.nice_classes : [];
    if (!added.size || !classes.some((c) => added.has(String(c).trim()))) { bounded.push(p); continue; }
    const b = boundAddedClasses({ terms: [], nice_classes: classes.map((c) => String(c).trim()), regions: [] }, bound.addedClasses, bound.addedClassQuestions);
    if (!b) { excludedAddedClass.push(String(p?.term ?? p?.terms?.[0] ?? "")); continue; }
    if (b.identicalOnly) { bounded.push(...b.questions.map((q) => ({ ...q, ...(p?.rationale ? { rationale: p.rationale } : {}) }))); continue; }
    const keep = new Set(b.nice_classes);
    bounded.push({ ...p, nice_classes: classes.filter((c) => keep.has(String(c).trim())) });
  }
  // ── ONE SCRIPT QUESTION PER MARKET ON THE PLAN'S LIST, PUT TO THAT MARKET'S OFFICES ───────────────────────
  // The plan compiles a script form only for a market on its list whose buyers read that script, one per script the
  // market reads (compileRegisterPlan). A worker's own script proposal is held to the same rule: it is asked only where a
  // market on the list has no question in its script yet, in that market's offices, and otherwise left out, as the
  // client's own element is. A script form an earlier call on this axis asked holds its markets' places, and proposing
  // it again asks the same question, in the same offices. A plan compiled with no market list records none, and the
  // proposal goes as written.
  //
  // THE ORDER OF A CALL'S PROPOSALS DECIDES NOTHING EITHER, as on the plan (formsBesideQuestions). A form that comes
  // after another of its script in the same call goes out in that one's request, where the two ask the same thing
  // otherwise and the request holds both; and a form the mint refuses takes no market's place from one it accepts.
  const excludedScript = [];
  const scripted = [];
  const askedKeys = [...scriptQuestionsAsked];
  const marketsOfForm = new Map(), scriptsAskedIn = new Map();
  const askIn = (term) => {
    if (marketsOfForm.has(term)) return marketsOfForm.get(term);
    const [a] = scriptQuestionsByMarket([term], scriptMarkets, { taken: askedKeys }).asked;
    if (!a) return null;
    askedKeys.push(...a.keys);
    scriptsAskedIn.set(term, a.keys.map((k) => k.split(":")[1]));
    marketsOfForm.set(term, a.markets);
    return a.markets;
  };
  // Every form is keyed as the mint writes it, trimmed: a form proposed with spaces around it is the same form.
  if (scriptMarkets) for (const e of supp.entries) { const t = String(e?.term ?? "").trim(); if (t && isNonLatinTerm(t)) askIn(t); }
  const hasPlace = (term) => marketsOfForm.has(term) || scriptQuestionsByMarket([term], scriptMarkets, { taken: askedKeys }).asked.length > 0;
  // What a proposal asks besides its form and its markets, which the market rule sets. One proposal can mint several
  // questions, one per goods word, so it is read off all of them.
  const askOf = (e) => JSON.stringify([e.predicate, e.nice_classes, e.goods_text ?? null, e.owner ?? null]);
  const askedHere = [];   // this call's script questions, each with the later forms of its script
  for (const p of bounded) {
    const term = String(p?.term ?? "").trim();
    if (!scriptMarkets || !term || !isNonLatinTerm(term)) { scripted.push(p); continue; }
    const sound = mintSupplementalEntries(axis, [{ ...p, regions: [] }], { capabilities: deps.capabilities ?? null }).minted;
    if (!sound.length && hasPlace(term)) { scripted.push(p); continue; }   // the mint below refuses it, with its reason
    const markets = askIn(term);
    if (!markets) {
      const scripts = nonLatinScriptsOf(term), asks = sound.map(askOf).join();
      const q = sound.length ? askedHere.find((x) => x.asks.join() === asks && scriptsAskedIn.get(x.lead.term).some((s) => scripts.includes(s))) : null;
      if (q) q.forms.push(sound[0]); else excludedScript.push(term);
      continue;
    }
    if (sound.length) askedHere.push({ lead: sound[0], asks: sound.map(askOf), forms: [] });
    const offices = deps.capabilities ? resolveRegions(markets, deps.capabilities).regions : markets;
    scripted.push(offices.length ? { ...p, regions: offices } : p);
  }
  const existingQids = new Set(supp.entries.map((e) => e.qid));
  let { minted, reused, rejected, enriched, narrowed } = scripted.length ? mintSupplementalEntries(axis, scripted,
    { existingQids, capabilities: deps.capabilities ?? null, priorityClasses: planClasses }) : { minted: [], reused: [], rejected: [], enriched: [], narrowed: [] };
  // The later forms join the question this call minted, as many as one request holds. A form left over is left out, as it
  // was before; so is every one behind a question that was already on file, whose answer stands.
  const askedBeside = {};
  for (const { lead, asks, forms } of askedHere) {
    if (!forms.length) continue;
    const questions = new Set(minted.filter((e) => e.term === lead.term && asks.includes(askOf(e))).map((e) => e.qid));
    const romanOf = new Map([lead, ...forms].map((f) => [f.term, f.romanizedTerms]));
    const fits = !questions.size ? [] : scriptFormsOnTheWire(deps.capabilities ?? null, ({ term }) => ({ romanizedTerms: romanOf.get(term) })).beside(lead.term, forms.map((f) => f.term));
    excludedScript.push(...forms.map((f) => f.term).filter((t) => !fits.includes(t)));
    if (!fits.length) continue;
    const also = fits.map((term) => ({ term, ...(romanOf.get(term) ? { romanizedTerms: romanOf.get(term) } : {}) }));
    minted = minted.map((e) => (questions.has(e.qid) ? { ...e, also } : e));
    for (const qid of questions) askedBeside[qid] = fits;
  }
  const leftOut = { ...(excludedHouse.length ? { excluded_house_element: excludedHouse } : {}), ...(excludedAddedClass.length ? { excluded_added_class: excludedAddedClass } : {}),
    ...(excludedScript.length ? { excluded_script: excludedScript } : {}), ...(Object.keys(askedBeside).length ? { asked_beside: askedBeside } : {}) };
  if (!scripted.length)
    return { type: "text", text: JSON.stringify({ minted: [], reused: [], rejected: [], excluded_house_element: excludedHouse, ...leftOut, executed: false }, null, 2) };

  // ── ONE ANSWER PER QUESTION PER RUN (held-answers.mjs) ───────────────────────────────────────────
  // A question another worker or pass has already answered gets that answer, and one the run has decided not to ask
  // gets that decision: it is not minted, not run, and costs no call. A failed answer is no answer, so it is asked again.
  const held = [];
  try {
    const runDir = dirname(dirname(outPath));
    const index = heldAnswers(runDir, { planRegions, withheld: readWithheldFamilies(runDir) });
    if (index.size) {
      const fresh = [];
      for (const e of minted) {
        const h = index.get(questionKey(e, planRegions));
        if (!h || h.qid === e.qid) { fresh.push(e); continue; }
        held.push({ question: compactProposal(e), decision: h.decision, ...(h.qid ? { answered_by: h.qid, axis: h.axis } : {}),
          ...(h.block ? { state: h.block.state ?? null, total_hits: h.block.total_hits ?? null,
            count: h.block.count ?? (Array.isArray(h.block.records) ? h.block.records.length : null), records_preview: preview(h.block.records) } : {}) });
      }
      minted = fresh;
    }
  } catch { /* the held index is an economy: without it every question is asked as before */ }

  // Field-level romanisation enrichment of a REUSED qid (2026-07-30 review round): the natural retry —
  // a bare non-Latin proposal deferred at the wire, the model re-proposes it WITH the romanisation —
  // reuses the same deterministic qid, and without this the stored bare entry re-executed verbatim and
  // deferred again, permanently (the regions-wedge shape). Strictly additive and never term-changing:
  // only an entry that LACKS the field, for the exact same single term, gains it — then the re-execution
  // below reads the persisted file and the slice becomes answerable.
  let enrichedQids = [];
  const conflicts = [];
  for (const en of enriched ?? []) {
    const i = supp.entries.findIndex((x) => x?.qid === en.qid);
    if (i === -1) continue;
    const e = supp.entries[i];
    if (Array.isArray(e.romanizedTerms) && e.romanizedTerms.length) {
      // NEVER re-rolled (monotone) — but never SILENT either (post-merge audit 2 (b)): a re-proposal
      // carrying a DIFFERENT romanisation for this reused qid is the model correcting — or
      // contradicting — the stored Latin form, and swallowing it here left the wrong-form
      // substitution invisible for the rest of the run: the stored spelling keeps executing, the
      // response says only `reused`, and no surface records that the model now believes another
      // form. The stored form still wins (a tool response must not re-roll a frozen carriage), but
      // the disagreement surfaces in the response (`conflict[]`) AND persists in the sidecar
      // (conflicts[], append-only beside rejected[]) so judgment can weigh the substitution.
      if (JSON.stringify(en.romanizedTerms) !== JSON.stringify(e.romanizedTerms))
        conflicts.push({ qid: en.qid, stored: e.romanizedTerms, proposed: en.romanizedTerms });
      continue;
    }
    if (e.term !== en.term || Array.isArray(e.terms) || e.predicate === "owner") continue;
    supp = { ...supp, entries: supp.entries.map((x, j) => (j === i ? { ...x, romanizedTerms: en.romanizedTerms } : x)) };
    enrichedQids.push(en.qid);
  }

  // Persist when there is something new to persist OR when the file on disk predates the regions
  // inheritance above — the executor reads suppPath FROM DISK, so an in-memory-only backfill would
  // leave a reused-qid re-execution running region-less again.
  const staleOnDisk = existsSync(suppPath) && planRegions.length && !(() => {
    try { const d = readJson(suppPath); return Array.isArray(d?.regions) && d.regions.length; }
    catch { return false; }
  })();
  // PR-6 (C1 — persist what evaporates): rejections used to live ONLY in this tool's response text.
  // They are questions the run asked itself that never ran — the ask ledger needs the record, so the
  // sidecar carries an append-only rejected[] beside entries[] (foldSupplementalProposals reads only
  // entries[]; the fold/executor path is untouched).
  if (minted.length || rejected.length || staleOnDisk || enrichedQids.length || conflicts.length) {
    const ts = new Date().toISOString();
    supp = withRejected({ ...supp, plan_version: (supp.plan_version ?? 1) + (minted.length || enrichedQids.length ? 1 : 0), entries: [...supp.entries, ...minted] },
      rejected, { ts, origin: "propose-tool" });
    // Romanisation-conflict notes (audit 2 (b)) are append-only beside rejected[], same doctrine: a
    // question the run asked itself (which Latin form IS this term?) must never live only in one tool
    // response. entries[] is untouched — the fold/executor path reads only entries[].
    if (conflicts.length)
      supp = { ...supp, conflicts: [...(Array.isArray(supp.conflicts) ? supp.conflicts : []),
        ...conflicts.map((c) => ({ ts, origin: "propose-tool", ...c }))] };
    mkdirSync(dirname(suppPath), { recursive: true });
    writeFileSync(`${suppPath}.tmp`, JSON.stringify(supp, null, 2) + "\n");
    renameSync(`${suppPath}.tmp`, suppPath);
  }

  // A question this worker re-proposes that already holds an answer is not run again: the answer stands. One with no
  // answer, a failed one, one whose slice the run took out of the band because a check could not prove it ran
  // (shared/slices-taken-out.mjs), or one this call enriched or gave its markets runs as before.
  let reusedHeld = [];
  try {
    const own = new Map();
    const { blocks } = bandWithSlicesOut(readJson(outPath), slicesTakenOutByAxis(dirname(dirname(outPath))).get(axis));
    for (const b of blocks) if (b?.qid) own.set(String(b.qid), b);
    reusedHeld = reused.filter((q) => { const b = own.get(String(q)); return b && b.error !== true && !enrichedQids.includes(q) && !staleOnDisk; });
  } catch { reusedHeld = []; }
  const qids = [...minted.map((e) => e.qid), ...reused.filter((q) => !reusedHeld.includes(q))];
  let summary = null;
  if (qids.length) {
    const r = await executePlan({ plan_path: suppPath, axis, output_path: outPath, qids }, tctx);
    const text = r && typeof r === "object" ? (r.text ?? "") : String(r ?? "");
    if (!text || text.startsWith("ERROR")) {
      return { type: "text", text: JSON.stringify({ minted: minted.map((e) => e.qid), reused, ...(enrichedQids.length ? { enriched: enrichedQids } : {}), ...(conflicts.length ? { conflict: conflicts } : {}), rejected, ...leftOut, ...(narrowed.length ? { narrowed } : {}), executed: false, error: text.slice(0, 300) || "executor returned nothing" }, null, 2) };
    }
    try { summary = JSON.parse(text); } catch { summary = { raw: text.slice(0, 300) }; }
  }

  // A FOLLOW-UP THE RUN'S SAFETY NET DID NOT SEND never ran and has no answer (follow-up-searches.mjs). One minted by this
  // call leaves the plan the fold reads, so it is never taken for a planned question that went missing, and is
  // kept as a question not asked: a rejected[] row, which the ask ledger keeps open. One that ran before keeps its
  // place and its answer.
  const outstanding = Array.isArray(summary?.outstanding) ? summary.outstanding.map(String) : [];
  const mintedHere = new Map(minted.map((e) => [e.qid, e]));
  const refusedHere = outstanding.filter((q) => mintedHere.has(q));
  if (refusedHere.length) {
    let cur = supp;
    try { cur = readJson(suppPath); } catch { /* the in-memory plan is what was written */ }
    const gone = new Set(refusedHere);
    cur = withRejected({ ...cur, entries: (Array.isArray(cur?.entries) ? cur.entries : []).filter((e) => !gone.has(e?.qid)) },
      // The markets and goods ride on the row: the ask ledger keeps one ask per (issue, proposal), and the compact
      // proposal alone would fold the same question refused for several markets into one ask naming none.
      refusedHere.map((q) => { const e = mintedHere.get(q); return { issue: OUTSTANDING_REASON, proposal: { ...compactProposal(e),
        ...(Array.isArray(e?.regions) && e.regions.length ? { regions: e.regions.map(String).slice(0, 200) } : {}),
        ...(Array.isArray(e?.goods_text) && e.goods_text.length ? { goods_text: e.goods_text.map((g) => String(g).slice(0, 80)).slice(0, 20) } : {}) } }; }),
      { ts: new Date().toISOString(), origin: "propose-tool" });
    mkdirSync(dirname(suppPath), { recursive: true });
    writeFileSync(`${suppPath}.tmp`, JSON.stringify(cur, null, 2) + "\n");
    renameSync(`${suppPath}.tmp`, suppPath);
  }

  // read the results BACK FROM THE BAND — the reasoning payload is never model-transcribed
  const results = {};
  try {
    const band = readJson(outPath);
    const blocks = Array.isArray(band) ? band : [];
    for (const b of blocks) {
      if (!b || typeof b !== "object" || !b.qid || !(qids.includes(b.qid) || reusedHeld.includes(b.qid))) continue;
      results[b.qid] = {
        state: b.state ?? null,
        total_hits: b.total_hits ?? null,
        count: b.count ?? (Array.isArray(b.records) ? b.records.length : null),
        ...(b.term_counts ? { term_counts: b.term_counts } : {}),
        ...(b.class_counts ? { class_counts: b.class_counts } : {}),
        ...(b.reason ? { reason: String(b.reason).slice(0, 300) } : {}),
        ...(b.error ? { error: true } : {}),
        records_preview: preview(b.records),
      };
    }
  } catch { /* band unreadable — the executor summary still crosses */ }

  return { type: "text", text: JSON.stringify({ minted: minted.map((e) => e.qid).filter((q) => !refusedHere.includes(q)), reused, ...(enrichedQids.length ? { enriched: enrichedQids } : {}), ...(conflicts.length ? { conflict: conflicts } : {}), rejected, ...(outstanding.length ? { outstanding } : {}), ...(held.length ? { held } : {}), ...(outstanding.length || held.some((h) => h.decision === "outstanding") ? { outstanding_note: OUTSTANDING_NOTE } : {}), ...(reusedHeld.length ? { held_answer_kept: reusedHeld } : {}), ...leftOut, ...(narrowed.length ? { narrowed } : {}), executed: qids.length > 0, summary, results }, null, 2) };
}

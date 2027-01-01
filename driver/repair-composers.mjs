// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// repair-composers.mjs — THE ONE REGISTRY OF BESPOKE REPAIR COMPOSERS.
//
// A repair instruction reaches a seat from one of two places. Until this file, only one of them was
// registered: gateway.mjs's `warmPatchMessage`, `correctiveMessage` and `correctionHint`, which the
// agreement guard walks by CALLING them over a stage's real failure tokens — so a branch added inside any
// of them joins the guard's union on the commit that adds it.
//
// The other place was pipeline.mjs, composing repair text inline at the dispatch site as
// `followup: lines(…)`. Seven of those existed and nothing derived, enumerated or swept them.
//
// ── THE DEFECT THAT WAS MEASURED, NOT PREDICTED ─────────────────────────────────────────────────────
//
// `deriveIntakeAsks` ordered the seat to APPEND the `### Intake asks` section with one `Edit`, closed by
// `editRepairTail(P.matterContext)` — a hand-write order for an artifact whose only writer is now the
// driver, on a stage whose grant no longer carries `Edit`. **The guard reported matter-frame clean
// in all three directions while that order stood.** It was found by a hand sweep over every site naming
// `P.matterContext`, and the guard's own module already documented this as its residual gap:
//
//     "a brand-new composer wired somewhere other than warmPatchMessage/correctiveMessage is the
//      residual gap"
//
// One confirmed defect against a population of seven unregistered composers. Widening the guard's
// composer list per surface is the patch and is ruled out: it would have caught that one and left the
// next unregistered composer exactly as invisible.
//
// ── THE REGISTRY IS PURE TEXT; THE PIPELINE GATHERS ─────────────────────────────────────────────────
//
// Every composer here takes VALUES and returns TEXT. Nothing in this file reads a file, resolves a path
// or touches a run. That split is what makes the guard able to walk them: a composer that read from disk
// could only be exercised against a real run, and a guard that cannot be run is a guard nobody runs.
// `correctionsExtra` keeps its gathering in pipeline.mjs for exactly this reason — the reading of the
// review, the placement tail and the flag rows stays there, and only the composition moved.
//
// ── HOW A NEW COMPOSER FAILS ────────────────────────────────────────────────────────────────────────
//
// `driver/test/repair-composer-registry.test.mjs` DISCOVERS the population by reading pipeline.mjs, and
// requires every `followup:` dispatch site's `trigger` to appear here. A new bespoke `followup: lines(…)`
// therefore reds CI on the commit that adds it, naming the site, with no test edited to make that happen.
// The discovery also carries a floor, because a walk that silently stopped finding sites would report
// "no unregistered composers" and read as a pass.

import { lines } from "./stages.mjs";
import { FINDINGS_SCHEMA_VERSION } from "./findings-model.mjs";
import { editRepairTail, abbrev } from "./repair-contract.mjs";
// `connotation-remedy` quotes the refusal token and turns it into a fix instruction. Both helpers
// are the gateway's, and calling them here rather than re-deriving the text is the point: one
// derivation, and a composer that drifts from the hint the gateway gives is impossible by construction.
import { correctionHint, gridLedgerNameFor, patchRows } from "./gateway.mjs";
import { basename } from "node:path";
// ── REGISTERED IN PLACE ─────────────────────────────────────────────────────────────────────────────
// These six are already named, exported, and living beside the subject they repair. Moving them into
// this file would trade locality for nothing: what was missing was never their location, it was that
// nothing enumerated them, so the guard could not walk them. They are imported and registered.
import { buildFrameReopenFollowup, buildEscalationFollowup, buildEnvelopeCloseFollowup, buildFrameReopenRetryMessage, DECIDE_WAITING_FAMILIES, followupScopeLines } from "./stages.mjs";
import { refutationStandingLines, refutationOpenItemsLine, REFUTATION_RECORDING_LINES, reviewConcernLines, writerExclusionLines } from "./stages.mjs";
import { reviewResearchHeldLine } from "./research-answers.mjs";
import { addressListLines } from "./review-addresses.mjs";
import { buildFlushFollowup } from "./digest-queue.mjs";

/**
 * The registry. One entry per bespoke repair composer that reaches a seat.
 *
 *   trigger   the dispatch's own `trigger:` string — the key, because every site already carries one
 *   stage     the stage dispatched, or "*" where the call site computes it
 *   compose   VALUES IN, TEXT OUT. No IO.
 *   samples   what the  guard calls `compose` with. ONE PER BRANCH, and the census asserts a
 *             composer whose source can emit a tail has a sample that emits it — an unexercised branch
 *             is a surface the guard does not walk, which is this issue in miniature.
 *   tail      per sample: "edit" (the shared editRepairTail), "tool" (call the tool again), or "none"
 *             with a reason. DECLARED so it can be refuted against the composed text, never derived
 *             from it — a value read back off its own output asserts nothing.
 *
 * THE SAMPLES ARE REAL-SHAPED ON PURPOSE. The guard's own header records what invented inputs cost:
 * "a made-up `invalid_file:x:y` falls through branches the real tokens never reach, and the guard
 * reported a defect in text no seat can be handed."
 */

/**
 * A paths stub for the SAMPLES ONLY.
 *
 * It exists so the guard can walk the four builders that take `paths`, and it is deliberately not
 * reachable from `compose`: a stub baked into a composer would have the pipeline dispatching invented
 * paths to a live seat. The composers take `paths` as an argument; only the samples pass this.
 */
const SAMPLE_PATHS = Object.freeze({
  runDir: "/run", registerBand: (a) => `bands/${a}.md`, registerPlan: "register-plan.json",
  registerFindings: "register-findings.md", commonLaw: "common-law.md", commonLawGrid: "grid-ledger.json",
  commonLawHalf: (h) => `common-law-${h}.md`, gridSpecHalf: (h) => `grid-${h}.json`,
  commonLawGridHalf: (h) => `grid-ledger-${h}.json`, registerUnit: (a) => `units/${a}.md`,
});
// An invented order and profile, so a register-unit follow-up's samples carry the market list and the class line the
// pipeline hands it, and the guard reads them too. Never reachable from `compose`, like the paths above.
const SAMPLE_SCOPE = Object.freeze({ job: { jobKey: "sample", classes: ["9"], geography: { mode: "worldwide" } }, profile: { defaultJurisdictions: ["CA"] } });

// ── THE CORRECTION'S RULES AND STEPS, ONE TEXT FOR BOTH CORRECTIONS ──────────────────────────────────
//
// The first correction after the full review and the one correction after the review of a delivery-check
// repair carry the same rules and steps, from the narrowing rule through the placement rulings. They live
// here once, so the two corrections cannot drift apart; the first correction's text is byte-identical to
// what it was before they moved.
// THE EMPTY FINDING LIST, in design's words (ruled 2026-10-30), wherever a correction or a recheck names no finding:
// true of a flag about the document, a flag about an excluded position, and a mixture. The lists beside it and the
// scope sentence say what the work is.
export const NO_FINDING_NAMED = "(no existing finding is named)";
// HOW A CORRECTION ANSWERS A POSITION ITS FLAGS NAME. One on the writer's list is kept by declining it again for its row; a
// record placement set aside has no row there, so it stays set aside with the reason in the corrections note.
export const CORRECTION_POSITION_ANSWERS = "For each, either record it as a finding, or keep its exclusion by calling `record_declination` again for its row with a ground that answers the flag.";
export const CORRECTION_SET_ASIDE_ANSWERS = "For a record set aside at placement, either record it as a finding, or leave it set aside and say in the corrections note why the flag does not change placement's ground.";
// A web-only position has no record, so its finding is known by its mark and holder, written exactly as listed.
export const CORRECTION_WEB_POSITION_ANSWERS = "For a flagged web-only position, record a finding for that mark and holder in the named market using the saved web evidence, or give the evidence for leaving placement’s decision in place.";
// ON THE ONE-JUDGEMENT ROUTE THE WRITER WRITES BANDS IT DID NOT DECIDE. On a graded clearance across several countries or
// worldwide one decision per concern sets every band before the writer (steps/concern-decision.mjs), and a flag about a
// band returns that concern to the decision. So a correction there is not offered "demote the tier", and says why.
export const DECIDED_BANDS = "Never change a finding's band in this pass. On this search a band is its concern's decision, and a flag about a band goes back to that decision.";
// A PASS HANDED DECISIONS TAKEN AGAIN may change a band to carry one of them, and no other (design's wording, 2026-12-29):
// "never change a band" beside "carries its concern's decision, its band included" told the writer two things at once.
export const DECIDED_BANDS_CARRIED = "Change a finding's band in this pass only to carry a decision listed below. On this search a band is its concern's decision, and a flag about any other band goes back to that decision.";
// WHAT MOVED IN A DECISION, AND A KNOCK-ON THE DECISIONS REQUIRE (design's wording, 2026-12-29). A correction handed decisions
// taken again is shown under each what moved since the decision its finding was written from (returned-decisions.mjs
// movedLine), told to change the finding for each thing that moved, and, where a decision or a flag requires changing a
// finding outside its items, to name it as "finding N" with the reason: the one form the driver reads as that consequence.
export const DECIDED_MOVED = "Where a decision below says what moved, change the finding it covers for each thing that moved, so that it states that decision as it now stands; a finding sent back unchanged does not carry it. Where only its wording moved, leave the finding as it is.";
export const KNOCK_ON_DECIDED = `If applying a flag or carrying a decision genuinely REQUIRES changing a finding outside that list — a knock-on the reviewer did not see — make the change and name that finding as "finding N", by its number in your record, with the reason, in the "corrections" note. A silent edit outside the list is the one thing this instruction forbids; a reasoned one is not.`;
const KNOCK_ON = `If applying a flag genuinely REQUIRES changing a finding outside that list — a knock-on the reviewer did not see — make the change and say which one and why in the "corrections" note. A silent edit outside the scope is the one thing this instruction forbids; a reasoned one is not.`;
// ── THE REVIEW AFTER A REPAIR: HOW ITS LIST IS RENDERED FROM VALUES ─────────────────────────────────────
//
// `repair-scope.mjs listForReview` computes the changes and the statements resting on them; these render each
// one in the list's own words. A value is shown as written: text as text, anything else as JSON, an absent
// value as null.
const shown = (v) => (v == null ? "null" : typeof v === "string" ? v.replace(/\s+/g, " ").trim() : JSON.stringify(v));
const lineState = (row) => (row ? `${row.state ?? ""}${row.note ? `: ${String(row.note).replace(/\s+/g, " ").trim()}` : ""}` : "null");
const findingHead = (c) => (c.delivered != null ? `- Finding ${c.ordinal} (finding ${c.delivered} in findings.json):` : `- Finding ${c.ordinal}:`);
const changeLine = (c) => {
  if (c.kind === "finding") {
    if (c.change === "added") return `${findingHead(c)} added by the repair: ${shown(c.after)}. It cites: ${shown(c.records)}.`;
    if (c.change === "removed") return `${findingHead(c)} removed by the repair. It read: ${shown(c.before)}.`;
    return `${findingHead(c)} ${c.fields.join(", ")} changed. Before: ${shown(c.before)}. After: ${shown(c.after)}. It cites: ${shown(c.records)}.`;
  }
  if (c.kind === "coverage") {
    if (c.change === "added") return `- ${c.label}: added by the repair: ${lineState(c.after)}.`;
    if (c.change === "removed") return `- ${c.label}: removed by the repair. It read: ${lineState(c.before)}.`;
    return `- ${c.label}: before: ${lineState(c.before)}. After: ${lineState(c.after)}.`;
  }
  if (c.kind === "section") return `- the narrative's "${c.title}" section. Before: ${c.before} After: ${c.after}`;
  return `- ${c.label}: before: ${shown(c.before)}. After: ${shown(c.after)}.`;
};
const restingLine = (r) => {
  if (r.kind === "section") return `- the narrative's "${r.title}" section: ${r.text}`;
  if (r.kind === "coverage-judgment") return `- the coverage judgment: ${shown(r.value)}`;
  return `- ${r.label}, which names finding ${(r.ordinals ?? []).join(", ")}: ${r.text}`;
};

// `adds`: the correction answering a review's flags, whose save may add the finding for an excluded position they name;
// the correction after the review of a repair is handed no positions and keeps the words for a replacement.
// Step 4 of the correction, and the same step in its re-emit: design's wording (2026-11-03).
const ANSWERS_STEP = `When you add, change, or withdraw a finding, check the answers in \`four_answers\` that depend on that change. Bring each affected answer's \`ordinals\`, \`basis\`, and \`read\` into line with the corrected findings; keep its \`token\` as the decision set it, and change any registrability \`obstacles\` only if the corrected judgment requires it. A shared risk band alone does not make a finding a basis for an answer. If you update an answer, send the complete \`four_answers\` object in the same PATCH, inside the call's \`findings\` object beside the "corrections" marker, preserving every unaffected answer exactly as it stands in the accepted record. Do not reopen unaffected findings or repeat the investigation.`;
// Each answer's token is the decision's (its overall position), as a band is: the writer carries it, and a flag about a
// token goes back to the decision. The writer withdraws no rating either: a record whose goods cannot be used is the
// decision's open point.

const correctiveRules = ({ narrative, findings, adds = false }) => [
  // ── — THE PASS THAT WRITES THE DEFECT ──────────────────────────────────
  //
  // Five verdict refusals in seven days, all one shape: a coverage or search-completion claim
  // contradicted by the run's own records. FOUR of the five were introduced or worsened BY THIS
  // PASS. one reviewer names it — "the REPLACEMENT for the frame-reopen sentence is now an
  // overconfident global negative". another names it — "the corrective pass deleted the
  // evidence and left the claim standing in a stronger and now factually wrong form".
  // a third run's offending sentence entered at the corrective rewrite, measured at the
  // sentence level: that pass removed one coverage assertion and wrote two, one of which refused
  // the run.
  //
  // NOTHING ABOVE FORBADE ANY OF IT. The instruction constrains WHICH passages may move — "every
  // passage the flags do not name stays byte-identical", plus the scope block below when the
  // reviewer declared ordinals. It says nothing about what the REPLACEMENT may assert, and every
  // one of these defects was an in-scope rewrite that broadened. The lead move — "correct the
  // statement to what the evidence supports" — is itself a licence to rewrite, which is where the
  // broadening happens.
  //
  // AND THE RESOLUTION WITH THE LINE ABOVE IS STATED, BECAUSE THE TWO LOOK LIKE THEY FIGHT.
  // "Never softened" forbids adding hedges; "narrow it" requires claiming less. A model
  // handed both without the distinction will pick one. Narrowing is not hedging: stating a
  // smaller claim, or removing the claim, is a correction; keeping the same claim and wrapping it
  // in "may" or "appears to" is the hedge. Said in the text, not just here.
  //
  // NO DETECTOR, AND THAT IS DELIBERATE. The lexical gate this issue also proposed was measured
  // over 32 delivered narratives and withdrawn: 31 of 32 fired, 141 sentences, and nine of twelve
  // before/after run-pairs read identically, because a clearance narrative's job IS to state what
  // was searched and what came back — the legitimate sentence and the defective one have the same
  // shape and differ only in truth. The typed half of this class IS enforced structurally, on the
  // corrective pair, by `evidenceClaimViolations` (pipeline.mjs ~10973) — but it reads
  // `findings.json` meters, and a narrative sentence with no findings-side counterpart is invisible
  // to it. That prose gap is conversion-era work, not an instruction. This is the instruction.
  `REPAIR THE FLAGGED CLAIM TO WHAT ITS HELD EVIDENCE SUPPORTS. If the error is an overclaim, narrow it: remove the unsupported part or replace it with the smaller supported claim. Do not replace a specific result with a general conclusion. Narrowing is not hedging: reduce the claim itself rather than keeping it behind “may”, “appears to” or “broadly”.`,
  // A CORRECTION KEEPS THE TRUE PART OF THE PASSAGE IT CORRECTS. The rule that stood here ordered a false
  // coverage sentence struck with nothing in its place, beside the rule above that allows the smaller supported
  // claim, and the two disagreed. In one test run's correction, two true zero results that shared a passage with
  // a wrong statement went with it, and no coverage line the reader sees kept them (read on saved data,
  // 2026-11-05). A fact this pass restates or corrects comes from a record it can name and open at this step,
  // inside that record's limits; a reviewer's suggested wording is a proposal, not that record. Design's wording
  // (2026-11-05).
  `CORRECT ONLY THE FLAGGED COVERAGE ACCOUNT. Preserve true, relevant coverage facts already in ${narrative}. Where a flagged passage mixes a true fact with an error, correct only the error; you may restate the supported part or correct its factual details from an identified record held at this step. Read that record before relying on it, and keep its question, territory, class, mode and outcome limits. A zero for one question is not a general absence of rights, and a failed, skipped or unread question is not a zero. If the supporting record is unavailable or does not settle the claim, remove the unsupported part and keep the uncertainty explicit. Reconcile the corresponding coverage fields. Do not reopen unrelated coverage, add a new search or claim more than the held record establishes.`,
  `IF YOU REMOVE THE SUPPORT FOR A CLAIM, THE CLAIM GOES WITH IT. Deleting the evidence and leaving the sentence standing does not make it safer, it makes it unsupported and therefore stronger than the record allows. A run was refused for exactly this.`,
  `1. Correct the flagged narrative sections — send back ONLY the sections a flag names, and every section the flags do not name is left out and comes back byte-identical;`,
  `2. mirror every correction into the finding objects the flags name (owner names, levels/composites, meters). A finding the review KILLS is not deleted: keep its object, set "disposition": "withdrawn" and add "withdrawn_reason": "<the review flag that killed it>". When you withdraw a finding or maintain a record's declination, reassess the actions that depended on it, by their text and named parties as well as their ordinals. Remove an unsupported action or its unsupported part. Retain a party or a demand only where surviving evidence supports it; another live finding with a similar name is not that support by itself. Keep an otherwise eligible unidentified-proprietor lead visible, without restoring its withdrawn rating, as a run-level action ("ordinals": []) whose text names the lead and what must be identified, beside a coverage[] object with "state": "open" whose "area" or "note" names the same lead and its source. Add a "corrections": {"applied": true, "note": "<one line per flagged entity: corrected / withdrawn / no-change-because-…>"} marker inside the call's \`findings\` object.`,
  // THE LINES THAT ARE NOT A FINDING. A coverage note, an action and the mark assessment carry no
  // ordinal, so step 2 cannot reach them, and nothing said where a rewrite of one goes: seven such
  // flags survived one clearance on the test box, each recorded as naming nothing (2026-09-11). The
  // channel already existed — a PATCH copies a top-level register of the findings document through
  // — and this names it. The coverage-account rule above forbids claims the held record does not establish;
  // a wording change keeps a note's facts and a factual error in one is corrected under that rule. The text
  // says both, or the seat reads the two as a conflict and does nothing, which is what it did.
  // A STEP RESTING ON A CHANGED FINDING IS IN SCOPE, AND A ROW IS REMOVED ON PURPOSE. Step 2 withdraws a finding and
  // step 3 reached only the lines a flag named, while telling the writer to send every row: in testing (2026-11-17) the
  // correction kept steps whose support it had just rejected. Steps 2 and 3 now reassess those steps by their text and
  // the parties they name, and the complete array still carries the change. Design's wording (2026-11-17).
  `3. A flag about a line the reader sees that is NOT a finding — a coverage row's "note", an action's "text", or the mark assessment's "distinctiveness" or "connotation" — and actions dependent on a finding or disposition changed by the correction are applied in the same PATCH, inside the call's \`findings\` object beside the "corrections" marker: send the complete \`coverage\` array (every row, the unflagged ones exactly as you last sent them), the complete \`actions\` array, or the complete \`mark_assessment\` object, with the flagged line rewritten. A row omitted from an array is deleted. Preserve every unaffected row; remove an action, or its unsupported part, when its support has been rejected. Do not preserve an unsupported action merely to keep the array complete. A wording-only change to a coverage note preserves its area, state and supported facts. If the flag identifies a factual error, correct that error and any corresponding coverage fields under the flagged-coverage rule above; preserve the supported facts and the limits of the identified held record. Leave unrelated coverage unchanged. A flagged line you leave as written is named in the "corrections" note with the reason, as the flag names it — for example: the coverage line for "<area>": no-change-because …`,
  // THE ANSWERS THAT NAME THE FINDINGS. The four answers cite the findings they rest on by ordinal, and step 3 names
  // the other registers a correction may send but not this one, so a correction that raised a finding to High left
  // the third-party-rights answer naming findings 1 to 3 (test run, 2026-11-03). The transport always took it. Design's
  // wording (2026-11-03), approved under the owner's delegation; the re-emit below carries the same step.
  `4. ${ANSWERS_STEP}`,
  // ── CONVERTED. `editRepairTail` stood here and ordered targeted Edits of
  // both files. The seat holds no Edit for either any more — but the ECONOMICS that argued for a
  // targeted edit are preserved rather than lost, which is why the call has a patch shape at all:
  // measured full re-emission on four delivered clearances at 707.7 / 406.2 / 746.3 / 293.3 s
  // on the serial critical path, and a conversion that answered it with "re-send everything
  // through a tool" would have paid that cost back in a different currency. The driver holds the
  // accepted values; the seat sends what changed.
  `Send it all in ONE \`record_synthesis\` PATCH call, sending only the change: \`narrative\` carrying only the sections you corrected; \`findings_patch\` carrying ${patchRows(adds)}; and \`findings\` carrying the "corrections" marker and any register from steps 3 and 4, complete, and never a \`findings[]\` list. The driver merges this patch into the last accepted record, keeps the values the patch does not replace, and renders both files. There is no file to write or edit and nothing you write by hand is read.`,
  // 2026-07-04 (the VENZY corrective thrash): three attempts died inventing three different keys
  // while trying to EXPRESS a hold. The contract is closed and every correction is expressible
  // inside it — say so.
  `THE FINDINGS CONTRACT IS CLOSED — MINIMAL CHANGE ONLY: start from the finding objects as you last sent them and change the smallest set of existing fields the flags require; NEVER invent a key, a state, or an enum value (any unknown key fails the file and, repeated, fails the WHOLE RUN). Every correction the reviewer can ask for is expressible with existing fields: an unsourced/confabulated attribution ⇒ that finding gets "disposition":"withdrawn" + "withdrawn_reason", OR its owner/prose is re-attributed to what the sources actually support — an identity that needs the applicant's confirmation is stated in the finding's prose/impact text, NEVER as a new field or note-type; use_check.quality is EXACTLY one of owner-site | independent | register-mirror or omitted; context_notes entries are EXACTLY {"type","mark","context"} plus an OPTIONAL "owner". RE-TYPING A DISPOSITION CARRIES ITS FIELDS WITH IT — this is the one case where a minimal edit MUST add a key, and these are the only keys it may add: re-typing a finding TO "off-field" also sets "off_field_ground" (EXACTLY "different-field" — only where that finding's own goods_proximity meter reads "low" — or "no-material-risk"), and re-typing AWAY from "off-field" REMOVES it; any finding that is not "withdrawn" keeps a non-empty "legal_position" and "practical_position", so a re-type that lands on a finding missing either must write both. Nothing else may be added.`,
];

const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export const REPAIR_COMPOSERS = [
  {
    trigger: "corrective-findings",
    stage: "synthesis",
    key: "synthesis:corrective-findings",
    // A FRESH SESSION IS HANDED WHERE THE FLAGS ARE. The message names the findings the review flagged and
    // nothing else of the review, so a session that starts with nothing would have no flag to apply; the
    // review's own file is named for it to open. `seniorEyeReview` is that file: the run's review on the first
    // cycle, and the review after the delivery-check repair on the pass that applies it.
    // `adds` on the first correction's own follow-up, whose save may add the finding for an excluded position its flags
    // name; the correction after the review of a repair is handed none, and its follow-up keeps the words for a replacement.
    // The bands are the decision's (DECIDED_BANDS).
    compose: ({ findings, named, seniorEyeReview, adds = false }) => lines(
      `This is a fresh session: your earlier synthesis is not in your context, and the driver holds the record it last accepted from you. Your corrective pass updated the narrative but did NOT re-emit ${findings} — the structured findings record this correction updates. The review named: ${named.join(", ")}. Its flags are in ${seniorEyeReview}; open it and ${findings} for the findings it names.`,
      DECIDED_BANDS,
      `Apply each flag to the finding objects it names: correct the fields, or set "disposition": "withdrawn" + "withdrawn_reason" for a killed finding, and add the "corrections": {"applied": true, "note": "…"} marker inside the call's \`findings\` object. Change only the flagged findings and the answers that depend on those changes.`,
      `${ANSWERS_STEP}`,
      `Send the correction with \`record_synthesis\`, sending only the change: a PATCH call carrying \`findings_patch\` — ${patchRows(adds)} — and \`findings\` carrying the "corrections" marker and, when affected, the complete \`four_answers\` object. The driver merges this patch into the last accepted record, keeps the values the patch does not replace, and renders both files. There is no file for you to write or edit and nothing you write by hand is read.`,
    ),
    samples: [{ name: "the standard re-emit demand", tail: "tool",
      args: { findings: "findings.json", named: ["#1", "#4"], seniorEyeReview: "senior-eye-review.md" } },
    { name: "the first correction's re-emit demand, which may add a finding", tail: "tool",
      args: { findings: "findings.json", named: ["#1", "#4"], seniorEyeReview: "senior-eye-review.md", adds: true } }],
  },
  {
    trigger: "intake-asks-followup",
    stage: "matter-frame",
    key: "matter-frame:intake-asks-followup",
    // ── CONVERSION 2 TURNED THIS FROM AN EDIT ORDER INTO A CALL ──────────────────────────────
    // It used to say "APPEND that section at the END of the file … ONE Edit that adds the new section
    // after the last line", closed by `editRepairTail`. That argument did not lose — it dissolved: the
    // seat no longer types the instructed scope (the driver stamps it) and types no line shape at all,
    // so "one small Edit beats a big re-emission" compares against a re-emission that no longer exists.
    // This is the one composer whose defect was CONFIRMED, and it is why the registry exists.
    compose: () => lines(
      `Your matter frame is missing the required intake-ask rows.`,
      `Call \`record_matter_frame\` again with \`intake_asks\` filled in: one \`{ask, owner}\` row per EXPLICIT check the requester asked for, the ask quoted VERBATIM, owner one of common-law | register | synthesis. Send an EMPTY array if the request contains no explicit asks beyond the clearance itself — that IS the answer, and the driver renders it as "none stated".`,
      `The call replaces the stored frame, so send the whole frame again — every field, not only the asks. The driver renders the file; there is nothing for you to save and no file for you to edit.`,
    ),
    samples: [{ name: "the only shape it has", tail: "tool", args: {} }],
    singleMember: "matter-frame has exactly one bespoke composer. Recorded rather than left implicit: a "
      + "guard proven at n=1 is proven against nothing about ordering, dedup or cross-composer "
      + "interaction, and the census reds if this stage gains a second one without this note being read.",
  },
  {
    trigger: "corrective-answers",
    stage: "synthesis",
    key: "synthesis:corrective-answers",
    // THE ONE RE-ASK, WHEN THE FINDINGS MOVED AND AN ANSWER DID NOT. `answersLeftBehind` lists, per answer that cites
    // findings, the findings the correction moved that the answer may depend on. They are possible missing dependencies,
    // not citations owed: the writer updates the answers that depend on them, or says why not. The instruction and save
    // paragraphs are design's wording (2026-11-03), approved under the owner's delegation.
    compose: ({ findings, answers = [] }) => {
      const changed = new Map();
      for (const a of answers) {
        for (const u of a.uncited) changed.set(u.ordinal, `finding ${u.ordinal}, now ${u.band}`);
        for (const w of a.withdrawn) changed.set(w, `finding ${w}, now withdrawn`);
      }
      const facts = answers.map((a) => {
        const parts = [];
        if (a.uncited.length) parts.push(`names finding${a.cited.length === 1 ? "" : "s"} ${andList(a.cited)}, rated ${a.floor} and above, and not finding${a.uncited.length === 1 ? "" : "s"} ${andList(a.uncited.map((u) => u.ordinal))}`);
        if (a.withdrawn.length) parts.push(`still names finding${a.withdrawn.length === 1 ? "" : "s"} ${andList(a.withdrawn)}, which the correction withdrew`);
        return `- \`${a.answer}\` ${parts.join("; ")}.`;
      });
      return lines(
        `This is a fresh session: your earlier synthesis is not in your context, and the driver holds the record it last accepted from you, in ${findings}. Your correction changed ${[...changed.entries()].sort((x, y) => x[0] - y[0]).map(([, t]) => t).join("; ")}. These answers in \`four_answers\` may be missing a dependency on those findings:`,
        ...facts,
        `Check which answers in \`four_answers\` depend on these corrected findings. Update each affected answer's \`ordinals\`, \`basis\`, and \`read\`, and any registrability \`obstacles\` if the corrected judgment requires it; keep its \`token\` as the decision set it. A shared risk band alone does not require a citation. If an answer does not depend on a finding named above, keep that answer and explain why in the "corrections" note. Preserve the correction reasons already recorded. Do not reopen the findings or repeat the investigation.`,
        `Send the answer changes with \`record_synthesis\` in one PATCH call: \`findings\` carrying the complete \`four_answers\` object, with every unaffected answer exactly as it stands in the accepted record, and the "corrections" marker; no \`findings_patch\` and never a \`findings[]\` list. The driver merges this patch into the last accepted record and renders both files. There is no file for you to write or edit and nothing you write by hand is read.`,
      );
    },
    samples: [{ name: "one answer, one finding the correction raised", tail: "tool",
      args: { findings: "findings.json", answers: [{ answer: "third_party_rights", cited: [1, 2, 3], floor: "High", uncited: [{ ordinal: 4, band: "High" }], withdrawn: [] }] } },
    { name: "several answers, findings raised, added and withdrawn", tail: "tool",
      args: { findings: "findings.json", answers: [
        { answer: "third_party_rights", cited: [1, 2, 3], floor: "Moderate", uncited: [{ ordinal: 39, band: "Moderate" }, { ordinal: 41, band: "Moderate" }], withdrawn: [] },
        { answer: "objection_likelihood", cited: [1, 7], floor: "Moderate", uncited: [], withdrawn: [7] }] } }],
  },
  {
    trigger: "schema-downlevel",
    stage: "synthesis",
    key: "synthesis:schema-downlevel",
    compose: ({ findings, declaredSv, frameworkKey, bandLabels }) => lines(
      `This is a fresh session: your earlier synthesis is not in your context. The findings file you emitted (${findings}) declares "schema_version": ${declaredSv}, but the dictation requires "schema_version": ${FINDINGS_SCHEMA_VERSION} — rated in the framework's band WORDS with a top-level "rated_under_framework": "${frameworkKey}", and NO composite/level/dispute_type keys (that scale is retired).`,
      `Re-emit the COMPLETE record through \`record_synthesis\` at schema_version ${FINDINGS_SCHEMA_VERSION}, each rated finding carrying "band" (EXACTLY one of: ${bandLabels.join(" / ")}) per the original dictation. Keep the findings and their judgments. Supply the fields the current record requires. This one is a whole re-send rather than a patch, because the key set itself changes shape: there is no set of named findings to correct.`,
    ),
    // A WHOLE-FILE EMISSION WITH NO REPAIR TAIL, AND THE SITE SAYS WHY: the key set changes shape, so
    // there is no small set of named lines to patch. Declared "none" with that reason rather than left
    // to look like an omission.
    samples: [{ name: "a v3 file to re-emit at v4", tail: "tool",
      args: { findings: "findings.json", declaredSv: 3, frameworkKey: "house-default", bandLabels: ["clear", "borderline", "blocked"] } }],
  },
  {
    trigger: "actions-missing",
    stage: "synthesis",
    key: "synthesis:actions-missing",
    // `narrative` is named because a fresh session has not read it, and the register it is asked for is the
    // forward steps that narrative names.
    compose: ({ findings, narrative }) => lines(
      `This is a fresh session: your earlier synthesis is not in your context. The findings file you emitted (${findings}) has no top-level "actions" array, but the dictation requires the ACTIONS REGISTER: ONE object per forward step your opinion names that a HUMAN must still take, each EXACTLY {"id","kind","text","ordinals"} plus an OPTIONAL "deadline" {"kind","date"} and an OPTIONAL "condition" (CONDITION kinds only) — kinds: conditions consent / coexistence-agreement / territorial-delimitation / goods-amendment / mark-modification / senior-clearance / proceeding-response / counsel-opinion-required; advisory client-fact / commercial-decision / monitoring / filing-routine. A deadline, when present, needs a date and may include a kind.`,
      `Add ONE "actions": [...] field to the findings document that registers every forward step your own narrative (${narrative}) names ("actions": [] ONLY if the opinion genuinely demands nothing beyond ordinary filing). Same findings, same judgments — the findings themselves do not change.`,
      `Send the complete actions list in \`findings.actions\` through \`record_synthesis\`. The driver merges this patch into the last accepted record, keeps the values the patch does not replace, and renders both files. There is no file for you to write or edit.`,
    ),
    samples: [{ name: "the actions register demand", tail: "tool", args: { findings: "findings.json", narrative: "narrative.md" } }],
  },
  {
    trigger: "corrective",
    stage: "synthesis",
    key: "synthesis:corrective",
    // THE GATHERING STAYS IN pipeline.mjs. `correctionsExtra(P)` still reads the review, the placement
    // rulings tail and the flag rows off disk and parses them; what moved here is the composition it
    // wrapped them in. Splitting at that seam is what lets the guard call this at all.
    compose: ({ narrative, findings, scope, worklist, review, decided = false }) => {
      // — THE SCOPE BLOCK, and it is the whole saving. When every flag declares which finding it
      // is about, the corrective pass is told so and told that nothing else may move. When any flag
      // declares nothing, this is "" and the dispatch is byte-identical to the one before it existed —
      // the narrowing is bought by the reviewer's own declaration, never assumed on its behalf.
      // A flag about a writer's exclusion names the position, which has no ordinal: the block lists it and says what the
      // two answers are, and the narrowing holds for everything else. Where another flag declared nothing there is no
      // block, and the positions line stands alone: the pass is told the position and its row, and stays open.
      const positions = Array.isArray(scope?.positionLabels) && scope.positionLabels.length ? scope.positionLabels : [];
      // A record placement set aside has no row to call `record_declination` for, so it is answered its own way.
      const setAsides = Number(scope?.setAsidePositions ?? 0), webs = Number(scope?.webPositions ?? 0);
      const answers = [positions.length > setAsides + webs ? CORRECTION_POSITION_ANSWERS : "", setAsides ? CORRECTION_SET_ASIDE_ANSWERS : "",
        webs ? CORRECTION_WEB_POSITION_ANSWERS : ""].filter(Boolean).join(" ");
      const positionsLine = !scope?.scoped && positions.length ? `THE EXCLUDED POSITIONS THE REVIEWER'S FLAGS ARE ABOUT: ${positions.join("; ")}. ${answers}` : "";
      const scopeBlock = scope?.scoped ? lines(
        `SCOPE — THE REVIEWER DECLARED WHICH FINDINGS ITS FLAGS ARE ABOUT, AND THIS IS THE COMPLETE LIST: ${
          scope.ordinals.length ? scope.ordinals.map((o) => `#${o}`).join(", ") : NO_FINDING_NAMED}.`,
        positions.length ? `THE EXCLUDED POSITIONS ITS FLAGS ARE ABOUT: ${positions.join("; ")}. ${answers}` : "",
        Array.isArray(scope.lineLabels) && scope.lineLabels.length ? `THE LINES AND SECTIONS ITS FLAGS ARE ABOUT: ${scope.lineLabels.join("; ")}.` : "",
        // The scope sentence is the one ruled 2026-10-30: the passages a document flag identifies are inside the scope.
        `Change the named finding objects, any finding you record for the named excluded positions, and the document passages the flags identify. Preserve unaffected findings and passages. If a correction requires another change, record what changed and why. EVERY OTHER FINDING OBJECT IN ${findings} MUST COME BACK BYTE-IDENTICAL — do not re-derive it, do not re-word it, do not re-order its keys. The driver compares them and records anything that moved.`,
        decided ? KNOCK_ON_DECIDED : KNOCK_ON,
      ) : "";
      return lines(
        // — RULING 2026-08-09: "add caveat" is DELETED, not softened. A repair has exactly
        // four moves and there is no fifth. The standing outward-language rule governs the REPAIR path
        // exactly as it governs a first draft, and this instruction was the one place the engine invited
        // a hedge into a deliverable. It fired on 4 of 4 delivered clearances in the 2026-08-09 round.
        `This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo it from scratch. The driver holds the record it last accepted from you; your earlier work is in ${narrative} and ${findings} — open them for the parts each flag names — and your inputs are listed below. The independent refutation flagged the corrections below. Apply them (minimum-change per flag — correct the statement to what the evidence supports, remove the sentence, or verify-flag for re-check) to BOTH deliverables. A caveat, hedge, qualifier or disclaimer is NEVER a repair: an unsupported statement is corrected or it is removed, never softened.`,
        decided ? DECIDED_BANDS_CARRIED : DECIDED_BANDS,
        decided ? DECIDED_MOVED : "",
        ...correctiveRules({ narrative, findings, adds: true }),
        scopeBlock ? lines(scopeBlock, ``) : "",
        positionsLine ? lines(positionsLine, ``) : "",
        worklist ? lines(worklist, ``) : "",
        `The reviewer's flags, verbatim:`,
        ``,
        ``,
        review,
      );
    },
    // THREE SAMPLES BECAUSE THE COMPOSER HAS THREE SHAPES, and the saving is the whole point of the
    // second: a declared scope narrows the pass, an undeclared one leaves it byte-identical to what it
    // was before that existed. The third is an undeclared scope whose flags name an excluded position.
    // A guard walking only one of them walks part of the surface.
    samples: [
      { name: "no declared scope, no placement tail", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", scope: { scoped: false, ordinals: [] }, worklist: "", review: "the flags, verbatim" } },
      { name: "declared scope + placement rulings tail", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", scope: { scoped: true, ordinals: [1, 4] },
          worklist: "- #1 correct the owner", review: "the flags, verbatim" } },
      { name: "no declared scope, a flag on an excluded position", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", scope: { scoped: false, ordinals: [], positions: ["/mark/eu/d1"], positionLabels: ["QZORVEX — Delta AG (/mark/eu/d1), row 2"] },
          worklist: "", review: "the flags, verbatim" } },
      // A record placement set aside has no row on the writer's list, so the pass is told how it is answered instead.
      // A web-only position has no record at all: its finding is known by its mark and holder.
      { name: "no declared scope, a flag on a web-only position", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", scope: { scoped: false, ordinals: [], positions: ["placement-web:0a1b2c3d4e5f"],
            positionLabels: ["MERVANTIS — Delta AG, EU (placement-web:0a1b2c3d4e5f), web-only at placement"], webPositions: 1 },
          worklist: "", review: "the flags, verbatim" } },
      { name: "no declared scope, a flag on a record placement set aside", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", scope: { scoped: false, ordinals: [], positions: ["/mark/eu/d2"], positionLabels: ["VELSTRO — Delta AG (/mark/eu/d2), set aside at placement"],
            setAsidePositions: 1 },
          worklist: "", review: "the flags, verbatim" } },
      // On the one-judgement route the bands are the decision's: the pass is not offered a tier to demote.
      { name: "declared scope on a search whose bands one decision set", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", scope: { scoped: true, ordinals: [2] }, worklist: "", review: "the flags, verbatim" } },
    ],
  },
  {
    trigger: "post-repair-corrective",
    stage: "synthesis",
    key: "synthesis:post-repair-corrective",
    // THE ONE CORRECTION AFTER THE REVIEW OF A DELIVERY-CHECK REPAIR. Its opening says where the flags come from
    // and that nothing reviews this pass; it offers no "verify-flag for re-check", because no re-check follows.
    // Its items line replaces the first correction's scope block, a changed coverage line may be narrowed, and a
    // flag that names no item is applied to the one it is about. The rules and steps are the first correction's,
    // from one shared text, and the flag list closes on the line for a pass nothing reviews.
    // A WHOLE REVIEW SAYS SO (design's wording, 2026-10-18): its flags reach this correction too, when the narrowed
    // review could not be read, when the change could not be narrowed, and on a resume after an unread review.
    compose: ({ narrative, findings, items, renumbered, worklist, review, whole = false, decided = false }) => lines(
      `This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo it from scratch. The driver holds the record it last accepted from you; your earlier work is in ${narrative} and ${findings} — open them for the parts each flag names — and your inputs are listed below. ${whole ? "Since then, that record was changed again, and the full independent review ran again." : "Since then, that record was changed again, and an independent review then read only what the repair changed and what rests on it."} It flagged the corrections below, and nothing reviews this pass again. Apply them (minimum-change per flag — correct the statement to what the evidence supports, or remove the sentence) to BOTH deliverables. A caveat, hedge, qualifier or disclaimer is NEVER a repair: an unsupported statement is corrected or it is removed, never softened.`,
      decided ? DECIDED_BANDS_CARRIED : DECIDED_BANDS,
      decided ? DECIDED_MOVED : "",
      // An empty list reads as every correction's does (NO_FINDING_NAMED): an unplaced flag may still be about a
      // finding, and the line below says how to apply one. Handed decisions taken again, the list also names each finding
      // a decision covers (design's wording, 2026-12-29).
      decided
        ? `THE FLAGS AND THE DECISIONS BELOW NAME THESE ITEMS: ${items?.length ? items.join(", ") : NO_FINDING_NAMED}. Change only those items and the narrative passages that discuss them. Everything else in the record stays as the driver last accepted it from you.`
        : `THE FLAGS NAME THESE ITEMS: ${items?.length ? items.join(", ") : NO_FINDING_NAMED}. Change only the items the flags are about and the narrative passages that discuss them. Everything else in the record stays as the driver last accepted it from you.`,
      `For a coverage line the repair changed, a flag may ask for its state or its facts to change, not only its words. Make that change only where the line then claims less than it does now, as the narrowing rule below requires. This is the one exception to the rule below that the coverage account is not yours to reopen; every other coverage line keeps its area, its state and every fact it states.`,
      `A flag that names no item is applied to the item it is about; name that item in the "corrections" note. If you cannot tell what the flag is about, change nothing for it and say so in the note.`,
      renumbered ? `Where a flag's own words give a finding a different number from its [on: …], use the [on: …] number. It is the number in your record.` : "",
      decided ? KNOCK_ON_DECIDED : KNOCK_ON,
      ...correctiveRules({ narrative, findings }),
      worklist ? lines(worklist, ``) : "",
      `The reviewer's flags, verbatim:`,
      ``,
      ``,
      review,
    ),
    samples: [
      { name: "flags on a coverage line and a finding, no placement tail", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", items: ["finding 2", "the coverage line for \"register / EU\""], renumbered: false,
          worklist: "THE FLAGS, TYPED (2):", review: "the flags, verbatim" } },
      { name: "a renumbered finding, a placement tail, and no item named", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", items: [], renumbered: true, worklist: "", review: "the flags, verbatim" } },
      { name: "the flags of a whole review", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", items: [], renumbered: false, worklist: "", review: "the flags, verbatim", whole: true } },
      { name: "flags on a search whose bands one decision set", tail: "tool",
        args: { narrative: "narrative.md", findings: "findings.json", items: ["finding 3"], renumbered: false, worklist: "", review: "the flags, verbatim" } },
    ],
  },
  {
    trigger: "recheck-returns",
    stage: "synthesis",
    key: "synthesis:recheck-returns",
    // THE ONE CORRECTION FOR THE RECHECK'S RETURNS (design's wording, 2026-12-29). After the correction the review read the
    // record again and returned concerns to the decision; each has been decided again, and the writer carries the
    // decisions here, before the report is built. The driver checks that each finding it was handed carries its decision
    // (steps/returned-decisions.mjs), and the opening says so only because that check runs. No flags ride it, so it has no
    // flags block; its knock-on line is the one for decisions, and a change outside the items that its note does not
    // name is read by the review of a repair. The blocks of the decisions taken again, of the run's own decisions sent
    // again and of the owed findings follow it, as they follow the other corrections.
    // `read`: a decision moved beyond its band, so the review of a repair reads the findings this pass touches, and the
    // opening leaves out its clause that nothing reviews it (design's sentence, that clause dropped and nothing added).
    compose: ({ narrative, findings, items, read = false }) => lines(
      `This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo it from scratch. The driver holds the record it last accepted from you; your earlier work is in ${narrative} and ${findings} — open them for the items named below — and your inputs are listed below. After your correction, the independent review read the record again and returned the concerns below to the decision, and each has been decided again. Carry each decision into BOTH deliverables. ${read ? "The driver checks" : "Nothing reviews this pass again; the driver checks"} that each finding below carries its decision.`,
      DECIDED_BANDS_CARRIED,
      DECIDED_MOVED,
      `THE DECISIONS BELOW NAME THESE ITEMS: ${items?.length ? items.join(", ") : NO_FINDING_NAMED}. Change only those items and the narrative passages that discuss them. Everything else in the record stays as the driver last accepted it from you.`,
      KNOCK_ON_DECIDED,
      ...correctiveRules({ narrative, findings }),
    ),
    samples: [
      { name: "two findings a decision covers", tail: "tool", args: { narrative: "narrative.md", findings: "findings.json", items: ["finding 2", "finding 5"] } },
      { name: "a decision whose finding the record does not hold yet", tail: "tool", args: { narrative: "narrative.md", findings: "findings.json", items: [] } },
      { name: "a decision that moved beyond its band, which a review of a repair reads", tail: "tool", args: { narrative: "narrative.md", findings: "findings.json", items: ["finding 3"], read: true } },
    ],
  },
  {
    trigger: "verdict-recheck",
    stage: "narrative-refutation",
    key: "narrative-refutation:verdict-recheck",
    // `concernReview` on the one-decision route: the decisions the correction touched (repair-review-run.mjs recheckConcerns).
    compose: ({ narrative, findings, seniorEyeReview, correctionsScope, appliedTable, restoredTable, evidenceTable, planAuditCarry, writerExclusions = null, reviewAddresses = null, concernReview = null }) => lines(
      `This is a fresh session: your earlier refutation is not in your context, and you do NOT redo it from scratch. Your prior verdict and its flags are in ${seniorEyeReview} — open it first — and the source files you refuted against are listed below.`,
      // — WHEN THE SCOPE WAS DECLARED, THE RE-READ IS NARROWED TO IT. The recheck cost 270-510 s on
      // every measured run, and its whole job is to judge whether the corrections are RIGHT — not to
      // re-derive which parts of two long documents changed. The driver already knows: it holds the
      // pre-corrective snapshot and compared every finding outside the declared scope.
      // Narrowed only when the driver could compare everything outside the flags; a parts comparison that could not be
      // completed (a missing record or narrative, or an address two rows share) takes the whole re-read below instead.
      correctionsScope?.scoped && correctionsScope.lines?.complete !== false
        ? `The synthesis author applied your flagged corrections. Read narrowly. Named findings in ${findings}: ${correctionsScope.named.length ? correctionsScope.named.map((o) => `#${o}`).join(", ") : NO_FINDING_NAMED}. Review those findings, the excluded positions your flags name, and the document passages your flags identify in ${narrative}, together with conclusions that depend on the corrections. Judge whether each correction answers its flag; the recorded outcome alone is not proof.${correctionsScope.positions?.length ? " For each excluded position your flags named, check the resulting finding or renewed exclusion against the evidence and the specific objection you raised. A newly recorded ground alone does not settle the flag. Retain the flag if its factual error, reasoning error, or relevant uncertainty remains." : ""} THE DRIVER COMPARED EVERY OTHER FINDING OBJECT against the pre-correction file${correctionsScope.moved.length ? ` and ${correctionsScope.moved.length} moved anyway — ${correctionsScope.moved.map((o) => `#${o}`).join(", ")}; read those too and say whether the change is defended` : " and none moved, so you do not need to re-read them"}.${correctionsScope.lines?.complete ? ` THE DRIVER ALSO COMPARED EVERY COVERAGE LINE, ACTION, MARK ASSESSMENT READ AND NARRATIVE SECTION NO FLAG NAMES${correctionsScope.lines.moved.length ? ` and ${correctionsScope.lines.moved.length} moved anyway — ${correctionsScope.lines.moved.map((l) => l.label).join("; ")}; read those too and say whether the change is defended` : " and none moved"}.` : ""} Then re-write ${seniorEyeReview}: the verdict (CLEAR / CONDITIONAL / BLOCKING) on the FIRST line, then any corrections that still stand.`
        : `The synthesis author applied your flagged corrections and re-emitted the narrative ${narrative} AND the machine findings ${findings}. Re-read BOTH updated files — verify the structured findings (owners, tiers, dispositions; a killed finding must be "withdrawn") carry your corrections — re-verify your prior concerns, then re-write ${seniorEyeReview}: the verdict (CLEAR / CONDITIONAL / BLOCKING) on the FIRST line, then any corrections that still stand.`,
      // THOSE TWO FILES ARE THE ONLY EVIDENCE THAT EXISTS YET. report.md is BUILT FROM the narrative at
      // report-overview / report-card, both of which run AFTER this gate, so they hold the PREVIOUS
      // round's text by construction. A real run died here: the reviewer read them, found its own
      // blocked assertions still present, and returned BLOCKING — two steps before the stage that would
      // have rebuilt them. Blocking on that staleness is unwinnable, so say plainly that it is expected.
      `Judge ONLY ${narrative} and ${findings}. The report is GENERATED FROM the narrative by stages that run after this gate, so on disk it still carries the previous round's text — that is expected and is NOT evidence a correction failed to land. Do not read it as the deliverable and do not block on it.`,
      // The writer's exclusions a recheck reads: the ones that changed and the ones its flags named, then the others for reference.
      ...writerExclusionLines(writerExclusions),
      ...(concernReview ? reviewConcernLines(concernReview, { narrowed: true }) : []),
      // The writer's research as the run holds it now, correction included (stage-dispatch.mjs writerExclusionBlock).
      ...(writerExclusions?.answered > 0 ? [reviewResearchHeldLine(writerExclusions.answered)] : []),
      ...addressListLines(reviewAddresses),
      appliedTable,
      // — WHAT THE DRIVER PUT BACK, and why the reviewer has to be told rather than
      // merely handed the file. Every other row in this document is the seat's judgment; a restored row
      // is not. It was removed by the corrective pass with no flag naming it, and the driver put it back
      // whole from the pre-corrective snapshot. A reviewer that cannot tell the two apart weighs a
      // driver-restored finding as the author's corrected judgment — which is the one reading that makes
      // the repair worse than the loss it fixes.
      //
      // IT ALSO OVERRIDES THE NARROWING ABOVE. On a declared scope this dispatch tells the reviewer that
      // every finding outside the scope was compared and did not move, so it need not be re-read. A
      // restored finding DID move — twice — so it must be named as an exception to that or the narrowing
      // quietly excuses the rows most in need of a look.
      restoredTable,
      // — the claims that moved against their own evidence in the pass just applied. Beside the
      // corrections table because it answers the neighbouring question: that one says what the author
      // DID, this says what it did to the join between a claim and its support.
      evidenceTable,
      planAuditCarry,
    ),
    // NO REPAIR TAIL, DECLARED RATHER THAN OMITTED: this dispatch orders a re-write of the reviewer's
    // own verdict file, which the reviewer authored and holds; it is not a repair of a driver-written
    // artifact, so neither the edit tail nor a tool order belongs on it.
    samples: [
      { name: "undeclared scope — the full re-read", tail: "none",
        args: { narrative: "narrative.md", findings: "findings.json", seniorEyeReview: "senior-eye-review.md",
          correctionsScope: { scoped: false, named: [], moved: [] }, appliedTable: "", restoredTable: "", evidenceTable: "", planAuditCarry: "" } },
      { name: "declared scope, with a finding that moved anyway", tail: "none",
        args: { narrative: "narrative.md", findings: "findings.json", seniorEyeReview: "senior-eye-review.md",
          correctionsScope: { scoped: true, named: [1], moved: [4] },
          appliedTable: "| flag | outcome |", restoredTable: "", evidenceTable: "| finding | meter | what moved |", planAuditCarry: "plan-audit carry" } },
      { name: "on the one-decision route, the decisions the correction touched", tail: "none",
        args: { narrative: "narrative.md", findings: "findings.json", seniorEyeReview: "senior-eye-review.md",
          correctionsScope: { scoped: true, named: [2], moved: [] }, appliedTable: "| flag | outcome |", restoredTable: "", evidenceTable: "", planAuditCarry: "",
          concernReview: "THE CONCERNS THIS CORRECTION TOUCHED (1), each with its decision:\n- [c-2] Epsilon BV. Decision: set-aside — different goods\n    against r3: /mark/eu/e3\n\nTHE RUN'S OWN DECISIONS [run]: coverage sufficient; third_party_rights moderate.\n\nWRITER AGAINST DECISIONS (1):\n- c-2: not-in-record — finding 2 names c-2" } },
      // A later review is given every exclusion: the ones it checks, the research obtained after the full review, and
      // the others for reference.
      { name: "declared scope, a named position, and the other exclusions for reference", tail: "none",
        args: { narrative: "narrative.md", findings: "findings.json", seniorEyeReview: "senior-eye-review.md",
          correctionsScope: { scoped: true, named: [], positions: ["/mark/eu/d1"], moved: [] },
          appliedTable: "", restoredTable: "", evidenceTable: "", planAuditCarry: "",
          writerExclusions: { state: "listed", review: "later", changedOnly: true, research: 2,
            lines: ["- QZORVEX — Delta AG (/mark/eu/d1): placement: sheet-2 — near in sound; excluded by the writer as sign: a different ending"],
            reference: ["- ZORVA — Epsilon BV (/mark/eu/e1): placement: watchlist-annex — a shared root; excluded by the writer as unrelated-goods: logistics software"] } } },
    ],
  },
  {
    trigger: "post-repair-review",
    stage: "narrative-refutation",
    key: "narrative-refutation:post-repair-review",
    // THE REVIEW AFTER A DELIVERY-CHECK REPAIR. The first review stays whole; this one reads what the repair
    // changed and every statement that rests on it, with the evidence to check both, and its flags go to one
    // correction. VALUES IN: the list `repair-scope.mjs listForReview` computed from the writer's record before
    // and after the repair. The standing tools and notes, the open-items check and the recording lines are the
    // full review's own, read from one shared text in stages.mjs.
    // `decisions` on the one-judgement route, where no placement runs: the record holding each concern's decision.
    compose: ({ findings, changes, resting, renumbered, coverageChanged, evidence, registerOnly = false, job = {}, skepticFlags, frameReopenReceipt, floorDecisions = null, writerExclusions = null, reviewAddresses = null, decisions = null, concernReview = null }) => lines(
      `This is a review of a repair, not a full review. Earlier in this run the narrative was reviewed in full, and the corrections that review raised went to the writer. The writer has since changed the record again, as listed below.`,
      `Review only what that repair changed, listed below under WHAT THE REPAIR CHANGED, and any statement elsewhere in the narrative or in the findings record, ${findings}, that rests on a changed item. Such a statement no longer holds if the change leaves it untrue, without its support, or incomplete.`,
      `Everything else stands as this run's earlier reviews left it. Do not flag a statement that rests on no changed item.`,
      `From your own manual, skills/narrative-refutation/SKILL.md, use only the checks that bear on these items. Its whole-report checks, its length target for a review and its expectation that a clean review is rare belong to the full review, not to this one. A clean result is a normal outcome here.`,
      `Check each changed item against the evidence named for it, and each statement that rests on a changed item against the new values.`,
      `Say what each flag is about. For a finding, put its number from the list below in \`on\`. For a coverage line, an action, a mark assessment read or a narrative section with a listed address, put that address in \`lines\`. For anything else, begin the flag's text with the item's name exactly as the list gives it.`,
      renumbered ? `Where a finding below shows two numbers, put the first in \`on\`. The second is its number in findings.json.` : "",
      `Your verdict is about the repair. CLEAR: what changed is sound, and every statement that rests on a changed item still holds. CONDITIONAL: a flag needs a correction. BLOCKING: the change makes the report unsafe to sign, under your manual's verdict logic.`,
      `Your flags go to one correction pass by the writer, and nothing reviews that pass again. Make each fix exact.`,
      // On the one-decision route `concernReview` is the decisions the repaired findings rest on (repair-review-run.mjs).
      ...refutationStandingLines({ registerOnly, job, floorDecisions, writerExclusions, addressLines: addressListLines(reviewAddresses), concernReview, narrowed: true }),
      // A repair that rewrites coverage lines can drop an open item; when coverage is untouched, the full review
      // already checked this.
      coverageChanged ? refutationOpenItemsLine({ skepticFlags, frameReopenReceipt }) : "",
      ...REFUTATION_RECORDING_LINES,
      `WHAT THE REPAIR CHANGED. The driver worked this out from the writer's saved record before and after the repair. A value saved again unchanged is not listed.`,
      ...(changes ?? []).map(changeLine),
      resting?.length ? `WHAT RESTS ON THESE CHANGES, as it reads now. Check that each still holds:` : "",
      ...(resting ?? []).map(restingLine),
      `WHERE THE EVIDENCE IS:`,
      evidence?.coverage ? `- For a coverage line: the run's coverage ledger, register-coverage-ledger.json, and the plan-execution check below.` : "",
      evidence?.finding ? (decisions ? `- For a finding: the records it cites, through band_record, and its concern's decision in ${decisions}.`
        : `- For a finding: the records it cites, through band_record, and its row in placements.json.`) : "",
      `- For a narrative section: the source files in your declared inputs, below.`,
    ),
    // NO REPAIR TAIL, DECLARED: like the re-check, this orders the reviewer's own review, recorded through its
    // own tool, which the recording lines name.
    samples: [
      { name: "a repair that changed coverage lines only", tail: "none",
        args: { findings: "findings.json", skepticFlags: "skeptic-flags.json", frameReopenReceipt: "frame-reopen.json",
          changes: [{ kind: "coverage", change: "changed", label: "the coverage line for \"register / EU\"",
            before: { state: "confirmed-clean", note: "searched in full" }, after: { state: "coverage-limited", note: "one class was not read" } },
            { kind: "coverage", change: "added", label: "the coverage line for \"register / UK\"", after: { state: "not-searched", note: "outside the plan" } }],
          resting: [{ kind: "section", title: "Verdict", text: "One conflict needs a decision." }, { kind: "coverage-judgment", value: { sufficient: true, reason: "the plan ran" } }],
          renumbered: false, coverageChanged: true, evidence: { coverage: true, finding: false } } },
      { name: "a prose section and a finding the fold renumbered", tail: "none",
        args: { findings: "findings.json", skepticFlags: "skeptic-flags.json", frameReopenReceipt: "frame-reopen.json",
          changes: [{ kind: "finding", change: "changed", ordinal: 7, delivered: 6, fields: ["band"], before: { band: "Moderate" }, after: { band: "Serious" },
            records: { source_type: "register-vendor", resolved_link: "https://example.invalid/mark/1" } },
            { kind: "section", change: "changed", title: "The spine", before: "The spine was the coined element.", after: "The spine is the coined element." }],
          resting: [{ kind: "action", label: "the action \"a1\"", ordinals: [7], text: "Ask counsel about finding 7." }],
          renumbered: true, coverageChanged: false, evidence: { coverage: false, finding: true } } },
      { name: "on the one-judgement route, a changed finding and its concern's decision", tail: "none",
        args: { findings: "findings.json", skepticFlags: "skeptic-flags.json", frameReopenReceipt: "frame-reopen.json",
          job: { product: "global-preliminary-search" }, decisions: "concern-record.json",
          concernReview: "THE CONCERNS THIS REPAIR TOUCHED (1), each with its decision:\n- [c-4] Delta AG. Decision: finding, Moderate — a live mark for the same goods\n    for r1: /mark/eu/d4\n\nWRITER AGAINST DECISIONS (0):",
          changes: [{ kind: "finding", change: "changed", ordinal: 4, delivered: 4, fields: ["goods"], before: { goods: "software" }, after: { goods: "software for logistics" },
            records: { source_type: "register-vendor", resolved_link: "https://example.invalid/mark/4" } }],
          resting: [], renumbered: false, coverageChanged: false, evidence: { coverage: false, finding: true } } },
      { name: "a register-only run whose repair removed a finding", tail: "none",
        args: { findings: "findings.json", registerOnly: true, skepticFlags: "skeptic-flags.json", frameReopenReceipt: "frame-reopen.json",
          changes: [{ kind: "finding", change: "removed", ordinal: 3, delivered: null, before: { ordinal: 3, mark: "NOVA" } }],
          resting: [], renumbered: false, coverageChanged: false, evidence: { coverage: false, finding: true } } },
      { name: "a changed finding, no exclusion changed, the exclusions for reference", tail: "none",
        args: { findings: "findings.json", skepticFlags: "skeptic-flags.json", frameReopenReceipt: "frame-reopen.json",
          changes: [{ kind: "finding", change: "changed", ordinal: 2, delivered: 2, fields: ["band"], before: { band: "Moderate" }, after: { band: "Low" },
            records: { source_type: "register-vendor", resolved_link: "https://example.invalid/mark/2" } }],
          resting: [], renumbered: false, coverageChanged: false, evidence: { coverage: false, finding: true }, floorDecisions: [],
          writerExclusions: { state: "listed", review: "later", changedOnly: true, research: 0, lines: [],
            reference: ["- ZORVA — Epsilon BV (/mark/eu/e1): placement: watchlist-annex — a shared root; excluded by the writer as unrelated-goods: logistics software"] } } },
    ],
  },
  {
    trigger: "lint-repair",
    // THE CALL SITE COMPUTES THE STAGE. `redo(label, …)` is keyed on the ARTIFACT rather than the label
    // so conversions 5 and 6 inherit it, which means this composer is dispatched against whichever
    // delivery-tail stage failed its pre-delivery lint.
    stage: "*",
    key: "*:lint-repair",
    // THE WRITER'S FORM names both files its call wrote: its faults can sit in the narrative or in a line the report
    // composes from its findings record, and a fault in such a line is named by the finding that owns it, in the
    // numbering its save takes.
    compose: ({ label, file, toolWritten, failures, findings, narrative }) => lines(
      toolWritten?.tool === "record_synthesis"
        ? `This is a fresh session: your earlier synthesis work is not in your context. The driver wrote ${findings} and ${narrative} from your \`record_synthesis\` call. The deterministic pre-delivery checks found these faults in content rendered from that record:`
        : toolWritten
          ? `This is a fresh session: your earlier ${label} work is not in your context — the driver wrote ${file} from your \`${toolWritten.tool}\` call, and the deterministic pre-delivery lint failed these checks on it:`
          : `This is a fresh session: your earlier ${label} work is not in your context — ${file} is already written and the deterministic pre-delivery lint failed these checks on it:`,
      ...failures.map((f) => `- ${f.finding != null ? `finding ${f.finding}: ` : ""}${f.detail || f.id}`),
      toolWritten?.tool === "record_synthesis" ? `Read ${findings} and ${narrative}, then correct the finding or narrative section that owns each fault.` : "",
      // THE ANSWERS RIDE THE WRITER'S ONE REPAIR HERE TOO: a fix that changes a finding (a goods reading refreshed from a
      // record now held whole, among others) reaches the answers that depend on it, in the correction's own step 4.
      toolWritten?.tool === "record_synthesis" ? ANSWERS_STEP : "",
      `Where a check quotes the fetched record's true value, correct the identifier to the record's value EXACTLY (the record is the only permitted source for registry identifiers).`,
      // THE WRITER'S RATING LINE ALLOWS A GOODS REASSESSMENT. Read beside a check that hands newly available goods
      // text, "never re-derive" overrode the repair it sits in; the writer's branch says which check does what.
      // The band is the decision's, so new goods text corrects what the finding says of them only.
      toolWritten?.tool === "record_synthesis"
        ? `Where a check identifies a mismatch in a copied risk tier, copy the quoted finding value exactly. Where a check supplies newly available goods text, correct what the affected finding says of those goods, and leave its band as decided.`
        : `Risk tiers are COPIED from the findings values quoted in the check — never re-derive or re-word them.`,
      toolWritten?.tool === "record_synthesis"
        ? `Fix ONLY what the checks name, and the answers that depend on those changes; change nothing else.`
        : `Fix ONLY what the checks name; change nothing else.`,
      // THE WRITER'S SAVE MERGES A PATCH; EVERY OTHER TOOL HERE TAKES ITS WHOLE PAYLOAD. `record_synthesis`
      // holds the record it last accepted and merges a patch into it, so the writer sends only the change, in
      // the shape its correction message uses. The other tools a delivery repair reaches render their artifact
      // from the call they are sent, so they keep the complete-payload line.
      toolWritten?.tool === "record_synthesis"
        ? `Apply the fix in ONE \`record_synthesis\` PATCH call, sending only the change: \`narrative\` carrying only the sections you corrected; \`findings_patch\` carrying the complete corrected finding object(s), each with the \`ordinal\` it replaces; and \`findings\` carrying any register you corrected, complete, and never a \`findings[]\` list. The driver merges this patch into the last accepted record, keeps the values the patch does not replace, and renders both files. You hold no Write or Edit tool for it and nothing you write by hand is read.`
        : toolWritten
          ? `Apply the fix by calling \`${toolWritten.tool}\` AGAIN with the corrected values — the COMPLETE payload, not a patch, because the driver re-renders the whole artifact from what you send. You hold no Write or Edit tool for it and nothing you write by hand is read.`
          : editRepairTail(file),
    ),
    // BOTH BRANCHES, AND THE CENSUS REQUIRES BOTH. This composer is the one that can hand a seat either
    // a tool order or a file-edit order depending on how its artifact is written, so a sample set
    // covering one branch would leave the other exactly as unwalked as the seven were before this file.
    //
    // ── AND THE SAMPLE MUST BE THE WALKING STAGE'S OWN, WHICH THE GUARD CAUGHT IMMEDIATELY ───────────
    //
    // The fixed sample below names `record_report_card`. A `stage: "*"` composer is walked for EVERY
    // stage, so the guard read that as "blind-frame is ordered to call record_report_card" and
    // reported seven ordered-but-not-granted findings on its first run. They were artifacts of the
    // SAMPLE, not of the tree: at dispatch, `redo(label, …)` derives `toolWritten` from the artifact that
    // actually failed, so the tool is always the walking stage's own. `samplesForStage` gives the guard
    // that, and the fixed `samples` stay for the census's branch-coverage check.
    // ONE BRANCH, BECAUSE ONLY ONE IS REACHABLE THERE. The guard walks RECORDING stages, whose artifacts
    // are written by the driver off a typed call — so `toolWritten` is never null on them and the
    // file-edit branch cannot be taken. Handing the guard that branch anyway produced a second wave of
    // findings about text no seat on those stages can be served, which is the failure this module's own
    // header names: "a made-up token falls through branches the real tokens never reach, and the guard
    // reported a defect in text no seat can be handed." The edit branch IS exercised — by the fixed
    // `samples` below, which is where the census checks branch coverage.
    samplesForStage: ({ stage, tool, file }) => [
      { name: `${stage}'s own tool-written artifact`, tail: "tool", args: { label: stage, file, toolWritten: { tool }, findings: "findings.json", narrative: file,
        failures: [{ id: "lint_1", detail: "a check the lint named" }] } },
    ],
    samples: [
      { name: "a tool-written artifact", tail: "tool",
        args: { label: "report-card", file: "report-cards/0.md", toolWritten: { tool: "record_report_card" },
          failures: [{ id: "rc_band_mismatch", detail: "band says CLEAR, findings say BORDERLINE" }] } },
      // The writer's branch: its save merges a patch, so it is the one tool-written artifact told to send only
      // the change.
      { name: "the writer's record, which takes a patch", tail: "tool",
        args: { label: "synthesis", file: "narrative.md", toolWritten: { tool: "record_synthesis" }, findings: "findings.json", narrative: "narrative.md",
          failures: [{ id: "narrative_coverage_claim", detail: "a coverage line claims a slice the plan did not run" },
            { id: "prescription-prose", finding: 2, detail: "the sentence composed from finding 2 recommends a filing" }] } },
      // The writer's record on a search whose bands one decision set: new goods text corrects the finding, not its band.
      { name: "the writer's record, on a search whose bands one decision set", tail: "tool",
        args: { label: "synthesis", file: "narrative.md", toolWritten: { tool: "record_synthesis" }, findings: "findings.json", narrative: "narrative.md",
          failures: [{ id: "goods_text_available", finding: 4, detail: "the record's goods are now held whole" }] } },
      // THE SAMPLE MOVED STAGES RATHER THAN FLIPPING ITS SHAPE. It read
      // `{label:"synthesis", file:"narrative.md", toolWritten:null}`, and when the writer converted, the
      // sample-honesty arm fails it by name — narrative.md now has a row. Flipping this entry to
      // tool-written satisfies that arm and leaves the EDIT BRANCH WITH NO SAMPLE AT ALL, silently,
      // which is the branch the comment above says these fixed samples exist to cover. So it names a
      // stage whose seat still authors its own file: case-law writes case-law-findings.md by hand and
      // holds Write to do it. When that one converts, this sample moves again — it does not flip.
      { name: "a hand-written artifact", tail: "edit",
        args: { label: "case-law", file: "case-law-findings.md", toolWritten: null,
          failures: [{ id: "cl_citation_unquoted", detail: "citation not quoted from the fetched source" }] } },
    ],
  },
  {
    trigger: "finding-reemit",
    stage: "synthesis",
    key: "synthesis:finding-reemit",
    compose: ({ findings, quarantined }) => lines(
              // — THE LAST BIG RE-EMISSION IN THE PIPELINE, and the reason it was the last one left. Three of
      // this site's own siblings are on repair-write-mode.test.mjs's CONVERTED list ("synthesis corrections-
      // reach", "synthesis actions-missing", "synthesis record re-rate") — including the leg that runs
      // IMMEDIATELY after this one, enforceCorrectionsReachFindings. This pass was not, so the corrective
      // turn was ordered to re-emit a complete narrative and a complete findings.json to apply a handful of
      // flags, and then its own follow-up was told to patch. Measured on the 2026-08-09 round it fired on
      // 4 of 4 clearances at 707.7 / 406.2 / 746.3 / 293.3 s, on the serial critical path every time.
      // repair-contract.mjs carries the measurement that settles the write mode: on the register-digest
      // flush, two full re-emissions failed at 1,402 s and 1,506 s and the attempt that PASSED patched, in
      // 578 s — "retyping a 160 KB document IS the latency".
      // The direction is scoped to the two files by name BEFORE the Edit tool is offered, per the hazard
      // GRID_SCOPED records: the rulings tail below names the placement file precisely to forbid re-reading
      // it, and an unscoped Edit affordance beside a named path is an invitation to edit it.
      `This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo the analysis.`,
              `Exactly ${quarantined.length} finding object(s) in ${findings} failed the strict parse. Fix ONLY these objects and change NOTHING else:`,
              ...quarantined.map((q) => `- "${q.mark}" (index ${q.index}): ${String(q.error ?? "invalid shape").slice(0, 160)}`),
              `THE FINDINGS CONTRACT IS CLOSED — MINIMAL EDIT ONLY: change the smallest set of existing fields these errors require; NEVER invent a key, a state, or an enum value. A correction that cannot be expressed in existing fields goes in the finding's prose/impact text. ONE exception: a finding re-typed TO "off-field" also gets "off_field_ground" ("different-field" only where its goods_proximity reads "low", else "no-material-risk"), re-typing away from off-field removes it, and every finding that is not "withdrawn" carries a non-empty "legal_position" and "practical_position".`,
              `Send the correction with \`record_synthesis\`: a PATCH call carrying \`findings_patch\` — the complete corrected finding object(s), each with the \`ordinal\` it replaces — and nothing else. The driver merges this patch into the last accepted record, keeps the values the patch does not replace, and renders both files. There is no file for you to write or edit and nothing you write by hand is read.`,
            ),
    samples: [{ name: "one quarantined finding object", tail: "tool", args: { findings: "findings.json", quarantined: [{ mark: "NOVA", index: 2, error: "band missing" }] } }],
  },
  {
    trigger: "action-reemit",
    stage: "synthesis",
    key: "synthesis:action-reemit",
    compose: ({ findings, bad }) => lines(
        `This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo the analysis.`,
        `Exactly ${bad.length} object(s) in the "actions" register of ${findings} failed the strict parse. Fix ONLY these objects and change NOTHING else — no finding changes, no new actions, none removed:`,
        // The id is what the seat can find its own row by; `kind` is echoed because a kind defect is
        // the one case where the id alone does not locate the fault in the seat's own reading.
        ...bad.map((q) => `- action id ${q.id ?? "(unreadable)"}${q.kind ? ` (kind "${String(q.kind).slice(0, 40)}")` : ""} at index ${q.index}: ${String(q.error ?? "invalid shape").slice(0, 160)}`),
        `THE ACTION CONTRACT IS CLOSED — MINIMAL EDIT ONLY. Each action is EXACTLY {"id","kind","text","ordinals"} plus an OPTIONAL "deadline" {"kind","date"} and an OPTIONAL "condition" (CONDITION kinds only). A deadline, when present, needs a date and may include a kind. Change the smallest set of existing fields these errors require and NEVER invent a key. Do not resolve a defect by DELETING the action: a forward legal step your own opinion names must survive this edit, and a dropped condition changes the delivered verdict.`,
        `Send the complete actions list in \`findings.actions\` through \`record_synthesis\`. Send every existing action and all its fields, including any condition and deadline. Change only the fields this repair identifies. The driver is holding your findings and re-renders from them; nothing else moves, and there is no file for you to write or edit.`,
      ),
    samples: [{ name: "one malformed action", tail: "tool", args: { findings: "findings.json", bad: [{ id: "a1", kind: "consent", index: 0, error: "no ordinals" }] } }],
  },
  {
    trigger: "ask-answer-reemit",
    stage: "synthesis",
    key: "synthesis:ask-answer-reemit",
    compose: ({ findings, bad }) => lines(
        `This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo the analysis.`,
        `Exactly ${bad.length} object(s) in the "ask_answers" array of ${findings} failed the strict parse. Fix ONLY these objects and change NOTHING else — no finding changes, no action changes:`,
        ...bad.map((q) => `- ask_answers index ${q.index}${q.ask ? ` (ask "${q.ask}")` : ""}: ${String(q.error ?? "invalid shape").slice(0, 160)}`),
        `THE SHAPE IS CLOSED — MINIMAL EDIT ONLY. Each entry is EXACTLY {"ask","answer"} plus an OPTIONAL "ordinals" array of finding ordinals. \`ask\` is the requester's instruction VERBATIM (it is the join key to the frozen intake asks). \`answer\` is the ANSWER ALONE — never prefixed with "You asked: … →", which the driver adds when it builds the section. Do not resolve a defect by DELETING the entry: the ask was committed at intake and would then ship unanswered.`,
        `Send the corrected entries with \`record_synthesis\` as a PATCH call carrying only "ask_answers" — the complete array with these entries fixed. The driver is holding your findings and re-renders from them; nothing else moves, and there is no file for you to write or edit.`,
      ),
    samples: [{ name: "one malformed ask answer", tail: "tool", args: { findings: "findings.json", bad: [{ index: 1, ask: "check the EU register", error: "answer missing" }] } }],
  },
  {
    trigger: "late-bind",
    stage: "register-digest",
    key: "register-digest:late-bind",
    compose: ({ registerFindings, bind }) => lines(
        `This is a fresh session: your earlier register-digest work is not in your context, and the unit files are among the inputs listed below. Your prior digest is ${registerFindings}. Do NOT redo it from scratch and do NOT run any new searches.`,
        `The applicant has been named mid-run: ${bind.customer}.${bind.exclusions.length ? ` Affiliate/exclusion set: ${bind.exclusions.join(", ")}.` : ""}`,
        `Re-classify your existing findings against this: marks owned by the applicant/exclusion set are the client's OWN rights (not conflicts — move them out of the adverse tiers and note them as own-rights context); any finding previously treated as candidate-self resolves normally. Everything the re-classification does not touch stays as it is.`,
        // ── CONVERTED (conversion 11). `editRepairTail(registerFindings)` stood here and ordered
        // targeted Edits of a file whose only writer is now the driver — the superseded path the
        // golden rule bans, and the exact shape recording-agreement direction (a) refuses by name.
        //
        // A WHOLE RE-SEND, not a patch, and the conversion is what makes that the cheap option. Under
        // the old dictation a re-send meant retyping the entire document, so a targeted Edit was the
        // only affordable repair. A row is now a uri, a reason and a token: re-sending every row costs
        // less than the document's Sheet-1 table did, and it removes the failure mode a targeted edit
        // has here — a re-classification that moves a finding between tiers has to touch two places at
        // once, and an Edit that lands one of them leaves the document self-contradictory.
        `Send the RE-CLASSIFIED result with \`record_register_digest\` — the COMPLETE set of rows, not a diff: every findings_row, incumbent_row and negative_row that still belongs, with the ones you moved in their new place. The driver re-renders the document from what you send, so a row you do not re-send is a row you have dropped. There is no file for you to write or edit and nothing you write by hand is read.`,
      ),
    samples: [{ name: "an applicant named mid-run, with exclusions", tail: "tool", args: { registerFindings: "register-findings.md", bind: { customer: "Acme SA", exclusions: ["Acme GmbH"] } } }],
  },
  {
    trigger: "connotation-remedy",
    stage: "common-law-half",
    key: "common-law-half:connotation-remedy",
    compose: ({ findingsFile, gridSpecPath, tok }) => lines(
        `This is a fresh session: your earlier common-law work is not in your context, and your findings file is ${findingsFile}. Do NOT redo the sweep and do NOT rewrite your findings file. You own this matter's MEANING SWEEP (your spec: ${gridSpecPath}).`,
        `The MERGED findings failed the meaning-receipts gate (${abbrev(tok, 160)}). Fix exactly this: ensure ${correctionHint(tok, { gridLedgerName: gridLedgerNameFor(findingsFile) })}.`,
        `Everything else in your half stays exactly as it is — the driver re-merges the halves and re-runs the canonical gate in code.`,
        `Record the outstanding rulings ONLY by calling the \`record_dispositions\` tool with grid_spec_path = ${gridSpecPath} — never by writing or editing any file. Everything already recorded is kept; stop when the tool's answer reports nothing outstanding.`,
      ),
    samples: [{ name: "a meaning-receipts refusal", tail: "tool", args: { findingsFile: "common-law-a.md", gridSpecPath: "grid-a.json", tok: "invalid_file:common-law.md:connotation_search_missing" } }],
  },
  {
    trigger: "plan-join-fresh",
    stage: "register-unit",
    key: "register-unit:plan-join-fresh",
    route: "freshMessage",
    compose: ({ axis, registerPlan, bandPath, entries = [] }) => lines(
        `Execute the FROZEN register plan for axis "${axis}": call register_execute_plan ONCE with {"plan_path": ${JSON.stringify(registerPlan)}, "axis": "${axis}", "output_path": ${JSON.stringify(bandPath)}${entries.length ? `, "qids": ${JSON.stringify(entries.map((e) => e.qid))}` : ""}} — the tool runs ${entries.length ? "ONLY those dictated entries, the ones with no band block yet," : "this axis's dictated entries"} and MERGES the band itself (every other block stays as it is; the missing dictated blocks land, qids stamped). Do NOT run the entries manually, do NOT edit the band yourself, author NO clearance verdict.`,
        `Return ONLY: the band path + the tool's summary line.`,
      ),
    samples: [{ name: "a fresh plan execution", tail: "tool", args: { axis: "eu", registerPlan: "register-plan.json", bandPath: "bands/eu.md", entries: [{ qid: "q1" }] } }],
  },
  {
    trigger: "plan-join",
    stage: "register-unit",
    key: "register-unit:plan-join",
    compose: ({ axis, registerPlan, bandPath, entries }) => lines(
        `This is a fresh session: your earlier register-unit work (axis "${axis}") is not in your context. Your unit digest stands — do NOT redo it.`,
        `These DICTATED plan entries have no band block yet:`,
        ...entries.map((e) => `- qid "${e.qid}": ${e.predicate} ${e.terms ? `names ${JSON.stringify(e.terms)}` : `"${e.term}"`} · nice_classes ${JSON.stringify(e.nice_classes)}${e.regions?.length ? ` · regions ${JSON.stringify(e.regions)}` : ""} · expected: ${e.expected_kind}`),
        `Close them by calling register_execute_plan ONCE with {"plan_path": ${JSON.stringify(registerPlan)}, "axis": "${axis}", "output_path": ${JSON.stringify(bandPath)}, "qids": ${JSON.stringify(entries.map((e) => e.qid))}} — the tool runs ONLY those entries and MERGES the band itself (your judgment blocks and every other block stay as they are; the missing dictated blocks land, qids stamped). Do NOT run the entries manually or edit the band yourself, and do not call it without qids: that re-runs every entry on the axis.`,
        `Return ONLY: the band path + the tool's summary line.`,
      ),
    samples: [{ name: "one dictated entry with no band block", tail: "tool", args: { axis: "eu", registerPlan: "register-plan.json", bandPath: "bands/eu.md", entries: [{ qid: "q1", predicate: "identical", term: "NOVA", nice_classes: [9], expected_kind: "exact" }] } }],
  },
  // The web search's findings mint register cross-checks after the reading step has decided its plan
  // (cross-check-wait.mjs), so it is asked once more, in its own session. The second line is the only one
  // this follow-up adds; the rest is the reading step's own wording.
  {
    trigger: "xcheck-decide",
    stage: "register-unit",
    key: "register-unit:xcheck-decide",
    // A fresh session cannot infer the tool's arguments, so the caller supplies all three; and it never saw the opening
    // message, so the caller supplies the order and the profile its market list and class line are read from.
    compose: ({ axis, registerPlan, bandPath, entries, job = null, profile = null, supplementalLane = false }) => lines(
        `This is a fresh session: your earlier register-unit work (axis "${axis}") is not in your context. Your unit digest stands — do NOT redo it.`,
        `The web search's findings named these register questions after your reading. They wait for you like the families in your plan:`,
        ...entries.map((e) => `- qid "${e.qid}": ${e.predicate} "${e.term}" · nice_classes ${JSON.stringify(e.nice_classes)}${e.from ? ` · from ${e.from}` : ""}`),
        `For \`register_execute_plan\`, use \`plan_path: ${JSON.stringify(registerPlan)}\`, \`axis: ${JSON.stringify(axis)}\`, and \`output_path: ${JSON.stringify(bandPath)}\`; pass only the qids you released.`,
        DECIDE_WAITING_FAMILIES,
        ...followupScopeLines({ job, profile, supplementalLane }),
        `Return ONLY: the band path + the tool's summary line.`,
      ),
    samples: [{ name: "a cross-check the web search named", tail: "tool", args: { axis: "primary-sweep", registerPlan: "register-plan.json", bandPath: "bands/primary-sweep.md", entries: [{ qid: "xcheck-owner-lanternwick-studio", predicate: "owner", term: "Lanternwick Studio", nice_classes: ["9"], from: "https://shop.example.com/lanternwick" }] }  },
      { name: "a cross-check the web search named, with the order's markets and classes", tail: "tool", args: { axis: "primary-sweep", registerPlan: "register-plan.json", bandPath: "bands/primary-sweep.md", entries: [{ qid: "xcheck-owner-lanternwick-studio", predicate: "owner", term: "Lanternwick Studio", nice_classes: ["9"], from: "https://shop.example.com/lanternwick" }], supplementalLane: true, ...SAMPLE_SCOPE } }],
  },
  {
    trigger: "grid-ledger",
    stage: "common-law",
    key: "common-law:grid-ledger",
    compose: ({ gridLedger, gridSpecPath }) => lines(
        `This is a fresh session: your earlier common-law work is not in your context. Your findings file is already written and stands.`,
        `The grid ledger ${gridLedger} is missing — the deterministic grid call did not complete. Call perplexity_research again with grid_spec_path: ${gridSpecPath}. The tool writes the ledger itself from the API response; do NOT write it yourself and do NOT re-emit the grid JSON.`,
        `Then return ONLY: the grid ledger path + one line confirming the tool reported it written.`,
      ),
    samples: [{ name: "the ledger the grid call never wrote", tail: "tool", args: { gridLedger: "grid-ledger.json", gridSpecPath: "grid-spec.json" } }],
  },
  {
    trigger: "coverage-closure",
    stage: "common-law",
    key: "common-law:coverage-closure",
    compose: ({ findingsFile, suppSpec, suppSpecPath, closable, cellKey }) => lines(
        `This is a fresh session: your earlier common-law work is not in your context, and your findings file is ${findingsFile}. Do NOT redo the full sweep.`,
        suppSpec ? `These ${closable.length} grid cells are recorded as not-executed/coverage-limited with NO mechanical failure behind them — they are closable now. Run them via the DETERMINISTIC supplementary search-as-code grid: call perplexity_research with grid_spec_path: ${suppSpecPath}. The tool runs EXACTLY the dictated cells and WRITES the supplementary ledger to its output_path itself — do NOT save it yourself and do NOT re-emit the grid JSON. The cells:` : "",
        ...(suppSpec ? closable.map((c) => `- ${cellKey(c)}`) : []),
        // The edit direction has to be SCOPED here: this prompt already forbids saving the grid JSON,
        // and the tail below is the first thing in it that hands over the Edit tool. A model that reads
        // "use the Edit tool" as covering the machine ledger produces grid_ledger_unparseable /
        // grid_join_missing — a defect with its own corrective ladder, bought by this change.
        `Then update ONLY those Negative-results matrix rows with their real receipts ("No results" / "No similar listings (N candidates reviewed)" / "Similar listing(s) found — see Findings") and reconcile the Coverage ledger rows they close, preserving everything else. The driver validates grid completeness from the ledgers the tool wrote — never from your prose. The edit direction below covers ${findingsFile} ONLY; the machine ledgers stay the tool's.`,
        editRepairTail(findingsFile),
      ),
    samples: [{ name: "closable cells", tail: "edit", args: { findingsFile: "common-law.md", suppSpec: true, suppSpecPath: "grid-supp.json", closable: [{ variant: "NOVA", channel: "github" }], cellKey: (c) => `${c.variant} × ${c.channel}` } }],
  },
  {
    trigger: "coverage-closure",
    stage: "common-law-half",
    key: "common-law-half:coverage-closure",
    compose: ({ findingsFile, gridSpecPath, suppSpec, suppSpecPath, cells, cellKey }) => lines(
        `This is a fresh session: your earlier common-law work is not in your context, and your findings file is ${findingsFile}. Do NOT redo the full sweep. You own ONE HALF of this matter's grid (your half-grid spec: ${gridSpecPath}).`,
        suppSpec ? `These ${cells.length} grid cells are recorded as not-executed/coverage-limited with NO mechanical failure behind them — they are closable now. Run them via the DETERMINISTIC supplementary search-as-code grid: call perplexity_research with grid_spec_path: ${suppSpecPath}. The tool runs EXACTLY the dictated cells and WRITES the supplementary ledger to its output_path itself — do NOT save it yourself and do NOT re-emit the grid JSON. The cells:` : "",
        ...(suppSpec ? cells.map((c) => `- ${cellKey(c)}`) : []),
        `Then update ONLY those Negative-results matrix rows with their real receipts ("No results" / "No similar listings (N candidates reviewed)" / "Similar listing(s) found — see Findings") and reconcile the Coverage ledger rows they close, preserving everything else. The driver validates grid completeness from the ledgers the tool wrote — never from your prose. The edit direction below covers ${findingsFile} ONLY; the machine ledgers stay the tool's.`,
        editRepairTail(findingsFile),
      ),
    samples: [{ name: "the half-grid form", tail: "edit", args: { findingsFile: "common-law-a.md", gridSpecPath: "grid-a.json", suppSpec: true, suppSpecPath: "grid-supp-a.json", cells: [{ variant: "NOVA", channel: "github" }], cellKey: (c) => `${c.variant} × ${c.channel}` } }],
  },
  {
    trigger: "draft-carry",
    stage: "*",
    key: "*:draft-carry",
    route: "planDraftCarry",
    // THE GATHERING STAYS IN pipeline.mjs, the same seam as `corrective`: `planDraftCarry` re-validates the
    // best draft on disk and decides whether a carry is warranted at all. Only the composition moved.
    compose: ({ out, restore, outstanding, reason, toolWritten }) => lines(
      toolWritten
        ? `A prior pass of this stage in THIS run already produced ${basename(out)} — the driver wrote it from your \`${toolWritten.tool}\` call. It is on disk now and it is ${restore ? "the best version this run has produced" : "the version you are continuing"} — ${outstanding} short of passing. Do NOT redo the sweep and do NOT re-derive the document.`
        : `A prior pass of this stage in THIS run already produced ${basename(out)}. It is on disk now and it is ${restore ? "the best version this run has produced" : "the version you are continuing"} — ${outstanding} short of passing. Do NOT redo the sweep and do NOT re-derive the document.`,
      // — the failing check is an INSTRUCTION here ("Fix exactly this"), and it carries the identifiers
      // the model must reproduce. Cut it silently and the model repairs a value that was never the real one.
      `It failed exactly one check: ${abbrev(String(reason), 300)}. Fix exactly this: ensure ${correctionHint(`invalid_file:${basename(out)}:${reason}`, { gridLedgerName: gridLedgerNameFor(out) })}.`,
      `Everything else in the file already passed — leave it as it stands.`,
      // — BOTH BRANCHES, THE SAME SHAPE AS `*:lint-repair` ABOVE AND FOR THE SAME REASON. This is a
      // `stage: "*"` composer, so it is dispatched against whichever stage parked with a carryable draft —
      // and six of those stages now have their artifact written by the driver off a typed call. Handing
      // one of them `editRepairTail`'s "TARGETED EDITS … using the Edit tool" orders a hand-write at a
      // seat whose grant no longer carries `Write` or `Edit`. Measured on eac78ed before the fix: the
      // composer emitted both an Edit order and a Write order for frame-diff.md, blind-frame-model.json
      // and matter-context.md alike.
      //
      // The class is the one this module's header records, and this is its fourth surface — the ten
      // anchor sites, the max-tokens corrective and the pre-delivery lint rung each closed it in turn,
      // and each time the note said the same thing: a retirement reaches the first-attempt surfaces and
      // misses a correction surface. `toolWritten` is derived at the GATHERING site from the artifact,
      // not from the label, so a seventh conversion inherits this with its row and nothing has to join.
      toolWritten
        ? `Apply the fix by calling \`${toolWritten.tool}\` AGAIN with the corrected values — the COMPLETE payload, not a patch, because the driver re-renders the whole artifact from what you send. Send everything that is already right along with the correction: you hold no Write or Edit tool for it and nothing you write by hand is read.`
        : editRepairTail(out),
    ),
    // THE GUARD WALKS THE SAMPLES, SO A SAMPLE POPULATION THAT EXCLUDES THE CONVERTED ARTIFACTS IS GREEN
    // BY CONSTRUCTION. That is how this defect survived six conversions: both samples below named
    // `common-law.md`, which the driver does not write, and the agreement guard read 19/19 clean
    // while the order it exists to ban stood in the composer. Pointing one sample at a converted artifact
    // reds it immediately and by name. The fixed samples keep the census's branch-coverage check honest.
    //
    // `samplesForStage` IS REQUIRED, and for the reason `*:lint-repair`'s note above gives rather than the
    // one it looks like: a `stage: "*"` composer is walked for EVERY recording stage, so the fixed sample's
    // `record_frame_diff` is read as an order handed to blind-frame, matter-frame, clearance-variants,
    // report-overview, report-card and doubt-closure — six ordered-but-not-granted findings that are
    // artifacts of the SAMPLE, not of the tree. At dispatch the tool is always the walking stage's own,
    // because it is derived from `out`. Removing this hook reproduces all six.
    samplesForStage: ({ stage, tool, file }) => [
      { name: `${stage}'s own carried draft, written by the driver`, tail: "tool",
        args: { out: file, restore: false, outstanding: 2, reason: "a check the validate named", toolWritten: { tool } } },
    ],
    samples: [
      { name: "continuing the version on disk", tail: "edit",
        args: { out: "common-law.md", restore: false, outstanding: 2, reason: "connotation_search_missing", toolWritten: null } },
      { name: "restoring a better draft over the on-disk one", tail: "edit",
        args: { out: "common-law.md", restore: true, outstanding: 1, reason: "grid_join_missing", toolWritten: null } },
      { name: "a carried draft the driver writes from a typed call", tail: "tool",
        args: { out: "frame-diff.md", restore: true, outstanding: 1, reason: "framediff_reopen_missing",
          toolWritten: { tool: "record_frame_diff" } } },
    ],
  },
  {
    trigger: "digest-flush",
    stage: "register-digest",
    key: "register-digest:digest-flush",
    inPlace: "driver/digest-queue.mjs",
    compose: ({ registerFindingsPath, sections }) => buildFlushFollowup({ registerFindingsPath, sections }),
    samples: [{ name: "one queued section", tail: "declared-by-the-composer",
      args: { registerFindingsPath: "register-findings.md", sections: ["eu"] } }],
  },
  {
    trigger: "frame-reopen-directive",
    stage: "register-unit",
    key: "register-unit:frame-reopen-directive",
    inPlace: "driver/stages.mjs",
    compose: ({ paths, axis, directives, supplementalLane, job, profile }) =>
      buildFrameReopenFollowup({ paths, axis, directives, supplementalLane, job, profile }),
    samples: [
      { name: "the main lane", tail: "declared-by-the-composer",
        args: { paths: SAMPLE_PATHS, axis: "eu", directives: [{ item: "itch.io", observation: "unsearched" }], supplementalLane: false } },
      { name: "the supplemental lane", tail: "declared-by-the-composer",
        args: { paths: SAMPLE_PATHS, axis: "eu", directives: [{ item: "itch.io", observation: "unsearched" }], supplementalLane: true } },
      { name: "the supplemental lane, with the order's markets and classes", tail: "declared-by-the-composer",
        args: { paths: SAMPLE_PATHS, axis: "eu", directives: [{ item: "itch.io", observation: "unsearched" }], supplementalLane: true, ...SAMPLE_SCOPE } },
    ],
  },
  {
    trigger: "escalation",
    stage: "register-unit",
    key: "register-unit:escalation",
    inPlace: "driver/stages.mjs",
    compose: ({ paths, axis, flags, supplementalLane, job, profile }) =>
      buildEscalationFollowup({ paths, axis, flags, supplementalLane, job, profile }),
    samples: [
      { name: "the main lane", tail: "declared-by-the-composer",
        args: { paths: SAMPLE_PATHS, axis: "eu", flags: [{ axis: "eu", reason: "coverage-limited" }], supplementalLane: false } },
      { name: "the supplemental lane", tail: "declared-by-the-composer",
        args: { paths: SAMPLE_PATHS, axis: "eu", flags: [{ axis: "eu", reason: "coverage-limited" }], supplementalLane: true } },
      { name: "the supplemental lane, with the order's markets and classes", tail: "declared-by-the-composer",
        args: { paths: SAMPLE_PATHS, axis: "eu", flags: [{ axis: "eu", reason: "coverage-limited" }], supplementalLane: true, ...SAMPLE_SCOPE } },
    ],
  },
  {
    trigger: "envelope-close",
    stage: "register-unit",
    key: "register-unit:envelope-close",
    inPlace: "driver/stages.mjs",
    compose: ({ paths, axis, rows, supplementalLane, job, profile }) =>
      buildEnvelopeCloseFollowup({ paths, axis, rows, supplementalLane, job, profile }),
    samples: [{ name: "two outstanding rows", tail: "declared-by-the-composer",
      args: { paths: SAMPLE_PATHS, axis: "eu", rows: 2, supplementalLane: false } },
    { name: "two outstanding rows, with the order's markets and classes", tail: "declared-by-the-composer",
      args: { paths: SAMPLE_PATHS, axis: "eu", rows: 2, supplementalLane: false, ...SAMPLE_SCOPE } }],
  },
  {
    trigger: "frame-reopen-retry",
    stage: "register-unit",
    key: "register-unit:frame-reopen-retry",
    route: "freshMessage",
    inPlace: "driver/stages.mjs",
    compose: ({ paths, axis, directives, supplementalLane, job, profile }) =>
      buildFrameReopenRetryMessage({ paths, axis, directives, supplementalLane, job, profile }),
    samples: [{ name: "the retry after a reopen", tail: "declared-by-the-composer",
      args: { paths: SAMPLE_PATHS, axis: "eu", directives: [{ item: "itch.io", observation: "unsearched" }], supplementalLane: false } },
    { name: "the retry after a reopen, with the order's markets and classes", tail: "declared-by-the-composer",
      args: { paths: SAMPLE_PATHS, axis: "eu", directives: [{ item: "itch.io", observation: "unsearched" }], supplementalLane: false, ...SAMPLE_SCOPE } }],
  },
  {
    trigger: "grid-ledger",
    stage: "common-law",
    key: "common-law:grid-ledger-no-spec",
    // THE LEGACY ARM OF THE SAME TERNARY, and it is the composer this issue's own method nearly missed.
    // `const followup = ctx.gridSpecPath ? lines(…) : lines(…)` reads as ONE composer to any scan that
    // takes the first `lines(` and stops. It is a SECOND, with a different instruction: no grid spec
    // exists, so the seat is told to save the stdout it already holds rather than to re-call the tool.
    // Its key differs from the spec'd arm because both dispatch under `trigger: "grid-ledger"` on the
    // same stage — a trigger-only key would have resolved both to whichever came first.
    compose: ({ gridLedger }) => lines(
      `This is a fresh session: your earlier common-law work is not in your context. Your findings file is already written and stands.`,
      `One artifact is missing: save the grid call's stdout JSON VERBATIM to ${gridLedger} — the single stdout object, or a JSON ARRAY of the per-batch stdout objects in batch order. Copy it exactly as the tool returned it; do not reformat, re-type, or judge.`,
      `Then return ONLY: that absolute path + one line confirming the save.`,
    ),
    samples: [{ name: "no grid spec — save the stdout already held", tail: "none",
      args: { gridLedger: "grid-ledger.json" } }],
  },
];

/** @returns {object|undefined} the registered composer for a dispatch `trigger`. */
export const composerFor = (key) => REPAIR_COMPOSERS.find((c) => c.key === key);

/**
 * Every registered key, for the discovery census to compare the source against.
 *
 * THE KEY IS `stage:trigger`, NOT the trigger alone. `coverage-closure` exists on
 * `common-law` AND on `common-law-half` with genuinely different composers, so a trigger-only key would
 * resolve both halves to whichever entry came first — the guard would then walk one composer twice and
 * never see the other. That is this issue's own failure mode, rebuilt inside its fix.
 */
export const REGISTERED_KEYS = REPAIR_COMPOSERS.map((c) => c.key);

/**
 * Compose a registered repair followup, or REFUSE.
 *
 * "Registered or it does not reach a seat" is enforced here rather than only in CI: an unregistered
 * trigger throws at the dispatch site instead of quietly composing text no guard has ever walked. The
 * census in `driver/test/repair-composer-registry.test.mjs` is what makes it a build failure; this is
 * what makes it impossible at runtime.
 */
export function repairFollowup(key, args) {
  const c = composerFor(key);
  if (!c) {
    throw new Error(`[repair-composers] no registered composer for "${key}". A bespoke repair `
      + `instruction must be registered in driver/repair-composers.mjs before it can reach a seat — an `
      + `unregistered composer is invisible to the recording-agreement guard, which walks only the registry.`);
  }
  return c.compose(args ?? {});
}

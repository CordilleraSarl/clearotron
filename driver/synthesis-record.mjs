// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// synthesis-record.mjs — the recording transport for the writer's narrative and its findings record.
//
// The writer produces the report's substance, and until now it wrote both of its artifacts as free
// prose with Write/Edit: `narrative.md` by authoring it, `findings.json` by authoring the JSON. Every
// check on either one therefore ran AFTER the file existed, over text — and a prose regex cannot do
// this job. Measured over the delivered corpus (2026-08-25,): 31 of 32 positives
// false, and before/after corrective pairs indistinguishable on 9 of 12 variants. It fired on the real
// sentence too, so the failure is not sensitivity — it is that truth about coverage needs typed values
// joined to the run's own data, and prose has neither.
//
// The seat now hands VALUES and the driver renders `narrative.md`. `findings.json` was ALREADY typed
// values; what changes is that it arrives through the call instead of being authored as a file, which
// is what lets the joins below run at write time.
//
// ── WHAT THIS DOES *NOT* CONVERT, AND IT IS A RULING, NOT AN OVERSIGHT ──────────────────────
//
// The per-finding write-ups are NOT rendered from `findings.json`. `stages.mjs`' contract element for
// them classes the second authoring `mechanical:code-rendered` and its `why` records ruling D3 on
// (2026-08-19): the direction "findings.json authored, per-finding prose rendered
// from it" was put in front of the owner beside the alternative and ruled AGAINST — report-card holds
// the single authored wording, the typed fields carry the reads it is written from, "nobody builds the
// inverse pattern". So what this renders is the CROSS-FINDING material, which is what no other
// artifact holds: the spine, the verdict read, the calibration answers, the coverage honesty read and
// the intake-ask answers. A future reader wondering why the obvious extra step was not taken: it was
// considered, priced and refused.
//
// ── IT VALIDATES THROUGH THE SHIPPED PARSERS, NOT A COPY ───────────────────────────────────────────
//
// Same posture as the reviewer's transport and skeptic-record.mjs: after rendering, this module reads
// its own bytes back through the functions the pipeline actually runs against these files —
// `parseFindingsJson` for the record, and for the narrative the four checks `validators.narrative`
// applies plus `findCoverageRecommendations` — and refuses on any disagreement. A transport rendering
// by its own idea of the shape while verify.mjs kept its own regexes would rebuild the
// dictated-shape-with-a-second-parser seam this whole category exists to close.
//
// ── THE COVERAGE JOIN IS THE POINT OF THE ISSUE, AND IT RUNS HERE ──────────────────────────────────
//
// The digest one stage earlier already refuses a clean claim over an unexecuted axis
// (`findUnexecutedCleanClaims`) — it can, because its coverage rows are typed. The writer's were
// prose, so the same check had nothing to run on. They are typed now, so it runs: a `confirmed-clean`
// row whose area does not join the plan-execution receipt is refused AT THE CALL, in the turn where
// restating it is free, rather than at a gate whose only repair is a forced re-ask of the whole stage.
import { writeFileSync, appendFileSync, mkdirSync, readFileSync, existsSync, renameSync, rmSync } from "node:fs";
import { captureCall, stampVerdict } from "./call-capture.mjs";
import { join, dirname } from "node:path";
import { parseFindingsJson, findingsProblems, COVERAGE_AREA_STATES, topKeysForVersion, validateFindingForSave, isUseCheckNoResult, findingOrdinalInvalid, FINDINGS_SCHEMA_VERSION, joinAskToAnswer, SAME_OWNER_UNLISTED, sameOwnerRecordsIn } from "./findings-model.mjs";
import { heldResearchAnswers, isResearchAnswer, questionKey, NO_SEARCH_RESULT } from "./research-answers.mjs";   // a "no result" names a question that completed
import { writeResearchChecks } from "./research-checks.mjs";   // the research behind the use checks, written for the review
import { normalizeRecordUri } from "./registry-fidelity.mjs";   // the duty's own reading of a record uri
import { setAsideRecordOf } from "./placement-decisions.mjs";   // a record placement set aside, which a correction may add
import { deliversWebPosition, isWebPositionId, webPositionOf } from "./web-positions.mjs";   // a web-only position, which a correction may add
import { readFrozenMethod, FROZEN_METHOD_FILE } from "./framework-method.mjs";
import { findCoverageRecommendations } from "./verify.mjs";
import { declinationCallPaths, readDeclinations } from "./declination-tool.mjs";   // — the seat's own declines, read by the driver never asserted by the seat
import { reconcileDeclinationDuty, declinationDutyRefusal, positionRecords } from "./declination-duty.mjs";
import { findingUris } from "./record-carry.mjs";   // one derivation of "which records did the findings name", called not copied
import { foldAfterSave } from "./record-fold.mjs";   // once the delivery seam is passed, the saved record is folded again
import { SAVED_FINDINGS_FILE } from "./saved-findings-block.mjs";   // the file a later attempt is handed the saved findings in
import { runLog } from "./log.mjs";   // what the transport read a call as goes to the run's record, never to the model's answer
import { readStepNamesHanded, stepNamesTrace, stepsKeptForVerdict } from "./step-names-handed.mjs";   // a step naming a party no finding identifies
import { intakeAskChecks, pageNameLines, stepPartyNames, textNamesParty } from "./predelivery-lint.mjs";   // a step's parties, read as the reference check reads them; an instruction's answer, joined as the delivery check joins it
import { recordOriginsOr, blankOnRepeat, recordBlanking, FOREIGN_HOST_TOKEN } from "./foreign-record-links.mjs";   // a foreign record link: refused once, then blanked
import { driverDir, paths, readJson } from "./run-record.mjs";
import { weighedSourceTest, sameOwnerJoinedTest } from "./weighed-sources.mjs";   // a finding's weighed_sources are held to its concern's decision; a same-owner registration is listed as the owner's
import { followUpKindsOf } from "./follow-up-twins.mjs";   // the search each deferred directive recorded
import { partnerConditionFaults, partnerConditionRefusal, PARTNER_CONDITION_TOKEN } from "./partner-condition.mjs";   // a partner's open authority is a condition, never coexistence
export const NARRATIVE_FILE = "narrative.md";
export const FINDINGS_FILE = "findings.json";

/** The narrative's sections, in render order. The ask section renders LAST — see renderNarrative. */
export const NARRATIVE_SECTIONS = ["verdict", "coverage", "spine", "calibration", "ask_answers"];

/** Where the call's evidence lives — the driver's own record of what the seat handed it. */
export function synthesisCallPaths(runDir) {
  const dir = paths(runDir).synthesisCalls;
  // TWO FILES, AND THE SPLIT IS LOAD-BEARING. `payload` is what ARRIVED, written before the decision —
  // the forensic record, including calls that were refused. `accepted` is the last call that PASSED,
  // and it is the merge base a repair patches onto. Reading the forensic file as the merge base would
  // let a refused call become the thing the next repair is built on.
  // THREE FILES. `payload` is what ARRIVED, written before the decision. `accepted` is the last call that
  // PASSED, and it is the merge base a repair patches onto. `refusals` is every call that was turned
  // away, appended.
  //
  // The refusal log exists because the conversion moved WHERE a defect is caught, and moving it left no
  // trace. Before, a malformed record reached disk, a validator named it, and the driver re-dispatched
  // with a composer that named the family — three events in the run's journal. Now the transport refuses
  // at the call and the seat restates in the same turn, which is better and was INVISIBLE: nothing in
  // the run said the defect had ever happened. A run that corrects itself silently cannot be audited,
  // and "no defect occurred" and "a defect occurred and was fixed" must not look the same.
  return { dir, payload: join(dir, "call-001.json"), accepted: join(dir, "accepted.json"),
    refusals: join(dir, "refusals.jsonl") };
}

const isStr = (s) => typeof s === "string" && s.trim() !== "";
// The save's refusal of an instruction whose answer does not join it, and the instructions the delivery check would fail.
const ASK_UNANSWERED = "synthesis_ask_unanswered";
const unjoinedAsks = (asks, given) => intakeAskChecks({ intakeAsks: asks, askAnswers: given }).filter((c) => !c.pass);

/**
 * A LATER SAVE NEVER LOSES AN ANSWER THE RECORD HOLDS. PURE. A save that sends no answers register keeps the held one
 * whole. One that sends a register: an instruction the held register answers and the sent one does not keeps its held
 * answer, and one the save answers takes the save's. An entry that answers no instruction is then the save's own word, as
 * sent, so a fragment can be replaced by the whole instruction. A held answer is added only where it joins its instruction
 * and unjoins none the save joined, judged by the delivery check's own join. Returns `{answers, kept}`, `kept` the checks
 * whose instruction took its held answer.
 */
export function keepHeldAnswers(asks, held, sent) {
  const out = Array.isArray(sent) ? [...sent] : [];
  if (!asks?.length || !Array.isArray(held) || !held.length) return { answers: sent, kept: [] };
  if (sent == null) {
    const kept = intakeAskChecks({ intakeAsks: asks, askAnswers: held }).filter((c) => c.pass).map((c) => c.id);
    return { answers: held, kept };
  }
  const joinedBy = (list) => new Set(intakeAskChecks({ intakeAsks: asks, askAnswers: list }).filter((c) => c.pass).map((c) => c.id));
  let joined = joinedBy(out);
  const kept = [];
  asks.forEach((a, i) => {
    const id = `intake-ask:${i + 1}:register`;
    const was = joined.has(id) ? null : joinAskToAnswer(a?.ask, held);
    if (!was) return;
    const now = joinedBy([...out, was]);
    if (!now.has(id) || [...joined].some((x) => !now.has(x))) return;
    out.push(was);
    joined = now;
    kept.push(id);
  });
  return kept.length ? { answers: out, kept } : { answers: sent, kept };
}
const para = (s) => String(s).trim();

/**
 * Render narrative.md from typed values. PURE, and the single authority for the shape.
 *
 * "## Answers to your instructions" renders LAST and its line shape is not the seat's choice:
 * `validators.narrative` matches the heading with `/^##\s*Answers to your instructions\s*\n(…)/im` and
 * then counts `/^-\s*You asked\b/gim` inside it, stopping at the NEXT `#`/`##` heading. A section
 * rendered before another heading would have its answers counted only as far as that heading — so the
 * ordering is what makes the count total rather than a coincidence of what follows it.
 *
 * The driver supplies the `- You asked: <ask> → ` label and the seat supplies the answer ALONE. That
 * split is the delivered defect this render closes: a seat writing the whole line shipped
 * "- You asked: EU register only → You asked: 'EU register only.' → Satisfied…" to a client, because
 * the label was in the dictation and the seat restated it. A label the seat cannot write is a label it
 * cannot double.
 */
export function renderNarrative({ spine, verdict, coverage, calibration, askAnswers } = {}) {
  // `coverage.rows` and `askAnswers` are passed in FROM THE FINDINGS RECORD by `acceptSynthesis` — they
  // are never a second set the seat authored for this document. See THE ONE SET OF ROWS below.
  const out = [];
  const section = (title, body) => {
    if (!body || (Array.isArray(body) && !body.length)) return;
    out.push(`## ${title}`, "");
    for (const p of (Array.isArray(body) ? body : [body])) out.push(para(p), "");
  };
  // ── THE ORDER IS THE DOCTRINE'S, AND IT IS A PRODUCT RULE, NOT A LAYOUT PREFERENCE ─────────────
  //
  // synthesis-rules.md → "Section ordering": verdict first, then what was looked for and not found,
  // then what was found — "a reader who stops after the first paragraph should have the answer; a
  // reader who stops after the second should know the answer's coverage." The first cut of this render
  // led with the spine, which reverses exactly that. Now the driver owns the order, the rule is kept
  // HERE, where it cannot be got wrong by a seat, rather than asked for in prose and hoped for.
  section("Verdict", verdict);
  if (coverage?.rows?.length || coverage?.read) {
    out.push("## Coverage", "");
    if (coverage.read) out.push(para(coverage.read), "");
    for (const r of coverage.rows ?? []) {
      // ONE LINE PER ROW, and the state renders as a bare token rather than a sentence. The report's
      // own coverage surface keys off findings.json's rows; this is the lawyer-readable mirror, so the
      // two must not be able to say different things — same rows, one render each.
      out.push(`- ${r.area} — ${r.state}${isStr(r.note) ? `: ${para(r.note)}` : ""}`);
    }
    out.push("");
  }
  section("The spine", spine);
  if (calibration?.length) {
    out.push("## Calibration challenges", "");
    for (const c of calibration) {
      out.push(`**${para(c.challenge)}**`, "", para(c.answer), "");
    }
  }
  if (askAnswers?.length) {
    out.push("## Answers to your instructions", "");
    for (const a of askAnswers) out.push(`- You asked: ${para(a.ask)} → ${para(a.answer)}`);
    out.push("");
  }
  return out.join("\n").replace(/\n+$/, "\n");
}

/** Render the findings document. The seat's values, in the envelope the parser owns. */
export function renderFindings(doc) {
  return JSON.stringify(doc, null, 2) + "\n";
}

/**
 * The coverage join — AND WHAT IT IS NOT, because the first cut of it was wrong in a way that would
 * have refused nearly every honest run.
 *
 * The issue proposed joining a `confirmed-clean` row to the plan-execution receipt through
 * `planJoinFrom`. Built that way and driven on a real mock run, it refused `register / EU` because the
 * receipt's keys are QUERY IDS — `primary-sweep:exact:novapulse`, `saturation-probe:default:project`.
 * A coverage `area` is a human-facing slice LABEL and a qid is a query identifier; they are different
 * namespaces and never join. The check would have fired on every clean row in production, which is the
 * 31-of-32 false-positive shape this whole issue exists to end, rebuilt with typed values instead of a
 * regex. Typed does not mean joined: it has to be joined to the RIGHT key.
 *
 * WHAT IS ACTUALLY JOINABLE is the run's own typed coverage record — the digest's
 * `register-coverage-ledger.json`, rows of `{axis, scope, status, reason}` in the SAME five-state
 * vocabulary the findings record uses, already joined to the plan by the digest. And the rule to apply
 * to it is not invented here either; it is doctrine, `synthesis-rules.md`: a unit recorded
 * `coverage-limited` or `deferred` "can never be written as a clean negative".
 *
 * So: if the run's ledger records ANY slice as less than clean, the writer's coverage account must
 * carry at least one row that is not `confirmed-clean`. It may say which slice, in its own words, at
 * whatever granularity the lawyer needs — what it may not do is state a coverage account that is clean
 * throughout when the run's own record is not.
 *
 * THE SHIPPED GATE'S POLARITY, DELIBERATELY COPIED. `findUnexecutedCleanClaims` refuses only where the
 * key IS present and says unexecuted; a row it cannot find is not a violation. The first cut here had
 * that backwards — absent from the receipt meant refused — which is how a namespace mismatch became a
 * blanket refusal instead of an obvious error. An absence is a finding, and the finding is "could not
 * look", never "guilty".
 *
 * Returns the ledger rows that were not carried, `[]` if the account is honest, or `null` for could-not-
 * look — no ledger on disk, or a ledger that records no limit at all.
 */
export function uncarriedCoverageLimits(rows, ledger) {
  if (!Array.isArray(ledger) || !ledger.length) return null;
  const limited = ledger.filter((r) => {
    const st = String(r?.status ?? "").trim();
    // `withheld-by-judgment` sits beside `confirmed-clean` here, and the reason is the opposite one.
    // A clean row has nothing to carry. A withheld row is a family the reading turn chose NOT to open,
    // having read the identical question as a list and found what it needed — that is where the work
    // was spent, not a slice the run could not clear, and the rule that nothing is added to the report keeps it out
    // entirely. Demanding it be carried would put a "we did not search this" line in front of a lawyer
    // about a decision that made the search better.
    return st !== "" && st !== "confirmed-clean" && st !== "note" && st !== "withheld-by-judgment";
  });
  if (!limited.length) return null;                       // the run records no limit: nothing to carry
  const carried = (rows ?? []).some((r) => {
    const st = String(r?.state ?? "").trim();
    return st !== "" && st !== "confirmed-clean" && st !== "note";
  });
  return carried ? [] : limited;
}

/**
 * Assemble both artifacts from typed params and validate the RENDERED BYTES through the shipped
 * parsers. Returns `{ok:true, narrative, findings, …}` or `{ok:false, reason}` with a token-first
 * message, so the seat meets the defect in the turn where restating is free.
 *
 * `asks` and `planExecution` are the DRIVER's reads, never parameters of the call: whether this run
 * committed intake asks, and what its plan actually executed, are facts about the run. A seat that
 * could assert either could waive its own contract — the same reason the reviewer's transport takes
 * `receiptPresent` from the driver rather than from the call.
 */
/**
 * The coverage rows a client may see, with every withheld family's row removed. PURE.
 *
 * `withheld-by-judgment` is the reading turn saying it chose not to open a family — it read the
 * identical question as a list, found what it needed, and spent the work there. That is a decision
 * about where effort went, not a gap in the client's search, and the rule that nothing is added to the report (2026-09-18) keeps it in the run record
 * and the coverage ledger alone.
 *
 * Applied here rather than trusted to the model, because the model is the surface that can get it
 * wrong: it authors these rows, it has been told the family was withheld, and a row reading "we did
 * not search this" in front of a lawyer is the sentence that rule forbids — about a decision that
 * made the search better. The LEDGER is the authority on which families were withheld.
 *
 * A row for a family the ledger holds as anything else is untouched, and that direction matters more
 * than this one: a documented limit dropped by accident is a disclosure the reader is owed and does
 * not get.
 */
export function withoutWithheldRows(rows, ledger) {
  // A FAMILY IS ONLY WITHHELD IF THE LEDGER HOLDS NOTHING ELSE ABOUT IT. A family can be withheld at
  // the axis level AND still carry a documented limit on one of its slices — measured: an axis whose
  // whole-axis row is withheld while `primary-sweep (exact: <mark> [cl 25])` is a disclosed limit the
  // synthesis gate then demands be carried. Dropping by family name alone deleted the carrying row and
  // the run failed, which is the worse error stated twice over: a disclosure the reader is owed, gone,
  // and a run that does not deliver.
  //
  // So a family qualifies only when EVERY ledger row for it is withheld. One row saying anything else
  // keeps the whole family's rows, and that is the direction to fail in.
  const byFamily = new Map();
  for (const r of (Array.isArray(ledger) ? ledger : [])) {
    const axis = String(r?.axis ?? "").trim().toLowerCase();
    if (!axis) continue;
    const isWithheld = String(r?.status ?? "").trim() === "withheld-by-judgment";
    byFamily.set(axis, (byFamily.get(axis) ?? true) && isWithheld);
  }
  const withheld = new Set([...byFamily.entries()].filter(([, only]) => only).map(([axis]) => axis));
  if (!withheld.size) return Array.isArray(rows) ? rows : [];

  // ── THE AXIS IS NAMED IN A SEGMENT, NOT ALWAYS THE FIRST ONE ──────────────────────────────────
  //
  // This read `area.split("/")[0]` and was inert for the two shapes that matter most, failing OPEN —
  // toward the client, which is the wrong direction for a gate whose whole job is to keep a row off
  // the page. Measured against the real strings:
  //
  //   `incumbent-class (entire axis)`         no slash at all — the whole-axis row a client reads
  //   `Register / incumbent-class`            the axis is the SECOND segment; the first is a layer
  //   `incumbent-class / extra script group`  the only shape the first read caught
  //
  // So every `/`-separated segment is considered, with a trailing parenthetical stripped, and each is
  // compared by EQUALITY against the axis names the ledger actually holds.
  //
  // Equality on a segment, never `includes`: a substring test over an open vocabulary is how one axis
  // name once matched two unrelated areas, and here a false match DROPS a row — a documented limit the
  // reader is owed, gone silently. The failure this gate prevents is a withheld row appearing; the
  // failure it must not cause is a disclosure disappearing, and that one is worse.
  const namesIn = (area) => String(area ?? "").toLowerCase().split("/")
    .map((seg) => seg.replace(/\([^)]*\)/g, " ").trim())
    .filter(Boolean);
  return (Array.isArray(rows) ? rows : []).filter((r) => !namesIn(r?.area).some((n) => withheld.has(n)));
}

// ── A "NO RESULT" NAMES A QUESTION THIS WRITER HOLDS A COMPLETED ANSWER TO ────────────────────────────────────────────
//
// `use_check.source` has one value saying a search ran and found nothing, and the report prints it as exactly that. So a
// finding carrying it names, in `use_check.question`, the research question whose completed answer returned it, and the
// record looks for that question among the completed answers this writer holds (`heldResearchAnswers`): the ones it was
// handed and the ones its own session's calls completed. A finding naming no question, or one it holds no completed
// answer to, is refused in the turn, with the ruled sentence for a search that did not answer. A question that completed
// but whose answer the run did not keep is no support either: the review could not read what it returned. One answer
// may support several findings. What the answer supports is the model's to judge; the code checks only that the
// question completed and its answer is there.
//
// A REFUSAL, NEVER A STOP. A repeat after that refusal is accepted with the unsupported no-result taken off the finding
// and the original kept beside the run, as a foreign record link is (foreign-record-links.mjs): the finding keeps every
// other field, and the record's own check judges the use status it is left with. A withdrawn finding reaches no reader
// and is left as it is. `held` null (no run, or not passed) refuses nothing.
const noResultFault = (f, held) => {
  if (!held || f?.disposition === "withdrawn" || !isUseCheckNoResult(f?.use_check?.source)) return null;
  const k = questionKey(typeof f.use_check.question === "string" ? f.use_check.question : "");
  return !k ? "names no question" : isResearchAnswer(held.get(k)?.answer) ? null : "names a question this writer holds no completed answer to";
};
export const NO_RESULT_TOKEN = "no_result_without_a_completed_search";
/** Whether this run's writer was refused a no-result before: a repeat is then taken with it off. IMPURE (reads the refusals). */
const noResultRefusedIn = (runDir) => refusalsFor(runDir).some((r) => String(r?.reason ?? "").includes(NO_RESULT_TOKEN));
/**
 * The refusal's text: what each finding lacks, then, where one named was not found, up to eight of the questions held
 * with an answer, each in full so it can be copied as asked, then the ruled sentence. The examples are an aid to the
 * correction, not the questions admitted: any held answer counts. Their words are design's (2026-10-29), word for word.
 * PURE.
 */
function noResultRefusal(token, at, faults, held) {
  const each = faults.map((x) => `${x.label} ${x.fault}`).join("; ");
  const named = faults.some((x) => /holds no completed answer/.test(x.fault));
  const list = [...held.values()].filter((h) => isResearchAnswer(h.answer)).slice(0, 8).map((h) => `"${h.question}"`).join(" | ") || "none";
  return `${token}:${at} — ${each}.${named ? ` Examples of completed questions with answers available to this writer: ${list}. `
    + "Use a question only where its answer supports this finding. Other relevant answers already held remain usable." : ""} ${NO_SEARCH_RESULT}`;
}
const withoutUseCheck = (f) => { const { use_check: _taken, ...rest } = f; return rest; };
/** What a repeat took off, kept beside the run with one run-log row. Never throws. */
function recordNoResultRemoval(runDir, { layer, removed, now }) {
  try {
    appendFileSync(paths(runDir).noResultRemoved, removed.map((r) => JSON.stringify({ at: now(), stage: "synthesis", layer, ...r })).join("\n") + "\n");
  } catch { /* the file is forensics; the run-log row below is the record */ }
  try { runLog(runDir, { event: "no-result-without-a-completed-search-removed", stage: "synthesis", layer, ordinals: removed.map((r) => r.ordinal ?? null) }); }
  catch { /* a log that cannot be written must not stop the record it describes */ }
}

export function acceptSynthesis(params, { asks = [], ledger = null, manifest = null, method = undefined, methodInvalid = null, owed = null, declined = null, recordOrigins = null, heldAnswers = null, judged = null, partnerCondition = false, weighedBy = null, sameOwnerJoined = null, asksOwed = false, askRepeat = false } = {}) {
  const doc = params?.findings;
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, reason: "synthesis_findings_missing: `findings` must be the findings document object { schema_version, rated_under_framework, findings, coverage, … } — this is the record the report and the workbook are built from, and there is no path that renders without it" };
  }
  const n = params?.narrative;
  if (!n || typeof n !== "object" || Array.isArray(n)) {
    return { ok: false, reason: "synthesis_narrative_missing: `narrative` must be an object of typed sections — the driver renders the document, so it needs the sections rather than the prose of a whole file" };
  }
  if (!isStr(n.spine)) {
    return { ok: false, reason: "synthesis_spine_missing: `narrative.spine` is the dominant-element spine — the cross-finding read no other artifact on this run holds. It is the core of the product and there is no clean answer that omits it" };
  }
  if (!isStr(n.verdict)) {
    return { ok: false, reason: "synthesis_verdict_missing: `narrative.verdict` is the verdict prose — what the findings together mean for this client" };
  }
  // ── THE ONE SET OF ROWS, AND THE NARRATIVE IS A RENDERING OF IT ─────────────────────────────────
  //
  // The first cut took coverage rows on the NARRATIVE side and joined those to the receipt. That left
  // `findings.coverage` — the copy `parseFindingsJson` validates, the copy the report's open-items count
  // and the portal read, and the copy `injectDeferralCoverage` later mutates — joined to nothing. A seat
  // could send an honest narrative row and a false `confirmed-clean` in the record, and the issue's whole
  // criterion ("a false 'the search finished' cannot be written") was false for the copy that ships.
  // Driven before this was written: that call was ACCEPTED.
  //
  // Two copies that must agree is a second-authoring defect, so there are not two. The record is the
  // machine contract and the narrative's coverage list is RENDERED from it. Disagreement is not detected;
  // it is impossible.
  // ── NOTHING ADDED TO THE REPORT: A FAMILY THE READING TURN DID NOT OPEN STAYS OFF IT, WHATEVER THE MODEL WROTE ──
  //
  // `withheld-by-judgment` is the reading turn saying it chose not to open a family — it read the
  // identical question as a list, found what it needed, and spent the work there instead. That is a
  // decision about where effort went, not a gap in the client's search, and it belongs to the run
  // record and the coverage ledger alone.
  //
  // Dropped HERE rather than trusted to the model, because the model is the one surface that can get
  // it wrong: it writes the coverage rows, it has been told the family was withheld, and a row saying
  // "we did not search this" in front of a lawyer is exactly the sentence that rule forbids — about a
  // decision that made the search better. The ledger is the authority on which families were withheld,
  // so a row whose family it holds as withheld goes, however the row was authored.
  const rows = withoutWithheldRows(Array.isArray(doc.coverage) ? doc.coverage : [], ledger);
  if (n.coverage?.rows !== undefined) {
    return { ok: false, reason: "synthesis_coverage_rows_misplaced: coverage rows belong in `findings.coverage`, not on the narrative — the driver renders the narrative's coverage list from the record, so there is one authored set and no way for the client's readable statement and the machine record to disagree. Send `narrative.coverage.read` for the prose" };
  }
  if (n.ask_answers !== undefined) {
    return { ok: false, reason: "synthesis_ask_answers_misplaced: `ask_answers` is a TOP-LEVEL field of the findings record, not a narrative section — the report's code-built section and the delivery lint both read it there, and the driver renders the narrative's answers from the same entries. Send it as `findings.ask_answers`" };
  }
  for (let i = 0; i < (rows ?? []).length; i++) {
    const r = rows[i];
    if (!isStr(r?.area)) return { ok: false, reason: `synthesis_coverage_area_missing:${i} — every coverage row names the mark or slice it is about` };
    if (!COVERAGE_AREA_STATES.includes(r?.state)) {
      return { ok: false, reason: `synthesis_coverage_state_invalid:${i}:${String(r?.state).slice(0, 40)} — one of ${COVERAGE_AREA_STATES.join(", ")}` };
    }
  }
  // ── THE COVERAGE JOIN. The issue's "a false 'the search finished' cannot be written". ────────────
  const uncarried = uncarriedCoverageLimits(rows, ledger);
  if (uncarried && uncarried.length) {
    const names = [...new Set(uncarried.map((r) => `${r.axis}${r.scope ? ` (${r.scope})` : ""}`))].join(", ");
    return { ok: false, reason: `synthesis_coverage_limit_uncarried:${names.slice(0, 140)} — this run's own register coverage ledger records those slices as less than clean, and every coverage row you sent says confirmed-clean. A slice the run could not clear cannot be written as a clean negative. Carry it: one coverage row whose state is coverage-limited / open / not-searched, at whatever granularity the reader needs` };
  }
  const faults = (Array.isArray(doc.findings) ? doc.findings : [])
    .filter((f) => !judged || judged(f))
    .map((f) => ({ f, fault: noResultFault(f, heldAnswers) })).filter((x) => x.fault)
    .map(({ f, fault }) => ({ label: `finding ${f?.ordinal ?? "?"}`, ordinal: f?.ordinal ?? "?", fault }));
  if (faults.length) {
    return { ok: false, reason: noResultRefusal(`synthesis_${NO_RESULT_TOKEN}`, faults.map((x) => x.ordinal).join(","), faults, heldAnswers) };
  }
  // A PARTNER'S OPEN AUTHORITY IS A CONDITION, NEVER COEXISTENCE (partner-condition.mjs). Read only when the save asks:
  // the run's first such record is refused, a repeat is accepted as sent, and a rebuild of an accepted save reads none.
  if (partnerCondition) {
    const open = partnerConditionFaults(doc, { judged });
    if (open.length) return { ok: false, reason: partnerConditionRefusal(`synthesis_${PARTNER_CONDITION_TOKEN}`, open) };
  }
  // Intake asks: each one joined to its answer by the delivery check's own test (predelivery-lint.mjs intakeAskChecks), in
  // the writer's turn, where the writer can still act on it. Counting entries passed a record whose answer to one
  // instruction carried only part of it, and the delivery check then failed the instruction the save had let through.
  // Judged on the writer's own save only (`asksOwed`): a rebuild of a record the run already holds is the driver's, and
  // no seat could act on a refusal there. The join is refused once in the run; a repeat is accepted as sent (`askRepeat`),
  // and the delivery check, which sends an unjoined instruction to the writer's repair, stays the backstop.
  const given = Array.isArray(doc.ask_answers) ? doc.ask_answers : [];
  if (asksOwed && asks.length) {
    const unjoined = askRepeat ? [] : unjoinedAsks(asks, given);
    if (unjoined.length) {
      return { ok: false, reason: `${ASK_UNANSWERED}:${unjoined.length}:of:${asks.length} — this run committed intake asks at capture, and each one owes a labelled answer. Send one entry per ask as \`findings.ask_answers\`, the ask VERBATIM as it was given to you — the driver joins on that string and renders the labelled line into the narrative and the report:\n${unjoined.map((c) => `- ${c.detail}`).join("\n")}` };
    }
    for (let i = 0; i < given.length; i++) {
      if (!isStr(given[i]?.ask) || !isStr(given[i]?.answer)) {
        return { ok: false, reason: `synthesis_ask_answer_shape:${i} — each entry is { ask, answer }; the ANSWER ALONE, starting at its first word. The driver prints the "- You asked: <ask> → " label itself, so an answer that repeats the ask ships the question to the client twice` };
      }
    }
  }

  // ── — EVERY RECORD THIS SEAT WAS HANDED LEAVES BY A NAMED EXIT ─────────────────────────────
  //
  // The rule is not new and was never checked. This stage's own contract states it in one line — a
  // record that reached your findings surface leaves as a finding in findings.json or as a declination,
  // "and there is no third way out" — and the driver then accepted whatever came back. On one test run
  // it came back short and nothing anywhere said so, which is what put the reader in front of a report
  // that silently omitted records the run had judged worth his attention.
  //
  // AT THE ACCEPTANCE BOUNDARY, not at a gate afterwards. The values are in hand at the call, the seat
  // can decline the named records and re-send in the same turn, and the run's journal keeps the refusal.
  // A validator token would catch it a stage later, when the only repair left is re-asking the whole
  // seat — the difference between a correction and a re-run of the most expensive stage in the cycle.
  //
  // THE CALL IS THE MERGED MODEL, never the patch, so `doc.findings` is always the complete set: a
  // partial re-send cannot read as a run that lost everything it did not name.
  //
  // DECLINING IS A COMPLETE ANSWER and the refusal says so outright. It costs grounds about THAT record
  // and a token from a closed set, and this adds no new way out — it makes the existing one compulsory.
  const duty = reconcileDeclinationDuty({
    owed,
    deliveredUris: [...findingUris(Array.isArray(doc.findings) ? doc.findings : []).keys()],
    declinedUris: declined,
  });
  const dutyRefusal = declinationDutyRefusal(duty);
  if (dutyRefusal) return { ok: false, reason: dutyRefusal };

  const narrative = renderNarrative({
    spine: n.spine, verdict: n.verdict,
    coverage: { read: n.coverage?.read, rows },
    calibration: n.calibration, askAnswers: doc.ask_answers,
  });
  let findings = renderFindings(doc);

  // ── THE ROUND-TRIP. Rendered bytes → the shipped parsers → exactly what was asked for. ───────────
  // With the refusals above most of these cannot fire, which is the point: they are the assertion that
  // this renderer and verify.mjs still agree, kept where a drift surfaces as a refusal the seat sees
  // rather than as a verdict the driver misreads.
  // The frozen method rides beside the manifest: absent (undefined) only where a caller never said, as in
  // the unit arms; null when the run froze none. A frozen copy that does not read back is the driver's
  // own file gone wrong, and the seat cannot fix it — so it is refused by name, never read as "no method".
  if (methodInvalid) return { ok: false, reason: `framework_method_unreadable: _driver/${FROZEN_METHOD_FILE} does not read back (${String(methodInvalid).slice(0, 160)}) — a driver fault, not the writer's` };
  let parsedDoc;
  const parseOpts = { ...(manifest ? { manifest, ...(method !== undefined ? { method } : {}) } : {}), ...(Array.isArray(recordOrigins) ? { recordOrigins } : {}),
    ...(typeof weighedBy === "function" ? { weighedBy } : {}), ...(typeof sameOwnerJoined === "function" ? { sameOwnerJoined } : {}) };
  try { parsedDoc = parseFindingsJson(findings, parseOpts); }
  catch (e) {
    // EVERY INDEPENDENT PROBLEM IN ONE REFUSAL. A refusal that named only the first sent the writer back once per problem,
    // with the whole record each time: on one saved run, five refusals in a row, each for the next single problem. The
    // first line is the one a single refusal gave; the others follow, each as its own parse words it (`findingsProblems`).
    const problems = findingsProblems(findings, parseOpts);
    return { ok: false, reason: problemsReason(problems.length ? problems : [String(e?.message ?? e)]) };
  }
  // The framework's inputs are written as the framework writes them — its labels, its values, its order —
  // the form the parse normalised them to. Every reader after this one then matches them exactly.
  if (method && Array.isArray(parsedDoc?.findings) && parsedDoc.findings.some((f) => f?.inputs)) {
    const canon = new Map(parsedDoc.findings.filter((f) => f?.inputs).map((f) => [f.ordinal, f.inputs]));
    findings = renderFindings({ ...doc, findings: doc.findings.map((f) => (canon.has(f?.ordinal) ? { ...f, inputs: canon.get(f.ordinal) } : f)) });
  }
  if (narrative.length < 300) {
    return { ok: false, reason: `synthesis_narrative_too_short:${narrative.length} — the rendered narrative is under the 300-character floor the validator applies. The sections you sent do not add up to a cross-finding read` };
  }
  const cv = findCoverageRecommendations(narrative);
  if (cv.length) {
    return { ok: false, reason: `synthesis_coverage_recommendation:${String(cv[0]).slice(0, 100)} — a coverage gap is stated as an attempted-and-unreachable FACT, never as re-run work for a human. The driver already closed or proved-unclosable every closable gap before this stage ran, so "commission a further search" asks for work that has already been decided` };
  }
  if (asksOwed && asks.length) {
    const sec = narrative.match(/^##\s*Answers to your instructions\s*\n([\s\S]*?)(?=^#{1,2}\s|$(?![\s\S]))/im)?.[1] ?? "";
    const answered = (sec.match(/^-\s*You asked\b/gim) || []).length;
    // One line is rendered per entry the call carried (renderNarrative), and two instructions may join one entry, so the
    // count is held to the entries and not to the instructions.
    if (answered < given.length) {
      return { ok: false, reason: `synthesis_roundtrip_asks:${answered}:of:${given.length} — the rendered narrative's ask section counts fewer answers than the call carried; the render and validators.narrative disagree about what an answer line is. A transport defect, not a judgment one` };
    }
  }

  // `clean_claims_checked` records WHETHER the join ran, beside what it found. `unexecutedCleanClaims`
  // is three-valued — `null` is "could not look" (no receipt: legacy and archived runs) and `[]` is
  // "looked, nothing wrong" — and a result carrying only "no violations" collapses those two into the
  // reassuring one. The run's record says which.
  return {
    ok: true, narrative, findings,
    coverage_rows: (rows ?? []).length,
    findings_count: Array.isArray(doc.findings) ? doc.findings.length : 0,
    coverage_limits_checked: uncarried !== null,
  };
}

/**
 * The last ACCEPTED call for this run, or null.
 *
 * This is what makes a repair a patch rather than a re-emission. measured the alternative on four
 * delivered clearances — 707.7 / 406.2 / 746.3 / 293.3 s, on the serial critical path every time — and
 * the repair ladder was rebuilt around targeted edits because "retyping a 160 KB document IS the
 * latency". A conversion that replaced those edits with a full re-send through a tool would have paid
 * that cost back in a different currency: the seat still retypes every finding, it just types JSON at a
 * tool instead of at a file.
 *
 * So the driver keeps the accepted values and a repair sends only what changed. `_driver/` is a tree no
 * seat may write, which is what makes the stored payload trustworthy as a merge base.
 */
export function lastAcceptedCall(runDir) {
  try {
    const { accepted } = synthesisCallPaths(String(runDir ?? ""));
    return readJson(accepted)?.params ?? null;
  } catch { return null; }
}

// ── THE BASE A LATER PATCH BUILDS ON IS HELD, PUT BACK AND REPAIRED WITH THE RECORD ──────────────────────
//
// A corrective pass that saves and is then rolled back used to put back findings.json alone. narrative.md
// kept the failed pass's text, and the merge base kept the failed pass's record, so the next patch merged onto
// a record the rollback had discarded and quietly applied it again. The three functions below hold the
// narrative and the base beside the findings snapshot, put them back, and let the driver write a repair into
// the base, so a restore the next patch cannot see is not dropped by it.

const writeAtomic = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
};

/** The merge base and the narrative as they stand: each file's bytes, or null where it is absent or unreadable. Never throws. */
export function snapshotSynthesisBase(runDir) {
  const dir0 = String(runDir ?? "");
  const bytes = (at) => { try { return readFileSync(at, "utf8"); } catch { return null; } };
  return { accepted: bytes(synthesisCallPaths(dir0).accepted), narrative: bytes(join(dir0, NARRATIVE_FILE)) };
}

/**
 * Put back what `snapshotSynthesisBase` held. Never throws. Returns what happened to each file — "restored",
 * "removed", "unchanged" or "failed" — or null when there is no snapshot, which leaves both files as they are.
 *
 * A snapshot that held NO base removes the one written since, so a later patch is refused for having no base
 * rather than built on the pass that was discarded. A snapshot that held no narrative leaves the file as it
 * stands: a run with no narrative.md reads as one whose synthesis never finished, and the rollback exists to
 * deliver.
 */
export function restoreSynthesisBase(runDir, snap) {
  if (!snap || typeof snap !== "object") return null;
  const dir0 = String(runDir ?? "");
  const putBack = (at, held, { removeWhenAbsent }) => {
    try {
      let now = null;
      try { now = readFileSync(at, "utf8"); } catch { now = null; }
      if (held == null) {
        if (!removeWhenAbsent || now == null) return "unchanged";
        rmSync(at, { force: true });
        return "removed";
      }
      if (now === held) return "unchanged";
      writeAtomic(at, held);
      return "restored";
    } catch { return "failed"; }
  };
  return {
    accepted: putBack(synthesisCallPaths(dir0).accepted, snap.accepted, { removeWhenAbsent: true }),
    narrative: putBack(join(dir0, NARRATIVE_FILE), snap.narrative, { removeWhenAbsent: false }),
  };
}

/**
 * A DRIVER EDIT TO THE MERGE BASE, judged before it is written. Never throws.
 *
 * `edit` is PURE: it takes the base's findings record, the model's own in its numbering, and returns the record
 * to hold instead. The edited call is judged by `acceptSynthesis` with the run's own reads, as a call is, so the
 * base stays what it has always been: the last record that passed. A refusal, a throw or a failed write leaves
 * the base as it was.
 *
 * Returns `{ok: true, changed}` or `{ok: false, reason}`.
 */
export function rebaseSynthesis(runDir, edit, opts = {}) {
  const dir0 = String(runDir ?? "");
  const base = lastAcceptedCall(dir0);
  if (!base || typeof base !== "object") return { ok: false, reason: "no_base: this run holds no accepted synthesis call to edit" };
  let findings;
  try { findings = edit(structuredClone(base.findings)); }
  catch (e) { return { ok: false, reason: `edit_failed: ${String(e?.message ?? e).slice(0, 160)}` }; }
  if (JSON.stringify(findings) === JSON.stringify(base.findings)) return { ok: true, changed: false };
  const auto = driverReadsFor(dir0);
  const { asks = auto.asks, ledger = auto.ledger, manifest = auto.manifest,
    method = auto.method, methodInvalid = auto.methodInvalid ?? null,
    owed = auto.owed, declined = auto.declined, recordOrigins = undefined, weighedBy = auto.weighedBy,
    now = () => new Date().toISOString() } = opts;
  const call = { ...base, findings };
  const v = acceptSynthesis(call, { asks, ledger, manifest, method, methodInvalid, owed, declined, recordOrigins: recordOriginsOr(recordOrigins), weighedBy });
  if (!v.ok) return { ok: false, reason: v.reason };
  try {
    writeAtomic(synthesisCallPaths(dir0).accepted, JSON.stringify({
      _provenance: "the last ACCEPTED call, with a driver edit that passed the same acceptance — the base a later repair patches onto",
      acceptedAt: now(), editedBy: "driver", params: call,
    }, null, 2) + "\n");
  } catch (e) { return { ok: false, reason: `write_failed: ${String(e?.message ?? e).slice(0, 160)}` }; }
  return { ok: true, changed: true };
}

// ── A FINDINGS OBJECT WITH NO LIST IS A PATCH ON THE REGISTERS IT CARRIES ───────────────────────────────
//
// A correction has been seen to send the registers it changed inside a `findings` object that carries no
// findings list, beside its rows. Read as a document, that object has no findings at all, and the call was
// refused as an unparseable record, or as a record accounting for none of the run's owed records, though the
// stored record held every one. A findings list makes the document whole; without one, the call patches what
// it carries, and the merged record is judged whole as any call is.
//
// MAIN'S READING STANDS FOR EVERYTHING ELSE. A list-less object reads as registers only when there is a stored
// record to patch, a narrative sent beside it is an object of the sections the tool describes, every key it carries
// is a register of that record's own ladder (the one its schema_version gives) or its rows, every key the call
// carries beside its narrative and that object is one too, its envelope is absent or equal to the stored one wherever
// it is sent, a corrections marker sent inside it or beside it is one the decode reads, a register sent inside it and
// again beside it carries the same value in both places, the call's own rows each name a finding the stored record
// holds or add one for a position the correction's flags name, and no ordinal carries two different rows, among the
// call's own rows or its nested ones. A call that fails only on its own rows is refused for the row (`rejectedRow`).
// Any other shape is read exactly as it always was, so the model meets the refusal it always met, byte for byte.

const isPlainObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);
// Key-sorted JSON: "the same content" must not turn on the order the model wrote its keys in.
const canon = (v) => (v === null || typeof v !== "object") ? JSON.stringify(v)
  : Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
const sameValue = (a, b) => canon(a) === canon(b);

// A finding row names the finding it replaces by its ordinal, a positive whole number.
const isRow = (r) => isPlainObject(r) && Number.isInteger(r.ordinal) && r.ordinal > 0;
// A corrections marker sent as a JSON string, decoded: the object it encodes, or undefined for anything else.
const decodedMarker = (v) => { try { const x = JSON.parse(v); return isPlainObject(x) ? x : undefined; } catch { return undefined; } };
// A marker the decode reads: none (null, which the parser reads as no marker), an object, or a string encoding one.
const isMarker = (v) => v == null || isPlainObject(v) || (typeof v === "string" && decodedMarker(v) !== undefined);
// A register's value as the transport reads it: a marker string as the object it encodes, anything else as sent.
const asRead = (k, v) => (k === "corrections" && typeof v === "string" ? (decodedMarker(v) ?? v) : v);
// A narrative section as the tool describes it: the coverage prose inside `coverage`, the calibration challenges as
// {challenge, answer} pairs, and every other section as text. `ask_answers` belongs to the record, not here.
const isSection = ([k, v]) => k === "coverage" ? isPlainObject(v) && Object.keys(v).every((x) => x === "read") && isStr(v.read)
  : k === "calibration" ? Array.isArray(v) && v.every((c) => isPlainObject(c) && isStr(c.challenge) && isStr(c.answer))
  : k !== "ask_answers" && isStr(v);
// Two different rows for one ordinal among `rows`. A row sent again with the same content is one row.
const twoRowsForOneOrdinal = (rows) => {
  const one = new Map();
  return rows.some((r) => (one.has(r.ordinal) ? !sameValue(one.get(r.ordinal), r) : (one.set(r.ordinal, r), false)));
};

// The record's envelope. A list-less object that would change either, inside the object or at the call's top
// level, is not a register edit: re-versioning is a whole re-send (the schema-downlevel rung), and read as
// registers it could move the stored list to another version's rules without the list ever being sent.
const ENVELOPE_KEYS = ["schema_version", "rated_under_framework"];

/**
 * Rows sent inside a list-less `findings`, beside the call's own. PURE. Null when that is ambiguous: rows that are
 * not an array, a nested row that is not an object carrying a positive whole-number ordinal (the way a finding row
 * names the finding it replaces), or one ordinal carrying two different rows, whether both are nested or one is at the
 * top level. The call's own rows reach here already checked to carry one row per ordinal (`registerPatchOf`), so a
 * nested row is compared with the one row its ordinal has there. A nested row that repeats one already sent is
 * applied once, and `lifted` counts only the rows actually added.
 */
function liftNestedRows(top, nested) {
  if (nested === undefined) return { rows: top, lifted: 0 };
  if (!Array.isArray(nested) || (top != null && !Array.isArray(top))) return null;
  if (!nested.every(isRow)) return null;
  const sent = new Map((top ?? []).map((r) => [r?.ordinal, r]));
  const added = [];
  for (const r of nested) {
    if (sent.has(r?.ordinal)) {
      if (!sameValue(sent.get(r?.ordinal), r)) return null;
      continue;
    }
    sent.set(r?.ordinal, r);
    added.push(r);
  }
  return { rows: added.length ? [...(top ?? []), ...added] : top, lifted: added.length };
}

/**
 * A call whose `findings` carries no list, read as a patch on the registers it carries onto `stored`. PURE.
 *
 * Returns `{registers, rows, lifted}`, or null when the call does not read that way (see above), and null leaves
 * the call to main's reading of it. `rows` are the call's own `findings_patch` with the nested rows after them.
 * `positions` are those a correction may add a finding for (`correctionPositions`).
 */
export function registerPatchOf(stored, call, { positions = null } = {}) {
  const doc = call?.findings;
  if (!isPlainObject(stored?.findings) || !isPlainObject(doc) || Object.hasOwn(doc, "findings")) return null;
  // A narrative sent beside it is an object of sections. Text, a list or null is no section patch: merged, its
  // characters would become numbered keys in the base while its prose reached no file. And each section it sends is
  // one the tool describes: a coverage that is not its prose, or calibration that is not its pairs, would replace
  // the held section with something no file renders, and a spine or verdict that is not text is no section at all.
  if (call.narrative !== undefined && !(isPlainObject(call.narrative) && Object.entries(call.narrative).every(isSection))) return null;
  // What it may carry: a register of the stored record's own ladder, or rows.
  const allowed = new Set([...topKeysForVersion(stored.findings.schema_version).filter((k) => k !== "findings"), "findings_patch"]);
  if (Object.keys(doc).some((k) => !allowed.has(k))) return null;
  // And what the call may carry beside it. The merge copies a patch's own top-level keys into the record, so a key
  // there that the ladder does not allow would be judged against the stored record, where the object read as a
  // document is judged as sent.
  if (Object.keys(call).some((k) => k !== "narrative" && k !== "findings" && !allowed.has(k))) return null;
  // Its envelope, inside the object or beside it, is absent or the stored one. The merge copies the call's own
  // top-level keys last, so a different envelope there would re-version the record as surely as one inside.
  if (ENVELOPE_KEYS.some((k) => [doc, call].some((o) => Object.hasOwn(o, k) && !sameValue(o[k], stored.findings[k])))) return null;
  // A corrections marker, inside the object or beside it, is one the decode reads. Any other marker, a string that
  // does not decode to an object among them, is refused as it always was: on this shape, as main reads the object.
  if (![doc, call].every((o) => isMarker(o.corrections))) return null;
  // A register sent inside the object and again beside it carries one value in both places. Read as registers, the
  // copy beside the object would be kept and the other dropped without a word, so the model would never learn that
  // part of its correction was ignored; read as main reads the call, it meets main's refusal. Compared as read, so the
  // answer is the same on the call as it arrives and on the call once its markers are decoded.
  if (Object.keys(doc).some((k) => k !== "findings_patch" && Object.hasOwn(call, k) && !sameValue(asRead(k, doc[k]), asRead(k, call[k])))) return null;
  // The call's own rows are each a finding object named by a positive whole-number ordinal, and no ordinal carries two
  // different rows among them. Read as registers, the last would be applied and the other dropped without a word, the
  // choice turning on the order they were sent in; read as main reads the call, it meets main's refusal. A row sent
  // again with the same content is one row.
  const top = call.findings_patch;
  if (top !== undefined && !(Array.isArray(top) && top.every(isRow))) return null;
  if (top !== undefined && twoRowsForOneOrdinal(top)) return null;
  const { findings_patch: nested, ...registers } = doc;
  const lift = liftNestedRows(top, nested);
  if (!lift) return null;
  // And each replaces a finding the stored record holds, or adds one for a position the correction's flags name
  // (`additionsOf`). A row aimed elsewhere is read as main reads the call.
  const list = Array.isArray(stored.findings.findings) ? stored.findings.findings : [];
  const held = new Set(list.map((f) => f?.ordinal));
  const adds = additionsOf(list, lift.rows, positions);
  if ((top ?? []).some((r) => !held.has(r.ordinal) && !adds.has(r))) return null;
  return { registers, rows: lift.rows, lifted: lift.lifted };
}

/** Would `call` read as a register patch on `stored` but for a corrections marker the decode cannot read? PURE. */
function markerAloneBlocks(stored, call, opts = {}) {
  const doc = call?.findings;
  if (!isPlainObject(doc) || Object.hasOwn(doc, "findings")) return false;
  if ([doc, call].every((o) => isMarker(o.corrections))) return false;
  const { corrections: _inner, ...docRest } = doc;
  const { corrections: _outer, ...callRest } = call;
  return registerPatchOf(stored, { ...callRest, findings: docRest }, opts) != null;
}

// ── A CORRECTION MAY ADD THE FINDING FOR AN EXCLUDED POSITION ITS FLAGS NAME ─────────────────────────
//
// A review may flag a position the writer excluded, and the correction answering it is told to record it as a finding
// or keep its exclusion, in one patch. A patch row replaced the finding its ordinal named, and a row on an ordinal the
// record did not hold was refused, so that correction could not record the finding: on a test run, 2026-10-31, the
// writer's four new findings for the flagged positions were refused on every route it tried, and the recheck flagged
// the same positions again. A row on an ordinal the record does not hold is now added where it is a finding, not
// withdrawn, naming a record of a position the correction's flags name, which the writer excluded and no current
// finding delivers (ruled 2026-11-02). The driver hands those positions to the tool's server with the correction's own
// dispatch, which its retries share; any other call adds nothing, the delivery check's repair among them, whatever
// flag is still on disk. One finding is added per position: another row for it, in the same call or a later one, is
// refused as any unknown ordinal is. The exclusion stays in the ledger as history, and the finding delivers the position.

/**
 * The positions a correction may add a finding for, each as every record it holds: those of `named` (the positions
 * its flags name, as the driver handed them to the dispatch) that the writer declined. A position is the declination
 * spec's row, an entry's row standing for every record of the entry. A named record placement set aside
 * (`setAsideOf`, placement-decisions.mjs setAsideRecordOf) is a position of its own, that record alone: the writer
 * never saw it, so no row holds it and nothing declined it. A named web-only position (`webOf`, web-positions.mjs
 * webPositionOf) has no record, so it is `{web}`: the position itself, which a finding delivers by its exact mark and
 * holder. Empty on any other call. PURE.
 */
export function correctionPositions(owed, declined, named, setAsideOf = null, webOf = null) {
  if (!Array.isArray(named) || !named.length) return [];
  // A DECIDED FINDING THE WRITER HAS NOT DELIVERED is a position of its own, by its concern's key (`concernPositionId`): the
  // correction it is handed to may add its finding, carrying that key.
  const concerns = [...new Set(named.filter(isConcernPositionId).map((id) => String(id).trim().slice(CONCERN_POSITION_PREFIX.length)).filter(Boolean))]
    .map((concern) => ({ concern }));
  const web = typeof webOf === "function" ? [...new Set(named.filter(isWebPositionId).map((u) => String(u).trim()))].map(webOf).filter(Boolean).map((p) => ({ web: p })) : [];
  const ids = new Set(named.map((u) => normalizeRecordUri(u)).filter(Boolean));
  const excluded = new Set((Array.isArray(declined) ? declined : []).map((u) => normalizeRecordUri(u)).filter(Boolean));
  const rows = Array.isArray(owed) ? owed.map(positionRecords) : [];
  const onList = new Set(rows.flatMap((m) => [...m]));
  const setAside = typeof setAsideOf === "function" ? [...ids].filter((u) => !onList.has(u) && setAsideOf(u)).map((u) => new Set([u])) : [];
  return [...rows.filter((m) => [...m].some((u) => ids.has(u)) && [...m].some((u) => excluded.has(u))), ...setAside, ...web, ...concerns];
}

/** A decided concern as a correction's position: `concern:<key>`, beside the record ids and web-only ids. */
export const CONCERN_POSITION_PREFIX = "concern:";
export const concernPositionId = (key) => `${CONCERN_POSITION_PREFIX}${String(key ?? "").trim()}`;
export const isConcernPositionId = (id) => String(id ?? "").trim().startsWith(CONCERN_POSITION_PREFIX);

/**
 * The rows that add a finding: each on an ordinal `list` does not hold, not withdrawn, naming a record of one of
 * `positions` that no current finding delivers, taken in the order sent. A current finding is one of `list`, as the
 * call's own rows replace it, or a row added before it, and is not withdrawn. A web-only position (`{web}`) is named by
 * a row that cites no record and carries its exact mark and holder, and delivered by such a current finding. A decided
 * concern's position (`{concern}`) is named by a row carrying its `concern_key`, and delivered by a current finding
 * carrying that key. PURE.
 */
function additionsOf(list, rows, positions) {
  const out = new Set();
  if (!Array.isArray(positions) || !positions.length || !Array.isArray(rows)) return out;
  const held = new Map((Array.isArray(list) ? list : []).map((f) => [f?.ordinal, f]));
  const current = new Map(held);
  for (const r of rows) if (isRow(r) && held.has(r.ordinal)) current.set(r.ordinal, r);
  const live = (f) => f?.disposition !== "withdrawn";
  const delivered = new Set(findingUris([...current.values()].filter(live)).keys());
  const webDone = new Set();
  const webDelivered = (p) => webDone.has(p.id) || [...current.values()].some((f) => live(f) && deliversWebPosition(f, p));
  // A decided concern's finding, added once: no current finding carries its key, and no row before this one added it.
  const keyed = new Set([...current.values()].filter(live).map((f) => f?.concern_key).filter(Boolean));
  for (const r of rows) {
    if (!isRow(r) || held.has(r.ordinal) || !live(r)) continue;
    const concern = r.concern_key ? positions.find((m) => m?.concern && m.concern === r.concern_key) : null;
    if (concern) {
      if (keyed.has(concern.concern)) continue;
      out.add(r);
      keyed.add(concern.concern);
      continue;
    }
    const web = positions.find((m) => m?.web && deliversWebPosition(r, m.web));
    if (web) {
      if (webDelivered(web.web)) continue;
      out.add(r);
      webDone.add(web.web.id);
      continue;
    }
    const named = findingUris([r]);
    const position = positions.find((m) => m instanceof Set && [...m].some((u) => named.has(u)));
    if (!position || [...position].some((u) => delivered.has(u))) continue;
    out.add(r);
    for (const u of position) delivered.add(u);
  }
  return out;
}

// ── A PATCH REFUSED FOR ITS ROWS NAMES THE ROW ──────────────────────────────────────────────────────
//
// A call carrying rows with a findings object that has no list, beside the object or inside it, is a patch. Where its
// rows were all that kept it from reading as one, main read it as a whole call, or as a record the object replaced, and
// refused it for what such a record lacks: the narrative's spine, a key the record does not have, a row the replaced
// record did not hold, or the run's owed records, named as unaccounted though the stored record held them. On the test
// run above, the correction was refused as leaving 37 of the run's records unaccounted for, every one of them delivered
// by the record it was correcting. Such a call is now refused for its first row, in the order sent, that the record
// cannot take, and the accepted record stands (ruled 2026-11-02).
//
// THE WORDS FOR A ROW THE RECORD CANNOT TAKE, approved 2026-11-03, for the plain patch and the nested one alike. The
// words a row met before said a patch only replaces, and a correction may now add. A value that is not a finding
// object meets the shape refusal; a row whose ordinal is missing, not a whole number, or below 1 meets the parser's
// own words for that ordinal; and a row on an ordinal that neither names a finding the record holds nor adds one this
// correction allows is told both ways a row is taken. Two different rows under one ordinal meet the parser's words for
// a list carrying them.
const unknownOrdinal = (o) => `synthesis_patch_ordinal_unknown:${String(o)} — this row neither updates an existing finding nor adds a finding allowed by this correction. Use the existing finding's ordinal for an update. Add a new finding only for an excluded position named in this correction's flags, or a decided concern it names as owed, that no current finding delivers. The added finding must be live. For a registered position, cite its record. For a web-only position, use the listed mark and holder and identify the same right in the named market. For a decided concern, carry its \`concern_key\` exactly as printed.`;
const PATCH_SHAPE = "synthesis_patch_shape: `findings_patch` must be an array of complete finding objects. Each row needs a positive whole-number `ordinal`: an existing finding's ordinal for an update, or a new ordinal for an addition allowed by this correction.";
// findings-model.mjs, `validateFinding`: an ordinal that is missing, not a whole number, or below 1.
// The problems a refused record carries, one line each, as a refusal of one problem has always read; a line cut short ends
// with an ellipsis, as a cut list says what it left out. The list is held to a
// size well inside one tool answer (the engine cuts a longer answer, and a cut list would read as complete); what it
// leaves out is counted, and is named once the listed problems are fixed.
export const PROBLEM_LIST_CHARS = 6000;
export const MORE_PROBLEMS = (n) => `synthesis_findings_invalid: ${n} more problem(s) in this record are not listed here; once the problems above are fixed, the next answer lists them, up to the same limit.`;
export function problemsReason(problems = []) {
  const lines = []; let size = 0;
  for (const [i, p] of problems.entries()) {
    const text = String(p);
    // A same-owner filing's words are kept whole: its record numbers are what the writer lists, and what asked the finding.
    const cap = text.startsWith(SAME_OWNER_UNLISTED) ? 20000 : 300;
    const line = `synthesis_findings_invalid: ${text.length > cap ? `${text.slice(0, cap)}…` : text}`;
    if (i > 0 && size + line.length + 1 > PROBLEM_LIST_CHARS) { lines.push(MORE_PROBLEMS(problems.length - i)); break; }
    lines.push(line); size += line.length + 1;
  }
  return lines.join("\n");
}
const ordinalInvalid = (o) => `synthesis_findings_invalid: ${findingOrdinalInvalid(o)}`;
// findings-model.mjs, `validateFinding`: a list carrying two findings under one ordinal.
const twoRowsFor = (o) => `synthesis_findings_invalid: finding_ordinal_duplicate:${o} (each finding's ordinal must be unique)`;

/**
 * Why the record cannot take `call`'s rows, its own or those inside its findings object, where they are all that keep
 * it from reading as a patch on `stored` (see above); null for any other call. PURE.
 */
export function rejectedRow(stored, call, opts = {}) {
  const doc = call?.findings;
  if (!isPlainObject(call) || !isPlainObject(doc) || Object.hasOwn(doc, "findings")) return null;
  const { findings_patch: top, ...rest } = call;
  const { findings_patch: nested, ...registers } = doc;
  if (top === undefined && nested === undefined) return null;
  if (registerPatchOf(stored, call, opts) !== null || registerPatchOf(stored, { ...rest, findings: registers }, opts) === null) return null;
  if ([top, nested].some((x) => x !== undefined && !Array.isArray(x))) return PATCH_SHAPE;
  const rows = [...(top ?? []), ...(nested ?? [])];
  const list = Array.isArray(stored.findings.findings) ? stored.findings.findings : [];
  const held = new Set(list.map((f) => f?.ordinal));
  const adds = additionsOf(list, rows, opts.positions);
  const sent = new Map();
  for (const r of rows) {
    if (!isPlainObject(r)) return PATCH_SHAPE;
    if (!isRow(r)) return ordinalInvalid(r.ordinal);
    if (sent.has(r.ordinal)) { if (!sameValue(sent.get(r.ordinal), r)) return twoRowsFor(r.ordinal); continue; }
    sent.set(r.ordinal, r);
    if (!held.has(r.ordinal) && !adds.has(r)) return unknownOrdinal(r.ordinal);
  }
  return null;
}

/**
 * Read a call in the shapes the model has been seen to send it. PURE. Returns the call to decide on — the
 * received object itself unless something below applies — and what was read, for the run's own record.
 *
 * A `corrections` marker sent as a JSON STRING is decoded where the call carries no findings list: at the top
 * level of a patch, and inside a findings object read as registers (`registerPatchOf`). Only a string that
 * decodes to an object is replaced, and the object is then validated as any marker is; anything else stays as it
 * came, and the parser refuses it as it always did. A call carrying a list — a whole call, or a record re-sent
 * with no narrative — is read exactly as main reads it.
 *
 * WHAT IS COUNTED, for the run log only. On a WHOLE call every top-level key beside its narrative and its findings
 * is ignored, as it always was, and counted: `keysIgnored` for keys, which are never named, since a key off the
 * record's ladder is the model's own word; `rowsIgnored` for a top-level `findings_patch`, and `rowsDiffering` for
 * those of its rows the record's own list does not hold as sent. Nothing a register patch carries is dropped: a
 * register sent in both places with two values makes the call one main reads as it always did (`registerPatchOf`).
 * A patch refused for its rows (`rejectedRow`) is no whole call, and nothing on it is counted.
 */
export function readSynthesisCall(received, stored, opts = {}) {
  const notes = { decoded: [], keysIgnored: 0, rowsIgnored: 0, rowsDiffering: 0 };
  if (!isPlainObject(received)) return { call: received, notes };
  const asRegisters = registerPatchOf(stored, received, opts) !== null;
  if (received.findings !== undefined && !asRegisters) {
    if (received.narrative !== undefined && rejectedRow(stored, received, opts) === null) {   // a whole call
      const list = new Map((Array.isArray(received.findings?.findings) ? received.findings.findings : []).map((f) => [f?.ordinal, f]));
      for (const [k, v] of Object.entries(received)) {
        if (k === "narrative" || k === "findings") continue;
        if (k !== "findings_patch" || !Array.isArray(v)) { notes.keysIgnored++; continue; }
        notes.rowsIgnored += v.length;
        notes.rowsDiffering += v.filter((r) => !list.has(r?.ordinal) || !sameValue(list.get(r?.ordinal), r)).length;
      }
    }
    return { call: received, notes };
  }
  let call = received;
  if (typeof call.corrections === "string") {
    const x = decodedMarker(call.corrections);
    if (x !== undefined) { call = { ...call, corrections: x }; notes.decoded.push("corrections"); }
  }
  if (asRegisters && typeof call.findings.corrections === "string") {
    const x = decodedMarker(call.findings.corrections);
    if (x !== undefined) { call = { ...call, findings: { ...call.findings, corrections: x } }; notes.decoded.push("findings.corrections"); }
  }
  return { call, notes };
}

/**
 * Merge a patch call onto the stored one. PURE.
 *
 * `findings_patch` replaces finding objects BY ORDINAL and touches nothing else; `narrative` fields
 * replace their counterparts section by section. Anything not named survives byte-identical, which is
 * the property the corrective pass's scope declaration depends on — the driver compares the findings it
 * did not expect to move, and a merge that re-serialised everything would make that comparison vacuous.
 *
 * A patch naming an ordinal the stored call does not hold is a DEFECT, not an insert: the repair
 * ladder only ever patches findings the parse already quarantined, so an unknown ordinal means the seat
 * is repairing something this run does not have. The one exception is the finding a correction adds for a position
 * its flags name (`positions`, see `additionsOf`), which joins the stored list in ordinal order.
 *
 * Returns `{ok: true, merged, lifted}`, where `lifted` counts the rows taken from inside a list-less
 * `findings`, or `{ok: false, reason}`.
 */
export function mergeSynthesisPatch(stored, patch, { positions = null } = {}) {
  if (!stored) return { ok: false, reason: "synthesis_patch_without_base: this run has no accepted synthesis call to patch — send the complete `narrative` and `findings` instead. A patch is a repair of values the driver is holding, and it is holding none" };
  const out = { narrative: { ...stored.narrative }, findings: { ...stored.findings } };
  // A WHOLE `findings` REPLACES the stored record. That is the schema-migration rung: the key set
  // itself changes shape, so there is no set of named findings to correct and the seat re-emits. It
  // still arrives here rather than as a first call, because it carries no narrative — and the narrative
  // it is not being asked to redo is the stored one. Without this the rung could not succeed: the call
  // was refused for `synthesis_narrative_missing`, naming sections nobody had asked the seat to resend.
  //
  // A `findings` OBJECT WITH NO LIST is the other shape (`registerPatchOf`): each register it carries replaces
  // the stored one and the rest are held, and rows sent inside it are applied as rows. Precedence: the stored
  // record, then those registers, then the call's top-level registers (copied last, below); a register sent in both
  // places carries one value there, so the order chooses nothing. Rows replace whole findings by ordinal; narrative
  // sections replace sections.
  const asRegisters = registerPatchOf(stored, patch, { positions });
  // A list-less `findings` object that reads as registers in every way but its corrections marker: the marker is what
  // is wrong. Read as main reads the call it would replace the record, and it would then be refused for a defect it
  // does not have (rows naming findings the run holds, or a record with no list); it gets the refusal the same marker
  // meets at the top level instead.
  if (!asRegisters && markerAloneBlocks(stored, patch, { positions })) return { ok: false, reason: "synthesis_findings_invalid: findings_corrections_invalid (corrections must be an object { applied, note })" };
  if (asRegisters) Object.assign(out.findings, asRegisters.registers);
  else if (patch?.findings !== undefined) out.findings = patch.findings;
  for (const [k, v] of Object.entries(patch?.narrative ?? {})) out.narrative[k] = v;
  const rows = asRegisters ? asRegisters.rows : patch?.findings_patch;
  if (rows != null) {
    if (!Array.isArray(rows)) return { ok: false, reason: PATCH_SHAPE };
    // A finding is added only to the stored list, never to a findings object the call sends in its place.
    const adds = asRegisters || patch?.findings === undefined ? additionsOf(out.findings.findings, rows, positions) : new Set();
    const indexed = (list) => new Map(list.map((f, i) => [f?.ordinal, i]));
    let byOrdinal = indexed(out.findings.findings ?? []);
    for (const r of rows) {
      if (!isPlainObject(r)) return { ok: false, reason: PATCH_SHAPE };
      if (!isRow(r)) return { ok: false, reason: ordinalInvalid(r.ordinal) };
      const at = byOrdinal.get(r.ordinal);
      if (at === undefined && adds.has(r)) {
        const list = [...(out.findings.findings ?? [])];
        const before = list.findIndex((f) => Number.isInteger(f?.ordinal) && f.ordinal > r.ordinal);
        list.splice(before < 0 ? list.length : before, 0, r);
        out.findings.findings = list;
        byOrdinal = indexed(list);
        continue;
      }
      if (at === undefined) return { ok: false, reason: unknownOrdinal(r?.ordinal) };
      out.findings.findings = [...(out.findings.findings ?? [])];
      out.findings.findings[at] = r;
    }
  }
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (k !== "narrative" && k !== "findings_patch" && k !== "findings") out.findings[k] = v;
  }
  return { ok: true, merged: out, lifted: asRegisters?.lifted ?? 0 };
}

/**
 * A STEP WHOSE ONLY SUPPORT WAS WITHDRAWN DOES NOT COME BACK AS A RUN-LEVEL STEP. PURE.
 *
 * A step whose cited findings are all withdrawn renders nowhere, and a step that cites none renders as a run-level step
 * (findings-model.mjs deriveActionConditions). The delivery check sends a step resting on a withdrawn finding to the
 * writer's repair, and the ruling for that repair is to cite a surviving finding where its evidence supports the step,
 * or to correct the step, never to remove the broken link and keep the conclusion. In testing, 2026-11-17, the repair
 * removed every citation of a step whose only support was withdrawn and kept the step, so the step reached the page as a
 * run-level one, naming the parties of the withdrawn findings, which no card introduces.
 *
 * So a save that sends such a step back with no citation at all leaves it resting on the findings it cited: it stays off
 * the page, as the withdrawn findings do, and the writer's text stays in the record. A step the save cites to a live
 * finding, still cites to a withdrawn one, or leaves out is the writer's as sent. "Withdrawn" is read on the record the
 * save produces, so a save that withdraws a finding and uncites its step in one call is read the same way.
 *
 * THE OPEN IDENTIFICATION STEP IS THE ONE EXCEPTION. A lead whose proprietor nothing the run holds identifies carries no
 * band: it leaves as a run-level step naming the lead and what must be identified, with an open coverage row naming the
 * lead and its source declined as `owner-unidentified`. A first draft can rate such a lead, and the correction then
 * withdraws the rating and sends the step that cited it back as that identification step, under its own id, with no
 * citation. Its support is then the open row, not the withdrawn rating. So a step the save uncites is the writer's as
 * sent when a party it names is named by an open coverage row of the saved record, and no party it names is one that
 * only a withdrawn finding carries, as owner or mark, and nothing else on the page introduces. A step that still names
 * a withdrawn finding's party is held whole, with any identification it also carries. The names are read as the
 * delivery check's reference check reads them (predelivery-lint.mjs).
 *
 * `stored` and `saved` are the findings documents before and after the save. Returns `{actions, kept}`: `kept` names
 * each step held, as `{id, ordinals}`, and `actions` is the saved list with those steps' citations put back.
 */
export function stepsOnWithdrawnSupport(stored, saved, followUpKinds = null) {
  const actions = saved?.actions;
  if (!Array.isArray(actions) || !Array.isArray(stored?.actions)) return { actions, kept: [] };
  const rows = Array.isArray(saved?.findings) ? saved.findings : [];
  const withdrawn = new Set(rows.filter((f) => f?.disposition === "withdrawn").map((f) => f.ordinal));
  if (!withdrawn.size) return { actions, kept: [] };
  const before = new Map(stored.actions.filter((a) => Number.isInteger(a?.id)).map((a) => [a.id, a]));
  const parties = (list) => list.flatMap((f) => [typeof f?.owner === "string" ? f.owner : f?.owner?.name, f?.mark])
    .filter((t) => typeof t === "string" && t.trim()).join("\n");
  const coverage = Array.isArray(saved?.coverage) ? saved.coverage : [];
  const openRows = coverage.filter((c) => c?.state === "open").map((c) => `${c.area ?? ""} ${c.note ?? ""}`).join("\n");
  const introduced = [...pageNameLines({ coverage, followUpKinds }), parties(rows.filter((f) => f?.disposition !== "withdrawn"))].join("\n");
  const withdrawnOnly = parties(rows.filter((f) => f?.disposition === "withdrawn"));
  const identifies = (a) => {
    const names = stepPartyNames(a);
    return names.some((n) => textNamesParty(openRows, n))
      && !names.some((n) => textNamesParty(withdrawnOnly, n) && !textNamesParty(introduced, n));
  };
  const kept = [];
  const held = actions.map((a) => {
    const cited = Array.isArray(before.get(a?.id)?.ordinals) ? before.get(a.id).ordinals : [];
    if (!cited.length || !cited.every((n) => withdrawn.has(n))) return a;
    if (!Array.isArray(a?.ordinals) || a.ordinals.length) return a;
    if (identifies(a)) return a;
    kept.push({ id: a.id, ordinals: [...cited] });
    return { ...a, ordinals: [...cited] };
  });
  return { actions: kept.length ? held : actions, kept };
}

/**
 * The DRIVER's reads, gathered in one place: what this run committed at intake, what its plan actually
 * executed, and the framework it froze.
 *
 * None of these is a parameter of the call, and that is the whole point. A seat that could assert its
 * own intake asks could drop the one it did not answer; a seat that could assert its own
 * plan-execution receipt could waive the clean-claim join by handing an empty one. They are facts
 * about the run, so the driver reads them from the run.
 *
 * EVERY MISS IS AN ABSENCE, NEVER A ZERO. A missing or unreadable sidecar yields `[]`/`null`, which
 * turns the check that depends on it OFF — it never yields a passing verdict. `acceptSynthesis` knows
 * the difference and records it as `clean_claims_checked`.
 */
// The run's frozen method, read against its frozen manifest. No manifest: nothing to rate against, and
// the method stays unsaid (undefined) exactly as the manifest does.
function frozenMethodFor(dir0, manifest) {
  if (!manifest) return {};
  const r = readFrozenMethod(driverDir(dir0, FROZEN_METHOD_FILE), manifest);
  return r.invalid ? { method: null, methodInvalid: r.invalid } : { method: r.method };
}

export function driverReadsFor(runDir) {
  const dir0 = String(runDir ?? "");
  const read = (name) => {
    try { return readJson(driverDir(dir0, name)); }
    catch { return null; }
  };
  // The digest's coverage ledger sits in the RUN ROOT, not under `_driver/` — it is the WS-A machine
  // contract the digest publishes, and the writer is one of its readers.
  const readLedger = (d) => {
    try {
      const doc = readJson(join(d, "register-coverage-ledger.json"));
      return Array.isArray(doc) ? doc : (Array.isArray(doc?.rows) ? doc.rows : null);
    } catch { return null; }
  };
  const asksRaw = read("intake-asks.json");
  // ── — WHAT THIS SEAT WAS HANDED, AND WHAT IT HAS DECLINED SO FAR ───────────────────────────
  //
  // A DRIVER READ AND NEVER A PARAMETER, for the reason stated at `acceptSynthesis`: a seat that could
  // assert its own owed list could waive its own contract. Both sides are read here so the acceptance
  // boundary stays pure and the arms can construct states the tree cannot yet produce.
  //
  // `owed` IS NULL WHEN THERE IS NO SPEC, and that is load-bearing rather than defensive. The spec is
  // written only when the findings surface has rows, and its write is non-fatal by design — so an
  // absent spec means the SEAT WAS NEVER ORDERED to decline, and a seat cannot be held to an order it
  // never got. An unparseable spec lands here too, and correctly: the decline tool could not have
  // served it either.
  //
  // `declined` SEPARATES AN ABSENT LEDGER FROM AN UNREADABLE ONE, which `readDeclinations` cannot —
  // its three-valued result folds both into `present:false`. No ledger is a real answer, and a common
  // one: nothing has been declined yet. A ledger that exists and will not parse is a could-not-look,
  // and reporting it as "nothing declined" would make every carried record read as unaccounted and
  // refuse a seat for a file it never wrote.
  const specRows = read("declination-spec.json")?.rows;
  let declined = [];
  try {
    const at = declinationCallPaths(dir0, 0).ledger;
    if (existsSync(at)) {
      const d = readDeclinations(dir0);
      declined = d.present ? [...d.byUri.keys()] : null;
    }
  } catch { declined = null; }
  return {
    asks: Array.isArray(asksRaw?.asks) ? asksRaw.asks : [],
    ledger: readLedger(dir0),
    manifest: read("framework.json"),
    ...frozenMethodFor(dir0, read("framework.json")),
    owed: Array.isArray(specRows) ? specRows : null,
    declined,
    // The decisions a finding's `weighed_sources` are held to, where the run has a concern record; none, and the field's
    // shape alone is checked.
    weighedBy: (() => { try { return weighedSourceTest(readJson(paths(dir0).concernRecord)); } catch { return null; } })(),
  };
}

/**
 * THE DELIVERY BACKSTOP'S READ — the duty computed against the DELIVERED document.
 *
 * I ARGUED THIS COULD NOT FIRE AND I WAS WRONG, so the reasoning is here rather than the conclusion.
 * The acceptance boundary refuses a call that leaves a carried record with no exit, and the claim was
 * that nothing could then reach delivery unaccounted: the spec is written before the dispatch, the call
 * validates against the merged model, later declinations only add, and a seat that never satisfies the
 * refusal produces no accepted call — so the stage fails on its own.
 *
 * THE STATE THAT ENUMERATION MISSED is the corrective pass. `prepareDeclinationSpec` runs AGAIN before
 * it, and the surface can have grown in between, so the corrective pass is ordered against a LARGER owed
 * set than the main pass answered. If that call is refused, `rollbackCorrectivePass` restores the
 * pre-corrective `findings.json` and — by T3b's ruling, deliberately — THE RUN DELIVERS. The
 * document that ships satisfied the OLD owed set; the records added since are unaccounted, and no
 * acceptance boundary ever saw a call about them, because the only call that was ordered against them
 * was the one that got refused.
 *
 * So the backstop reads the delivered document rather than any call, which is the one place that state
 * is visible. Everything else about the design stands: this is a second net over one reachable path, not
 * a duplicate of the refusal.
 *
 * Returns the reconcile result; `computable:false` on any side the run cannot answer for, and the floor
 * never blocks on that.
 */
export function synthesisDutyForRun(runDir) {
  const dir0 = String(runDir ?? "");
  const { owed, declined } = driverReadsFor(dir0);
  let deliveredUris = null;
  try {
    const doc = parseFindingsJson(readFileSync(join(dir0, FINDINGS_FILE), "utf8"));
    const findings = Array.isArray(doc?.findings) ? doc.findings : (Array.isArray(doc) ? doc : null);
    if (findings) deliveredUris = [...findingUris(findings).keys()];
  } catch { deliveredUris = null; }   // unreadable ⇒ could-not-look, never "delivered nothing"
  return reconcileDeclinationDuty({ owed, deliveredUris, declinedUris: declined });
}

/**
 * Capture what arrived, validate, and write BOTH artifacts — in that order.
 *
 * The capture happens BEFORE the decision, as in every sibling transport: a payload recorded after
 * validation records what we DECIDED, which is already in the answer, rather than what we were GIVEN.
 *
 * BOTH FILES OR NEITHER. `findings.json` is written first and the narrative second, and a failure on
 * the second returns `write_failed` rather than a partial success — a run holding a findings record
 * with no narrative reads to every downstream existsSync as "synthesis done", and several of them
 * (`digestLocked`, the resume guards) key on `narrative.md` alone.
 *
 * `correction` is the positions a correction's flags name, as the driver handed them to the tool's server for that
 * correction's dispatch; absent on every other call, which adds no finding (`correctionPositions`).
 */
/**
 * A NEWLY WRITTEN RECORD IS AT THE CURRENT VERSION, EXACTLY. A call carrying a whole findings document, a first call or
 * a full replacement, at any other version is refused in the turn, so the writer repairs its first answer in its own
 * session: one at 4 to 6 would read under its own version's rules, with the later versions' checks off, and one above
 * FINDINGS_SCHEMA_VERSION was written to no version this parser knows. Below it the token says stale; above it, or with
 * no whole-number version at all, it says mismatch, which assumes no direction. A patch keeps
 * the version of the record it patches (`registerPatchOf` refuses any other envelope), so a record accepted at an
 * earlier version keeps it on resume and under a repair that only patches it. Nothing here re-stamps a version. PURE.
 */
export const VERSION_STALE_TOKEN = "synthesis_schema_version_stale";
export const VERSION_MISMATCH_TOKEN = "synthesis_schema_version_mismatch";
export function staleVersionRefusal(call) {
  const doc = call?.findings;
  if (!isPlainObject(doc) || !Array.isArray(doc.findings)) return null;
  const sv = doc.schema_version;
  if (sv === FINDINGS_SCHEMA_VERSION) return null;
  const token = Number.isInteger(sv) && sv < FINDINGS_SCHEMA_VERSION ? VERSION_STALE_TOKEN : VERSION_MISMATCH_TOKEN;
  return `${token}:${String(sv ?? "none").slice(0, 20)} — a newly written findings record is "schema_version": ${FINDINGS_SCHEMA_VERSION}. `
    + `Send the whole record again at ${FINDINGS_SCHEMA_VERSION}, with the fields that version requires. `
    + "A correction to a record already accepted is sent as a patch and keeps that record's version.";
}

export function recordSynthesis(runDir, received, opts = {}) {
  const dir0 = String(runDir ?? "");
  // The driver's reads default to the RUN's, and stay overridable for tests. A call site that had to
  // remember to pass them is a call site that can forget: the reviewer transport's `receiptPresent`
  // learned the same lesson one lane over.
  const auto = driverReadsFor(dir0);
  const { asks = auto.asks, ledger = auto.ledger, manifest = auto.manifest,
    method = auto.method, methodInvalid = auto.methodInvalid ?? null,
    owed = auto.owed, declined = auto.declined, recordOrigins = undefined, correction = null, weighedBy = auto.weighedBy,
    // The records placement set aside, read only for a correction's save: no other call adds a finding.
    setAsideOf = Array.isArray(correction) && correction.length ? setAsideRecordOf(dir0) : null,
    webOf = Array.isArray(correction) && correction.some(isWebPositionId) ? webPositionOf(dir0) : null,
    sessionKey = process.env.CLEAROTRON_GATHER_SESSION_KEY || null,
    heldAnswers = heldResearchAnswers(dir0, sessionKey),
    now = () => new Date().toISOString() } = opts;
  const { dir, payload, accepted, refusals } = synthesisCallPaths(dir0);
  // Its sibling rule — ONE FILE PER CALL, refusals included. This used to
  // write `payload` every time, so a turn refused twice and accepted on the third kept only the accepted
  // shape: the file promising "including calls that were refused" held the one call that was not.
  // Sequence 1 resolves to the existing `call-001.json`, so every consumer reading that name is unmoved.
  const nameFor = (seq) => join(dir, `call-${String(seq).padStart(3, "0")}.json`);
  const cap = captureCall({ nameFor, params: received, now });
  const captureFailed = cap.failed;
  // The verdict is stamped onto THIS call's record below, so a refused shape and the refusal that names
  // it can be read side by side. Best-effort throughout: a lost capture never fails a run.
  const closeCapture = (v) => { stampVerdict(cap.path, v); return cap.path; };

  // A PARTIAL IS A CALL CARRYING ONLY ONE HALF. Detected by shape rather than by a mode flag: a flag is
  // a second way to say the same thing and the two can disagree. Either half may be the missing one —
  // a corrective sends findings changes with no narrative rewrite, a schema migration re-emits the
  // whole record and touches no section — and in both cases the half not sent is the stored one.
  // A call whose `findings` carries NO LIST is a patch too, on the registers it carries, where there is a stored
  // record to patch and the call reads that way (`registerPatchOf`); any other shape is read as it always was.
  // The call is decided on AS READ (`readSynthesisCall`): a marker sent as a JSON string is decoded first. The
  // capture above keeps what arrived; the base written below keeps the call as read.
  // A SAVE OF COMPLETED FINDINGS is its own call, and writes no report file (see `saveFindings`).
  if (received && typeof received === "object" && received.save_findings !== undefined) {
    const others = Object.keys(received).filter((k) => k !== "save_findings");
    if (others.length) {
      const reason = `synthesis_save_mixed:${others.join(",").slice(0, 80)} — a save carries \`save_findings\` alone; the whole record arrives on its own call, which takes the saved findings`;
      noteRefusalAt(dir0, reason, now);
      return { written: null, refused: reason, captured: closeCapture({ ok: false, refused: reason }), capture_failed: captureFailed };
    }
    const r = saveFindings(dir0, received.save_findings, { manifest, method, owed, declined, recordOrigins: recordOriginsOr(recordOrigins), heldAnswers, weighedBy, sameOwnerJoined: sameOwnerAskFor(dir0), now });
    for (const x of r.refused) noteRefusalAt(dir0, x.reason, now);
    closeCapture({ ok: r.saved.length > 0, saved: r.saved.length, refused: r.refused.length });
    return { written: null, refused: null, saved: r.saved, save_refused: r.refused, held: r.held, ...(r.write_failed ? { write_failed: r.write_failed } : {}), capture_failed: captureFailed };
  }
  const stored = lastAcceptedCall(dir0);
  const positions = correctionPositions(owed, declined, correction, setAsideOf, webOf);
  const read = readSynthesisCall(received, stored, { positions });
  let call = read.call;
  const asRegisters = registerPatchOf(stored, call, { positions });
  const isPatch = Boolean(call) && (call.findings === undefined || call.narrative === undefined || asRegisters !== null);
  // WHAT THE TRANSPORT READ THE CALL AS: one run-log row at whichever exit the call takes, beside the decision,
  // when the reading decoded, lifted or ignored anything. Never in the answer below, which the tool
  // returns whole into the model's turn. Best-effort, as the foreign-link record is. A lift is counted as READ,
  // so one the merge then refuses is on the record as one the acceptance refuses is.
  const reading = { ...read.notes, lifted: asRegisters?.lifted ?? 0 };
  const recordReading = (accepted) => {
    if (!reading.decoded.length && !reading.lifted && !reading.keysIgnored && !reading.rowsIgnored) return;
    try {
      runLog(dir0, { event: "synthesis-call-normalised", stage: "synthesis", seq: cap.seq ?? null, accepted,
        decoded: reading.decoded, lifted: reading.lifted,
        keysIgnored: reading.keysIgnored, rowsIgnored: reading.rowsIgnored, rowsDiffering: reading.rowsDiffering });
    } catch { /* a log that cannot be written must not stop the record it describes */ }
  };
  // Appended, never overwritten: a turn can be refused more than once and each one is a fact about the
  // run. Best-effort — bookkeeping that can kill a run is worse than bookkeeping that is absent.
  const noteRefusal = (reason) => {
    try { appendFileSync(refusals, JSON.stringify({ at: now(), reason }) + "\n"); } catch { /* best-effort */ }
  };

  // A PATCH THE RECORD CANNOT TAKE FOR ITS ROWS is refused for the row, and the accepted record stands (`rejectedRow`).
  const rejected = (asRegisters === null ? rejectedRow(stored, call, { positions }) : null) ?? staleVersionRefusal(call);
  if (rejected) {
    noteRefusal(rejected);
    recordReading(false);
    return { written: null, refused: rejected, captured: closeCapture({ ok: false, refused: rejected }), capture_failed: captureFailed };
  }

  if (isPatch) {
    const merged = mergeSynthesisPatch(stored, call, { positions });   // the call as READ: a decoded marker merges as an object
    if (!merged.ok) {
      noteRefusal(merged.reason);
      recordReading(false);
      return { written: null, refused: merged.reason,
        captured: closeCapture({ ok: false, refused: merged.reason }), capture_failed: captureFailed };
    }
    call = merged.merged;
  }
  // A STEP WHOSE ONLY SUPPORT WAS WITHDRAWN keeps its citations when the save sends it back with none (`stepsOnWithdrawnSupport`).
  const held = stored ? stepsOnWithdrawnSupport(stored.findings, call?.findings, followUpKindsOf(runDir)) : { kept: [] };
  if (held.kept.length) call = { ...call, findings: { ...call.findings, actions: held.actions } };
  // A STEP NAMING A PARTY NO FINDING IDENTIFIES, handed to the writer's repair (step-names-handed.mjs): a removal that
  // would end the conditions is undone for that step, and what the save did with each such step goes to the run's record.
  const namesHanded = stored && isPlainObject(call?.findings) ? readStepNamesHanded(dir0) : [];
  if (namesHanded.length) {
    const kept = stepsKeptForVerdict(stored.findings, call.findings, namesHanded);
    if (kept.kept.length) {
      call = { ...call, findings: { ...call.findings, actions: kept.actions } };
      try { runLog(dir0, { event: "step-kept-for-verdict", stage: "synthesis", steps: kept.kept }); }
      catch { /* a log that cannot be written must not stop the record it describes */ }
    }
    const trace = stepNamesTrace(stored.findings, call.findings, namesHanded);
    if (trace.length) {
      try { runLog(dir0, { event: "uncarded-step-names", stage: "synthesis", steps: trace }); }
      catch { /* a log that cannot be written must not stop the record it describes */ }
    }
  }
  // AN ANSWER THE RECORD HOLDS IS KEPT when the save leaves its instruction unanswered (`keepHeldAnswers`), and the record
  // that results is the one judged.
  const answersHeld = isPlainObject(call?.findings) ? keepHeldAnswers(asks, stored?.findings?.ask_answers, call.findings.ask_answers) : { kept: [] };
  if (answersHeld.kept.length) {
    call = { ...call, findings: { ...call.findings, ask_answers: answersHeld.answers } };
    try { runLog(dir0, { event: "held-answers-kept", stage: "synthesis", asks: answersHeld.kept }); }
    catch { /* a log that cannot be written must not stop the record it describes */ }
  }

  // A RECORD LINK ON A HOST THIS REGISTER DOES NOT PUBLISH is gated here as verify.mjs gates the saved
  // file. The run's first such call is refused, naming every finding, so the seat can fix them in this
  // turn; a repeat is accepted with those links blanked and the originals kept (foreign-record-links.mjs).
  const origins = recordOriginsOr(recordOrigins);
  const repeat = blankOnRepeat(call, origins, refusalsFor(dir0).some((r) => String(r?.reason ?? "").includes(FOREIGN_HOST_TOKEN)));
  if (repeat.blanked.length) {
    call = repeat.call;
    recordBlanking(dir0, { stage: "synthesis", layer: "call", blanked: repeat.blanked, kept: repeat.kept });
  }
  // THE COMPLETING CALL TAKES THE SAVED FINDINGS for every position it does not carry itself, and the record-wide checks
  // below judge the record that results. A patch repairs an accepted record and takes none.
  const savedBefore = isPatch ? [] : readSavedFindings(dir0);
  if (savedBefore.length) call = { ...call, findings: withSavedFindings(call.findings, savedBefore, owed).doc };
  // A PATCH IS JUDGED ON WHAT IT CHANGES. A stored finding was judged when it was accepted, and a correction that
  // touches another finding must not reopen it: the writer's session can differ by then, and what it holds with it.
  const storedRows = isPatch ? new Map((Array.isArray(stored?.findings?.findings) ? stored.findings.findings : []).map((f) => [f?.ordinal, JSON.stringify(f)])) : null;
  const judged = storedRows ? (f) => storedRows.get(f?.ordinal) !== JSON.stringify(f) : null;
  // A no-result refused once in this run is taken off on a repeat rather than refused again (see `noResultFault`).
  if (Array.isArray(call?.findings?.findings) && noResultRefusedIn(dir0)) {
    const removed = [];
    const findings = call.findings.findings.map((f) => {
      if ((judged && !judged(f)) || !noResultFault(f, heldAnswers)) return f;
      removed.push({ ordinal: f?.ordinal ?? null, use_check: f.use_check });
      return withoutUseCheck(f);
    });
    if (removed.length) { call = { ...call, findings: { ...call.findings, findings } }; recordNoResultRemoval(dir0, { layer: "call", removed, now }); }
  }
  // A partner placed as coexistence while its authority is open is refused once in this run; a repeat is accepted as sent,
  // and the run's record says so.
  const partnerRefused = refusalsFor(dir0).some((r) => String(r?.reason ?? "").includes(PARTNER_CONDITION_TOKEN));
  // An instruction its answer does not join is refused once in this run; a repeat is accepted as sent, and the run's record says so.
  const askRefused = refusalsFor(dir0).some((r) => String(r?.reason ?? "").startsWith(`${ASK_UNANSWERED}:`));
  const v = acceptSynthesis(call, { asks, ledger, manifest, method, methodInvalid, owed, declined, recordOrigins: origins, heldAnswers, judged, weighedBy, sameOwnerJoined: sameOwnerAskFor(dir0), partnerCondition: !partnerRefused, asksOwed: true, askRepeat: askRefused });
  if (v.ok && askRefused) {
    const kept = unjoinedAsks(asks, Array.isArray(call?.findings?.ask_answers) ? call.findings.ask_answers : []);
    if (kept.length) {
      try { runLog(dir0, { event: "asks-unjoined-kept-on-repeat", stage: "synthesis", asks: kept.map((c) => c.id) }); }
      catch { /* a log that cannot be written must not stop the record it describes */ }
    }
  }
  if (v.ok && partnerRefused) {
    const kept = partnerConditionFaults(call?.findings, { judged });
    if (kept.length) {
      try { runLog(dir0, { event: "partner-condition-kept-on-repeat", stage: "synthesis", ordinals: kept.map((x) => x.ordinal) }); }
      catch { /* a log that cannot be written must not stop the record it describes */ }
    }
  }
  if (!v.ok) {
    noteRefusal(v.reason);
    recordReading(false);
    // A REFUSED COMPLETING CALL CONSUMES NOTHING: every finding saved before it is still held for the next completing call,
    // the latest per position, and the answer says how many, as every save's answer does. Said only where it is true: a
    // patch takes no saved findings, and a call with none saved says nothing about them.
    return { written: null, refused: v.reason, ...(savedBefore.length ? { held: savedBefore.length, held_note: HELD_NOTE(savedBefore.length) } : {}),
      captured: closeCapture({ ok: false, refused: v.reason }), capture_failed: captureFailed };
  }

  const findingsAt = join(dir0, FINDINGS_FILE);
  const narrativeAt = join(dir0, NARRATIVE_FILE);
  try {
    writeFileSync(findingsAt, v.findings);
    writeFileSync(narrativeAt, v.narrative);
    // The merge base for the NEXT repair, stored only now — after the values passed. A base written
    // before validation would let a refused call become what the next patch is built on.
    writeFileSync(accepted, JSON.stringify({
      _provenance: "the last ACCEPTED call, merged if it arrived as a patch — the base a later repair patches onto",
      acceptedAt: now(), params: call,
    }, null, 2) + "\n");
  } catch (e) {
    // The call was VALID and we could not store it. That is infrastructure, and it must not read as a
    // rejected call — the two have opposite repairs.
    recordReading(false);
    return {
      written: null, refused: null,
      write_failed: String(e?.message ?? e).slice(0, 200),
      captured: closeCapture({ ok: true }), capture_failed: captureFailed,
    };
  }
  // ONCE THE DELIVERY SEAM IS PASSED, THE RECORD IS FOLDED AGAIN ON ACCEPTANCE (design, 2026-10-03). The
  // call records above stay the model's own, the base for its next patch; findings.json becomes the folded
  // record the reviewer, the cards and the delivery read. Before the seam this leaves the record as written.
  foldAfterSave(dir0, findingsAt);
  // The review is handed the research behind the use checks of the record that now stands (research-checks.mjs).
  writeResearchChecks(dir0, { findingsAt, held: heldAnswers, sessionKey });
  recordReading(true);
  if (held.kept.length) {
    try { runLog(dir0, { event: "step-kept-on-withdrawn-support", stage: "synthesis", seq: cap.seq ?? null, kept: held.kept }); }
    catch { /* the record stands without its log row */ }
  }
  // The parts this record took are consumed; a part saved after it waits for the next completing call.
  if (savedBefore.length) {
    try { appendFileSync(savedFindingsPath(dir0), JSON.stringify({ at: now(), consumed: true, findings: savedBefore.length }) + "\n"); }
    catch { /* best-effort: the accepted record already holds them */ }
  }

  return {
    written: [findingsAt, narrativeAt], refused: null,
    coverage_rows: v.coverage_rows, findings: v.findings_count,
    coverage_limits_checked: v.coverage_limits_checked,
    captured: closeCapture({ ok: true }), capture_failed: captureFailed,
  };
}

// ── A COMPLETED FINDING IS KEPT AS IT PASSES, BEFORE THE WHOLE RECORD EXISTS ─────────────────────────────────────────
//
// The writer recorded the report in one whole call, and nothing was kept until that call passed: on a test run of a
// crowded matter, 2026-10-27, two writer attempts were stopped after hundreds of tool calls each and left nothing, so
// each attempt started again from nothing. A completed finding is now saved as the writer completes it
// (`save_findings`), checked as the whole record checks a finding, and kept in the run's own record, where a fresh
// attempt, a fresh recovery ladder or a lost working folder cannot take it. The whole record still arrives on one call,
// the completing call, which takes every saved finding for a position it does not carry itself; the record-wide checks
// run there, as they always have. Intermediate saves write no report file, so nothing downstream reads a part as done.
//
// A SAVED FINDING IS KEYED BY THE POSITION IT ENDS, never by its ordinal: the ordinal is the finding's rank, which the
// next finding found can move. The position is the declination spec's entry whose records the finding names, as the
// duty reads it; a finding naming none of them is keyed by the records it names, or by its mark and owner.
//
// THE OWNER IS NAMED BY ITS NAME AND COUNTRY. The last key read the owner object as text, and every owner object reads
// the same, so two owners' findings for one mark that named no register record shared a key and the second save
// replaced the first (found in review, 2026-10-28, on a test run's saved progress). A row saved under that key is keyed
// again from its finding when it is read, so a run saved before this change keeps both owners.
//
// APPEND-ONLY, FOLDED ON READ: a kill in the middle of a save cannot cut an earlier one short, and two saves in one turn
// cannot lose either. The latest save for a position stands; an identical re-save changes nothing; a different one is a
// revision, and the record says how many there were. A saved finding naming a record the writer has declined is
// refused by name: an accepted exclusion is never reversed by a save. Once a whole record is accepted the parts before
// it are consumed, and a part saved after it waits for the next completing call.

/** Where the saved findings live: beside the writer's call records, under the run's `_driver/`. */
/** What a refused completing call says about the findings saved before it, which it did not consume. */
export const HELD_NOTE = (n) => `${n} saved finding(s) are still held: the next call that sends the whole record takes them again for every position it does not carry itself. Save again only a saved finding that a problem above names.`;
export const savedFindingsPath = (runDir) => join(synthesisCallPaths(runDir).dir, "saved-findings.jsonl");

/** The position a finding ends, as the declination duty reads positions. PURE. */
export function positionKeyOf(finding, owed = null) {
  const named = [...findingUris([finding]).keys()].map((u) => normalizeRecordUri(u)).filter(Boolean);
  for (const row of Array.isArray(owed) ? owed : []) {
    const head = normalizeRecordUri(row?.uri ?? row?.record_id);
    if (!head) continue;
    const members = new Set([head, ...(Array.isArray(row?.uris) ? row.uris : []).map((u) => normalizeRecordUri(u)).filter(Boolean)]);
    if (named.some((u) => members.has(u))) return `position:${head}`;
  }
  if (named.length) return `records:${[...new Set(named)].sort().join(",")}`;
  return markOwnerKey(finding);
}

const keyText = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
// The key of a finding that names no register record: its mark, and its owner as the owner object names it.
const markOwnerKey = (finding) => {
  const o = finding?.owner;
  const owner = o && typeof o === "object" ? `${keyText(o.name ?? o.nameRaw ?? o.nameNative)}|${keyText(o.country)}` : keyText(o);
  return `mark:${keyText(finding?.mark)}|${owner}`;
};

/**
 * The findings saved since the last accepted whole record, the latest per position, in the order first saved. A torn
 * line is skipped. IMPURE (reads the record). Returns `[{ key, finding, savedAt, revisions }]`.
 */
export function readSavedFindings(runDir) {
  let raw = "";
  try { raw = readFileSync(savedFindingsPath(String(runDir ?? "")), "utf8"); } catch { return []; }
  let byKey = new Map();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row?.consumed) { byKey = new Map(); continue; }
    if (typeof row?.key !== "string" || !row.finding || typeof row.finding !== "object") continue;
    // A mark-and-owner key is the finding's own, so it is read again from the finding, as the save now writes it.
    const key = row.key.startsWith("mark:") ? markOwnerKey(row.finding) : row.key;
    const had = byKey.get(key);
    byKey.set(key, { key, finding: row.finding, savedAt: String(row.at ?? ""), revisions: had ? had.revisions + (row.revised ? 1 : 0) : 0 });
  }
  return [...byKey.values()];
}

const sameFinding = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Save completed findings, one by one: each passes or is refused on its own, and a refusal never touches a finding
 * already saved. IMPURE (appends to the record). Returns the answer the tool hands back.
 */
export function saveFindings(runDir, list, { manifest = null, method = undefined, owed = null, declined = null, recordOrigins = null, heldAnswers = null, weighedBy = null, sameOwnerJoined = null, now = () => new Date().toISOString() } = {}) {
  const dir0 = String(runDir ?? "");
  if (!Array.isArray(list) || !list.length)
    return { saved: [], refused: [{ index: null, reason: "synthesis_save_empty: `save_findings` is an array of one or more completed finding objects, each as the findings record carries it" }], held: readSavedFindings(dir0).length };
  const held = new Map(readSavedFindings(dir0).map((s) => [s.key, s]));
  const declinedSet = new Set((Array.isArray(declined) ? declined : []).map((u) => normalizeRecordUri(u)).filter(Boolean));
  const saved = [], refused = [], rows = [];
  list.forEach((f, index) => {
    let checked;
    try { checked = validateFindingForSave(f, { manifest, ...(method !== undefined ? { method } : {}), ...(Array.isArray(recordOrigins) ? { recordOrigins } : {}), ...(typeof weighedBy === "function" ? { weighedBy } : {}), ...(typeof sameOwnerJoined === "function" ? { sameOwnerJoined } : {}) }); }
    // A same-owner filing's refusal is kept whole: its record numbers are what the writer lists, and what asked the finding.
    catch (e) { const m = String(e?.message ?? e); refused.push({ index, reason: `synthesis_save_invalid:${index}: ${m.slice(0, m.startsWith(SAME_OWNER_UNLISTED) ? 20000 : 240)}` }); return; }
    const fault = noResultFault(f, heldAnswers);
    if (fault && !noResultRefusedIn(dir0)) {
      const label = `finding ${f?.ordinal ?? "?"}`;
      refused.push({ index, reason: noResultRefusal(`synthesis_save_${NO_RESULT_TOKEN}`, index, [{ label, fault }], heldAnswers) });
      return;
    }
    if (fault) { recordNoResultRemoval(dir0, { layer: "save", removed: [{ ordinal: f?.ordinal ?? null, use_check: f.use_check }], now }); f = withoutUseCheck(f); }
    const named = [...findingUris([f]).keys()].map((u) => normalizeRecordUri(u)).filter((u) => declinedSet.has(u));
    if (named.length) {
      refused.push({ index, reason: `synthesis_save_declined:${index}: you declined ${named.slice(0, 3).join(", ")} through record_declination, and a save does not reverse an exclusion. Leave that record declined, or keep it out of this finding` });
      return;
    }
    const key = positionKeyOf(f, owed);
    const before = held.get(key);
    if (before && sameFinding(before.finding, f)) { saved.push({ index, key, unchanged: true }); return; }
    rows.push({ at: now(), key, ...(before ? { revised: true } : {}), finding: f });
    held.set(key, { key, finding: f });
    saved.push({ index, key, ...(before ? { revised: true } : {}) });
    void checked;
  });
  if (rows.length) {
    try {
      mkdirSync(dirname(savedFindingsPath(dir0)), { recursive: true });
      appendFileSync(savedFindingsPath(dir0), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    } catch (e) {
      // VALID AND NOT KEPT is infrastructure, never a refusal: the two have opposite repairs.
      return { saved: [], refused, held: readSavedFindings(dir0).length, write_failed: String(e?.message ?? e).slice(0, 200) };
    }
  }
  return { saved, refused, held: readSavedFindings(dir0).length };
}

// THE RECORD KEEPS THE WRITER'S NUMBERING. Saved findings were numbered in the order saved, after the call's highest
// ordinal. A first save refused in part is saved again after its neighbours, so on a test run the writer's findings 2
// and 3 changed places: the narrative, written in the writer's numbering, named the wrong findings, a check named the
// wrong ordinal, and a correction naming a finding by its number was refused, that number holding another finding.
// A saved finding now keeps the ordinal it was last saved under, unless the call's own findings or an earlier save
// hold that number; it then takes the next number after the highest. The record is in ordinal order, so the fold's
// contiguous renumber follows the writer's numbering.
/**
 * The completing call's findings with every saved finding for a position the call does not carry, each under the
 * ordinal it was last saved under where that is free, else after the highest, the whole in ordinal order. PURE.
 */
export function withSavedFindings(doc, saved, owed = null) {
  if (!saved?.length || !doc || typeof doc !== "object" || !Array.isArray(doc.findings)) return { doc, taken: 0 };
  const carried = new Set(doc.findings.map((f) => positionKeyOf(f, owed)));
  const held = new Set(doc.findings.map((f) => f?.ordinal).filter((o) => Number.isInteger(o)));
  const kept = [], moved = [];
  for (const s of saved.filter((x) => !carried.has(x.key))) {
    const o = s.finding?.ordinal;
    if (Number.isInteger(o) && o >= 1 && !held.has(o)) { held.add(o); kept.push({ ...s.finding }); } else moved.push(s);
  }
  let next = Math.max(0, ...held);
  const taken = [...kept, ...moved.map((s) => ({ ...s.finding, ordinal: ++next }))];
  const rank = (f) => (Number.isInteger(f?.ordinal) ? f.ordinal : Infinity);
  const findings = [...doc.findings, ...taken].map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f);
  return { doc: { ...doc, findings }, taken: taken.length };
}


/**
 * HAND A LATER ATTEMPT WHAT THIS RUN ALREADY SAVED: write the saved findings to `synthesis-saved.json` in the run folder,
 * each as it was accepted, with the evidence it carries, and return what the attempt's message says about them: how
 * many were saved, how many records were declined, and the positions still owed. null when nothing is saved, so a first
 * attempt's message is unchanged; null too when the file could not be written, since a message must never name a file
 * that is not there. `outstanding` is null when the duty cannot be computed (no declination spec, an unreadable
 * ledger), never an empty list. IMPURE.
 */
export function handSavedFindings(runDir) {
  const dir0 = String(runDir ?? "");
  const saved = readSavedFindings(dir0);
  if (!saved.length) return null;
  const { owed, declined } = driverReadsFor(dir0);
  const duty = reconcileDeclinationDuty({ owed, deliveredUris: [...findingUris(saved.map((s) => s.finding)).keys()], declinedUris: declined });
  try {
    const p = join(dir0, SAVED_FINDINGS_FILE);
    writeFileSync(`${p}.tmp`, JSON.stringify({ saved_findings: saved.map((s) => s.finding) }, null, 2) + "\n");
    renameSync(`${p}.tmp`, p);
  } catch { return null; }
  return {
    findings: saved.length,
    declined: Array.isArray(declined) ? declined.length : 0,
    outstanding: duty.computable ? duty.unaccounted.map((r) => `${r.mark ? `${r.mark}${r.owner ? ` — ${r.owner}` : ""} ` : ""}(${r.uri})`) : null,
  };
}

const noteRefusalAt = (runDir, reason, now) => {
  try { appendFileSync(synthesisCallPaths(runDir).refusals, JSON.stringify({ at: now(), reason }) + "\n"); } catch { /* best-effort */ }
};

/**
 * THE SAME-OWNER FILINGS THE WRITER IS ASKED TO LIST, on the writer's own calls only: (concern key) => the filings that
 * finding lists as its owner's registrations (weighed-sources.mjs `sameOwnerJoinedTest`). Each finding is asked once in
 * the run, naming every such filing it leaves off: once a refusal has named any of them, a repeat for that finding is
 * accepted as sent, so a writer that cannot place one still delivers and the delivery check (concern-record.mjs
 * `joinedSourcesUnnamed`) stays the backstop. Another finding, which no refusal has named, gets its own. Every refusal
 * asks at least one finding not asked before, so the asks end. Null where the run holds no concern record. Never throws.
 */
export function sameOwnerAskFor(runDir) {
  const dir0 = String(runDir ?? "");
  let test;
  try { test = sameOwnerJoinedTest(readJson(paths(dir0).concernRecord)); } catch { return null; }
  const key = (u) => String(normalizeRecordUri(u) || u || "").toLowerCase();
  const asked = new Set(refusalsFor(dir0).flatMap((r) => sameOwnerRecordsIn(r?.reason)).map(key));
  if (!asked.size) return test;
  return (k) => { const owed = test(k); return owed.some((x) => asked.has(key(x.uri))) ? [] : owed; };
}

/** Every call this run turned away, in order — the run's own record that a defect was met and corrected. */
export function refusalsFor(runDir) {
  try {
    return readFileSync(synthesisCallPaths(String(runDir ?? "")).refusals, "utf8")
      .split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

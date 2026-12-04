// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ── record_knockout_frame — the knockout lane's FRAMING stage, as a typed return path ───────────────
//
// item C, and the lane's second and last conversion. The seat sends the batch plan as
// VALUES and the scope note as one string; the driver writes both files.
//
// ── TWO ARTIFACTS FROM ONE CALL, AND ONLY ONE OF THEM WAS EVER CHECKED ─────────────────────────────
//
// This stage writes `knockout-plan.json` AND `knockout-frame.md`. `koStage` takes its `expectFile` and
// its `validate` from the stage's `out`, which is the PLAN — so before this conversion a seat that wrote
// the plan and skipped the note passed the stage, and the missing note surfaced only in a scenario run
// in another repo. After it, the note exists whenever the call succeeded. That is a consequence of the
// move rather than a feature of it, and it is written down because if this conversion is ever reverted
// the gap comes back silently.
//
// ── THE NOTE IS WRITTEN VERBATIM. THE DRIVER COMPOSES NOTHING INTO IT ──────────────────────────────
//
// `knockout-frame.md` is checked by the e2e `names-configured-depth` op: it must name the search the
// registry says was configured, and name no other. That is a transparency promise to a client, and its
// baseline lives in the CONFIG repo, which cannot be read from here.
//
// So this transport moves WHO WRITES the file and changes nothing about what it says. `scope_note` is
// written byte-for-byte as sent — no heading, no product line, no trailing-newline fixup. A composed
// note might well be better (see the coupling filed on the tracker: the product name is hardcoded in the
// dispatch and derived from the registry by the op, and they agree by coincidence). It is not this PR's
// to attempt, because a wording change cannot be proven safe from this repo.
//
// ── WHAT THIS ACCEPTOR TAKES, AND WHAT STAYS WITH THE VALIDATOR ────────────────────────────────────
//
// Same split as knockout-assess: SHAPE here, and nothing that reads driver state. `knockoutPlan` keeps
// the one check that joins against something on disk — name parity against `_driver/instructed-scope.json`,
// the paraphrase-drift gate.
//
// ✕ THE KEBAB-COLLISION CHECK IS DUPLICATED, NOT MOVED, and that is deliberate. It classifies as shape —
// it is computed from the payload's own names — so by the rule above it belongs here. It also guards a
// silent client-facing failure: two marks that differ only in spacing, punctuation or case collapse to
// one research key, so one is never swept and is then assessed against the other's evidence. Moving it
// costs that incident if the classification's assumption ever breaks; holding it on both sides costs one
// duplicated predicate. On a failure of that shape the redundancy is the cheaper side of the trade, and
// the predicate itself is IMPORTED from `search-policy.mjs` rather than restated, so the two copies
// cannot disagree about what a collision is.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { captureCall, stampVerdict } from "./call-capture.mjs";
import { join } from "node:path";
import { refuseUndeclared as refuseUndeclaredShared, keepIfAbsent, lastAccepted, acceptedEnvelope } from "./preserve-merge.mjs";
// The collision predicate itself, imported. See the duplication note above: two copies of a rule are how
// two gates come to disagree about what they are enforcing.
import { kebabCollisions } from "./search-policy.mjs";
// The plan's own checks for the web search's lists, one definition: the call is refused with the plan's
// sentence, so the seat hears the rule once, in the same words, whichever door it reaches first.
import { placesDefect, spellingsDefect, useKindDefect, alternativesDefect, marketSpellings, heldTerms, batchUseKindDefect, spaced,
  FAMILIES_RULE, familiesMissingDefect, FRAME_REPAIR_RULE } from "./verify-knockout.mjs";
import { readAcceptedOrder } from "./accepted-order.mjs";
import { paths as runPaths } from "./run-record.mjs";
import { languageCoverageGaps, openMarkets, readMeaningLanguagePlan } from "./scope-languages.mjs";
import { runLog } from "./log.mjs";
import { MEANING_ANGLE_MAX_CHARS } from "./matter-frame-record.mjs";

const SCHEMA_VERSION = 1;

/** The two artifacts this transport writes, both at the RUN ROOT and both exact basenames. */
export function knockoutFrameFiles(runDir) {
  const dir = String(runDir ?? "");
  return { frame: join(dir, "knockout-frame.md"), plan: join(dir, "knockout-plan.json") };
}

/**
 * Where the call's evidence lives. PER RUN, not per anything: this stage is not fanned out — it frames
 * the whole batch in one turn — so unlike knockout-assess there is no ordinal to key on and one
 * directory cannot be overwritten by a sibling.
 */
export function knockoutFrameCallPaths(runDir) {
  const dir = runPaths(runDir).knockoutFrameCalls;
  return { dir, payload: join(dir, "call-001.json"), accepted: join(dir, "accepted.json"),
    refusals: join(dir, "refusals.jsonl") };
}

/**
 * THE SHAPE THIS TOOL DECLARES, at every depth — the same shape `tools/list` serves the seat.
 *
 * BUILT FROM THE VALIDATOR AND THE SKILL'S OWN OUTPUT CONTRACT, which agree here — `MARK_KEYS` in
 * `verify-knockout.mjs` and the JSON block in `skills/knockout-frame/SKILL.md` list the same nine keys
 * in the same order. That agreement is worth stating rather than assuming: on the assess stage they did
 * NOT agree, and five fields the validator required were absent from the doctrine's own template.
 *
 * `scope_note` is this transport's addition and appears in neither, because before this conversion the
 * note was not a value anything carried — it was a file the seat was told to write.
 */
const DECLARED = Object.freeze({
  "": ["schema", "batch", "marks", "scope_note"],
  batch: ["productContext", "inUseAs", "useKind", "places", "umbrellaBrandNote", "executionOrder", "families"],
  marks: ["ref", "name", "classes", "beltAndBraces", "classesPlain", "contextFraming", "useKind", "places", "spellings", "alternatives", "priorKnowledge", "priority", "meaningChecks"],
  "marks.meaningChecks": ["languages", "query", "markets"],
});

/**
 * The intake's families, checked in code. Every submitted name sits in
 * exactly one family, and a family names only submitted names. null when the families hold, else the defect. PURE.
 */
export function familiesDefect(marks, families) {
  if (!Array.isArray(families) || !families.length || families.some((f) => !Array.isArray(f) || !f.length || f.some((n) => typeof n !== "string" || !n.trim())))
    return "batch.families must be a list of families, each a non-empty list of instructed names";
  const key = (n) => String(n ?? "").trim().toLowerCase();
  const submitted = new Set((marks ?? []).map((m) => key(m?.name)));
  const verbatim = new Map((marks ?? []).map((m) => [key(m?.name), String(m?.name ?? "").trim()]));
  const seen = new Map();
  for (const f of families) for (const n of f) { seen.set(key(n), (seen.get(key(n)) ?? 0) + 1); if (!verbatim.has(key(n))) verbatim.set(key(n), String(n).trim()); }
  const unknown = [...seen.keys()].filter((n) => !submitted.has(n));
  const twice = [...seen].filter(([, c]) => c > 1).map(([n]) => n);
  const missing = [...submitted].filter((n) => !seen.has(n));
  const parts = [unknown.length ? `names no instructed name: ${unknown.map((n) => `"${verbatim.get(n)}"`).join(", ")}` : "",
    twice.length ? `places a name in more than one family: ${twice.map((n) => `"${verbatim.get(n)}"`).join(", ")}` : "",
    missing.length ? `leaves out: ${missing.map((n) => `"${verbatim.get(n)}"`).join(", ")}` : ""].filter(Boolean);
  return parts.length ? `batch.families ${parts.join("; ")}. ${FAMILIES_RULE}` : null;
}

/** Refuse an undeclared key by path, through the shared implementation every transport now uses. */
export const refuseUndeclared = (params) => refuseUndeclaredShared(params, DECLARED, "knockoutframe");

const str = (v) => (typeof v === "string" && v.trim() ? v : null);
const isClassArray = (v) => Array.isArray(v) && v.every((n) => Number.isInteger(n) && n >= 1 && n <= 45);

/** The last accepted call for this run, or null. */
export function lastAcceptedFrame(runDir) {
  return lastAccepted(knockoutFrameCallPaths(runDir).accepted, readFileSync);
}

/**
 * Fold a call into what is already stored, with the rule stated PER KEY.
 *
 * MARKS ARE MERGED BY NAME, exactly as the assess transport merges its own. A second call that resends
 * one corrected mark keeps the rest; a mark it does send replaces that mark's record WHOLE, because a
 * plan row is a single statement about one name and half a row is not a smaller statement, it is a
 * different one.
 *
 * `scope_note`, `batch` and `schema` take `keepIfAbsent`: `undefined` means "I did not speak about this"
 * and the stored value stands. `batch` merges per key rather than wholesale for the same reason marks do
 * — a second call correcting `executionOrder` must not silently drop `productContext`.
 */
export function mergeKnockoutFrameCall(stored, received) {
  const base = stored ?? {};
  const patch = received ?? {};
  const out = {};

  out.schema = SCHEMA_VERSION;
  out.scope_note = keepIfAbsent(patch.scope_note, base.scope_note);

  const bBase = base.batch ?? {};
  const bPatch = patch.batch ?? {};
  out.batch = {
    productContext: keepIfAbsent(bPatch.productContext, bBase.productContext),
    inUseAs: keepIfAbsent(bPatch.inUseAs, bBase.inUseAs),
    useKind: keepIfAbsent(bPatch.useKind, bBase.useKind),
    places: keepIfAbsent(bPatch.places, bBase.places),
    umbrellaBrandNote: keepIfAbsent(bPatch.umbrellaBrandNote, bBase.umbrellaBrandNote),
    executionOrder: keepIfAbsent(bPatch.executionOrder, bBase.executionOrder),
    families: keepIfAbsent(bPatch.families, bBase.families),   // the intake's families, checked when the record is accepted
  };

  const byName = new Map();
  for (const m of Array.isArray(base.marks) ? base.marks : []) if (m?.name) byName.set(String(m.name), m);
  for (const m of Array.isArray(patch.marks) ? patch.marks : []) if (m?.name) byName.set(String(m.name), m);
  out.marks = [...byName.values()];
  return out;
}

/**
 * Is this a plan the driver may write? SHAPE ONLY — every check here is answerable from the payload.
 *
 * The one check deliberately NOT here is name parity against `_driver/instructed-scope.json`: it reads
 * driver state, so it stays in `knockoutPlan` where the file is in reach. A seat cannot satisfy it by
 * restating anything, which is exactly why it is not a call-time question.
 */
export function acceptKnockoutFrame(params, { saved = false, meaningLanguages = null } = {}) {
  // ── EVERY DEFECT IN ONE REFUSAL (ruling 592, 2026-09-27) ──────────────────────────────────────────
  //
  // This returned on the FIRST defect, so a frame with four faults was refused four times and each
  // refusal bought one fault's worth of news. Measured on an archived round: three of that run's four
  // refusals were one defect class charged as three turns, about a minute and a half of the sweep's extra
  // time. Collecting them costs nothing and the seat repairs once.
  //
  // ONE DEFECT STILL READS EXACTLY AS IT DID. "Every defect" is that defect when there is one, so the
  // single-defect refusal is byte-identical to before — the common case is unchanged, and the arms that
  // pin those sentences are unchanged with it.
  //
  // TWO DEPENDENCIES ARE SKIPS RATHER THAN DEFECTS, because a defect nobody can determine is not a
  // defect. With no marks[] there is nothing to check per mark and no name set for executionOrder to be
  // checked against, so those checks are skipped rather than reported as failures of a list that is
  // absent. And a mark with no name is reported once and then skipped: every later message about that
  // mark interpolates its name, and a refusal naming the empty string tells a seat nothing.
  const defects = [];

  const scopeNote = str(params?.scope_note);
  if (!scopeNote)
    defects.push("knockoutframe_note_missing: scope_note is required — the 2–3 sentence scope note the driver writes to knockout-frame.md. It is the surface an audit reads to see which search ran, and before this transport a run could complete without one");

  const productContext = str(params?.batch?.productContext);
  if (!productContext)
    defects.push("knockoutframe_context_missing: batch.productContext (one sentence) is required — every mark's contextFraming is read against it");
  // Asked here since the tool's schema stopped requiring it (design, 2026-11-24), in the plan check's own words: that check
  // runs after the write, so a plan without it would otherwise be saved and then refused.
  if (!str(params?.batch?.inUseAs))
    defects.push("knockoutframe_in_use_as_missing: batch.inUseAs (string) is required: the kinds of use off the register, for this client's field");

  // THE BATCH'S LIST IS OPTIONAL FROM RULING 570 ON — the places are per name, checked with each mark
  // below. A call that still sends a batch list is not refused for sending it, only for sending a bad one.
  if (params?.batch?.places !== undefined) {
    const placesRefused = placesDefect(null, params.batch.places);
    if (placesRefused) defects.push(`knockoutframe_places: ${placesRefused}`);
  }

  // THE ORDER'S USE PHRASE AND THE BUILT SPELLINGS (design, 2026-11-24). A call names one use phrase for the order on the
  // batch, a name's own only where the request gives it a different use, and no spellings: the driver builds them below. A
  // held answer from before carries no phrase on the batch and a use and spellings on every name, and keeps them, so a
  // replayed run frames as it ran. Any other call is asked for the order's phrase, never for spellings, and a null use on
  // a name is no use.
  //
  // SAVED IS SAID BY THE CALLER, NEVER BY THE PAYLOAD (design, 2026-11-24). Only a replay handing back an answer this
  // recorder already accepted passes `saved`; the tool the model calls never does. So a fresh call shaped like an old
  // answer is still a fresh call, and cannot skip the use phrase or the groups by looking like one.
  const marks = Array.isArray(params?.marks) ? params.marks : null;
  const built = !(saved && heldTerms(params?.batch, marks));
  // With no marks there is no telling a held answer from a call, so the phrase is not asked for (ruling 592's skip).
  if (built && marks?.length && batchUseKindDefect(params?.batch?.useKind))
    defects.push(`knockoutframe_use_kind: ${batchUseKindDefect(params?.batch?.useKind)}`);
  if (!marks || !marks.length) {
    defects.push("knockoutframe_marks_missing: marks[] is required and cannot be empty — a plan carries one row per instructed mark");
  } else {
    for (const m of marks) {
      const name = str(m?.name);
      if (!name) {
        defects.push("knockoutframe_mark_unnamed: every plan mark carries its name verbatim from the instructed scope");
        continue;
      }
      if (!str(m?.classesPlain))
        defects.push(`knockoutframe_classes_plain:${name} — classesPlain is required: the plain-language class line`);
      if (!str(m?.contextFraming))
        defects.push(`knockoutframe_context_framing:${name} — contextFraming is required, and the rating hangs off it: the assess stage is told to rate WITH this field, per mark`);
      const useKindRefused = built && m?.useKind == null ? null : useKindDefect(name, m?.useKind);
      if (useKindRefused) defects.push(`knockoutframe_use_kind:${name} — ${useKindRefused}`);
      // Per name (ruling 570). A call that sends the batch list instead is the old shape and keeps working.
      if (m?.places !== undefined || params?.batch?.places === undefined) {
        const markPlacesRefused = placesDefect(name, m?.places);
        if (markPlacesRefused) defects.push(`knockoutframe_places:${name} — ${markPlacesRefused}`);
      }
      const spellingsRefused = built ? null : spellingsDefect(name, m?.spellings);
      if (spellingsRefused) defects.push(`knockoutframe_spellings:${name} — ${spellingsRefused}`);
      const alternativesRefused = alternativesDefect(name, m?.alternatives);
      if (alternativesRefused) defects.push(`knockoutframe_alternatives:${name} — ${alternativesRefused}`);
      // THE NAME'S MEANING IN THE ORDER'S LANGUAGES (scope-languages.mjs): a quick screen, its questions run inside
      // this name's own web search. Checked against the list the driver froze at intake, and only on a fresh call:
      // a saved answer, or a run that froze no list, frames as it ran.
      const meaningRefused = meaningChecksDefect(name, m?.meaningChecks, saved ? null : meaningLanguages);
      if (meaningRefused) defects.push(meaningRefused);
      for (const ck of ["classes", "beltAndBraces"]) {
        if (m?.[ck] != null && !isClassArray(m[ck]))
          defects.push(`knockoutframe_classes:${name}.${ck} must be Nice-class integers 1–45 — these interpolate into report and email HTML, so a free string is both a contract break and an injection surface`);
      }
    }

    // DUPLICATED FROM THE VALIDATOR ON PURPOSE — see the header. Two marks that differ only in spacing,
    // punctuation or case share one research key, so one is never swept and is then assessed against the
    // other's evidence. Refused at the call, where the seat can still reword one.
    const collisions = kebabCollisions(marks.map((m) => String(m?.name ?? "")));
    if (collisions.length)
      defects.push(`knockoutframe_key_collision: marks ${collisions.map(([a, b]) => `"${a}"/"${b}"`).join(", ")} collide to the same research key — a batch cannot carry two marks that differ only in spacing, punctuation or case, because they would share ONE research payload and one of them would be rated on the other's evidence. Reword or drop one`);

    // A FRESH PLAN STATES EVERY NAME'S GROUP (design, 2026-11-24). A saved answer that left them out is rated one name at a
    // time, as it was when it ran; groups it does carry are still checked.
    if (!saved && familiesMissingDefect(params?.batch?.families)) {
      defects.push(`knockoutframe_families: ${familiesMissingDefect(params?.batch?.families)}`);
    } else if (params?.batch?.families != null && marks.every((m) => str(m?.name))) {   // an unnamed mark is reported once, above
      const familiesRefused = familiesDefect(marks, params.batch.families);
      if (familiesRefused) defects.push(`knockoutframe_families: ${familiesRefused}`);
    }

    const order = params?.batch?.executionOrder;
    if (order != null) {
      if (!Array.isArray(order)) {
        defects.push("knockoutframe_order_shape: batch.executionOrder must be an array of mark names when present");
      } else {
        const names = new Set(marks.map((m) => String(m?.name ?? "").trim().toLowerCase()));
        for (const n of order) {
          if (!names.has(String(n ?? "").trim().toLowerCase()))
            defects.push(`knockoutframe_order_unknown: executionOrder names "${n}", which is not a mark in this plan`);
        }
      }
    }
  }

  if (defects.length === 1) return { ok: false, reason: defects[0] };
  if (defects.length) return { ok: false, reason: frameRefusal(defects) };

  // The plan carries the spellings the driver built, over any the call sent, so every reader of the plan reads the forms searched.
  const planned = built ? marks.map((m) => ({ ...m, spellings: marketSpellings(m.name, m.alternatives) })) : marks;
  return { ok: true, model: { schema: SCHEMA_VERSION, batch: params.batch, marks: planned, scope_note: scopeNote } };
}

/**
 * One name's meaning checks against the frozen language list: the refusal, or null. Each check is one short web
 * query with the languages (or, for a market the table has no row for, the markets) it answers for; one may answer
 * for several, and every listed language needs one. With no list, a check is still held to its shape. PURE.
 */
export function meaningChecksDefect(name, checks, plan) {
  const rows = Array.isArray(checks) ? checks : [];
  if (checks != null && !Array.isArray(checks)) return `knockoutframe_meaning_checks:${name} — meaningChecks must be a list of {languages, query, markets (optional)}`;
  const bad = rows.filter((c) => {
    const q = str(c?.query);
    const langs = Array.isArray(c?.languages) ? c.languages.map(str).filter(Boolean) : [];
    const mkts = Array.isArray(c?.markets) ? c.markets.map(str).filter(Boolean) : [];
    return !q || q.length > MEANING_ANGLE_MAX_CHARS || !/[\p{L}\p{N}]/u.test(q) || !(langs.length || mkts.length);
  });
  if (bad.length) return `knockoutframe_meaning_checks:${name} — ${bad.length} meaning ${bad.length === 1 ? "check is" : "checks are"} not one short web query with its languages: each carries a query of at most ${MEANING_ANGLE_MAX_CHARS} characters with a word in it, and at least one language or market`;
  const gaps = languageCoverageGaps(plan, rows);
  if (!gaps.length) return null;
  const named = gaps.map((g) => g.language);
  return `knockoutframe_meaning_checks_missing:${name} — no meaning check for ${named.join(", ")}. Every language the dispatch lists needs one, and one query may answer for several.`;
}

/**
 * The request in the words the intake is given it: the forwarded request, else the brief, then the goods and the
 * requester's instructions, each with one space between its words. Empty where the run holds none of them.
 */
export function requestText(runDir) {
  const p = runPaths(String(runDir ?? ""));
  const read = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
  const order = readAcceptedOrder(runDir) ?? {};
  return [read(p.inboundRequest) || read(p.confirmationBrief), order.goods, order.upfrontInstructions].map(spaced).filter(Boolean).join("\n");
}

/**
 * THE USE PHRASE IS COPIED FROM THE REQUEST, and checked by plain containment, no pattern (owner, 2026-11-24): the order's
 * phrase, and a name's own, each a run of the request's own words. A run with no request on file has nothing to copy
 * from, and its phrase stands as sent. A held answer from before names no phrase on the batch and is not checked. PURE.
 */
export function useNotInRequest(plan, text) {
  if (!text || plan?.batch?.useKind == null) return [];
  const missing = (phrase) => phrase != null && !text.includes(spaced(phrase));
  const sentence = (phrase) => `"${phrase}" is not in the request. Copy one to three words exactly as the request writes them (task 2c)`;
  return [
    ...(missing(plan.batch.useKind) ? [`knockoutframe_use_kind: batch.useKind ${sentence(plan.batch.useKind)}`] : []),
    ...(plan.marks ?? []).filter((m) => missing(m?.useKind)).map((m) => `knockoutframe_use_kind:${m.name} — useKind ${sentence(m.useKind)}`),
  ];
}

/**
 * Several defects as one refusal (ruling 592). PURE.
 *
 * The per-defect sentences are the ones a single-defect refusal has always carried, verbatim and in the
 * order they are checked. What is added is the count, and the one thing a seat needs to know that a list
 * does not say: fixing one of them is another refusal. The repair-turn sentence is the tool description's
 * own, so the call document and the refusal cannot disagree about what a repair may send.
 */
function frameRefusal(defects) {
  return `knockoutframe_refused: ${defects.length} defects in this call, every one of them below. `
    + `Fix them all in the next call — correcting one leaves the rest, and the driver refuses again. ${FRAME_REPAIR_RULE}`
    + `\n${defects.map((d, i) => `${i + 1}. ${d}`).join("\n")}`;
}

/**
 * Record one `record_knockout_frame` call. The order of the five steps is the contract:
 *
 *   1. CAPTURE the payload as received, before any judgment — the evidence survives a refusal.
 *   2. REFUSE undeclared keys by path.
 *   3. MERGE into what is already stored, per the rules above.
 *   4. VALIDATE the MERGED result, never the patch alone: a second call is legal precisely because the
 *      stored value stands, so judging the patch in isolation would refuse a correct correction.
 *   5. WRITE only after 4 passes, so a refused call never becomes the base a later repair builds on.
 *
 * BOTH FILES ARE WRITTEN OR NEITHER IS. The plan is written first and the note second, and a failure of
 * either leaves `write_failed` on the verdict rather than a partial success: a run holding a plan with no
 * note is the pre-conversion state this transport exists to end, and it must not be reachable through a
 * half-completed write.
 *
 * `saved` is the replay's alone: an answer this recorder accepted on an earlier run, handed back (see acceptKnockoutFrame).
 */
export function recordKnockoutFrame(runDir, received, { now = () => new Date().toISOString(), saved = false } = {}) {
  const dir = String(runDir ?? "");
  const paths = knockoutFrameCallPaths(dir);
  // — ONE FILE PER CALL, refusals included. This wrote a single fixed
  // `call-001.json`, so a call refused and then re-sent kept only the survivor. Sequence 1 still
  // resolves to `call-001.json`, so every consumer reading that name is unmoved. Best-effort
  // throughout, as the capture always was — a lost forensic record never fails a run.
  const nameFor = (seq) => join(paths.dir, `call-${String(seq).padStart(3, "0")}.json`);
  const cap = captureCall({ nameFor, params: received, now });
  const captureFailed = cap.failed;
  const closeCapture = (v) => { stampVerdict(cap.path, v); return cap.path; };

  const journal = (reason) => {
    // THE REFUSAL JOURNAL, which knockout-assess does not have and which is filed as a gap on the tracker.
    // Built in here because this transport is new: a missing artifact can mean the seat never called the
    // tool, or that every call was refused BY NAME, and those are different findings that gateway's judge
    // distinguishes only by reading a journal. Best-effort — a journal write that fails must never turn a
    // refusal into a crash, because the refusal is the answer the seat needs.
    try { writeFileSync(paths.refusals, JSON.stringify({ at: now(), reason }) + "\n", { flag: "a" }); }
    catch { /* the refusal still stands and is still returned */ }
  };

  const undeclared = refuseUndeclared(received);
  if (undeclared) {
    journal(undeclared);
    return { written: null, refused: undeclared, captured: closeCapture({ ok: false, refused: undeclared }), capture_failed: captureFailed };
  }

  const call = mergeKnockoutFrameCall(lastAcceptedFrame(dir), received);
  const meaningLanguages = readMeaningLanguagePlan(runPaths(dir).meaningLanguages);
  const verdict = acceptKnockoutFrame(call, { saved, meaningLanguages });
  // A market the table has no row for and the frame named no language for stays an open coverage gap, per name.
  if (verdict.ok && meaningLanguages && !saved) {
    const open = (verdict.model.marks ?? []).map((m) => ({ name: m.name, markets: openMarkets(meaningLanguages, m.meaningChecks) })).filter((r) => r.markets.length);
    if (open.length) try { runLog(dir, { event: "meaning-language-gap", lane: "knockout", names: open }); } catch { /* the plan is written either way */ }
  }
  const notInRequest = verdict.ok ? useNotInRequest(verdict.model, requestText(dir)) : [];
  if (notInRequest.length) verdict.ok = false, verdict.reason = notInRequest.length === 1 ? notInRequest[0] : frameRefusal(notInRequest);
  if (!verdict.ok) {
    journal(verdict.reason);
    return { written: null, refused: verdict.reason, captured: closeCapture({ ok: false, refused: verdict.reason }), capture_failed: captureFailed };
  }

  const files = knockoutFrameFiles(dir);
  try {
    // The plan carries no `scope_note`: the note is a separate artifact, and a copy of it inside the plan
    // would be a second spelling of one string for anything that later read both.
    const { scope_note: note, ...plan } = verdict.model;
    writeFileSync(files.plan, JSON.stringify(plan, null, 2) + "\n");
    // VERBATIM. Not `${note}\n`, not a heading, not a composed product line — see the header.
    writeFileSync(files.frame, note);
    writeFileSync(paths.accepted, acceptedEnvelope(call, now()));
  } catch (e) {
    return { written: null, refused: null, write_failed: String(e?.message ?? e).slice(0, 200),
      captured: closeCapture({ ok: false, write_failed: true }), capture_failed: captureFailed };
  }

  return {
    written: files.plan,
    also_written: files.frame,
    refused: null,
    marks: verdict.model.marks.length,
    captured: closeCapture({ ok: true }),
    capture_failed: captureFailed,
  };
}

/** The refusals journalled for this run, newest last. The accessor a TOOL_WRITTEN_ARTIFACTS row carries. */
export function frameRefusalsFor(runDir) {
  try {
    return readFileSync(knockoutFrameCallPaths(String(runDir ?? "")).refusals, "utf8")
      .split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { reason: l }; } });
  } catch { return []; }
}

/** Was this run's frame written through the typed transport? The ruled discriminator. */
export function knockoutFrameWasRecorded(runDir) {
  try { readFileSync(knockoutFrameCallPaths(String(runDir ?? "")).payload, "utf8"); return true; }
  catch { return false; }
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// matter-frame-record.mjs — the recording transport for the matter frame.
//
// Conversion 2 of the six the sanctioned-equivalents design rules, after blind-frame, skeptic
// and frame-diff. It is the hardest of the eight, and NOT because of the writer.
//
// ── WHY THIS ONE IS DIFFERENT: THE ARTIFACT HAS TWENTY READERS ──────────────────────────────────────
//
// `matter-context.md` is not a leaf. SIX consumers parse it —
//
//   channelsFromMatterContext / channelsDiagnosis  the `Search channels:` line
//   meaningAnglesFromMatterContext                 the `Meaning angles:` line (MEANING_ANGLES_RE)
//   parseIntakeAsks                                the `### Intake asks` section
//   validators.matterContext                       every instructed-scope value, whitespace-collapsed
//   anchor-reader                                  `- **Key:** value` request bullets
//   findSeedNeutralityViolations (S2)              the whole text
//
// — and TWELVE downstream dispatches hand a seat its PATH to read as prose. So the driver's render is
// not a private serialization: it is the input to everything downstream of the frame. Every line shape
// below exists because a named parser reads it, and the test file asserts the render against those
// parsers rather than against a copy of these regexes.
//
// ── WHAT THE CONVERSION ACTUALLY BUYS ───────────────────────────────────────────────────────────────
//
// `contract-e3-backlog.mjs` carries FIVE matter-frame rows, each a DICTATED LINE SHAPE with a parser
// that re-reads it, each stamped "NOTHING ON THE PLAN REMOVES THIS". This removes four of them:
// the machine lines stop being a shape a model has to hit and become typed values the driver renders.
// The prose body stays the seat's — it is judgment, and the contract says so.
//
// The fifth row is the `Scope jurisdictions:` claim in the skill doc, which the E3 audit already calls
// the weakest class it found: a dictated shape with no parser AND no dictator. The stage message never
// asked for it and nothing read it. It is not "converted" here — it is deleted, which is the only
// honest treatment of a shape nobody was writing and nobody was reading.
//
// ── THE DRIVER STAMPS WHAT THE DRIVER ALREADY HOLDS ─────────────────────────────────────────────────
//
// `## Instructed scope` was the frame's largest retyping duty: quote the marks, classes, territories and
// goods VERBATIM from a file the driver wrote at intake, so that `validators.matterContext` could
// string-compare the retyping back against that same file. The driver held every value the whole time.
// It is stamped now, from `_driver/instructed-scope.json`, and `frame_scope_missing` cannot arise from a
// recorded frame because there is no retyping left to drift. What that does to the token is stated at
// the validator, not here — a guard that cannot fail must be deleted or repointed, never left green.
import { readFileSync, writeFileSync } from "node:fs";
import { captureCall, stampVerdict } from "./call-capture.mjs";
import { join } from "node:path";
import { refuseUndeclared as refuseUndeclaredShared, keepIfAbsent, lastAccepted, acceptedEnvelope } from "./preserve-merge.mjs";
import { paths, readJson } from "./run-record.mjs";
import { slotsFilledFrom, slotText, contradictedStatedFacts } from "./stated-facts.mjs";
import { runLog } from "./log.mjs";
import { languageCoverageGaps, openMarkets, MEANING_ASKS } from "./scope-languages.mjs";
import { queryKey } from "./connotation-search.mjs";

export const MATTER_CONTEXT_FILE = "matter-context.md";
const SCHEMA_VERSION = 1;

/** Where the call's evidence lives — the driver's own record of what the seat handed it. */
export function matterFrameCallPaths(runDir) {
  const dir = paths(runDir).matterFrameCalls;
  return { dir, payload: join(dir, "call-001.json"), accepted: join(dir, "accepted.json") };
}

/** The owners an intake ask may name. The dictated vocabulary, unchanged — parseIntakeAsks reads it. */
export const INTAKE_ASK_OWNERS = Object.freeze(["common-law", "register", "synthesis"]);

/**
 * `Scope basis:` values — THE SKILL DOC'S VOCABULARY, not a new one.
 *
 * `instructed | worldwide | inferred`, exactly as `skills/matter-frame/SKILL.md` has dictated them, and
 * the reason for copying rather than choosing is that `scope_basis: "worldwide"` is a live value
 * elsewhere in the driver: `register-plan.mjs` stamps it and `scope-facts.mjs` reads it to decide the
 * "registers: worldwide" tail on the coverage line. A transport that offered a tidier two-value enum
 * would have made the doctrine's middle value unsendable and quietly changed what a frame can say.
 */
export const SCOPE_BASES = Object.freeze(["instructed", "worldwide", "inferred"]);

const str = (v) => String(v ?? "").trim();
const list = (v) => (Array.isArray(v) ? v : []).map(str).filter(Boolean);
// One meaning question is one short web query, run as written. The reader keeps every one the tool
// accepts, so the limit is enforced here, where the frame can rewrite the question.
export const MEANING_ANGLE_MAX_CHARS = 90;

/**
 * The instructed-scope section, STAMPED from the driver's own record rather than retyped by the seat.
 *
 * Shape note: the values are rendered one per labelled line so that `validators.matterContext`'s
 * whitespace-collapsed substring hunt finds each of them, and so a human reading the frame sees the
 * request as given. `none given` is the dictated form for an absent field and is kept verbatim — a
 * reader of an archived frame should not have to tell a new render from an old one to know what it means.
 *
 * PURE.
 */
export function renderInstructedScope(scope, slots = null) {
  const out = ["## Instructed scope", ""];
  const row = (label, v) => {
    const vals = Array.isArray(v) ? list(v) : (str(v) ? [str(v)] : []);
    out.push(`- **${label}:** ${vals.length ? vals.join(", ") : "none given"}`);
  };
  row("Mark(s)", scope?.marks);
  row("Classes", scope?.classes);
  row("Instructed territories", scope?.jurisdictions);
  // An order that names no goods of its own is given the ones its request states, each with where it was found
  // (stated-facts.mjs). An order that names its goods renders exactly as it always did.
  if (!str(scope?.goods) && slots?.goods) out.push(`- **Goods/services:** ${slotText(slots.goods)}`);
  else row("Goods/services", scope?.goods);
  if (slots?.use) out.push(`- **Use:** ${slotText(slots.use)}`);
  if (slots?.channels) out.push(`- **Sales channels:** ${slotText(slots.channels)}`);
  out.push("", "Stamped by the driver from `_driver/instructed-scope.json`, the record written at intake "
    + "before any model ran. It is not retyped by the frame, so it cannot drift from the request.", "");
  return out;
}

/** Every question the `Meaning angles:` line carries: the frame's own angles, then its language questions, once each. PURE. */
export function meaningLineQueries(model) {
  const own = model?.meaning_angles_none ? [] : (model?.meaning_angles ?? []);
  const seen = new Set(), out = [];
  for (const q of [...own, ...(model?.language_angles ?? []).map((a) => a.query)]) {
    const k = queryKey(q);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(q);
  }
  return out;
}

/**
 * The frame, rendered from typed values.
 *
 * EVERY MACHINE LINE HERE HAS A NAMED PARSER, and the shapes are theirs, not ours:
 *   `Search channels: a.com, b.com`     channelsDiagnosis  /search channels?\s*[:\-—]\s*([^\n]+)/i
 *   `Meaning angles: q1; q2`            MEANING_ANGLES_RE  — LINE-ANCHORED, so it must start its line
 *   `### Intake asks` + `- ask: "…" | owner: …`            parseIntakeAsks's section + row regexes
 *
 * The prose body rides verbatim, between the stamped scope and the machine lines. It is the seat's
 * judgment and the driver does not touch it — reflowing a body that S2 scans for seed neutrality and
 * that twelve downstream seats read would be the driver editing legal reasoning to fit a renderer.
 *
 * PURE.
 */
export function renderMatterFrame(model) {
  const out = [`# Matter frame`, ""];
  out.push(...renderInstructedScope(model.instructed_scope, model.stated_slots ?? null));

  out.push("## The matter", "", model.prose_body, "");

  // ── The machine lines. Each on its own line, in the shape its parser anchors on. ──
  out.push("## Scope and search surface", "");
  out.push(`- **Scope basis:** ${model.scope_basis}`);
  if (model.scope_jurisdictions.length)
    out.push(`- **Scope jurisdictions:** ${model.scope_jurisdictions.join(", ")}`);
  if (model.excluded_jurisdictions.length)
    out.push(`- **Excluded jurisdictions:** ${model.excluded_jurisdictions.join(", ")}`);
  // CLASSES THE FRAME ADDED, WITH THE REASON IT ADDED THEM. Rendered as its own rows rather than folded
  // into the instructed scope above, because the two are different claims: that section is what the
  // client asked for, quoted from the driver's intake record, and these are what the frame concluded is
  // necessary as well. A reader who cannot tell those apart cannot tell an instruction from a judgement.
  //
  // NOTHING RENDERS WHEN THERE ARE NONE — no heading, no "none" line. An asserted zero is right where a
  // seat might have skipped the question (meaning angles below), and wrong here: the frame is not asked
  // to find extra classes, so finding none is the ordinary case and not an answer worth a row.
  for (const c of (model.identified_classes ?? []))
    out.push(`- **Class ${c.class} — identified by the frame:** ${c.reason}`);
  // THE FORMS THE CLIENT RATIFIED, when there is more than one. One form is the ordinary case and
  // renders nothing: a row saying the name is itself tells a reader nothing they did not have from the
  // heading. Two or more is a fact about what was bought, and it is what the per-form read downstream
  // is owed against — so the frame states it where a reader can see it rather than only in a field.
  if ((model.ratified_forms ?? []).length > 1)
    out.push(`- **Ratified forms:** ${model.ratified_forms.join(", ")}`);
  // THE EXCLUSION IS EVIDENCED ON THE DOCUMENT A READER SEES, and it is stated as a PROPOSAL because
  // that is what it is at this point in the run. A reader meeting "excluded" here would believe the
  // search was narrowed on the frame's authority; the driver's verification has not run yet, and if it
  // cannot confirm the client's ownership the element is searched in full and this line is the only
  // place the question was ever raised.
  if (model.house_element_candidate)
    out.push(`- **Client's own element, proposed for exclusion:** ${model.house_element_candidate.element}`
      + ` — the analysis would be limited to ${model.house_element_candidate.remainder}.`
      + ` Basis: ${model.house_element_candidate.owner_basis}.`
      + " Excluded only if the driver confirms the client's own registrations on the register; otherwise searched in full.");
  out.push("");

  // `Search channels:` — domains only; the grid site-restricts to them and the general web is always
  // added by the driver. An empty list renders the line with nothing after it ON PURPOSE: channelsDiagnosis
  // calls that `all-rejected`, which is "the seat answered and nothing survived", and it is a different
  // fact from `no-line`. Omitting the line would report the seat never answered.
  out.push(`Search channels: ${model.search_channels.join(", ")}`, "");

  // `Meaning angles:` — semicolon-separated, or the literal `none` a coined mark asserts. The assertion is
  // a FIELD (`meaning_angles_none`), never an inference from an empty array: "the mark has no semantic
  // field to probe" and "the seat did not answer" are different facts, and CHANNEL_STATES in
  // scope-ledger.mjs is this codebase having already learned that lesson once.
  //
  // The questions in the order's languages (`language_angles`) ride the same line, after the frame's own and
  // deduplicated on the sweep's own key, so the sweep runs and receipts them exactly as it runs every angle.
  // A coined mark asserts none for its own angles and still carries them; the line reads `none` only when
  // there is no question of either kind.
  const angles = meaningLineQueries(model);
  out.push(`Meaning angles: ${angles.length ? angles.join("; ") : "none"}`, "");

  // `### Intake asks` — LAST, because parseIntakeAsks reads to the next heading or EOF.
  out.push("### Intake asks", "");
  if (!model.intake_asks.length) out.push("- none stated");
  else for (const a of model.intake_asks) out.push(`- ask: "${a.ask}" | owner: ${a.owner}`);
  out.push("");
  return out.join("\n");
}

/**
 * Assemble and validate the model from typed params.
 *
 * `instructedScope` is the DRIVER'S, read from the run's own intake record — never a parameter the seat
 * can send. Returns `{ok: true, model, content}` or `{ok: false, reason}` with a token-first reason in
 * the shape the corrective ladder already consumes. PURE.
 */
/** The shape this tool declares, at every depth — what the ACCEPTOR enforces. */
const DECLARED = Object.freeze({
  "": ["prose_body", "scope_basis", "scope_jurisdictions", "excluded_jurisdictions", "search_channels", "confusable_forms", "set_aside", "meaning_angles", "meaning_angles_none", "language_angles", "intake_asks", "identified_classes", "ratified_forms", "house_element_candidate"],
  intake_asks: ["ask", "owner"],
  set_aside: ["store", "form", "reason"],
  identified_classes: ["class", "reason"],
  house_element_candidate: ["element", "remainder", "owner_basis"],
  language_angles: ["languages", "ask", "query", "markets"],
});

/** Refuse an undeclared key by path, at depth. Shared walk; the table above is what is this tool's. */
export const refuseUndeclared = (params) => refuseUndeclaredShared(params, DECLARED, "matterframe");

/**
 * The Nice classes the frame judged necessary beyond the instructed ones, as strings. IMPURE (reads
 * the run's own accepted call).
 *
 * THE PLAN COMPILE DOES NOT READ THIS. It takes `frameIdentifiedClassRows` below, where each added
 * class keeps its reason and costs one identical-mark question rather than riding every entry (decision
 * 18). What reads it is `withFrameClasses`, the union with the instructed classes.
 *
 * EMPTY IS THE ORDINARY ANSWER and must stay cheap: no frame yet, a legacy or replayed run whose
 * accepted call predates the field, a frame that identified nothing — all of them return `[]`, the
 * union is a no-op, and the check looks in the instructed classes alone.
 */
export function frameIdentifiedClasses(runDir) {
  const rows = lastAcceptedMatterFrame(runDir)?.identified_classes;
  return (Array.isArray(rows) ? rows : []).map((r) => String(r?.class ?? "").trim()).filter(Boolean);
}

/**
 * The classes this run's field is read in: the instructed ones, then the ones the frame added for the
 * client's own goods. IMPURE, like its sibling. Two readers, one answer: the house-element check, where
 * the client's own filings are best looked for across the widest class set, and the band shape, where a
 * live identical mark in a class the frame added is a floor like one in an instructed class (decision 18).
 * A frame that added nothing leaves the instructed list as it was.
 */
export function withFrameClasses(classes, runDir) {
  return [...new Set([...(Array.isArray(classes) ? classes : []).map(String), ...frameIdentifiedClasses(runDir)])];
}

/**
 * The same rows WITH THEIR REASONS, for the register plan (decision 18). IMPURE, like its sibling.
 *
 * The reason is why the class is here and it is half the row: the bound on this widening is that a
 * class is added only for goods the CLIENT'S OWN business plainly reaches, and a class carrying no
 * stated reason cannot be checked against that by anyone. The plan compiler drops such a row rather
 * than searching it, so the reason is load-bearing and not documentation.
 *
 * Kept beside `frameIdentifiedClasses` rather than replacing it: the other caller verifies a proposed
 * house element against an owner-scoped lookup, where the widest class set is the right one to look in
 * and a reason would mean nothing.
 */
export function frameIdentifiedClassRows(runDir) {
  const rows = lastAcceptedMatterFrame(runDir)?.identified_classes;
  return (Array.isArray(rows) ? rows : [])
    .map((r) => ({ class: String(r?.class ?? "").trim(), reason: String(r?.reason ?? "").trim() }))
    .filter((r) => r.class);
}

/**
 * The forms of the name this run's client ratified, as strings. IMPURE (reads the run's own accepted
 * call). Empty or one form is the ordinary answer.
 *
 * WHAT READS IT IS A FLOOR, NOT A FEATURE. `validators.narrative` uses this to decide whether the
 * narrative owes a per-form read, and it owes one only when the frame froze MORE THAN ONE. A run with
 * no frame, a replayed or archived run whose accepted call predates the field, and every ordinary
 * single-form run all return a list the floor ignores — so none of them changes behaviour and every one
 * of them re-verifies byte-identically.
 *
 * THE TRIM IS NOT COSMETIC. A form is compared against the narrative's own text downstream, so a
 * trailing space here would be a form the narrative can never be found to have named.
 */
export function frameRatifiedForms(runDir) {
  const rows = lastAcceptedMatterFrame(runDir)?.ratified_forms;
  return (Array.isArray(rows) ? rows : []).map((r) => String(r ?? "").trim()).filter(Boolean);
}

/**
 * The house element this run's frame PROPOSED, or null. IMPURE (reads the run's own accepted call).
 *
 * A PROPOSAL, AND THE CALLER MUST TREAT IT AS ONE. Nothing here has been checked against the register:
 * the frame runs before the plan, holds no band tool, and is reporting how it reads the matter. The
 * caller verifies ownership by owner-scoped lookup and writes its own receipt; the plan excludes on
 * that receipt. A caller that excluded on this return would be dropping an element from the search on a
 * model's say-so, which is the one direction that reaches a client as a clean answer over unswept
 * ground rather than as a visible failure.
 *
 * Null on every archived and replayed run whose accepted call predates the field, so none of them moves.
 */
export function frameHouseElementCandidate(runDir) {
  const h = lastAcceptedMatterFrame(runDir)?.house_element_candidate;
  const element = String(h?.element ?? "").trim();
  const remainder = String(h?.remainder ?? "").trim();
  if (!element || !remainder) return null;
  return { element, remainder, owner_basis: String(h?.owner_basis ?? "").trim() };
}

/** The last ACCEPTED call for this run, or null. */
export function lastAcceptedMatterFrame(runDir) {
  return lastAccepted(matterFrameCallPaths(String(runDir ?? "")).accepted, readFileSync);
}

/**
 * Merge a call onto the stored one. PURE. EVERY KEY DECIDED HERE, BEFORE IT IS WRITTEN.
 *
 * This transport wrote its artifact from the received call ALONE, so a repair rung that asked the seat
 * to correct part of it — and a seat that sent only the corrected part — silently deleted the rest.
 * Preserving rather than requiring, because nothing here can tell a first call from a repair and a
 * product refusal is never a pass. See preserve-merge.mjs for the class.
 */
export function mergeMatterFrameCall(stored, received) {
  const base = stored ?? {};
  return {
    prose_body: received?.prose_body,
    scope_basis: received?.scope_basis,
    search_channels: received?.search_channels,
    meaning_angles: received?.meaning_angles,
    intake_asks: received?.intake_asks,
    // KEEP-IF-ABSENT. These two are the matter's TERRITORIAL SCOPE — which jurisdictions the search
    // covers and which are deliberately out. A partial that drops them produces a frame that has
    // quietly stopped saying where the search applies.
    scope_jurisdictions: keepIfAbsent(received?.scope_jurisdictions, base.scope_jurisdictions),
    excluded_jurisdictions: keepIfAbsent(received?.excluded_jurisdictions, base.excluded_jurisdictions),
    meaning_angles_none: keepIfAbsent(received?.meaning_angles_none, base.meaning_angles_none),
    // KEEP-IF-ABSENT: the meaning check in the order's languages. A repair turn about something else has not
    // withdrawn it, and a frame that lost it would fail the coverage floor on a question nobody re-asked.
    language_angles: keepIfAbsent(received?.language_angles, base.language_angles),
    // KEEP-IF-ABSENT, for the same reason as the two above and one more. These are classes the frame
    // judged necessary beyond the instructed ones, and the plan compile unions them into every variant
    // axis — so a partial call that dropped them would not merely make the frame quieter, it would
    // NARROW THE SEARCH on the next compile, silently and in the direction that misses rights. An
    // omission here is a repair that did not mention them, never a decision to withdraw them.
    identified_classes: keepIfAbsent(received?.identified_classes, base.identified_classes),
    ratified_forms: keepIfAbsent(received?.ratified_forms, base.ratified_forms),
    // KEEP-IF-ABSENT: the web grid the frame decided. A repair turn that did not mention it has not
    // withdrawn it, and losing it would put the grid back to every spelling on every store.
    confusable_forms: keepIfAbsent(received?.confusable_forms, base.confusable_forms),
    set_aside: keepIfAbsent(received?.set_aside, base.set_aside),
    // KEEP-IF-ABSENT, and the direction of its failure is the OPPOSITE of the two above — which is
    // worth saying, because the reasoning that protects them does not transfer and a reader who assumed
    // it did would mis-rank this key. Dropping the identified classes NARROWS the next compile, towards
    // missing rights. Dropping this one WIDENS it: the house element goes back to being searched as a
    // conflict axis, which is the band this field exists to shrink, so a partial call that lost it costs
    // a slower run and the report's one sentence explaining what was excluded and why — never coverage.
    // It is kept because a repair turn that did not mention the element is not a withdrawal of it, which
    // is the same rule, reached by a different road.
    house_element_candidate: keepIfAbsent(received?.house_element_candidate, base.house_element_candidate),
  };
}

export function acceptMatterFrame(params, { instructedScope = null, statedFacts = null, meaningLanguages = null } = {}) {
  const prose_body = str(params?.prose_body);
  // The floors the old validator applied to the whole hand-written file now apply to the field that
  // actually carries the judgment. Same numbers, aimed at the thing they were always about.
  if (!prose_body) return { ok: false, reason: "matterframe_prose_missing: the frame's body is the commercial read of the matter — client, sector, product, customer base, channels of trade, off-field sectors, watchlist-owner seeds" };
  if (prose_body.length < 200) return { ok: false, reason: `matterframe_prose_too_short: ${prose_body.length} characters; the body must carry the whole commercial read, not a summary line` };

  const scope_basis = str(params?.scope_basis).toLowerCase();
  if (!SCOPE_BASES.includes(scope_basis))
    return { ok: false, reason: `matterframe_scope_basis_invalid:${scope_basis || "<empty>"} (one of: ${SCOPE_BASES.join(", ")})` };

  const meaning_angles = list(params?.meaning_angles);
  const meaning_angles_none = params?.meaning_angles_none === true;
  // BOTH or NEITHER is a defect, and both directions are refused. A seat that asserts `none` AND sends
  // angles has not decided; a seat that sends neither has not answered. The old dictation could express
  // only the second and caught it with `meaning_angles_missing` after the file was written.
  if (meaning_angles_none && meaning_angles.length)
    return { ok: false, reason: `matterframe_meaning_angles_contradictory: ${meaning_angles.length} angle(s) sent beside an asserted none — assert none ONLY for a coined term with no real-word semantic field` };
  if (!meaning_angles_none && !meaning_angles.length)
    return { ok: false, reason: "matterframe_meaning_angles_missing: the per-matter meaning questions, each short and anchored on the mark's own element(s) — they are the whole meaning search, run as written — or meaning_angles_none:true for a coined term with no semantic field to probe" };
  const unusable = meaning_angles.filter((q) => q.length > MEANING_ANGLE_MAX_CHARS || !/[\p{L}\p{N}]/u.test(q));
  if (unusable.length)
    return { ok: false, reason: `matterframe_meaning_angle_unusable: ${unusable.length} angle(s) are not one short web query — each is at most ${MEANING_ANGLE_MAX_CHARS} characters with a word in it, and is run exactly as written; shorten or split it` };

  // ── THE MEANING IN THE ORDER'S LANGUAGES ─────────────────────────────────────────────────────────
  //
  // The driver froze, at intake, the languages the order's markets read and the depth its report type sets
  // (scope-languages.mjs, `_driver/meaning-languages.json`). The frame writes the questions; this floor
  // checks only that every listed language has one for each ask its depth owes, and one question may answer
  // for several languages. A run with no frozen list (minted before it, or a policy with no meaning check)
  // keeps whatever the frame sends and owes nothing, so no archived or resumed frame moves.
  const language_angles = [];
  let unusableLanguage = 0;
  for (const a of (Array.isArray(params?.language_angles) ? params.language_angles : [])) {
    const query = str(a?.query), languages = list(a?.languages), markets = list(a?.markets);
    const ask = str(a?.ask) || "meaning";
    if (!query || query.length > MEANING_ANGLE_MAX_CHARS || !/[\p{L}\p{N}]/u.test(query)
      || !(languages.length || markets.length) || !MEANING_ASKS.includes(ask)) { unusableLanguage++; continue; }
    language_angles.push({ languages, ask, query, ...(markets.length ? { markets } : {}) });
  }
  if (unusableLanguage)
    return { ok: false, reason: `matterframe_language_angle_unusable: ${unusableLanguage} ${unusableLanguage === 1 ? "entry is" : "entries are"} not one short web query with its languages. Each carries a query of at most ${MEANING_ANGLE_MAX_CHARS} characters with a word in it, at least one language or market, and an ask of ${MEANING_ASKS.slice(0, -1).join(", ")} or ${MEANING_ASKS.at(-1)}.` };
  const languageGaps = languageCoverageGaps(meaningLanguages, language_angles);
  if (languageGaps.length) {
    const named = languageGaps.map((g) => `${g.language} (${g.ask})`);
    return { ok: false, reason: `matterframe_language_angles_missing: no language_angles entry for ${named.join(", ")}. Every language the dispatch lists needs an entry for each ask its depth sets, and one query may answer for several languages.` };
  }

  const intake_asks = [];
  for (const a of (Array.isArray(params?.intake_asks) ? params.intake_asks : [])) {
    const ask = str(a?.ask), owner = str(a?.owner).toLowerCase();
    if (!ask) return { ok: false, reason: "matterframe_intake_ask_empty: every ask carries the requester's own words, quoted verbatim" };
    if (!INTAKE_ASK_OWNERS.includes(owner))
      return { ok: false, reason: `matterframe_intake_ask_owner_invalid:${owner || "<empty>"} (one of: ${INTAKE_ASK_OWNERS.join(", ")})` };
    // A quote character inside the ask would close the rendered `- ask: "…"` early and parseIntakeAsks
    // would read a truncated ask. Refused at the boundary rather than escaped silently: the requester's
    // words are evidence, and a transport that rewrites them is not carrying them.
    if (ask.includes('"'))
      return { ok: false, reason: `matterframe_intake_ask_quote: an ask may not contain a double quote — send the requester's words without it (${ask.slice(0, 40)})` };
    intake_asks.push({ ask, owner });
  }

  // ── CLASSES THE FRAME JUDGED NECESSARY BEYOND THE INSTRUCTED ONES ─────────────────────────────────
  //
  // The frame reads the description of use and can conclude that a class nobody instructed is in scope.
  // It has always said so in its prose. Nothing could act on that: the plan compile takes its classes
  // from the driver's intake record, so the identified ones reached the sweep only if a model proposed
  // them as supplemental work, where they competed for capped slots with model-minted extras — a cap
  // deciding coverage the frame had already judged necessary.
  //
  // TYPED RATHER THAN PARSED OUT OF THE PROSE, and that is the whole reason this field exists. Deriving
  // classes from judgment prose is ruled against with measurement: 19 of 21 runs carry the same class
  // number in both an applied and a dropped row, and deriving there dropped the PRIMARY class. A field
  // the frame fills in deliberately is a decision; a number scraped out of a sentence is a guess.
  //
  // A REASON PER CLASS IS REQUIRED, not decorative. This widens a client's search, and the next reader
  // asking why class 9 was swept needs the frame's own sentence rather than an inference from a number.
  // ABSENT OR EMPTY CHANGES NOTHING — the compile unions an empty list and the plan is what it was.
  const identified_classes = [];
  for (const c of (Array.isArray(params?.identified_classes) ? params.identified_classes : [])) {
    const raw = str(c?.class), reason = str(c?.reason);
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 45)
      return { ok: false, reason: `matterframe_identified_class_invalid:${raw || "<empty>"} — a Nice class is a whole number 1-45` };
    if (!reason)
      return { ok: false, reason: `matterframe_identified_class_reason_missing:${n} — every class the frame adds carries a one-line reason, because it widens what the client is charged to search` };
    if (identified_classes.some((k) => k.class === String(n)))
      return { ok: false, reason: `matterframe_identified_class_duplicate:${n} — one row per class` };
    identified_classes.push({ class: String(n), reason });
  }

  // ── THE RATIFIED FORMS OF THE NAME, TYPED ─────────────────────────────────────────────────────────
  //
  // A client ratifies two forms of one candidate — the name and a slight twist on it — and both are
  // searched. Until now the second form arrived only in the instruction PROSE, and nothing downstream
  // could tell "two forms of one name" from "one name": `job.marks` with more than one entry means a
  // BATCH, which is a different product. So the synthesis dictation asking for a per-form read had no
  // deterministic floor under it: its arms matched the wording, which reds when the prose moves and
  // cannot red when a model ignores the ask.
  //
  // TYPED RATHER THAN PARSED, for the reason the field above states and measures: a list derived from
  // judgment prose dropped the PRIMARY entry in 19 of 21 runs. A field the frame fills in is a
  // decision; a name scraped out of a sentence is a guess.
  //
  // ABSENT OR ONE FORM IS THE ORDINARY CASE and stays free: the floor that reads this is off unless
  // there is more than one, so every archived run and every single-form run verifies exactly as before.
  const ratified_forms = [];
  for (const f of (Array.isArray(params?.ratified_forms) ? params.ratified_forms : [])) {
    const form = str(f);
    if (!form)
      return { ok: false, reason: "matterframe_ratified_form_empty — a ratified form is the name as the client ratified it, never a blank row" };
    // CASE-INSENSITIVE, because two rows differing only in case are one form written twice and the
    // per-form read below would then be asked for a distinction the client never made.
    if (ratified_forms.some((k) => k.toLowerCase() === form.toLowerCase()))
      return { ok: false, reason: `matterframe_ratified_form_duplicate:${form} — one row per form` };
    ratified_forms.push(form);
  }

  // ── THE CLIENT'S OWN HOUSE ELEMENT — A CANDIDATE, NEVER A DECISION ───────────────────────────────
  //
  // THE DEFECT (production run, 2026-09-16). The mark was the client's own famous house mark followed by
  // a tagline, and the plan treated the house element as a conflict axis: exact, variants, one-letter
  // mutations, transliterations, incumbent checks. Over half the band came from that element. The
  // reviewing lawyer's method for the same matter was three queries — the whole phrase, the shorter
  // phrase, the last word alone — because an element the client already owns outright is not what the
  // analysis is about. The engine planned thirty-six.
  //
  // WHY THE FIELD IS NAMED `candidate`, AND WHY THE NAME IS LOAD-BEARING. This frame CANNOT verify
  // ownership: `BAND_READING_STAGES` is placement-inquiry, register-digest and synthesis, and the band
  // does not exist yet when the frame runs. So everything here is the seat's reading of the matter, and
  // an exclusion taken on a seat's say-so is an unsearched element justified by an assertion — a clean
  // report over ground nobody swept, which is the one failure that reaches a client as a wrong answer
  // rather than as no answer. The driver verifies against the register by owner and writes the receipt;
  // the plan excludes on the RECEIPT and never on this field. Requirement 4 ("when the frame cannot
  // verify, it does not exclude, and says so") is then the write order rather than a branch someone has
  // to remember: no receipt, no exclusion.
  //
  // TYPED RATHER THAN PARSED, for the reason `identified_classes` gives and measures: a list derived
  // from judgment prose dropped the primary entry in 19 of 21 runs.
  let house_element_candidate = null;
  if (params?.house_element_candidate !== undefined && params?.house_element_candidate !== null) {
    const h = params.house_element_candidate;
    const element = str(h?.element), remainder = str(h?.remainder), owner_basis = str(h?.owner_basis);
    if (!element)
      return { ok: false, reason: "matterframe_house_element_empty: name the element of the mark the client already owns, or omit the field entirely — a blank row is not an answer" };
    if (!owner_basis)
      return { ok: false, reason: `matterframe_house_element_basis_missing:${element} — say why you read this as the client's own registered element. It is not taken on your word (the driver verifies it against the register by owner), but the reader of the report is owed the ground, and an unverifiable basis is how a wrong exclusion would be argued for` };
    // ── THE FLOOR, AND IT IS ON THE POPULATION RATHER THAN ON THE RULE ────────────────────────────
    //
    // The catastrophic direction here is naming too MUCH as the house element: mark "ACME WIDGETS",
    // element "ACME WIDGETS", remainder nothing — and the plan becomes three queries that do not exist.
    // Ownership can verify perfectly in that case, so requirement 4 does not catch it and no refusal
    // downstream would either: "queries on the house element: 0" is satisfied by a plan with no queries
    // at all. So the remainder is checked for being something a search can be built on, here, where the
    // claim is made.
    if (!remainder)
      return { ok: false, reason: `matterframe_house_element_no_remainder:${element} — excluding it would leave nothing to search. The remainder is what the analysis is about; if the mark IS the client's own element with nothing distinctive after it, there is no exclusion to make and the field is omitted` };
    if (remainder.toLowerCase() === element.toLowerCase())
      return { ok: false, reason: `matterframe_house_element_remainder_same:${element} — the remainder must be the part of the mark that is NOT the house element` };
    // The whole mark cannot be the house element by another spelling: an element that swallows the
    // remainder leaves the same empty plan, arriving as two fields that merely look different.
    if (element.toLowerCase().includes(remainder.toLowerCase()))
      return { ok: false, reason: `matterframe_house_element_swallows_remainder:${element} — the element you named contains the remainder, so excluding it excludes the whole mark` };
    house_element_candidate = { element, remainder, owner_basis };
  }

  // ── THE WEB GRID THE FRAME DECIDES: its forms, and what it set aside with its reason ──────────────
  //
  // ABSENT IS NOT EMPTY. Absent means the frame did not decide the forms, and the grid keeps every spelling
  // on every store; an empty list is the frame's answer that no form is searched on the stores. Nothing
  // here refuses: a blank form or a set-aside with no reason is not a decision and is left out, because a
  // refusal costs the run a retry and a missing decision already has a safe reading.
  const confusable_forms = Array.isArray(params?.confusable_forms) ? [] : null;
  for (const f of confusable_forms ? params.confusable_forms : []) {
    const form = str(f);
    if (form && !confusable_forms.some((k) => k.toLowerCase() === form.toLowerCase())) confusable_forms.push(form);
  }
  const set_aside = [];
  for (const x of Array.isArray(params?.set_aside) ? params.set_aside : []) {
    const store = str(x?.store), form = str(x?.form), reason = str(x?.reason);
    if (reason && (store || form)) set_aside.push({ ...(store ? { store } : {}), ...(form ? { form } : {}), reason });
  }

  const model = {
    schema_version: SCHEMA_VERSION,
    instructed_scope: instructedScope ?? null,
    ...(slotsFilledFrom(statedFacts) ? { stated_slots: slotsFilledFrom(statedFacts) } : {}),
    prose_body,
    scope_basis,
    scope_jurisdictions: list(params?.scope_jurisdictions),
    excluded_jurisdictions: list(params?.excluded_jurisdictions),
    search_channels: list(params?.search_channels),
    confusable_forms, set_aside,
    meaning_angles, meaning_angles_none,
    ...(language_angles.length ? { language_angles } : {}),
    // A market the table has no row for and the frame named no language for: an open coverage gap, kept on the record.
    ...(openMarkets(meaningLanguages, language_angles).length ? { language_gaps_open: openMarkets(meaningLanguages, language_angles) } : {}),
    intake_asks,
    identified_classes,
    ratified_forms,
    house_element_candidate,
  };
  // A BODY THAT SAYS A STATED FACT WAS NOT GIVEN is accepted as written, and the fact it contradicts is returned with
  // its source for the record to log (stated-facts.mjs). Nothing is retried and nothing in the frame changes.
  const contradicted = contradictedStatedFacts(prose_body, statedFacts);
  return { ok: true, model, content: renderMatterFrame(model), ...(contradicted.length ? { contradicted } : {}) };
}

/** The driver's own intake record — the values the seat used to be asked to retype. IMPURE. */
export function readInstructedScope(runDir) {
  try { return readJson(paths(String(runDir ?? "")).instructedScope); }
  catch { return null; }   // legacy/replay run with no receipt — the section renders `none given`
}

/** The languages and depth the meaning check owes, frozen at intake; null on a run that froze none. IMPURE. */
export function readMeaningLanguages(runDir) {
  try { return readJson(paths(String(runDir ?? "")).meaningLanguages); }
  catch { return null; }
}

/** What the order states, with its sources, as intake recorded it; null when it states none. IMPURE. */
export function readStatedFacts(runDir) {
  try { return readJson(paths(String(runDir ?? "")).statedFacts); }
  catch { return null; }
}

/**
 * Capture what arrived, validate, and write the frame — in that order.
 *
 * The capture happens BEFORE the decision, as in all three sibling transports: it must exist even for a
 * REFUSED call, because its PRESENCE is what proves the typed transport was taken. That is the
 * discriminator every consumer of this conversion keys on — including `validators.matterContext`, which
 * uses it to tell a driver-rendered frame from an archived hand-written one.
 */
export function recordMatterFrame(runDir, received, { now = () => new Date().toISOString() } = {}) {
  const { dir, payload } = matterFrameCallPaths(String(runDir ?? ""));
  // — ONE FILE PER CALL, refusals included. This wrote a single fixed `call-001.json`,
  // so a turn refused and then re-sent kept only the survivor: the file whose header promises "including
  // calls that were refused" held the one call that was not. Sequence 1 still resolves to `call-001.json`,
  // so every consumer reading that name is unmoved. Best-effort throughout, as the capture always was —
  // a lost forensic record never fails a run.
  const nameFor = (seq) => join(dir, `call-${String(seq).padStart(3, "0")}.json`);
  const cap = captureCall({ nameFor, params: received, now });
  const captureFailed = cap.failed;
  const closeCapture = (v) => { stampVerdict(cap.path, v); return cap.path; };

  // ── ORDER IS THE MECHANISM ───────────────────────────────────────────────────
  //   1. CAPTURE what arrived (above), before any decision.
  //   2. REFUSE an undeclared key BY PATH, BEFORE the merge — a misplaced key must never reach the
  //      stored base, or the next repair inherits it.
  //   3. MERGE onto the last accepted call, so an omitted key comes back rather than being deleted.
  //   4. VALIDATE the MERGED call — it is what gets written; validating the received one would gate on
  //      a document nobody ships.
  //   5. WRITE the base only after 4 passes. A refused call must never become the base a later repair
  //      builds on, or one bad turn poisons every turn after it.
  const undeclared = refuseUndeclared(received);
  if (undeclared) {
    return { written: null, refused: undeclared, captured: closeCapture({ ok: false, refused: undeclared }), capture_failed: captureFailed };
  }
  const call = mergeMatterFrameCall(lastAcceptedMatterFrame(runDir), received);
  const verdict = acceptMatterFrame(call, { instructedScope: readInstructedScope(runDir), statedFacts: readStatedFacts(runDir), meaningLanguages: readMeaningLanguages(runDir) });
  if (verdict.ok && verdict.model.language_gaps_open) {
    try { runLog(String(runDir ?? ""), { event: "meaning-language-gap", markets: verdict.model.language_gaps_open }); }
    catch { /* the gap is on the frame's record either way */ }
  }
  if (verdict.ok && verdict.contradicted) {
    try {
      runLog(String(runDir ?? ""), { event: "matter-frame-contradicts-stated-fact",
        contradictions: verdict.contradicted.map(({ field, source }) => ({ field, source })) });
    } catch { /* a log that cannot be written must not stop the frame it describes */ }
  }
  if (!verdict.ok) {
    return { written: null, refused: verdict.reason, captured: closeCapture({ ok: false, refused: verdict.reason }), capture_failed: captureFailed };
  }

  const at = join(String(runDir ?? ""), MATTER_CONTEXT_FILE);
  try {
    writeFileSync(at, verdict.content);
    // Step 5. BEST-EFFORT, in its own try — see report-overview-record.mjs for why.
    try { writeFileSync(matterFrameCallPaths(String(runDir ?? "")).accepted, acceptedEnvelope(call, now())); }
    catch { /* a lost base is never a lost artifact */ }
  } catch (e) {
    // A VALID frame we could not store. An infrastructure failure must not read as a rejected frame —
    // the two have opposite repairs, and sending a seat to re-reason a correct frame because the disk is
    // full is the shape this whole category exists to stop.
    return { written: null, refused: null, write_failed: String(e?.message ?? e).slice(0, 200),
      captured: closeCapture({ ok: false, write_failed: true }), capture_failed: captureFailed };
  }

  return {
    written: at,
    refused: null,
    channels: verdict.model.search_channels.length,
    meaning_angles: verdict.model.meaning_angles_none ? "none (asserted)" : verdict.model.meaning_angles.length,
    language_angles: (verdict.model.language_angles ?? []).length,
    intake_asks: verdict.model.intake_asks.length,
    instructed_scope_stamped: Boolean(verdict.model.instructed_scope),
    captured: closeCapture({ ok: true }),
    capture_failed: captureFailed,
  };
}

/**
 * Was this run's frame written through the typed transport?
 *
 * THE DISCRIMINATOR, and it is deliberately capture-presence rather than anything read out of the
 * artifact. The capture is written before validation, so it exists for a refused call too — which means
 * it answers "was the transport taken", not "did the frame come out well". Everything that must treat a
 * rendered frame differently from an archived hand-written one asks THIS, and nothing keys on the
 * instructed-scope sentinel (present on every current-era run, archived and parked included — keying on
 * it flipped real archived replay verdicts on 2026-07-31) or on a stage-contract marker (written at
 * dispatch, so it is true of archives as well).
 */
export function matterFrameWasRecorded(runDir) {
  try { readFileSync(matterFrameCallPaths(String(runDir ?? "")).payload, "utf8"); return true; }
  catch { return false; }
}

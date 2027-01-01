// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// registration-scripts.mjs — WHICH SCRIPTS A MARK COULD PLAUSIBLY BE *REGISTERED* IN, per territory.
//
// REFERENCE DATA. This file is a table a person reads and corrects, and it is meant to be read that way:
// no derivation, no cleverness, one row per territory with the reason for the row beside it. If a row is
// wrong, the fix is to edit the row.
//
// THE DISTINCTION THAT MAKES IT USEFUL, and the one a flat `jurisdiction → scripts` list gets wrong:
// these are the scripts a mark is plausibly REGISTERED in, not every script a jurisdiction USES. Japan
// writes in kanji, hiragana, katakana and romaji, and a floor built from that list would demand four
// renderings of every mark — three of which no foreign applicant files and no examiner expects. What a
// foreign word mark actually holds in Japan is the Latin form and its katakana transliteration, because
// katakana is the script Japanese uses for foreign words and it is what the register indexes such a mark
// under. So Japan is two, not four.
//
// The same narrowing everywhere: a territory's row is the shortest list under which a real conflicting
// right could sit unfound. Where a territory registers foreign marks in Latin alone, the row is Latin
// alone — and most are.
//
// WHAT USES IT: the per-script arm of the variant-manifest completeness floor
// (variant-manifest-model.mjs). That floor VALIDATES, NEVER GENERATES — it refuses a manifest with no
// rendering for an in-scope script and the stage regenerates. Code must never invent a search term: the
// moment it does, judgment has moved into the funnel, and a fabricated transliteration is a search we
// cannot defend the provenance of.
//
// ONE RENDERING PER SCRIPT, NOT A COUNT. The floor asks whether the script is represented at all. How
// many renderings a script deserves, and which ones bite, is judgment's call downstream — the same
// division the category floor already draws.
//
// PURE. No IO, no config.

import { REGISTRABLE_SCRIPTS, ALSO_REGISTERED_IN, SCRIPTS_ASKED_IN } from "../shared/jurisdiction-tables.mjs";   // a jurisdiction's tables live in one home
export { REGISTRABLE_SCRIPTS, ALSO_REGISTERED_IN, SCRIPTS_ASKED_IN };

/** The Unicode script test for each name this table uses. One regex per script, nothing derived. */
const SCRIPT_TESTS = Object.freeze({
  latin: /\p{Script=Latin}/u,
  han: /\p{Script=Han}/u,
  // Katakana specifically — hiragana is a different answer and conflating them would let a hiragana
  // rendering satisfy a katakana requirement, which is the sort of near-miss a floor exists to catch.
  katakana: /\p{Script=Katakana}/u,
  hiragana: /\p{Script=Hiragana}/u,
  hangul: /\p{Script=Hangul}/u,
  cyrillic: /\p{Script=Cyrillic}/u,
  arabic: /\p{Script=Arabic}/u,
  hebrew: /\p{Script=Hebrew}/u,
  greek: /\p{Script=Greek}/u,
  thai: /\p{Script=Thai}/u,
  devanagari: /\p{Script=Devanagari}/u,
});

/** Is `value` written (at least partly) in `script`? Unknown script names answer false, never throw. */
export function isInScript(value, script) {
  const re = SCRIPT_TESTS[String(script ?? "").toLowerCase()];
  return re ? re.test(String(value ?? "")) : false;
}

/** The non-Latin scripts `value` is written in, by this table's names. PURE. */
export function nonLatinScriptsOf(value) {
  return Object.keys(SCRIPT_TESTS).filter((s) => s !== "latin" && isInScript(value, s));
}

/**
 * The scripts this matter's territories could hold registrations in, as `{script: [territories…]}` —
 * the territories ride along so a gap can name WHY a script is required, which is what makes the
 * refusal actionable rather than a rule the model has to take on faith.
 *
 * `latin` is deliberately excluded from the result: every manifest states its Latin family by
 * construction (the `core` category floor already requires it), so returning it would produce a
 * requirement that can never fail and noise in every gap list.
 */
export function requiredScriptsFor(jurisdictions) {
  const out = new Map();
  for (const j of (jurisdictions ?? [])) {
    const code = String(j ?? "").trim().toUpperCase();
    for (const s of (REGISTRABLE_SCRIPTS[code] ?? [])) {
      if (s === "latin") continue;
      if (!out.has(s)) out.set(s, []);
      if (!out.get(s).includes(code)) out.get(s).push(code);
    }
  }
  return Object.fromEntries([...out.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * The markets, of those given, that register marks in a script `value` is written in — a Latin script
 * excepted, since every market files Latin. A value in a script no given market files answers `[]`:
 * that script's question has no market to be asked in.
 */
export function marketsFilingScriptOf(value, markets) {
  const scripts = nonLatinScriptsOf(value);
  const files = (m) => [...(REGISTRABLE_SCRIPTS[m] ?? []), ...(ALSO_REGISTERED_IN[m] ?? [])];
  return (markets ?? []).map((m) => String(m ?? "").trim().toUpperCase())
    .filter((m, i, all) => m && all.indexOf(m) === i && files(m).some((s) => scripts.includes(s)));
}

/** Why a script form is not asked: no market on the list reads its script, or each that does has its question. */
export const SCRIPT_NOT_READ_REASON = "no market the frame names reads this script";
export const SCRIPT_ALREADY_ASKED_REASON = "this market already has its script question";
/** A form no question carries because the register would refuse it: its row gives the words it has and the most a mark may have there. */
export const SCRIPT_TOO_LONG_REASON = "its romanised spelling has more words than this register takes as one mark";
/** An established local name whose evidence covers only part of the markets its script question serves. */
export const ESTABLISHED_WOULD_ADD_REASON = "Local use is established in only part of the shared search area. Searching this form separately would add a question.";

/**
 * ONE SCRIPT QUESTION PER MARKET ON THE LIST, FOR EACH SCRIPT ITS BUYERS READ. Given script forms in the manifest's order
 * and the markets, each market takes, for each non-Latin script it registers marks in (its row, and SCRIPTS_ASKED_IN),
 * the first form written in that script; a market that took none takes the first form in a script it also registers in.
 * A form serving several markets is asked once, in all of them. A form no market takes is set aside with its reason.
 * `taken` holds the questions already asked, as "<market>:<script>". PURE.
 *
 * AN ESTABLISHED LOCAL NAME TAKES A QUESTION ONLY WHERE ITS EVIDENCE COVERS EVERY MARKET THAT QUESTION SERVES (design,
 * 2026-12-04). `established` maps a form to the markets the variants stage named as using it as the local name. The
 * questions are first chosen as before; then a question whose markets all fall within one established form's markets
 * asks that form instead, for all of them. The same questions, the same count, never one more: the established name is
 * asked in place of the ordinary form, never beside it. Where an established form covers only some of a shared
 * question's markets, asking it would split the question in two, so the ordinary form stays and the established form is
 * set aside with ESTABLISHED_WOULD_ADD_REASON, naming its markets. Market-specific established forms combine into one
 * question when the register sends them as one equivalent question (`sameQuestion`: on a register that indexes these
 * filings by romanisation alone, forms sharing one romanisation), and their markets together cover the question; a
 * register that indexes the characters never combines two character forms (design, 2026-12-04). Measured on saved clearances (2026-12-04): the
 * established name sat behind the phonetic rows, so the question went to a rendering that returned nothing.
 * @returns {{ asked: {value: string, markets: string[], keys: string[]}[], setAside: {value: string, reason: string}[] }}
 */
export function scriptQuestionsByMarket(values, markets, { taken = [], established = new Map(), sameQuestion = (a, b) => a === b } = {}) {
  const list = Array.isArray(values) ? values.map((v) => String(v ?? "")) : [];
  const ms = [...new Set((markets ?? []).map((m) => String(m ?? "").trim().toUpperCase()).filter(Boolean))];
  const scriptsOf = list.map((v) => Object.keys(SCRIPT_TESTS).filter((s) => s !== "latin" && isInScript(v, s)));
  const reads = (m) => [...new Set([...(REGISTRABLE_SCRIPTS[m] ?? []), ...(SCRIPTS_ASKED_IN[m] ?? [])])].filter((s) => s !== "latin");
  const firstIn = (s) => scriptsOf.findIndex((ss) => ss.includes(s));
  const has = new Set([...(taken ?? [])].map((k) => String(k ?? "").trim()));
  const hasMarket = (m) => [...has].some((k) => k.startsWith(`${m}:`));
  const marketsOf = new Map(), keysOf = new Map();
  const assign = (i, m, key) => {
    has.add(key);
    marketsOf.set(i, [...new Set([...(marketsOf.get(i) ?? []), m])]);
    keysOf.set(i, [...(keysOf.get(i) ?? []), key]);
  };
  for (const m of ms) {
    for (const s of reads(m)) {
      if (has.has(`${m}:${s}`)) continue;
      const i = firstIn(s);
      if (i >= 0) assign(i, m, `${m}:${s}`);
    }
    if (hasMarket(m)) continue;
    for (const s of ALSO_REGISTERED_IN[m] ?? []) {
      const i = firstIn(s);
      if (i >= 0) { assign(i, m, `${m}:${s}`); break; }
    }
  }
  // THE ESTABLISHED SWAP. Each question, as chosen above, moves to the first established form in its script whose markets
  // cover every market the question serves; an established form already asked elsewhere absorbs it, which only ever
  // lowers the count. A form covering only part of a question is recorded, never asked beside it.
  const covers = new Map();
  for (const [v, ms0] of (established instanceof Map ? established : new Map())) {
    const i = list.indexOf(String(v ?? ""));
    if (i >= 0) covers.set(i, new Set([...(ms0 ?? [])].map((m) => String(m ?? "").trim().toUpperCase())));
  }
  const partial = new Map();
  for (const i of [...marketsOf.keys()]) {
    if (covers.has(i)) continue;
    // The scripts this question was asked in, as its keys name them ("<market>:<script>"): an established form must be
    // written in each of them, not merely share some script with the ordinary form.
    const served = marketsOf.get(i), keyed = [...new Set(keysOf.get(i).map((k) => k.split(":")[1]))];
    const inKeyed = (j) => keyed.every((s) => scriptsOf[j].includes(s));
    // The forms the register would send as this one question with `j`, and the markets they cover together.
    const groupOf = (j) => [...covers.keys()].filter((k) => inKeyed(k) && (k === j || sameQuestion(list[j], list[k])));
    const coveredBy = (g) => new Set(g.flatMap((k) => [...covers.get(k)]));
    const e = [...covers.keys()].find((j) => inKeyed(j) && served.every((m) => coveredBy(groupOf(j)).has(m)));
    if (e === undefined) {
      for (const j of covers.keys()) if (inKeyed(j) && served.some((m) => covers.get(j).has(m)))
        partial.set(j, [...new Set([...(partial.get(j) ?? []), ...served.filter((m) => covers.get(j).has(m))])]);
      continue;
    }
    marketsOf.set(e, [...new Set([...(marketsOf.get(e) ?? []), ...served])]);
    keysOf.set(e, [...(keysOf.get(e) ?? []), ...keysOf.get(i)]);
    marketsOf.delete(i); keysOf.delete(i);
  }
  const readOnList = (i) => ms.some((m) => [...reads(m), ...(ALSO_REGISTERED_IN[m] ?? [])].some((s) => scriptsOf[i].includes(s)));
  const asked = [], setAside = [];
  list.forEach((value, i) => {
    if (marketsOf.has(i)) asked.push({ value, markets: marketsOf.get(i), keys: keysOf.get(i) });
    else if (partial.has(i)) setAside.push({ value, reason: ESTABLISHED_WOULD_ADD_REASON, markets: partial.get(i) });
    else setAside.push({ value, reason: readOnList(i) ? SCRIPT_ALREADY_ASKED_REASON : SCRIPT_NOT_READ_REASON });
  });
  return { asked, setAside };
}

/**
 * THE OTHER FORMS EACH SCRIPT QUESTION CAN CARRY, so that no form is left unasked only because of its place in the
 * list. A market has one question per script, and `scriptQuestionsByMarket` gives it to one form; a register takes
 * several spellings in one request, so the forms it set aside for that reason can go out with it and add no question.
 *
 * A form rides each question asked in a script it is written in, in that question's markets. One no market on the list
 * reads rides nothing. A name evidenced as established in only part of a question's markets rides first: it could not
 * take the question without splitting it, and beside the ordinary form it splits nothing. The rest keep the list's
 * order, which matters only where a register's request cannot hold them all. PURE.
 * @returns {Map<string, string[]>} the form asked → the forms that can ride its question
 */
export function formsBesideQuestions({ asked = [], setAside = [] } = {}) {
  const others = setAside.filter((s) => s.reason === SCRIPT_ALREADY_ASKED_REASON || s.reason === ESTABLISHED_WOULD_ADD_REASON);
  const first = others.filter((s) => s.reason === ESTABLISHED_WOULD_ADD_REASON);
  const inOrder = [...first, ...others.filter((s) => !first.includes(s))].map((s) => s.value);
  const taking = new Set(asked.map((q) => q.value));
  return new Map(asked.map((q) => {
    const scripts = new Set(q.keys.map((k) => k.split(":")[1]));
    return [q.value, [...new Set(inOrder)].filter((v) => !taking.has(v) && nonLatinScriptsOf(v).some((s) => scripts.has(s)))];
  }));
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// scope-languages.mjs — WHICH LANGUAGES THE MEANING CHECK LOOKS IN, AND HOW DEEP, for one order.
//
// The order decides the languages: the markets it is searched in, and the languages their buyers read
// (MARKET_LANGUAGES). The report type decides the depth. The model still judges what the name means to the
// buyers of these goods and which meanings deserve following; nothing here writes a question.
//
// This replaces the frame's own choice of languages, which on an EU-wide order once named two languages for
// a scope of 27 countries. The ruling of 2026-09-25 against a fixed checklist stands for the questions: the
// list below is where to look, never what to ask.
//
// ── THE DEPTH, BY REPORT TYPE ──────────────────────────────────────────────────────────────────────────
//
//   screen   Knockout search: a quick screen for obvious local meanings that would change the go/no-go advice.
//   direct   Global preliminary search, and a Multi-country focus search without the native-language box:
//            direct or near-direct meanings, with a meaning relevant to the goods followed up.
//   deep     A Multi-country focus search with the box ticked, and a Full country search: in each language,
//            the meaning to a buyer who reads it, how that buyer spells the sound, and any established
//            local name.
//
// The depth is read off the RESOLVED search policy, never off the request's toggle: `components.jxLanes` is
// the native-language investigation as the product resolved it (automatic on a Full country search, the one
// toggle on a Multi-country focus search), so the meaning check and the native-script lanes agree on what
// was bought. A clearance policy with no web sweep has no meaning check to deepen, and no depth.
//
// ── THE MARKETS ────────────────────────────────────────────────────────────────────────────────────────
//
// Derived in meaning-language-plan.mjs, which reads the account ladder; this module stays pure, so the recording
// tools that check a frame against the frozen list read no setting. narrowingMarkets (effective-scope.mjs), the ruled order of 2026-09-26: the order's own territories; on a
// worldwide order, the account's priority markets; else the major markets. Regions expand to their members
// where the members read different languages (the EU, Benelux); WIPO is a register, not a market, and is
// dropped. A market with no row in the table is kept and named, so the model says which language its buyers
// read: an absence is a finding, never a silence.
//
// No register question comes from here. The meaning check is model and web work only.

import { readFileSync } from "node:fs";
import { MARKET_LANGUAGES, EU_MEMBERS, BENELUX_MEMBERS } from "../shared/jurisdiction-tables.mjs";
import { territoryKey, territoryTier } from "./territory-tiers.mjs";

export { MARKET_LANGUAGES };

/** The three depths, lightest first. */
export const MEANING_DEPTHS = Object.freeze(["screen", "direct", "deep"]);

/** What each depth asks in every language: `meaning` always; the deep check also asks the spelling and the local name. */
export const MEANING_ASKS = Object.freeze(["meaning", "spelling", "local_name"]);
const ASKS_AT = Object.freeze({ screen: ["meaning"], direct: ["meaning"], deep: [...MEANING_ASKS] });
export const asksAt = (depth) => [...(ASKS_AT[depth] ?? [])];

/** Codes a region expands to, where its members read different languages. */
const EXPANDS = Object.freeze({ EU: EU_MEMBERS, BX: BENELUX_MEMBERS });
/** Registers that are no market: nobody buys in them, so nothing is read there. */
const NOT_A_MARKET = new Set(["WO", "IB"]);

/**
 * The depth of the meaning check for a resolved search policy, or null when the policy runs no meaning check.
 * Reads the policy's pipeline and components only. PURE.
 */
export function meaningDepth(searchPolicy) {
  const pipeline = searchPolicy?.pipeline;
  if (pipeline === "knockout") return "screen";
  if (pipeline !== "clearance") return null;
  if (searchPolicy?.components?.commonLawGrid === false) return null;
  return searchPolicy?.components?.jxLanes === true ? "deep" : "direct";
}

/**
 * The markets a list of territories names, as codes, regions expanded and registers dropped, in first-seen
 * order. A worldwide token names no market. An entry the vocabulary cannot read is kept as written, so the
 * check can still name it. PURE.
 */
export function meaningMarkets(territories) {
  const out = [];
  const add = (c) => { if (c && !out.includes(c)) out.push(c); };
  for (const t of territories ?? []) {
    const tier = territoryTier(t);
    if (tier === "worldwide") continue;
    const code = territoryKey(t);
    if (!code || NOT_A_MARKET.has(code)) continue;
    if (EXPANDS[code]) { for (const m of EXPANDS[code]) add(m); continue; }
    add(code);
  }
  return out;
}

/**
 * The languages of a list of market codes: `[{language, markets}]` in first-seen order, one entry per language
 * however many markets read it, and `unlisted` — the markets the table has no row for. PURE.
 */
export function languagesOfMarkets(markets) {
  const byLanguage = new Map();
  const unlisted = [];
  for (const m of markets ?? []) {
    const row = MARKET_LANGUAGES[m];
    if (!row) { if (!unlisted.includes(m)) unlisted.push(m); continue; }
    for (const language of row) {
      if (!byLanguage.has(language)) byLanguage.set(language, []);
      if (!byLanguage.get(language).includes(m)) byLanguage.get(language).push(m);
    }
  }
  return { languages: [...byLanguage].map(([language, ms]) => ({ language, markets: ms })), unlisted };
}

const fold = (s) => String(s ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * What a set of language questions leaves uncovered against a plan: `[{language, ask}]` for a listed language
 * with no question for an ask its depth owes. A question covers every language in its `languages`, so one
 * question may serve several; the model decides when one search answers for all of them. A market the table has
 * no row for is not here: the frame names its language or the market stays an open gap (openMarkets), and a
 * frame is never refused over it, since that refusal could hold a run on a country nobody can name a language
 * for. PURE.
 */
export function languageCoverageGaps(plan, angles) {
  return allGaps(plan, angles).filter((g) => g.language);
}

/** The markets with no row that no question names, for each ask the depth owes: the open coverage gaps a frame leaves. PURE. */
export function openMarkets(plan, angles) {
  return allGaps(plan, angles).filter((g) => g.market);
}

function allGaps(plan, angles) {
  if (!plan) return [];
  const rows = Array.isArray(angles) ? angles : [];
  const covered = new Set(), markets = new Set();
  for (const a of rows) {
    const ask = MEANING_ASKS.includes(a?.ask) ? a.ask : "meaning";
    for (const l of Array.isArray(a?.languages) ? a.languages : []) covered.add(`${fold(l)}\u0000${ask}`);
    for (const m of Array.isArray(a?.markets) ? a.markets : []) markets.add(`${territoryKey(m) || String(m).trim().toUpperCase()}\u0000${ask}`);
  }
  const gaps = [];
  for (const { language } of plan.languages ?? [])
    for (const ask of plan.asks ?? ["meaning"]) if (!covered.has(`${fold(language)}\u0000${ask}`)) gaps.push({ language, ask });
  for (const m of plan.unlisted ?? [])
    for (const ask of plan.asks ?? ["meaning"]) if (!markets.has(`${m}\u0000${ask}`)) gaps.push({ market: m, ask });
  return gaps;
}

/** The plan frozen at `path`, or null when there is none or it does not read as one. IMPURE (one read). */
export function readMeaningLanguagePlan(path) {
  if (!path) return null;
  try {
    const plan = JSON.parse(readFileSync(path, "utf8"));
    return MEANING_DEPTHS.includes(plan?.depth) && Array.isArray(plan?.languages) ? plan : null;
  } catch { return null; }
}

/** The languages as the dispatch lists them: `German (DE, AT); French (FR, BE)`. PURE. */
export function languageListText(plan) {
  return (plan?.languages ?? []).map(({ language, markets }) => `${language} (${(markets ?? []).join(", ")})`).join("; ");
}

/** Where the list came from, as the dispatch opens it: the order's markets, the account's, or the major markets. PURE. */
export function listSourceClause(plan) {
  if (plan?.basis === "account") return "The order is worldwide, so the driver lists them from the account's markets";
  if (plan?.basis === "major") return "The order is worldwide and the account names no markets, so the driver lists them from the major markets";
  return "The driver lists them from the order's markets";
}

/** The markets with no language on the table, joined for a sentence; "" when there are none. PURE. */
export function unlistedMarkets(plan) {
  return (plan?.unlisted ?? []).join(", ");
}

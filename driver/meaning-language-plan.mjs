// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// meaning-language-plan.mjs — THE MEANING CHECK ONE ORDER OWES, derived from the order and the account.
//
// Kept apart from scope-languages.mjs because it reads the account ladder (effective-scope.mjs), and that module
// reads the profile store's settings. The intake calls this once and freezes the answer as
// `_driver/meaning-languages.json`; everything after it, the recording tools included, reads the frozen file
// through scope-languages.mjs and no setting at all.

import { narrowingMarkets, MAJOR_MARKETS } from "./effective-scope.mjs";
import { meaningDepth, meaningMarkets, languagesOfMarkets, asksAt } from "./scope-languages.mjs";

/**
 * THE MEANING CHECK THIS ORDER OWES: its depth, the markets, the languages and what each language is asked.
 * `null` when the policy runs no meaning check. `job` and `profile` are the run's own; `searchPolicy` is the
 * resolved one. Never throws: a scope the ladder cannot read falls to the major markets, as narrowing does.
 * @returns {{depth: string, basis: string, markets: string[], languages: {language: string, markets: string[]}[], unlisted: string[], asks: string[]} | null}
 */
export function meaningLanguagePlan({ job = {}, profile = null, searchPolicy = null } = {}) {
  const depth = meaningDepth(searchPolicy);
  if (!depth) return null;
  let narrowing;
  try { narrowing = narrowingMarkets(job, profile); } catch { narrowing = { scope: [], priorities: [], major: [] }; }
  // The first rung that NAMES A MARKET wins. An account whose default is "Global" has priorities that name
  // none, and a list that names none would check the meaning nowhere.
  // An account default of "Global" also arrives as the ORDER's scope when the order names none
  // (resolveTerritories fills an absent scope from the account), so the major markets close the ladder
  // whatever narrowing returned.
  const rungs = [["order", narrowing.scope], ["account", narrowing.priorities], ["major", MAJOR_MARKETS]];
  let basis = "major", markets = [];
  for (const [b, list] of rungs) { const ms = meaningMarkets(list); if (ms.length) { basis = b; markets = ms; break; } }
  const { languages, unlisted } = languagesOfMarkets(markets);
  return { depth, basis, markets, languages, unlisted, asks: asksAt(depth) };
}

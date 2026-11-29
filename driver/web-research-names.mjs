// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// web-research-names.mjs — the web-research services' names, and nothing that reads the environment.
//
// A LEAF THAT READS NO SETTING, on purpose. The run's record (engine/run-choices.mjs) and the configuration
// (driver.config.mjs) need the names, and every tool server imports both; a module that read the setting or the billing
// rules here would put those settings into every tool server's reach, which none is handed (web-research.mjs reads them).

export const WEB_RESEARCH_SETTING = "CLEAROTRON_WEB_RESEARCH";
export const WEB_RESEARCH_SERVICES = Object.freeze(["own", "perplexity"]);
/** The service of a run recorded before the setting existed, which ran there. An installation that names none chooses none. */
export const WEB_RESEARCH_BEFORE_THE_SETTING = "perplexity";
export const PERPLEXITY_KEY = "PERPLEXITY_API_KEY";

// THE OWNER'S WORDS FOR AN INSTALLATION WITH NO WEB-RESEARCH SERVICE (his item 1375, 2026-11-29), character for character:
// one for whoever administers it, one for whoever placed the order. They cover an installation that names no service,
// or a value that names none; a chosen service that cannot run keeps its choice and its own words, naming the problem.
export const WEB_RESEARCH_ADMIN_SENTENCE = "Choose a web research service in Clearotron setup before starting a clearance.";
export const WEB_RESEARCH_SUBMITTER_SENTENCE = "This installation needs a web research service before the clearance can start. Contact your administrator.";

// ── PENDING THE OWNER'S RULING (put to him as one item with the three refusals below, as design signed them on
// 2026-11-29). Whatever he approves replaces these character for character; none of them merges before his answer. ──
/**
 * Setup's web-research step, a confirmation: the AI's own search is the default, and one y/N question offers Perplexity
 * instead. The owner's draft as shown to him (2026-11-29), pending his yes; `program` is the AI chosen in setup, Claude
 * or Codex, and the only one named.
 */
export const SETUP_RESEARCH_INTRO = "Common law search checks the web for unregistered use of a trademark.";
export const SETUP_RESEARCH_DEFAULT = (program) => `By default Clearotron uses ${program}'s own web search for this.`;
export const SETUP_RESEARCH_RECOMMEND = (program) => `We recommend Perplexity instead: in our tests it found more, answered every question, and it doesn't use up your ${program} plan. It needs a Perplexity API key.`;
export const SETUP_RESEARCH_CONFIRM = "Use Perplexity?";
/** `prefix` is how the reader invokes the command from here (shared/invocation.mjs `invocationPrefix`), as setup prints it elsewhere. */
export const SETUP_RESEARCH_LATER = (prefix = "") => `You can change this later by running ${prefix}clearotron install again.`;
/** Said in place of the question on a route with no web search of its own, before the Perplexity key is asked for. Design's words. */
export const SETUP_NO_NATIVE_SEARCH = "Your AI program cannot search the web with this connection. To use web research here, choose Perplexity and enter its API key.";
/** What is missing, by the order check's cause, in the frame "This install cannot run a search yet: <phrase>." */
export const RESEARCH_PROBLEM_WORDS = Object.freeze({
  "no-key": "the Perplexity API key is missing",
  "own-unavailable": "the AI program cannot run its own web search here",
  "codex-model": "the Codex program is too old for its own web search",
});
/** The remedy for a chosen route that cannot run, where setup is not the whole of it. */
export const RESEARCH_PROBLEM_REMEDY = Object.freeze({
  "own-unavailable": "Run `clearotron install` in a terminal to choose another web research service.",
  "codex-model": "Update Codex, or run `clearotron install` in a terminal to choose another web research service.",
});

// THE PARTS OF A CLEARANCE'S WEB RESEARCH THAT OWN SEARCH DOES NOT RUN YET, each still sent to Perplexity. While one is
// listed, own search needs the Perplexity key for it, and says so: a part with no service would be a question the writer
// is refused, which a report reads as "no result". Each part leaves the list when own search runs it. None is listed:
// own search runs the dictated searches, the meaning re-asks, a Knockout's owner lookups and every stage's questions.
export const OWN_SEARCH_STILL_PERPLEXITY = Object.freeze([]);

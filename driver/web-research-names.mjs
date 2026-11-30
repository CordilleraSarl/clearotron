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

// ── THE OWNER'S WORDS FOR SETUP'S WEB-RESEARCH STEP (his item 1385, 2026-11-30, as overwatch tightened them on his
// word), character for character. `ai` is the AI configured in setup, Claude or Codex, and the only one named; `route`
// is the cloud route its own web search is not available through. ──
/** A route whose AI has its own web search: the two lines, then the question, whose default is no. */
export const SETUP_RESEARCH_OWN = (ai) => [
  `Clearotron does common law web research. You have configured ${ai}, so by default it uses ${ai}'s own web search.`,
  `Clearotron also supports Perplexity deep research. Tests show it is faster, cheaper and deeper than ${ai}'s built-in web search. It needs a Perplexity API key, which you can add now or later.`,
];
/** A route without one: the line, then the question, whose default is yes. */
export const SETUP_RESEARCH_NO_OWN = (ai, route) => [
  `Clearotron does common law web research. ${ai}'s own web search is not available through ${route}, so Clearotron uses Perplexity deep research. It needs a Perplexity API key, which you can add now or later. No clearance can start without it.`,
];
export const SETUP_RESEARCH_QUESTION = "Add Perplexity deep research now?";
/** The cloud routes, as his words name them. */
export const SETUP_RESEARCH_ROUTES = Object.freeze({ bedrock: "Amazon Bedrock", vertex: "Google Vertex", foundry: "Microsoft Foundry", gateway: "a gateway" });
/** Design's words, for a route with no web search of its own that is not one of those clouds. */
export const SETUP_NO_NATIVE_SEARCH = "Your AI program cannot search the web with this connection. To use web research here, choose Perplexity and enter its API key.";
// The pre-start refusals for a chosen service that cannot run: his item 1385 (2026-11-30), as shown to him, "no-key" as
// design edited it.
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

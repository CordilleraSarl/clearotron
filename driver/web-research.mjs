// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// web-research.mjs — which service runs an installation's web research, and whether this installation can run it.
//
// Two services: the run's own AI program's web search ("own"), or Perplexity ("perplexity"). The engine writes the
// list of searches either way; only who runs them differs (engine/mcp/own-search.mjs).
//
// ── ONE SETTING, READ IN ONE PLACE ─────────────────────────────────────────────────────────────────────────────────
//
// `CLEAROTRON_WEB_RESEARCH` names the service. Setup asks for it and writes it; setup, doctor, the installation page,
// start's warning and the run door all read it through `installWebResearch`, and what each service can run here
// through `webResearchCapability`. Nothing decides the service from which keys are present: a Perplexity key on an
// installation set to "own" is not used for its searches, and a missing key on one set to "own" refuses nothing.
//
// AN INSTALLATION THAT NAMES NO SERVICE HAS CHOSEN NONE, and nothing chooses for it. No search runs without web
// research: it is the user's own AI program or Perplexity (owner, 2026-11-27). So every order, a Knockout's included,
// is refused at the door until the setting names one, before anything is spent. An installation upgraded from before
// the setting had it written once, by the upgrade, from its own record of research that ran on Perplexity
// (web-research-upgrade.mjs), never from its keys.
//
// A RUN KEEPS THE SERVICE IT STARTED ON (engine/run-choices.mjs). A run recorded before the setting existed ran on
// Perplexity and resumes there.
//
// IT IS NEVER A TOOL SERVER'S IMPORT: it reads the setting and the billing rules (engine/auth.mjs), which no tool server is
// handed. The names alone live in web-research-names.mjs, for the modules tool servers do import.
import { installWebResearch, webResearchCapability, OWN_SEARCH_CODEX_MEASURED } from "./web-research-install.mjs";
import { OWN_SEARCH_STILL_PERPLEXITY, PERPLEXITY_KEY, WEB_RESEARCH_ADMIN_SENTENCE, WEB_RESEARCH_BEFORE_THE_SETTING, WEB_RESEARCH_SERVICES, WEB_RESEARCH_SETTING } from "./web-research-names.mjs";
import { preflightResearchCredential } from "./driver.config.mjs";
import { withWebResearchFromFiles } from "./web-research-files.mjs";   // the setting as this process's settings files hold it, for a process started before the worker wrote it
export { withWebResearchFromFiles };
export { installWebResearch, webResearchCapability, OWN_SEARCH_CODEX_MEASURED, OWN_SEARCH_STILL_PERPLEXITY, PERPLEXITY_KEY, WEB_RESEARCH_BEFORE_THE_SETTING, WEB_RESEARCH_SERVICES, WEB_RESEARCH_SETTING };

/**
 * THE RUN DOOR FOR WEB RESEARCH: the run's service (`service`, a resumed run's recorded one) or, where `service` is not
 * given, the installation's, checked on the engine the run uses. Throws, as the configuration's door does, before
 * anything is spent. A setting that names no service is refused by name, never read as either service, and an
 * installation that names none is refused for every product.
 *
 * A NEW ORDER WHOSE CHOSEN ROUTE CANNOT RUN IS REFUSED, a Knockout's included (design, 2026-11-29). A RESUMED Knockout
 * is not a new order: it keeps what it always did, its register half and the web half it discloses as skipped
 * (pipeline-knockout.mjs), so a run already paid for still delivers. `engineVersion` is the engine program's version as
 * the program door read it, for own search's Codex check. IMPURE only through `env`.
 */
export function researchDoor(policy, env = process.env, { service, engine = null, resuming = false, engineVersion = null } = {}) {
  const install = service === undefined ? installWebResearch(env) : { service };
  // The value is never quoted: a mistyped line may hold anything, a pasted key included, and this goes to the log.
  if (install.invalid)
    throw new Error(`[preflight] ${WEB_RESEARCH_SETTING} names no web-research service on product "${policy?.product}" `
      + `— one of: own (the AI program's own web search) or perplexity; refusing rather than guess which one searches`);
  if (!install.service) throw new Error(notChosenRefusal());
  try {
    return preflightResearchCredential(policy, env, { service: install.service,
      own: install.service === "own" ? webResearchCapability({ service: "own", engine, env, engineVersion }) : null });
  } catch (e) {
    if (resuming && policy?.pipeline === "knockout")
      return { checked: true, component: "webResearch", service: install.service, resumedWithoutWeb: true, why: String(e?.message ?? e) };
    throw e;
  }
}

/**
 * The door's words for an installation that has chosen no web-research service: the owner's sentence for whoever
 * administers it (his item 1375), then, for the operator's log, the setting by name. PURE.
 */
export function notChosenRefusal() {
  return `[preflight] ${WEB_RESEARCH_ADMIN_SENTENCE} (${WEB_RESEARCH_SETTING} is not set; nothing has been searched or spent)`;
}

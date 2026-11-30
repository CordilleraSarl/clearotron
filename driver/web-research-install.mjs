// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// web-research-install.mjs — the installation's web-research setting, read in one place.
//
// Its own leaf, apart from web-research-names.mjs: that one reads no setting because every tool server imports it, and
// no tool server is handed this one. The run door (web-research.mjs) and the flag snapshot both read it here, so a
// screen that reads the snapshot and the door that runs the search cannot read the setting two ways.
import { resolveAuthMode } from "./engine/auth.mjs";
import { OWN_SEARCH_STILL_PERPLEXITY, PERPLEXITY_KEY, WEB_RESEARCH_SERVICES, WEB_RESEARCH_SETTING } from "./web-research-names.mjs";

/**
 * The installation's web-research service: `{ service, chosen: true }`; `{ service: null, chosen: false, unset: true }`
 * for an installation that names none; `{ service: null, chosen: true, invalid }` for a value that names no service.
 * Neither null is ever read as a service: the door refuses each by name. PURE: it reads only the
 * environment it is handed, so the flag snapshot and the run door read the setting the same way.
 */
export function installWebResearch(env = process.env) {
  const raw = String(env?.[WEB_RESEARCH_SETTING] ?? "").trim().toLowerCase();
  if (!raw) return { service: null, chosen: false, unset: true };
  if (WEB_RESEARCH_SERVICES.includes(raw)) return { service: raw, chosen: true };
  return { service: null, chosen: true, invalid: raw };
}

/**
 * THE EARLIEST CODEX VERSION MEASURED RUNNING NATIVE RESEARCH'S MODEL, not a proven minimum: 0.172.0 ran GPT-6.2 Sol and
 * 0.162.0 refused it (measured on this product's own boxes, 2026-11-27); nothing between was measured.
 */
export const OWN_SEARCH_CODEX_MEASURED = "0.172.0";

/** True only when both versions parse and `version` sorts below `floor`; an unread or unparsable version is not below. PURE. */
function versionBelow(version, floor) {
  const parts = (v) => { const m = String(v ?? "").trim().match(/^v?(\d+)\.(\d+)\.(\d+)/); return m ? m.slice(1, 4).map(Number) : null; };
  const [got, want] = [parts(version), parts(floor)];
  if (!got || !want) return false;
  for (let i = 0; i < 3; i++) if (got[i] !== want[i]) return got[i] < want[i];
  return false;
}

const ENGINE_SEARCH = Object.freeze({ "anthropic-agent": "Claude", "openai-agent": "Codex" });

const DEFAULT_ENGINE = "anthropic-agent";


/**
 * Whether this installation can run `service`'s web research: `{ ok, service, missing, why }`. `missing` names the
 * settings a reader can add, never a value; `why` says in a phrase what stands in the way. It places no search and
 * calls no service: a credential that is set but refused is the service's own door's to find. `stillPerplexity` is the
 * parts own search still sends to Perplexity for the product asking, which then need its key; a Knockout asks with none,
 * since its owner lookups are asked of the program itself. PURE.
 *
 * Own search follows the engine's route, from the vendors' documentation read on 2026-11-25:
 *   · Claude on a subscription or an API key carries its web search;
 *   · Claude through Amazon Bedrock has none;
 *   · on Google Vertex it is off unless the organisation switched it on, and on Microsoft Foundry and a gateway it is
 *     not documented here, so on those three it is not proved and not offered;
 *   · Codex on a subscription or an API key carries its web search, and the product has no cloud route for Codex.
 *
 * NATIVE CODEX RESEARCH RUNS ON GPT-6.2 SOL, and an older Codex refuses that model (design, 2026-11-29: the check is
 * own search's alone, before paid work; an ordinary Codex order on Perplexity keeps the engine's own floor).
 * `engineVersion` is the program's version as the run door already read it, from the copy's own files, with nothing
 * spawned. Below OWN_SEARCH_CODEX_MEASURED it cannot run; unread, it is not refused here.
 */
export function webResearchCapability({ service, engine = null, env = process.env, stillPerplexity = OWN_SEARCH_STILL_PERPLEXITY, engineVersion = null } = {}) {
  if (!WEB_RESEARCH_SERVICES.includes(service))
    return { ok: false, service: service ?? null, missing: [WEB_RESEARCH_SETTING], why: `${WEB_RESEARCH_SETTING} names no service (one of: ${WEB_RESEARCH_SERVICES.join(", ")})` };
  if (service === "perplexity") {
    const set = String(env?.[PERPLEXITY_KEY] ?? "").trim() !== "";
    return set ? { ok: true, service, missing: [], why: null } : { ok: false, service, missing: [PERPLEXITY_KEY], why: `${PERPLEXITY_KEY} is not set` };
  }
  const name = String(engine ?? env?.CLEAROTRON_AI ?? DEFAULT_ENGINE).trim().toLowerCase() || DEFAULT_ENGINE;
  if (!Object.hasOwn(ENGINE_SEARCH, name))
    return { ok: false, service, missing: [], why: `the ${name} engine has no web search of its own that this product reads` };
  let auth;
  try { auth = resolveAuthMode({ engineName: name, env }); }
  catch (e) { return { ok: false, service, missing: [], why: `the engine's billing setting is refused: ${String(e?.message ?? e).slice(0, 200)}` }; }
  if (auth.mode === "cloud") {
    const why = auth.cloud === "bedrock" ? "Claude through Amazon Bedrock has no web search of its own"
      : `Claude's own web search is not proved through ${auth.cloud === "gateway" ? "a gateway" : auth.cloud === "vertex" ? "Google Vertex" : "Microsoft Foundry"}`;
    return { ok: false, service, missing: [], why, cloud: auth.cloud };
  }
  if (name === "openai-agent" && versionBelow(engineVersion, OWN_SEARCH_CODEX_MEASURED))
    return { ok: false, service, missing: [], search: ENGINE_SEARCH[name], billing: auth.mode, engineVersion,
      why: `the Codex program here is ${engineVersion}, and its own web search runs on a model that ${OWN_SEARCH_CODEX_MEASURED} is the earliest version measured running; update the Codex program` };
  if (stillPerplexity.length && String(env?.[PERPLEXITY_KEY] ?? "").trim() === "")
    return { ok: false, service, missing: [PERPLEXITY_KEY], search: ENGINE_SEARCH[name], billing: auth.mode,
      why: `${PERPLEXITY_KEY} is not set, and own search still sends its ${stillPerplexity.join(" and ")} to Perplexity` };
  return { ok: true, service, missing: [], why: null, search: ENGINE_SEARCH[name], billing: auth.mode, stillPerplexity: [...stillPerplexity] };
}

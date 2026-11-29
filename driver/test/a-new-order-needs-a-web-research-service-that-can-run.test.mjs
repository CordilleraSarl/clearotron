// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A NEW ORDER NEEDS A WEB-RESEARCH SERVICE THAT CAN RUN, AND IS TOLD WHY IN THE RIGHT WORDS (design, 2026-11-29).
//
// The order check (run-requirements.mjs) and the run door (web-research.mjs) read the setting the same way and refuse
// the same installs before anything is spent:
//   · no service, or a value that names none: the owner's two sentences (his item 1375), one for whoever administers
//     the installation, one for whoever placed the order;
//   · Perplexity with no key, own search on a route with no web search, own search on a Codex older than the version
//     measured running its model: the choice stands, and the existing words are given until his wording for each is in.
// Native Codex research's version check is own search's alone: an ordinary Codex order on Perplexity keeps the engine's
// floor. Every name is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderTimeRefusal, runRequirements, WEB_RESEARCH_REFUSAL } from "../run-requirements.mjs";
import { researchDoor, webResearchCapability, OWN_SEARCH_CODEX_MEASURED } from "../web-research.mjs";
import { WEB_RESEARCH_ADMIN_SENTENCE, WEB_RESEARCH_SUBMITTER_SENTENCE } from "../web-research-names.mjs";
import { policyFor } from "../search-policy.mjs";
import { runTables } from "../order-tables.mjs";

const T = await runTables();
// An installation configured in everything but its web research: a register needing no key, Claude on an API key.
const BASE = { CLEAROTRON_REPORTS_DIR: "/srv/pool", CLEAROTRON_DATABASE: "free-tier", EUIPO_CLIENT_ID: "i", EUIPO_CLIENT_SECRET: "s",
  CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_AI_BILLING: "api-key", ANTHROPIC_API_KEY: "k", CLEAROTRON_CLAUDE_PATH: "/bin/true" };
const row = (env, name) => runRequirements(env, T).find((r) => r.name === name);
const GENERIC = "This installation is not configured to run searches yet. Nothing has been searched and nothing has been charged. Please contact whoever administers it.";

test("the owner's two sentences are the ones he approved, character for character", () => {
  assert.equal(WEB_RESEARCH_ADMIN_SENTENCE, "Choose a web research service in Clearotron setup before starting a clearance.");
  assert.equal(WEB_RESEARCH_SUBMITTER_SENTENCE, "This installation needs a web research service before the clearance can start. Contact your administrator.");
  assert.deepEqual(WEB_RESEARCH_REFUSAL, { installer: WEB_RESEARCH_ADMIN_SENTENCE, client: WEB_RESEARCH_SUBMITTER_SENTENCE });
});

test("no service, or a value naming none: refused at order time in the owner's two sentences, and the value is never quoted", () => {
  for (const [what, env, cause] of [["unset", BASE, "not-chosen"], ["blank", { ...BASE, CLEAROTRON_WEB_RESEARCH: "  " }, "not-chosen"],
    ["mistyped", { ...BASE, CLEAROTRON_WEB_RESEARCH: "pplx-mistyped-QZORVAK" }, "invalid"]]) {
    assert.deepEqual([row(env, "CLEAROTRON_WEB_RESEARCH").present, row(env, "CLEAROTRON_WEB_RESEARCH").cause], [false, cause], what);
    const r = orderTimeRefusal(env, T);
    assert.deepEqual(r.names, ["CLEAROTRON_WEB_RESEARCH"], what);
    assert.equal(r.client, WEB_RESEARCH_SUBMITTER_SENTENCE, what);
    assert.equal(r.installer, WEB_RESEARCH_ADMIN_SENTENCE, what);
    assert.ok(!JSON.stringify(r).includes("QZORVAK"), `${what}: the refusal quoted the value`);
  }
});

test("a chosen service whose route cannot run keeps its choice and the existing words, never the owner's two", () => {
  const noKey = { ...BASE, CLEAROTRON_WEB_RESEARCH: "perplexity" };
  assert.deepEqual([row(noKey, "PERPLEXITY_API_KEY").blocking, row(noKey, "PERPLEXITY_API_KEY").cause], [true, "no-key"]);
  assert.equal(row(noKey, "CLEAROTRON_WEB_RESEARCH").present, true, "the choice was taken away");
  const bedrock = { ...BASE, CLEAROTRON_WEB_RESEARCH: "own", CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_BEDROCK: "1" };
  assert.deepEqual([row(bedrock, "CLEAROTRON_WEB_RESEARCH").present, row(bedrock, "CLEAROTRON_WEB_RESEARCH").cause], [false, "own-unavailable"]);
  assert.match(row(bedrock, "CLEAROTRON_WEB_RESEARCH").why, /Amazon Bedrock/);
  for (const [what, env, name] of [["Perplexity, no key", noKey, "PERPLEXITY_API_KEY"], ["own on Bedrock", bedrock, "CLEAROTRON_WEB_RESEARCH"]]) {
    const r = orderTimeRefusal(env, T);
    assert.deepEqual(r.names, [name], what);
    assert.equal(r.client, GENERIC, what);
    assert.doesNotMatch(r.installer, /Choose a web research service/, `${what}: the owner's no-choice sentence was given for a choice that stands`);
  }
});

test("with a service that can run, nothing about web research refuses; under own search the key is not read", () => {
  assert.equal(orderTimeRefusal({ ...BASE, CLEAROTRON_WEB_RESEARCH: "perplexity", PERPLEXITY_API_KEY: "k" }, T), null);
  const own = { ...BASE, CLEAROTRON_WEB_RESEARCH: "own" };
  assert.equal(orderTimeRefusal(own, T), null);
  assert.equal(row(own, "PERPLEXITY_API_KEY").blocking, false);
});

test("native Codex research checks its version before paid work; Perplexity on Codex and Claude never do", () => {
  const codexOwn = { CLEAROTRON_WEB_RESEARCH: "own", CLEAROTRON_AI: "openai-agent", CLEAROTRON_AI_BILLING: "subscription" };
  assert.equal(OWN_SEARCH_CODEX_MEASURED, "0.172.0");
  const old = webResearchCapability({ service: "own", engine: "openai-agent", env: codexOwn, engineVersion: "0.162.0" });
  assert.equal(old.ok, false);
  assert.match(old.why, /0\.162\.0.*0\.172\.0 is the earliest version measured/);
  for (const v of ["0.172.0", "0.180.1", null, "not a version"])
    assert.equal(webResearchCapability({ service: "own", engine: "openai-agent", env: codexOwn, engineVersion: v }).ok, true, String(v));
  assert.throws(() => researchDoor(policyFor("full-country-search"), codexOwn, { engine: "openai-agent", engineVersion: "0.162.0" }), /Codex program here is 0\.162\.0/);
  // Perplexity on an old Codex: the engine's own floor is the only check, and this door does not add one.
  assert.equal(researchDoor(policyFor("full-country-search"), { ...codexOwn, CLEAROTRON_WEB_RESEARCH: "perplexity", PERPLEXITY_API_KEY: "k" },
    { engine: "openai-agent", engineVersion: "0.162.0" }).service, "perplexity");
  // The order check reads the version the same way, through the engine resolver, and names the cause apart.
  const oldCodex = { ...T, resolveEngine: () => ({ resolved: "/opt/codex", version: "0.162.0" }) };
  const r = runRequirements({ ...BASE, ...codexOwn, CODEX_API_KEY: "k" }, oldCodex).find((x) => x.name === "CLEAROTRON_WEB_RESEARCH");
  assert.deepEqual([r.present, r.cause], [false, "codex-model"]);
  assert.match(r.why, /0\.162\.0/);
  // Claude's version is not Codex's.
  assert.equal(webResearchCapability({ service: "own", engine: "anthropic-agent", env: { CLEAROTRON_AI_BILLING: "api-key", ANTHROPIC_API_KEY: "k" }, engineVersion: "0.1.0" }).ok, true);
});

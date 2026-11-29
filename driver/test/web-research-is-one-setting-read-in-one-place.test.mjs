// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WEB RESEARCH IS ONE SETTING, READ IN ONE PLACE (web-research.mjs).
//
// The installation names its service; an installation that names none has chosen none, and nothing chooses for it: a
// clearance that needs the web half is refused with what to set, and a Knockout runs its register half. What each
// service can run here is decided from the engine and its billing route, never from which keys are present, and the
// check places no search. The run door and the run's record read the same answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installWebResearch, notChosenRefusal, researchDoor, webResearchCapability, OWN_SEARCH_STILL_PERPLEXITY, WEB_RESEARCH_SETTING, WEB_RESEARCH_SERVICES } from "../web-research.mjs";
import { preflightResearchCredential } from "../driver.config.mjs";
import { policyFor } from "../search-policy.mjs";
import { readRunChoices, recordRunChoices, researchForRun, RunChoiceUnavailable } from "../engine/run-choices.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

test("the setting names one of two services; unset chooses none; anything else is no service", () => {
  assert.deepEqual(WEB_RESEARCH_SERVICES, ["own", "perplexity"]);
  assert.deepEqual(installWebResearch({}), { service: null, chosen: false, unset: true });
  assert.deepEqual(installWebResearch({ [WEB_RESEARCH_SETTING]: "  " }), { service: null, chosen: false, unset: true });
  assert.deepEqual(installWebResearch({ [WEB_RESEARCH_SETTING]: " Own " }), { service: "own", chosen: true });
  assert.deepEqual(installWebResearch({ [WEB_RESEARCH_SETTING]: "perplexity" }), { service: "perplexity", chosen: true });
  assert.deepEqual(installWebResearch({ [WEB_RESEARCH_SETTING]: "google" }), { service: null, chosen: true, invalid: "google" });
});

test("a key is never what decides the service", () => {
  assert.deepEqual(installWebResearch({ PERPLEXITY_API_KEY: "k" }), { service: null, chosen: false, unset: true }, "a key present is not a choice");
  assert.equal(installWebResearch({ [WEB_RESEARCH_SETTING]: "own", PERPLEXITY_API_KEY: "k" }).service, "own", "a key present does not override the choice");
});

test("own search follows the engine's route; Perplexity needs its key; the check names settings, never values", () => {
  const cases = [
    [{ service: "own" }, true],
    [{ service: "own", env: { CLEAROTRON_AI_BILLING: "api-key", ANTHROPIC_API_KEY: "secret-value" } }, true],
    [{ service: "own", engine: "openai-agent" }, true],
    [{ service: "own", engine: "openai-agent", env: { CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "secret-value" } }, true],
    [{ service: "own", env: { CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_BEDROCK: "1" } }, false, /Amazon Bedrock has no web search/],
    [{ service: "own", env: { CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_VERTEX: "1" } }, false, /not proved through Google Vertex/],
    [{ service: "own", env: { CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_FOUNDRY: "1" } }, false, /not proved through Microsoft Foundry/],
    [{ service: "own", env: { CLEAROTRON_AI_BILLING: "cloud", ANTHROPIC_BASE_URL: "https://gw.example" } }, false, /not proved through a gateway/],
    [{ service: "own", engine: "probe-retired" }, false, /has no web search of its own/],
    [{ service: "own", env: { CLEAROTRON_AI_BILLING: "api-key" } }, false, /billing setting is refused/],
    [{ service: "perplexity", env: {} }, false, /PERPLEXITY_API_KEY is not set/],
    [{ service: "perplexity", env: { PERPLEXITY_API_KEY: "secret-value" } }, true],
    [{ service: "google" }, false, /names no service/],
  ];
  // A key held beside own search changes nothing: the next test shows own search passing without one.
  const KEY = { PERPLEXITY_API_KEY: "secret-value" };
  for (const [args, ok, why] of cases) {
    const r = webResearchCapability({ ...args, env: { ...(args.service === "own" ? KEY : {}), ...(args.env ?? {}) } });
    assert.equal(r.ok, ok, JSON.stringify(args));
    if (why) assert.match(r.why, why, JSON.stringify(args));
    assert.ok(!JSON.stringify(r).includes("secret-value"), "a value reached the answer");
  }
  assert.deepEqual(webResearchCapability({ service: "perplexity", env: {} }).missing, ["PERPLEXITY_API_KEY"]);
});

test("own search needs no Perplexity key; a part it did not run would need it, and the check would say which", () => {
  assert.deepEqual([...OWN_SEARCH_STILL_PERPLEXITY], [], "own search runs every part of a clearance's web research");
  assert.equal(webResearchCapability({ service: "own", env: {} }).ok, true, "no key, and own search runs");
  const r = webResearchCapability({ service: "own", env: {}, stillPerplexity: ["a part"] });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ["PERPLEXITY_API_KEY"]);
  assert.match(r.why, /still sends its a part to Perplexity/);
  assert.match(webResearchCapability({ service: "own", env: { CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_BEDROCK: "1" }, stillPerplexity: ["a part"] }).why, /Amazon Bedrock/,
    "a route with no search is named first: a key would not make it run");
});

test("the door checks the run's service, and the service handed in wins over the setting", () => {
  const p = policyFor("full-country-search");
  const KEY = { PERPLEXITY_API_KEY: "k" };
  assert.equal(researchDoor(p, { [WEB_RESEARCH_SETTING]: "own", ...KEY }).service, "own");
  assert.equal(researchDoor(p, { [WEB_RESEARCH_SETTING]: "own" }).service, "own", "own search needs no key");
  assert.throws(() => researchDoor(p, { [WEB_RESEARCH_SETTING]: "own", ...KEY, CLEAROTRON_AI: "openai-agent" }, { engine: "probe-retired" }), /probe-retired engine has no web search/,
    "the door judges the engine the run uses, not the one the environment names");
  assert.throws(() => researchDoor(p, { [WEB_RESEARCH_SETTING]: "own" }, { service: "perplexity" }), /missing PERPLEXITY_API_KEY/,
    "a run recorded on Perplexity is checked there, whatever the installation now says");
  assert.equal(researchDoor(p, { PERPLEXITY_API_KEY: "k" }, { service: "own" }).service, "own");
  assert.throws(() => researchDoor(p, { [WEB_RESEARCH_SETTING]: "own", CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_BEDROCK: "1" }),
    /own web search cannot run here .*Amazon Bedrock/);
  assert.throws(() => researchDoor(p, { [WEB_RESEARCH_SETTING]: "google" }), /names no web-research service/);
  // A NEW Knockout is refused like every search when its route cannot run (design, 2026-11-29); a RESUMED one keeps
  // its register half and discloses the web half it could not run, so a run already paid for still delivers.
  const bedrock = { [WEB_RESEARCH_SETTING]: "own", CLEAROTRON_AI_BILLING: "cloud", CLAUDE_CODE_USE_BEDROCK: "1" };
  assert.throws(() => researchDoor(policyFor("knockout-search"), bedrock), /own web search cannot run here .*Amazon Bedrock/,
    "a new Knockout on a route with no web search ran without its web half");
  assert.throws(() => researchDoor(policyFor("knockout-search"), { [WEB_RESEARCH_SETTING]: "perplexity" }), /missing PERPLEXITY_API_KEY/,
    "a new Knockout with Perplexity chosen and no key ran without its web half");
  const resumed = researchDoor(policyFor("knockout-search"), bedrock, { resuming: true });
  assert.equal(resumed.resumedWithoutWeb, true, "a resumed Knockout was refused, so a run already paid for would deliver nothing");
  assert.throws(() => researchDoor(p, bedrock, { resuming: true }), /own web search cannot run here/, "a resumed clearance is still refused: its grid is its answer");
});

test("an installation that names no service is refused every search by name, a Knockout's included, whatever key is set", () => {
  const KEY = { PERPLEXITY_API_KEY: "k" };
  // The owner's sentence for whoever administers the installation (his item 1375), then the setting by name for the log.
  const refusal = "[preflight] Choose a web research service in Clearotron setup before starting a clearance. (CLEAROTRON_WEB_RESEARCH is not set; nothing has been searched or spent)";
  assert.equal(notChosenRefusal(), refusal);
  for (const product of ["knockout-search", "global-preliminary-search", "multi-country-focus-search", "full-country-search"]) {
    assert.throws(() => researchDoor(policyFor(product), KEY), { message: refusal }, `${product}: a key present chose nothing`);
    assert.throws(() => researchDoor(policyFor(product), KEY, { service: null }), { message: refusal }, `${product}: a run recorded with none is refused too`);
  }
  assert.throws(() => researchDoor(null, KEY), { message: refusal }, "an order whose product its profile settles later is refused at once: no product runs without web research");
  assert.doesNotMatch(refusal, /PERPLEXITY_API_KEY/, "a key is not the choice, so the refusal never sends the reader to one");
  assert.throws(() => researchDoor(policyFor("knockout-search"), { [WEB_RESEARCH_SETTING]: "google" }), /names no web-research service/,
    "a setting that names no service is a fault every run is refused over");
});


test("the configuration's door never reads the setting: it checks the service it is handed, Perplexity when none is", () => {
  const p = policyFor("full-country-search");
  assert.throws(() => preflightResearchCredential(p, { [WEB_RESEARCH_SETTING]: "own" }), /missing PERPLEXITY_API_KEY/);
  assert.throws(() => preflightResearchCredential(p, {}, { service: "own" }), /nothing checked whether this installation can run it/,
    "own search with no capability check is never let through");
  assert.equal(preflightResearchCredential(p, {}, { service: "own", own: { ok: true } }).service, "own");
  assert.throws(() => preflightResearchCredential(p, {}, { service: "google" }), /not a web-research service/);
});

test("the run's record holds its service or that none was chosen, and a run recorded before the service keeps Perplexity", () => {
  const runDir = mkdtempSync(join(tmpdir(), "web-research-record-"));
  try {
    assert.equal(researchForRun(runDir), null, "no record, no service: the caller meets the installation's setting");
    assert.throws(() => recordRunChoices(runDir, { engine: "anthropic-agent", register: null, research: "google" }), /not a web-research service/);
    recordRunChoices(runDir, { engine: "anthropic-agent", register: null, research: "own" });
    assert.equal(readRunChoices(runDir).research, "own");
    assert.equal(researchForRun(runDir), "own");
    assert.equal(recordRunChoices(runDir, { engine: "anthropic-agent", register: null, research: "perplexity" }).written, false, "the record is never rewritten");
    writeFileSync(driverDir(runDir, "run-choices.json"), JSON.stringify({ schema: 1, engine: "anthropic-agent", register: null }));
    assert.equal(researchForRun(runDir), "perplexity");
    writeFileSync(driverDir(runDir, "run-choices.json"), JSON.stringify({ schema: 1, engine: "anthropic-agent", register: null, research: "google" }));
    assert.equal(readRunChoices(runDir).state, "unreadable", "a service this driver does not know is never read as either service");
    rmSync(driverDir(runDir, "run-choices.json"));
    assert.equal(recordRunChoices(runDir, { engine: "anthropic-agent", register: null, research: null }).research, null);
    const rec = readRunChoices(runDir);
    assert.ok(Object.hasOwn(rec, "research") && rec.research === null, "none chosen reads back as none, not as a record from before the service");
    assert.equal(researchForRun(runDir), null);
    rmSync(driverDir(runDir, "run-choices.json"));
    recordRunChoices(runDir, { engine: "anthropic-agent", register: null });
    assert.equal(Object.hasOwn(readRunChoices(runDir), "research"), false, "a caller that names no service records nothing about it");
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("a run whose service this runner cannot serve parks under its own kind", () => {
  const e = new RunChoiceUnavailable({ kind: "research", recorded: "own", machine: "perplexity", detail: "no web search", run: { codename: "probe" } });
  assert.deepEqual(e.dependency, { kind: "research", recorded: "own", machine: "perplexity", detail: "no web search" });
  assert.match(e.message, /started on the AI program's own web search, and this runner cannot serve it/);
  assert.match(new RunChoiceUnavailable({ kind: "research", recorded: "perplexity", run: null }).message, /started on the perplexity web research/);
});

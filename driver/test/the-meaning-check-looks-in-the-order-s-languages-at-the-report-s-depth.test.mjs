// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// THE MEANING CHECK LOOKS IN THE ORDER'S LANGUAGES, AT THE DEPTH ITS REPORT TYPE SETS.
//
// The order decides the languages: its markets, or on a worldwide order the account's markets, else the major
// markets, and the languages their buyers read. The report type decides the depth: a Knockout screens, a Global
// preliminary and an unticked Multi-country focus search check direct meanings, and a ticked Multi-country focus
// search or a Full country search asks each language for the meaning, the spelling of the sound and an established
// local name. The frame writes the questions; the floor checks only that every listed language has one for each ask.
// No register question comes from any of it.
//
// The policies below are in the shape a run freezes as `_driver/search-policy.json`; the orders in the shape of
// `_driver/instructed-scope.json` and the account profile. Invented names; no model and no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  meaningDepth, meaningMarkets, languagesOfMarkets, languageCoverageGaps, readMeaningLanguagePlan,
  MARKET_LANGUAGES, openMarkets, listSourceClause,
} from "../scope-languages.mjs";
import { meaningLanguagePlan } from "../meaning-language-plan.mjs";
import { BUYER_LANGUAGE_EVIDENCE } from "../../shared/jurisdiction-tables.mjs";
import { acceptMatterFrame, recordMatterFrame, MATTER_CONTEXT_FILE } from "../matter-frame-record.mjs";
import { meaningAnglesFromMatterContext } from "../connotation-search.mjs";
import { STAGES } from "../stages.mjs";
import { EU_MEMBERS, LABELS_OFFERED_BEFORE_THE_RULE } from "../../shared/jurisdiction-tables.mjs";
import { normalizeTerritory } from "../../providers/_shared/territory-codes.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";

// The four products' frozen policies, as runs saved them.
const POLICY = {
  knockout: { pipeline: "knockout", level: "knockout-search", components: { registerProbe: false, jxLanes: false, commonLawGrid: false } },
  global: { pipeline: "clearance", level: "global-preliminary-search", components: { registerProbe: false, jxLanes: false, commonLawGrid: true } },
  multiUnticked: { pipeline: "clearance", level: "multi-country-focus-search", components: { registerProbe: false, jxLanes: false, commonLawGrid: true } },
  multiTicked: { pipeline: "clearance", level: "multi-country-focus-search", components: { registerProbe: false, jxLanes: true, commonLawGrid: true } },
  full: { pipeline: "clearance", level: "full-country-search", components: { registerProbe: false, jxLanes: true, commonLawGrid: true } },
};
const names = (plan) => plan.languages.map((l) => l.language);

test("the report type sets the depth, read off the frozen policy", () => {
  assert.equal(meaningDepth(POLICY.knockout), "screen");
  assert.equal(meaningDepth(POLICY.global), "direct");
  assert.equal(meaningDepth(POLICY.multiUnticked), "direct");
  assert.equal(meaningDepth(POLICY.multiTicked), "deep");
  assert.equal(meaningDepth(POLICY.full), "deep");
  // A clearance with no web sweep has no meaning check to set a depth for, and an unreadable policy has none.
  assert.equal(meaningDepth({ pipeline: "clearance", components: { commonLawGrid: false } }), null);
  assert.equal(meaningDepth(null), null);
});

test("a worldwide order whose account default is 'Global' looks in the major markets' languages, the EU's members each", () => {
  // The saved shape of every delivered Global preliminary: worldwide, and an account whose default names no market.
  const plan = meaningLanguagePlan({ job: { geography: { mode: "worldwide" } }, profile: { defaultJurisdictions: ["Global"] }, searchPolicy: POLICY.global });
  assert.equal(plan.depth, "direct");
  assert.equal(plan.basis, "major");
  for (const l of ["English", "Spanish", "German", "French", "Polish", "Greek", "Bulgarian", "Irish", "Maltese", "Chinese", "Japanese"])
    assert.ok(names(plan).includes(l), `${l} is missing from a worldwide order's languages`);
  for (const m of EU_MEMBERS) assert.ok(plan.markets.includes(m), `the EU did not expand to ${m}`);
  assert.ok(!plan.markets.includes("EU"), "the EU stayed one market, so its members' languages were never asked");
  assert.deepEqual(plan.asks, ["meaning"]);
  // The same order with no stamp, whose scope the account's "Global" fills, reads the same.
  const unstamped = meaningLanguagePlan({ job: {}, profile: { defaultJurisdictions: ["Global"] }, searchPolicy: POLICY.knockout });
  assert.deepEqual(names(unstamped), names(plan));
  assert.equal(unstamped.depth, "screen");
});

test("a worldwide order on an account with markets looks in the account's markets", () => {
  const plan = meaningLanguagePlan({ job: { geography: { mode: "worldwide" } }, profile: { defaultJurisdictions: ["Japan", "Brazil"] }, searchPolicy: POLICY.global });
  assert.equal(plan.basis, "account");
  assert.deepEqual(names(plan), ["Japanese", "Portuguese"]);
});

test("a named order looks only in its own markets: regions expand, WIPO is no market, and one language serves several", () => {
  const plan = meaningLanguagePlan({ job: { jurisdictions: ["Benelux", "Switzerland", "WIPO"] }, searchPolicy: POLICY.multiUnticked });
  assert.equal(plan.basis, "order");
  assert.deepEqual(plan.markets, ["NL", "BE", "LU", "CH"]);
  assert.deepEqual(plan.languages.find((l) => l.language === "German").markets, ["BE", "LU", "CH"]);
  assert.deepEqual(plan.languages.find((l) => l.language === "French").markets, ["BE", "LU", "CH"]);
  assert.equal(plan.unlisted.length, 0);
});

test("a Full country search for Saudi Arabia asks Arabic for the meaning, the spelling of the sound and a local name", () => {
  const plan = meaningLanguagePlan({ job: { jurisdictions: ["Saudi Arabia"] }, searchPolicy: POLICY.full });
  assert.equal(plan.depth, "deep");
  assert.deepEqual(names(plan), ["Arabic"]);
  assert.deepEqual(plan.asks, ["meaning", "spelling", "local_name"]);
  assert.deepEqual(languageCoverageGaps(plan, []), [
    { language: "Arabic", ask: "meaning" }, { language: "Arabic", ask: "spelling" }, { language: "Arabic", ask: "local_name" },
  ]);
});

test("a market the table has no row for is kept and named, and left unnamed it is an open gap, never a refusal", () => {
  const { languages, unlisted } = languagesOfMarkets(meaningMarkets(["Germany", "Kosovo"]));
  assert.deepEqual(languages.map((l) => l.language), ["German"]);
  assert.deepEqual(unlisted, ["XK"]);
  const plan = meaningLanguagePlan({ job: { jurisdictions: ["Germany", "Kosovo"] }, searchPolicy: POLICY.multiUnticked });
  const german = [{ languages: ["German"], query: "zorbik Bedeutung" }];
  assert.deepEqual(languageCoverageGaps(plan, german), [], "a market nobody named a language for refused the frame");
  assert.deepEqual(openMarkets(plan, german), [{ market: "XK", ask: "meaning" }]);
  assert.deepEqual(openMarkets(plan, [...german, { languages: ["Albanian"], markets: ["XK"], query: "zorbik kuptimi" }]), []);
});

test("the dispatch says which markets supplied the list: the order's, the account's or the major markets", () => {
  const plan = (job, profile) => meaningLanguagePlan({ job, profile, searchPolicy: POLICY.global });
  assert.equal(listSourceClause(plan({ jurisdictions: ["Germany"] })), "The driver lists them from the order's markets");
  assert.equal(listSourceClause(plan({ geography: { mode: "worldwide" } }, { defaultJurisdictions: ["Japan"] })), "The order is worldwide, so the driver lists them from the account's markets");
  assert.equal(listSourceClause(plan({ geography: { mode: "worldwide" } }, { defaultJurisdictions: ["Global"] })), "The order is worldwide and the account names no markets, so the driver lists them from the major markets");
});

test("a language listed for its buyers rather than its official status carries its local-market evidence", () => {
  for (const [market, langs] of Object.entries(BUYER_LANGUAGE_EVIDENCE))
    for (const [language, evidence] of Object.entries(langs)) {
      assert.ok((MARKET_LANGUAGES[market] ?? []).includes(language), `${market} lists no ${language}, so its evidence explains nothing`);
      assert.ok(String(evidence).trim().length > 20, `${language} in ${market} is listed with no evidence`);
    }
  assert.ok(BUYER_LANGUAGE_EVIDENCE.US?.Spanish, "Spanish in the US is listed without evidence");
});

test("every market the order form offers has a row, or is a region the check expands", () => {
  const missing = [];
  for (const label of LABELS_OFFERED_BEFORE_THE_RULE) {
    const code = normalizeTerritory(label);
    const markets = meaningMarkets([label]);
    if (!markets.length || markets.some((m) => !MARKET_LANGUAGES[m])) missing.push(`${label} (${code})`);
  }
  for (const m of EU_MEMBERS) if (!MARKET_LANGUAGES[m]) missing.push(m);
  assert.deepEqual(missing, [], "an offered market reads no language, so its meaning would never be checked");
});

test("one question may answer for several languages, and a deep check owes each ask in each language", () => {
  const plan = meaningLanguagePlan({ job: { jurisdictions: ["Germany", "France", "Poland"] }, searchPolicy: POLICY.multiUnticked });
  assert.deepEqual(languageCoverageGaps(plan, [{ languages: ["german", "French", "Polish"], query: "zorbik meaning German French Polish" }]), []);
  const deep = { ...plan, depth: "deep", asks: ["meaning", "spelling", "local_name"] };
  const gaps = languageCoverageGaps(deep, [
    { languages: ["German", "French", "Polish"], ask: "meaning", query: "zorbik meaning German French Polish" },
    { languages: ["German"], ask: "spelling", query: "zorbik Schreibweise" },
  ]);
  assert.deepEqual(gaps, [
    { language: "German", ask: "local_name" },
    { language: "French", ask: "spelling" }, { language: "French", ask: "local_name" },
    { language: "Polish", ask: "spelling" }, { language: "Polish", ask: "local_name" },
  ]);
  assert.deepEqual(languageCoverageGaps(null, []), [], "a run with no frozen list owes nothing");
});

// ── The frame ──────────────────────────────────────────────────────────────────────────────────────────────

const PROSE = "The client sells insulated garden kneelers under ZORBIK through its own web shop and two garden centres; the frame reads the mark for those goods in the markets the order names. ".padEnd(320, " .");
const FRAME = (extra = {}) => ({ prose_body: PROSE, scope_basis: "instructed", scope_jurisdictions: ["DE", "FR"], excluded_jurisdictions: [],
  search_channels: [], meaning_angles: ["zorbik slang"], intake_asks: [], identified_classes: [], ...extra });
const PLAN = meaningLanguagePlan({ job: { jurisdictions: ["Germany", "France"] }, searchPolicy: POLICY.multiUnticked });

test("a frame that names no language for a market without a row is accepted, with the market kept as an open gap", () => {
  const plan = meaningLanguagePlan({ job: { jurisdictions: ["Germany", "Kosovo"] }, searchPolicy: POLICY.multiUnticked });
  const r = acceptMatterFrame(FRAME({ language_angles: [{ languages: ["German"], query: "zorbik Bedeutung" }] }), { meaningLanguages: plan });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.model.language_gaps_open, [{ market: "XK", ask: "meaning" }]);
  const named = acceptMatterFrame(FRAME({ language_angles: [{ languages: ["German"], query: "zorbik Bedeutung" }, { languages: ["Albanian"], markets: ["XK"], query: "zorbik kuptimi" }] }), { meaningLanguages: plan });
  assert.equal(named.model.language_gaps_open, undefined);
});

test("a frame that leaves a listed language without a question is refused, naming it; one that covers them is accepted", () => {
  const none = acceptMatterFrame(FRAME(), { meaningLanguages: PLAN });
  assert.equal(none.ok, false);
  assert.match(none.reason, /^matterframe_language_angles_missing: no language_angles entry for German \(meaning\), French \(meaning\)\./);
  const half = acceptMatterFrame(FRAME({ language_angles: [{ languages: ["German"], query: "zorbik Bedeutung" }] }), { meaningLanguages: PLAN });
  assert.match(half.reason, /French \(meaning\)/);
  assert.doesNotMatch(half.reason, /German/);
  const both = acceptMatterFrame(FRAME({ language_angles: [{ languages: ["German", "French"], query: "zorbik meaning German French" }] }), { meaningLanguages: PLAN });
  assert.equal(both.ok, true, both.reason);
});

test("an entry that is not one short query with its languages is refused, whatever the list", () => {
  for (const bad of [
    { languages: ["German"], query: "" },
    { languages: ["German"], query: "x".repeat(91) },
    { languages: [], query: "zorbik Bedeutung" },
    { languages: ["German"], ask: "etymology", query: "zorbik Bedeutung" },
  ]) {
    const r = acceptMatterFrame(FRAME({ language_angles: [bad] }), { meaningLanguages: null });
    assert.equal(r.ok, false, `accepted: ${JSON.stringify(bad)}`);
    assert.match(r.reason, /^matterframe_language_angle_unusable: 1 entry is not one short web query/);
  }
});

test("the language questions ride the Meaning angles line once each, after the frame's own, so the sweep runs them", () => {
  const r = acceptMatterFrame(FRAME({ language_angles: [
    { languages: ["German", "French"], query: "zorbik meaning German French" },
    { languages: ["French"], query: "Zorbik  SLANG" },   // the frame's own angle again, folded on the sweep's key
  ] }), { meaningLanguages: PLAN });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(meaningAnglesFromMatterContext(r.content), ["zorbik slang", "zorbik meaning German French"]);
  // A coined mark asserts none for its own angles and still carries the language questions.
  const coined = acceptMatterFrame(FRAME({ meaning_angles: [], meaning_angles_none: true,
    language_angles: [{ languages: ["German", "French"], query: "zorbik meaning German French" }] }), { meaningLanguages: PLAN });
  assert.equal(coined.ok, true, coined.reason);
  assert.deepEqual(meaningAnglesFromMatterContext(coined.content), ["zorbik meaning German French"]);
  // With neither, the line still reads `none`, as it always did.
  const bare = acceptMatterFrame(FRAME({ meaning_angles: [], meaning_angles_none: true }), { meaningLanguages: null });
  assert.match(bare.content, /^Meaning angles: none$/m);
});

test("a run with no frozen list is framed and accepted as before", () => {
  const r = acceptMatterFrame(FRAME(), { meaningLanguages: null });
  assert.equal(r.ok, true, r.reason);
  assert.match(r.content, /^Meaning angles: zorbik slang$/m);
  assert.equal(r.model.language_angles, undefined);
});

test("the recorded path reads the frozen list, refuses a gap, and a repair turn that omits the questions keeps them", () => {
  const d = mkdtempSync(join(tmpdir(), "meaning-languages-"));
  try {
    mkdirSync(driverDir(d), { recursive: true });
    writeFileSync(paths(d).meaningLanguages, JSON.stringify({ schema: 1, ...PLAN }));
    assert.deepEqual(readMeaningLanguagePlan(paths(d).meaningLanguages)?.languages, PLAN.languages);
    const refused = recordMatterFrame(d, FRAME());
    assert.equal(refused.written, null);
    assert.match(String(refused.refused), /^matterframe_language_angles_missing/);
    const ok = recordMatterFrame(d, FRAME({ language_angles: [{ languages: ["German", "French"], query: "zorbik meaning German French" }] }));
    assert.ok(ok.written, String(ok.refused));
    assert.equal(ok.language_angles, 1);
    // A repair turn about the channels alone: the questions are kept, not deleted.
    const repair = recordMatterFrame(d, { ...FRAME(), search_channels: ["example.com"] });
    assert.ok(repair.written, String(repair.refused));
    assert.match(readFileSync(join(d, MATTER_CONTEXT_FILE), "utf8"), /^Meaning angles: zorbik slang; zorbik meaning German French$/m);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("the frame's dispatch lists the order's languages and depth, and a run with no list is dispatched as before", () => {
  const message = (languagePlan) => STAGES["matter-frame"].message({ paths: {}, job: { marks: ["ZORBIK"] }, profile: null, exclusionSeed: [], searchPolicy: null, languagePlan });
  const deep = meaningLanguagePlan({ job: { jurisdictions: ["Saudi Arabia"] }, searchPolicy: POLICY.full });
  const withPlan = message(deep);
  assert.match(withPlan, /The driver lists them from the order's markets: Arabic \(SA\)\./);
  assert.match(withPlan, /how that buyer would spell its sound \(`spelling`\)/);
  assert.match(withPlan, /Every listed language needs an entry for each ask\./);
  assert.match(withPlan, /With `language_angles` they are the whole meaning sweep/);
  const legacy = message(null);
  assert.doesNotMatch(legacy, /language_angles/);
  assert.match(legacy, /a word's meaning in another language is asked only where the frame says that market matters/);
  const direct = message(PLAN);
  assert.match(direct, /This report checks direct or near-direct meanings/);
  assert.match(direct, /an `ask` of `meaning`, and one short web query/);
});

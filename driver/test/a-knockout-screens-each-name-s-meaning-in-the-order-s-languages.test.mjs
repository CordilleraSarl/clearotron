// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A KNOCKOUT SCREENS EACH NAME'S MEANING IN THE ORDER'S LANGUAGES, INSIDE THE NAME'S OWN WEB SEARCH.
//
// The driver freezes the order's languages at intake (scope-languages.mjs); the frame writes each name's meaning
// checks; the plan carries them; the name's grid runs them as meaning queries in the same call as its listings, so
// their answers land in the payload the rating reads. No register question is added, and a run with no frozen list
// frames, searches and rates as it did. Invented names; no model and no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptKnockoutFrame, recordKnockoutFrame, meaningChecksDefect } from "../knockout-frame-record.mjs";
import { knockoutGridSpec, meaningChecksLine, MEANING_CHECKS_READ, meaningQueriesOf } from "../stages-knockout.mjs";
import { meaningLanguagePlan } from "../meaning-language-plan.mjs";
import { validateGridSpec, connotationQueriesOf } from "../../providers/perplexity/src/core.js";
import { dictatedSearches } from "../engine/mcp/own-search.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";

const POLICY = { pipeline: "knockout", level: "knockout-search", components: { registerProbe: false, jxLanes: false, commonLawGrid: false } };
const PLAN = meaningLanguagePlan({ job: { jurisdictions: ["Germany", "Poland"] }, searchPolicy: POLICY });
const MARK = (extra = {}) => ({ ref: null, name: "VELTRIN", classes: [9, 42], beltAndBraces: [35], classesPlain: "Software, and software services.",
  contextFraming: "The name of the tool itself.", useKind: "software app", places: ["web", "example.com"], alternatives: [], priorKnowledge: null, priority: 1, ...extra });
const CALL = (mark) => ({ scope_note: "An invented batch of one name, classes 9 and 42.", schema: 1,
  batch: { productContext: "A software tool for invented test data.", inUseAs: "a software product or app", useKind: "software app", umbrellaBrandNote: null, executionOrder: ["VELTRIN"], families: [["VELTRIN"]] },
  marks: [mark] });
const CHECKS = [{ languages: ["German", "Polish"], query: "veltrin meaning German Polish" }];

test("a Knockout's languages come from the order, at the screen depth", () => {
  assert.equal(PLAN.depth, "screen");
  assert.deepEqual(PLAN.languages.map((l) => l.language), ["German", "Polish"]);
  assert.deepEqual(PLAN.asks, ["meaning"]);
});

test("a fresh frame that leaves a listed language unchecked is refused, naming the name and the language", () => {
  const none = acceptKnockoutFrame(CALL(MARK()), { meaningLanguages: PLAN });
  assert.equal(none.ok, false);
  assert.equal(none.reason, "knockoutframe_meaning_checks_missing:VELTRIN — no meaning check for German, Polish. Every language the dispatch lists needs one, and one query may answer for several.");
  const ok = acceptKnockoutFrame(CALL(MARK({ meaningChecks: CHECKS })), { meaningLanguages: PLAN });
  assert.equal(ok.ok, true, ok.reason);
  assert.deepEqual(ok.model.marks[0].meaningChecks, CHECKS, "the plan does not carry the checks the grid runs");
});

test("a saved answer, or a run with no frozen list, frames as it ran", () => {
  assert.equal(acceptKnockoutFrame(CALL(MARK()), { meaningLanguages: null }).ok, true);
  assert.equal(acceptKnockoutFrame(CALL(MARK({ spellings: ["VELTRIN"] })), { saved: true, meaningLanguages: PLAN }).ok, true);
});

test("a check that is not one short query with its languages is refused, list or none", () => {
  assert.match(String(meaningChecksDefect("VELTRIN", "German", null)), /must be a list of \{languages, query, markets \(optional\)\}$/);
  for (const bad of [{ languages: ["German"], query: "" }, { languages: [], query: "veltrin Bedeutung" }, { languages: ["German"], query: "x".repeat(91) }])
    assert.match(String(meaningChecksDefect("VELTRIN", [bad], null)), /^knockoutframe_meaning_checks:VELTRIN — 1 meaning check is not one short web query/);
  assert.equal(meaningChecksDefect("VELTRIN", undefined, null), null);
});

test("the name's grid runs its meaning checks in the same call, once each, and a plan without them dictates the grid it always did", () => {
  const out = "/tmp/never-written.md";
  const spec = knockoutGridSpec({ ...MARK({ meaningChecks: [...CHECKS, { languages: ["Polish"], query: "Veltrin  MEANING german polish" }] }), spellings: ["VELTRIN"] }, {}, { outputPath: out });
  assert.deepEqual(spec.connotation, { queries: ["veltrin meaning German Polish"] });
  assert.doesNotThrow(() => validateGridSpec(spec), "the grid refuses a spec carrying meaning queries beside its cells");
  // BOTH WEB-RESEARCH SERVICES run them: the research service reads the spec's meaning queries, and the run's own AI
  // program dictates each as a general-web search beside the name's cells.
  assert.deepEqual(connotationQueriesOf(spec), ["veltrin meaning German Polish"]);
  assert.deepEqual(dictatedSearches(spec).filter((s) => s.meaning).map((s) => [s.query, s.site]), [["veltrin meaning German Polish", null]]);
  const legacy = knockoutGridSpec({ ...MARK(), spellings: ["VELTRIN"] }, {}, { outputPath: out });
  assert.equal("connotation" in legacy, false);
  assert.deepEqual(meaningQueriesOf({}), []);
});

test("the frame is told the languages, and the rating is told where their answers are, only on a run that has them", () => {
  const line = meaningChecksLine(PLAN);
  assert.match(line, /in the languages of the order's markets\. The driver lists them from the order's markets: German \(DE\); Polish \(PL\)\./);
  assert.match(line, /A Knockout is a quick screen: look for an obvious local meaning that would change the go\/no-go advice\./);
  assert.equal(meaningChecksLine(null), "");
  assert.match(MEANING_CHECKS_READ, /under `extras\.pr_risk`/);
  assert.match(MEANING_CHECKS_READ, /Treat a language the results did not address as unchecked\.$/);
});

test("the recorded path reads the frozen list: a gap is refused and journalled, the covered frame is written", () => {
  const d = mkdtempSync(join(tmpdir(), "ko-meaning-"));
  try {
    mkdirSync(driverDir(d), { recursive: true });
    writeFileSync(paths(d).meaningLanguages, JSON.stringify({ schema: 1, ...PLAN }));
    const refused = recordKnockoutFrame(d, CALL(MARK()));
    assert.equal(refused.written, null);
    assert.match(String(refused.refused), /^knockoutframe_meaning_checks_missing:VELTRIN/);
    const ok = recordKnockoutFrame(d, CALL(MARK({ meaningChecks: CHECKS })));
    assert.ok(ok.written, String(ok.refused));
    const plan = JSON.parse(readFileSync(ok.written.plan ?? ok.written, "utf8"));
    assert.deepEqual(plan.marks[0].meaningChecks, CHECKS);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

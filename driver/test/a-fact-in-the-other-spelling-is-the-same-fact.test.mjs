// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FACT IN THE OTHER SPELLING IS THE SAME FACT.
//
// `licence` and `license` name one relationship. A report may use one spelling and the run's own material about the
// party the other, in the singular or the plural, and the party-fact check must read them as agreeing, in both
// directions, or a report that says what its source says is delivered with a contradiction against it. Only the
// spelling is folded: a relationship the source does not hold is still flagged, and so is one the source holds only
// about a different party. Every party, page and sentence below is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { partyFactSources, partyFactViolations, partyFactMessage } from "../party-facts.mjs";
import { partyFactChecks, runLint } from "../predelivery-lint.mjs";

const PARTY = "Quillmere Biologics SA";
const OTHER = "Harrowgate Assays GmbH";

/** A grid whose entries about the party say `words`, and optionally one entry about another party. */
const grid = (words, other = null) => ({ cells: [{ term: "quillmere", platform: "web", status: "searched", candidates: [
  { title: `Quillmere Biologics — ${words} of its enzyme assay platform`, url: "https://example.test/q1" },
  { title: "Quillmere Biologics SA, Basel", url: "https://example.test/q2" },
  ...(other ? [{ title: `${OTHER} — ${other} of laboratory instruments`, url: "https://example.test/h1" }] : []),
] }], extras: [], gaps: [] });

const flag = (text, g) => partyFactViolations({ paragraphs: [{ heading: "Finding 1", text }], partyNames: [PARTY],
  sources: partyFactSources({ grid: g, records: new Map() }) });

test("the fixture can judge: the party's own entries are read as its descriptive corpus", () => {
  const s = partyFactSources({ grid: grid("license and distribution"), records: new Map() });
  assert.equal(s.haveDescriptive, true);
  assert.ok(s.descriptive.has("license") && s.descriptive.has("assay"));
});

test("either spelling in the report agrees with either spelling in the source, singular or plural", () => {
  const pairs = [["license", "licence"], ["licence", "license"], ["licenses", "licence"], ["licences", "license"],
    ["license", "license"], ["licence", "licence"]];
  for (const [source, report] of pairs) {
    const g = grid(`${source} and distribution`);
    // The relationship named as a kind, and named inside an agreement the check reads as a claimed term.
    assert.deepEqual(flag(`${PARTY} holds a ${report} for the enzyme assay platform.`, g), [],
      `source "${source}", report "${report}": the relationship was read as a different one`);
    assert.deepEqual(flag(`${PARTY} signed a ${report} agreement for the enzyme assay platform.`, g), [],
      `source "${source}", report "${report}": the agreement's term was read as unsourced`);
  }
});

test("a plural in the report agrees with the other spelling in the source", () => {
  for (const [source, report] of [["license", "licences"], ["licence", "licenses"], ["licences", "licenses"]]) {
    assert.deepEqual(flag(`${PARTY} focuses on ${report} of its enzyme assay platform.`, grid(`${source} and distribution`)), [],
      `source "${source}", report "${report}": the plural was read as unsourced`);
  }
});

test("NEGATIVE CONTROL: a relationship the source does not hold is still a contradiction", () => {
  for (const report of ["licence", "license"]) {
    const v = flag(`${PARTY} holds a ${report} for the enzyme assay platform.`, grid("partnership and spin-off"));
    const c = v.find((x) => x.shape === "contradicted");
    assert.ok(c, `report "${report}" against a partnership source was not flagged (got ${JSON.stringify(v)})`);
    assert.deepEqual(c.terms, [report]);
    assert.match(partyFactMessage(c), /partnership\/spin-off/, "the message must name what the source says");
  }
});

test("NEGATIVE CONTROL: the spelling held about a DIFFERENT party does not source this one", () => {
  const v = flag(`${PARTY} holds a licence for the enzyme assay platform.`, grid("partnership", "license and supply"));
  const c = v.find((x) => x.shape === "contradicted");
  assert.ok(c, `another party's license silenced the contradiction (got ${JSON.stringify(v)})`);
  assert.match(partyFactMessage(c), /source says partnership\)/, "only this party's entries are the source");
});

test("a relationship the source holds in one spelling is named once, in the spelling the source uses", () => {
  const v = flag(`${PARTY} announced a manufacturing agreement for the enzyme assay platform.`, grid("license and partnership"));
  const c = v.find((x) => x.shape === "contradicted");
  assert.ok(c, `no contradiction flagged (got ${JSON.stringify(v)})`);
  assert.match(c.frame, /\blicense\b/);
  assert.doesNotMatch(c.frame, /licence/, "the source's relationship was listed twice, once in each spelling");
});

// ── THE DELIVERY PATH: the same check at the lint seam and in the lint a delivery reads ───────────────────────

const report = (word) => `## Finding 1\n\n${PARTY} holds a ${word} for the enzyme assay platform, and the ${word} covers its kits.\n`;

test("at the lint seam, a report in the other spelling passes, and a real departure still fails", () => {
  const agrees = partyFactChecks({ text: report("licence"), clientPartyName: PARTY, grid: grid("license and distribution"), records: new Map() });
  assert.deepEqual(agrees.map((c) => [c.id, c.pass]), [["party-fact-sourcing", true]]);
  const departs = partyFactChecks({ text: report("licence"), clientPartyName: PARTY, grid: grid("partnership"), records: new Map() });
  assert.deepEqual(departs.map((c) => [c.id, c.pass, c.family]), [["party-fact-sourcing:contradicted:licence", false, "party-fact"]]);
});

test("in the delivery lint, the other spelling raises no party-fact failure, and a real departure still does", () => {
  const lint = (g) => runLint({ reportMd: report("licence"), clientPartyName: PARTY, commonLawGrid: g, recordsByUri: new Map(),
    searchedNames: ["QUILLMERE"], headerName: "QUILLMERE", ratedNames: ["QUILLMERE"] });
  assert.equal(lint(grid("license and distribution")).failures.some((f) => f.family === "party-fact"), false,
    "a report that agrees with its source in the other spelling was delivered with a party-fact failure");
  assert.ok(lint(grid("partnership")).failures.some((f) => f.id === "party-fact-sourcing:contradicted:licence"),
    "a real departure from the source no longer reaches the delivery lint");
});

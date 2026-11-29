// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// -6 — the RESEARCH credential refuses BEFORE the spend, for every product that searches the web, a Knockout included
// (design, 2026-11-29: no search runs without its web research).
//
// The defect this closes is not a wrong answer, it is a paid one: a clearance with no PERPLEXITY_API_KEY
// used to run every register stage, reach the common-law grid, and get an ERROR string back per call
// (`research` in perplexity-server.mjs — `if (!API_KEY) return "ERROR: PERPLEXITY_API_KEY not set`). The
// failure was correct and the spend before it was avoidable.
//
// WHAT IS EASY TO GET WRONG HERE, and what most of this file is about: the refusal must NOT be gated on
// `pipeline === "clearance"`. `clearance-register-only` is a clearance that carries `commonLawGrid: false`
// and reads no research credential at all — refusing it would break a working lane in the expensive
// direction, and it would look right. Whether the product searches the web is the predicate (search-policy.mjs
// `hasWebResearch`, which the door restates); both directions are asserted below. A Knockout used to run its register
// half without the key and disclose the half it skipped; it is refused now, before anything is spent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { preflightResearchCredential, RESEARCH_PROVIDERS } from "../driver.config.mjs";
import { policyFor, ORDERABLE_PRODUCTS, PRODUCT_POLICIES, hasWebResearch } from "../search-policy.mjs";

// A value no other token in this file, or in the adapter's own label, can collide with. A short
// sentinel ("x") once passed a no-leak assertion because the letter appears in "Perplexity" — the
// assertion held for the wrong reason. Distinctive on purpose.
const SECRET = "pplx-NOT-A-REAL-KEY-8b3f1d6a2c9e4407";
const withKey = { PERPLEXITY_API_KEY: SECRET };
const noKey = {};

const grid = (p) => policyFor(p)?.components?.commonLawGrid === true;

test("every orderable product carrying commonLawGrid refuses without the credential", () => {
  const carriers = ORDERABLE_PRODUCTS.filter(grid);
  assert.ok(carriers.length >= 3,
    `expected the three clearance searches to carry commonLawGrid, found ${carriers.length}: ${carriers.join(", ")}`);
  for (const product of carriers) {
    assert.throws(() => preflightResearchCredential(policyFor(product), noKey),
      /PERPLEXITY_API_KEY/,
      `${product} carries commonLawGrid and must refuse before spending`);
  }
});

test("a Knockout is refused without the credential too: its web sweep is half its answer", () => {
  const knockouts = ORDERABLE_PRODUCTS.filter((p) => policyFor(p)?.pipeline === "knockout");
  assert.ok(knockouts.length >= 1, "fixture check: an orderable Knockout exists");
  for (const product of knockouts)
    assert.throws(() => preflightResearchCredential(policyFor(product), noKey), /PERPLEXITY_API_KEY/,
      `${product} would run its register half and skip its web sweep`);
});

test("every orderable product searches the web, and the door keys on exactly the products search-policy names", () => {
  for (const product of ORDERABLE_PRODUCTS) assert.equal(hasWebResearch(policyFor(product)), true, product);
  // The door restates the predicate because it imports no product registry; for every row, live or retired, the two
  // must agree, so the door can never check a product the policy says searches nothing, or skip one it says searches.
  for (const [product, policy] of Object.entries(PRODUCT_POLICIES))
    assert.equal(preflightResearchCredential(policy, withKey).checked, hasWebResearch(policy), product);
});

// THE EXPENSIVE-DIRECTION CASE. A register-only clearance is a clearance, so the obvious predicate
// (`pipeline === "clearance"`) refuses it — for a credential it never reads, on a lane that works today.
test("a register-only clearance is NOT refused, though its pipeline is clearance", () => {
  const policy = policyFor("clearance-register-only");
  assert.equal(policy?.pipeline, "clearance", "fixture check: this row is a clearance");
  assert.equal(policy?.components?.commonLawGrid, false, "fixture check: and it carries no grid");
  const r = preflightResearchCredential(policy, noKey);
  assert.equal(r.checked, false, "gating on the pipeline instead of the component would refuse this");
});

// THE RESUME CASE. `policyFor` answers from RETIRED_POLICIES too, so an archived Depth 4 / Depth 5
// re-entering the pipeline is caught here rather than falling through to the old late failure.
test("a RETIRED product carrying the grid is still refused — resumes reach this door", () => {
  for (const product of ["clearance", "clearance-jx"]) {
    const policy = policyFor(product);
    assert.ok(policy, `fixture check: ${product} is still answerable as a retired row`);
    assert.equal(policy.components.commonLawGrid, true, `fixture check: ${product} carries the grid`);
    assert.throws(() => preflightResearchCredential(policy, noKey), /PERPLEXITY_API_KEY/,
      `a resumed ${product} must refuse before spending, exactly as its live successor does`);
  }
});

test("the credential present ⇒ no refusal, and the door says it checked", () => {
  const r = preflightResearchCredential(policyFor("full-country-search"), withKey);
  assert.equal(r.checked, true);
  assert.deepEqual(r.missing, []);
});

// AN UNKNOWN PRODUCT IS AN UNKNOWN, NOT A CLEARANCE. This door may only ever move a failure earlier;
// inventing one for a product this build cannot name would be a new failure.
test("an unresolvable or absent policy does not fire the door", () => {
  for (const policy of [null, undefined, {}, { components: {} }, policyFor("no-such-product")])
    assert.equal(preflightResearchCredential(policy, noKey).checked, false);
});

// A `false` here would read as "checked and passed". The door states that it did not apply.
test("not-applicable is STATED, and names what it keyed on", () => {
  const r = preflightResearchCredential(policyFor("clearance-register-only"), noKey);
  assert.equal(r.checked, false);
  assert.equal(r.component, "webResearch");
  assert.equal(r.credEnv, null, "no credential was consulted, so none is claimed");
});

// The literal is what makes a check a HALF check the day a second variable arrives (). The
// door must read the adapter's own credEnv.
test("the variable comes from the adapter, not a literal in the door", () => {
  const r = preflightResearchCredential(policyFor("full-country-search"), withKey);
  assert.equal(r.credEnv, RESEARCH_PROVIDERS.perplexity.credEnv);
});

test("the refusal names the variable and never prints its value", () => {
  const msg = (() => {
    try { preflightResearchCredential(policyFor("global-preliminary-search"), noKey); return ""; }
    catch (e) { return String(e.message); }
  })();
  assert.match(msg, /PERPLEXITY_API_KEY/);
  assert.match(msg, /global-preliminary-search/, "the refusal names the product it refused");
  assert.ok(!msg.includes(SECRET), "a refusal must never carry a credential value");
  assert.match(msg, /Nothing has been searched or spent/, "and it says nothing was spent");
  assert.doesNotMatch(msg, /discloses the half it skipped/, "no lane is said to run without the key any more");
});

// The env it was HANDED, never the ambient one — preflightCredentials' own lesson, applied here
// before this door can repeat it.
test("the door reads the env it was handed, not process.env", () => {
  const had = process.env.PERPLEXITY_API_KEY;
  process.env.PERPLEXITY_API_KEY = SECRET;
  try {
    assert.throws(() => preflightResearchCredential(policyFor("full-country-search"), noKey),
      /PERPLEXITY_API_KEY/, "an ambient key must not satisfy a check on a candidate env");
  } finally {
    if (had === undefined) delete process.env.PERPLEXITY_API_KEY; else process.env.PERPLEXITY_API_KEY = had;
  }
});

// Whitespace is not a credential. `missingCredentials` trims, and this door inherits that by using it.
test("a whitespace-only credential is missing", () => {
  assert.throws(() => preflightResearchCredential(policyFor("full-country-search"), { PERPLEXITY_API_KEY: "   " }),
    /PERPLEXITY_API_KEY/);
});

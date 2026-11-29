// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE PAGES SAY WHICH SEARCHES NEED THE RESEARCH KEY, AND IT IS THE ANSWER THE RUN DOOR GIVES.
//
// A newcomer on a beta read four answers to one question (measured 2026-11-04): the install guide's
// settings block said the research key was required "for all four products", its own first section and
// setup said a Knockout search runs without it, the quickstart listed it with no exception, and the README
// said "a clearance" refuses without it. The quickstart's own first run is a Knockout search.
//
// THE ANSWER IS READ FROM THE DOOR, NOT TYPED. Each orderable product's policy is put to the preflight
// that refuses a run over a missing research key, with an empty environment. The ones it refuses are the
// searches the pages must call required, and the one it lets through is the exception they must name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ORDERABLE_PRODUCTS, policyFor } from "../search-policy.mjs";
import { preflightResearchCredential, RESEARCH_PROVIDERS } from "../driver.config.mjs";
import { productName } from "../products.mjs";
import { spell } from "../doc-constants.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (f) => readFileSync(join(ROOT, f), "utf8").replace(/\s+/g, " ");
const PAGES = ["README.md", "QUICKSTART.md", "INSTALL.md", "providers/README.md"];

function refusedWithoutTheKey(product) {
  try { preflightResearchCredential(policyFor(product), {}); return false; } catch { return true; }
}

const needs = ORDERABLE_PRODUCTS.filter(refusedWithoutTheKey);

// NO SEARCH RUNS WITHOUT ITS WEB RESEARCH, a Knockout search included (design, 2026-11-29). Where Perplexity runs it,
// every search needs its key; the AI program's own web search needs none. The pages used to say a Knockout ran without
// the key and disclosed the half it skipped; none may say so now.
test("the run door refuses every search without the research key where Perplexity runs the research", () => {
  assert.deepEqual(needs, [...ORDERABLE_PRODUCTS], "a search is let through without the research key");
  assert.equal(RESEARCH_PROVIDERS.perplexity.credEnv, "PERPLEXITY_API_KEY", "the research key is not the one the pages name");
});

test("every page that names the research key says every search needs web research, and none names an exception", () => {
  for (const page of PAGES) {
    const text = flat(page);
    assert.ok(text.includes("PERPLEXITY_API_KEY") || /Perplexity/.test(text), `${page} no longer names the research key`);
    assert.match(text, /every search/i, `${page} does not say every search needs web research`);
    assert.match(text, /own web search/i, `${page} does not name the AI program's own web search as the other service`);
    assert.doesNotMatch(text, /runs without it|three clearance searches/i, `${page} still says a search runs without the research key`);
    assert.doesNotMatch(text, /open-web half did not run|discloses the half it skipped/i, `${page} still says a Knockout skips its web half`);
  }
});

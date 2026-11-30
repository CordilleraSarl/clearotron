// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// ── — RULING, 2026-08-31: coverage is disclosed, never refused ─────────
//
// The owner, ordering from the portal on his own fresh install with a partial register wired:
//
//   "i cannot press the button for Global clearotron search. Why. it doesnt appear disabled, no message
//    etc - but i cant select it. The others i can."
//
// And the ruling: "we either need to enable it (with a caveat because of coverage — because a user
// could still run global and just be aware of the limitations) — I prefer that than switch it off."
//
// THE GATE WAS THE ONE PLACE THIS SYSTEM ANSWERED PARTIAL COVERAGE BY REMOVING THE PRODUCT. INSTALL.md
// states the opposite for every tier: "whatever the chosen register does not reach becomes a disclosed
// deferred coverage row rather than a silent gap". The engine already does exactly that, so the gate
// was refusing to SELL what the pipeline would happily RUN and disclose.
//
// BREAK MATRIX:
//   · a worldwide product is orderable on a partial register   → break: return the cause, arm 1 red
//   · register-cannot-count still refuses                      → break: fold it in, arm 2 red
//   · the disclosure names what IS covered                     → break: a fixed sentence, arm 3 red
//   · nothing to disclose where the register reaches all        → break: always disclose, arm 4 red
//   · the three coverage states stay apart                     → break: `covered ?? []`, arm 5 red
//   · the sentence is TRUE of the engine                       → break: nothing defers, arm 6 red
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { productAvailability, coverageDisclosure, UNAVAILABLE_NOTE, PRODUCT_POLICIES } from "../search-policy.mjs";
import { TURNAROUND_QUOTE, leversFromResolved, quoteEffort } from "../effort-model.mjs";
import { registerCoverageCause } from "../register-coverage.mjs";
import { PROMPT_TERRITORIES } from "../compose-read.mjs";
import { PRODUCTS } from "../products.mjs";
import { driverSource } from "./driver-source.mjs";

// A register reaching a real but partial set — the owner's case in shape if not in name.
const PARTIAL = ["United States", "European Union", "Germany", "France", "United Kingdom"];
const worldwide = PRODUCTS.find((p) => p.geography === "worldwide, and nothing else");
const oneCountry = PRODUCTS.find((p) => p.geography === "exactly one country");

test("arm 1 — a worldwide search is ORDERABLE on a register that reaches part of the world", () => {
  assert.ok(worldwide, "no product declares the worldwide geography — the fixture has rotted");
  // The cause is still COMPUTED. It has to be: it is what the disclosure is keyed on. What changed is
  // that computing it no longer removes the product.
  assert.equal(registerCoverageCause(worldwide.geography, PARTIAL), "register-not-worldwide",
    "premise: this register does not reach everything a reader can name");

  assert.equal(productAvailability(PRODUCT_POLICIES[worldwide.id], {
    registerTerritories: PARTIAL, geography: worldwide.geography,
  }), null, "the worldwide product is still removed on a partial register");
});

test("arm 2 — register-cannot-count is NOT covered by the ruling and still refuses", () => {
  // The issue rules it out in as many words: a register that cannot return counts cannot produce the
  // search's core output, which is a capability gap rather than a coverage one.
  const knockout = PRODUCTS.find((p) => PRODUCT_POLICIES[p.id]?.components?.registerProbe);
  assert.ok(knockout, "no product carries the register count probe — the fixture has rotted");
  assert.equal(productAvailability(PRODUCT_POLICIES[knockout.id], {
    registerCanCount: false, geography: knockout.geography,
  }), "register-cannot-count", "a capability gap was folded into the coverage ruling");
  assert.ok(UNAVAILABLE_NOTE["register-cannot-count"], "and it still has a sentence to say");
});

test("arm 3 — the disclosure names what IS covered, not only what is not", () => {
  const d = coverageDisclosure(worldwide.geography, PARTIAL);
  assert.ok(d, "a partial register discloses nothing at all");
  assert.deepEqual([...d.reached].sort(), [...PARTIAL].sort(),
    "the reader is not told which territories the register does reach");
  for (const name of PARTIAL) {
    assert.ok(d.note.includes(name), `the sentence does not name ${name} — "a reader choosing Signa `
      + `should see the eleven offices, not a sentence about the world"`);
  }
  assert.ok(d.note.includes(String(PARTIAL.length)) && d.note.includes(String(PROMPT_TERRITORIES.length)),
    "the sentence states neither figure, so a reader cannot weigh the choice");
  // The two construction rules every client-facing sentence in this file follows.
  assert.doesNotMatch(d.note, /CLEAROTRON_/, "an environment name reached a client-facing sentence");
  assert.doesNotMatch(d.note, /signa|clarivate|corsearch|euipo|uspto/i, "a vendor name reached a client-facing sentence");
  // NOT in the refusal map: every caller of productAvailability reads a key found there as a refusal,
  // which is the behaviour this ruling removes.
  assert.equal(UNAVAILABLE_NOTE["register-not-worldwide"] === d.note, false,
    "the disclosure is the refusal's sentence, so the two have been collapsed back together");
});

test("arm 4 — there is nothing to disclose where there is nothing to disclose", () => {
  assert.equal(coverageDisclosure(worldwide.geography, [...PROMPT_TERRITORIES]), null,
    "a register reaching everything a reader can name still carries a caveat");
  assert.equal(coverageDisclosure(oneCountry.geography, PARTIAL), null,
    "a one-country search carries the worldwide caveat");
});

test("arm 5 — the three coverage states stay apart", () => {
  // `null` is a register declaring no restriction, `undefined` is a server that did not say. Neither is
  // "reaches nothing", and `covered ?? []` anywhere on this path puts a caveat on a production box that
  // deliberately declares null.
  assert.equal(coverageDisclosure(worldwide.geography, null), null);
  assert.equal(coverageDisclosure(worldwide.geography, undefined), null);
  assert.equal(productAvailability(PRODUCT_POLICIES[worldwide.id], { registerTerritories: null, geography: worldwide.geography }), null);
  assert.equal(productAvailability(PRODUCT_POLICIES[worldwide.id], { geography: worldwide.geography }), null);
});

test("arm 6 — the promise the sentence makes is one the engine keeps", () => {
  // The lane rule: where a sentence changes MEANING, check it is TRUE of the
  // code before shipping it — a hint promising behaviour the engine lacks is worse than the old one.
  // The sentence promises that an unreached territory is DISCLOSED as deferred coverage rather than
  // reported as clear. Read at the two places that have to hold for that.
  const plan = readFileSync(fileURLToPath(new URL("../register-plan.mjs", import.meta.url)), "utf8");
  assert.match(plan, /deferred\.push\(\{\s*jurisdiction/,
    "resolveRegions no longer returns an uncovered jurisdiction as a deferred row, so the sentence is a lie");
  assert.match(plan, /uncoveredJurisdictionReason/, "and the deferred row no longer carries a reason");
  const ledger = readFileSync(fileURLToPath(new URL("../coverage-ledger.mjs", import.meta.url)), "utf8");
  assert.match(ledger, /deferred/, "the coverage ledger no longer knows the word the disclosure promises");
});

test("arm 7 — the menus say nothing about coverage and both review steps still do", () => {
  // THE RULE MOVED, SO THIS ARM MOVED WITH IT. It required all four doors to carry the coverage
  // sentence. The owner met the paragraph on a product row on 2026-09-18 and ruled it off the rows: it
  // is on no board, and it promises to defer a named territory the door now refuses outright. What
  // survives is the pair that matters — the review step before the spend, where "this is what you are
  // buying" is the question actually being asked.
  //
  // BOTH HALVES ARE ASSERTED, and that is the point of keeping one arm rather than deleting this and
  // adding another. A menu that starts talking again and a review step that goes quiet are opposite
  // failures of the same ruling, and neither is visible from the other's test.
  //
  // Read at source, because the failure is a door that never asks the question — there is nothing to
  // observe at runtime on a deployment whose register reaches everything.
  const at = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const menus = {
    "the portal's product menu": driverSource("portal-service.mjs"),
    "the MCP product menu": at("../../mcp-server/lib/options.mjs"),
  };
  for (const [door, src] of Object.entries(menus)) {
    assert.match(src, /coverageNote: null/, `${door} composes a coverage sentence onto a product row again`);
  }
  // PINNED ON THE FIELD, NOT ON THE ABSENCE OF A CALL. portal-service still calls coverageDisclosure for
  // its review step, so "does this file mention it" cannot tell the menu from the review step. The
  // count is what separates them: one call, and it is the reviewing one.
  const portal = driverSource("portal-service.mjs");
  assert.equal((portal.match(/coverageDisclosure\(/g) ?? []).length, 1,
    "the portal asks twice, so the menu is composing the sentence the ruling took off the row");
  // AND THE REVIEW STEPS STILL ASK. A client committing to a worldwide search on a partial register is
  // owed what it will reach, at the moment the money goes — the one place this sentence was never ruled
  // out of.
  for (const [door, src] of Object.entries({
    "the portal's review step": driverSource("portal-service.mjs"),
    "the MCP plan door": at("../../mcp-server/lib/plan.mjs"),
  })) {
    assert.match(src, /coverageDisclosure\(/, `${door} commits a client without saying what the register reaches`);
  }

  // AND NO DOOR SMUGGLES IT BACK IN AS A REFUSAL. `UNAVAILABLE_NOTE[cause]` is what every door renders
  // for a product it will not sell; a coverage key reappearing there would undo the ruling at the one
  // place a client reads.
  assert.equal(UNAVAILABLE_NOTE["register-not-worldwide"], undefined,
    "the worldwide coverage cause is back in the refusal map, so every caller reads it as a refusal again");
});

// ── D6 — RULING 2026-09-02: disclosure yes, in line with the picker ────
//
// The 08-31 ruling named only the worldwide cause, and I left `register-coverage` refusing and raised it
// as a question. D6 answers it: a coverage fact refuses nowhere. The picker offers a territory the
// register cannot reach and says so at the control, and a product refused for the same fact was the last
// place the two controls on one screen could still disagree.
test("D6 arm 1 — NO coverage cause refuses, on either gate, for any product", () => {
  // THE WHOLE MATRIX rather than the one product that happens to fire: this is a rule about a class of
  // cause, and an arm that checked one product would pass on a build that only fixed that one.
  const EU_ONLY = ["European Union"];
  for (const p of PRODUCTS) {
    assert.equal(productAvailability(PRODUCT_POLICIES[p.id], { registerTerritories: EU_ONLY, geography: p.geography }), null,
      `${p.name}: still refused for coverage on an EU-only register`);
  }
  // The causes are still COMPUTED and still two facts — what is gone is their power to remove a product.
  const oneCountry = PRODUCTS.find((p) => p.geography === "exactly one country");
  assert.equal(registerCoverageCause(oneCountry.geography, EU_ONLY), "register-coverage",
    "the cause stopped being computed, so the disclosure has nothing to key on");
});

test("D6 arm 2 — and the fact moved to the disclosure rather than disappearing", () => {
  const EU_ONLY = ["European Union"];
  const oneCountry = PRODUCTS.find((p) => p.geography === "exactly one country");
  const d = coverageDisclosure(oneCountry.geography, EU_ONLY);
  assert.ok(d, "a product that used to be refused for coverage now says nothing at all about it");
  assert.equal(d.cause, "register-coverage");

  // TWO FACTS, TWO SENTENCES. kept them apart because a client asking "why" would get the wrong
  // answer from the other one, and that survives the ruling — only the refusal did not.
  const worldwide = PRODUCTS.find((p) => p.geography === "worldwide, and nothing else");
  assert.notEqual(d.note, coverageDisclosure(worldwide.geography, EU_ONLY).note);

  // COUNTED AGAINST THE PRODUCT'S OWN VOCABULARY. A one-country search offers no regions, so a
  // denominator of 37 counts territories it cannot be pointed at — and the reader is choosing against
  // the set the picker offers, not the set the form knows.
  assert.deepEqual([...d.reached], [], "an EU-only register reaches no COUNTRY, and this says it does");
  assert.ok(!d.missing.includes("European Union"),
    "a region is being counted as missing from a search that cannot take one");

  // AND NO DOOR CAN RENDER EITHER AS A REFUSAL, which is the structural half.
  assert.equal(UNAVAILABLE_NOTE["register-coverage"], undefined);
  assert.equal(UNAVAILABLE_NOTE["register-not-worldwide"], undefined);
});

// ── D7 — RULING 2026-09-02: the quote is a FLAT 1.5–2.5 hours ──────────
//
// Ruled after I reported that the turnaround was "sized from the territories asked for, not the ones the
// register will reach". THAT REPORT WAS WRONG, and this arm is the measurement that says so — inherited
// from an earlier comment on the same issue and repeated by me without checking the one link it turns
// on. `run-quote.mjs` does pass the resolved territories into `leversFromResolved`; those levers reach
// `units`, `costBand` and `raw`. They do not reach the turnaround, which is keyed on the PIPELINE alone
// and has been the flat ruled range since.
//
// So the ruling describes the shipped state and there was nothing to remove. What it changes is that the
// behaviour is now RULED rather than incidental — so it gets an arm, on both copies of the model, which
// is the difference between "true today" and "cannot drift".
test("D7 — the turnaround is a flat ruled range and does not move with territories", () => {
  const bounds = TURNAROUND_QUOTE.clearance;
  assert.deepEqual({ ...bounds }, { lowHours: 1, highHours: 1 }, "the ruled clearance quote moved (ruling 2026-11-30: about an hour)");

  // THE PROPERTY, driven rather than read: same job, 1 territory to 37, one answer.
  const quotes = new Set();
  for (const n of [1, 2, 5, 12, 37]) {
    const territories = Array.from({ length: n }, (_, i) => `T${i}`);
    const levers = leversFromResolved({ pipeline: "clearance", components: { commonLawGrid: true }, caseLaw: false, territories });
    quotes.add(quoteEffort({ levers, names: 1, classes: 2, platforms: 4, density: "dense" }).turnaround);
  }
  assert.deepEqual([...quotes], ["about an hour"],
    `the turnaround varies with territory count: ${[...quotes].join(" | ")}`);

  // AND THE BROWSER'S COPY SAYS THE SAME NUMBER. The effort model exists twice and the parity test pins
  // the weights; this pins the one figure a client is quoted, because a browser that sized it from
  // territories would show a moving number beside a server that does not.
  const ui = readFileSync(fileURLToPath(new URL("../../portal-ui/src/contract/composerProduct.ts", import.meta.url)), "utf8");
  const block = ui.slice(ui.indexOf("export const TURNAROUND_QUOTE"), ui.indexOf("export const quoteBoundsFor"));
  assert.match(block, /clearance:\s*\{\s*lowHours:\s*1,\s*highHours:\s*1\s*\}/,
    "the browser quotes a different clearance range from the server");
  // ── PINNED TO THE PROPERTY, NOT TO THE PARAMETER'S SPELLING ────────────────────────────────────
  //
  // This matched the literal `(m: Machinery)`. The property it was protecting is that the browser's
  // bounds are keyed on the PIPELINE and on nothing else, so a territory count cannot reach them — and
  // the literal held that only while the parameter kept one spelling. It has since been narrowed to
  // `Pick<Machinery, 'pipeline'>`, which makes the property STRONGER: the parameter can no longer see a
  // territory at all, because the type does not carry one. Re-pinned rather than widened, because the
  // obvious repair here — dropping the assertion because the spelling moved — deletes the rule and
  // turns the light green.
  const sig = ui.slice(ui.indexOf("export const quoteBoundsFor"));
  const decl = sig.slice(0, sig.indexOf("\n\n"));
  assert.match(decl, /pipeline === 'knockout'/,
    "the browser's bounds are keyed on something other than the pipeline — territories can reach them again");
  assert.ok(!/territor/i.test(decl),
    "a territory is reachable from the browser's bounds again");
  // AND THE PARAMETER STILL ADMITS NO MORE THAN THE PIPELINE. Written as an alternation of the two
  // spellings that satisfy the rule, so a widening BACK to something that carries territories reds here
  // rather than passing because the body happens still to read `pipeline`.
  // An Urgent order reads its own ruled row (ruling 2026-11-25), so the parameter also carries `urgent`:
  // reviewed against this rule, and still no territory.
  assert.match(decl, /quoteBoundsFor = \(m: (?:Machinery|Pick<Machinery, 'pipeline'>|Pick<Machinery, 'pipeline' \| 'urgent'>)\)/,
    "the browser's bounds take a parameter that was not reviewed against this rule");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A FRAME THAT SAYS A STATED FACT WAS NOT GIVEN IS RECORDED WITH THE FACT'S SOURCE, AND NOTHING ELSE CHANGES.
// The loss this guards against began as a frame saying the brief gave no goods specification while its request named a
// product. Only an express statement that a fact was not given, on a field the order states, is a contradiction
// (design, 2026-11-27). One found is recorded with its field and source; the frame is accepted on its first call, its
// body is kept as written, and its structured lines show the order's own value, as they did before (design,
// 2026-11-29). Invented names; no model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contradictedStatedFacts, statedFactsOf } from "../stated-facts.mjs";
import { acceptMatterFrame, recordMatterFrame } from "../matter-frame-record.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";

const ORDER = { goods: "", rawRequest: "Mark: QUILLBRAE\nProduct: insulated garden kneelers\nSales channels: own web shop; two garden centres\n" };
const FACTS = statedFactsOf(ORDER);
const SAYS_NO_GOODS = "The client sells under QUILLBRAE. The brief gave no goods specification, so the frame reads the mark alone. ";
const AGREES = "The client sells insulated garden kneelers under QUILLBRAE, through its own shop. ";
const PARAMS = (prose) => ({ prose_body: prose.padEnd(320, " ."), scope_basis: "instructed", scope_jurisdictions: ["EU"],
  excluded_jurisdictions: [], search_channels: [], meaning_angles: [], meaning_angles_none: true, intake_asks: [], identified_classes: [] });
const SCOPE = { marks: ["QUILLBRAE"], classes: [20], jurisdictions: ["EU"] };
const EVENT = "matter-frame-contradicts-stated-fact";
const logOf = (d) => (existsSync(paths(d).run) ? readFileSync(paths(d).run, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

test("an express statement that no goods were given, on an order whose request names a product, is a contradiction", () => {
  assert.ok(FACTS, "the control: the order states facts");
  const [c, ...rest] = contradictedStatedFacts(SAYS_NO_GOODS, FACTS);
  assert.equal(rest.length, 0, "more than one contradiction was found");
  assert.equal(c?.field, "goods");
  assert.equal(c?.value, "insulated garden kneelers");
  assert.match(String(c?.source), /Product/, "the contradiction does not say where the fact was found");
});

test("a paraphrase, an extra channel, two different values or a true 'not given' is no contradiction", () => {
  for (const prose of [
    "The client sells garden kneelers that keep the knees warm, through its own shop and two garden centres.",   // paraphrase
    "It also sells on a marketplace the request does not name.",                                                  // an extra channel
    "The goods field and the request describe the product differently; both may be true.",                        // two values
  ]) assert.deepEqual(contradictedStatedFacts(prose, FACTS), [], `matched: ${prose}`);
  // A frame that says no goods were given, on an order that states none, says something true.
  assert.deepEqual(contradictedStatedFacts(SAYS_NO_GOODS, statedFactsOf({ rawRequest: "Mark: QUILLBRAE\n" })), []);
  assert.deepEqual(contradictedStatedFacts(SAYS_NO_GOODS, null), [], "an order with no record contradicted something");
});

test("a contradicting frame is accepted on its first call, keeps its body, and its goods line shows the order's value", () => {
  const said = acceptMatterFrame(PARAMS(SAYS_NO_GOODS), { instructedScope: SCOPE, statedFacts: FACTS });
  assert.equal(said.ok, true, `a contradicting body was refused, which costs the run a turn: ${said.reason}`);
  assert.deepEqual(said.contradicted.map(({ field, source }) => ({ field, source })), [{ field: "goods", source: FACTS.facts.find((f) => f.field === "description").source }]);
  assert.ok(said.content.includes(SAYS_NO_GOODS.trim()), "the frame's body was not kept as written");
  assert.match(said.content, /- \*\*Goods\/services:\*\* insulated garden kneelers — request: the “Product” line/, "the goods line does not show what the order states");
  // The control: a body that agrees records nothing, and its frame differs from the contradicting one only in the body.
  const agrees = acceptMatterFrame(PARAMS(AGREES), { instructedScope: SCOPE, statedFacts: FACTS });
  assert.equal(agrees.ok, true);
  assert.equal(agrees.contradicted, undefined, "a body that agrees with the order was recorded as contradicting it");
  assert.equal(said.content.replace(PARAMS(SAYS_NO_GOODS).prose_body, "<body>"), agrees.content.replace(PARAMS(AGREES).prose_body, "<body>"),
    "a contradiction changed the frame beyond its own body");
  // An order that names its own goods shows them, whatever the body says.
  const own = acceptMatterFrame(PARAMS(SAYS_NO_GOODS), { instructedScope: { ...SCOPE, goods: "garden kneelers" }, statedFacts: statedFactsOf({ goods: "garden kneelers" }) });
  assert.equal(own.ok, true);
  assert.deepEqual(own.contradicted.map((c) => c.source), ["order: the goods field"]);
  assert.match(own.content, /- \*\*Goods\/services:\*\* garden kneelers\n/);
});

test("through the recorder: written on the first call, with one run-log row naming the field and its source, and no value", () => {
  const d = mkdtempSync(join(tmpdir(), "frame-contradiction-"));
  const d2 = mkdtempSync(join(tmpdir(), "frame-contradiction-none-"));
  try {
    mkdirSync(driverDir(d), { recursive: true });
    writeFileSync(driverDir(d, "instructed-scope.json"), JSON.stringify(SCOPE));
    writeFileSync(paths(d).statedFacts, JSON.stringify(FACTS));
    const r = recordMatterFrame(d, PARAMS(SAYS_NO_GOODS));
    assert.ok(r.written, `a contradicting frame was refused: ${r.refused}`);
    const rows = logOf(d).filter((x) => x.event === EVENT);
    assert.equal(rows.length, 1, "the contradiction was not logged exactly once");
    assert.deepEqual(rows[0].contradictions, [{ field: "goods", source: FACTS.facts.find((f) => f.field === "description").source }]);
    assert.ok(!JSON.stringify(rows[0]).includes("kneelers"), "the log row carries the stated value, not only its field and source");
    // The controls: a body that agrees logs nothing, and a run whose order states nothing is written with no row.
    assert.ok(recordMatterFrame(d, PARAMS(AGREES)).written);
    assert.equal(logOf(d).filter((x) => x.event === EVENT).length, 1, "a body that agrees was logged as a contradiction");
    mkdirSync(driverDir(d2), { recursive: true });
    assert.ok(recordMatterFrame(d2, PARAMS(SAYS_NO_GOODS)).written, "a run whose order states nothing was refused");
    assert.equal(logOf(d2).filter((x) => x.event === EVENT).length, 0, "a true 'not given' was logged as a contradiction");
  } finally { rmSync(d, { recursive: true, force: true }); rmSync(d2, { recursive: true, force: true }); }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// What the order says about the product and how the name will be used reaches the writer, the reviewer and both Knockout
// stages in the order's own words, with where each was found; where the order says nothing, a line says so. Every order
// here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../run-record.mjs";
import { koPaths } from "../stages-knockout.mjs";
import { USE_PLACE_LABELS, requestFormFacts, statedFactsOf, writeStatedFacts } from "../stated-facts.mjs";
import { DISPATCH_EXTRA_BUILDERS as EXTRAS } from "../dispatch-extras.mjs";
import {
  CAMPAIGN_SHAPE_SOURCE, NO_PRODUCT_LINE, NO_USE_LINE, NO_USE_LINE_SHAPE_NOT_KEPT, ORDER_WORDS_CHARS, ORDER_WORDS_HEADING,
  knockoutOrderWordsBlock, orderWordsBlock, orderWordsOf, orderWordsSummary, writeOrderWords,
} from "../order-words.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const facts = (job) => (statedFactsOf(job)?.facts ?? []).map((f) => ({ ...f, whole: "stated-facts.json" }));

/** A run as intake leaves it: the scope, the request, the stated facts and this block's record. */
function intake(dir, job) {
  const P = paths(dir);
  mkdirSync(join(dir, "_driver"), { recursive: true });
  writeFileSync(P.instructedScope, JSON.stringify({ marks: ["VELMORA"], goods: job.goods ?? null }));
  if (job.rawRequest) writeFileSync(P.inboundRequest, job.rawRequest);
  writeStatedFacts(P, job);
  writeOrderWords(P, job, { level: "clearance" });
  return P;
}

test("a labelled use line is carried verbatim, with its source", () => {
  const block = orderWordsBlock({ facts: facts({ goods: "beer; cider", rawRequest: "Mark: VELMORA\nIntended use: on the front of the can, below the Quillan house mark\n" }) });
  const lines = block.split("\n");
  assert.equal(lines[0], ORDER_WORDS_HEADING);
  assert.equal(lines[1], '- the goods, order: the goods field: "beer; cider"');
  assert.equal(lines[2], '- the use, request: the “Intended use” line (line 2): "on the front of the can, below the Quillan house mark"');
  assert.equal(lines.length, 3, "the product and a use are stated: no absence line");
});

test("a use stated only inside the goods text is carried in that text, verbatim, and no field is said to state one", () => {
  const goods = "Lager sold as a single limited summer edition under the Quillan series name, not as a range of its own";
  const block = orderWordsBlock({ facts: facts({ goods }) });
  assert.ok(block.includes(`- the goods, order: the goods field: "${goods}"`));
  assert.ok(block.endsWith(NO_USE_LINE), "the absence line says only that no field or label states a use");
  assert.ok(!block.includes(NO_PRODUCT_LINE));
});

test("an order with no goods and no use gets both absence lines, and the summary reads it so", () => {
  const block = orderWordsBlock({ facts: facts({ rawRequest: "Please clear VELMORA in the EU.\nRegards" }) });
  assert.deepEqual(block.split("\n"), [ORDER_WORDS_HEADING, NO_PRODUCT_LINE, NO_USE_LINE]);
  assert.match(NO_PRODUCT_LINE, /No product stated/);
  assert.equal(orderWordsSummary({ facts: [] }).reads, "no product stated, and no use");
});

test("a long description is cut at a fixed length, the cut marked, and the line names the file with the whole text", () => {
  const long = `Tasting notes ${"of roasted barley and stone fruit ".repeat(60)}end`;
  const line = orderWordsBlock({ facts: [{ field: "description", value: long, source: "request: the “Product” line (line 3)", whole: "inbound-request.txt" }] }).split("\n")[1];
  assert.ok(line.startsWith(`- the product's description, request: the “Product” line (line 3): "${long.slice(0, ORDER_WORDS_CHARS)}"`));
  assert.ok(line.endsWith(` [cut at ${ORDER_WORDS_CHARS} of ${long.length} characters; the whole text is in inbound-request.txt]`));
  assert.ok(!line.includes("end\""), "the tail is not carried");
});

test("each label naming where or how the name will be used is read as the use, whole", async (t) => {
  for (const label of USE_PLACE_LABELS) {
    await t.test(label, () => {
      const written = label[0].toUpperCase() + label.slice(1);
      assert.deepEqual(requestFormFacts(`${written}: on the shelf edge`).map((f) => [f.field, f.value]), [["use", "on the shelf edge"]]);
      assert.deepEqual(requestFormFacts(`${written} of the series: on the shelf edge`), [], "a longer label is not this one");
    });
  }
  assert.deepEqual(requestFormFacts("Mode d’utilisation: sur l'étiquette").map((f) => f.field), ["use"], "a typographic apostrophe reads as a plain one");
  assert.deepEqual(requestFormFacts("Goods: beer | Where the name will appear: on the label").map((f) => [f.field, f.value]), [["goods", "beer"], ["use", "on the label"]], "a flattened form");
});

test("intake keeps the campaign shape, and every stage reads the same block from the run", () => {
  const dir = mkdtempSync(join(tmpdir(), "order-words-"));
  try {
    const job = { goods: "beer", campaignShape: "seasonal, twelve weeks,\n  under the Quillan house mark", rawRequest: "Product: VELMORA summer lager\n" };
    const P = intake(dir, job);
    const record = JSON.parse(readFileSync(P.orderWords, "utf8"));
    assert.deepEqual([record.level, record.campaign_shape], ["clearance", "seasonal, twelve weeks, under the Quillan house mark"]);
    const block = EXTRAS["synthesis-order-words"]({ paths: P, job: null });
    assert.equal(EXTRAS["refute-order-words"]({ paths: P }), block, "writer and reviewer read the same bytes");
    assert.deepEqual(block.split("\n"), [
      ORDER_WORDS_HEADING,
      `- the product's description, request: the “Product” line (line 1): "VELMORA summer lager"`,
      `- the goods, order: the goods field: "beer"`,
      `- the use, ${CAMPAIGN_SHAPE_SOURCE}: "seasonal, twelve weeks, under the Quillan house mark"`,
    ]);
    assert.equal(knockoutOrderWordsBlock(koPaths(dir)), block, "a Knockout reads the same block");
    assert.equal(knockoutOrderWordsBlock(undefined), "");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a saved run from before the record is read again from its order and request, and says it kept no campaign shape", () => {
  const dir = mkdtempSync(join(tmpdir(), "order-words-old-"));
  try {
    const P = paths(dir);
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(P.instructedScope, JSON.stringify({ goods: "cider" }));
    writeFileSync(P.inboundRequest, "Hello\nSales channels: farm shops\n");
    const words = orderWordsOf(dir);
    assert.deepEqual(words.facts.map((f) => [f.field, f.whole]), [["goods", join("_driver", "instructed-scope.json")], ["channels", "inbound-request.txt"]]);
    assert.equal(words.campaignShape, "not kept");
    assert.ok(orderWordsBlock(words).endsWith(NO_USE_LINE_SHAPE_NOT_KEPT));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a saved run that kept its order as accepted is read again from that order, its use field and campaign shape included", async () => {
  const { ACCEPTED_ORDER_FILE } = await import("../accepted-order.mjs");
  const dir = mkdtempSync(join(tmpdir(), "order-words-kept-"));
  try {
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(join(dir, "_driver", ACCEPTED_ORDER_FILE), JSON.stringify({ from: "intake", order: { goods: "cider", priorUse: "sold at the Quillan farm shop since 2019", rawRequest: "Hello\n" } }));
    const words = orderWordsOf(dir);
    assert.deepEqual(words.facts.map((f) => [f.field, f.source, f.whole]), [
      ["goods", "order: the goods field", join("_driver", ACCEPTED_ORDER_FILE)],
      ["use", "order: the prior or intended use field", join("_driver", ACCEPTED_ORDER_FILE)],
    ]);
    assert.equal(words.campaignShape, "not stated", "the kept order says whether it had a campaign shape");
    assert.deepEqual(orderWordsSummary(words).use_in_an_order_field, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("offline: the command reads a saved run and prints what code can see, never the words", () => {
  const dir = mkdtempSync(join(tmpdir(), "order-words-cli-"));
  try {
    intake(dir, { goods: "beer", rawRequest: "How the name will be used: on the tap handle of the Quillan bar\n" });
    const r = spawnSync(process.execPath, [join(repo, "scripts", "order-words-from-run.mjs"), "--run", dir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `order-words-from-run: a use stated in a field or under a label. Use under a request label 1, in an order field 0; product facts 1 (4 characters); campaign shape not stated; stated facts ${join("_driver", "stated-facts.json")}.`);
    assert.doesNotMatch(r.stdout, /tap handle|Quillan/);
    const b = spawnSync(process.execPath, [join(repo, "scripts", "order-words-from-run.mjs"), "--run", dir, "--block"], { encoding: "utf8" });
    assert.ok(b.stdout.includes(ORDER_WORDS_HEADING));
    assert.equal(spawnSync(process.execPath, [join(repo, "scripts", "order-words-from-run.mjs"), "--run", join(dir, "nowhere")], { encoding: "utf8" }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a fact decides nothing: only the block's own stages, intake and the offline command read it", () => {
  const importers = execFileSync("git", ["grep", "-l", "-E", String.raw`from "\.\.?/(driver/)?order-words\.mjs"|from "\.\./driver/order-words\.mjs"`, "--", "*.mjs"], { cwd: repo, encoding: "utf8" })
    .trim().split("\n").filter((f) => !f.includes("/test/")).sort();
  assert.deepEqual(importers, ["driver/dispatch-extras.mjs", "driver/pipeline-knockout.mjs", "driver/pipeline.mjs", "driver/stages-knockout.mjs", "scripts/order-words-from-run.mjs"]);
});

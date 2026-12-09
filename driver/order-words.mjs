// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// order-words.mjs — WHAT THE ORDER SAYS ABOUT THE PRODUCT AND HOW THE NAME WILL BE USED, IN ITS OWN WORDS, as a block in the
// messages that rate and review on both levels.
//
// The matter frame restates the order, and a restatement can drop a fact the order gave (stated-facts.mjs). This block
// carries what the order states as it states it: every stated fact with its source (stated-facts.mjs), and the order's
// campaign shape field, its own words for how the mark will be deployed. Nothing here restates, summarises or sorts a use
// into kinds: whether a use is a title, a series or a campaign is the reader's judgment. Whitespace is folded to single
// spaces so each fact stays one line; no word changes.
//
// AN ABSENCE IS A LINE. An order that states no product, or nothing about how the name will be used, in a field or under a
// label, gets a line saying so, naming what was read. A use stated only in prose inside the goods or description text is
// carried in that text, and the absence line says only that no field or label states one.
//
// LONG TEXT is cut at a fixed length, the cut is marked, and the line names the run's file holding the whole text.
//
// Read only by the block and the run's record of it (order-words.json, written at intake): no code reads it to decide
// anything.
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { driverDir, paths } from "./run-record.mjs";
import { ACCEPTED_ORDER_FILE, readAcceptedOrder } from "./accepted-order.mjs";
import { STATED_FIELDS, statedFactsOf } from "./stated-facts.mjs";

// The heading is design's draft wording, character for character.
export const ORDER_WORDS_HEADING = "What the order says about the product and how the name will be used, in the order's own words, each with where it was found. Where the order does not say, this says so.";
export const ORDER_WORDS_CHARS = 1500;
export const CAMPAIGN_SHAPE_SOURCE = "order: the campaign shape field";
export const NO_PRODUCT_LINE = "- No product stated in a field or under a label: the order has no goods field, and its request no product, description or goods label.";
export const NO_USE_LINE = "- No use stated in a field or under a label: the order has no prior or intended use field and no campaign shape field, and its request no use label.";
// A saved run from before this block kept no campaign shape: the line says so rather than that the order had none.
export const NO_USE_LINE_SHAPE_NOT_KEPT = "- No use stated in a field or under a label: the order has no prior or intended use field, and its request no use label. This run did not keep the order's campaign shape field.";

const FIELD_NAMES = Object.freeze({ description: "the product's description", goods: "the goods", use: "the use", channels: "the sales channels" });
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const readTextOr = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };

/** One fact's line: the field, its source, the value verbatim, cut and marked where long. PURE. */
export function orderWordsLine(f, max = ORDER_WORDS_CHARS) {
  const v = oneLine(f.value);
  const head = `- ${FIELD_NAMES[f.field] ?? f.field}, ${f.source}: `;
  if (v.length <= max) return `${head}"${v}"`;
  return `${head}"${v.slice(0, max)}" [cut at ${max} of ${v.length} characters; the whole text is in ${f.whole ?? "the run's order files"}]`;
}

/**
 * The block: the heading, then every fact in the field order the frame uses, then a line for each absence. Always a block:
 * an order that states nothing gets the heading and both absence lines. campaignShape: "stated" | "not stated" | "not kept".
 * PURE.
 */
export function orderWordsBlock({ facts = [], campaignShape = "not stated" } = {}) {
  const kept = (Array.isArray(facts) ? facts : []).filter((f) => f && oneLine(f.value));
  const ordered = STATED_FIELDS.flatMap((field) => kept.filter((f) => f.field === field));
  const lines = [ORDER_WORDS_HEADING, ...ordered.map((f) => orderWordsLine(f))];
  if (!ordered.some((f) => f.field === "goods" || f.field === "description")) lines.push(NO_PRODUCT_LINE);
  if (!ordered.some((f) => f.field === "use")) lines.push(campaignShape === "not kept" ? NO_USE_LINE_SHAPE_NOT_KEPT : NO_USE_LINE);
  return lines.join("\n");
}

/**
 * What a run's order states, read from the run, the first that holds it:
 *   - the stated facts: the run's record (stated-facts.json); else read again from the order as accepted
 *     (accepted-order.json); else from the order's saved goods (instructed-scope.json) and its verbatim request
 *     (inbound-request.txt). The same reading on the same words, each time.
 *   - the campaign shape: the job's, where a job is given (intake); else the run's record of this block
 *     (order-words.json); else the order as accepted. A run that kept none of them did not keep it, and says so.
 * Each fact names the run file holding its whole text. Reads files only.
 */
export function orderWordsOf(runDir, job = null) {
  const P = paths(runDir);
  const rel = (p) => relative(runDir, p);
  const accepted = readAcceptedOrder(runDir);
  let record = readJsonOr(P.statedFacts);
  let wholeIn = () => rel(P.statedFacts);
  let from = rel(P.statedFacts);
  if (!record && accepted) {
    record = statedFactsOf(accepted);
    wholeIn = () => rel(driverDir(runDir, ACCEPTED_ORDER_FILE));
    from = `read again from ${rel(driverDir(runDir, ACCEPTED_ORDER_FILE))}`;
  } else if (!record) {
    const scope = readJsonOr(P.instructedScope);
    record = statedFactsOf({ goods: scope?.goods ?? null, rawRequest: readTextOr(P.inboundRequest) });
    wholeIn = (f) => rel(/^request:/.test(String(f.source)) ? P.inboundRequest : P.instructedScope);
    from = "read again from the saved scope and request";
  }
  const facts = (record?.facts ?? []).map((f) => ({ field: f.field, value: f.value, source: f.source, whole: wholeIn(f) }));
  const kept = job ? null : readJsonOr(P.orderWords);
  const holder = job ? { order: job, file: P.orderWords } : kept ? { order: { campaignShape: kept.campaign_shape }, file: P.orderWords }
    : accepted ? { order: accepted, file: driverDir(runDir, ACCEPTED_ORDER_FILE) } : null;
  const shape = oneLine(holder?.order?.campaignShape);
  const campaignShape = holder ? (shape ? "stated" : "not stated") : "not kept";
  if (shape) facts.push({ field: "use", value: shape, source: CAMPAIGN_SHAPE_SOURCE, whole: rel(holder.file) });
  return { facts, campaignShape, stated_facts_from: from };
}

/**
 * Write the run's record of the block at intake, beside the stated facts and before any model runs: the campaign shape's
 * whole text, and every fact with its source. `P` is the run's paths. IMPURE.
 */
export function writeOrderWords(P, job, { level }) {
  const words = orderWordsOf(P.runDir, job ?? {});
  const shape = words.facts.find((f) => f.source === CAMPAIGN_SHAPE_SOURCE)?.value ?? null;
  writeFileSync(P.orderWords, JSON.stringify({ schema: 1, level, campaign_shape: shape, stated_facts_from: words.stated_facts_from, facts: words.facts }, null, 1) + "\n");
  return words;
}

/** The block for a run, read from its files. */
export const orderWordsBlockOf = (runDir) => orderWordsBlock(orderWordsOf(runDir));

/** A clearance stage's block (dispatch extras). */
export const orderWordsExtra = (ctx) => orderWordsBlockOf(ctx.paths.runDir);

/** A Knockout stage's block: the same, from the run. */
export const knockoutOrderWordsBlock = (K) => (K?.runDir ? orderWordsBlockOf(K.runDir) : "");

/**
 * The counts the offline command prints, by what code can see: whether a use is stated under a request label, in an
 * order field, or in neither, and whether any product text is carried. Whether that text states a use is the reader's. PURE.
 */
export function orderWordsSummary({ facts = [], campaignShape = "not stated" } = {}) {
  const product = facts.filter((f) => f.field === "goods" || f.field === "description");
  const use = facts.filter((f) => f.field === "use");
  return {
    use_under_a_label: use.filter((f) => /^request:/.test(String(f.source))).length,
    use_in_an_order_field: use.filter((f) => /^order:/.test(String(f.source))).length,
    product_facts: product.length,
    product_text_chars: product.reduce((n, f) => n + oneLine(f.value).length, 0),
    campaign_shape: campaignShape,
    reads: use.length ? "a use stated in a field or under a label" : product.length ? "no use in a field or under a label; the goods or description text is carried" : "no product stated, and no use",
  };
}

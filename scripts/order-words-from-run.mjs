#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// order-words-from-run.mjs — what a saved run's order says about the product and how the name will be used, in its own
// words, computed offline by the function the stages use (driver/order-words.mjs).
//
//   node scripts/order-words-from-run.mjs --run <saved run directory> [--block] [--json <file>]
//
// Prints what code can see, never the words: whether a use is stated under a request label or in an order field, how
// much product text is carried, and whether the run kept the order's campaign shape. Whether the goods or description
// text states a use in prose is the reader's. A run from before the stated-facts record is read again from its saved
// order and request. --block prints the block as a stage receives it; --json writes it with its facts. Exits 2 on a
// directory that is not a run.
import { existsSync, writeFileSync } from "node:fs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";
import { paths } from "../driver/run-record.mjs";
import { orderWordsBlock, orderWordsOf, orderWordsSummary } from "../driver/order-words.mjs";

/** The block's input for a saved run, or null where the directory holds no order. Reads files only. */
export function orderWordsFromRun(runDir) {
  const P = paths(runDir);
  if (![P.statedFacts, P.instructedScope, P.inboundRequest].some((p) => existsSync(p))) return null;
  return orderWordsOf(runDir);
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : null; };
  const runDir = arg("--run");
  if (!runDir) { console.error("usage: order-words-from-run.mjs --run <saved run directory> [--block] [--json <file>]"); process.exit(2); }
  const words = orderWordsFromRun(runDir);
  if (!words) { console.error("order-words-from-run: not a saved run (no stated facts, instructed scope or request)"); process.exit(2); }
  const s = orderWordsSummary(words);
  console.log(`order-words-from-run: ${s.reads}. Use under a request label ${s.use_under_a_label}, in an order field ${s.use_in_an_order_field}; product facts ${s.product_facts} (${s.product_text_chars} characters); campaign shape ${s.campaign_shape}; stated facts ${words.stated_facts_from}.`);
  if (argv.includes("--block")) console.log(orderWordsBlock(words));
  if (arg("--json")) writeFileSync(arg("--json"), JSON.stringify({ schema: 1, ...words, block: orderWordsBlock(words) }, null, 1));
}

if (isEntrypoint(import.meta.url)) main();

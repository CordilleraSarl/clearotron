// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the review manual, read as text
//
// THE REVIEW TESTS THE READING, NOT THE PLACEMENT TIER. Two checks flagged a finding only because the writer rated it above
// the tier an earlier step had given it, so the review put back an outcome chosen before the evidence was weighed. They
// are gone. The checks on facts, coverage, attribution, optics and the receipt for a lowered rating stay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\s+/g, " ");
const REVIEW = read("../skills/narrative-refutation/SKILL.md");

test("no check holds the writer to placement's tier, in the review or in what the writer is told of it", () => {
  for (const gone of [/tier.inversion/i, /tier-down overreach/i, /FLAG as overreach/i, /match `placement-inquiry`'s placement/]) assert.doesNotMatch(REVIEW, gone, String(gone));
  assert.doesNotMatch(read("../skills/clearance-search/synthesis-rules.md"), /a promotion above `placement-inquiry`'s placement .{0,60}BLOCKING flag/);
});

test("the checks on facts, coverage, attribution, optics and lowered ratings stay", () => {
  for (const kept of [/confabulated/i, /demotion-unreceipted/, /optics/i, /### Overconfident-negative checks/, /### Content-model checks/, /### Verify-or-defer audit/, /### Audit-trail consistency checks/, /coverage-ledger audit/])
    assert.match(REVIEW, kept, String(kept));
});

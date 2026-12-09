// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A COUNT-ONLY QUESTION KEEPS THE PER-OFFICE COUNTS THE REGISTER ALREADY RETURNED. The count call answers per office and
// with the total in one reply; the executor's count arm wrote only the total, so a count over every office read as one
// number where the register had said how many in each. Driven through the real executor's count arm. Every name here is
// invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeExecutePlan, perOfficeCountsOf } from "../../providers/_shared/execute-plan.mjs";

const ENTRY = { qid: "q-count", axis: "saturation-probe", predicate: "default", term: "QZXV", nice_classes: ["9"], regions: ["EM", "US", "JP"], expected_kind: "count" };

async function run(answer) {
  const dir = mkdtempSync(join(tmpdir(), "count-per-office-"));
  try {
    const planPath = join(dir, "register-plan.json");
    const outPath = join(dir, "band.json");
    writeFileSync(planPath, JSON.stringify({ regions: ENTRY.regions, entries: [ENTRY] }));
    let calls = 0;
    const executePlan = makeExecutePlan({
      search: async () => { calls += 1; return typeof answer === "string" ? { type: "text", text: answer } : { type: "text", text: JSON.stringify(answer) }; },
      enumerate: async () => { throw new Error("a count-only question must never enumerate"); },
      capabilities: { id: "stand-in" }, countParams: {},
    });
    await executePlan("auth", { plan_path: planPath, axis: "saturation-probe", output_path: outPath }, {});
    const band = JSON.parse(readFileSync(outPath, "utf8"));
    return { block: (Array.isArray(band) ? band : band.blocks).find((b) => b.qid === "q-count"), calls };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("the register's per-office counts ride the count-only block, from the one call that gave the total", async () => {
  const { block, calls } = await run({ total_hits: 64, per_office: { EM: 40, US: 24 }, results: [] });
  assert.equal(calls, 1, "no further call is made for the per-office counts");
  assert.equal(block.total_hits, 64);
  assert.deepEqual(block.per_office_counts, { EM: 40, US: 24 }, "the same field an over-ceiling enumeration keeps");
});

test("an answer with no per-office counts gives no field, never zeros", async () => {
  const { block } = await run({ total_hits: 64, results: [] });
  assert.equal(block.total_hits, 64);
  assert.equal("per_office_counts" in block, false);
});

test("a count that could not be taken keeps no per-office counts", async () => {
  const { block } = await run("ERROR: clarivate count probe — HTTP 503");
  assert.equal(block.error, true);
  assert.equal("per_office_counts" in block, false);
});

test("only finite, non-negative numbers are kept; an answer of nothing else gives no field", () => {
  assert.deepEqual(perOfficeCountsOf({ per_office: { EM: 40, US: "24", JP: null, KR: -1, "": 3, CN: 0 } }), { per_office_counts: { EM: 40, CN: 0 } });
  assert.deepEqual(perOfficeCountsOf({ per_office: { US: "24" } }), {});
  assert.deepEqual(perOfficeCountsOf({ per_office: [1, 2] }), {});
  assert.deepEqual(perOfficeCountsOf({}), {});
  assert.deepEqual(perOfficeCountsOf({ per_office_counts: { EM: 2 } }), { per_office_counts: { EM: 2 } }, "a provider that names the field as the block does");
});

test("each word's counts read the kept per-office counts as the register's own, office by office", async () => {
  const { questionsOf, wordCrowding } = await import("../word-crowding.mjs");
  const { block } = await run({ total_hits: 64, per_office: { EM: 40, US: 24 }, results: [] });
  const plan = { nice_classes: ["9"], regions: ENTRY.regions, entries: [ENTRY] };
  const doc = wordCrowding({ names: [{ name: "Qzxv Lantern", classes: ["9"] }], questions: questionsOf({ plan, bands: [[block]] }) });
  const [count] = doc.names[0].words.find((w) => w.word === "Qzxv").inClasses.counts;
  assert.equal(count.what, "register");
  assert.deepEqual(count.offices, [{ office: "EM", n: 40 }, { office: "US", n: 24 }], "per office, where it read as one total over every office before");
  assert.equal(count.together, undefined);
});

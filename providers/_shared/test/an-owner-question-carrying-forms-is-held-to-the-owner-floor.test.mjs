// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN OWNER QUESTION THAT CARRIES OTHER FORMS IS HELD TO THE SAME FLOOR AS ONE THAT CARRIES NONE.
//
// A question narrowed to an owner, whose owner the register never resolved to its own applicant styling, returns an
// empty conjunction, not an empty portfolio: an empty answer is a disclosed, unverified gap, never a clean negative.
// A script question can carry its script's other forms in the same request. Carrying them changes nothing about the
// owner: the empty answer to the question with its forms is held to the same floor, and a resolved owner's empty answer
// is still a real negative. Invented names only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeExecutePlan } from "../execute-plan.mjs";

const TMP = mkdtempSync(join(tmpdir(), "owner-forms-"));
after(() => { try { rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ } });

const OWNER = "BRANDEL OPTIK GMBH";
const note = (over) => ({ min_confidence: 50, raw_terms: [OWNER], resolved: [], swept: [OWNER], ...over });
const UNRESOLVED = note({});
const RESOLVED = note({ resolved: [{ applicant_name: "BRANDEL OPTIK G.M.B.H.", confidence: 90 }], swept: [OWNER, "BRANDEL OPTIK G.M.B.H."] });

async function run(body, { also = [{ term: "ベルトリス" }] } = {}) {
  const sent = [];
  const executePlan = makeExecutePlan({
    search: async () => ({ type: "text", text: JSON.stringify({ total_hits: 0, results: [] }) }),
    enumerate: async (_a, p) => { sent.push(p); return { type: "text", text: JSON.stringify(body) }; },
    countParams: {}, capabilities: { id: "a-register-that-reads-every-script", nativeScriptIndex: true, ownerTermIntersection: true },
  });
  const plan = join(TMP, `plan-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(plan, JSON.stringify({ schema: "register-plan/1", entries: [{
    qid: "transliteration-numeric:exact:veltris-owner", axis: "transliteration-numeric", predicate: "exact", term: "ヴェルトリス",
    owner: OWNER, also, nice_classes: [9], regions: ["JP"], expected_kind: "enumerate" }] }));
  const out = join(TMP, `band-${Math.random().toString(36).slice(2)}.json`);
  await executePlan({}, { plan_path: plan, axis: "transliteration-numeric", output_path: out });
  return { block: JSON.parse(readFileSync(out, "utf8"))[0], sent };
}

test("an empty answer to an owner question with its forms, the owner unresolved, is an unverified gap", async () => {
  const { block, sent } = await run({ state: "enumerated", total_hits: 0, records: [], owner_resolution: UNRESOLVED });
  assert.ok(sent.length >= 1 && (sent[0].names ?? []).length >= 2, `guard: the forms rode the question: ${JSON.stringify(sent[0])}`);
  assert.equal(block.state, "incomplete", "an empty conjunction shipped as an enumerated negative");
  assert.equal(block.total_hits, null);
  assert.equal(block.deferred, true);
  assert.match(block.reason, /UNVERIFIED, never a clean negative/);
  assert.ok(block.owner_resolution, "the resolution attempt rides the block");
});

test("a resolved owner's empty answer with its forms is still a real negative", async () => {
  const { block } = await run({ state: "enumerated", total_hits: 0, records: [], owner_resolution: RESOLVED });
  assert.equal(block.state, "enumerated");
  assert.deepEqual(block.also_asked, ["ベルトリス"]);
});

test("the same question carrying no forms meets the same floor", async () => {
  const { block } = await run({ state: "enumerated", total_hits: 0, records: [], owner_resolution: UNRESOLVED }, { also: [] });
  assert.equal(block.state, "incomplete");
});

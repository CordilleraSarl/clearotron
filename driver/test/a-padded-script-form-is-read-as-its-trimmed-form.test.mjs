// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A SCRIPT FORM WITH SPACES AROUND IT IS READ AS THE FORM ITSELF.
//
// The propose tool asks one question per market and script, and a later form of the same script in the same call rides
// the question its lead asked. A form proposed with spaces around it is the same form: the call answers as it does for
// the trimmed form, and it never fails, then or on a retry. Driven with the real executor against a stand-in register
// that records every request. Invented names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { proposeSupplemental } from "../engine/mcp/supplemental.mjs";
import { makeExecutePlan } from "../../providers/_shared/execute-plan.mjs";

const KATAKANA = "ヴェルトリス", SECOND_KATAKANA = "ベルトリス", CYRILLIC = "Вельтрис";

function seed(t) {
  const run = mkdtempSync(join(tmpdir(), "padded-script-"));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  mkdirSync(driverDir(run), { recursive: true });
  mkdirSync(join(run, "register-units"), { recursive: true });
  writeFileSync(driverDir(run, "register-plan.json"), JSON.stringify({ regions: ["JP", "RU"], nice_classes: ["9"], entries: [
    { qid: "transliteration-numeric:exact:cyr", axis: "transliteration-numeric", predicate: "exact", term: CYRILLIC, provenance: "variant", nice_classes: [9], regions: ["RU"] },
  ], script_markets: ["JP", "RU"], script_questions_asked: ["RU:cyrillic"] }));
  const asked = [];
  const answer = (p) => { asked.push({ name: p.name, regions: p.regions ?? null }); return { type: "text", text: JSON.stringify({ state: "enumerated", total_hits: 0, count: 0, records: [] }) }; };
  const real = makeExecutePlan({ search: async (_a, p) => answer(p), enumerate: async (_a, p) => answer(p), capabilities: { id: "a-register-that-reads-every-script", nativeScriptIndex: true } });
  const propose = async (...terms) => JSON.parse((await proposeSupplemental({ axis: "transliteration-numeric", output_path: join(run, "register-units", "transliteration-numeric-band.json"),
    proposals: terms.map((term) => ({ predicate: "exact", term, nice_classes: [9], rationale: "the mark in another script" })) },
    { kind: "propose_supplemental", sessionKey: "run-x" }, { executePlan: (params, tctx) => real("auth", params, tctx) })).text);
  return { asked, propose };
}

const shape = (r, asked) => ({ asked: asked.map((a) => a.regions), excluded: r.excluded_script ?? [], rejected: r.rejected ?? [] });

test("a padded lead form and a second form of its script answer as the trimmed forms do", async (t) => {
  const plain = seed(t);
  const expected = shape(await plain.propose(KATAKANA, SECOND_KATAKANA), plain.asked);
  const padded = seed(t);
  const got = shape(await padded.propose(` ${KATAKANA} `, SECOND_KATAKANA), padded.asked);
  assert.deepEqual(got, expected);
  assert.deepEqual(got.asked, [["JP"]], "guard: the lead form was asked in Japan alone");
});

test("a padded call does not fail on a retry either", async (t) => {
  const { asked, propose } = seed(t);
  await propose(` ${KATAKANA}\t`, SECOND_KATAKANA);
  const again = await propose(` ${KATAKANA}\t`, SECOND_KATAKANA);
  assert.ok(Array.isArray(again.excluded_script ?? []), "the retry did not answer");
  assert.equal(asked.length, 1, `the register was asked again: ${JSON.stringify(asked)}`);
});

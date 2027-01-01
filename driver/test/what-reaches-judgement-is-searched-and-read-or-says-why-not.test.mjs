// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// What the deciding step is told the register search covered (search-coverage.mjs): a form or owner is searched only
// where a completed answer that asked it was read; a counted answer is counted, not examined; everything else says why it
// was not searched. Every mark, form, spelling and owner here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formCoverage, ownerCoverage, ownerSearches, COVERAGE_STATES } from "../search-coverage.mjs";

const manifest = { mark: "VALEMORN", dominant_element: "VALEMORN", variants: [
  { value: "VALEMORN", category: "core" },
  { value: "雾岭", category: "transliteration", romanization: "WU LING" },
  { value: "瓦摩", category: "transliteration", romanization: "WA MO" },
  { value: "岚石", category: "transliteration", romanization: "LAN SHI" },
  { value: "ヴァレモン", category: "transliteration", romanization: "VA RE MON" },
  { value: "Валеморн", category: "transliteration", romanization: "VALEMORN" },
  { value: "VALEMOR", category: "phonetic" },
] };
const plan = {
  scripts_set_aside: [{ term: "ヴァレモン", reason: "no market the frame names reads this script" }],
  entries: [
    { qid: "q-core", axis: "primary-sweep", predicate: "exact", term: "VALEMORN" },
    { qid: "q-han", axis: "transliteration-numeric", predicate: "exact", term: "雾岭", romanizedTerms: ["WU LING", "WULING"],
      also: [{ term: "瓦摩", romanizedTerms: ["WA MO", "WAMO"] }, { term: "岚石", romanizedTerms: ["LAN SHI", "LANSHI"] }] },
    { qid: "q-cyr", axis: "transliteration-numeric", predicate: "exact", term: "Валеморн", romanizedTerms: ["VALEMORN"] },
    { qid: "q-phon", axis: "primary-sweep", predicate: "exact", term: "VALEMOR" },
    { qid: "q-owner", axis: "primary-sweep", predicate: "owner", term: "Harrowgate Lumen Ltd" },
    { qid: "q-owner-2", axis: "primary-sweep", predicate: "owner", term: "Quillon Stray GmbH" },
    { qid: "q-scoped", axis: "primary-sweep", predicate: "default", term: "VALEMORN", owner: "Tessaly Brook Inc" },
  ],
};
const supplemental = [{ entries: [], rejected: [{ origin: "frame-reopen", issue: "term is not in Latin script, and the register indexes non-Latin filings by their TRANSLITERATION", proposal: { predicate: "exact", term: "霜谷" } }] }];
const manifestWithReopenForm = { ...manifest, variants: [...manifest.variants, { value: "霜谷", category: "transliteration" }] };
const row = (rows, form) => rows.find((r) => r.form === form);

test("a combined script question read whole: every form it asked is searched, and the Latin key is the variant list's own", () => {
  const execution = { executed: [
    { qid: "q-core", state: "enumerated", total_hits: 3 },
    { qid: "q-han", state: "enumerated", total_hits: 0, also_asked: ["瓦摩", "岚石"] },
  ], deferred: [], awaiting: [] };
  const rows = formCoverage({ manifest, plan, execution, nativeScriptIndex: false });
  assert.equal(row(rows, "VALEMORN").state, "searched-found");
  for (const f of ["雾岭", "瓦摩", "岚石"]) assert.equal(row(rows, f).state, "searched-negative", f);
  assert.equal(row(rows, "瓦摩").latinKey, "WA MO");
  assert.deepEqual(row(rows, "瓦摩").questions, ["q-han"]);
  assert.ok(rows.every((r) => COVERAGE_STATES.includes(r.state)));
});

test("an answer too large to read: the first form is searched, the carried forms are counted and not read", () => {
  const execution = { executed: [
    { qid: "q-han", state: "enumerated", total_hits: 2, also_not_read: { forms: ["瓦摩", "岚石"], total_hits: 812 } },
  ], deferred: [], awaiting: [] };
  const rows = formCoverage({ manifest, plan, execution, nativeScriptIndex: false });
  assert.equal(row(rows, "雾岭").state, "searched-found");
  assert.equal(row(rows, "瓦摩").state, "counted-not-read");
  assert.match(row(rows, "瓦摩").why, /812 record\(s\).*not read/);
  assert.notEqual(row(rows, "岚石").state, "searched-negative", "an unread answer never supports an absence");
});

test("a form no search asked says why: set aside, refused before sending, waiting, refused at the mint, never planned", () => {
  const execution = { executed: [], deferred: [{ qid: "q-cyr", reason: "refused before sending: capability-gap: the register refused it" }], awaiting: [{ qid: "q-han", axis: "transliteration-numeric" }] };
  const rows = formCoverage({ manifest: manifestWithReopenForm, plan, execution, supplemental, nativeScriptIndex: false });
  assert.equal(row(rows, "ヴァレモン").state, "not-searched");
  assert.match(row(rows, "ヴァレモン").why, /^set aside: no market the frame names reads this script$/);
  assert.match(row(rows, "Валеморн").why, /refused before sending/);
  assert.match(row(rows, "雾岭").why, /waits for the reading turn/);
  assert.match(row(rows, "霜谷").why, /refused before sending: term is not in Latin script/);
  assert.equal(row(rows, "霜谷").latinKey, null, "a form without a verified spelling carries none, and none is made up");
  assert.match(row(rows, "VALEMOR").why, /planned but not run/);
});

test("on a register indexed by transliteration, a completed question sending the form's Latin key asks it", () => {
  const byKey = { entries: [{ qid: "q-latin", axis: "primary-sweep", predicate: "exact", term: "WA MO" }] };
  const execution = { executed: [{ qid: "q-latin", state: "enumerated", total_hits: 0 }], deferred: [], awaiting: [] };
  assert.equal(row(formCoverage({ manifest, plan: byKey, execution, nativeScriptIndex: false }), "瓦摩").state, "searched-negative");
  assert.equal(row(formCoverage({ manifest, plan: byKey, execution, nativeScriptIndex: true }), "瓦摩").state, "not-searched", "a character index asks the characters, not the spelling");
});

test("an owner-name search: read, counted, unsent or never planned; a mark search narrowed to the owner does not count", () => {
  const execution = { executed: [
    { qid: "q-owner", state: "enumerated", total_hits: 14 },
    { qid: "q-scoped", state: "enumerated", total_hits: 2 },
  ], deferred: [{ qid: "q-owner-2", reason: "refused before sending: the owner field is not available on this register" }], awaiting: [] };
  const records = { plan, execution };
  assert.equal(ownerCoverage(records, "Harrowgate Lumen Ltd").state, "searched-found");
  assert.equal(ownerCoverage(records, "harrowgate  lumen ltd").state, "searched-found", "case and spacing are not a different owner");
  assert.equal(ownerCoverage(records, "Quillon Stray GmbH").state, "not-searched");
  assert.match(ownerCoverage(records, "Quillon Stray GmbH").why, /owner field is not available/);
  assert.equal(ownerCoverage(records, "Tessaly Brook Inc").state, "not-searched");
  assert.match(ownerCoverage(records, "Tessaly Brook Inc").why, /no owner-name search was planned/);
  assert.equal(ownerCoverage(records, "Harrowgate Lumen").state, "not-searched", "a near name is not the owner searched");
  // The rows the concern record takes: only a read answer has run, and only it carries hits.
  assert.deepEqual(ownerSearches(records, ["Harrowgate Lumen Ltd", "Quillon Stray GmbH", "Harrowgate Lumen Ltd"]).map((r) => [r.owner, r.ran, r.hits, r.ref]),
    [["Harrowgate Lumen Ltd", true, 14, ["q-owner"]], ["Quillon Stray GmbH", false, null, ["q-owner-2"]]]);
});

test("records that cannot be read leave every form not searched, never negative", () => {
  const rows = formCoverage({ manifest, plan: null, execution: null });
  assert.ok(rows.length > 0 && rows.every((r) => r.state === "not-searched"));
});

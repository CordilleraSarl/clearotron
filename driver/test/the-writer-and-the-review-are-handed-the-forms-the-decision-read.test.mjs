// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WRITER AND THE REVIEW ARE HANDED THE CLIENT'S FORMS AS THE REGISTER SEARCHES LEFT THEM, AS THE DECISION READ THEM.
//
// The run's own decisions read each form of the mark with its state: searched and found, searched and none, counted and
// not read, or not searched, and why. The writer was handed only the coverage decision they made, and the register's
// refusals in the files it reads. So a form whose own script the register refused, and which was searched by its Latin
// spelling, could be written as not searched. The writer's first session, every correction of it, and the review where it
// is shown the coverage decision or a change that touched coverage are now handed the same block, word for word, as the
// decision read it. The writer's copy carries, under its header, design's one instruction on reading it. Nothing a decision
// reads changes, and no sentence a client reads is added. Invented forms and searches only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formCoverage } from "../search-coverage.mjs";
import { decisionsForWriter, formsBlock, reviewBlock, writerFormsBlock, FORMS_READING } from "../concern-record-run.mjs";
import { renderConcernRecord } from "../concern-record.mjs";
import { runDecisionsView } from "../decision-batches.mjs";
import { coverageTouched, decisionsForNarrowedReview, recheckConcerns } from "../repair-review-run.mjs";
import { composeFollowup, paths, STAGES } from "../stages.mjs";
import { messageCtxFor } from "../pipeline.mjs";

// Four cases on one invented mark, on a register that indexes marks in other scripts by their Latin spelling.
const MANIFEST = { variants: [
  { value: "VELMORA", category: "exact" },
  { value: "VELMORAH", category: "spelling" },                        // no result
  { value: "VELMORA NOVA", category: "compound" },                    // a real gap: no search asked it
  { value: "ВЕЛМОРА", category: "script", romanization: "VELMORA" },  // its script refused; searched by its Latin spelling
  { value: "ΒΕΛΜΟΡΑ", category: "script" },                           // a mixed group: one script question, two forms,
  { value: "ΒΕΛΜΩΡΑ", category: "script" },                           // the first read and the second counted, not read
] };
const PLAN = { entries: [
  { qid: "q-lat", term: "VELMORA", predicate: "mark" },
  { qid: "q-none", term: "VELMORAH", predicate: "mark" },
  { qid: "q-cyr", term: "ВЕЛМОРА", predicate: "mark" },
  { qid: "q-gr", term: "ΒΕΛΜΟΡΑ", also: [{ term: "ΒΕΛΜΩΡΑ" }], predicate: "mark" },
] };
const EXECUTION = {
  executed: [
    { qid: "q-lat", state: "enumerated", total_hits: 4 },
    { qid: "q-none", state: "enumerated", total_hits: 0 },
    { qid: "q-gr", state: "enumerated", total_hits: 2, also_asked: [], also_not_read: { forms: ["ΒΕΛΜΩΡΑ"], total_hits: 37 } },
  ],
  deferred: [{ qid: "q-cyr", reason: "the register refused a question in this script" }],
};
const rows = formCoverage({ manifest: MANIFEST, plan: PLAN, execution: EXECUTION, nativeScriptIndex: false });
const FORMS = rows.map(({ form, state, why, latinKey }) => ({ form, state, why, latinKey }));
const stateOf = (form) => rows.find((r) => r.form === form);

const CONCERN = { concernKey: "owner:quorvane sarl", owner: { name: "Quorvane SARL", identified: "verified", aliases: [] }, evidence: { pages: [], records: [{ id: "r1", uri: "/mark/inv/1", labels: [] }], groups: [] },
  contrary: [], flags: [], coverage: [], decision: { outcome: "finding", band: "Medium", changesAdvice: { value: true, why: "an invented live mark for the same goods" }, reasons: "invented", for: ["r1"] } };
const RUN = { nameAssessment: "an invented read", coverageJudgement: { sufficient: true, reason: "an invented reason", gaps: [] },
  overallPosition: { third_party_rights: { token: "possible", read: "an invented read" } } };
const record = (forms = FORMS) => ({ forms, concerns: [structuredClone(CONCERN)], run: structuredClone(RUN), history: [] });

test("the four invented cases reach the record as the searches left them", () => {
  assert.equal(stateOf("VELMORA").state, "searched-found");
  assert.equal(stateOf("VELMORAH").state, "searched-negative", "no result");
  assert.equal(stateOf("VELMORA NOVA").state, "not-searched", "a real gap");
  assert.match(stateOf("VELMORA NOVA").why, /no search asked it/);
  const cyr = stateOf("ВЕЛМОРА");
  assert.equal(cyr.state, "searched-found", "a refused script whose Latin spelling was searched");
  assert.match(cyr.why, /of its Latin spelling returned records/);
  assert.ok(cyr.questions.includes("q-cyr"), "the refused question stays on the form's record");
  assert.equal(stateOf("ΒΕΛΜΟΡΑ").state, "searched-found", "the mixed group's read form");
  assert.equal(stateOf("ΒΕΛΜΩΡΑ").state, "counted-not-read", "the mixed group's form counted and not read");
});

// Design's one approved instruction, pinned whole: a change to it is a change to what the model reads.
const APPROVED = "Report what was searched from this list as it stands. A form whose state is searched-found or searched-negative was searched; where it was searched only by its Latin spelling, say that, and claim no search in its own script. A question the register refused in another script does not make that form unsearched. Call a form not searched only where its state is not-searched, asked but unanswered where it is no-answer, and counted but not read where it is counted-not-read. Where an earlier stage's notes say a form was refused or has no register read, this list is the later record and rules on whether it was searched.";
const HEADER = "THE CLIENT'S FORMS AS THE REGISTER SEARCHES LEFT THEM";

test("the writer's first session is handed the decision's forms block, with the approved instruction under its header", () => {
  assert.equal(FORMS_READING, APPROVED);
  const rec = record();
  const block = formsBlock(rec), mine = writerFormsBlock(rec);
  assert.ok(block.startsWith(`${HEADER} (6):`));
  // The same block the session for the run's own decisions reads, and that the record's own rendering opens with.
  assert.ok(runDecisionsView(rec).text.includes(block), "the decision does not read this block");
  assert.ok(renderConcernRecord(rec).text.startsWith(block));
  // The writer's copy is that block with the instruction directly under its header, and nothing else.
  const [header, ...rows] = block.split("\n");
  assert.equal(mine, [header, APPROVED, ...rows].join("\n"));
  const handed = decisionsForWriter(rec);
  assert.ok(handed.includes(mine));
  // It rides with the coverage judgement it was decided on, before the overall position.
  assert.ok(handed.indexOf("Coverage judgement, as decided:") < handed.indexOf(mine) && handed.indexOf(mine) < handed.indexOf("Overall position, as decided:"));
  assert.match(handed, /^- ВЕЛМОРА \(Latin spelling VELMORA\): searched-found — 1 completed search\(es\) of its Latin spelling returned records/m);
  assert.doesNotMatch(handed, /^- ВЕЛМОРА[^\n]*not-searched/m, "a form searched by its Latin spelling reaches the writer as not searched");
  assert.match(handed, /^- VELMORAH: searched-negative/m);
  assert.match(handed, /^- VELMORA NOVA: not-searched — no search asked it$/m);
  assert.match(handed, /^- ΒΕΛΜΩΡΑ: counted-not-read/m);
  // And that is what the writer's first message carries.
  const runDir = mkdtempSync(join(tmpdir(), "writer-forms-"));
  try {
    mkdirSync(join(runDir, "_driver"), { recursive: true });
    const ctx = { run: { slug: "inv-run", codename: "amber-fox" }, paths: paths(runDir), job: {}, customerUnknown: false, profile: null, intakeAsks: [], enforcerSignals: null,
      framework: null, jxAim: null, registerOnly: false, crowdContext: null, dispatchBlocks: {}, concernDecisions: handed };
    const message = String(STAGES.synthesis.message(messageCtxFor("synthesis", ctx)));
    assert.ok(message.includes(mine), "the writer's message does not carry the forms block");
    assert.equal(message.split(APPROVED).length - 1, 1, "the instruction is not there exactly once");
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("a correction of the writer is handed the writer's block; a run without forms is sent what it was before", () => {
  const rec = record(), mine = writerFormsBlock(rec);
  const ctx = { run: { slug: "inv-run", codename: "amber-fox" }, job: {} };
  const bare = composeFollowup("synthesis", ctx, { followup: "An invented correction." });
  const withForms = composeFollowup("synthesis", ctx, { followup: "An invented correction.", forms: mine });
  assert.ok(withForms.includes(mine) && withForms.includes(APPROVED));
  assert.ok(withForms.indexOf("An invented correction.") < withForms.indexOf(mine));
  assert.equal(withForms.replace(`\n${mine}`, ""), bare, "the correction changed other than by the block");
  assert.equal(composeFollowup("synthesis", ctx, { followup: "An invented correction.", forms: "" }), bare);
  assert.equal(formsBlock(record([])), "", "a record with no forms hands nothing");
  assert.equal(writerFormsBlock(record([])), "");
  assert.equal(formsBlock(null), "");
  const none = decisionsForWriter(record([]));
  assert.ok(!none.includes(HEADER) && !none.includes(APPROVED));
});

test("no decision and no review is handed the instruction: it is the writer's alone", () => {
  const rec = record();
  for (const [name, text] of [["the run decision's view", runDecisionsView(rec).text], ["the decision record", renderConcernRecord(rec).text],
    ["the full review", reviewBlock(rec, [])], ["a narrowed review shown the run", decisionsForNarrowedReview(rec, [], { keys: [], run: true }).text],
    ["a narrowed review of a coverage change", decisionsForNarrowedReview(rec, [], { keys: [], forms: true }).text]]) {
    assert.ok(!text.includes(APPROVED), `${name} is handed the writer's instruction`);
  }
});

test("the review is handed the block where it is shown the coverage judgement or a change to coverage, and nowhere else", () => {
  const rec = record(), block = formsBlock(rec);
  const full = reviewBlock(rec, []);
  assert.ok(full.includes(block), "the full review is not handed the forms");
  assert.ok(full.indexOf("THE RUN'S OWN DECISIONS [run]") < full.indexOf(block));
  const key = ["owner:quorvane sarl"];
  assert.ok(decisionsForNarrowedReview(rec, [], { keys: key, run: true }).text.includes(block), "a narrowed review shown the run's decisions is not handed the forms");
  assert.ok(decisionsForNarrowedReview(rec, [], { keys: key, forms: true }).text.includes(`\n\n${block}`), "a narrowed review of a coverage change is not handed the forms");
  assert.ok(!decisionsForNarrowedReview(rec, [], { keys: key }).text.includes(HEADER), "a narrowed review of another change is handed the forms");
  assert.ok(!decisionsForNarrowedReview(record([]), [], { keys: key, forms: true }).text.includes(HEADER));
  assert.ok(!reviewBlock(record([]), []).includes(HEADER));
});

// The findings record either side of a correction, as the recheck is handed them: one finding and the coverage rows.
const FINDING = { ordinal: 1, concern_key: "owner:quorvane sarl", band: "Medium", owner: { name: "Quorvane SARL" } };
const ROWS = [{ area: "Register, the client's forms", state: "searched", note: "an invented note" }];
const doc = ({ band = "Medium", rows = ROWS, judgment = { sufficient: true } } = {}) => ({ schema_version: 1, findings: [{ ...FINDING, band }], coverage: structuredClone(rows), coverage_judgment: judgment });
const narrative = (coverage = "an invented account of the searches") => ({ verdict: "an invented verdict", coverage: { read: coverage } });

test("a change touches coverage by the scope's own reading: a coverage row, the judgement or the Coverage section", () => {
  const at = (b, a, nb = narrative(), na = narrative()) => coverageTouched({ findings: b, narrative: nb }, { findings: a, narrative: na });
  assert.equal(at(doc(), doc({ band: "High" })), false, "a rating alone is a change to coverage");
  assert.equal(at(doc(), doc({ rows: [{ ...ROWS[0], note: "a rewritten invented note" }] })), true, "a rewritten coverage row");
  assert.equal(at(doc(), doc({ rows: [...ROWS, { area: "Web", state: "open", note: "an added invented row" }] })), true, "an added coverage row");
  assert.equal(at(doc(), doc({ judgment: { sufficient: false } })), true, "the coverage judgement");
  assert.equal(at(doc(), doc(), narrative(), narrative("a rewritten invented account")), true, "the Coverage section");
  assert.equal(coverageTouched({ findings: null }, { findings: doc() }), true, "a change that cannot be compared");
});

test("the recheck after a correction that changed a coverage row is handed the forms; after a rating-only change it is not", () => {
  const runDir = mkdtempSync(join(tmpdir(), "recheck-forms-"));
  try {
    mkdirSync(join(runDir, "_driver"), { recursive: true });
    const P = paths(runDir);
    writeFileSync(P.concernRecord, JSON.stringify(record()));
    const block = formsBlock(record());
    const rating = recheckConcerns(P, { before: doc(), after: doc({ band: "High" }), narratives: { before: narrative(), after: narrative() } });
    assert.ok(rating.includes("[owner:quorvane sarl]"), "guard: the recheck does not show the changed finding's concern");
    assert.ok(!rating.includes(HEADER), "a rating-only correction was rechecked with the forms");
    const row = recheckConcerns(P, { before: doc(), after: doc({ rows: [{ ...ROWS[0], note: "a rewritten invented note" }] }), narratives: { before: narrative(), after: narrative() } });
    assert.ok(row.includes(block), "a correction that rewrote a coverage row was rechecked without the forms");
    assert.ok(!row.includes(APPROVED));
    const logged = readFileSync(join(runDir, "_driver", "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "narrowed-review-decisions");
    assert.deepEqual(logged.map((e) => e.forms), [false, true]);
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("what the decision reads is unchanged: its view of the record holds the forms once, as before", () => {
  const rec = record(), block = formsBlock(rec);
  const view = runDecisionsView(rec).text;
  assert.equal(view.split(block).length - 1, 1);
  assert.equal(renderConcernRecord(rec).text.split(HEADER).length - 1, 1);
});

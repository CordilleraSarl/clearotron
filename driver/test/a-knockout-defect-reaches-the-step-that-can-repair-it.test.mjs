// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A knockout's independent check can name a material defect, and it reaches the step that can repair it. Once: one
// correction, and nothing reads the corrected record again. What no defect named stays as it was, by construction, and a
// correction that cannot stand leaves the rated record standing. Names here are invented.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { pinEnv } from "../../shared/env-aliases.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = mkdtempSync(join(tmpdir(), "ko-correction-"));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", join(ROOT, "work"));
pinEnv(process.env, "CLEAROTRON_REPORTS_DIR", join(ROOT, "pool"));
pinEnv(process.env, "CLEAROTRON_DATABASE", "signa");
pinEnv(process.env, "CLEAROTRON_REGISTER_CALL_LOG", join(ROOT, "register-calls.jsonl"));
pinEnv(process.env, "CLEAROTRON_REGISTER_RECORD_LOG", undefined);
pinEnv(process.env, "CLEAROTRON_SIGNA_ANSWER_MEMORY", undefined);
pinEnv(process.env, "CLEAROTRON_INSTRUCTIONS_DIR", undefined);
pinEnv(process.env, "CLEAROTRON_CLAUDE_PATH", join(HERE, "mock-claude.mjs"));
pinEnv(process.env, "CLEAROTRON_CODEX_PATH", join(HERE, "mock-codex.mjs"));
process.env.CLEAROTRON_MAX_RETRIES = "0";
process.env.CLEAROTRON_RECOVERY_MAX = "0";
process.env.MOCK_VERDICT = "CLEAR";
process.env.MOCK_SKEPTIC = "no flags surfaced";

import { test } from "node:test";
import assert from "node:assert/strict";

const { driverDir } = await import("../../shared/driver-dir.mjs");
const { knockoutInner, sourceAnswerLine } = await import("../pipeline-knockout.mjs");
const { answeredGrid } = await import("./knockout-grid-fixture.mjs");
const { applyCorrectionCall, chunkScope, correctionOutcomes, correctionWork, knockoutCorrectionFile, mergedAnswers, movedOutsideScope, rollBackName, summaryBlock, validateKnockoutCorrectionFile, keepChunkBases, correctionWorkPath } = await import("../knockout-correction-record.mjs");
const { knockoutAssessChunkFile } = await import("../knockout-assess-record.mjs");
const { acceptKnockoutReview, knockoutReviewFile, recordKnockoutReview, validateKnockoutReviewFile } = await import("../knockout-review-record.mjs");
const { KO_STAGES, koPaths, disputeTypeExcerptOf, BASE_REASONING_MANUAL } = await import("../stages-knockout.mjs");
const { REVIEW_APPLIES_THE_SUPPLIED_FRAMEWORK } = await import("../stages.mjs");
const { registerLaneState, REGISTER_LANE_FILE } = await import("../verify-knockout.mjs");

const NAME = "QUILLBRAE", SIBLING = "MOSSVALE";

// ── THE WHOLE PATH, ON BOTH ENGINES ─────────────────────────────────────────────────────────────────

/** One two-name knockout through the lane, on the mock engine. What the run left. */
async function knockout(codename, env = {}, { recordLister = async () => ({ ok: true, total: 0, records: [] }), countExecutor = async () => ({ ok: true, total: 0 }) } = {}) {
  const set = { MOCK_KO_FAMILIES: undefined, MOCK_KO_CLASS_GROUPS: undefined, MOCK_KO_CORRECTED_GROUPS: undefined, MOCK_KO_MATERIAL: undefined, MOCK_KO_MATERIAL_OPEN: undefined, MOCK_KO_CORRECTED_BAND: undefined, MOCK_KO_CORRECTION_STANDS: undefined, MOCK_KO_CORRECTION_MOVES: undefined, MOCK_KO_REWRITE_AT: undefined, MOCK_KO_CORRECTION_PARTIAL: undefined, MOCK_KO_CORRECTED_READS: undefined, MOCK_KO_CITE_NOWHERE: undefined, MOCK_KO_CITE_NOWHERE_THEN: undefined, MOCK_FAIL_STAGE: undefined,
    CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_AI_BILLING: undefined, CODEX_API_KEY: undefined, ...env };
  for (const [k, v] of Object.entries(set)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const id = `ko-${codename}`;
  const studioRoot = join(ROOT, "studio", id);
  const dir = join(studioRoot, "clearance-search", "runs", "quillbrae", `2026-11-05-${codename}`);
  mkdirSync(driverDir(dir), { recursive: true });
  const run = { runDir: dir, studioRoot, slug: "quillbrae", date: "2026-11-05", codename, archiveDir: join(studioRoot, "archive", `2026-11-05-${codename}`) };
  const job = { id, markName: NAME, marks: [{ name: NAME }, { name: SIBLING }], classes: [4], jurisdictions: ["EU"], forwarder: "jordan", msgId: `<${id}@x>`, ref: `E2E-${codename}` };
  const ctx = { run, job, agent: "mailagent", paths: { runDir: dir }, profile: {}, searchPolicy: { level: "knockout-register", stageLabel: "Knockout + register", components: { registerProbe: true } } };
  const res = await knockoutInner(ctx, job, {
    recordLister,
    countExecutor,
    gridExecutor: async (spec) => answeredGrid(spec, [{ title: "An invented listing", url: "https://example.test/listing" }]),
    sweepExecutor: async () => ({ ok: true, text: "An invented trader sells candles. https://example.test/trader" }),
  });
  assert.equal(res?.ok, true, `the knockout did not deliver: ${JSON.stringify(res)}`);
  const json = (p) => JSON.parse(readFileSync(p, "utf8"));
  // A delivered run moves to the archive.
  const at = existsSync(dir) ? dir : run.archiveDir;
  const findings = json(join(at, "knockout-findings.json"));
  const journal = readFileSync(driverDir(at, "run.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { dir: at, findings, json, journal, stages: journal.filter((e) => e.event === "stage").map((e) => e.stage),
    review: journal.filter((e) => e.event === "knockout-review").at(-1), of: (doc, n) => doc.marks.find((m) => m.name === n) };
}

const DEFECT = { kind: "contradiction", mark: NAME, finding: 1, problem: "The first conflict is rated below what its own evidence shows." };

for (const [engine, wiring] of [["anthropic-agent", {}], ["openai-agent", { CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "invented-test-value" }]]) {
  test(`a defect reaches the rating step, its dependent answers move, the sibling stands, and nothing reads the corrected record again (${engine})`, async () => {
    const r = await knockout(`corrected-${engine}`, { CLEAROTRON_AI: engine, ...wiring, MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_KO_CORRECTED_BAND: "High" });
    assert.ok(r.stages.includes("knockout-correct#0"), `no correction was dispatched: ${r.stages}`);
    assert.ok(!r.stages.includes("knockout-review#1"), `a second look read the corrected record: ${r.stages}`);
    const rated = r.json(driverDir(r.dir, "knockout-correction-work.json")).rated;
    const now = r.of(r.findings, NAME), was = r.of(rated, NAME);
    assert.notEqual(was.rating, "High", "the fixture has to start from another band");
    assert.equal(now.rating, "High", "the rating moved");
    assert.equal(r.findings.cardOrder, "filings-first", "the run does not record how its page lists a name's cards");
    assert.equal(now.findings[0].band, "High", "the finding moved");
    assert.match(now.basis, /moves to High/, "the name's basis moved with it");
    assert.match(now.assessment, /now screens at High/, "the name's opening read moved with it");
    assert.equal(summaryBlock(r.findings.batch.executiveSummary, NAME).includes("High"), true, "the batch summary moved with it");
    assert.deepEqual(r.of(r.findings, SIBLING), r.of(rated, SIBLING), "the name no defect named stands byte for byte");
    const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
    assert.deepEqual(record.outcomes.map((o) => o.outcome), ["findings-changed"]);
    assert.equal(record.recheck, undefined, "there is no recheck to record");
    assert.deepEqual(record.open, []);
    assert.deepEqual([r.review.outcome, r.review.material, r.review.open], ["corrected", 1, 0]);
    // The correction is handed the base manual's section on the dispute type, cut from the manual the run reads, once a run.
    const section = disputeTypeExcerptOf(readFileSync(join(HERE, "..", BASE_REASONING_MANUAL), "utf8"));
    assert.ok(readFileSync(driverDir(r.dir, "knockout-correct#0.attempt1.dispatch.txt"), "utf8").includes(section), "the correction does not carry the section");
    assert.deepEqual(r.journal.filter((e) => e.event === "knockout-dispute-type").map((e) => [e.ref, e.chars]), [[BASE_REASONING_MANUAL, section.length]]);
  });
}

test("a defect the rating step answers with no change leaves the record, and nothing reads it again", async () => {
  const r = await knockout("stands", { MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_KO_CORRECTION_STANDS: "1" });
  const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
  assert.deepEqual(record.outcomes.map((o) => [o.outcome, o.reason]), [["findings-unchanged", "mock correction: the evidence does not support the defect"]]);
  assert.ok(!r.stages.includes("knockout-review#1"));
});

test("one review and one correction: nothing looks at the corrected record again, so nothing it would raise reaches the record", async () => {
  const still = { kind: "contradiction", mark: NAME, problem: "The opening read still leans on the old band." };
  const r = await knockout("open", { MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_KO_CORRECTED_BAND: "High", MOCK_KO_MATERIAL_OPEN: JSON.stringify([still]) });
  assert.deepEqual(r.json(driverDir(r.dir, "knockout-corrections.json")).open, []);
  assert.equal(r.stages.filter((s) => s.startsWith("knockout-correct")).length, 1, "one correction");
  assert.equal(r.stages.filter((s) => s.startsWith("knockout-review")).length, 1, "one look");
});

const notes = async (codename) => {
  const ExcelJS = (await import("exceljs")).default;
  const pool = join(ROOT, "pool");
  const book = readdirSync(pool, { recursive: true }).find((p) => String(p).endsWith(`knockout-audit-${codename}.xlsx`));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(join(pool, book));
  const out = [];
  wb.getWorksheet("Working Notes")?.eachRow((row) => out.push(String(row.values[3] ?? "")));
  return out;
};

test("a correction that fails leaves the rated record standing and the defect on the record, and the run delivers", async () => {
  const clean = await knockout("no-defect");
  const r = await knockout("correction-failed", { MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_FAIL_STAGE: "record_knockout_correction" });
  assert.equal(r.review.outcome, "correction-failed");
  assert.equal(r.of(r.findings, NAME).rating, r.of(clean.findings, NAME).rating, "the rated band stands");
  assert.equal(existsSync(knockoutReviewFile(r.dir, 1)), false, "with nothing corrected there is nothing to read again");
  assert.equal(r.json(driverDir(r.dir, "knockout-correction-work.json")).stoodDown, "correction-failed", "a resumed run does not go through the round again");
  const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
  assert.deepEqual(record.open.map((o) => [o.mark, o.problem, o.state]), [[NAME, DEFECT.problem, "not-corrected"]], "a failed step cannot erase the defect");
  assert.ok((await notes("correction-failed")).includes(`Not corrected in this search: ${DEFECT.problem}`), "the reviewing lawyer sees it, and why it is open");
});

// THE KNOCKOUT'S POLICY, PINNED END TO END, as a clearance's (design ruling, 2026-11-10): a correction that also moved a name
// no defect concerns is recorded, never stood down. The move here is made past the correction call, which never sees it, so only
// the check after composing finds it.
test("a correction that also moves a name no defect concerns is recorded, and the corrected record ships", async () => {
  // The two names are one family, rated and corrected in one turn, so the correction can reach the name no defect concerns.
  const r = await knockout("moved-sibling", { MOCK_KO_FAMILIES: JSON.stringify([[NAME, SIBLING]]), MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_KO_CORRECTED_BAND: "High", MOCK_KO_CORRECTION_MOVES: SIBLING });
  const work = r.json(driverDir(r.dir, "knockout-correction-work.json"));
  assert.equal(work.stoodDown, undefined, "a move outside the defects stood the correction down");
  assert.equal(r.review.outcome, "corrected");
  assert.equal(r.review.movedOutsideDefects, 1, "the run log does not count the name that moved");
  assert.equal(r.of(r.findings, NAME).rating, "High", "the correction did not ship");
  const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
  assert.deepEqual(record.movedOutsideDefects.map((m) => m.name), [SIBLING], "the record does not keep what moved outside the defects");
  const kept = record.movedOutsideDefects[0];
  assert.deepEqual(kept.before.mark, r.of(work.rated, SIBLING), "the record does not keep the name as it was rated");
  assert.notDeepEqual(kept.after.mark, kept.before.mark, "the record does not keep the name as it moved");
  assert.equal(record.comparisonComplete, true);
});

test("a repair that answers one defect of two is kept, and the one no answer reached stays open for the reviewing lawyer", async () => {
  const other = { kind: "contradiction", mark: SIBLING, problem: "The second name's opening read disagrees with its band." };
  const r = await knockout("partial", { MOCK_KO_MATERIAL: JSON.stringify([DEFECT, other]), MOCK_KO_CORRECTED_BAND: "High", MOCK_KO_CORRECTION_PARTIAL: "1" });
  assert.equal(r.of(r.findings, NAME).rating, "High", "the valid repair stands though the stage did not complete");
  const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
  assert.deepEqual(record.outcomes.map((o) => o.outcome), ["findings-changed", "not-answered"]);
  assert.deepEqual(record.open.map((o) => [o.mark, o.state]), [[SIBLING, "not-answered"]], "the defect no one answered stays open");
  assert.ok((await notes("partial")).includes(`Not answered: ${other.problem}`), "the reviewing lawyer sees which one no answer reached");
});

test("a repair may weigh a filing held under another name: it reaches that name's report as weighed, and no count moves", async () => {
  const FILING = { record_id: "tm_sibling", mark_text: "MOSSVALE DRINKS", owner_name: "Invented Bottlers", status: "Registered", classes: [4] };
  const lister = async (term) => (term === SIBLING ? { ok: true, total: 1, records: [FILING] } : { ok: true, total: 0, records: [] });
  const read = "Held under the other name, and its goods meet the goods asked about here.";
  const r = await knockout("cross-name", { MOCK_KO_MATERIAL: JSON.stringify([{ kind: "missing", mark: NAME, problem: "A filing held for this batch bears on this name.", rests_on: ["tm_sibling"] }]),
    MOCK_KO_CORRECTED_BAND: "High", MOCK_KO_CORRECTED_READS: JSON.stringify([{ recordId: "tm_sibling", read, band: "High" }]) },
    { recordLister: lister, countExecutor: async (term, p) => ({ ok: true, total: term === SIBLING && p.key === "identical" ? 1 : 0 }) });
  assert.equal(r.review.outcome, "corrected", JSON.stringify(r.review));
  assert.deepEqual(r.of(r.findings, NAME).registerReads.map((x) => x.recordId), ["tm_sibling"], "the correction may use the filing the check raised");
  const records = r.json(driverDir(r.dir, "register-records.json"));
  const here = records.marks.find((m) => m.name === NAME), there = records.marks.find((m) => m.name === SIBLING);
  assert.deepEqual(here.records.map((x) => [x.recordId, x.matchedForm, x.matchedBasis, x.foundUnder?.name]), [["tm_sibling", null, null, SIBLING]]);
  assert.equal(here.fetched, 0, "this name's own searches found no more than they did");
  assert.deepEqual(there.records.map((x) => [x.recordId, x.matchedForm]), [["tm_sibling", SIBLING]], "it stays where it was found");
  assert.match(here.terms.map((t) => t.state).join(), /zero|not-asked/, "and its questions are as they were");
  const pool = join(ROOT, "pool");
  const files = readdirSync(pool, { recursive: true }).map(String);
  const page = files.find((f) => f.includes("cross-name") && f.endsWith("report-quillbrae.html"));
  assert.ok(page, `no report page for the name: ${files.filter((f) => f.includes("cross-name")).join(", ")}`);
  const html = readFileSync(join(pool, page), "utf8");
  assert.ok(html.includes(read), "its report shows the filing it weighed, with the read");
  assert.ok(html.includes("MOSSVALE DRINKS"), "and the filing's own mark");
  assert.ok(!/Found (?:under|by)[^<]*MOSSVALE/.test(html), "and no line says it was found by a search on the other name");
});

test("an answer by class group reaches the report and the email, a name with none reads as before, and a correction changes the split", async () => {
  const split = [{ band: "Manageable", classes: [9, 28] }, { band: "Low", classes: [3, 21] }];
  const reports = (codename) => {
    const pool = join(ROOT, "pool");
    const files = readdirSync(pool, { recursive: true }).map(String).filter((f) => f.includes(codename));
    const read = (end) => readFileSync(join(pool, files.find((f) => f.endsWith(end))), "utf8");
    return { name: read("report-quillbrae.html"), sibling: read("report-mossvale.html") };
  };
  const chips = (html) => [...html.matchAll(/<span class="ko-band"[^>]*>([^<]+)<\/span>\s*<p class="ko-classes">Classes ([^<]+)<\/p>/g)].map((m) => [m[1], m[2]]);
  const r = await knockout("split", { MOCK_KO_CLASS_GROUPS: JSON.stringify({ [NAME]: split }) });
  assert.deepEqual(r.of(r.findings, NAME).classGroups.map((g) => g.band), ["Manageable", "Low"]);
  assert.equal(r.of(r.findings, SIBLING).classGroups, undefined, "the other name sent none");
  const { name, sibling } = reports("split");
  assert.deepEqual(chips(name).slice(0, 2), [["Manageable", "9, 28"], ["Low", "3, 21"]], "the band column prints each group");
  assert.equal(chips(sibling).length, 1, "a name with no groups keeps its one chip");
  const mail = readFileSync(join(r.dir, "email-body.md"), "utf8");
  assert.match(mail, /Manageable — Classes 9, 28; Low — Classes 3, 21/, "the email says each group's band and classes");

  const moved = [{ band: "High", classes: [9] }, { band: "Moderate", classes: [28] }, { band: "Low", classes: [3, 21] }];
  const c = await knockout("resplit", { MOCK_KO_CLASS_GROUPS: JSON.stringify({ [NAME]: split }), MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_KO_CORRECTED_BAND: "High", MOCK_KO_CORRECTED_GROUPS: JSON.stringify(moved) });
  assert.equal(c.review.outcome, "corrected", JSON.stringify(c.review));
  assert.deepEqual(c.of(c.findings, NAME).classGroups.map((g) => g.band), ["High", "Moderate", "Low"]);
  assert.deepEqual(chips(reports("resplit").name).slice(0, 3), [["High", "9"], ["Moderate", "28"], ["Low", "3, 21"]], "the report reads the corrected split");
  assert.match(readFileSync(join(c.dir, "email-body.md"), "utf8"), /High — Classes 9; Moderate — Classes 28; Low — Classes 3, 21/);
});

test("a correction that moves the rating and leaves the groups behind is refused, so the two cannot disagree on the page", async () => {
  const split = [{ band: "Manageable", classes: [9, 28] }, { band: "Low", classes: [3, 21] }];
  const r = await knockout("stale-split", { MOCK_KO_CLASS_GROUPS: JSON.stringify({ [NAME]: split }), MOCK_KO_MATERIAL: JSON.stringify([DEFECT]), MOCK_KO_CORRECTED_BAND: "High" });
  assert.equal(r.review.outcome, "correction-failed", JSON.stringify(r.review));
  assert.equal(r.of(r.findings, NAME).rating, "Manageable", "the rated band stands");
  assert.deepEqual(r.of(r.findings, NAME).classGroups.map((g) => g.band), ["Manageable", "Low"], "with the groups that agree with it");
});

test("a source the rating lost and never restored goes to the correction, though the check raised nothing", async () => {
  const clean = await knockout("source-control");
  assert.ok(clean.of(clean.findings, NAME).findings.length, "premise: the rated name holds a finding");
  // The rating's call is the real transport's, so the loss is planted the way a model's bad citation lands.
  const r = await knockout("source-lost", { MOCK_KO_CITE_NOWHERE: "https://nowhere.example.test/invented", MOCK_KO_CORRECTED_BAND: "High" });
  assert.ok(r.stages.includes("knockout-correct#0"), `no correction was dispatched: ${r.stages}`);
  const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
  assert.ok(record.defects.some((x) => x.kind === "source" && /not traceable to a recorded research payload for this order/.test(x.problem)), JSON.stringify(record.defects));
});

test("a repair the rating step proposed goes to the check, stays on the record if the check fails, and keeps the changed work", async () => {
  const NOWHERE = "https://nowhere.example.test/invented";
  const settled = await knockout("source-amended", { MOCK_KO_CITE_NOWHERE: NOWHERE, MOCK_KO_CITE_NOWHERE_THEN: "amended" });
  assert.ok(settled.stages.includes("knockout-review"), "the check runs");
  assert.ok(!settled.stages.includes("knockout-correct#0"), "a proposed repair is not a defect until the check says so");
  assert.equal(existsSync(driverDir(settled.dir, "knockout-corrections.json")), false, "an accepted read settles it");
  for (const then of ["amended", "removed"]) {
    const r = await knockout(`source-${then}-unread`, { MOCK_KO_CITE_NOWHERE: NOWHERE, MOCK_KO_CITE_NOWHERE_THEN: then, MOCK_FAIL_STAGE: "record_knockout_review" });
    assert.equal(r.review.outcome, "stage-failed");
    const record = r.json(driverDir(r.dir, "knockout-corrections.json"));
    assert.deepEqual(record.open.map((o) => [o.kind, o.mark, o.state]), [["source", NAME, "not-rechecked"], ["source", SIBLING, "not-rechecked"]], then);
    assert.match(record.open[0].problem, /not traceable to a recorded research payload for this order/);
    assert.ok((await notes(`source-${then}-unread`)).includes(`Corrected, but not read again: ${record.open[0].problem}`), "the reviewing lawyer sees it, and why it is open");
    if (then === "amended") assert.equal(r.of(r.findings, NAME).findings[0].net, "An amended claim, on what the run holds.", "the valid changed work stays");
  }
});

test("the check is given the claim as it stood beside the source left out", () => {
  const row = { mark: NAME, name: "ONE", cited: "https://nowhere.example.test/x", was: { net: "The owner holds the market.", basis: "A survey." } };
  assert.equal(sourceAnswerLine(row), `- "QUILLBRAE", finding "ONE": it cited "https://nowhere.example.test/x". The claim then: "The owner holds the market.", on the ground "A survey.".`);
  assert.match(sourceAnswerLine({ ...row, removed: true }), /finding "ONE", since removed: it cited/);
});

test("the check is handed the findings the rating step amended after losing a source", () => {
  const K = koPaths(mkdtempSync(join(tmpdir(), "ko-source-lines-")));
  const with_ = KO_STAGES["knockout-review"].message({ K, evidenceLines: [], firstReadLines: [], sourceAnswers: ['- "QUILLBRAE", finding "ONE": it cited "https://nowhere.example.test/x".'] });
  assert.match(with_, /THE FINDINGS THAT CITED THEM CHANGED AFTERWARDS\. Read each against that problem/);
  assert.match(with_, /finding "ONE": it cited/);
  assert.doesNotMatch(KO_STAGES["knockout-review"].message({ K, evidenceLines: [], firstReadLines: [] }), /CHANGED AFTERWARDS/, "and nothing is said where there is none");
});

test("the check reads the knockout's own doctrine and the frozen framework, and no writing standard", () => {
  const K = koPaths(mkdtempSync(join(tmpdir(), "ko-doctrine-")));
  const msg = KO_STAGES["knockout-review"].message({ K });
  for (const manual of ["skills/knockout-assess/SKILL.md", "skills/clearance-decision/weighing.md", "skills/clearance-decision/ruled-text.md"]) {
    assert.ok(msg.includes(manual), `the check is not given ${manual}`);
    assert.ok(KO_STAGES["knockout-review"].skillReads.includes(manual), `${manual} is not declared`);
  }
  assert.ok(!msg.includes("report-prose.md") && !KO_STAGES["knockout-review"].skillReads.includes("skills/clearance-search/report-prose.md"), "the check rewrites nothing, so it reads no writing standard");
  assert.match(msg, /Apply the frozen framework, the knockout assessment manual and the judging manual's weighing and ruled text\. An unidentified owner is an explicit evidence gap, not by itself grounds to remove or lower a finding's band\./);
});

test("a correction brings classesDriving with the other answers that rest on its repair", () => {
  const K = koPaths(mkdtempSync(join(tmpdir(), "ko-driving-")));
  const work = correctionWork({ rated: rated(), material: [{ kind: "band", mark: NAME, finding: 1, problem: "p", rests_on: ["x"] }], chunks: [[NAME, SIBLING]] });
  const msg = KO_STAGES["knockout-correct"].message({ K, work, chunkNo: 0, chunkMarks: [{ name: NAME }, { name: SIBLING }], framework: { bands: [{ label: "High" }, { label: "Low" }] } });
  assert.match(msg, /`classGroups`, `classesDriving`, its `registerReads`/);
});

test("with no material defect nothing more is dispatched", async () => {
  const r = await knockout("clean");
  assert.deepEqual(r.stages.filter((s) => /correct|review/.test(s)), ["knockout-review"]);
  assert.equal(existsSync(driverDir(r.dir, "knockout-correction-work.json")), false);
});

// ── WHAT THE FILES ESTABLISH ABOUT THE REGISTER ──────────────────────────────────────────────────────

test("a skip is read from what the run recorded, and a missing file establishes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "ko-lane-"));
  mkdirSync(driverDir(dir), { recursive: true });
  const K = koPaths(dir);
  const msg = () => KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: NAME }], chunkTotal: 1, framework: { bands: [{ label: "High" }] }, frameworkPath: null, frameworkMethod: null });
  assert.equal(registerLaneState(dir).state, "unknown");
  assert.ok(msg().includes("The saved material does not establish whether the register search ran. Weigh the evidence supplied. The report states what the register covered."));
  writeFileSync(driverDir(dir, "register-counts.json"), "{}");
  assert.equal(registerLaneState(dir).state, "unavailable");
  // A counts file alone makes the state unavailable, so the line names no cause and points the rater at nothing to describe.
  assert.ok(msg().includes("No register listing is available to this assessment. Weigh the evidence supplied. The report states what the register covered."));
  assert.ok(!msg().includes(K.registerCounts), "the rater is not pointed at the counts to describe them");
  writeFileSync(driverDir(dir, "register-records.json"), JSON.stringify({ unavailable: "the listing could not run", marks: [] }));
  assert.deepEqual(registerLaneState(dir), { state: "unavailable", reason: "the listing could not run" });
  assert.ok(!msg().includes("the listing could not run"), "the recorded reason reaches the report from code, not through the rater");
  writeFileSync(driverDir(dir, "register-records.json"), JSON.stringify({ marks: [{ name: NAME, records: [] }] }));
  assert.equal(registerLaneState(dir).state, "held", "an empty carried list is a register that ran");
  assert.doesNotMatch(msg(), /was skipped on this run/);
  writeFileSync(driverDir(dir, REGISTER_LANE_FILE), JSON.stringify({ skipped: true }));
  assert.equal(registerLaneState(dir).state, "skipped");
  assert.ok(msg().includes("The register component was skipped on this run, so it holds no filings."));
});

// ── WHAT A CALL MAY REACH ────────────────────────────────────────────────────────────────────────────

const finding = (ordinal, name, band = "Medium") => ({ ordinal, name, owner: "Invented Owner", band, net: `${name} net`, type: "Active Business", evidence: ["https://example.test/a"], basis: `${name} basis` });
const rated = () => ({ chunkSummary: `An opening line.\n\n## ${NAME}\nRated Medium.\n\n## ${SIBLING}\nRated Low.`,
  marks: [{ name: NAME, rating: "Medium", ratingQualifier: null, basis: "b", assessment: "a", findings: [finding(1, "ONE"), finding(2, "TWO")] },
    { name: SIBLING, rating: "Low", ratingQualifier: null, basis: "b", assessment: "a", findings: [finding(1, "THREE", "Low")] }] });
const work = (defects) => correctionWork({ rated: rated(), material: defects, chunks: [[NAME, SIBLING]] });
const apply = (defects, call) => {
  const base = rated();
  return applyCorrectionCall({ held: base, call, scope: chunkScope(work(defects), 0, base) });
};

test("a call may reach a name no defect concerns, saying why for each finding it changes there", () => {
  const onOne = [{ kind: "band", mark: NAME, finding: 1, problem: "p", rests_on: ["x"] }];
  const siblingFinding = { ...finding(1, "THREE", "Low"), note: "follows the repair" };
  assert.match(apply(onOne, { marks: [{ name: SIBLING, findings: [siblingFinding] }] }).reason, /No defect concerns this name\. List each finding you change or remove on it/);
  const why = { marks: [{ name: SIBLING, findings: [siblingFinding] }], answers: [{ defect: 1, outcome: "changed", why: "w", findings: [1] }] };
  assert.equal(apply(onOne, why).ok, true, "a change answered for in the defect's findings was refused");
  const ok = apply(onOne, { marks: [{ name: NAME, findings: [{ ...finding(1, "ONE"), band: "High" }] }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.chunk.marks[0].findings[0].band, "High");
  assert.deepEqual(ok.chunk.marks[0].findings[1], finding(2, "TWO"), "the finding not sent stands");
  assert.deepEqual(ok.chunk.marks[1], rated().marks[1], "the sibling stands, and was not sent");
  // A summary block that moves under such a name is recorded and rechecked with it (movedOutsideScope), not refused.
  assert.equal(apply(onOne, { chunkSummary: `An opening line.\n\n## ${NAME}\nRated Medium.\n\n## ${SIBLING}\nRated Low, as before.` }).ok, true);
  assert.equal(apply(onOne, { chunkSummary: `A new opening line.\n\n## ${NAME}\nRated Medium, for a new reason.\n\n## ${SIBLING}\nRated Low.` }).ok, true, "the opening line and the name's own block may move");
});

// One owner's finding copied onto both names, as a filing or a lead bearing on each is.
const sharedChunk = () => {
  const base = rated();
  base.marks[1].findings = [finding(1, "ONE"), finding(2, "THREE", "Low")];
  return base;
};
const onShared = [{ kind: "contradiction", mark: NAME, finding: 1, problem: "p", rests_on: ["x"] }];
const REFUSAL = "No defect concerns this name. List each finding you change or remove on it in the `findings` of the defect your repair serves, and say why in that answer.";
const applyShared = (call) => {
  const base = sharedChunk();
  return applyCorrectionCall({ held: base, call, scope: chunkScope(correctionWork({ rated: base, material: onShared, chunks: [[NAME, SIBLING]] }), 0, base) });
};

test("a line a defect names may be corrected on every name it prints on, and nothing else on that name", () => {
  const fixed = { ...finding(1, "ONE"), note: "corrected" };
  const ok = applyShared({ marks: [{ name: NAME, findings: [fixed] }, { name: SIBLING, findings: [fixed] }] });
  assert.equal(ok.ok, true, ok.reason);
  assert.deepEqual([ok.chunk.marks[0].findings[0].note, ok.chunk.marks[1].findings[0].note], ["corrected", "corrected"]);
  assert.deepEqual(ok.chunk.marks[1].findings[1], finding(2, "THREE", "Low"), "the other finding on that name stands");
  // Every other change on that name owes its reason in the answer's `findings`: refused without it, accepted with it.
  for (const [what, row, ordinal] of [
    ["another finding on that name", { name: SIBLING, findings: [{ ...finding(2, "THREE", "Low"), note: "x" }] }, 2],
    ["a removal", { name: SIBLING, findings: [fixed], remove_findings: [2] }, 2],
    ["a different finding under the same number", { name: SIBLING, findings: [{ ...finding(1, "OTHER") }] }, 1],
  ]) {
    assert.match(applyShared({ marks: [row] }).reason, /No defect concerns this name/, what);
    assert.equal(applyShared({ marks: [row], answers: [{ defect: 1, outcome: "changed", why: "w", findings: [ordinal] }] }).ok, true, `${what}, answered for`);
  }
  // A field of the name is read by the recheck; a rating that moves owes its dependent answers on any name.
  assert.equal(applyShared({ marks: [{ name: SIBLING, findings: [fixed], basis: "new" }] }).ok, true, "a field of the name itself");
  assert.match(applyShared({ marks: [{ name: SIBLING, rating: "High", findings: [fixed] }] }).reason, /dependent:/, "its rating, with nothing that rests on it");
});

test("a refused change to another name says what it owes there, and a name outside the chunk is told so", () => {
  const refused = applyShared({ marks: [{ name: SIBLING, findings: [{ ...finding(2, "THREE", "Low"), note: "x" }] }] }).reason;
  assert.ok(refused.endsWith(`: ${REFUSAL}`), `the refusal does not end with the shared sentence: ${refused}`);
  assert.match(applyShared({ marks: [{ name: "ABSENT", findings: [finding(1, "ONE")] }] }).reason, /this name is not in the chunk you were handed/);
});

test("a named finding corrected on another name is listed with the defect whose finding it is, and anything else there is listed too", () => {
  const base = sharedChunk();
  const w = correctionWork({ rated: { ...base, batch: {} }, material: onShared, chunks: [[NAME, SIBLING]] });
  const after = (sibling) => ({ marks: [base.marks[0], sibling], batch: {} });
  const shared = movedOutsideScope(w, after({ ...base.marks[1], findings: [{ ...finding(1, "ONE"), note: "corrected" }, finding(2, "THREE", "Low")] }));
  assert.deepEqual(shared.marks, [SIBLING], "a name whose shared finding changed is left out of the review's account");
  assert.deepEqual(shared.moved.map((m) => [m.name, m.defects]), [[SIBLING, [1]]], "the change is not tied to the defect that allowed it");
  assert.deepEqual(shared.moved[0].before.mark, base.marks[1]);
  assert.deepEqual(movedOutsideScope(w, after({ ...base.marks[1], basis: "drifted" })).moved.map((m) => [m.name, m.defects]), [[SIBLING, []]]);
  assert.deepEqual(movedOutsideScope(w, after({ ...base.marks[1], findings: [finding(1, "ONE"), { ...finding(2, "THREE", "Low"), note: "drifted" }] })).moved.map((m) => [m.name, m.defects]), [[SIBLING, []]]);
  assert.deepEqual(movedOutsideScope(w, after(base.marks[1])).moved, [], "an unchanged name was listed");
});

test("a repair reaches what it needs inside its own name, and every finding it moves is accounted for", () => {
  const scopeDefect = [{ kind: "scope", mark: NAME, problem: "The request asks about class 35, and neither finding reads for it." }];
  const base = rated();
  const scope = chunkScope(work(scopeDefect), 0, base);
  const both = apply(scopeDefect, { marks: [{ name: NAME, findings: [{ ...finding(1, "ONE"), band: "High" }, { ...finding(2, "TWO"), band: "High" }, finding(3, "NEW")] }] });
  assert.equal(both.ok, true, "a scope defect may reach several findings, and add one, with no ordinal named by the check");
  const answer = (row) => mergedAnswers([], [{ defect: 1, outcome: "changed", why: "Class 35 reaches both.", ...row }], scope, { base, chunk: both.chunk });
  assert.match(answer({ findings: [1, 2] }).reason, /finding 3 on QUILLBRAE changed, and no answer says which defect it serves/);
  assert.deepEqual(answer({ findings: [1, 2, 3] }).answers[0].findings, [1, 2, 3]);
  const named = [{ kind: "band", mark: NAME, finding: 1, problem: "p", rests_on: ["x"] }];
  const one = apply(named, { marks: [{ name: NAME, findings: [{ ...finding(1, "ONE"), band: "High" }] }] });
  assert.equal(mergedAnswers([], [{ defect: 1, outcome: "changed", why: "w" }], chunkScope(work(named), 0, base), { base, chunk: one.chunk }).ok, true, "the finding the defect names needs no claim");
});

test("a removal takes its finding out, and is accounted for the same way", () => {
  const onTwo = [{ kind: "band", mark: NAME, finding: 2, problem: "p", rests_on: ["x"] }];
  assert.deepEqual(apply(onTwo, { marks: [{ name: NAME, remove_findings: [2] }] }).chunk.marks[0].findings.map((f) => f.ordinal), [1]);
});

test("a rating that moves brings its dependent answers, and the summary has to carry the band", () => {
  const defects = [{ kind: "band", mark: NAME, problem: "p", rests_on: ["x"] }];
  assert.match(apply(defects, { marks: [{ name: NAME, rating: "High", assessment: "new" }] }).reason, /basis still reads for the old band/);
  assert.match(apply(defects, { marks: [{ name: NAME, rating: "High", basis: "new" }] }).reason, /assessment still reads for the old band/);
  assert.match(apply(defects, { marks: [{ name: NAME, rating: "High", basis: "new", assessment: "new" }] }).reason, /chunkSummary still reads for the old band/);
  assert.match(apply(defects, { marks: [{ name: NAME, rating: "High", basis: "new", assessment: "new" }], chunkSummary: `## ${NAME}\nRated Medium.\n\n## ${SIBLING}\nRated Low.` }).reason, /does not carry its band, High/);
  assert.equal(apply(defects, { marks: [{ name: NAME, rating: "High", basis: "new", assessment: "new" }], chunkSummary: `## ${NAME}\nRated High.\n\n## ${SIBLING}\nRated Low.` }).ok, true);
});

test("an answer of changed has to show a change, and a defect not yet answered stays open without costing what the call repaired", () => {
  const defects = [{ kind: "band", mark: NAME, finding: 1, problem: "p", rests_on: ["x"] }];
  const base = rated();
  const scope = chunkScope(work(defects), 0, base);
  const answer = (received, chunk = base) => mergedAnswers([], received, scope, { base, chunk });
  assert.deepEqual(answer([]).open, [1], "left open, not refused");
  assert.match(answer([{ defect: 9, outcome: "stands", why: "w" }]).reason, /no defect 9/);
  assert.match(answer([{ defect: 1, outcome: "changed", why: "w" }]).reason, /nothing on QUILLBRAE differs/);
  assert.match(answer([{ defect: 1, outcome: "stands", why: " " }]).reason, /carries no reason/);
  assert.deepEqual(answer([{ defect: 1, outcome: "stands", why: "the evidence does not support it" }]).open, []);
});

test("a correction's answer is bound to its chunk as it stands, and a name the record cannot stand with goes back alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "ko-receipt-"));
  mkdirSync(driverDir(dir), { recursive: true });
  const base = rated();
  const chunkFile = knockoutAssessChunkFile(dir, 0);
  writeFileSync(chunkFile, JSON.stringify(base));
  const w = work([{ kind: "band", mark: NAME, finding: 1, problem: "p", rests_on: ["x"] }, { kind: "contradiction", mark: SIBLING, problem: "q" }]);
  writeFileSync(correctionWorkPath(dir), JSON.stringify(w));
  keepChunkBases(dir, [0]);
  const receipt = knockoutCorrectionFile(dir, 0);
  assert.match(validateKnockoutCorrectionFile(receipt, "{}").reason, /not chunk 0's/, "an empty answer establishes nothing");
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  const changed = { ...base, chunkSummary: `## ${NAME}\nRated High.\n\n## ${SIBLING}\nRated Low.`, marks: [{ ...base.marks[0], rating: "High" }, { ...base.marks[1], basis: "new" }] };
  const text = JSON.stringify(changed);
  writeFileSync(chunkFile, text);
  const answers = [{ defect: 1, outcome: "changed", why: "w" }, { defect: 2, outcome: "changed", why: "w" }];
  const doc = { chunk: 0, chunkSha: sha(text), answers };
  assert.match(validateKnockoutCorrectionFile(receipt, JSON.stringify({ ...doc, chunkSha: "stale" })).reason, /not of the chunk as it now stands/);
  assert.match(validateKnockoutCorrectionFile(receipt, JSON.stringify({ ...doc, answers: answers.slice(0, 1) })).reason, /defect 2 has no answer/);
  assert.deepEqual(validateKnockoutCorrectionFile(receipt, JSON.stringify(doc)), { ok: true });
  writeFileSync(receipt, JSON.stringify(doc));
  rollBackName(dir, w, NAME);
  const after = JSON.parse(readFileSync(chunkFile, "utf8"));
  assert.equal(after.marks[0].rating, "Medium", "the name goes back as rated");
  assert.equal(after.marks[1].basis, "new", "and the other repair stays");
  assert.match(summaryBlock(after.chunkSummary, NAME), /Rated Medium/, "and its block with it");
  const kept = JSON.parse(readFileSync(receipt, "utf8"));
  assert.deepEqual([kept.answers.map((a) => a.defect), kept.rolledBack], [[2], [1]]);
  assert.deepEqual(validateKnockoutCorrectionFile(receipt, JSON.stringify(kept)), { ok: true }, "a resumed run does not ask again");
});

// ── WHAT THE DRIVER SAW, THROUGH A RENUMBERING ───────────────────────────────────────────────────────

test("what moved is read by a finding's identity, because the gate renumbers on the band, and a defect no one answered says so", () => {
  const withSummary = (doc) => ({ ...doc, batch: { executiveSummary: doc.chunkSummary } });
  const w = correctionWork({ rated: withSummary(rated()), material: [{ kind: "band", mark: NAME, finding: 2, problem: "p", rests_on: ["x"] }], chunks: [[NAME, SIBLING]] });
  const answered = new Map([[1, { defect: 1, outcome: "changed", why: "w" }]]);
  const after = withSummary(rated());
  after.marks[0].findings = [{ ...finding(2, "TWO", "High"), ordinal: 1 }, { ...finding(1, "ONE"), ordinal: 2 }];
  assert.deepEqual(correctionOutcomes(w, after, answered).map((o) => [o.outcome, o.targets]), [["findings-changed", ["TWO"]]]);
  assert.deepEqual(movedOutsideScope(w, after), { marks: [], blocks: [], moved: [], complete: true }, "inside an affected name the repair may move what it needs");
  const removed = withSummary(rated());
  removed.marks[0].findings = [finding(1, "ONE")];
  assert.deepEqual(correctionOutcomes(w, removed, answered).map((o) => [o.outcome, o.removed]), [["findings-removed", ["TWO"]]]);
  assert.deepEqual(correctionOutcomes(w, withSummary(rated())).map((o) => o.outcome), ["not-answered"]);
  const moved = withSummary(rated());
  moved.marks[1].basis = "moved";
  moved.batch.executiveSummary = moved.batch.executiveSummary.replace("Rated Low.", "Rated Slight.");
  const seen = movedOutsideScope(w, moved);
  assert.deepEqual([seen.marks, seen.blocks, seen.complete], [[SIBLING], [SIBLING], true]);
  assert.deepEqual(seen.moved.map((m) => [m.name, m.before.mark.basis, m.after.mark.basis]), [[SIBLING, "b", "moved"]], "what moved is kept with its before and after");
  // A record that cannot be read cannot show that nothing moved.
  assert.equal(movedOutsideScope(w, null).complete, false);
  assert.equal(movedOutsideScope({ ...w, rated: null }, moved).complete, false);
});

// ── THE CHECK'S OWN ANSWER ───────────────────────────────────────────────────────────────────────────

test("a material row is held to its shape, and to what this run holds", () => {
  assert.match(acceptKnockoutReview({ material: [{ kind: "taste", mark: NAME, problem: "p" }] }).reason, /kind is one of/);
  assert.match(acceptKnockoutReview({ material: [{ kind: "missing", mark: NAME, problem: "p" }] }).reason, /names no evidence/);
  assert.equal(acceptKnockoutReview({ material: [{ kind: "band", mark: NAME, problem: "The framework's rule 3 caps this band." }] }).ok, true, "a defect about the framework may name its source in problem");
  assert.match(acceptKnockoutReview({ material: [{ kind: "scope", mark: NAME }] }).reason, /says nothing about what is wrong/);
  assert.equal(acceptKnockoutReview({ material: [{ kind: "scope", mark: NAME, problem: "class 35 was asked for" }] }).ok, true, "scope rests on the request, and a material row is an answer");

  const dir = mkdtempSync(join(tmpdir(), "ko-material-"));
  mkdirSync(driverDir(dir), { recursive: true });
  mkdirSync(join(dir, "research"), { recursive: true });
  writeFileSync(join(dir, "knockout-findings.json"), JSON.stringify(rated()));
  writeFileSync(driverDir(dir, "register-records.json"), JSON.stringify({ marks: [{ name: NAME, records: [{ recordId: "/mark/em/carried" }], setAsideRecords: [{ recordId: "/mark/em/aside" }] }] }));
  writeFileSync(join(dir, "research", "quillbrae.md"), "A held page: https://example.test/held");
  writeFileSync(join(dir, "research", "owner-invented-owner-0123456789.md"), "An owner search's page: https://example.test/owner");
  writeFileSync(join(dir, "research", "owner-gone-owner-abcdef0123.md"), "An owner search for a filing no longer held: https://example.test/owner-gone");
  writeFileSync(driverDir(dir, "owner-checks.json"), JSON.stringify({ schema: 1, checks: [
    { mark: NAME, owner: "Invented Owner", recordIds: ["/mark/em/carried"], ok: true, payloadFile: "owner-invented-owner-0123456789.md" },
    { mark: NAME, owner: "Gone Owner", recordIds: ["/mark/em/gone"], ok: true, payloadFile: "owner-gone-owner-abcdef0123.md" },
  ] }));
  mkdirSync(driverDir(dir, "web-results"), { recursive: true });
  writeFileSync(driverDir(dir, "web-results", "raw.json"), JSON.stringify({ url: "https://example.test/raw-only" }));
  writeFileSync(join(dir, "research", "mossvale.md"), "The other name's web result: https://example.test/other-web");
  const check = (m) => validateKnockoutReviewFile(knockoutReviewFile(dir), JSON.stringify({ material: [m] }));
  assert.match(check({ kind: "band", mark: "STRANGER", problem: "p", rests_on: ["x"] }).reason, /not a name on this record/);
  assert.match(check({ kind: "band", mark: NAME, finding: 9, problem: "p", rests_on: ["/mark/em/carried"] }).reason, /does not hold/);
  assert.match(check({ kind: "band", mark: NAME, problem: "p", rests_on: ["/mark/em/invented"] }).reason, /not traceable to a recorded research payload for this order, a filing held for this order, or a recorded owner check linked to a held filing, or a question this run asked\. Copy a recordId, question qid, or URL from what this run holds\./);
  assert.equal(check({ kind: "band", mark: NAME, problem: "p", rests_on: ["https://example.test/owner"] }).ok, true, "an owner check linked to a held filing is held evidence");
  assert.match(check({ kind: "band", mark: NAME, problem: "p", rests_on: ["https://example.test/owner-gone"] }).reason, /not traceable/, "and one linked to none is not");
  assert.equal(check({ kind: "band", mark: NAME, problem: "p", rests_on: ["https://example.test/other-web"] }).ok, true, "another name's recorded payload is held evidence");
  assert.match(check({ kind: "band", mark: NAME, problem: "p", rests_on: ["https://example.test/raw-only"] }).reason, /not traceable/, "a URL only in raw web results is not");
  assert.equal(check({ kind: "exclusion", mark: NAME, problem: "p", rests_on: ["/mark/em/aside"] }).ok, true, "a filing set aside can be raised");
  assert.equal(check({ kind: "missing", mark: NAME, problem: "p", rests_on: ["https://example.test/held"] }).ok, true, "a URL in the name's payload can be raised");
});

test("a reference the run does not hold is refused at the call, in the turn, and a question's qid is held", () => {
  const dir = mkdtempSync(join(tmpdir(), "ko-material-call-"));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(join(dir, "knockout-findings.json"), JSON.stringify(rated()));
  writeFileSync(driverDir(dir, "register-records.json"), JSON.stringify({ marks: [{ name: NAME, records: [{ recordId: "/mark/em/held" }], terms: [{ qid: "supp:asked" }] }] }));
  const call = (rests_on) => recordKnockoutReview(dir, { material: [{ kind: "missing", mark: NAME, problem: "p", rests_on }] });
  const refused = call(["/mark/em/invented"]);
  assert.match(String(refused.refused), /rests on "\/mark\/em\/invented", which is not traceable to a recorded research payload for this order/);
  assert.equal(refused.written, null);
  assert.equal(existsSync(knockoutReviewFile(dir)), false, "nothing is written for the stage to refuse afterwards");
  assert.ok(call(["/mark/em/held", "supp:asked"]).written, "a held filing and a question the run asked are held");
  assert.equal(recordKnockoutReview(mkdtempSync(join(tmpdir(), "ko-no-record-")), { material: [{ kind: "scope", mark: NAME, problem: "p" }] }).refused, null, "with no record on disk the stage's own check says it could not look");
});

test("the correction's dispatch names each defect, in the chunk's own numbering", () => {
  const dir = mkdtempSync(join(tmpdir(), "ko-dispatch-"));
  const chunkFile = join(dir, "knockout-assess-0.json");
  const chunk = rated();
  chunk.marks[0].findings = [finding(5, "TWO"), finding(6, "ONE")];
  writeFileSync(chunkFile, JSON.stringify(chunk));
  const w = work([{ kind: "band", mark: NAME, finding: 2, problem: "The second conflict is rated too low.", rests_on: ["/mark/em/x"] }]);
  const K = { runDir: dir, assessChunk: () => chunkFile, plan: join(dir, "plan.json"), research: (k) => join(dir, "research", `${k}.md`), registerRecords: join(dir, "absent"), inboundRequest: join(dir, "absent"), confirmationBrief: join(dir, "absent") };
  const msg = KO_STAGES["knockout-correct"].message({ K, chunkNo: 0, work: w, chunkMarks: [{ name: NAME }, { name: SIBLING }] });
  assert.match(msg, /1\. \[band\] "QUILLBRAE", finding 5 \(TWO\): The second conflict is rated too low\. Rests on: \/mark\/em\/x\./);
  assert.ok(msg.includes("Change a name no defect concerns only for a finding it shares with a name you repair, or an answer that depends on your repair; a shared rating alone is not such a dependency. List each finding you change or remove there in that defect's `findings`, and say why. Within an affected name, repair the findings and dependent answers needed to resolve the defect, and explain their connection to it. Leave unrelated findings unchanged."));
  assert.ok(msg.includes("A filing held for this order may bear on more than one name. Weigh it against the particular name and its instructed scope, and cite its held recordId and source. Keep where it was found: using that filing does not mean its original search answered this name's register question."));
  assert.ok(msg.includes("A held source is one call away when the evidence above is not enough to decide a point"), "the correction is not told where a held source is");
  assert.doesNotMatch(msg, /quillbrae\.md|mossvale\.md/, "the correction is pointed at whole research payloads");
});

// THE KNOCKOUT'S CHECK AND ITS CORRECTION APPLY THE FRAMEWORK THEY ARE HANDED, as the clearance's review does. The sentence
// was approved word for word for the clearance review and then for these two stages; it is the one constant, stated once.
test("the review and the correction each name the frozen framework and state the approved sentence once", () => {
  const FW = "skills/clearance-search/risk-framework-invented-owner.md";
  const dir = mkdtempSync(join(tmpdir(), "ko-framework-"));
  const chunkFile = join(dir, "knockout-assess-0.json");
  writeFileSync(chunkFile, JSON.stringify(rated()));
  const w = work([{ kind: "band", mark: NAME, finding: 1, problem: "The first conflict is rated too low.", rests_on: ["/mark/em/x"] }]);
  const K = { runDir: dir, findings: join(dir, "findings.json"), researchDir: join(dir, "research"), assessChunk: () => chunkFile, plan: join(dir, "plan.json"), research: (k) => join(dir, "research", `${k}.md`),
    registerRecords: join(dir, "absent"), inboundRequest: join(dir, "absent"), confirmationBrief: join(dir, "absent"), ownerChecks: join(dir, "absent") };
  const sessions = {
    "the review": KO_STAGES["knockout-review"].message({ K, frameworkPath: FW }),
    "the correction": KO_STAGES["knockout-correct"].message({ K, frameworkPath: FW, chunkNo: 0, work: w, chunkMarks: [{ name: NAME }, { name: SIBLING }] }),
  };
  for (const [label, msg] of Object.entries(sessions)) {
    assert.equal(String(msg).split(REVIEW_APPLIES_THE_SUPPLIED_FRAMEWORK).length - 1, 1, `${label}: the sentence is not stated exactly once`);
    assert.ok(String(msg).includes(FW), `${label}: the frozen framework is not named`);
  }
  assert.equal(REVIEW_APPLIES_THE_SUPPLIED_FRAMEWORK,
    "Apply the frozen risk framework supplied for this run. If it or another required instruction is missing or unreadable, report the missing input; do not search other folders for a replacement.");
});


// ── THE FLAGGED FIELDS RIDE THE CORRECTION ALREADY OWED (design, 2026-11-29: 1491 row 3) ─────────────────────────────────────
//
// A group the review sends to correction is handed its names' visible sentences over the limit, as rated, with the lint's own
// repair line: its own fields, the findings its defects name, and its block of the group summary. A name no defect concerns,
// a finding no defect names and a group with no defect are handed nothing, so no turn is added for them.
const LONG = "This sentence runs well past the limit because it keeps adding clause after clause about the filing, the goods, the owner and the market until no reader can hold it.";
test("a correction is handed its names' long sentences with the lint's repair line, and nothing outside its scope", async () => {
  const { longSentencesInScope } = await import("../knockout-plain-language.mjs");
  const { lengthRepairSay } = await import("../plain-register.mjs");
  const chunk = rated();
  chunk.marks[0].basis = LONG;                                 // the defect's name: its own field
  chunk.marks[0].findings[1].net = LONG;                        // the finding the defect names
  chunk.marks[0].findings[0].net = LONG;                        // a finding no defect names: left out
  chunk.marks[1].basis = LONG;                                  // a name no defect concerns: left out
  chunk.chunkSummary = `An opening line.\n\n## ${NAME}\n${LONG}\n\n## ${SIBLING}\n${LONG}`;
  const w = work([{ kind: "band", mark: NAME, finding: 2, problem: "The second conflict is rated too low.", rests_on: ["/mark/em/x"] }]);
  const scope = chunkScope(w, 0, chunk);
  const got = longSentencesInScope(chunk, scope).map((l) => [l.mark, l.field, l.ordinal]);
  assert.deepEqual(got.sort(), [[NAME, "basis", null], [NAME, "conflict", 2], [NAME, "summary", null]].sort());
  // The dispatch carries them, each with the lint's own line, after the defects.
  const dir = mkdtempSync(join(tmpdir(), "ko-long-"));
  const chunkFile = join(dir, "knockout-assess-0.json");
  writeFileSync(chunkFile, JSON.stringify(chunk));
  const K = { runDir: dir, assessChunk: () => chunkFile, plan: join(dir, "plan.json"), research: (k) => join(dir, "research", `${k}.md`), registerRecords: join(dir, "absent"), inboundRequest: join(dir, "absent"), confirmationBrief: join(dir, "absent") };
  const msg = KO_STAGES["knockout-correct"].message({ K, chunkNo: 0, work: w, chunkMarks: [{ name: NAME }, { name: SIBLING }] });
  assert.ok(msg.indexOf("THE VISIBLE SENTENCES OVER THE LIMIT") > msg.indexOf("THE DEFECTS."), "the block is not after the defects");
  assert.equal(msg.split("\n").filter((l) => l.includes(lengthRepairSay(LONG.split(/\s+/).length))).length, 3, "each long sentence in scope, with the lint's own line");
  assert.match(msg, new RegExp(`- "${NAME}", conflict, finding 2: "This sentence runs`));
  assert.doesNotMatch(msg, new RegExp(`- "${SIBLING}"`), "a name no defect concerns was handed a sentence to rewrite");
  // With no long sentence in scope, no block at all.
  const clean = mkdtempSync(join(tmpdir(), "ko-short-"));
  writeFileSync(join(clean, "knockout-assess-0.json"), JSON.stringify(rated()));
  const plain = KO_STAGES["knockout-correct"].message({ K: { ...K, runDir: clean, assessChunk: () => join(clean, "knockout-assess-0.json") }, chunkNo: 0, work: w, chunkMarks: [{ name: NAME }, { name: SIBLING }] });
  assert.doesNotMatch(plain, /THE VISIBLE SENTENCES OVER THE LIMIT/);
});

test("the lint's repair line is one sentence, read by the lint and by the correction alike", async () => {
  const { lengthRepairSay, SENTENCE_WORD_LIMIT } = await import("../plain-register.mjs");
  assert.equal(lengthRepairSay(31), `31 words in one sentence, and a visible line takes ${SENTENCE_WORD_LIMIT}. Split it — one idea per sentence, the conclusion first. Do not shorten it by dropping the reason.`);
});

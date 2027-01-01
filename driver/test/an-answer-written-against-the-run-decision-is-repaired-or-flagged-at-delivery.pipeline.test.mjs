// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the mock pipeline end to end, with invented names
//
// AN ANSWER WRITTEN AGAINST THE RUN DECISION IS REPAIRED OR FLAGGED AT DELIVERY, AND NOTHING ELSE MOVES.
//
// The run's own decision settles the four answers' tokens; the writer states them. Where a delivered answer's token is not
// the decided one, the delivery check holds it as a fault in the four-answers register: the
// writer's existing repair is handed it, in the fault's own line, or after a returned run decision in the words that say
// the run was decided again; a repaired answer reaches every surface; an answer the repair leaves stands as written and
// ships with the fault on the receipt. No code writes a token, no decision is taken again for it, and the report is never
// held back for it. An answer the writer left out keeps its own rule: it rides a repair already owed (2026-11-26).
//
// Four cases, each against the same run with no conflict: a first-time order, a run decision the review returned, an
// answer a later repair writes against the decision, and a resume. The engine is the mock; every name is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, chmodSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

const TEMP_DIRS = [];
after(() => { for (const d of TEMP_DIRS) rmSync(d, { recursive: true, force: true }); });

const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
chmodSync(CLAUDE, 0o755);
pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
process.env.CORSEARCH_SESSION_KEY ||= "test-offline";
process.env.PERPLEXITY_API_KEY ||= "test-offline";
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
process.env.CLEAROTRON_REGISTER_GAP_CLAMP ||= "0";
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";

const { RUN_REDECIDED_AFTER_RETURN } = await import("../steps/corrections.mjs");

const JOB = { id: "test-job", msgId: "<answers-against@x>", forwarder: "requester", forwarderDomain: "example.com",
  ref: "TMP8443", markName: "PROJECT NOVAPULSE", classes: [9, 41], provider: "corsearch" };
const ENGINE = { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE };
const MOCK_KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_FINDINGS_N", "MOCK_ANSWERS", "MOCK_ANSWERS_AGAINST", "MOCK_ANSWERS_REPAIR",
  "MOCK_ANSWERS_FROZEN", "MOCK_REDECIDED_RUN", "MOCK_CONCERN_RETURN", "MOCK_FAIL_STAGE", "MOCK_FAIL_STAGE_ONCE", "MOCK_NARRATIVE_OVER_CAP",
  "MOCK_NO_FOUR_ANSWERS", "MOCK_CLAUDE_CALL_LOG", "CLEAROTRON_RECOVERY_MAX"];

async function runPipeline(knobs, { root = null, codename = null } = {}) {
  if (!root) { root = mkdtempSync(join(tmpdir(), "clearotron-answers-against-")); TEMP_DIRS.push(root); }
  const calls = join(root, "calls.jsonl");
  for (const k of MOCK_KNOBS) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINE, CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced", MOCK_FINDINGS_N: "2",
    MOCK_CLAUDE_CALL_LOG: calls, ...knobs })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB }, codename ? { codename } : {});
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  let prompts = [];
  try { prompts = readFileSync(calls, "utf8").trim().split("\n").map((l) => String(JSON.parse(l).prompt ?? "")); } catch { /* none */ }
  return { res, events, prompts, root };
}

const DECIDED = { third_party_rights: "strong", objection_likelihood: "possible", registrability: "registrable", client_enforceability: "moderate" };
const label = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const record = (res) => JSON.parse(readFileSync(join(res.runDir, "concern-record.json"), "utf8"));
const answers = (res) => JSON.parse(readFileSync(join(res.runDir, "findings.json"), "utf8")).four_answers ?? {};
const decisionStarts = (events) => events.filter((e) => e.event === "stage" && String(e.stage).startsWith("concern-decision")).length;
const writerStarts = (events) => events.filter((e) => e.event === "stage" && e.stage === "synthesis").map((e) => e.trigger ?? "fresh");
const lintFailures = (events) => (events.filter((e) => e.event === "predelivery-lint-failed").at(-1)?.failures ?? []).map(String);
/** The delivery check's receipt: every check, as the delivered run recorded it. */
const receipt = (res) => JSON.parse(readFileSync(driverDir(res.runDir, "predelivery-lint.json"), "utf8"));
/** The receipt's failing check that states this conflict in the fault's own line, if any. */
const flagged = (res, line) => (receipt(res).checks ?? []).find((c) => c && c.pass === false && String(c.detail ?? "").includes(line)) ?? null;
// The writer's delivery-check repair, by its own opening words (the mock keys on the same phrase).
const WRITER_REPAIR = /the deterministic pre-delivery lint failed these checks|The deterministic pre-delivery checks found these faults in content rendered from that record/;
const writerRepairs = (prompts) => prompts.filter((p) => WRITER_REPAIR.test(p));
const againstLine = (key, decided, written) => `${key}: decided ${decided}, written ${written}`;
/** Whether the stages a writer repair makes stale ran after it: the review of the repair, then the overview. */
function staleRanAfterRepair(events) {
  const st = events.filter((e) => e.event === "stage").map((e) => `${e.stage}/${e.trigger ?? "fresh"}`);
  const at = st.lastIndexOf("synthesis/lint-repair");
  return at >= 0 && st.slice(at + 1).some((x) => x.startsWith("narrative-refutation/")) && st.slice(at + 1).includes("report-overview/stale-repair");
}
/** A four-answer conflict line, in the fault's own form, anywhere in a message. */
const ANY_AGAINST = /\b(third_party_rights|objection_likelihood|registrability|client_enforceability): decided [a-z-]+, written [a-z-]+/;
const codenameOf = (runDir) => runDir.split(/[\\/]/).pop().split("-").slice(3).join("-");
// The published surfaces: every file in the report folder a reader opens, and the email.
function surfaces(root) {
  const pool = join(root, "pool");
  const dir = readdirSync(pool, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(pool, e.name)).find((d) => existsSync(join(d, "report.html")));
  assert.ok(dir, "premise: the run published one report");
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
  return { html: read("report.html"), md: read("report.md"), data: read("report-data.json"), email: read("email-body.md") || read("email.md") };
}
const textOf = (html) => { let t = String(html), was; do { was = t; t = t.replace(/<[^>]*>/g, ""); } while (t !== was); return t; };
/** The objection answer as each surface states it: the page's answer row, the report data's token, and every line of the
 * markdown and the email naming it. */
function objectionAsStated(s) {
  const row = [...s.html.matchAll(/<div class="fa-row"><span class="fa-k">([^<]*)<\/span><span class="fa-v">([\s\S]*?)<\/span><\/div>/g)]
    .map((m) => ({ k: m[1], v: textOf(m[2]) })).find((r) => /objection/i.test(r.k));
  const lines = (t) => String(t).split("\n").filter((l) => /likelihood of objection|objection_likelihood/i.test(l));
  let data = null; try { data = JSON.parse(s.data).fourAnswers?.objection_likelihood?.token ?? null; } catch { /* no data file */ }
  return { page: row?.v ?? null, data, md: lines(s.md), email: lines(s.email) };
}

// ── THE BASELINE: no conflict ─────────────────────────────────────────────────────────────────────────────────────
let baseline;
test("no conflict: the answers stated as decided start no repair and carry no fault", async () => {
  baseline = await runPipeline({ MOCK_ANSWERS: "decided" });
  const { res, events, prompts } = baseline;
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(Object.fromEntries(Object.entries(record(res).run?.overallPosition ?? {}).map(([k, v]) => [k, v.token])), DECIDED, "premise: the mock decided the four tokens");
  assert.deepEqual(Object.fromEntries(Object.entries(answers(res)).map(([k, v]) => [k, v.token])), DECIDED, "premise: the writer stated them");
  assert.ok(!writerRepairs(prompts).some((p) => ANY_AGAINST.test(p)), "a writer was handed a conflict where there is none");
  assert.deepEqual(writerStarts(events), ["fresh"], "a run with no conflict started a writer repair");
  assert.ok(!(receipt(res).checks ?? []).some((c) => c && c.pass === false && ANY_AGAINST.test(String(c.detail ?? ""))), "the receipt carries a conflict on a run with none");
});

// ── A FIRST-TIME ORDER ───────────────────────────────────────────────────────────────────────────────────────────
test("first-time order: an answer written against the decision goes to the writer's repair in the fault's own line, and every surface states the decided token", async () => {
  const { res, events, prompts, root } = await runPipeline({ MOCK_ANSWERS: "decided", MOCK_ANSWERS_AGAINST: "objection_likelihood:unlikely", MOCK_ANSWERS_REPAIR: "fix" });
  assert.equal(res.ok, true, JSON.stringify(res));
  const handed = writerRepairs(prompts).filter((p) => p.includes(againstLine("objection_likelihood", "possible", "unlikely")));
  assert.ok(handed.length >= 1, "the writer's repair was not handed the answer written against the decision");
  assert.ok(handed.every((p) => !p.includes(RUN_REDECIDED_AFTER_RETURN.slice(0, 40))), "a first-time order's repair was told the run was decided again after a return");
  assert.ok(writerStarts(events).includes("lint-repair"), `no writer repair started: ${writerStarts(events)}`);
  assert.equal(answers(res).objection_likelihood?.token, "possible", "the repaired answer did not reach the delivered record");
  const s = objectionAsStated(surfaces(root));
  assert.ok(s.page && s.page.startsWith(label("possible")), `the page states the objection answer as: ${s.page}`);
  assert.equal(s.data, "possible", "the report data carries another token");
  for (const l of [...s.md, ...s.email]) assert.ok(!new RegExp(`\\b${label("unlikely")}\\b`).test(l), `a surface still states the written token: ${l}`);
  assert.ok(staleRanAfterRepair(events), "the review and the overview did not run again after the repair");
  assert.equal(decisionStarts(events), decisionStarts(baseline.events), "the fault started a decision session");
  assert.equal(flagged(res, againstLine("objection_likelihood", "possible", "unlikely")), null, "the fault stayed on the receipt after it was repaired");
});

test("first-time order: an answer the repair leaves stands as written, the report delivers, and the receipt carries the fault", async () => {
  const { res, events, prompts } = await runPipeline({ MOCK_ANSWERS: "decided", MOCK_ANSWERS_AGAINST: "objection_likelihood:unlikely", MOCK_ANSWERS_REPAIR: "keep" });
  assert.equal(res.ok, true, `the report was held back for the fault: ${JSON.stringify(res)}`);
  assert.ok(!res.postponed && !res.notCompleted, `the report was not delivered whole: ${JSON.stringify(res)}`);
  assert.ok(writerRepairs(prompts).some((p) => p.includes(againstLine("objection_likelihood", "possible", "unlikely"))), "the writer's repair was not handed the fault");
  assert.equal(answers(res).objection_likelihood?.token, "unlikely", "code rewrote the writer's token");
  const f = flagged(res, againstLine("objection_likelihood", "possible", "unlikely"));
  assert.ok(f, `the fault is not on the receipt: ${lintFailures(events)}`);
  assert.ok(lintFailures(events).includes(f.id), "the fault is on the receipt but not among the run's flagged checks");
  assert.equal(decisionStarts(events), decisionStarts(baseline.events), "the fault started a decision session");
});

test("a missing answer keeps its own rule: it starts no repair of its own", async () => {
  // The writer leaves the block out and owes no other repair: the existing rule keeps its flag and delivers (2026-11-26).
  const { res, events, prompts } = await runPipeline({ MOCK_NO_FOUR_ANSWERS: "1" });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(!writerStarts(events).includes("lint-repair"), `a missing answer started a writer repair: ${writerStarts(events)}`);
  assert.ok(!writerRepairs(prompts).some((p) => /\b(third_party_rights|objection_likelihood|registrability|client_enforceability): decided [a-z-]+, written none/.test(p)),
    "a missing answer was handed as an answer written against the decision");
});

// ── A RUN DECISION THE REVIEW RETURNED ────────────────────────────────────────────────────────────────────────────
test("returned run decision: the run decided again moves a token, and an answer still at the old one is handed in the words for a return", async () => {
  const { res, events, prompts, root } = await runPipeline({ MOCK_CONCERN_RETURN: "first:run", MOCK_REDECIDED_RUN: "objection_likelihood:unlikely",
    MOCK_ANSWERS: "decided", MOCK_ANSWERS_FROZEN: "1", MOCK_ANSWERS_REPAIR: "fix" });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(record(res).run?.overallPosition?.objection_likelihood?.token, "unlikely", "premise: the run decided again moved the answer");
  // After a return the repair is handed the existing words for a run decided again, with the current token.
  const handed = writerRepairs(prompts).filter((p) => p.includes(RUN_REDECIDED_AFTER_RETURN.slice(0, 40)) && /objection_likelihood[^\n]{0,80}\bunlikely\b/.test(p));
  assert.ok(handed.length >= 1, "no writer repair was handed the run decided again, in its words, with its current token");
  assert.equal(answers(res).objection_likelihood?.token, "unlikely", "the delivered answer is not the run's current decision");
  const s = objectionAsStated(surfaces(root));
  assert.ok(s.page && s.page.startsWith(label("unlikely")), `the page states the objection answer as: ${s.page}`);
  assert.equal(s.data, "unlikely", "the report data carries another token");
  assert.ok(staleRanAfterRepair(events), "the review and the overview did not run again after the repair");
  assert.equal(flagged(res, againstLine("objection_likelihood", "unlikely", "possible")), null, "the fault stayed on the receipt after it was repaired");
  assert.equal(decisionStarts(events), 3, "premise and limit: two first decisions and the one after the return; the fault started none");
});

test("returned run decision: an answer the repair leaves at the old token ships flagged, as written", async () => {
  const { res, events } = await runPipeline({ MOCK_CONCERN_RETURN: "first:run", MOCK_REDECIDED_RUN: "objection_likelihood:unlikely",
    MOCK_ANSWERS: "decided", MOCK_ANSWERS_FROZEN: "1", MOCK_ANSWERS_REPAIR: "keep" });
  assert.equal(res.ok, true, `the report was held back for the fault: ${JSON.stringify(res)}`);
  assert.equal(record(res).run?.overallPosition?.objection_likelihood?.token, "unlikely", "premise: the run decided again moved the answer");
  assert.equal(answers(res).objection_likelihood?.token, "possible", "code rewrote the writer's token");
  assert.ok(flagged(res, againstLine("objection_likelihood", "unlikely", "possible")), `the fault is not on the receipt: ${lintFailures(events)}`);
  assert.equal(decisionStarts(events), 3, "the fault started a decision session");
});

// ── A REPAIR THAT WRITES AGAINST THE DECISION ───────────────────────────────────────────────────────────────────────
test("repair: a writer repair for another fault that leaves the answers as decided owes no further repair for them", async () => {
  const { res, events, prompts } = await runPipeline({ MOCK_ANSWERS: "decided", MOCK_NARRATIVE_OVER_CAP: "1" });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(writerStarts(events).includes("lint-repair"), "premise: the narrative fault owed a writer repair");
  assert.ok(!prompts.some((p) => ANY_AGAINST.test(p)), "the answers were handed as a conflict though they agree");
});

test("repair: an answer against the decision rides the writer's repair owed for another fault, in one turn, and is corrected", async () => {
  const owed = await runPipeline({ MOCK_ANSWERS: "decided", MOCK_NARRATIVE_OVER_CAP: "1" });
  const both = await runPipeline({ MOCK_ANSWERS: "decided", MOCK_NARRATIVE_OVER_CAP: "1", MOCK_ANSWERS_AGAINST: "objection_likelihood:unlikely", MOCK_ANSWERS_REPAIR: "fix" });
  assert.equal(both.res.ok, true, JSON.stringify(both.res));
  const handed = writerRepairs(both.prompts).filter((p) => p.includes(againstLine("objection_likelihood", "possible", "unlikely")));
  assert.ok(handed.length >= 1, "the repair owed for the other fault was not handed the answer");
  assert.deepEqual(writerStarts(both.events), writerStarts(owed.events), "the answer started a writer turn of its own beside the one owed");
  assert.equal(answers(both.res).objection_likelihood?.token, "possible");
  assert.equal(decisionStarts(both.events), decisionStarts(owed.events), "the fault started a decision session");
});

// ── A RESUME ───────────────────────────────────────────────────────────────────────────────────────────────────────
test("resume: a pass that stopped after the writer resumes in its own folder, and the delivery check still holds the answer to the decision", async () => {
  const root = mkdtempSync(join(tmpdir(), "clearotron-answers-against-resume-")); TEMP_DIRS.push(root);
  const knobs = { MOCK_ANSWERS: "decided", MOCK_ANSWERS_AGAINST: "objection_likelihood:unlikely", MOCK_ANSWERS_REPAIR: "fix" };
  const first = await runPipeline({ ...knobs, MOCK_FAIL_STAGE: "record_report_overview", CLEAROTRON_RECOVERY_MAX: "1" }, { root });
  assert.notEqual(first.res.ok, true, "premise: the first pass stopped before delivery");
  assert.equal(JSON.parse(readFileSync(join(first.res.runDir, "status.json"), "utf8")).failedStage, "report-overview", "premise: the first pass stopped at the overview");
  assert.ok(writerStarts(first.events).includes("fresh"), "premise: the writer ran before the stop");
  const second = await runPipeline(knobs, { root, codename: codenameOf(first.res.runDir) });
  assert.equal(second.res.ok, true, JSON.stringify(second.res));
  assert.equal(codenameOf(second.res.runDir), codenameOf(first.res.runDir), "premise: the resume ran the same run");
  assert.equal(answers(second.res).objection_likelihood?.token, "possible", "the resumed delivery did not hold the answer to the decision");
  assert.ok(writerRepairs(second.prompts).some((p) => p.includes(againstLine("objection_likelihood", "possible", "unlikely"))), "the resumed delivery check did not hand the fault to the writer");
  assert.equal(flagged(second.res, againstLine("objection_likelihood", "possible", "unlikely")), null, "the fault stayed on the receipt after it was repaired");
});

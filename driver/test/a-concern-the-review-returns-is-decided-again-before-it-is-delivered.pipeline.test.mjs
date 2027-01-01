// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the mock pipeline end to end, with invented names
//
// A CONCERN THE REVIEW RETURNS IS DECIDED AGAIN BEFORE IT IS DELIVERED, OR THE ASSESSMENT IS STATED NOT COMPLETED.
//
// A review that returns a concern sets its decision aside with a question; the decision step owes a new one. The first
// review's returns were decided again before the writer's correction, but a return the recheck made after that correction
// was decided by nothing: the run delivered the finding at the rating the review had sent back, as if it were settled. The
// correction cycle now ends by deciding every open return again, and the writer carries the new decision in one correction
// before the report is built (steps/returned-decisions.mjs). A re-decision that cannot finish is the assessment not
// completed, and a return still open when the report is about to be published is the same: the finding is kept, never
// shown as settled.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { runPipeline as runRepairPipeline } from "./review-after-repair-harness.mjs";

const TEMP_DIRS = [];
after(() => { for (const d of TEMP_DIRS) rmSync(d, { recursive: true, force: true }); });

const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
const CODEX = join(HERE, "mock-codex.mjs");
chmodSync(CLAUDE, 0o755);
chmodSync(CODEX, 0o755);
pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
process.env.CORSEARCH_SESSION_KEY ||= "test-offline";
process.env.PERPLEXITY_API_KEY ||= "test-offline";   // the product searches the web; the mock engine answers it offline
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
process.env.CLEAROTRON_REGISTER_GAP_CLAMP ||= "0";
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";

const JOB = {
  id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
  ref: "TMP8442", markName: "PROJECT NOVAPULSE", classes: [9, 41], provider: "corsearch", product: "full-country-search",
};
const ENGINES = {
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: CODEX, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
const ENGINE_KEYS = ["CLEAROTRON_CLAUDE_PATH", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_AI_BILLING", "CODEX_API_KEY"];
const MOCK_KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_FINDINGS_N", "MOCK_WRITE_UP", "MOCK_CONCERN_RETURN", "MOCK_REDECIDED_BAND", "MOCK_FAIL_STAGE", "MOCK_NARRATIVE_OVER_CAP", "MOCK_LINT_REPAIR_SAME_VALUES", "MOCK_POST_REPAIR_FLAGS", "MOCK_RETURN_WRITE", "MOCK_WRITER_KEYS", "MOCK_RETURN_NAMES_PASS"];

async function runPipeline(engine, knobs, { root = null, codename = null } = {}) {
  if (!root) { root = mkdtempSync(join(tmpdir(), "clearotron-returned-")); TEMP_DIRS.push(root); }
  for (const k of [...MOCK_KNOBS, ...ENGINE_KEYS]) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_SKEPTIC: "no flags surfaced", MOCK_FINDINGS_N: "2", ...knobs })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB }, codename ? { codename } : {});
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { res, events, root };
}
// A part not completed parks once; the resumed pass, with the same knobs, delivers what the run holds.
async function runToDelivery(engine, knobs) {
  const first = await runPipeline(engine, knobs);
  if (!first.res.postponed) return { ...first, parked: null };
  const parked = first.res;
  return { ...(await runPipeline(engine, knobs, { root: first.root, codename: parked.codename })), parked };
}


const RETURNED = "owner:mystery owner llc";   // the mock's first concern decided a finding: an invented owner
const record = (res) => JSON.parse(readFileSync(join(res.runDir, "concern-record.json"), "utf8"));
const at = (events, pred) => events.findIndex(pred);
const writerMessages = (res) => readdirSync(driverDir(res.runDir)).filter((f) => f.startsWith("synthesis.attempt") && f.endsWith(".dispatch.txt"))
  .map((f) => readFileSync(driverDir(res.runDir, f), "utf8"));
// A delivery without the assessment sets the writer's record aside, whole, and publishes no rating (parts-not-completed).
const setAsideFinding = (res, owner) => (JSON.parse(readFileSync(driverDir(res.runDir, "not-completed", "set-aside", "findings.json"), "utf8")).findings ?? [])
  .find((f) => (f.owner?.name ?? f.owner) === owner);
const publishedFindings = (res) => JSON.parse(readFileSync(join(process.env.CLEAROTRON_REPORTS_DIR,
  JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8")).runId, "report-data.json"), "utf8")).findings ?? [];

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a concern the recheck returns is decided again, and the writer carries the new decision before the report is built`, async () => {
    const { res, events } = await runPipeline(engine, { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck", MOCK_REDECIDED_BAND: "High" });
    assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
    const rec = record(res);
    assert.ok(rec.history.some((h) => h.concernKey === RETURNED && h.returnedWith), "guard: the recheck returned no concern");
    const c = rec.concerns.find((x) => x.concernKey === RETURNED);
    assert.deepEqual([c.decision?.outcome, c.decision?.band], ["finding", "High"], "the returned concern was never decided again");
    const redecided = at(events, (e) => e.event === "concerns-redecided-after-recheck");
    const carried = at(events, (e) => e.event === "returned-decisions-correction" && e.trigger === "recheck-returns");
    assert.ok(redecided >= 0 && carried > redecided, "the return was not decided again and handed to the writer's correction");
    assert.equal(events[carried].settled, true, JSON.stringify(events[carried]));
    assert.ok(events.slice(redecided, carried).some((e) => e.event === "writer-against-decisions"), "the correction was not checked against the decisions");
    assert.ok(!events.some((e) => e.event === "delivery-stale-repair" && e.stages.includes("synthesis")), "the delivery check ran the writer again over a decision already carried");
    assert.ok(writerMessages(res).some((m) => new RegExp(`\\[${RETURNED}\\][\\s\\S]*?decision: finding, High;`).test(m)),
      "no writer message carries the concern's new decision");
    assert.ok(!existsSync(driverDir(res.runDir, "not-completed", "assessment.json")), "a return that was answered stated the assessment as not completed");
  });
}

test("the run's own decisions returned on the recheck are sent again before the delivery check", async () => {
  // The recheck returns the concern too, and a decision handed to the writer is read again on the report: the writer here
  // writes each finding at its decided band.
  const { res, events } = await runPipeline("claude", { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck:run", MOCK_WRITER_KEYS: "1" });
  assert.equal(res.ok, true);
  const rec = record(res);
  assert.equal(rec.runReview?.verdict, "returned", "guard: the recheck did not return the run's own decisions");
  assert.ok(rec.run, "the run's own decisions were never sent again");
  assert.equal(events.find((e) => e.event === "concerns-redecided-after-recheck")?.run, true);
});

test("a concern the first review returns is decided again before the writer's correction, as it was", async () => {
  const { res, events } = await runPipeline("claude", { MOCK_VERDICT: "CLEAR", MOCK_CONCERN_RETURN: "first" });
  assert.equal(res.ok, true);
  const again = at(events, (e) => e.event === "concerns-redecided");
  const corrective = at(events, (e) => e.event === "attempt" && e.stage === "synthesis" && e.trigger === "corrective");
  assert.ok(again >= 0, "the first review's return was not decided again");
  assert.ok(corrective < 0 || corrective > again, "the writer's correction ran before the return was decided again");
  assert.ok(record(res).concerns.find((x) => x.concernKey === RETURNED)?.decision, "the returned concern has no decision");
  assert.equal(events.some((e) => e.event === "concerns-redecided-after-recheck"), false, "a return already answered was decided a second time");
});

test("a return whose re-decision cannot finish is the assessment not completed, and the finding is kept", async () => {
  const { res, events, parked } = await runToDelivery("claude", { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck", MOCK_FAIL_STAGE: "THIS PASS: the review returned" });
  assert.ok(parked, "guard: the failed re-decision did not park the run");
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  assert.equal(res.verdict, null, "a delivery without the assessment returned a sign-off");
  assert.equal(JSON.parse(readFileSync(driverDir(res.runDir, "not-completed", "assessment.json"), "utf8")).stage, "concern-decision");
  assert.ok(setAsideFinding(res, "Mystery Owner LLC"), "the finding the review returned was not kept");
  assert.deepEqual(publishedFindings(res), [], "a finding was published at a rating no decision stands behind");
  assert.equal(events.some((e) => e.event === "concerns-redecided-after-recheck"), false, "guard: the re-decision did not fail");
});

// A RETURN THE REVIEW AFTER THE WRITER'S RUN MAKES IS DECIDED, even where that review reads the whole record. The recheck's
// return is decided again and the correction handed it writes nothing, so the delivery check runs the writer again; the
// review after it is a review of that repair, on the base the correction kept, so what it returns is decided and goes to
// its one correction, and nothing reviews that.
test("a return the whole review after the writer's run makes is decided, and its one correction is the last", async () => {
  const { res, events } = await runToDelivery("claude", { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck,late", MOCK_REDECIDED_BAND: "High",
    MOCK_RETURN_WRITE: "nothing" });
  delete process.env.MOCK_RETURN_WRITE;   // the next case drives the review-after-repair harness, which does not clear it
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  const stages = events.filter((e) => e.event === "stage" && /^(synthesis|narrative-refutation)$/.test(e.stage)).map((e) => `${e.stage}:${e.trigger}`);
  const after = stages.slice(stages.indexOf("narrative-refutation:verdict-recheck") + 1);
  assert.deepEqual(after, ["synthesis:recheck-returns", "synthesis:stale-repair", "narrative-refutation:stale-repair", "synthesis:post-repair-corrective"],
    "not the writer's run, one review and its one correction");
  assert.ok(events.some((e) => e.event === "concerns-redecided-after-repair-review"), "the whole review's return was not decided");
  assert.equal(events.some((e) => e.event === "concern-return-unanswered"), false);
  assert.ok(!existsSync(driverDir(res.runDir, "not-completed", "assessment.json")), "a decided return stated the assessment not completed");
  assert.deepEqual(publishedFindings(res).length > 0, true);
});

// A RETURN ITS DECISION CANNOT ANSWER is the assessment not completed, as it always was: the decision that answers the late
// review's return fails, and the finding is kept, never shown at a rating no decision stands behind.
test("a return the decision cannot answer is the assessment not completed, never a settled rating", async () => {
  const { res, events, parked } = await runToDelivery("claude", { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck,late", MOCK_REDECIDED_BAND: "High",
    MOCK_RETURN_WRITE: "nothing", MOCK_RETURN_NAMES_PASS: "1", MOCK_FAIL_STAGE: "THIS PASS: the review returned&&[late review]" });
  for (const k of ["MOCK_RETURN_WRITE", "MOCK_RETURN_NAMES_PASS", "MOCK_FAIL_STAGE"]) delete process.env[k];
  assert.ok(parked, "guard: the return no decision answered did not park the run");
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  assert.ok(events.some((e) => e.event === "concerns-redecided-after-recheck"), "guard: the recheck's return was not answered first");
  assert.equal(res.verdict, null, "a return no decision answered was published with a sign-off");
  assert.equal(JSON.parse(readFileSync(driverDir(res.runDir, "not-completed", "assessment.json"), "utf8")).stage, "concern-decision");
  assert.ok(setAsideFinding(res, "Mystery Owner LLC"), "the finding the review returned was not kept");
  assert.deepEqual(publishedFindings(res), [], "a finding was published at a rating no decision stands behind");
});

test("a concern the review after a repair returns with no flag is decided again, and its correction is handed the new decision", async () => {
  // The delivery check's repair and its review, as the review-after-repair cases drive them.
  const { res, events } = await runRepairPipeline({ MOCK_VERDICT: "CLEAR", MOCK_NARRATIVE_OVER_CAP: "1", MOCK_LINT_REPAIR_SAME_VALUES: "finding",
    MOCK_POST_REPAIR_FLAGS: "[]", MOCK_CONCERN_RETURN: "repair", MOCK_REDECIDED_BAND: "High" });
  for (const k of ["MOCK_CONCERN_RETURN", "MOCK_REDECIDED_BAND"]) delete process.env[k];
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  assert.ok(events.some((e) => e.event === "post-repair-review-queued"), "guard: no review after a repair was run");
  const again = at(events, (e) => e.event === "concerns-redecided-after-repair-review");
  assert.ok(again >= 0, "the return was not decided again");
  const fix = at(events, (e) => e.event === "post-repair-fix-pass");
  assert.ok(fix > again, "no correction followed the return, so the writer kept the rating the review sent back");
  assert.ok(writerMessages(res).some((m) => m.includes("decision: finding, High;") && m.includes(`[${RETURNED}]`)), "the correction was not handed the new decision");
  assert.equal(events.some((e) => e.event === "concern-return-unanswered"), false);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives a mock clearance to a parked run, then the full review's experiment arm over it
//
// A FULL REVIEW'S ARM IS HANDED THE RESEARCH THE FULL REVIEW HELD, AND NONE THE RUN GOT AFTER IT.
//
// Every review is handed the writer's research as the run held it when the review's message was built. An arm that
// reproduces a later review carries the run's answers and gets the same file. An arm that reproduces the full review
// carried none, so its message named no research file where production's named one. It is now handed the answers the
// run's record of the full review lists, or, on a record from before that list was kept, the answers kept before the
// record was written. Every question, answer and owner below is invented. No model and no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, readFileSync, writeFileSync, appendFileSync, rmSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";
import { keepAnswersTheFullReviewHeld, researchAnswerKey, reviewResearchHeldLine, runResearchAnswers } from "../research-answers.mjs";
import { createHash } from "node:crypto";
import { reviewSession } from "../stage-dispatch.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
chmodSync(CLAUDE, 0o755);

const ask = (owner) => `Does ${owner} sell lanterns under the mark WICKLORN in Belgium?`;
const ROWS = [
  { ts: "2026-03-01T10:00:00.000Z", session: "clearance-acme-run-amber-fox-synthesis", task: ask("Example Holdings"), text: "Yes, since 2019: https://example.com/a" },
  { ts: "2026-03-01T10:02:00.000Z", session: "clearance-acme-run-amber-fox-synthesis", task: ask("Sample Trading"), text: "No trace of use found: https://example.com/b" },
  // The review's own question: never the writer's research.
  { ts: "2026-03-01T10:20:00.000Z", session: "clearance-acme-run-amber-fox-narrative-refutation", task: ask("Review Check Co"), text: "A review's answer: https://example.com/r" },
  // An answer the run got after the full review: the full review never held it.
  { ts: "2026-03-01T11:00:00.000Z", session: "clearance-acme-run-amber-fox-synthesis-rerun1", task: ask("Later Goods Ltd"), text: "Found after the review: https://example.com/later" },
];
const FULL_AT = "2026-03-01T10:30:00.000Z";
const held = ROWS.slice(0, 2);

const runWith = (rows) => {
  const root = mkdtempSync(join(tmpdir(), "full-review-research-"));
  const run = join(root, "run"), arm = join(root, "arm");
  mkdirSync(driverDir(run), { recursive: true });
  mkdirSync(driverDir(arm), { recursive: true });
  for (const r of rows) appendFileSync(driverDir(run, "research-answers.jsonl"), JSON.stringify(r) + "\n");
  return { root, run, arm };
};

// The run's record of the full review's dispatch: the attempt row naming the kept message and its sha, and the message,
// with the research line production's builder writes (or none, as a review composed before the hand-off).
const sha12 = (text) => createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex").slice(0, 12);
function dispatched(run, { answers = null, kind = "fresh", keepText = true, attempt = 1, fail = null, handed = null, text: given = null } = {}) {
  const text = given ?? `You are the reviewer.\n${answers == null ? "" : reviewResearchHeldLine(answers)}\nThe findings follow.\n`;
  const file = `_driver/narrative-refutation.attempt${attempt}.dispatch.txt`;
  // As recordDispatch keeps them: a different message under the same name moves the earlier one to `.prev-<sha>`.
  const at = join(run, file);
  if (keepText && existsSync(at)) { const prev = readFileSync(at, "utf8"); if (sha12(prev) !== sha12(text)) renameSync(at, `${at}.prev-${sha12(prev)}`); }
  if (keepText) writeFileSync(at, text);
  appendFileSync(driverDir(run, "narrative-refutation.jsonl"), JSON.stringify({ attempt, ...(fail ? { fail } : {}), dispatch: { file, sha: sha12(text), kind, present: true, ...(handed ? { handed } : {}) } }) + "\n");
  return text;
}
const FULL = { ts: FULL_AT, research: held.map(researchAnswerKey) };

test("a full review that was sent 2 answers: its arm is handed those 2, by the record's list, and none the run got after it", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 2 });
    assert.deepEqual(keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession }),
      { answers: 2, state: "handed", why: "the full review's message named 2 answer(s)" });
    assert.deepEqual(runResearchAnswers(arm, { except: reviewSession }).map((a) => a.task), held.map((r) => r.task));
    assert.doesNotMatch(readFileSync(driverDir(arm, "research-answers.jsonl"), "utf8"), /Later Goods|Review Check/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a record without the list is never read by time: the input is not reconstructable, and the arm is handed none", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 2 });
    const r = keepAnswersTheFullReviewHeld(run, arm, { ts: FULL_AT }, { except: reviewSession });
    assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
    assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the attempt read is the one whose output the run kept, not a later one that failed", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 2, attempt: 1 });
    dispatched(run, { answers: 3, attempt: 2, kind: "corrective", fail: "invalid_file:narrative.md:missing" });
    assert.deepEqual(keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession }),
      { answers: 2, state: "handed", why: "the full review's message named 2 answer(s)" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a kept warm patch composes no list: the dispatch it resumed is read", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 2, attempt: 1, fail: "invalid_file:narrative.md:missing" });
    appendFileSync(driverDir(run, "narrative-refutation.jsonl"), JSON.stringify({ attempt: 2, dispatch: { file: "_driver/narrative-refutation.attempt2.dispatch.txt", sha: "000000000000", kind: "warm-patch" } }) + "\n");
    assert.deepEqual(keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession }),
      { answers: 2, state: "handed", why: "the full review's message named 2 answer(s)" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a full review with no attempt whose output was kept is not reconstructable", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 2, fail: "timeout" });
    assert.equal(keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession }).state, "not reconstructable");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a message that names the research file in a line whose count cannot be read is not reconstructable, never none", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { text: "You are the reviewer.\nThe writer's research is in research-answers.md, worded as a later build words it.\n" });
    const r = keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession });
    assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
    assert.match(r.why, /count cannot be read/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("on a run whose dispatch recorded the keys at the hand-off, those decide, and the record of the full review is not needed", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    const keys = held.map(researchAnswerKey);
    dispatched(run, { answers: 2, handed: { "research-answers.md": { count: 2, keys, unmatched: 0 } } });
    assert.deepEqual(keepAnswersTheFullReviewHeld(run, arm, { ts: FULL_AT }, { except: reviewSession }),
      { answers: 2, state: "handed", why: "the full review's message named 2 answer(s)" });
    assert.doesNotMatch(readFileSync(driverDir(arm, "research-answers.jsonl"), "utf8"), /Later Goods/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("recorded keys that are not as many as the message named, or a line they could not match, are not reconstructable", () => {
  for (const handed of [{ count: 2, keys: [researchAnswerKey(ROWS[0])], unmatched: 1 }, { count: 2, keys: [researchAnswerKey(ROWS[0])], unmatched: 0 }]) {
    const { root, run, arm } = runWith(ROWS);
    try {
      dispatched(run, { answers: 2, handed: { "research-answers.md": handed } });
      const r = keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession });
      assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
      assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
});

test("A HISTORICAL RUN: a full review composed before the hand-off was sent none, so its arm is handed none, whatever the record lists", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: null });
    const r = keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession });
    assert.deepEqual([r.answers, r.state], [0, "handed none"]);
    assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false, "an older control was given research it never received");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("what the full review was sent cannot be shown: no dispatch record, or its message not kept — not reconstructable, handed none", () => {
  for (const setup of [() => {}, (run) => dispatched(run, { answers: 2, keepText: false })]) {
    const { root, run, arm } = runWith(ROWS);
    try {
      setup(run);
      const r = keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession });
      assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
      assert.match(r.why, /no full-review attempt|is not kept/);
      assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
});

test("a message a later dispatch replaced is read from where the record keeps it, by its sha", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    const text = dispatched(run, { answers: 2 });
    const file = join(run, "_driver/narrative-refutation.attempt1.dispatch.txt");
    writeFileSync(`${file}.prev-${sha12(text)}`, text);
    writeFileSync(file, "a later dispatch's message\n");
    assert.equal(keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession }).answers, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a message that named 3 answers where the record yields 2 cannot be reconstructed: handed none, and said so", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 3 });
    const r = keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession });
    assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
    assert.match(r.why, /named 3 answer\(s\); the run's record yields 2/);
    assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a later review's follow-up dispatch is never read as the full review's", () => {
  const { root, run, arm } = runWith(ROWS);
  try {
    dispatched(run, { answers: 2 });
    dispatched(run, { answers: 3, kind: "followup" });
    assert.deepEqual(keepAnswersTheFullReviewHeld(run, arm, FULL, { except: reviewSession }),
      { answers: 2, state: "handed", why: "the full review's message named 2 answer(s)" }, "the follow-up's message was read as the full review's");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ── THE ARM ITSELF, on a real mock run parked at synthesis ─────────────────────────────────────────────
test("the full review's arm names the research file with the count the full review held; with none, no line and no file", async (t) => {
  // A SHORT ROOT, because each arm runs with its experiment folder as the working directory, and Windows refuses a
  // working directory longer than 258 characters. Under a CI runner's temporary folder, this run's folders and the
  // "research held" arm reached 259 with a 12-letter codename, and codenames run to 16 (measured 2026-12-17).
  const ROOT = mkdtempSync(join(tmpdir(), "fra-"));
  t.after(() => rmSync(ROOT, { recursive: true, force: true }));
  const vars = { CORSEARCH_SESSION_KEY: "test-offline", CLEAROTRON_BAND_TRUTH_GATE: "0", CLEAROTRON_AI: "anthropic-agent",
    CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_WORK_DIR: ROOT, CLEAROTRON_REPORTS_DIR: join(ROOT, "pool"), CLEAROTRON_MAX_RETRIES: "0",
    CLEAROTRON_RECOVERY_MAX: "1", CLEAROTRON_SATPROBE_CODESIDE: "0", MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced",
    MOCK_FAIL_STAGE: "joint synthesis narrative" };
  const saved = {};
  for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; pinEnv(process.env, k, v); }
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else pinEnv(process.env, k, v); } });

  const PL = await import("../pipeline.mjs");
  const job = { id: "job-TMPFULLREV1", msgId: "<TMPFULLREV1@x>", forwarder: "jordan", forwarderDomain: "example.com",
    ref: "TMPFULLREV1", markName: "MARK TMPFULLREV1", classes: [9, 41], provider: "corsearch" };
  const res = await PL.pipeline(job);
  assert.equal(res.postponed, true, "the mock run parks at synthesis so its run dir stays live");
  delete process.env.MOCK_FAIL_STAGE;
  const codename = basename(res.runDir).replace(/^\d{4}-\d\d-\d\d-/, "");
  const armPrompt = async (label) => {
    const log = join(ROOT, `${label}.calls.jsonl`);
    pinEnv(process.env, "MOCK_CLAUDE_CALL_LOG", log);
    try {
      const ex = await PL.runExperiment(job, { codename, experiment: "narrative-refutation", label });
      const prompts = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l).prompt);
      return { ex, prompt: prompts.at(-1) };
    } finally { delete process.env.MOCK_CLAUDE_CALL_LOG; }
  };

  const receipt = (ex) => JSON.parse(readFileSync(driverDir(ex.shadowDir, "experiment-context.json"), "utf8")).armResearch;

  // THE CONTROL first: the run never reached its full review, so nothing shows what one was sent: the arm is handed none,
  // and its receipt says the input cannot be shown rather than reading as a review that was sent none.
  const none = await armPrompt("no research");
  assert.doesNotMatch(none.prompt, /THE WRITER'S RESEARCH/);
  assert.equal(existsSync(join(none.ex.shadowDir, "research-answers.md")), false);
  assert.equal(receipt(none.ex).state, "not reconstructable");

  // The run's answers, and its record of the full review listing the two it held.
  for (const r of ROWS) appendFileSync(driverDir(res.runDir, "research-answers.jsonl"), JSON.stringify(r) + "\n");
  const fullPath = driverDir(res.runDir, "review-exclusions-full.json");
  const full = existsSync(fullPath) ? JSON.parse(readFileSync(fullPath, "utf8")) : { review: "full", positions: [], findings: [] };
  writeFileSync(fullPath, JSON.stringify({ ...full, ts: FULL_AT, research: held.map(researchAnswerKey) }, null, 2) + "\n");
  // …and its record of what the full review was sent: 2 answers.
  dispatched(res.runDir, { answers: 2 });

  const { ex, prompt } = await armPrompt("research held");
  assert.match(prompt, /THE WRITER'S RESEARCH: this run holds the answers to 2 research questions asked before this review\. They are in research-answers\.md/);
  const handed = readFileSync(join(ex.shadowDir, "research-answers.md"), "utf8");
  assert.equal(handed.trim().split("\n").length, 2);
  assert.match(handed, /Example Holdings/);
  assert.match(handed, /Sample Trading/);
  assert.doesNotMatch(handed, /Later Goods|Review Check/, "the arm was handed research from the full review's future, or the review's own");
  assert.deepEqual([receipt(ex).answers, receipt(ex).state, receipt(ex).why], [2, "handed", "the full review's message named 2 answer(s)"]);

  // AN ARM ON ANY OTHER TRIGGER composes the same full review, so it is handed the same, never every answer the run kept.
  for (const trigger of ["stale-repair", "escalation"]) {
    const log = join(ROOT, `${trigger}.calls.jsonl`);
    pinEnv(process.env, "MOCK_CLAUDE_CALL_LOG", log);
    let later;
    try { later = await PL.runExperiment(job, { codename, experiment: "narrative-refutation", label: `trigger ${trigger}`, dispatchTrigger: trigger }); }
    finally { delete process.env.MOCK_CLAUDE_CALL_LOG; }
    const laterPrompt = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l).prompt).at(-1);
    assert.match(laterPrompt, /THE WRITER'S RESEARCH: this run holds the answers to 2 research questions asked before this review\./,
      `a ${trigger} review arm was handed research the full review never held`);
    assert.doesNotMatch(readFileSync(join(later.shadowDir, "research-answers.md"), "utf8"), /Later Goods/);
    assert.equal(existsSync(driverDir(later.shadowDir, "research-answers.jsonl"))
      && /Later Goods/.test(readFileSync(driverDir(later.shadowDir, "research-answers.jsonl"), "utf8")), false, "the arm's copy holds the run's later answers");
    assert.equal(receipt(later)?.composes, "the full review");
  }

  // A WRITER ARM REPRODUCING A LATER PASS that this run never kept is handed none, and says the input is not
  // reconstructable, rather than every answer the run kept.
  const wlog = join(ROOT, "writer.calls.jsonl");
  pinEnv(process.env, "MOCK_CLAUDE_CALL_LOG", wlog);
  let writer;
  try { writer = await PL.runExperiment(job, { codename, experiment: "synthesis", label: "writer later pass", dispatchTrigger: "escalation" }); }
  finally { delete process.env.MOCK_CLAUDE_CALL_LOG; }
  const writerPrompt = readFileSync(wlog, "utf8").trim().split("\n").map((l) => JSON.parse(l).prompt).at(-1);
  assert.doesNotMatch(writerPrompt, /RESEARCH THIS RUN HAS ALREADY ANSWERED/, "a writer arm was handed research its pass was never shown to hold");
  assert.equal(receipt(writer)?.state, "not reconstructable");
});

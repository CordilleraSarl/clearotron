// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ARM THAT REPRODUCES A LATER WRITER ATTEMPT IS HANDED ONLY WHAT THAT PASS WAS HANDED, BY THE KEYS IT RECORDED.
//
// A later attempt of the writer is handed the run's research as a file its message names by count only, and the file is
// rewritten by every pass. An arm reproducing it copied every answer the run kept, so it could be handed research from
// after the pass, or research a pass composed before the hand-off never had. Each dispatch now records, at the hand-off,
// the keys of the answers in each file its message names; the arm reads its pass's own kept message and hands exactly
// those, or none and says why. Every question, answer and owner below is invented. No model and no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { driverDir } from "../../shared/driver-dir.mjs";
import { handedResearchOnRecord, keepAnswersThePassHeld, researchAnsweredBlock, researchAnswerLine, researchAnswerKey, researchAnswersFor,
  RESEARCH_ANSWERS_MD } from "../research-answers.mjs";

const ask = (owner) => `Does ${owner} sell lanterns under the mark WICKLORN in Belgium?`;
const ROWS = [
  { ts: "2026-03-01T10:00:00.000Z", session: "clearance-acme-run-amber-fox-synthesis", task: ask("Example Holdings"), text: "Yes, since 2019: https://example.com/a" },
  { ts: "2026-03-01T10:02:00.000Z", session: "clearance-acme-run-amber-fox-synthesis", task: ask("Sample Trading"), text: "No trace of use found: https://example.com/b" },
  // After the corrective pass was dispatched: that pass never held it.
  { ts: "2026-03-01T11:00:00.000Z", session: "clearance-acme-run-amber-fox-synthesis-rerun1", task: ask("Later Goods Ltd"), text: "Found after: https://example.com/later" },
];
const sha12 = (t) => createHash("sha256").update(Buffer.from(t, "utf8")).digest("hex").slice(0, 12);

function runWith() {
  const root = mkdtempSync(join(tmpdir(), "later-pass-research-"));
  const run = join(root, "run"), arm = join(root, "arm");
  mkdirSync(driverDir(run), { recursive: true });
  mkdirSync(driverDir(arm), { recursive: true });
  for (const r of ROWS) appendFileSync(driverDir(run, "research-answers.jsonl"), JSON.stringify(r) + "\n");
  return { root, run, arm };
}

// The pass as production leaves it: the handed file, the kept message, the attempt row (with what dispatch recorded) and
// the run log's stage event for the pass under its trigger.
function pass(run, { answers = 2, handed = "record", attempt = 1, trigger = "corrective", ok = true, keepPrev = false, text: given = null } = {}) {
  const held = ROWS.slice(0, answers);
  writeFileSync(join(run, RESEARCH_ANSWERS_MD), held.length ? held.map((a, i) => researchAnswerLine(i + 1, a)).join("\n") + "\n" : "");
  const message = given ?? `Correct the findings.\n${researchAnsweredBlock(answers)}\n`;
  const file = `_driver/synthesis.attempt${attempt}.dispatch.txt`;
  const at = join(run, file);
  if (keepPrev && existsSync(at)) renameSync(at, `${at}.prev-${sha12(readFileSync(at, "utf8"))}`);
  writeFileSync(at, message);
  const dispatch = { file, sha: sha12(message), kind: "followup", present: true,
    ...(handed === "record" ? { handed: handedResearchOnRecord(run, message) } : handed ? { handed } : {}) };
  appendFileSync(driverDir(run, "synthesis.jsonl"), JSON.stringify({ attempt, dispatch }) + "\n");
  appendFileSync(driverDir(run, "run.jsonl"), JSON.stringify({ event: "stage", stage: "synthesis", trigger, ok, dispatch: file, dispatchSha: dispatch.sha }) + "\n");
  return { message, dispatch };
}

test("the hand-off records the keys of the answers each named file holds, and changes neither the message nor the file", () => {
  const { root, run } = runWith();
  try {
    writeFileSync(join(run, RESEARCH_ANSWERS_MD), ROWS.slice(0, 2).map((a, i) => researchAnswerLine(i + 1, a)).join("\n") + "\n");
    const message = `x\n${researchAnsweredBlock(2)}\n`;
    const before = [sha12(message), sha12(readFileSync(join(run, RESEARCH_ANSWERS_MD), "utf8"))];
    assert.deepEqual(handedResearchOnRecord(run, message), { [RESEARCH_ANSWERS_MD]: { count: 2, keys: ROWS.slice(0, 2).map(researchAnswerKey), unmatched: 0 } });
    assert.deepEqual([sha12(message), sha12(readFileSync(join(run, RESEARCH_ANSWERS_MD), "utf8"))], before);
    assert.equal(handedResearchOnRecord(run, "a message that names no research file"), null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a later writer attempt whose message named 2: its arm is handed those 2, and no answer dated after it", () => {
  const { root, run, arm } = runWith();
  try {
    pass(run, { answers: 2 });
    assert.deepEqual(keepAnswersThePassHeld(run, arm, { label: "synthesis", passTrigger: "corrective" }),
      { answers: 2, state: "handed", why: "the pass's message named 2 answer(s), each recorded at the hand-off" });
    assert.deepEqual(researchAnswersFor(arm, "arm", { ofRun: true }).map((a) => a.task), ROWS.slice(0, 2).map((r) => r.task));
    assert.doesNotMatch(readFileSync(driverDir(arm, "research-answers.jsonl"), "utf8"), /Later Goods/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("two kept messages for the same attempt: the one the attempt row's sha names decides", () => {
  const { root, run, arm } = runWith();
  try {
    pass(run, { answers: 0, ok: false });                                // dispatched once, naming none; that pass failed
    pass(run, { answers: 2, keepPrev: true });                          // dispatched again, naming 2, and kept
    assert.equal(keepAnswersThePassHeld(run, arm, { label: "synthesis", passTrigger: "corrective" }).answers, 2);
    rmSync(join(run, "_driver/synthesis.jsonl")); rmSync(driverDir(run, "run.jsonl"));
    const first = pass(run, { answers: 2 });                            // and the other way round: the kept pass named none
    pass(run, { answers: 0, keepPrev: true });
    assert.ok(existsSync(join(run, `_driver/synthesis.attempt1.dispatch.txt.prev-${first.dispatch.sha}`)));
    assert.deepEqual(keepAnswersThePassHeld(run, arm, { label: "synthesis", passTrigger: "corrective" }),
      { answers: 0, state: "handed none", why: "the pass's message named no research file" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("an older run whose dispatch recorded no keys, though its message named answers, is not reconstructable: handed none", () => {
  const { root, run, arm } = runWith();
  try {
    pass(run, { answers: 2, handed: null });
    const r = keepAnswersThePassHeld(run, arm, { label: "synthesis", passTrigger: "corrective" });
    assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
    assert.match(r.why, /recorded none of their keys/);
    assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false, "an older comparison was given research by time");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a count mismatch, or no kept pass under the trigger, is not reconstructable: handed none", () => {
  for (const setup of [
    (run) => pass(run, { answers: 2, handed: { [RESEARCH_ANSWERS_MD]: { count: 1, keys: [researchAnswerKey(ROWS[0])], unmatched: 1 } } }),
    (run) => pass(run, { answers: 2, trigger: "corrective", ok: false }),
    () => {},
  ]) {
    const { root, run, arm } = runWith();
    try {
      setup(run);
      const r = keepAnswersThePassHeld(run, arm, { label: "synthesis", passTrigger: "corrective" });
      assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
      assert.equal(existsSync(driverDir(arm, "research-answers.jsonl")), false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
});

test("a pass's message that names the research file in a line whose count cannot be read is not reconstructable, never none", () => {
  const { root, run, arm } = runWith();
  try {
    pass(run, { text: "Correct the findings.\nEarlier answers are in research-answers.md, worded as a later build words it.\n" });
    const r = keepAnswersThePassHeld(run, arm, { label: "synthesis", passTrigger: "corrective" });
    assert.deepEqual([r.answers, r.state], [0, "not reconstructable"]);
    assert.match(r.why, /count cannot be read/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

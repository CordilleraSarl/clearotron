// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the mock pipeline through the blind frame comparison, with and without the other title's job
//
// EACH ORDERED TITLE IS SEARCHED IN ITS OWN JOB.
//
// One email ordered two titles, placed as two jobs from the same message. Each run read the whole request, found the
// other title in it, and the blind frame comparison asked for that title as an omission of its own: on one run, 10 of
// its 19 firing requests were about the other title, and they minted 21 of its 29 reopen entries. The other title's job
// was already searching it.
//
// A run now reads its order's other jobs from the queue, by message, and a request about another title whose job is
// queued, running or done is that job's to answer: it is kept on the reopen receipt with the job, and not searched here.
// A title whose job failed is still this run's to search. A request that also searches this run's own words stays.
// Every mark here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";
import { pinEnvAll } from "../../shared/env-aliases.mjs";
import { queueEntryState, readOrderSiblings, siblingOnlyWords, carriesWord, splitSiblingDirectives } from "../order-siblings.mjs";
import { reopenKey } from "../frame-diff-model.mjs";

const MSG = "<order-0042@example.invalid>";
const OWN = "Quillfern Harbors";
const OTHER = "Quillfern: Harbor Clash / Harbor Clash: Quillfern";
const job = (id, name, extra = {}) => ({ id, msgId: MSG, markName: name, marks: [{ ref: "TMP-0042", name, classes: [9, 41] }], classes: [9, 41], ...extra });

/** A queue holding this run's job, its sibling under `state`, and an unrelated order's job. */
function queue(state = "json", { sidecar = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "order-siblings-"));
  writeFileSync(join(dir, "own-1.processing"), JSON.stringify(job("own-1", OWN)));
  const sib = job("sib-2", sidecar ? "(name in the sidecar)" : OTHER);
  writeFileSync(join(dir, `sib-2.${state}`), JSON.stringify(sidecar ? { ...sib, marks: undefined, markName: undefined } : sib));
  if (sidecar) writeFileSync(join(dir, "sib-2.markName.md"), `${OTHER}\n`);
  writeFileSync(join(dir, "other-9.json"), JSON.stringify({ ...job("other-9", "Brindlewick"), msgId: "<another@example.invalid>" }));
  writeFileSync(join(dir, "sib-2.rawRequest.txt"), "the whole email");
  return dir;
}

test("a queue entry's state is read from its name, and a sidecar or a result file is not an entry", () => {
  assert.deepEqual(["a.json", "a.processing", "a.postponed", "a.processing.claimed-x1", "a.done", "a.failed", "a.cancelled", "a.duplicate",
    "a.markName.md", "a.rawRequest.txt", "a.done.result", "a.failed.reason"].map(queueEntryState),
  ["live", "live", "live", "live", "done", "ended", "ended", "ended", null, null, null, null]);
});

test("the order's other jobs are read by message, and covered only while live or done", () => {
  for (const [state, covered] of [["json", true], ["processing", true], ["postponed", true], ["done", true], ["failed", false], ["cancelled", false]]) {
    const sibs = readOrderSiblings(job("own-1", OWN), [queue(state)]);
    assert.deepEqual(sibs, [{ id: "sib-2", titles: [OTHER], state: state === "done" ? "done" : covered ? "live" : "ended", covered }], state);
  }
  // A queued sibling whose name rides its sidecar, as the runner assembles it.
  assert.deepEqual(readOrderSiblings(job("own-1", OWN), [queue("json", { sidecar: true })]).map((s) => s.titles), [[OTHER]]);
  // No message, no siblings; an unreadable directory is skipped.
  assert.deepEqual(readOrderSiblings({ ...job("own-1", OWN), msgId: "" }, [queue()]), []);
  assert.deepEqual(readOrderSiblings(job("own-1", OWN), [join(tmpdir(), "no-such-queue-dir-0042")]), []);
});

test("a sibling's own words are those that are no form of this run's title words", () => {
  assert.deepEqual(siblingOnlyWords([OWN], [OTHER]), ["clash"]);
  // The other way round, every word of the sibling is a form of this run's own: nothing is the sibling's alone.
  assert.deepEqual(siblingOnlyWords([OTHER], [OWN]), []);
  assert.equal(carriesWord("HARBOR CLASHES", ["clash"]), true);
  assert.equal(carriesWord("KLASH", ["clash"]), true);
  assert.equal(carriesWord("CLASH OF KEEPS", ["clash"]), true);
  assert.equal(carriesWord("QUILLFERNZ", ["clash"]), false);
});

test("requests about a covered sibling's title go to its job; this run's own and shared requests stay", () => {
  const d = (item, terms, layer = "variant") => ({ layer, item, observation: "x", severity: "material", remedy: { terms, nice_classes: ["9"] } });
  const directives = [
    d("QUILLFERN: HARBOR CLASH", ["QUILLFERN HARBOR CLASH", "QUILL FERN HARBOR CLASH"]),
    d("HARBOR CLASH", ["HARBOR CLASH"]), d("KLASH", ["KLASH", "HARBOR KLASH"]), d("HARBOR CRASH", ["HARBOR CRASH"]),
    d("HARBORS", ["HARBORS", "HARBOR"]), d("QUILLFERNZ", ["QUILLFERNZ"]),
    d("the clash family", ["HARBOR CLASH", "HARBORS"]),         // also searches this run's own words: shared, kept
    d("clash-themed gaming", [], "field"),                       // a field request is never the sibling's
  ];
  const sib = { id: "sib-2", titles: [OTHER], covered: true };
  const { kept, covered } = splitSiblingDirectives(directives, { ownTitles: [OWN], siblings: [sib] });
  assert.deepEqual(covered.map((c) => reopenKey(c.directive)), ["variant:quillfern: harbor clash", "variant:harbor clash", "variant:klash", "variant:harbor crash"]);
  assert.deepEqual(covered.map((c) => c.sibling.id), ["sib-2", "sib-2", "sib-2", "sib-2"]);
  assert.deepEqual(kept.map(reopenKey), ["variant:harbors", "variant:quillfernz", "variant:the clash family", "field:clash-themed gaming"]);
  // A sibling whose job does not exist covers nothing: its title stays this run's to search.
  assert.equal(splitSiblingDirectives(directives, { ownTitles: [OWN], siblings: [{ ...sib, covered: false }] }).covered.length, 0);
  assert.equal(splitSiblingDirectives(directives, { ownTitles: [OWN], siblings: [] }).kept.length, directives.length);
});

// ── THROUGH A WHOLE RUN ───────────────────────────────────────────────────────────────────────────────
// The mock pipeline drives the real frame comparison; its frame-diff asks for another title of the order and for this
// run's own name. The queue the run reads is this test's own directory, never the suite's shared one. Both engines run
// it: the frame comparison is the driver's, and each engine must reach it the same way.
const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
const CODEX = join(HERE, "mock-codex.mjs");
chmodSync(CLAUDE, 0o755);
chmodSync(CODEX, 0o755);
const ENGINES = {
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_CODEX_PATH: undefined, CLEAROTRON_AI_BILLING: undefined, CODEX_API_KEY: undefined },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: CODEX, CLEAROTRON_CLAUDE_PATH: undefined, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
process.env.CORSEARCH_SESSION_KEY ||= "test-offline";
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";
const RUN_JOB = { id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
  ref: "TMP-2201", markName: "NOVAPULSE", classes: [9, 41], provider: "corsearch" };
const SIBLING = { ...RUN_JOB, id: "test-job-2", markName: "Novapulse Zenith Clash", marks: [{ ref: "TMP-2201", name: "Novapulse Zenith Clash", classes: [9, 41] }] };
const executor = () => {
  const calls = [];
  const planExecutor = async ({ axis, outputPath, qids }) => {
    calls.push({ axis, qids: Array.isArray(qids) ? [...qids] : null });
    const blocks = existsSync(outputPath) ? JSON.parse(readFileSync(outputPath, "utf8")) : [];
    for (const qid of qids ?? []) if (!blocks.some((b) => b?.qid === qid)) blocks.push({ state: "enumerated", qid, query: qid, total_hits: 0, records: [] });
    writeFileSync(outputPath, JSON.stringify(blocks, null, 2) + "\n");
    return { ok: true, states: {} };
  };
  return { planExecutor, calls };
};
async function runWithSibling(state, engine) {
  const root = mkdtempSync(join(tmpdir(), "clearotron-siblings-"));
  const q = join(root, "queue");
  mkdirSync(q, { recursive: true });
  if (state) writeFileSync(join(q, `test-job-2.${state}`), JSON.stringify(SIBLING));
  pinEnvAll(process.env, { ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_QUEUE_DIR: q, CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", CLEAROTRON_DEFAULT_AGENT: "intake-agent",
    MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced", MOCK_FRAME_DIFF: "sibling-title" });
  const ex = executor();
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...RUN_JOB }, { planExecutor: ex.planExecutor });
  const json = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);
  const plan = json(driverDir(res.runDir, "register-plan.json"));
  // The engine the run recorded it ran on, so an arm cannot pass on the other engine by a leftover setting.
  assert.equal(json(driverDir(res.runDir, "run-choices.json"))?.engine, ENGINES[engine].CLEAROTRON_AI, "the run did not run on the engine this arm names");
  return { res, receipt: json(driverDir(res.runDir, "frame-reopen.json")),
    planTerms: (plan?.entries ?? []).map((e) => String(e.term ?? "").toUpperCase()),
    events: readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) };
}

for (const engine of Object.keys(ENGINES)) {
test(`${engine}: a run whose order's other title has a live job leaves that title's request to it, on the receipt`, async () => {
  const r = await runWithSibling("json", engine);
  assert.ok(r.res.ok, `the run failed: ${r.res.stage ?? ""} ${r.res.reason ?? ""}`);
  assert.ok(r.receipt, "the run wrote no reopen receipt");
  assert.deepEqual(r.receipt.covered_by_order_job, [{ directive: "variant:novapulse zenith clash", job: "test-job-2", titles: ["Novapulse Zenith Clash"] }]);
  assert.ok(!r.receipt.requested.includes("variant:novapulse zenith clash"), "the other title was still requested here");
  assert.ok(r.receipt.requested.includes("variant:the mark as ordered"), "this run's own request was dropped");
  assert.ok(!r.planTerms.some((t) => t.includes("ZENITH")), `the plan searches the other title: ${r.planTerms.filter((t) => t.includes("ZENITH"))}`);
  assert.equal(r.events.filter((e) => e.event === "frame-diff-covered-by-order-job").length, 1);
});

test(`${engine}: CONTROL — when the other title's job failed, this run still searches it, as before`, async () => {
  const r = await runWithSibling("failed", engine);
  assert.ok(r.res.ok, `the run failed: ${r.res.stage ?? ""} ${r.res.reason ?? ""}`);
  assert.equal(r.receipt.covered_by_order_job, undefined);
  assert.ok(r.receipt.requested.includes("variant:novapulse zenith clash"), "a title with no job was left unsearched");
  assert.ok(r.planTerms.some((t) => t.includes("ZENITH")), "the plan does not search a title whose job failed");
});
}

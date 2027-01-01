// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the mock pipeline end to end, with invented names
//
// A DECIDED FINDING THE WRITER LEAVES OUT IS WRITTEN WITHIN THE RUN, OR THE ASSESSMENT IS STATED NOT COMPLETED.
//
// A concern the review returned was decided again before the writer's correction, but the correction was never told: a
// concern set aside first and decided a finding the second time reached no write-up, and the report would have gone out
// without it and without saying so. The correction is now handed the concerns decided again, and every decided finding the
// findings record has no finding for, with leave for its save to add each. Where no correction comes, the delivery check
// sends the writer one repair of its own, once in the run. A concern is handed once; one still missing when the report is
// about to be published is the assessment not completed, as an open return is. A writer that writes no `concern_key`, as the
// mock's default writer does, is read by its evidence, so a complete report is never declared incomplete for the key alone.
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
const MOCK_KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_FINDINGS_N", "MOCK_WRITER_KEYS", "MOCK_WRITER_OMITS", "MOCK_OWED_WRITE_UP", "MOCK_DECISION_SPLIT",
  "MOCK_SPLIT_OUTCOME", "MOCK_CONCERN_RETURN", "MOCK_RETURN_KEY", "MOCK_REDECIDED_BAND", "MOCK_WEB_PAGE_ROW", "MOCK_SPLIT_TAKES", "MOCK_FINDING_KEY",
  // the repair-review harness's own knobs, which it leaves set behind it
  "MOCK_NARRATIVE_OVER_CAP", "MOCK_LINT_REPAIR_SAME_VALUES", "MOCK_POST_REPAIR_FLAGS", "MOCK_RETURN_WRITE"];

async function runPipeline(engine, knobs, { root = null, codename = null } = {}) {
  if (!root) { root = mkdtempSync(join(tmpdir(), "clearotron-owed-")); TEMP_DIRS.push(root); }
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

const SECOND = "owner:mock second filing";   // a filing the mock's decision takes out of the invented owner's concern
const record = (res) => JSON.parse(readFileSync(join(res.runDir, "concern-record.json"), "utf8"));
const findingsFile = (res) => JSON.parse(readFileSync(join(res.runDir, "findings.json"), "utf8")).findings ?? [];
const published = (res) => JSON.parse(readFileSync(join(process.env.CLEAROTRON_REPORTS_DIR,
  JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8")).runId, "report-data.json"), "utf8")).findings ?? [];
const writerMessages = (res) => readdirSync(driverDir(res.runDir)).filter((f) => f.startsWith("synthesis.attempt") && f.endsWith(".dispatch.txt"))
  .map((f) => readFileSync(driverDir(res.runDir, f), "utf8"));
const writerDispatches = (events) => events.filter((e) => e.event === "stage-limit-derived" && e.stage === "synthesis").length;
const ledger = (res) => { try { return JSON.parse(readFileSync(driverDir(res.runDir, "owed-findings.json"), "utf8")); } catch { return null; } };
const OWED = "THESE CONCERNS ARE DECIDED FINDINGS, AND THE FINDINGS RECORD HAS NO FINDING FOR THEM.";
const KEYED = { MOCK_WRITER_KEYS: "1", MOCK_DECISION_SPLIT: SECOND };

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a set-aside the first review returns and the decision makes a finding is written by the correction, with no flag beside it`, async () => {
    const { res, events } = await runPipeline(engine, { ...KEYED, MOCK_VERDICT: "CLEAR", MOCK_WRITER_OMITS: SECOND,
      MOCK_CONCERN_RETURN: "first", MOCK_RETURN_KEY: SECOND, MOCK_REDECIDED_BAND: "High" });
    assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
    const rec = record(res);
    assert.ok(rec.history.some((h) => h.concernKey === SECOND && h.decision?.outcome === "set-aside"), "guard: the review did not return the set-aside");
    assert.deepEqual([rec.concerns.find((c) => c.concernKey === SECOND)?.decision?.outcome, rec.concerns.find((c) => c.concernKey === SECOND)?.decision?.band], ["finding", "High"]);
    // The correction ran on the return alone, and its message carried the concern's new decision and the owed block.
    const corrective = writerMessages(res).find((m) => m.includes(OWED));
    assert.ok(corrective, "the correction was not told of the decided finding it lacked");
    assert.match(corrective, /THESE CONCERNS WERE DECIDED AGAIN after the review returned them/);
    assert.match(corrective, new RegExp(`\\[${SECOND}\\][\\s\\S]*?decision: finding, High;`));
    // Written in the correction the run made anyway: no repair of the delivery check's own.
    assert.deepEqual(ledger(res)?.handed.map((h) => [h.key, h.trigger]), [[SECOND, "corrective"]]);
    assert.deepEqual(ledger(res)?.recoveries, []);
    assert.ok(findingsFile(res).some((f) => f.concern_key === SECOND && f.band === "High"), "the correction did not write the finding");
    assert.equal(published(res).length, 2, "the report does not carry both decided findings");
    assert.equal(events.some((e) => e.event === "decided-finding-undelivered"), false);
  });

  test(`${engine}: a decided finding the writer left out on a clear run gets the delivery check's one repair, and the review after it reads it`, async () => {
    const { res, events } = await runPipeline(engine, { ...KEYED, MOCK_VERDICT: "CLEAR", MOCK_SPLIT_OUTCOME: "finding", MOCK_WRITER_OMITS: SECOND });
    assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
    assert.ok(events.some((e) => e.event === "writer-against-decisions" && e.kinds.includes("finding-missing")), "guard: the writer left nothing out");
    const recovery = events.filter((e) => e.event === "owed-findings-recovery");
    assert.deepEqual(recovery.map((e) => [e.at, e.concerns, e.still]), [["delivery-check", [SECOND], []]]);
    // Exactly one writer dispatch more than the first: the repair.
    assert.equal(writerDispatches(events), 2);
    const queued = events.findIndex((e) => e.event === "post-repair-review-queued");
    assert.ok(queued > events.findIndex((e) => e.event === "owed-findings-recovery"), "no review after the repair was queued for the finding it added");
    assert.ok(events.some((e) => e.event === "narrowed-review-decisions" && e.shown.includes(SECOND)), "the review after the repair was not shown the concern");
    assert.equal(published(res).length, 2, "the finding the repair added did not reach the report");
    assert.equal(events.some((e) => e.event === "decided-finding-undelivered"), false);
  });
}

test("with flags beside the return, the correction carries the new finding too, and the recheck after it is shown its concern", async () => {
  const { res, events } = await runPipeline("claude", { ...KEYED, MOCK_VERDICT: "CONDITIONAL", MOCK_WRITER_OMITS: SECOND,
    MOCK_CONCERN_RETURN: "first", MOCK_RETURN_KEY: SECOND, MOCK_REDECIDED_BAND: "High" });
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  assert.deepEqual(ledger(res)?.handed.map((h) => [h.key, h.trigger]), [[SECOND, "corrective"]]);
  assert.ok(findingsFile(res).some((f) => f.concern_key === SECOND && f.band === "High"), "the correction did not write the finding");
  assert.ok(events.some((e) => e.event === "narrowed-review-decisions" && e.trigger === "verdict-recheck" && e.shown.includes(SECOND)), "the recheck was not shown the concern the correction wrote");
  assert.deepEqual(ledger(res)?.recoveries, [], "the delivery check repaired what the correction had written");
  assert.equal(events.some((e) => e.event === "decided-finding-undelivered"), false);
});

test("a writer that never supplies the finding is handed it once, and the assessment is stated not completed, never a report that leaves it out", async () => {
  const { res, events, parked } = await runToDelivery("claude", { ...KEYED, MOCK_VERDICT: "CLEAR", MOCK_SPLIT_OUTCOME: "finding", MOCK_WRITER_OMITS: `${SECOND}@always` });
  assert.ok(parked, "guard: the missing finding did not park the run");
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  assert.equal(res.verdict, null, "a delivery without the assessment returned a sign-off");
  const all = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(all.filter((e) => e.event === "owed-findings-recovery").map((e) => e.still), [[SECOND]], "the repair ran other than once");
  assert.deepEqual(all.filter((e) => e.event === "decided-finding-undelivered").map((e) => [e.concerns, e.handedBy]), [[[SECOND], ["delivery-check"]]]);
  const nc = JSON.parse(readFileSync(driverDir(res.runDir, "not-completed", "assessment.json"), "utf8"));
  assert.deepEqual([nc.stage, nc.reason], ["synthesis", "decided_finding_undelivered:1"]);
  assert.ok(existsSync(driverDir(res.runDir, "not-completed", "set-aside", "findings.json")), "the writer's record was not kept");
  assert.deepEqual(published(res), [], "a rating was published for a report missing a decided finding");
  assert.equal(events.length > 0, true);
});

// THE LAST REVIEW. A set-aside the recheck returns is decided a finding after the last correction. The writer is handed the
// decision and the finding the record lacks in one correction, before the report is built, and writes it there; nothing runs
// the writer or the review again at the delivery check.
for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a set-aside the recheck returns and the decision makes a finding is written by the correction for the recheck's returns`, async () => {
    const { res, events } = await runPipeline(engine, { ...KEYED, MOCK_VERDICT: "CONDITIONAL", MOCK_WRITER_OMITS: SECOND,
      MOCK_CONCERN_RETURN: "recheck", MOCK_RETURN_KEY: SECOND, MOCK_REDECIDED_BAND: "High" });
    assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
    assert.deepEqual(events.filter((e) => e.event === "returned-decisions-correction").map((e) => e.settled), [true]);
    assert.deepEqual(ledger(res)?.handed.map((h) => [h.key, h.trigger]), [[SECOND, "recheck-returns"]]);
    assert.deepEqual(ledger(res)?.recoveries, [], "the delivery check repaired what that correction had written");
    assert.equal(events.some((e) => e.event === "delivery-stale-repair" && e.stages.includes("synthesis")), false, "the writer was run again at delivery");
    assert.ok(findingsFile(res).some((f) => f.concern_key === SECOND && f.band === "High"));
    assert.equal(published(res).length, 2, "the report does not carry both decided findings");
  });

  // Where that correction writes nothing, the decision stays owed: the delivery check runs the writer again on it, and a
  // finding that run leaves out gets the delivery check's one repair there, before the review after it reads the change,
  // and the report is built from what it saved, in the same pass.
  test(`${engine}: a set-aside the recheck returns that its correction did not write is written at the delivery check, and reviewed`, async () => {
    const { res, events } = await runPipeline(engine, { ...KEYED, MOCK_VERDICT: "CONDITIONAL", MOCK_WRITER_OMITS: SECOND,
      MOCK_CONCERN_RETURN: "recheck", MOCK_RETURN_KEY: SECOND, MOCK_REDECIDED_BAND: "High", MOCK_RETURN_WRITE: "nothing" });
    delete process.env.MOCK_RETURN_WRITE;   // the review-after-repair harness does not clear it
    assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
    assert.equal(res.postponed ?? false, false, "the repair left the report stale and the run parked");
    const repair = events.findIndex((e) => e.event === "owed-findings-recovery");
    assert.deepEqual([events[repair]?.at, events[repair]?.concerns, events[repair]?.still], ["stale-repair", [SECOND], []]);
    const stale = events.find((e) => e.event === "delivery-stale-repair");
    assert.ok(stale?.order.indexOf("narrative-refutation") > stale?.order.indexOf("synthesis"), "no review follows the writer's re-run in the delivery check");
    assert.equal(events.some((e) => e.event === "delivery-stale-blocked"), false, "the report was built from a record the repair had since changed");
    assert.ok(findingsFile(res).some((f) => f.concern_key === SECOND && f.band === "High"));
    assert.equal(published(res).length, 2, "the report does not carry both decided findings");
  });
}

// THE REVIEW AFTER A DELIVERY REPAIR. A set-aside it returns and the decision makes a finding is written by that review's one
// correction, which is handed the concern decided again and the finding the record lacks, with no flag beside it.
test("a set-aside the review after a repair returns and the decision makes a finding is written by that review's correction", async () => {
  const OURS = ["MOCK_WRITER_KEYS", "MOCK_WRITER_OMITS", "MOCK_DECISION_SPLIT", "MOCK_CONCERN_RETURN", "MOCK_RETURN_KEY", "MOCK_REDECIDED_BAND",
    "MOCK_NARRATIVE_OVER_CAP", "MOCK_LINT_REPAIR_SAME_VALUES", "MOCK_POST_REPAIR_FLAGS", "MOCK_VERDICT"];
  const { res, events } = await runRepairPipeline({ MOCK_VERDICT: "CLEAR", MOCK_NARRATIVE_OVER_CAP: "1", MOCK_LINT_REPAIR_SAME_VALUES: "finding",
    MOCK_POST_REPAIR_FLAGS: "[]", ...KEYED, MOCK_WRITER_OMITS: SECOND, MOCK_CONCERN_RETURN: "repair", MOCK_RETURN_KEY: SECOND, MOCK_REDECIDED_BAND: "High" });
  for (const k of OURS) delete process.env[k];
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
  assert.ok(events.some((e) => e.event === "concerns-redecided-after-repair-review"), "guard: the review after the repair returned nothing");
  assert.equal(record(res).concerns.find((c) => c.concernKey === SECOND)?.decision?.band, "High");
  assert.deepEqual(ledger(res)?.handed.map((h) => [h.key, h.trigger]), [[SECOND, "post-repair-corrective"]]);
  assert.deepEqual(ledger(res)?.recoveries, [], "the delivery check repaired what that correction had written");
  assert.ok(findingsFile(res).some((f) => f.concern_key === SECOND && f.band === "High"), "that correction did not write the finding");
  assert.equal(events.some((e) => e.event === "decided-finding-undelivered"), false);
});

test("a set-aside the recheck returns that the writer never supplies ends with the assessment not completed", async () => {
  const { res, parked } = await runToDelivery("claude", { ...KEYED, MOCK_VERDICT: "CONDITIONAL", MOCK_WRITER_OMITS: `${SECOND}@always`,
    MOCK_CONCERN_RETURN: "recheck", MOCK_RETURN_KEY: SECOND, MOCK_REDECIDED_BAND: "High" });
  assert.ok(parked, "guard: the missing finding did not park the run");
  assert.equal(res.verdict, null);
  // It was handed to the writer once, by the correction that came next: the one for the recheck's returns.
  assert.deepEqual([ledger(res)?.handed.map((h) => [h.key, h.trigger]), ledger(res)?.recoveries], [[[SECOND, "recheck-returns"]], []]);
  assert.equal(JSON.parse(readFileSync(driverDir(res.runDir, "not-completed", "assessment.json"), "utf8")).reason, "decided_finding_undelivered:1");
  assert.deepEqual(published(res), []);
});

// A CONCERN OF WEB PAGES ONLY: a listing the web notes filed under their findings, with no register record behind it.
const WEB_ROW = "Larkspur listing|https://shop.larkspur.example/listing/9|Larkspur Outfitters";
for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a decided finding on a concern of web pages only, left out, is written by the repair and cites its page`, async () => {
    const { res, events } = await runPipeline(engine, { MOCK_WRITER_KEYS: "1", MOCK_VERDICT: "CLEAR", MOCK_WEB_PAGE_ROW: WEB_ROW });
    const web = record(res).concerns.find((c) => c.evidence.pages.length && !c.evidence.records.length && !c.evidence.groups.length);
    assert.ok(web && web.decision?.outcome === "finding", "guard: the mock record holds no decided concern of pages only");
    const again = await runPipeline(engine, { MOCK_WRITER_KEYS: "1", MOCK_VERDICT: "CLEAR", MOCK_WEB_PAGE_ROW: WEB_ROW, MOCK_WRITER_OMITS: web.concernKey });
    assert.equal(again.res.ok, true, JSON.stringify(again.res).slice(0, 300));
    assert.deepEqual(again.events.filter((e) => e.event === "owed-findings-recovery").map((e) => [e.concerns, e.still]), [[[web.concernKey], []]]);
    const added = findingsFile(again.res).find((f) => f.concern_key === web.concernKey);
    assert.deepEqual([added?.owner?.registrations ?? null, added?.source?.resolved_link], [[], "https://shop.larkspur.example/listing/9"], "the finding added for the page does not cite it");
    assert.equal(published(again.res).length, 2);
    assert.equal(events.some((e) => /^owed-findings/.test(e.event)), false, "guard: a writer that wrote every finding was repaired");
  });
}

// THE DEFAULT WRITER, WHICH WRITES NO KEY, LEFT A DECIDED REGISTER GROUP UNWRITTEN in the record-reading scenarios (a group
// the decision made a finding, with nothing in the findings citing its filing): a genuine omission, not a missing key. Told
// of it, it writes the group's finding, which delivers the group by its key and its filing.

// ONE OWNER, TWO CONCERNS, AND A WRITER THAT WRITES NO KEY. The decision takes a second filing, or the owner's web page, out
// of the invented owner's concern as a finding of its own. The default writer writes one key-less finding for the owner, on
// its first filing: that finding is the owner's first concern's only, so the other is owed, and the repair writes it.
for (const [what, knobs] of [["a second filing", {}], ["its web page alone", { MOCK_SPLIT_TAKES: "page", MOCK_WEB_PAGE_ROW: "Owner's shop|https://shop.mystery-owner.example/|Mystery Owner LLC" }]]) {
  for (const engine of Object.keys(ENGINES)) {
    test(`${engine}: a key-less finding for an owner never stands in for the owner's other decided concern, on ${what}`, async () => {
      const { res, events } = await runPipeline(engine, { MOCK_VERDICT: "CLEAR", MOCK_FINDINGS_N: "1", MOCK_DECISION_SPLIT: SECOND, MOCK_SPLIT_OUTCOME: "finding", ...knobs });
      assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
      const rec = record(res);
      const [first, second] = ["owner:mystery owner llc", SECOND].map((k) => rec.concerns.find((c) => c.concernKey === k));
      assert.equal(first?.owner?.name, second?.owner?.name, "guard: the two concerns are not the same owner's");
      assert.equal(second?.decision?.outcome, "finding");
      if (knobs.MOCK_SPLIT_TAKES) assert.ok(second.evidence.pages.length && !second.evidence.records.length, "guard: the second concern is not web evidence alone");
      const first0 = events.find((e) => e.event === "writer-against-decisions");
      assert.ok(first0.kinds.includes("finding-missing"), "the owner's one key-less finding was counted for both concerns");
      assert.deepEqual(events.filter((e) => e.event === "owed-findings-recovery").map((e) => [e.concerns, e.still]), [[[SECOND], []]]);
      const written = findingsFile(res).find((f) => f.concern_key === SECOND);
      assert.ok(written, "the repair did not write the owner's second concern");
      if (knobs.MOCK_SPLIT_TAKES) assert.equal(written.source?.resolved_link, "https://shop.mystery-owner.example/");
      assert.equal(published(res).length, 2);
    });
  }
}

test("a short entry the repair adds stays a short entry", async () => {
  const { res } = await runPipeline("claude", { ...KEYED, MOCK_VERDICT: "CLEAR", MOCK_SPLIT_OUTCOME: "finding", MOCK_WRITER_OMITS: SECOND, MOCK_OWED_WRITE_UP: "grouped" });
  assert.equal(res.ok, true);
  assert.equal(findingsFile(res).find((f) => f.concern_key === SECOND)?.write_up, "grouped");
  assert.equal(record(res).concerns.find((c) => c.concernKey === SECOND)?.writer?.writeUp, "short");
});

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: the default writer, whose findings carry no concern key, delivers a complete report with nothing handed`, async () => {
    const { res, events } = await runPipeline(engine, { MOCK_VERDICT: "CLEAR" });
    assert.equal(res.ok, true);
    assert.ok(findingsFile(res).every((f) => !f.concern_key), "guard: the default writer keyed its findings");
    assert.ok(events.some((e) => e.event === "writer-against-decisions" && !e.kinds.includes("finding-missing")), "a finding read by its evidence was counted missing");
    assert.equal(events.some((e) => /^owed-findings|^decided-finding-undelivered$/.test(e.event)), false);
    assert.equal(writerDispatches(events), 1);
    assert.ok(!existsSync(driverDir(res.runDir, "not-completed", "assessment.json")));
    assert.equal(published(res).length, 2);
  });
}

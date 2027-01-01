// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the mock pipeline end to end, with invented names
//
// EVERY SESSION OF THE WRITER IS HANDED THE FORMS THE COVERAGE DECISION WAS MADE ON, AND SO IS THE REVIEW THAT READS IT.
//
// Read from the messages the product writes before each dispatch, on a run whose recheck returns a concern: the writer's
// first session, its correction and its correction after the return each carry the client's forms as the register
// searches left them, word for word as the decision read them, with design's instruction under the header; the full review
// carries the block beside the coverage decision, without the instruction; the recheck of the concerns a correction touched
// carries it exactly where the product found the correction touched coverage.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { formsBlock, writerFormsBlock, FORMS_READING } from "../concern-record-run.mjs";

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
const record = (res) => JSON.parse(readFileSync(join(res.runDir, "concern-record.json"), "utf8"));
const dispatches = (res, stage) => readdirSync(driverDir(res.runDir)).filter((f) => f.startsWith(`${stage}.attempt`) && /\.dispatch\.txt(\.prev-[0-9a-f]+)?$/.test(f))
  .map((f) => readFileSync(driverDir(res.runDir, f), "utf8"));
const FORMS_HEADER = "THE CLIENT'S FORMS AS THE REGISTER SEARCHES LEFT THEM";

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: the writer's first session and each correction carry the forms, and the full review does`, async () => {
    const { res, events } = await runPipeline(engine, { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck", MOCK_REDECIDED_BAND: "High" });
    assert.equal(res.ok, true, JSON.stringify(res).slice(0, 300));
    const rec = record(res), block = formsBlock(rec);
    assert.ok((rec.forms ?? []).length > 0 && block.startsWith(FORMS_HEADER), "guard: the run holds no forms");
    const triggers = events.filter((e) => e.event === "stage" && e.stage === "synthesis").map((e) => e.trigger);
    assert.ok(triggers.includes("fresh") && triggers.some((t) => t !== "fresh"), `guard: the writer ran no correction (${triggers})`);
    const writer = dispatches(res, "synthesis");
    assert.equal(writer.length, triggers.length, "a writer session left no message");
    for (const m of writer) assert.ok(m.includes(writerFormsBlock(rec)), "a writer session was not handed the forms the decision read, with the instruction");
    const review = dispatches(res, "narrative-refutation");
    for (const m of review) assert.ok(!m.includes(FORMS_READING), "a review was handed the writer's instruction");
    const full = review.filter((m) => m.includes("THE RUN'S OWN DECISIONS [run]"));
    assert.ok(full.length >= 1, "guard: no review was shown the run's own decisions");
    for (const m of full) assert.ok(m.includes(block), "a review shown the coverage decision was not handed its forms");
    // A recheck carries the forms exactly where the product found the correction touched coverage.
    const narrowed = events.filter((e) => e.event === "narrowed-review-decisions");
    const rechecks = review.filter((x) => !x.includes("THE RUN'S OWN DECISIONS [run]"));
    assert.equal(rechecks.length, narrowed.filter((e) => !e.run).length, "guard: a recheck left no message, or one was not logged");
    assert.equal(rechecks.filter((m) => m.includes(FORMS_HEADER)).length, narrowed.filter((e) => !e.run && e.forms).length, "a recheck's forms do not follow its coverage change");
  });
}

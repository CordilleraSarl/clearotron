// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives a full country run end to end on the mock pipeline, on both engines, with invented names
//
// A FULL COUNTRY SEARCH TAKES THE ONE DECISION, WITH GROUPING OFF.
//
// Every clearance product decides each concern once, before the writer; grouping is a setting of the product, and a full
// country search takes none. So the register hands every band record on line by line, each answered by name, and no
// group stands. Placement is never dispatched; the run log says it was retired, and the decision is the step that ran.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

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
const MOCK_KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_FINDINGS_N", "MOCK_WRITE_UP"];

async function runPipeline(engine, knobs) {
  const root = mkdtempSync(join(tmpdir(), "clearotron-full-country-"));
  TEMP_DIRS.push(root);
  for (const k of [...MOCK_KNOBS, ...ENGINE_KEYS]) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_SKEPTIC: "no flags surfaced", MOCK_FINDINGS_N: "2", ...knobs })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB });
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { res, events };
}

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a full country search hands every record on line by line, decides each once, and delivers`, async () => {
    const { res, events } = await runPipeline(engine, { MOCK_VERDICT: "CLEAR" });
    assert.equal(res.ok, true, `the run did not deliver: ${JSON.stringify(res).slice(0, 300)}`);
    const groups = JSON.parse(readFileSync(driverDir(res.runDir, "register-groups.json"), "utf8"));
    assert.equal(groups.product, "full-country-search");
    assert.equal(groups.grouping, false);
    assert.deepEqual(groups.groups, [], "a product that takes no groups was handed a group");
    assert.ok(groups.individual.length > 0, "guard: the band handed on no record");
    const record = JSON.parse(readFileSync(join(res.runDir, "concern-record.json"), "utf8"));
    assert.ok(record.concerns.every((c) => c.decision), "a concern was left undecided");
    assert.ok(!record.concerns.some((c) => c.concernKey.startsWith("group:")), "a group concern stands on a product that takes none");
    const handed = new Set(record.concerns.flatMap((c) => (c.evidence?.records ?? []).map((r) => r.uri)));
    for (const x of groups.individual) assert.ok(handed.has(x.recordId), `${x.recordId} reached no concern`);
    const stages = events.filter((e) => e.event === "stage").map((e) => String(e.stage));
    assert.ok(stages.includes("concern-decision"), "the decision did not run");
    assert.ok(!stages.includes("placement-inquiry"), "placement was dispatched");
    assert.ok(events.some((e) => e.event === "stage-retired-on-route" && e.stage === "placement-inquiry"), "the run log does not say placement was retired");
  });
}

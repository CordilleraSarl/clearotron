// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives a mock pipeline through a review that flags a set-aside right and its correction, on both engines
//
// A REVIEW RESTORES A RIGHT PLACEMENT SET ASIDE, OR A WEB-ONLY RIGHT NO FINDING DELIVERS, THROUGH ITS CORRECTION.
//
// Placement sets the band's record aside by name, and the writer, reading that decision, leaves its finding out. The
// review flags the record in `positions`; the correction its flags reach adds the finding for it, as a patch saved with
// the positions that correction's dispatch handed the save tool's server; the recheck is clean. What is delivered
// carries the finding and its card, and the Audit Trail no longer lists the record as set aside. A web-only right has no
// record: the review is listed it under an id minted from its mark, holder and jurisdiction, flags that id, and the
// correction adds a finding with its mark and holder and no register record. Driven on both engines,
// each checked from the run's own record of the engine it ran on. Own file = own process + own workspace root; the
// workspace and the call ledger are pinned before any driver module loads, so driver modules are imported dynamically.
// Every mark and owner is invented.
import { mkdtempSync as __mkdtemp, writeFileSync as __write } from "node:fs";
import { envFrom, pinEnv } from "../../shared/env-aliases.mjs";
import { tmpdir as __tmpdir } from "node:os";
import { join as __join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
pinEnv(process.env, "CLEAROTRON_WORK_DIR", envFrom(process.env, "CLEAROTRON_WORK_DIR") || __mkdtemp(__join(__tmpdir(), "clearotron-testroot-")));
const LEDGER = __join(__mkdtemp(__join(__tmpdir(), "clearotron-restore-ledger-")), "corsearch-calls.jsonl");
process.env.CLEAROTRON_REGISTER_CALL_LOG = LEDGER;
__write(LEDGER, "");
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
const CODEX = join(HERE, "mock-codex.mjs");
chmodSync(CLAUDE, 0o755);
chmodSync(CODEX, 0o755);
process.env.CLEAROTRON_AI ||= "anthropic-agent";
process.env.CORSEARCH_SESSION_KEY ||= "test-offline";
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_REGISTER_GAP_CLAMP ||= "0";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";

const JOB = {
  id: "test-job-restore", msgId: "<restore@x>", forwarder: "jordan", forwarderDomain: "example.com",
  ref: "TMP8918", markName: "PROJECT NOVAPULSE", classes: [9, 41], provider: "corsearch",
};
const ENGINES = {
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_CODEX_PATH: undefined, CLEAROTRON_AI_BILLING: undefined, CODEX_API_KEY: undefined },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: CODEX, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
// The band's one record, which placement sets aside by name on its status.
const RECORD = "/mark/us/90000001";
const GROUND = "the registration lapsed before the client's first use";
// A web-only candidate placement keeps on the secondary list, with no register record.
const WEB = { mark: "VELMARRO", owner: "Pellucid Wares Ltd", jurisdiction: "EU" };
const KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_PLACEMENT_SET_ASIDE", "MOCK_PLACEMENT_WEB", "MOCK_FINDINGS_N", "MOCK_CORRECTION_ADDS", "MOCK_REVIEW_POSITIONS",
  "MOCK_CLAUDE_CALL_LOG", "MOCK_CODEX_CALL_LOG", "CLEAROTRON_AI_BILLING", "CODEX_API_KEY", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_CLAUDE_PATH"];

async function runMockPipeline(root, env) {
  for (const k of KNOBS) delete process.env[k];
  for (const [k, v] of Object.entries({
    CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"), CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0",
    MOCK_SKEPTIC: "no flags surfaced", MOCK_CLAUDE_CALL_LOG: join(root, "engine-calls.jsonl"), MOCK_CODEX_CALL_LOG: join(root, "engine-calls.jsonl"), ...env,
  })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB }, {});
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { res, events };
}
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const cites = (f, uri) => (f?.owner?.registrations ?? []).some((r) => String(r?.uri ?? "").toLowerCase() === uri);

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a set-aside right the review flags is restored by its correction and delivered with its card`, async () => {
    const root = mkdtempSync(join(tmpdir(), "clearotron-restore-"));
    const { res, events } = await runMockPipeline(root, { ...ENGINES[engine], MOCK_PLACEMENT_SET_ASIDE: GROUND, MOCK_FINDINGS_N: "2",
      MOCK_CORRECTION_ADDS: RECORD, MOCK_REVIEW_POSITIONS: RECORD });
    assert.equal(res.ok, true, JSON.stringify({ fail: res.fail, stage: res.failedStage }));
    const rd = res.runDir;
    assert.equal(json(driverDir(rd, "run-choices.json"))?.engine, ENGINES[engine].CLEAROTRON_AI, "the run did not run on the engine this arm names");
    // Placement set the record aside, so the writer left it out, and the review flagged it by its id.
    assert.equal(json(driverDir(rd, "placement-decisions.json")).decisions[0]?.record, RECORD, "guard: placement did not set the record aside");
    assert.ok(events.some((e) => e.event === "stage" && e.stage === "synthesis" && e.trigger === "corrective"), "no correction ran for the review's flag");
    // The correction's patch was accepted with the positions its dispatch carried: the delivered record has the finding.
    const delivered = (json(join(rd, "findings.json")).findings ?? []).filter((f) => f?.disposition !== "withdrawn");
    const restored = delivered.find((f) => cites(f, RECORD));
    assert.ok(restored, `the flagged right is not in the delivered record: ${JSON.stringify(delivered.map((f) => f.owner?.registrations?.map((r) => r.uri)))}`);
    // It reached the report as a card, and the recheck was clean.
    const cards = new Set(events.filter((e) => e.event === "stage" && /^report-card:\d+$/.test(String(e.stage ?? ""))).map((e) => Number(e.stage.split(":")[1])));
    assert.ok(cards.has(restored.ordinal), `no card session for the restored finding ${restored.ordinal}: ${[...cards].join(",")}`);
    const report = readFileSync(join(rd, "report.md"), "utf8");
    const block = report.split(/^## /m).find((b) => new RegExp(`^- ord: ${restored.ordinal}\\s*$`, "m").test(b)) ?? "";
    assert.ok(block.includes(restored.owner?.name ?? "(no owner)"), `the delivered report carries no card for the restored finding ${restored.ordinal}`);
    assert.equal(json(join(rd, "status.json")).review?.signoff, "CLEAR", "the recheck after the correction was not clean");
    // The Audit Trail no longer lists the restored record as set aside.
    assert.ok(existsSync(join(rd, "audit.md")), "guard: no audit was delivered");
    assert.ok(!readFileSync(join(rd, "audit.md"), "utf8").includes(GROUND), "the Audit Trail still lists the restored record as set aside");
  });
}

for (const engine of Object.keys(ENGINES)) {
  test(`${engine}: a web-only right the review flags by its listed id is restored by its correction and delivered with its card`, async () => {
    const root = mkdtempSync(join(tmpdir(), "clearotron-restore-web-"));
    const { res, events } = await runMockPipeline(root, { ...ENGINES[engine], MOCK_PLACEMENT_WEB: `${WEB.mark}|${WEB.owner}|${WEB.jurisdiction}`,
      MOCK_CORRECTION_ADDS: `web:${WEB.mark}|${WEB.owner}`, MOCK_REVIEW_POSITIONS: "web" });
    assert.equal(res.ok, true, JSON.stringify({ fail: res.fail, stage: res.failedStage }));
    const rd = res.runDir;
    assert.equal(json(driverDir(rd, "run-choices.json"))?.engine, ENGINES[engine].CLEAROTRON_AI, "the run did not run on the engine this arm names");
    // Placement kept the web-only right, and the full review was listed it under its id.
    assert.ok((json(join(rd, "placements.json")).placements ?? []).some((p) => p.mark === WEB.mark && !(p.records ?? []).length), "guard: placement kept no web-only right");
    const listed = json(driverDir(rd, "review-exclusions-full.json")).web ?? [];
    assert.deepEqual(listed.map((w) => [w.mark, w.owner, w.jurisdiction]), [[WEB.mark, WEB.owner, WEB.jurisdiction]], "the full review was not listed the web-only right");
    assert.match(listed[0].id, /^placement-web:[0-9a-f]{12}$/);
    assert.ok(events.some((e) => e.event === "stage" && e.stage === "synthesis" && e.trigger === "corrective"), "no correction ran for the review's flag");
    // The correction's finding, with the right's mark and holder and no register record, is delivered with its card.
    const delivered = (json(join(rd, "findings.json")).findings ?? []).filter((f) => f?.disposition !== "withdrawn");
    const restored = delivered.find((f) => f.mark === WEB.mark && f.owner?.name === WEB.owner);
    assert.ok(restored, `the flagged web-only right is not in the delivered record: ${JSON.stringify(delivered.map((f) => [f.mark, f.owner?.name]))}`);
    assert.deepEqual(restored.owner.registrations ?? [], [], "the restored web-only right cites a register record");
    const cards = new Set(events.filter((e) => e.event === "stage" && /^report-card:\d+$/.test(String(e.stage ?? ""))).map((e) => Number(e.stage.split(":")[1])));
    assert.ok(cards.has(restored.ordinal), `no card session for the restored finding ${restored.ordinal}: ${[...cards].join(",")}`);
    const block = readFileSync(join(rd, "report.md"), "utf8").split(/^## /m).find((b) => new RegExp(`^- ord: ${restored.ordinal}\\s*$`, "m").test(b)) ?? "";
    assert.ok(block.includes(WEB.owner), `the delivered report carries no card for the restored finding ${restored.ordinal}`);
    assert.equal(json(join(rd, "status.json")).review?.signoff, "CLEAR", "the recheck after the correction was not clean");
  });
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives a worldwide run end to end on the mock pipeline, on both engines, with invented names
//
// A GROUPED FINDING IS DELIVERED WITHOUT A CARD SESSION, THROUGH THE WHOLE DELIVERY PATH.
//
// On the worldwide rung, a finding the writer marks `write_up: "grouped"` stays in the report, rated, as a code-written
// short entry, and no card is dispatched for it. Before, only a finding that was not `adversarial` took that form, so a
// grouped `adversarial` finding in the band that sets the risk is new to every step after the writer: the card
// dispatch, the delivery checks, the repair loop and the published page. This drives the run through all of them.
//
// The scenario, from mock knobs: three distinct `adversarial` findings rated High on a worldwide order; the writer marks
// 2 and 3 grouped (MOCK_WRITE_UP). Run once with a clean review, and once with a review that asks for corrections, so
// the corrective pass re-sends the whole record before the cards are built.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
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
process.env.PERPLEXITY_API_KEY ||= "test-offline";   // the worldwide product searches the web; the mock engine answers it offline
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
process.env.CLEAROTRON_REGISTER_GAP_CLAMP ||= "0";
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";

const JOB = {
  id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
  ref: "TMP8441", markName: "PROJECT NOVAPULSE", classes: [9, 41], provider: "corsearch", product: "global-preliminary-search",
};
const ENGINES = {
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: CODEX, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
const ENGINE_KEYS = ["CLEAROTRON_CLAUDE_PATH", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_AI_BILLING", "CODEX_API_KEY"];
const MOCK_KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_FINDINGS_N", "MOCK_WRITE_UP"];

async function runPipeline(engine, knobs) {
  const root = mkdtempSync(join(tmpdir(), "clearotron-grouped-"));
  TEMP_DIRS.push(root);
  for (const k of [...MOCK_KNOBS, ...ENGINE_KEYS]) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_SKEPTIC: "no flags surfaced", MOCK_FINDINGS_N: "3", ...knobs })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB });
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { res, events, root };
}
const cardStages = (events) => [...new Set(events.filter((e) => e.event === "stage" && /^report-card:\d+$/.test(String(e.stage ?? "")))
  .map((e) => Number(String(e.stage).split(":")[1])))].sort((a, b) => a - b);
const pageOf = (root) => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((x) => x.isDirectory() ? walk(join(d, x.name)) : [join(d, x.name)]);
  const html = walk(join(root, "pool")).filter((f) => f.endsWith(".html") && /report/i.test(f));
  return html.length ? readFileSync(html[0], "utf8") : "";
};

for (const engine of Object.keys(ENGINES)) {
  for (const verdict of ["CLEAR", "CONDITIONAL"]) {
    test(`${engine}, review ${verdict}: the grouped findings get no card session, keep their short entries, and reach the page`, async () => {
      const { res, events, root } = await runPipeline(engine, { MOCK_VERDICT: verdict, MOCK_WRITE_UP: "2:grouped,3:grouped" });
      assert.equal(res.ok, true, `the run did not deliver: ${JSON.stringify(res).slice(0, 300)}`);
      assert.equal(JSON.parse(readFileSync(driverDir(res.runDir, "run-choices.json"), "utf8")).engine, ENGINES[engine].CLEAROTRON_AI,
        "the run did not run on the engine this arm names");
      // CONTROL — the scenario is the one described: three live findings, the last two grouped, on the worldwide rung.
      const delivered = JSON.parse(readFileSync(join(res.runDir, "findings.json"), "utf8")).findings.filter((f) => f.disposition !== "withdrawn");
      assert.deepEqual(delivered.map((f) => [f.ordinal, f.disposition, f.write_up ?? null]),
        [[1, "adversarial", null], [2, "adversarial", "grouped"], [3, "adversarial", "grouped"]]);
      const forms = events.filter((e) => e.event === "write-up-forms").at(-1);
      assert.ok(forms, "the run wrote no write-up-forms row");
      assert.deepEqual(forms.grouped, [2, 3]);
      // No card session for a grouped finding, on the first build or on any repair.
      assert.deepEqual(cardStages(events), [1], `card sessions ran for ${cardStages(events).join(",")}`);
      // Their short entries survive to the delivered markdown.
      const md = readFileSync(join(res.runDir, "report.md"), "utf8");
      for (const ord of [2, 3]) {
        const block = md.split(/^## /m).find((b) => new RegExp(`^- ord: ${ord}\\s*$`, "m").test(b)) ?? "";
        assert.match(block, /### In short/, `finding ${ord} lost its short entry in the delivered markdown`);
      }
      // The published page renders every live finding.
      const html = pageOf(root);
      assert.ok(html, "no published page");
      for (const ord of [1, 2, 3]) assert.match(html, new RegExp(`id="c${ord}"`), `the page does not render finding ${ord}`);
    });
  }
}

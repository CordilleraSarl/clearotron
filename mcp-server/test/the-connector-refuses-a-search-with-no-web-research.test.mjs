// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// AN INSTALL WITH NO WEB-RESEARCH SERVICE OFFERS NO SEARCH THROUGH THE CONNECTOR EITHER. No search runs without its web
// research (owner, 2026-11-27; design, 2026-11-29), and the portal's product rows say so from the flag snapshot. The
// connector's menu (describe_options) and its free preview (plan_run) read the same snapshot field and give the same
// cause, in the owner's sentence for a submitter. A snapshot taken before the field existed says nothing, and is never
// read as "no service"; a demo searches nothing and is never refused for it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "connector-web-research-"));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_DEFAULT_AGENT", "intake-agent");
pinEnv(process.env, "CLEAROTRON_REPORTS_DIR", join(ROOT, "pool"));
const STORE = join(ROOT, "profiles");
cpSync(new URL("../../driver/profiles/", import.meta.url), STORE, { recursive: true });
const demoAccount = JSON.parse(readFileSync(join(STORE, "demo-brand-owner.json"), "utf8"));
delete demoAccount.runCaps;
writeFileSync(join(STORE, "demo-brand-owner.json"), JSON.stringify(demoAccount));
pinEnv(process.env, "CLEAROTRON_CUSTOMERS_DIR", STORE);
for (const sw of ["CLEAROTRON_JX_LANES", "CLEAROTRON_KNOCKOUT_MODE", "CLEAROTRON_RECIPES_MODE", "CLEAROTRON_DEMO"]) delete process.env[sw];

const { describeOptions } = await import("../lib/options.mjs");
const { planRun } = await import("../lib/plan.mjs");
const { demoMode } = await import("../demo-mode.mjs");
const { WEB_RESEARCH_SUBMITTER_SENTENCE } = await import("../../driver/web-research-names.mjs");

const CLIENT = { kind: "account", runId: null, sub: "lawyer@demo-brand-owner.example", accounts: ["demo-brand-owner"] };
const BASE = { forwarder: "ops", markName: "NOVAPULSE", classes: [9, 41], profileKey: "demo-brand-owner", demoRun: true };
const STATE = join(ROOT, "pool", "_state");

function withSnapshot(webResearch, fn) {
  mkdirSync(STATE, { recursive: true });
  writeFileSync(join(STATE, "clearance-flag-snapshot.json"), JSON.stringify({
    capturedAt: new Date().toISOString(), flags: {}, built: {},
    ...(webResearch === undefined ? {} : { webResearch }),
  }));
  try { return fn(); } finally { rmSync(STATE, { recursive: true, force: true }); }
}
const menu = () => describeOptions({}, { scope: CLIENT }).products;

test("with no service chosen, or one the setting does not name, the menu offers no search, in the owner's words", () => {
  for (const webResearch of [{ service: null, chosen: false, invalid: false }, { service: null, chosen: true, invalid: true }]) {
    withSnapshot(webResearch, () => {
      const products = menu();
      assert.ok(products.length > 0);
      for (const p of products) {
        assert.equal(p.available, false, `${p.key} is offered on an install with no web research`);
        assert.equal(p.unavailableNote, WEB_RESEARCH_SUBMITTER_SENTENCE, p.key);
      }
    });
  }
});

test("with a service chosen, or a snapshot that predates the field, the menu is what it was", () => {
  const before = withSnapshot(undefined, menu);
  assert.ok(before.some((p) => p.available), "the fixture offers something to compare against");
  for (const service of ["perplexity", "own"])
    assert.deepEqual(withSnapshot({ service, chosen: true, invalid: false }, menu), before, service);
  for (const p of before) assert.notEqual(p.unavailableNote, WEB_RESEARCH_SUBMITTER_SENTENCE, p.key);
});

test("plan_run refuses the same search with the same sentence, and a chosen service previews as before", () => {
  const refused = withSnapshot({ service: null, chosen: false, invalid: false }, () => planRun({ ...BASE }));
  assert.equal(refused.wouldRun, false);
  assert.ok(refused.blockers.some((b) => b.endsWith(WEB_RESEARCH_SUBMITTER_SENTENCE)),
    `the preview's blockers do not carry the owner's sentence: ${JSON.stringify(refused.blockers)}`);
  const chosen = withSnapshot({ service: "perplexity", chosen: true, invalid: false }, () => planRun({ ...BASE }));
  assert.equal(chosen.wouldRun, true, JSON.stringify(chosen.blockers));
});

test("a demo is never refused for web research it does not do", () => {
  demoMode.on = true;
  try {
    withSnapshot({ service: null, chosen: false, invalid: false }, () => {
      for (const p of menu()) assert.notEqual(p.unavailableNote, WEB_RESEARCH_SUBMITTER_SENTENCE, p.key);
      assert.ok(!planRun({ ...BASE }).blockers.some((b) => b.endsWith(WEB_RESEARCH_SUBMITTER_SENTENCE)));
    });
  } finally { demoMode.on = false; }
});

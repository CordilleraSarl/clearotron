// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A SEARCH IS REFUSED ONLY WHEN NEITHER ITS ORGANISATION NOR THE INSTALLATION HAS A REGISTER.
//
// An installation set up with no register of its own, holding one invented organisation assigned the free registers.
// That organisation's search runs end to end on the repo's mock model and delivers, recorded on the free registers; a
// search filed under no organisation is refused by name before anything is spent. And the record a step fetches for a
// run is fetched on the run's own register, never the machine's: a step's fetch carries no run of its own, so unbound
// it would have reached the installation's register on the installation's key.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir, ensureDriverDir } from "../../shared/driver-dir.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLAUDE = join(HERE, "mock-claude.mjs");
chmodSync(CLAUDE, 0o755);
const ROOT = mkdtempSync(join(tmpdir(), "clearotron-no-install-register-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));
pinEnv(process.env, "CLEAROTRON_REPORTS_URL", "https://trademark.test");
pinEnv(process.env, "CLEAROTRON_DATABASE", undefined);
for (const k of ["CORSEARCH_SESSION_KEY", "SIGNA_API_KEY", "CLARIVATE_API_KEY"]) delete process.env[k];
// The free registers' own access, invented: presence is all the door checks, and the mock model asks no register.
process.env.EUIPO_CLIENT_ID = "invented-id";
process.env.EUIPO_CLIENT_SECRET = "invented-secret";
const US_INDEX = join(ROOT, "us-index.db");
writeFileSync(US_INDEX, "");
process.env.USPTO_LOCAL_DB = US_INDEX;
for (const [k, v] of Object.entries({ CLEAROTRON_PLAN_DISPATCH: "off", CLEAROTRON_BAND_TRUTH_GATE: "0", CLEAROTRON_REGISTER_GAP_CLAMP: "0",
  CLEAROTRON_SATPROBE_CODESIDE: "0", CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_WORK_DIR: ROOT,
  CLEAROTRON_REPORTS_DIR: join(ROOT, "pool"), CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0",
  MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced" })) pinEnv(process.env, k, v);
const GRANTS = join(ROOT, "grants.json");
writeFileSync(GRANTS, JSON.stringify({ tenants: { "orchard-trial": { name: "Orchard Trial", accounts: [], users: {}, register: "free-tier" } } }));
process.env.CLEAROTRON_ACCESS_FILE = GRANTS;

const JOB = { id: "orchard", msgId: "<orchard@x>", forwarder: "requester", forwarderDomain: "example.com", ref: "TMP9411",
  markName: "PROJECT NOVAPULSE", classes: [9], profileKey: "generic", tenant: "orchard-trial" };

test("an organisation on the free registers searches and delivers on an installation with no register of its own", async () => {
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  const res = await pipeline({ ...JOB });
  assert.equal(res.ok, true, String(res.reason ?? JSON.stringify(res)).slice(0, 600));
  const rec = JSON.parse(readFileSync(driverDir(res.runDir, "run-choices.json"), "utf8"));
  assert.deepEqual({ register: rec.register, organisation: rec.organisation, key: rec.key }, { register: "free-tier", organisation: "orchard-trial", key: "free" });
  assert.ok(existsSync(join(res.runDir, ".delivered")), "the run did not deliver");
});

test("a search filed under no organisation is refused by name, before anything is spent", async () => {
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  let refused = null;
  try {
    const res = await pipeline({ ...JOB, id: "unfiled", msgId: "<unfiled@x>", ref: "TMP9412", tenant: null });
    refused = res.ok ? null : String(res.reason ?? "");
  } catch (e) { refused = String(e?.message ?? e); }
  assert.match(refused ?? "", /CLEAROTRON_DATABASE is not set/);
});

test("a step's record fetch for a run is made on the run's register, never the machine's", async () => {
  const { recordFetcherForRun } = await import("../provider-calls.mjs");
  const { recordRunChoices } = await import("../engine/run-choices.mjs");
  const { saveOwnKey, removeOwnKey } = await import("../register-keys.mjs");
  const home = mkdtempSync(join(ROOT, "home-"));
  const saved = { HOME: process.env.HOME, SIGNA_API_KEY: process.env.SIGNA_API_KEY };
  process.env.HOME = home;
  process.env.SIGNA_API_KEY = "installation-signa-key";
  try {
    const keysDir = join(home, ".config", "clearotron", "register-keys");
    saveOwnKey({ organisation: "orchard-trial", register: "signa", key: "sk_invented_orchard", by: "manager@orchard.example" }, { dir: keysDir });
    const runDir = mkdtempSync(join(ROOT, "run-"));
    ensureDriverDir(runDir);
    recordRunChoices(runDir, { engine: "anthropic-agent", register: "signa", organisation: "orchard-trial", key: "organisation" });
    removeOwnKey({ organisation: "orchard-trial", by: "manager@orchard.example" }, { dir: keysDir });
    // The step's own context names no run, as every step's does; the fetcher carries it.
    const fetch = recordFetcherForRun({ run: { runDir }, paths: { runDir }, register: "signa" });
    const r = await fetch("/mark/us/88123456", { agentId: "clearotron-driver", sessionKey: "s", recordLog: null });
    assert.deepEqual(r, { ok: false, cause: "SIGNA_API_KEY absent from driver env" }, "the fetch reached the installation's key");
  } finally {
    process.env.HOME = saved.HOME;
    if (saved.SIGNA_API_KEY === undefined) delete process.env.SIGNA_API_KEY; else process.env.SIGNA_API_KEY = saved.SIGNA_API_KEY;
  }
});

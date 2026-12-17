// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ORGANISATION'S PLAN COUNTS EACH PERSON'S DAY ACROSS ALL ITS COMPANIES.
//
// An invented trial organisation with two companies, on the trial plan: each person may order 1 Knockout search and 1
// other search a day. The count the wall, the portal and the assistant door share (plan-allowance.mjs) is driven here
// over a ledger written as the runner writes it; the runner's own claim, end to end, is the last test.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertOrganisationPlan, kindOfProduct, personAllowance, planAllows, TRIAL_PLAN } from "../../shared/organisation-plan.mjs";
import { withCompany, withOrganisation, withOrganisationPlan } from "../../shared/grants-edit.mjs";
import { assertGrantsShape } from "../../shared/scope.mjs";
import { personPlanUsage, planRefusal, planWallLine } from "../plan-allowance.mjs";
import { accountUsage, matterLedgerPath } from "../usage-ledger.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const NOW = Date.parse("2026-12-18T10:00:00Z");

function organisation() {
  let { grants, key } = withOrganisation({ tenants: {} }, { name: "Ridgeway Trial" });
  grants = withCompany(grants, { tenant: key, account: "ridgeway-coffee" });
  grants = withCompany(grants, { tenant: key, account: "ridgeway-tea" });
  grants = withOrganisationPlan(grants, { tenant: key, plan: TRIAL_PLAN });
  const root = mkdtempSync(join(tmpdir(), "clearotron-plan-"));
  TEMP.push(root);
  const qdir = join(root, "queue");
  mkdirSync(qdir, { recursive: true });
  const order = (row) => appendFileSync(matterLedgerPath(qdir), JSON.stringify({ ts: NOW - 60_000, clientPrincipal: true, organisation: key, ...row }) + "\n");
  const ask = (o) => planRefusal({ queueDirs: [qdir], grants, clientRun: true, now: NOW, searches: 1, ...o });
  return { grants, key, qdir, order, ask };
}

test("the plan's rules: kinds, levels, a person set differently, and a malformed plan refused at the read", () => {
  assert.equal(kindOfProduct("knockout-search"), "knockout");
  for (const p of ["global-preliminary-search", "multi-country-focus-search", "full-country-search"]) assert.equal(kindOfProduct(p), "bigger");
  assert.deepEqual(personAllowance(TRIAL_PLAN, "anyone@ridgeway.example"), { knockout: 1, bigger: 1 });
  const plan = { ...TRIAL_PLAN, people: { "Dana@Ridgeway.example": { knockout: 3 } } };
  assert.deepEqual(personAllowance(plan, "dana@ridgeway.example"), { knockout: 3, bigger: 1 });
  assert.equal(planAllows({ levels: ["knockout-search"] }, "full-country-search"), false);
  assert.equal(planAllows(null, "full-country-search"), true);
  for (const bad of [{ daily: { knockout: -1 } }, { daily: { clearance: 1 } }, { levels: [] }, { levels: ["deep-search"] }, { dialy: {} }, { people: { "not an address": { knockout: 1 } } }])
    assert.throws(() => assertOrganisationPlan({ plan: bad }, "tenants.x.plan"), /tenants\.x\.plan/, JSON.stringify(bad));
  assert.throws(() => assertGrantsShape({ tenants: { x: { accounts: [], plan: { daily: { knockout: "1" } } } } }, "grants.json"), /must be a whole number/);
});

test("a person's second Knockout search of the day is refused from either company, and a colleague can still order theirs", () => {
  const o = organisation();
  o.order({ person: "ana@ridgeway.example", profileKey: "ridgeway-coffee", product: "knockout-search", searches: 1 });
  const second = o.ask({ account: "ridgeway-tea", person: "ana@ridgeway.example", product: "knockout-search" });
  assert.deepEqual({ why: second?.why, used: second?.used, limit: second?.limit }, { why: "allowance", used: 1, limit: 1 });
  assert.equal(o.ask({ account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "knockout-search" })?.why, "allowance");
  assert.equal(o.ask({ account: "ridgeway-tea", person: "ben@ridgeway.example", product: "knockout-search" }), null, "a colleague was refused");
  // Her bigger search is still hers to order.
  assert.equal(o.ask({ account: "ridgeway-tea", person: "ana@ridgeway.example", product: "full-country-search" }), null);
  // A company created in the organisation later gives no second allowance.
  const grants = withCompany(o.grants, { tenant: o.key, account: "ridgeway-cocoa" });
  assert.equal(planRefusal({ queueDirs: [o.qdir], grants, clientRun: true, now: NOW, account: "ridgeway-cocoa", person: "ana@ridgeway.example", product: "knockout-search" })?.why, "allowance");
});

test("the three bigger searches share one count, a Knockout of eight names counts one, and an Urgent order counts two", () => {
  const o = organisation();
  o.order({ person: "ana@ridgeway.example", profileKey: "ridgeway-coffee", product: "full-country-search", searches: 1 });
  assert.equal(o.ask({ account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "multi-country-focus-search" })?.why, "allowance");
  assert.equal(o.ask({ account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "global-preliminary-search" })?.why, "allowance");
  // One Knockout order of eight names is one ledger row of one search.
  assert.equal(o.ask({ account: "ridgeway-tea", person: "ben@ridgeway.example", product: "knockout-search", searches: 1 }), null);
  // Urgent counts two, so it never fits an allowance of one, and is refused in the order screen's words.
  const urgent = o.ask({ account: "ridgeway-tea", person: "ben@ridgeway.example", product: "knockout-search", searches: 2 });
  assert.equal(urgent?.why, "allowance");
  assert.equal(planWallLine(urgent, o.grants), "1 search left today.");
});

test("a failed search frees its place, staff are not counted, a person set differently is held to that, and a plan narrows the searches", () => {
  const o = organisation();
  o.order({ person: "ana@ridgeway.example", profileKey: "ridgeway-coffee", product: "knockout-search", failed: true });
  assert.equal(o.ask({ account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "knockout-search" }), null, "a failed search kept its place");
  o.order({ person: "ana@ridgeway.example", profileKey: "ridgeway-coffee", product: "knockout-search" });
  assert.equal(o.ask({ account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "knockout-search", clientRun: false }), null, "a staff order was counted");
  const generous = withOrganisationPlan(o.grants, { tenant: o.key, plan: { ...TRIAL_PLAN, people: { "ana@ridgeway.example": { knockout: 3 } } } });
  assert.equal(planRefusal({ queueDirs: [o.qdir], grants: generous, clientRun: true, now: NOW, account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "knockout-search" }), null);
  assert.deepEqual(personPlanUsage({ queueDirs: [o.qdir], organisation: o.key, person: "ANA@ridgeway.example", now: NOW }), { knockout: 1, bigger: 0, complete: true });
  const narrow = withOrganisationPlan(o.grants, { tenant: o.key, plan: { levels: ["knockout-search"], daily: { knockout: 1 } } });
  const level = planRefusal({ queueDirs: [o.qdir], grants: narrow, clientRun: false, now: NOW, account: "ridgeway-tea", person: "staff@install.example", product: "full-country-search" });
  assert.equal(level?.why, "level", "a search outside the plan was allowed");
  assert.match(planWallLine(level, narrow), /is not in Ridgeway Trial's plan \(knockout-search\)/);
  // A counted order with no person is refused, never counted against nobody.
  assert.equal(o.ask({ account: "ridgeway-tea", person: null, product: "full-country-search" })?.why, "no-person");
});

test("the doors answer a plan's refusal only in sentences they already ship; the wall's line, which names a person and a setting, stays in the runner", () => {
  const read = (rel) => readFileSync(join(HERE, rel), "utf8");
  for (const door of ["../portal-routes/run.mjs", "../../mcp-server/lib/ops.mjs"]) {
    assert.doesNotMatch(read(door), /planWallLine/, `${door} hands the wall's line to a person`);
    assert.match(read(door), /planRefusal\(/, `${door} no longer asks the plan`);
  }
  assert.match(read("../portal-routes/run.mjs"), /oneLeftRefusal\(refused\) \?\? allowanceExhaustedLine\(refused\.limit, BRAND\.name\)/);
  assert.match(read("../portal-routes/run.mjs"), /\$\{productRow\(refused\.product\)\?\.name \?\? "That search"\} is unavailable\./);
});

test("an organisation with no plan applies no organisation-wide limit", () => {
  const o = organisation();
  const none = withOrganisationPlan(o.grants, { tenant: o.key, plan: null });
  for (let i = 0; i < 5; i++) o.order({ person: "ana@ridgeway.example", profileKey: "ridgeway-coffee", product: "knockout-search" });
  assert.equal(planRefusal({ queueDirs: [o.qdir], grants: none, clientRun: true, now: NOW, account: "ridgeway-coffee", person: "ana@ridgeway.example", product: "knockout-search" }), null);
});

// ── the runner's own claim ─────────────────────────────────────────────────────────────────────────
const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, "..", "runner.mjs");
const CLAUDE = join(HERE, "mock-claude.mjs");
chmodSync(CLAUDE, 0o755);
const queueFor = (root) => join(root, "workspace-intake-agent", "studio", "clearance-search", "queue");
const runToExit = (env) => new Promise((resolve) => {
  const c = spawn(process.execPath, [RUNNER], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  c.stdout.setEncoding("utf8");
  c.stdout.on("data", (d) => { log += d; });
  c.stderr.setEncoding("utf8");
  c.stderr.on("data", (d) => { log += d; });
  c.on("exit", (code) => resolve({ code, log }));
});

test("the runner's claim refuses a person's second Knockout search, admits a colleague's, and names the person in the ledger row", async () => {
  const root = mkdtempSync(join(tmpdir(), "clearotron-plan-claim-"));
  TEMP.push(root);
  mkdirSync(queueFor(root), { recursive: true });
  let { grants, key } = withOrganisation({ tenants: {} }, { name: "Ridgeway Trial" });
  grants = withOrganisationPlan(grants, { tenant: key, plan: TRIAL_PLAN });
  const grantsPath = join(root, "grants.json");
  writeFileSync(grantsPath, JSON.stringify(grants));
  const ledger = matterLedgerPath(queueFor(root));
  appendFileSync(ledger, JSON.stringify({ sig: "prior", msgId: "<prior@x>", id: "prior", ts: Date.now() - 1000, profileKey: "generic",
    organisation: key, clientPrincipal: true, person: "ana@ridgeway.example", product: "knockout-search" }) + "\n");
  const job = (ref, person) => ({ id: `plan-${ref}`, msgId: `<plan-${ref}@x>`, forwarder: "portal", forwarderEmail: person, forwarderDomain: "ridgeway.example",
    ref, product: "knockout-search", marks: [{ name: `LANTERN ${ref}` }], classes: [9], provider: "corsearch",
    profileKey: "generic", tenant: key, clientPrincipal: true });
  const env = { ...process.env, CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_WORK_DIR: root,
    CLEAROTRON_REPORTS_DIR: join(root, "pool"), CLEAROTRON_OUTBOX_DIR: join(root, "outbox"), CLEAROTRON_ACCESS_FILE: grantsPath,
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced",
    CLEAROTRON_QUEUE_SCAN_MS: "100", CORSEARCH_SESSION_KEY: "test-offline", PERPLEXITY_API_KEY: "placeholder-not-a-key",
    CLEAROTRON_SATPROBE_CODESIDE: "0", CLEAROTRON_BAND_TRUTH_GATE: "0", MOCK_FAIL_STAGE: "record_matter_frame", CLEAROTRON_DELIVERY: "handoff" };
  writeFileSync(join(queueFor(root), "job-a.json"), JSON.stringify(job("TMP9501", "ana@ridgeway.example")));
  const refused = await runToExit(env);
  assert.equal(refused.code, 0, refused.log);
  assert.match(refused.log, /daily allowance: ana@ridgeway\.example has used 1 of 1 Knockout search\(es\) today in Ridgeway Trial's plan/, refused.log.slice(-2000));
  assert.equal(readFileSync(join(queueFor(root), "job-a.failed.kind"), "utf8").trim(), "run-cap", "a used allowance is filed as the daily cap");
  writeFileSync(join(queueFor(root), "job-b.json"), JSON.stringify(job("TMP9502", "ben@ridgeway.example")));
  const admitted = await runToExit(env);
  assert.equal(admitted.code, 0, admitted.log);
  const rows = readFileSync(ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.filter((r) => r.id === "plan-TMP9501").length, 0, "a refused order was recorded against the day");
  const ben = rows.filter((r) => r.id === "plan-TMP9502");
  assert.equal(ben.length, 1, admitted.log.slice(-2000));
  assert.deepEqual({ person: ben[0].person, organisation: ben[0].organisation, product: ben[0].product }, { person: "ben@ridgeway.example", organisation: key, product: "knockout-search" });
});

test("a company's row now names its organisation, and the company's own daily cap and the Generic lane still count as before", async () => {
  const root = mkdtempSync(join(tmpdir(), "clearotron-plan-company-"));
  TEMP.push(root);
  mkdirSync(queueFor(root), { recursive: true });
  // An organisation with NO plan, holding one company capped at one search a day.
  const customers = join(root, "customers");
  cpSync(join(HERE, "..", "profiles"), customers, { recursive: true });
  const generic = JSON.parse(readFileSync(join(customers, "generic.json"), "utf8"));
  writeFileSync(join(customers, "ridgeway-coffee.json"), JSON.stringify({ ...generic, name: "Ridgeway Coffee", runCaps: { dailyRuns: 1 } }));
  let { grants, key } = withOrganisation({ tenants: {} }, { name: "Ridgeway Trial" });
  grants = withCompany(grants, { tenant: key, account: "ridgeway-coffee" });
  const grantsPath = join(root, "grants.json");
  writeFileSync(grantsPath, JSON.stringify(grants));
  const ledger = matterLedgerPath(queueFor(root));
  const job = (ref) => ({ id: `co-${ref}`, msgId: `<co-${ref}@x>`, forwarder: "portal", forwarderEmail: "ana@ridgeway.example", forwarderDomain: "ridgeway.example",
    ref, markName: `LANTERN ${ref}`, classes: [9], provider: "corsearch", profileKey: "ridgeway-coffee", clientPrincipal: true });
  const env = { ...process.env, CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_WORK_DIR: root,
    CLEAROTRON_REPORTS_DIR: join(root, "pool"), CLEAROTRON_OUTBOX_DIR: join(root, "outbox"), CLEAROTRON_ACCESS_FILE: grantsPath,
    CLEAROTRON_CUSTOMERS_DIR: customers,
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced",
    CLEAROTRON_QUEUE_SCAN_MS: "100", CORSEARCH_SESSION_KEY: "test-offline", PERPLEXITY_API_KEY: "placeholder-not-a-key",
    CLEAROTRON_SATPROBE_CODESIDE: "0", CLEAROTRON_BAND_TRUTH_GATE: "0", MOCK_FAIL_STAGE: "record_matter_frame", CLEAROTRON_DELIVERY: "handoff" };
  writeFileSync(join(queueFor(root), "job-1.json"), JSON.stringify(job("TMP9511")));
  const first = await runToExit(env);
  assert.equal(first.code, 0, first.log);
  const rows = () => readFileSync(ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const mine = rows().filter((r) => r.id === "co-TMP9511");
  assert.equal(mine.length, 1, first.log.slice(-2000));
  assert.deepEqual({ profileKey: mine[0].profileKey, organisation: mine[0].organisation, person: mine[0].person }, { profileKey: "ridgeway-coffee", organisation: key, person: "ana@ridgeway.example" });
  // That run ends at its first stage here, which frees its place, so a search of the day that did not fail is written
  // as the runner wrote this one. The company's own count sees it, and the organisation's Generic lane does not.
  appendFileSync(ledger, JSON.stringify({ ...mine[0], id: "co-prior", sig: "co-prior", msgId: "<co-prior@x>", failed: undefined, ts: Date.now() - 1000 }) + "\n");
  assert.equal(accountUsage({ queueDirs: [queueFor(root)], account: "ridgeway-coffee" }).today, 1);
  assert.equal(accountUsage({ queueDirs: [queueFor(root)], account: "generic", organisation: key }).today, 0, "a company's row counted in its organisation's Generic lane");
  writeFileSync(join(queueFor(root), "job-2.json"), JSON.stringify(job("TMP9512")));
  const second = await runToExit(env);
  assert.equal(second.code, 0, second.log);
  assert.match(second.log, /daily allowance/, `the company's second search of the day was admitted past its cap of 1\n${second.log.slice(-2000)}`);
  assert.equal(rows().filter((r) => r.id === "co-TMP9512").length, 0);
});

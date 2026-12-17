// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ORGANISATION THAT WAS ASSIGNED A REGISTER NEVER REACHES THE INSTALLATION'S.
//
// Three invented organisations on one installation whose own register is Clarivate:
//   Northwind Trial  assigned the free registers;
//   Larkspur Labs    assigned the free registers, and holding its own Signa key;
//   Firm Office      never assigned a register, so it uses the installation's.
// Each order is decided for its organisation, the decision is recorded with the run, and every reader of a register
// (the door, the driver's own calls, the register's tool server) reads that record. Larkspur's key reaches Larkspur's
// searches and nothing else; removing it returns Larkspur to the free registers, never to the installation's.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir, ensureDriverDir } from "../../shared/driver-dir.mjs";
import { organisationOfOrder, registerInForce } from "../../shared/organisation-register.mjs";
import { withOrganisation, withOrganisationRegister } from "../../shared/grants-edit.mjs";
import { assertGrantsShape } from "../../shared/scope.mjs";
import { decideOrderRegister } from "../order-register.mjs";
import { keyChanges, openOwnKey, organisationsWithOwnKey, ownKeyOf, registerEnvForRecord, removeOwnKey, saveOwnKey } from "../register-keys.mjs";
import { programEnvFor, readRunChoices, recordRunChoices, registerDoor, registerEnvFor, registerForRun, runRegisterAdapter, settleServerCredentials } from "../engine/run-choices.mjs";
import { engineEnv } from "../engine/engine-env.mjs";
import { buildGatherMcpConfig } from "../engine/mcp/gather-config.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const temp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); TEMP.push(d); return d; };

// An invented key: a value no real vendor issued, recognisable wherever it might leak. Joined at run time, so the
// tree's secret scan does not read an invented key as a real one.
const LARKSPUR_KEY = ["invented", "larkspur", "register", "key"].join("-");
const INSTALL = { CLARIVATE_API_KEY: "install-clarivate-key", SIGNA_API_KEY: "install-signa-key", EUIPO_CLIENT_ID: "install-euipo-id",
  EUIPO_CLIENT_SECRET: "install-euipo-secret", USPTO_LOCAL_DB: "/srv/us-index.db", PATH: "/usr/bin" };

function installation() {
  let g = { tenants: {} };
  for (const name of ["Northwind Trial", "Larkspur Labs", "Firm Office"]) g = withOrganisation(g, { name }).grants;
  g.tenants["northwind-trial"].accounts = ["northwind-goods"];
  g.tenants["larkspur-labs"].accounts = ["larkspur-brand"];
  g.tenants["firm-office"].accounts = ["firm-client"];
  g = withOrganisationRegister(g, { tenant: "northwind-trial", register: "free-tier" });
  g = withOrganisationRegister(g, { tenant: "larkspur-labs", register: "free-tier" });
  const keysDir = join(temp("clearotron-register-keys-"), "register-keys");
  saveOwnKey({ organisation: "larkspur-labs", register: "signa", key: LARKSPUR_KEY, by: "manager@larkspur.example" }, { dir: keysDir });
  return { grants: g, keysDir };
}
const decide = (inst, order) => decideOrderRegister(order, { grants: inst.grants, installRegister: "clarivate", keysDir: inst.keysDir });

function runWith(decided, keysDir) {
  const runDir = temp("clearotron-org-run-");
  ensureDriverDir(runDir);
  recordRunChoices(runDir, { engine: "anthropic-agent", register: decided.register, organisation: decided.organisation, key: decided.key });
  return runDir;
}

test("each organisation's order is decided on its own register, and only the never-assigned one on the installation's", () => {
  const inst = installation();
  assert.deepEqual(decide(inst, { account: "northwind-goods" }), { register: "free-tier", key: "free", organisation: "northwind-trial", assigned: "free-tier" });
  assert.deepEqual(decide(inst, { account: "larkspur-brand" }), { register: "signa", key: "organisation", organisation: "larkspur-labs", assigned: "free-tier" });
  assert.deepEqual(decide(inst, { account: "firm-client" }), { register: "clarivate", key: "install", organisation: "firm-office", assigned: null });
  // A Generic search follows the organisation it was filed under, whoever orders it.
  assert.equal(decide(inst, { account: "generic", tenant: "larkspur-labs" }).register, "signa");
  assert.equal(decide(inst, { account: "generic", tenant: "northwind-trial" }).register, "free-tier");
  // A company no organisation holds, and an installation with no grants file, are the installation's, as before.
  assert.equal(decide(inst, { account: "unfiled-company" }).key, "install");
  assert.equal(decideOrderRegister({ account: "anything" }, { grants: null, installRegister: "clarivate", keysDir: inst.keysDir }).register, "clarivate");
});

test("removing an organisation's key returns it to the register it was assigned, never to the installation's", () => {
  const inst = installation();
  const r = removeOwnKey({ organisation: "larkspur-labs", by: "manager@larkspur.example" }, { dir: inst.keysDir });
  assert.deepEqual(r, { action: "removed", register: "signa" });
  assert.deepEqual(decide(inst, { account: "larkspur-brand" }), { register: "free-tier", key: "free", organisation: "larkspur-labs", assigned: "free-tier" });
});

test("a paid register assigned with no key of the organisation's own is refused, never served on the installation's key", () => {
  const inst = installation();
  inst.grants = withOrganisationRegister(inst.grants, { tenant: "northwind-trial", register: "clarivate" });
  const d = decide(inst, { account: "northwind-goods" });
  assert.equal(d.register, null);
  assert.equal(d.refused, "assigned-without-key");
  // The rule itself, without the store: an assigned organisation reaches the installation's register in no case.
  for (const assigned of ["free-tier", "signa", "clarivate", "corsearch"]) {
    for (const ownKey of [null, { register: "signa" }, { register: "clarivate" }, { register: "corsearch" }]) {
      const g = { tenants: { o: { accounts: ["c"], register: assigned } } };
      const out = registerInForce({ grants: g, organisation: "o", ownKey, installRegister: "clarivate" });
      assert.notEqual(out.key, "install", `${assigned} with ${JSON.stringify(ownKey)} reached the installation's register`);
    }
  }
});

test("a misspelt register is refused when the grants file is read, never read as never assigned", () => {
  assert.throws(() => assertGrantsShape({ tenants: { o: { accounts: [], register: "clarivat" } } }, "grants.json"), /tenants\.o\.register is "clarivat"/);
  assert.throws(() => assertGrantsShape({ tenants: { o: { accounts: [], register: null } } }, "grants.json"), /register is null/);
  assert.equal(organisationOfOrder({ tenants: { o: { accounts: ["c"] } } }, { account: "C" }), "o");
});

test("the key is kept sealed, bound to its organisation and register, and its changes are recorded without it", () => {
  const inst = installation();
  const stored = readFileSync(join(inst.keysDir, "keys.json"), "utf8");
  assert.ok(!stored.includes(LARKSPUR_KEY), "the key is stored readable");
  assert.equal(statSync(join(inst.keysDir, "keys.json")).mode & 0o077, 0, "the store is readable by others");
  assert.equal(statSync(join(inst.keysDir, "secret")).mode & 0o077, 0, "the secret is readable by others");
  assert.equal(openOwnKey("larkspur-labs", "signa", { dir: inst.keysDir }), LARKSPUR_KEY);
  assert.equal(openOwnKey("larkspur-labs", "clarivate", { dir: inst.keysDir }), null, "a key opened for another register");
  // An entry copied under another organisation does not open.
  const s = JSON.parse(stored);
  s.organisations["northwind-trial"] = s.organisations["larkspur-labs"];
  writeFileSync(join(inst.keysDir, "keys.json"), JSON.stringify(s));
  assert.equal(openOwnKey("northwind-trial", "signa", { dir: inst.keysDir }), null, "a copied entry opened");
  const log = readFileSync(join(inst.keysDir, "changes.jsonl"), "utf8");
  assert.ok(!log.includes(LARKSPUR_KEY), "the change log carries the key");
  assert.deepEqual(keyChanges({ dir: inst.keysDir }).map((c) => [c.organisation, c.register, c.action, c.by]),
    [["larkspur-labs", "signa", "added", "manager@larkspur.example"]]);
  assert.deepEqual(ownKeyOf("larkspur-labs", { dir: inst.keysDir }).register, "signa");
  assert.deepEqual(organisationsWithOwnKey({ dir: inst.keysDir }).map((o) => [o.organisation, o.register]),
    [["larkspur-labs", "signa"], ["northwind-trial", "signa"]]);
});

test("a key store that exists and cannot be read refuses the decision rather than guessing", () => {
  const inst = installation();
  writeFileSync(join(inst.keysDir, "keys.json"), "{ not json");
  assert.throws(() => decide(inst, { account: "larkspur-brand" }), /does not parse/);
});

test("each run is recorded with its organisation and whose key, and reads back as recorded", () => {
  const inst = installation();
  const run = runWith(decide(inst, { account: "larkspur-brand" }), inst.keysDir);
  const rec = readRunChoices(run);
  assert.deepEqual({ register: rec.register, organisation: rec.organisation, key: rec.key }, { register: "signa", organisation: "larkspur-labs", key: "organisation" });
  assert.ok(!readFileSync(driverDir(run, "run-choices.json"), "utf8").includes(LARKSPUR_KEY));
  // An owner this driver does not know is unreadable, never read as the installation's.
  writeFileSync(driverDir(run, "run-choices.json"), JSON.stringify({ schema: 1, engine: "anthropic-agent", register: "signa", key: "firm" }));
  assert.equal(readRunChoices(run).state, "unreadable");
});

test("every register call for a run is made on that run's own settings", () => {
  const inst = installation();
  const runs = Object.fromEntries(["northwind-goods", "larkspur-brand", "firm-client"].map((a) => [a, readRunChoices(runWith(decide(inst, { account: a }), inst.keysDir))]));
  const envOf = (a) => registerEnvForRecord(runs[a], { env: INSTALL, dir: inst.keysDir }).env;
  // Larkspur: its own key, and no other register credential at all.
  assert.equal(envOf("larkspur-brand").SIGNA_API_KEY, LARKSPUR_KEY);
  for (const n of ["CLARIVATE_API_KEY", "EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET", "USPTO_LOCAL_DB"]) assert.equal(envOf("larkspur-brand")[n], undefined, n);
  // Northwind: the free registers' access, and no paid account.
  assert.equal(envOf("northwind-goods").EUIPO_CLIENT_ID, "install-euipo-id");
  for (const n of ["CLARIVATE_API_KEY", "SIGNA_API_KEY"]) assert.equal(envOf("northwind-goods")[n], undefined, n);
  // Firm Office: the installation's, unchanged.
  assert.equal(envOf("firm-client"), INSTALL);
  // Larkspur's key is in no other run's settings.
  for (const a of ["northwind-goods", "firm-client"]) assert.ok(!JSON.stringify(envOf(a)).includes(LARKSPUR_KEY), a);
});

// The store at its default place for this account, as the door, the driver's calls and the tool server read it.
function homeInstallation() {
  const home = temp("clearotron-org-home-");
  const keysDir = join(home, ".config", "clearotron", "register-keys");
  const inst = installation();
  saveOwnKey({ organisation: "larkspur-labs", register: "signa", key: LARKSPUR_KEY, by: "manager@larkspur.example" }, { dir: keysDir });
  return { ...inst, keysDir, home };
}
function asHome(home, fn) {
  const saved = process.env.HOME;
  process.env.HOME = home;
  try { return fn(); } finally { process.env.HOME = saved; }
}

test("the register door checks an organisation's register on its own key, and the same register on the installation's key does not pass it", () => {
  const inst = homeInstallation();
  asHome(inst.home, () => {
    const rec = readRunChoices(runWith(decide(inst, { account: "larkspur-brand" }), inst.keysDir));
    // The installation is on Signa too, with the firm's own key: a comparison by register name would let it through.
    const door = registerDoor(rec, { machineRegister: "signa", env: INSTALL });
    assert.equal(door.parks, false, "an organisation's run would wait for the machine");
    assert.equal(door.organisation, true);
    assert.equal(door.env.SIGNA_API_KEY, LARKSPUR_KEY);
    assert.equal(door.env.CLEAROTRON_DATABASE, "signa");
    removeOwnKey({ organisation: "larkspur-labs", by: "manager@larkspur.example" }, { dir: inst.keysDir });
    assert.equal(registerEnvFor(rec, INSTALL).SIGNA_API_KEY, undefined, "the door was handed the installation's key");
  });
});

test("the driver's own register calls for an organisation's run never fall back to the installation's key", async () => {
  const inst = homeInstallation();
  const saved = process.env.HOME, savedKey = process.env.SIGNA_API_KEY;
  process.env.HOME = inst.home;
  process.env.SIGNA_API_KEY = "install-signa-key";
  try {
    const larkspur = runWith(decide(inst, { account: "larkspur-brand" }), inst.keysDir);
    const firm = runWith(decide(inst, { account: "firm-client" }), inst.keysDir);
    const { PROVIDERS } = await import("../driver.config.mjs");
    assert.equal(runRegisterAdapter({ run: { runDir: firm }, register: "clarivate" }), PROVIDERS.clarivate, "an installation's run was given other settings");
    // The key removed while the run is in flight: the next call finds none, and refuses before any request is sent,
    // though the installation holds a key for the same register.
    removeOwnKey({ organisation: "larkspur-labs", by: "manager@larkspur.example" }, { dir: inst.keysDir });
    const r = await runRegisterAdapter({ run: { runDir: larkspur }, register: "signa" }).recordFetch("uri", { agentId: "a", sessionKey: "s" });
    assert.deepEqual(r, { ok: false, cause: "SIGNA_API_KEY absent from driver env" });
  } finally {
    process.env.HOME = saved;
    if (savedKey === undefined) delete process.env.SIGNA_API_KEY; else process.env.SIGNA_API_KEY = savedKey;
  }
});

test("the register's tool server settles its own key from the run's record before it reads a setting", () => {
  const inst = homeInstallation();
  const { keysDir, home } = inst;
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    const larkspur = runWith(decide(inst, { account: "larkspur-brand" }), keysDir);
    const northwind = runWith(decide(inst, { account: "northwind-goods" }), keysDir);
    const firm = runWith(decide(inst, { account: "firm-client" }), keysDir);
    const l = { ...INSTALL, CLEAROTRON_BAND_RUN_DIR: larkspur };
    assert.equal(settleServerCredentials(l).settled, "organisation");
    assert.equal(l.SIGNA_API_KEY, LARKSPUR_KEY);
    assert.equal(l.CLARIVATE_API_KEY, undefined);
    const n = { ...INSTALL, CLEAROTRON_BAND_RUN_DIR: northwind };
    settleServerCredentials(n);
    assert.equal(n.SIGNA_API_KEY, undefined);
    assert.equal(n.CLARIVATE_API_KEY, undefined);
    assert.equal(n.EUIPO_CLIENT_ID, "install-euipo-id");
    const f = { ...INSTALL, CLEAROTRON_BAND_RUN_DIR: firm };
    settleServerCredentials(f);
    assert.deepEqual(f, { ...INSTALL, CLEAROTRON_BAND_RUN_DIR: firm });
    // Removed mid-run: the next server Larkspur's run starts has no key at all, and never the installation's.
    removeOwnKey({ organisation: "larkspur-labs", by: "manager@larkspur.example" }, { dir: keysDir });
    const after = { ...INSTALL, CLEAROTRON_BAND_RUN_DIR: larkspur };
    settleServerCredentials(after);
    assert.equal(after.SIGNA_API_KEY, undefined, "the run fell back to the installation's key");
  } finally { process.env.HOME = saved; }
});

test("an organisation's key never reaches the AI program's environment or a tool server's configuration", () => {
  const inst = homeInstallation();
  const { keysDir, home } = inst;
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    const run = runWith(decide(inst, { account: "larkspur-brand" }), keysDir);
    for (const engine of ["anthropic-agent", "openai-agent"]) assert.ok(!JSON.stringify(engineEnv(process.env, { engine })).includes(LARKSPUR_KEY), engine);
    const cfg = buildGatherMcpConfig(["register"], { sessionKey: "s", agent: "a", runDir: run, register: "signa" });
    assert.ok(cfg?.mcpServers?.register, "no register server was configured");
    assert.ok(!JSON.stringify(cfg).includes(LARKSPUR_KEY), "the key is in the tool server's configuration");
    const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => join(d.parentPath ?? d.path, d.name));
    for (const f of files(run)) assert.ok(!readFileSync(f, "utf8").includes(LARKSPUR_KEY), `the key is in the run's folder: ${f}`);
  } finally { process.env.HOME = saved; }
});

test("an organisation's run starts its AI program without the installation's paid register keys, and is labelled with its own register", async () => {
  const inst = homeInstallation();
  await asHome(inst.home, async () => {
    const larkspur = runWith(decide(inst, { account: "larkspur-brand" }), inst.keysDir);
    const northwind = runWith(decide(inst, { account: "northwind-goods" }), inst.keysDir);
    const firm = runWith(decide(inst, { account: "firm-client" }), inst.keysDir);
    for (const run of [larkspur, northwind]) {
      const env = programEnvFor(run, INSTALL);
      for (const n of ["CLARIVATE_API_KEY", "SIGNA_API_KEY"]) assert.equal(env[n], undefined, `${n} reached the program`);
      assert.ok(!JSON.stringify(env).includes(LARKSPUR_KEY), "the organisation's key reached the program");
      assert.equal(env.EUIPO_CLIENT_ID, "install-euipo-id", "the free registers' access was taken away");
      for (const engine of ["anthropic-agent", "openai-agent"]) assert.equal(engineEnv(env, { engine }).CLARIVATE_API_KEY, undefined, engine);
    }
    assert.equal(programEnvFor(firm, INSTALL), INSTALL, "the installation's own run was changed");
    // The Source label on a card names the run's register, read from its record.
    const { PROVIDERS } = await import("../driver.config.mjs");
    assert.equal(PROVIDERS[registerForRun(larkspur)].label, "Signa");
    assert.equal(registerForRun(firm), "clarivate");
  });
});

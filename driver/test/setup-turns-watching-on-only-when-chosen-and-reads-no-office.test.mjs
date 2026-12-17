// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — setup's watching plan over invented settings; no office is read and nothing is written
//
// SETUP TURNS WATCHING ON ONLY WHEN SOMEONE CHOOSES IT, WRITES ONLY NAMES THE WORKER READS, AND READS NO OFFICE.
//
// An upgrade is offered Clearances only and that answer writes nothing. Watching only skips the clearance steps. An
// office can be switched off even where its key is there for clearances, and the worker then reads nothing there. A
// source with every setting is Untested, never Connected, because setup proves nothing by spending; one with a setting
// missing is Not set up and the plan names what it needs. Every setting value here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SERVICE_CHOICES, SERVICES_QUESTION, servicesOffered, watchSetupPlan, watchingSummary, US_KEY_STEP, NO_OFFICE_LINE } from "../watch/setup.mjs";
import { OFFICE_SETTINGS, settingsFromEnv } from "../watch/schedule.mjs";
import { watchSourceFor } from "../watch/sources.mjs";
import { readFiling } from "../watch/office-read.mjs";
import { installationWatchSettings } from "../watch/settings.mjs";

const EU_KEYS = { EUIPO_CLIENT_ID: "invented-client", EUIPO_CLIENT_SECRET: "invented-secret", EUIPO_ENVIRONMENT: "production" };
const realFetch = globalThis.fetch;
const asked = [];
globalThis.fetch = async (...a) => { asked.push(a[0]); throw new Error("setup must read no office"); };
after(() => { globalThis.fetch = realFetch; assert.deepEqual(asked, [], "no office was asked anything"); });

test("the first question is the board's, and an upgrade is offered Clearances only, which writes nothing", () => {
  assert.equal(SERVICES_QUESTION, "What do you want to set up?");
  assert.deepEqual(SERVICE_CHOICES.map((c) => [c.label, c.detail]), [
    ["Clearances and watching", "Run searches and follow filings."],
    ["Clearances only", "You can add watching later."],
    ["Watching only", "Start with a US or EU office connection."],
  ]);
  const upgrade = { ...EU_KEYS, CLEAROTRON_AI: "anthropic-agent" };
  assert.equal(servicesOffered(upgrade), "clearances-only");
  assert.deepEqual(watchSetupPlan({ service: "clearances-only", env: upgrade }), { set: {}, clearanceSteps: true, sources: [] });
  assert.equal(servicesOffered({ CLEAROTRON_WATCHING: "on" }), "clearances-and-watching");
  assert.deepEqual(watchSetupPlan({ service: "clearances-only", env: { CLEAROTRON_WATCHING: "on" } }).set, { CLEAROTRON_WATCHING: "off" },
    "removing watching turns it off and touches nothing else");
});

test("watching only skips the clearance steps; a source with its settings is Untested, and one without names what it needs", () => {
  const withKeys = watchSetupPlan({ service: "watching-only", env: EU_KEYS });
  assert.equal(withKeys.clearanceSteps, false);
  assert.deepEqual(withKeys.set, { CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_US_SOURCE: "uspto-tsdr", CLEAROTRON_WATCH_EU_SOURCE: "euipo" });
  assert.deepEqual(withKeys.sources.map((s) => [s.office, s.state, s.needs]), [["US", "not-set-up", ["CLEAROTRON_WATCH_TSDR_KEY"]], ["EU", "untested", []]]);
  // The US source's own TSDR key makes it Untested, and nothing more is asked for it.
  const usKey = watchSetupPlan({ service: "watching-only", env: { ...EU_KEYS, CLEAROTRON_WATCH_TSDR_KEY: "invented-tsdr-key" } });
  assert.deepEqual(usKey.sources.find((s) => s.office === "US"), { office: "US", source: "uspto-tsdr", label: "USPTO", checks: "hourly", state: "untested", needs: [] });
  const without = watchSetupPlan({ service: "clearances-and-watching", env: {} });
  assert.equal(without.clearanceSteps, true);
  assert.deepEqual(without.sources.find((s) => s.office === "EU").needs, ["EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"]);
  const sandbox = watchSetupPlan({ service: "watching-only", env: { ...EU_KEYS, EUIPO_ENVIRONMENT: "sandbox" } });
  assert.equal(sandbox.sources.find((s) => s.office === "EU").state, "not-set-up", "the EU source reads production alone");
});

test("an office switched off is read by nothing, even with its key there for clearances", async () => {
  const plan = watchSetupPlan({ service: "clearances-and-watching", offices: { EU: "off" }, env: EU_KEYS });
  assert.equal(plan.set.CLEAROTRON_WATCH_EU_SOURCE, "off");
  assert.deepEqual(plan.sources.find((s) => s.office === "EU"), { office: "EU", source: null, state: "off", needs: [] });
  const source = watchSourceFor("EU", { settings: settingsFromEnv({ ...EU_KEYS, ...plan.set }) });
  const read = await readFiling({ office: "EU", number: "99999952" }, { source: { ...source, available: true } });
  assert.deepEqual([read.ok, read.kind, read.reason], [false, "unavailable-source", "off"], "even a proved source is not asked");
  assert.deepEqual(watchSetupPlan({ service: "watching-only", offices: { US: "off", EU: "off" }, env: EU_KEYS }), { refused: "no-office" });
  assert.equal(watchSetupPlan({ service: "watching-only", offices: { EU: "another-register" } }).refused, "unknown-source");
});

test("every name setup writes is one the worker reads and the configuration reference documents", () => {
  const plan = watchSetupPlan({ service: "watching-only", offices: { US: "off" }, env: EU_KEYS });
  const read = settingsFromEnv(plan.set);
  for (const [office, name] of Object.entries(OFFICE_SETTINGS)) assert.equal(read.offices[office], plan.set[name], `${name} is read back`);
  const reference = readFileSync(new URL("../../docs/architecture/04-configuration-reference.md", import.meta.url), "utf8");
  for (const name of Object.keys(plan.set)) assert.match(reference, new RegExp(`^\\| \`${name}\` \\|`, "m"), `${name} has its row`);
});

test("Installation settings shows an office switched off as Off, not as a source that is missing a key", () => {
  const root = mkdtempSync(join(tmpdir(), "watch-setup-settings-"));
  try {
    const settings = settingsFromEnv({ ...EU_KEYS, CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_EU_SOURCE: "off" });
    const view = installationWatchSettings(root, { sourceFor: (office) => watchSourceFor(office, { settings }) });
    assert.deepEqual(view.sources.map((x) => [x.office, x.off, x.label, x.state]), [["US", false, "USPTO", "not-set-up"], ["EU", true, null, "not-set-up"]]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("setup loads nothing that reads an office: its plan imports the catalogue alone, and the catalogue imports nothing", () => {
  // Terminal setup loads the plan before it has checked Node or written a setting. A source's reader pulls in the
  // local US index's database module, which an older Node lacks and a current one warns about, and a module that reads
  // the company store fixes its folder when it loads, before setup has asked where that folder is.
  const imports = (file) => [...readFileSync(new URL(`../watch/${file}`, import.meta.url), "utf8").matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports("setup.mjs"), ["./source-catalogue.mjs"]);
  assert.deepEqual(imports("source-catalogue.mjs"), []);
});

test("the setup program writes every name the plan can hold, each by name, and the plan holds no other", () => {
  const can = new Set(["CLEAROTRON_WATCHING", ...Object.values(OFFICE_SETTINGS)]);
  for (const env of [{}, { CLEAROTRON_WATCHING: "on" }, EU_KEYS])
    for (const service of SERVICE_CHOICES.map((c) => c.id))
      for (const k of Object.keys(watchSetupPlan({ service, env }).set ?? {})) assert.ok(can.has(k), `${service} writes ${k}, which setup does not`);
  const wizard = readFileSync(new URL("../../bin/onboard.mjs", import.meta.url), "utf8");
  for (const k of can) assert.match(wizard, new RegExp(`candidate\\.${k} = watchWrites\\.${k};`), `setup does not write ${k}`);
});

test("setup's closing row for watching shows each office's source as the table does, or the approved sentence when off", () => {
  assert.equal(watchingSummary({ CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_EU_SOURCE: "off" }), "US watches USPTO · Hourly · EU watches Off");
  assert.equal(watchingSummary({ CLEAROTRON_WATCHING: "on" }), "US watches USPTO · Hourly · EU watches EUIPO · Hourly");
  assert.equal(watchingSummary({ CLEAROTRON_WATCHING: "off", CLEAROTRON_WATCH_US_SOURCE: "uspto-tsdr" }), "");
  assert.equal(watchingSummary({}), "");
  assert.equal(US_KEY_STEP, "Use a TSDR key for US status checks.");
  assert.equal(NO_OFFICE_LINE, "Choose at least one office to watch.");
});

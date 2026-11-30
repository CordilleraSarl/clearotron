// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A UNIT'S DROP-IN IS PART OF THE UNIT, FOR EVERY READER AND FOR START'S WRITE.
//
// `systemctl --user edit clearotron-worker` writes the operator's own lines to a drop-in, and it is the one place they
// survive, because `start --background` rewrites the unit file from its template. The units' reader took the unit
// file alone: doctor reported a key the services held in a drop-in as not set, and `start --background` added the
// key from its own configuration to the units' settings file, which systemd applies over every `Environment=` line,
// so the operator's value was replaced and nothing was said (reproduced offline, 2026-11-30; the order checked
// against a user systemd manager the same day). Every value here is a placeholder.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unitEnvironment, environmentFilesOf, dropInSettings } from "../unit-environment.mjs";
import { readDropIns } from "../unit-drop-ins.mjs";
import { parseEnvFile } from "../../shared/env-file-merge.mjs";
import { handRunEnv } from "./drive-env.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { BACKGROUND_UNITS, unitsFileAfterStart, keptSettingsNotice } = await import("../../bin/start.mjs");
const WORKER = "clearotron-worker.service";
const KEY = "placeholder-operator-not-a-key";
const OTHER = "placeholder-config-not-a-key";
const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const temp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); TEMP.push(d); return d; };
const UNIT = "[Service]\nEnvironmentFile=%h/.env\nEnvironment=A=from-unit B=from-unit\n";

test("a drop-in's lines apply after the unit's, and the settings file still wins over both", () => {
  const files = { "/srv/example/.env": "C=from-file\n" };
  const r = unitEnvironment({ home: "/srv/example", readEnvFile: (p) => files[p] ?? null,
    units: [{ name: WORKER, text: UNIT, dropIns: [
      { path: "/x/10-a.conf", text: "[Service]\nEnvironment = A=from-drop-in C=from-drop-in\n" },
      { path: "/x/20-b.conf", text: "[Service]\nEnvironment=D=from-drop-in\n" }] }] });
  assert.equal(r.known, true, r.why);
  assert.equal(r.env.A, "from-drop-in", "a drop-in's Environment= did not override the unit's");
  assert.equal(r.env.B, "from-unit");
  assert.equal(r.env.C, "from-file", "the settings file must win over a drop-in's Environment=, as systemd applies them");
  assert.equal(r.env.D, "from-drop-in");
});

test("a drop-in that cannot be read, or empties a list, leaves the environment unknown rather than reporting absences", () => {
  const read = () => "";
  const unread = unitEnvironment({ home: "/srv/example", readEnvFile: read,
    units: [{ name: WORKER, text: UNIT, dropIns: [{ path: "/x/override.conf", text: null }] }] });
  assert.equal(unread.known, false);
  assert.match(unread.why, /\/x\/override\.conf \(a drop-in that could not be read\)/);
  for (const reset of ["Environment=", "EnvironmentFile="]) {
    const r = unitEnvironment({ home: "/srv/example", readEnvFile: read,
      units: [{ name: WORKER, text: UNIT, dropIns: [{ path: "/x/override.conf", text: `[Service]\n${reset}\n` }] }] });
    assert.equal(r.known, false, `${reset} read as an ordinary line`);
    assert.equal(environmentFilesOf(UNIT, "/srv/example", [{ path: "/x/o.conf", text: `[Service]\n${reset}\n` }]), null);
  }
  assert.equal(environmentFilesOf(UNIT, "/srv/example", [{ path: "/x/o.conf", text: null }]), null);
});

test("a drop-in's settings file is one the unit reads", () => {
  assert.deepEqual(environmentFilesOf(UNIT, "/srv/example", [{ path: "/x/o.conf", text: "[Service]\nEnvironmentFile=-/srv/example/more.env\n" }]),
    ["/srv/example/.env", "/srv/example/more.env"]);
  assert.deepEqual(environmentFilesOf(UNIT, "/srv/example"), ["/srv/example/.env"]);
});

test("the settings a worker's drop-ins give it are named with the drop-in that sets each last", () => {
  const held = dropInSettings([
    { path: "/x/10-a.conf", text: `[Service]\nEnvironment=PERPLEXITY_API_KEY=${OTHER} E=1\n` },
    { path: "/x/20-b.conf", text: `[Service]\nEnvironment=PERPLEXITY_API_KEY=${KEY}\n` },
    { path: "/x/30-c.conf", text: null }], "/srv/example");
  assert.deepEqual(held, { PERPLEXITY_API_KEY: { value: KEY, where: "/x/20-b.conf" }, E: { value: "1", where: "/x/10-a.conf" } });
});

/** A temporary install with the shipped units, the units' settings file, and the worker's drop-in. */
function install(unitsFile, dropIn) {
  const home = temp("drop-in-");
  const unitDir = join(home, ".config", "systemd", "user");
  mkdirSync(unitDir, { recursive: true });
  for (const u of BACKGROUND_UNITS) writeFileSync(join(unitDir, u), readFileSync(join(ROOT, "driver", "systemd", u), "utf8"));
  const where = join(unitDir, `${WORKER}.d`, "override.conf");
  if (dropIn != null) { mkdirSync(dirname(where), { recursive: true }); writeFileSync(where, dropIn); }
  writeFileSync(join(home, ".env"), unitsFile, { mode: 0o600 });
  return { home, where };
}

test("start adds no line over a setting the worker's drop-in holds, keeps the drop-in's value, and names the drop-in", () => {
  const base = "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_AI_BILLING=api-key\nANTHROPIC_API_KEY=placeholder-engine-not-a-key\nCLEAROTRON_WEB_RESEARCH=perplexity\n";
  const i = install(base, `[Service]\nEnvironment=PERPLEXITY_API_KEY=${KEY}\n`);
  const held = dropInSettings(readDropIns(WORKER, { home: i.home }), i.home);
  assert.deepEqual(held.PERPLEXITY_API_KEY, { value: KEY, where: i.where });
  const config = { ...parseEnvFile(base), PERPLEXITY_API_KEY: OTHER };
  const before = unitsFileAfterStart(base, config, { config });
  assert.equal(parseEnvFile(before.merged.text).PERPLEXITY_API_KEY, OTHER, "premise: without the drop-in read, start adds the line");
  const r = unitsFileAfterStart(base, config, { config, held });
  assert.ok(!/^PERPLEXITY_API_KEY=/m.test(r.merged.text), "start added a line that overrides the operator's drop-in");
  assert.equal(r.reads.PERPLEXITY_API_KEY, KEY);
  assert.ok(r.differ.includes("PERPLEXITY_API_KEY"));
  assert.deepEqual(r.elsewhere, { PERPLEXITY_API_KEY: i.where });
  const agree = unitsFileAfterStart(base, { ...config, PERPLEXITY_API_KEY: KEY }, { config: { ...config, PERPLEXITY_API_KEY: KEY }, held });
  assert.ok(!agree.differ.includes("PERPLEXITY_API_KEY"), "start flags a setting the drop-in already agrees on");
  const withLine = unitsFileAfterStart(`${base}PERPLEXITY_API_KEY=${OTHER}\n`, config, { config, held });
  assert.equal(withLine.reads.PERPLEXITY_API_KEY, OTHER, "a line the file already holds is still the one the units read");
  assert.deepEqual(withLine.elsewhere, {});
  assert.deepEqual(keptSettingsNotice(["PERPLEXITY_API_KEY"], { homeEnv: i.where }).slice(0, 2), [
    `  ⚠ ${i.where} and this command's configuration differ on this setting, and the units use what the file says:`,
    "      PERPLEXITY_API_KEY"]);
  const src = readFileSync(join(ROOT, "bin", "start.mjs"), "utf8");
  assert.match(src, /dropInSettings\(readDropIns\("clearotron-worker\.service", \{ home: homedir\(\) \}\), homedir\(\)\)/, "start no longer reads the worker's drop-ins");
  assert.match(src, /unitsFileAfterStart\(homeText, union, \{ config: process\.env, tables: RUN_TABLES, held \}\)/);
  assert.match(src, /keptSettingsNotice\(names, \{ homeEnv: where \}\)\.slice\(0, 2\)/, "start no longer names the drop-in");
});

/** The exact interpreter running this suite, and nothing that happens to sit beside it. */
const NODE_BIN = (() => { const d = temp("drop-in-node-"); symlinkSync(process.execPath, join(d, "node")); return d; })();
const doctor = (home) => {
  try {
    return execFileSync(process.execPath, [join(ROOT, "bin", "onboard.mjs"), "--check"], { encoding: "utf8", stdio: "pipe", timeout: 120_000,
      env: handRunEnv({ HOME: home, USERPROFILE: home, PATH: [NODE_BIN, "/usr/bin", "/bin"].join(":"), CLEAROTRON_DOCTOR_ASSUME_PINNED: "1" }, {}) });
  } catch (e) { return `${e.stdout ?? ""}${e.stderr ?? ""}`; }
};

test("doctor reads a key the worker's drop-in holds as present, and the same install without it as not set", () => {
  const base = "CLEAROTRON_WEB_RESEARCH=perplexity\n";
  const held = doctor(install(base, `[Service]\nEnvironment=PERPLEXITY_API_KEY=${KEY}\n`).home);
  assert.match(held, /PERPLEXITY_API_KEY present \(/, `doctor did not read the drop-in's key:\n${held.slice(0, 2500)}`);
  assert.ok(!held.includes(KEY), "doctor printed the value");
  const none = doctor(install(base, null).home);
  assert.match(none, /PERPLEXITY_API_KEY is not set/, `control: without the drop-in the key is not set:\n${none.slice(0, 2500)}`);
});

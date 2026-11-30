// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A PERPLEXITY KEY GIVEN IN SETUP REACHES THE WORKER, OR SETUP SAYS IT DID NOT (bin/onboard.mjs `carryResearchKey`).
//
// Setup writes the command line's settings file. A worker its units start takes its key from its units, so a key given
// in setup while switching to Perplexity left the worker with no key, which refuses every search, or with an older key,
// whose account it went on using (reproduced offline on the release head, 2026-11-30). The key now goes to the key line
// of the file the units read; and where the operator set the key in the unit itself, setup leaves it and says so.
//
// Each case reads the worker's key as its units will load it after a restart: the shipped worker unit, with its files
// applied over its own `Environment=` lines, as systemd applies them. A key the operator set in a drop-in, where
// `systemctl --user edit` puts it, is the operator's as much as one in the unit. Every value here is a placeholder.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { carryResearchKey, KEY_KEPT_ELSEWHERE } from "../../bin/onboard.mjs";
import { unitDropIns, readDropIns } from "../unit-drop-ins.mjs";
import { dropInSettings } from "../unit-environment.mjs";
import { unitEnvironment } from "../unit-environment.mjs";
import { parseEnvFile } from "../../shared/env-file-merge.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { BACKGROUND_UNITS, keptSettingsNotice } = await import("../../bin/start.mjs");
const WORKER = "clearotron-worker.service";
const NEW = "placeholder-new-not-a-key";
const OLD = "placeholder-old-not-a-key";
const OPERATOR = "placeholder-operator-not-a-key";
const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });

/** A temporary install with the shipped units, each reading `%h/.env`, and setup's own file already written. */
function install(unitsFile, { operatorKey = null, dropInText = null } = {}) {
  const home = mkdtempSync(join(tmpdir(), "research-key-"));
  TEMP.push(home);
  const unitDir = join(home, ".config", "systemd", "user");
  mkdirSync(unitDir, { recursive: true });
  for (const u of BACKGROUND_UNITS) writeFileSync(join(unitDir, u), readFileSync(join(ROOT, "driver", "systemd", u), "utf8"));
  if (operatorKey) {
    const p = join(unitDir, WORKER);
    writeFileSync(p, readFileSync(p, "utf8").replace(/^EnvironmentFile=.*$/m, (l) => `${l}\nEnvironment=PERPLEXITY_API_KEY=${operatorKey}`));
  }
  const dropIn = join(unitDir, `${WORKER}.d`, "override.conf");
  if (dropInText !== null) { mkdirSync(dirname(dropIn), { recursive: true }); writeFileSync(dropIn, dropInText); }
  if (unitsFile !== null) writeFileSync(join(home, ".env"), unitsFile, { mode: 0o600 });
  const cliFile = join(home, ".config", "clearotron", ".env");
  mkdirSync(dirname(cliFile), { recursive: true });
  writeFileSync(cliFile, `CLEAROTRON_WEB_RESEARCH=perplexity\nPERPLEXITY_API_KEY=${NEW}\n`, { mode: 0o600 });
  return { home, cliFile, unitsPath: join(home, ".env"), unitPath: join(unitDir, WORKER), dropIn };
}

/** The worker's key after a restart: its unit, with the files it reads applied over its own lines. */
function workerKey(i) {
  const read = (f) => { try { return readFileSync(f, "utf8"); } catch { return null; } };
  const r = unitEnvironment({ units: [{ name: WORKER, text: read(i.unitPath) }], readEnvFile: read, home: i.home });
  assert.equal(r.known, true, r.why);
  return r.env.PERPLEXITY_API_KEY ?? null;
}
// The units' files are named as systemd expands `%h/.env`, with a forward slash. A unit never runs on Windows, where that
// spelling and the test's own differ only in the separator, so the paths are compared as the file system reads them.
const files = (r) => r.files.map((f) => ({ ...f, file: normalize(f.file) }));
const withoutKey = (text) => { const e = parseEnvFile(text); delete e.PERPLEXITY_API_KEY; return e; };

test("a worker that had no key takes the one given, and nothing else in its file changes", () => {
  const before = "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_WEB_RESEARCH=perplexity\n";
  const i = install(before);
  assert.equal(workerKey(i), null, "premise: the worker had no key");
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.deepEqual(files(r), [{ file: i.unitsPath, ok: true }]);
  assert.equal(r.differs, false);
  assert.equal(workerKey(i), NEW, "after a restart the worker still has no key");
  const after = readFileSync(i.unitsPath, "utf8");
  assert.deepEqual(withoutKey(after), withoutKey(before), "another line of the worker's file changed");
  assert.ok(after.startsWith(before), "the file's existing lines were rewritten");
});

test("a worker that had another key takes the one given, in place, and keeps no copy of the old", () => {
  const before = `CLEAROTRON_AI=anthropic-agent\nPERPLEXITY_API_KEY=${OLD}\nCLEAROTRON_WEB_RESEARCH=perplexity\n`;
  const i = install(before);
  assert.equal(workerKey(i), OLD, "premise: the worker used another key");
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.deepEqual(files(r), [{ file: i.unitsPath, ok: true }]);
  assert.equal(r.differs, false);
  assert.equal(workerKey(i), NEW, "after a restart the worker still uses the other account's key");
  const after = readFileSync(i.unitsPath, "utf8");
  assert.equal(after.split("\n").length, before.split("\n").length, "the key line was not replaced where it stood");
  assert.equal(after.split("\n")[1], `PERPLEXITY_API_KEY=${NEW}`);
  assert.ok(!after.includes(OLD));
  assert.deepEqual(withoutKey(after), withoutKey(before));
});

test("a key the operator set in the unit itself is not overwritten, and setup reports the two as differing", () => {
  const before = "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_WEB_RESEARCH=perplexity\n";
  const i = install(before, { operatorKey: OPERATOR });
  const unitBefore = readFileSync(i.unitPath, "utf8");
  assert.equal(workerKey(i), OPERATOR, "premise: the operator's key is the worker's");
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.deepEqual(r.files, [], "setup wrote a line that would override the operator's key");
  assert.equal(r.differs, true, "the change was reported ready while the worker keeps another key");
  assert.equal(r.where, i.unitPath);
  assert.equal(readFileSync(i.unitsPath, "utf8"), before);
  assert.equal(readFileSync(i.unitPath, "utf8"), unitBefore);
  assert.equal(workerKey(i), OPERATOR);
});

test("a key line in the file the units read is the worker's key, so it takes the one given over the unit's own", () => {
  const i = install(`PERPLEXITY_API_KEY=${OLD}\n`, { operatorKey: OPERATOR });
  assert.equal(workerKey(i), OLD, "premise: the file's line wins over the unit's, as systemd applies them");
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.equal(r.differs, false);
  assert.equal(workerKey(i), NEW);
});

test("nothing is written when no key was given, the worker already has it, or no units run it", () => {
  const same = install(`PERPLEXITY_API_KEY=${NEW}\n`);
  const text = readFileSync(same.unitsPath, "utf8");
  assert.deepEqual(carryResearchKey(NEW, { home: same.home, written: same.cliFile }), { files: [], units: same.unitPath, differs: false, where: same.unitPath });
  assert.equal(readFileSync(same.unitsPath, "utf8"), text);
  assert.deepEqual(carryResearchKey("", { home: same.home, written: same.cliFile }).files, []);
  const hand = mkdtempSync(join(tmpdir(), "research-key-hand-"));
  TEMP.push(hand);
  assert.deepEqual(carryResearchKey(NEW, { home: hand }), { files: [], units: join(hand, ".config", "systemd", "user", WORKER), differs: false });
});

test("a key the operator set in a drop-in, as `systemctl --user edit` writes one, is not overridden", () => {
  const before = "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_WEB_RESEARCH=perplexity\n";
  const i = install(before, { dropInText: `[Service]\nEnvironment = PERPLEXITY_API_KEY=${OPERATOR}\n` });
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.deepEqual(r.files, [], "setup added a line to the units' file, which systemd applies over the drop-in's key");
  assert.equal(r.differs, true, "the change was reported ready while the worker keeps the drop-in's key");
  assert.equal(r.where, i.dropIn, "setup did not name the drop-in that holds the key");
  assert.equal(readFileSync(i.unitsPath, "utf8"), before);
});

test("after the carry leaves a drop-in's key in place, the next background start leaves it in place too, and names the drop-in", async () => {
  const { unitsFileAfterStart } = await import("../../bin/start.mjs");
  const { runTables } = await import("../order-tables.mjs");
  const tables = await runTables();
  const base = "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_AI_BILLING=api-key\nANTHROPIC_API_KEY=placeholder-engine-not-a-key\nCLEAROTRON_WEB_RESEARCH=perplexity\n";
  const i = install(base, { dropInText: `[Service]\nEnvironment=PERPLEXITY_API_KEY=${OPERATOR}\n` });
  carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  const config = { ...parseEnvFile(base), ...parseEnvFile(readFileSync(i.cliFile, "utf8")) };
  const held = dropInSettings(readDropIns(WORKER, { home: i.home }), i.home);
  const r = unitsFileAfterStart(readFileSync(i.unitsPath, "utf8"), config, { config, tables, held });
  assert.equal(r.reads.PERPLEXITY_API_KEY, OPERATOR, "the next start overrode the operator's drop-in key");
  assert.ok(!/^PERPLEXITY_API_KEY=/m.test(r.merged.text));
  assert.deepEqual(r.elsewhere, { PERPLEXITY_API_KEY: i.dropIn }, "start does not name the drop-in that holds the key");
});

test("a drop-in that names a settings file of its own leaves the worker's key unknown, so nothing is written", () => {
  const i = install("CLEAROTRON_WEB_RESEARCH=perplexity\n", { dropInText: "[Service]\nEnvironmentFile=-/srv/example/worker.env\n" });
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.deepEqual(r.files, []);
  assert.equal(r.differs, true);
  assert.equal(r.where, i.dropIn);
  assert.equal(readFileSync(i.unitsPath, "utf8"), "CLEAROTRON_WEB_RESEARCH=perplexity\n");
});

test("a drop-in that does not touch the key leaves the carry as it was", () => {
  const i = install(`PERPLEXITY_API_KEY=${OLD}\n`, { dropInText: "[Service]\nRestart=always\nEnvironment=CLEAROTRON_EXAMPLE=1\n" });
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  assert.deepEqual(files(r), [{ file: i.unitsPath, ok: true }]);
  assert.equal(r.differs, false);
  assert.equal(workerKey(i), NEW);
});

test("a unit's drop-ins come in systemd's order: by file name across its own, prefix and type folders, nearer first", () => {
  const root = mkdtempSync(join(tmpdir(), "drop-ins-"));
  const far = mkdtempSync(join(tmpdir(), "drop-ins-far-"));
  TEMP.push(root, far);
  const put = (base, dir, name) => { mkdirSync(join(base, dir), { recursive: true }); writeFileSync(join(base, dir, name), "[Service]\n"); };
  put(root, `${WORKER}.d`, "20-own.conf");
  put(root, "clearotron-.service.d", "10-prefix.conf");
  put(root, "service.d", "30-every.conf");
  put(root, "service.d", "20-own.conf");
  put(root, `${WORKER}.d`, "notes.txt");
  put(far, `${WORKER}.d`, "10-prefix.conf");
  put(far, `${WORKER}.d`, "05-machine.conf");
  assert.deepEqual(unitDropIns(WORKER, [root, far]), [
    join(far, `${WORKER}.d`, "05-machine.conf"),
    join(root, "clearotron-.service.d", "10-prefix.conf"),
    join(root, `${WORKER}.d`, "20-own.conf"),
    join(root, "service.d", "30-every.conf"),
  ]);
});

test("a file setup cannot write is named, and the change is not reported ready", () => {
  const i = install(`PERPLEXITY_API_KEY=${OLD}\n`);
  const r = carryResearchKey(NEW, { home: i.home, written: i.cliFile, write: () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); } });
  assert.deepEqual(files(r), [{ file: i.unitsPath, ok: false, code: "EACCES" }]);
  assert.equal(r.differs, true);
  assert.equal(normalize(r.where), i.unitsPath);
  assert.equal(workerKey(i), OLD);
});

test("what setup prints when the worker keeps another key: start's two lines, then the approved sentence, and no value", () => {
  assert.equal(KEY_KEPT_ELSEWHERE, "To use the key you entered, change it in that file, then restart Clearotron's services.");
  const lines = keptSettingsNotice(["PERPLEXITY_API_KEY"], { homeEnv: "/srv/example/worker.service" }).slice(0, 2);
  assert.equal(lines[0], "  ⚠ /srv/example/worker.service and this command's configuration differ on this setting, and the units use what the file says:");
  assert.equal(lines[1], "      PERPLEXITY_API_KEY");
  const src = readFileSync(join(ROOT, "bin", "onboard.mjs"), "utf8");
  assert.match(src, /keptSettingsNotice\(\["PERPLEXITY_API_KEY"\], \{ homeEnv: carriedKey\.where \}\)\.slice\(0, 2\)/, "setup no longer prints start's two lines");
  assert.match(src, /say\(`    \$\{KEY_KEPT_ELSEWHERE\}`\)/, "setup no longer prints the approved sentence");
});

test("the background launcher's next start finds the two files agreeing on the key, where before it kept the old one", async () => {
  const { unitsFileAfterStart } = await import("../../bin/start.mjs");
  const { runTables } = await import("../order-tables.mjs");
  const tables = await runTables();
  const base = "CLEAROTRON_AI=anthropic-agent\nCLEAROTRON_AI_BILLING=api-key\nANTHROPIC_API_KEY=placeholder-engine-not-a-key\nCLEAROTRON_WEB_RESEARCH=perplexity\n";
  const i = install(`${base}PERPLEXITY_API_KEY=${OLD}\n`);
  const cli = parseEnvFile(readFileSync(i.cliFile, "utf8"));
  const config = { ...parseEnvFile(base), ...cli };
  const startSees = () => unitsFileAfterStart(readFileSync(i.unitsPath, "utf8"), config, { config, tables });
  assert.ok(startSees().differ.includes("PERPLEXITY_API_KEY"), "premise: start kept the old key and flagged the two files");
  carryResearchKey(NEW, { home: i.home, written: i.cliFile });
  const after = startSees();
  assert.ok(!after.differ.includes("PERPLEXITY_API_KEY"), `start still finds the key differing: ${after.differ.join(", ")}`);
  assert.equal(after.reads.PERPLEXITY_API_KEY, NEW);
});

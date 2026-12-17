// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the product's own units over a temporary home and invented settings; nothing runs
//
// WATCHING SET IN SETUP REACHES THE WORKER ITS UNITS START, ON AND OFF.
//
// Setup writes the command line's settings file. Services started by their units read the units' file: the portal reads
// nothing else, and the worker reads setup's file only for a name the units left unset. So a watching line left in the
// units' file would outlive every later answer, and setup changes such a line in place. A units' file with no line gains
// it from setup's file on the next `clearotron start`, which adds every setting that file lacks and which setup's last
// screen names. Both directions are held: turning watching on, and a later Clearances only turning it off.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { carryWatchSettings, workerSettings } from "../../bin/onboard.mjs";
import { parseEnvFile } from "../../shared/env-file-merge.mjs";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { BACKGROUND_UNITS, unitsFileAfterStart } = await import("../../bin/start.mjs");

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const SKIP = process.platform === "win32" && "systemd user units: their `%h/.env` is a Linux path, and no Windows machine runs these units";

function install({ cli, units }) {
  const home = mkdtempSync(join(tmpdir(), "watch-units-"));
  TEMP.push(home);
  const cliFile = join(home, ".config", "clearotron", ".env");
  mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
  writeFileSync(cliFile, cli, { mode: 0o600 });
  const unitDir = join(home, ".config", "systemd", "user");
  mkdirSync(unitDir, { recursive: true });
  for (const u of BACKGROUND_UNITS) writeFileSync(join(unitDir, u), readFileSync(join(ROOT, "driver", "systemd", u), "utf8"));
  const unitsFile = join(home, ".env");
  if (units !== null) writeFileSync(unitsFile, units, { mode: 0o600 });
  return { home, cliFile, unitsFile };
}
const seen = (i) => workerSettings({ home: i.home, cliFile: i.cliFile });

test("a units' file with no watching line is left to the next start, which adds setup's answer to it", { skip: SKIP }, () => {
  const cli = "CLEAROTRON_WATCHING=on\nCLEAROTRON_WATCH_EU_SOURCE=off\n";
  const i = install({ cli, units: "PORTAL_SECRET=invented\n" });
  assert.deepEqual(carryWatchSettings({ CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_EU_SOURCE: "off" }, { home: i.home, written: i.cliFile }), []);
  assert.equal(readFileSync(i.unitsFile, "utf8"), "PORTAL_SECRET=invented\n");
  // `clearotron start` reads setup's file into its own settings and adds to the units' file each one it lacks.
  const after = parseEnvFile(unitsFileAfterStart(readFileSync(i.unitsFile, "utf8"), parseEnvFile(cli)).merged.text);
  assert.deepEqual([after.CLEAROTRON_WATCHING, after.CLEAROTRON_WATCH_EU_SOURCE, after.PORTAL_SECRET], ["on", "off", "invented"],
    "the units' file the portal reads holds watching after the next start");
});

test("a watching line left in the units' file takes the new answer, on and then off, and nothing else changes", { skip: SKIP }, () => {
  const i = install({ cli: "CLEAROTRON_WATCHING=on\n", units: "PORTAL_SECRET=invented\nCLEAROTRON_WATCHING=off\nCLEAROTRON_WATCH_US_SOURCE=uspto-tsdr\n" });
  const on = carryWatchSettings({ CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_US_SOURCE: "off" }, { home: i.home, written: i.cliFile });
  assert.deepEqual(on, [{ file: i.unitsFile, ok: true }]);
  assert.deepEqual([seen(i).CLEAROTRON_WATCHING, seen(i).CLEAROTRON_WATCH_US_SOURCE], ["on", "off"]);
  // Run again later with Clearances only: setup's file says off, and so does the line the units read first.
  writeFileSync(i.cliFile, "CLEAROTRON_WATCHING=off\n", { mode: 0o600 });
  carryWatchSettings({ CLEAROTRON_WATCHING: "off" }, { home: i.home, written: i.cliFile });
  assert.equal(seen(i).CLEAROTRON_WATCHING, "off");
  const lines = readFileSync(i.unitsFile, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l));
  assert.deepEqual(lines, ["PORTAL_SECRET=invented", "CLEAROTRON_WATCHING=off", "CLEAROTRON_WATCH_US_SOURCE=off"], "each line changed in place, and no other");
});

test("an answer that writes nothing carries nothing", { skip: SKIP }, () => {
  const i = install({ cli: "", units: "CLEAROTRON_WATCHING=on\n" });
  assert.deepEqual(carryWatchSettings({ CLEAROTRON_WATCHING: undefined }, { home: i.home, written: i.cliFile }), []);
  assert.equal(readFileSync(i.unitsFile, "utf8"), "CLEAROTRON_WATCHING=on\n");
});

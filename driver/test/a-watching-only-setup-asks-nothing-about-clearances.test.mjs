// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the real setup wizard in a terminal twice, with stand-in programs only and invented settings
//
// A WATCHING-ONLY SETUP ASKS NOTHING ABOUT CLEARANCES, WRITES ONLY WATCHING'S SETTINGS, AND KEEPS EVERY OTHER ONE.
//
// The first question is the design's: what to set up. Watching only goes from there to the office sources, with no
// question about an AI, a register or search keys, and no closing word about a register it never asked for. An office
// switched off is asked no credential. Run again on an installation that already has clearance settings, it adds
// watching and leaves those settings as they were. No office is read: the EU credential here is already saved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NO_TERMINAL as SKIP, MENU, ANY, machine } from "./helpers/setup-terminal.mjs";

const NAME = ["Your organisation's name: $", "Example Organisation\r"];
const THE_REST = [[ANY, "\r"], [ANY, "\r"], [ANY, "\r"], [ANY, "\r"], NAME];   // data folder, two addresses, configuration folder
const US_KEY = (answer) => ["CLEAROTRON_WATCH_TSDR_KEY: \\[Enter to skip\\] $", answer];
const settingsOf = (home) => Object.fromEntries(readFileSync(join(home, ".config", "clearotron", ".env"), "utf8").split("\n")
  .filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("Watching only asks the design's first question, then the office sources, and nothing about clearances", { skip: SKIP }, () => {
  const m = machine({ claude: true });
  try {
    // Watching only; both offices off, which is refused under the table; then US on (Off is now each default), EU off;
    // continue; the US key.
    const out = m.setup([[MENU, "3\r"], [MENU, "2\r"], [MENU, "2\r"], [MENU, "2\r"], [MENU, "2\r"], [MENU, "1\r"], [MENU, "2\r"], [MENU, "\r"],
      US_KEY("invented-tsdr-key\r"), ...THE_REST]).replace(/\r/g, "");
    assert.match(out, /__EXIT__ 0/, out);
    assert.match(out, /What do you want to set up\?\n {4}1\) Clearances and watching — Run searches and follow filings\./);
    assert.match(out, /Watch sources\n {4}US watches {2}Off\n {4}EU watches {2}Off\n {4}Choose at least one office to watch\.\n/, "every office off is not refused under the table");
    assert.match(out, /Watch sources\n {4}US watches {2}USPTO · Hourly\n {4}EU watches {2}Off\n/);
    assert.match(out, /\n {2}Use a TSDR key for US status checks\.\n {2}CLEAROTRON_WATCH_TSDR_KEY: \[Enter to skip\] /);
    assert.ok(!out.includes("invented-tsdr-key"), "the US key is echoed");
    assert.match(out, /\n {4}set — watching: US watches USPTO · Hourly · EU watches Off\n/);
    for (const clearanceOnly of ["\n  Engine\n", "Which register?", "Search credentials", "EUIPO_CLIENT_ID", "Skipping the register credential check", "\n  Case law\n",
      "no AI is chosen", "no register is selected"])
      assert.ok(!out.includes(clearanceOnly), `Watching only met "${clearanceOnly.trim()}":\n${out}`);
    const written = settingsOf(m.home);
    assert.deepEqual([written.CLEAROTRON_WATCHING, written.CLEAROTRON_WATCH_US_SOURCE, written.CLEAROTRON_WATCH_EU_SOURCE], ["on", "uspto-tsdr", "off"]);
    assert.equal(written.CLEAROTRON_WATCH_TSDR_KEY, "invented-tsdr-key", "the US key is not written");
    assert.equal(written.CLEAROTRON_AI, undefined, "no AI is written for an installation that runs no clearances");
  } finally { m.done(); }
});

test("run again on an installation with clearance settings, Watching only adds watching and keeps every one of them", { skip: SKIP }, () => {
  const m = machine({ claude: true });
  try {
    const saved = { CLEAROTRON_AI: "anthropic-agent", EUIPO_CLIENT_ID: "invented-client", EUIPO_CLIENT_SECRET: "invented-secret", EUIPO_ENVIRONMENT: "production" };
    mkdirSync(join(m.home, ".config", "clearotron"), { recursive: true });
    writeFileSync(join(m.home, ".config", "clearotron", ".env"), Object.entries(saved).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
    // Clearances only is offered first, since watching was never chosen; Watching only is picked, and the sources kept.
    const out = m.setup([[MENU, "3\r"], [MENU, "\r"], US_KEY("\r"), ...THE_REST]).replace(/\r/g, "");
    assert.match(out, /__EXIT__ 0/, out);
    assert.match(out, /2\) Clearances only — You can add watching later\. {3}\(default\)/, "an installation that never chose watching is offered Clearances only");
    assert.match(out, /EU watches {2}EUIPO · Hourly/);
    assert.ok(!out.includes("EUIPO_CLIENT_ID"), "the saved EU credential is used, not asked for again");
    const written = settingsOf(m.home);
    for (const [k, v] of Object.entries(saved)) assert.equal(written[k], v, `${k} is kept`);
    assert.equal(written.CLEAROTRON_WATCH_TSDR_KEY, undefined, "a skipped US key is written");
    assert.deepEqual([written.CLEAROTRON_WATCHING, written.CLEAROTRON_WATCH_EU_SOURCE], ["on", "euipo"]);
  } finally { m.done(); }
});

test("an EU credential given half-way is discarded and checked against nothing, and the EU source is still production", { skip: SKIP }, () => {
  const m = machine({ claude: true });
  try {
    // Watching only, sources kept; an ID is typed and the secret skipped.
    const out = m.setup([[MENU, "3\r"], [MENU, "\r"], US_KEY("\r"), ["EUIPO_CLIENT_ID: \\[Enter to skip\\] $", "invented-client\r"],
      ["EUIPO_CLIENT_SECRET: \\[Enter to skip\\] $", "\r"], ...THE_REST]).replace(/\r/g, "");
    assert.match(out, /__EXIT__ 0/, out);
    assert.ok(!out.includes("Checking the EUIPO credential"), "half a credential is never sent to EUIPO");
    const written = settingsOf(m.home);
    assert.equal(written.EUIPO_CLIENT_ID, undefined, "the half that was typed is not kept");
    assert.deepEqual([written.EUIPO_ENVIRONMENT, written.CLEAROTRON_WATCH_EU_SOURCE], ["production", "euipo"]);
  } finally { m.done(); }
});

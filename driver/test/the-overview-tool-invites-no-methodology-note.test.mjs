// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// THE OVERVIEW'S TOOL INVITES NO METHODOLOGY NOTE. The optional Methodology field was retired: a native-script search
// the run did not complete is stated under "Left open", and a withdrawn rating on its card or under "Left open"
// (design, 2026-11-19). The tool's input schema lost the field, but its description still told the writer that the
// driver renders "the optional # Methodology note", so a model could still try to write one with nowhere for it to go
// (design, 2026-11-29). This reads the description the server actually serves, and holds it to the fields it takes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The recording server's real tools/list. Resolves on the response; a timeout FAILS rather than returning []. */
function servedTools() {
  const script = join(DRIVER, "engine", "mcp", "recording-server.mjs");
  return new Promise((resolve, reject) => {
    const p = spawn("node", [script], {
      stdio: ["pipe", "pipe", "ignore"],
      env: { ...process.env, CLEAROTRON_BAND_RUN_DIR: join(DRIVER, "..", ".no-such-run") },
    });
    let buf = "";
    const timer = setTimeout(() => { p.kill(); reject(new Error("recording-server.mjs did not answer tools/list — could not look")); }, 20000);
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => {
      buf += d;
      for (const line of buf.split("\n")) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m?.id !== 2) continue;
        clearTimeout(timer); p.kill();
        const tools = m.result?.tools;
        if (!Array.isArray(tools) || tools.length === 0) return reject(new Error("recording-server.mjs served no tools"));
        return resolve(tools);
      }
    });
    const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  });
}

test("record_report_overview names no Methodology note, and the only optional note it offers is a field it takes", async () => {
  const tool = (await servedTools()).find((t) => t.name === "record_report_overview");
  assert.ok(tool, "the server no longer serves record_report_overview");
  const props = Object.keys(tool.inputSchema?.properties ?? {});
  assert.doesNotMatch(tool.description, /methodology/i, "the description still invites a Methodology note");
  assert.ok(!props.some((k) => /methodology/i.test(k)), "the schema takes a Methodology field again");
  assert.match(tool.description, /optional handling note/, "the description no longer says which optional note it takes");
  assert.ok(props.includes("handling_note"), "the description offers a handling note the schema does not take");
});

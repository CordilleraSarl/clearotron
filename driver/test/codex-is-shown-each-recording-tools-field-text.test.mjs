// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Codex compacts an MCP tool whose input schema is over the server's `tool_input_schema_max_bytes`, and a
// compacted tool reaches the model without a single field description. The recording server is given a size
// every recording tool fits under (codex-config.mjs, CODEX_RECORDING_SCHEMA_BYTES), so Codex is shown the field
// text Claude is shown. These hold both halves: every stage's recording server carries the size, and no
// recording tool's schema has grown past it. Pure, $0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderCodexConfigToml, CODEX_RECORDING_SCHEMA_BYTES } from "../engine/mcp/codex-config.mjs";
import { buildGatherMcpConfig, allowedToolsFor, toolGroupsForStage, RECORDING_STAGES } from "../engine/mcp/gather-config.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const SIZE_LINE = `tool_input_schema_max_bytes = ${CODEX_RECORDING_SCHEMA_BYTES}`;
const serverBlocks = (toml) => toml.split(/^(?=\[)/m).filter((b) => b.startsWith("[mcp_servers."));

test("every recording stage's recording server is given the schema size, and no other server is", () => {
  const stages = Object.keys(RECORDING_STAGES);
  // A floor, so a stage list that came back empty cannot pass by having nothing to check.
  assert.ok(stages.length >= 10, `recording stages: ${stages.join(", ")}`);
  for (const stage of stages) {
    const groups = toolGroupsForStage(stage);
    const cfg = buildGatherMcpConfig(groups, { sessionKey: "s", agent: "a", runDir: "/tmp/run-x" });
    const blocks = serverBlocks(renderCodexConfigToml({ mcpConfig: JSON.stringify(cfg), allowedTools: allowedToolsFor(groups) }));
    const recording = blocks.filter((b) => /^args = \[.*recording-server\.mjs"/m.test(b));
    assert.equal(recording.length, 1, `${stage}: one recording server in:\n${blocks.join("")}`);
    assert.ok(recording[0].split("\n").includes(SIZE_LINE), `${stage}: no schema size in:\n${recording[0]}`);
    // The concern server's record tools carry design's field text too, so a stage that mounts it gives it the size.
    const concern = blocks.filter((b) => /^args = \[.*concern-server\.mjs"/m.test(b));
    for (const b of concern) assert.ok(b.split("\n").includes(SIZE_LINE), `${stage}: no schema size on the concern server in:\n${b}`);
    for (const b of blocks.filter((x) => x !== recording[0] && !concern.includes(x)))
      assert.doesNotMatch(b, /^tool_input_schema_max_bytes = /m, `${stage}: a server other than the recording and concern servers was given the size:\n${b}`);
  }
});

/** The tools a server serves, asked as a session asks: tools/list. A timeout fails. */
function servedTools(script = "recording-server.mjs") {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [join(DRIVER, "engine", "mcp", script)], {
      stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, CLEAROTRON_BAND_RUN_DIR: join(DRIVER, "..", ".no-such-run") } });
    let buf = "";
    const timer = setTimeout(() => { p.kill(); reject(new Error("the recording server did not answer tools/list")); }, 20000);
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => {
      buf += d;
      for (const line of buf.split("\n")) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m?.id !== 2) continue;
        clearTimeout(timer); p.kill();
        return resolve(m.result?.tools ?? []);
      }
    });
    const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "schema-size", version: "0" } } });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  });
}

// HOW CODEX COUNTS A SCHEMA, read in its source at rust-v0.162.0 and rust-v0.172.0, 2026-12-04. It first sanitises the
// schema (codex-rs/tools/src/json_schema.rs, `sanitize_json_schema`), which ADDS bytes: an object with no `properties`
// is given `"properties":{}`, an array with no `items` is given `"items":{"type":"string"}`, a node with no `type` is given
// one when its keywords imply it, a `const` becomes a one-value `enum`, and a boolean schema becomes a string schema. It
// then round-trips the schema through its own `JsonSchema` type (`types.rs`), which DROPS the keywords Codex does not
// model, serialises it with `serde_json::to_vec`, compact with no whitespace, and compares that length with the cap
// (`compaction.rs`). The size here applies the additions and not the drops, then measures `JSON.stringify` with no
// indent, so it is at least the size Codex counts. Each tool's margin is printed, so a schema closing on the cap is seen
// before it crosses it.
const CODEX_TYPES = new Set(["string", "number", "boolean", "integer", "object", "array", "null"]);
const COMPOSITIONS = ["anyOf", "oneOf", "allOf"];
const has = (m, k) => Object.hasOwn(m, k);
const mapValues = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
/** A schema as Codex's sanitiser leaves it, before its round trip drops anything. PURE. */
function withCodexAdditions(node) {
  if (typeof node === "boolean") return { type: "string" };
  if (Array.isArray(node)) return node.map(withCodexAdditions);
  if (!node || typeof node !== "object") return node;
  const m = { ...node };
  if (m.properties && typeof m.properties === "object" && !Array.isArray(m.properties)) m.properties = mapValues(m.properties, withCodexAdditions);
  if (has(m, "items")) m.items = withCodexAdditions(m.items);
  if (has(m, "additionalProperties") && typeof m.additionalProperties !== "boolean") m.additionalProperties = withCodexAdditions(m.additionalProperties);
  for (const k of ["prefixItems", ...COMPOSITIONS]) if (has(m, k)) m[k] = withCodexAdditions(m[k]);
  for (const k of ["$defs", "definitions"])
    if (m[k] && typeof m[k] === "object" && !Array.isArray(m[k])) m[k] = mapValues(m[k], withCodexAdditions);
    else delete m[k];
  if (has(m, "const")) { m.enum = [m.const]; delete m.const; }
  const types = [m.type].flat().filter((x) => CODEX_TYPES.has(x));
  if (!types.length && (has(m, "$ref") || COMPOSITIONS.some((k) => has(m, k)))) return m;
  if (!types.length) {
    if (["properties", "required", "additionalProperties"].some((k) => has(m, k))) types.push("object");
    else if (["items", "prefixItems"].some((k) => has(m, k))) types.push("array");
    else if (["enum", "format"].some((k) => has(m, k))) types.push("string");
    else if (["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"].some((k) => has(m, k))) types.push("number");
    else return {};
  }
  m.type = types.length === 1 ? types[0] : types;
  if (types.includes("object") && !has(m, "properties")) m.properties = {};
  if (types.includes("array") && !has(m, "items")) m.items = { type: "string" };
  return m;
}
/** The size Codex counts for an MCP tool's input schema, or more. Codex gives a top level with no `properties` an empty one. */
function codexSchemaBytes(inputSchema) {
  const top = { ...(inputSchema ?? {}) };
  if (top.properties == null) top.properties = {};
  return Buffer.byteLength(JSON.stringify(withCodexAdditions(top)), "utf8");
}

test("the size counted here includes what Codex's sanitiser adds to a schema", () => {
  assert.deepEqual(withCodexAdditions({ type: "object" }), { type: "object", properties: {} });
  assert.deepEqual(withCodexAdditions({ type: ["array", "null"] }), { type: ["array", "null"], items: { type: "string" } });
  assert.deepEqual(withCodexAdditions({ properties: { a: { const: 1 }, b: true } }),
    { type: "object", properties: { a: { type: "string", enum: [1] }, b: { type: "string" } } });
  assert.deepEqual(withCodexAdditions({ anyOf: [{ type: "object" }] }), { anyOf: [{ type: "object", properties: {} }] });
  const schema = { type: "object", properties: { owner: { type: "object", description: "the holder" } } };
  assert.equal(codexSchemaBytes(schema), Buffer.byteLength(JSON.stringify(schema)) + Buffer.byteLength(`,"properties":{}`));
});

test("every recording tool's input schema fits under the size Codex is given", async (t) => {
  const tools = await servedTools();
  assert.ok(tools.length >= 10, `recording tools served: ${tools.map((x) => x.name).join(", ")}`);
  const sizes = tools.map((x) => ({ name: x.name, bytes: codexSchemaBytes(x.inputSchema) })).sort((a, b) => b.bytes - a.bytes);
  for (const { name, bytes } of sizes)
    t.diagnostic(`${name}: ${bytes} bytes with what Codex adds, ${CODEX_RECORDING_SCHEMA_BYTES - bytes} under the ${CODEX_RECORDING_SCHEMA_BYTES} cap`);
  for (const { name, bytes } of sizes) {
    assert.ok(bytes <= CODEX_RECORDING_SCHEMA_BYTES,
      `${name}: its input schema is ${bytes} bytes with what Codex adds, over the ${CODEX_RECORDING_SCHEMA_BYTES} Codex is given, so Codex would `
      + "show it without a single field description. Raise CODEX_RECORDING_SCHEMA_BYTES in codex-config.mjs, or shorten the schema.");
  }
});

test("the decision's record tool, and every other concern-server tool, fits under the size Codex is given", async (t) => {
  // Measured on the concern server's own schemas, 2026-12-30: the decision's tool was over Codex's default of 5,000 bytes.
  const tools = await servedTools("concern-server.mjs");
  assert.deepEqual(tools.map((x) => x.name).sort(), ["record_concern_decisions", "record_concern_review", "record_write_ups"]);
  for (const x of tools) {
    const bytes = codexSchemaBytes(x.inputSchema);
    t.diagnostic(`${x.name}: ${bytes} bytes with what Codex adds, ${CODEX_RECORDING_SCHEMA_BYTES - bytes} under the ${CODEX_RECORDING_SCHEMA_BYTES} cap`);
    assert.ok(bytes <= CODEX_RECORDING_SCHEMA_BYTES, `${x.name}: ${bytes} bytes, over the ${CODEX_RECORDING_SCHEMA_BYTES} Codex is given`);
  }
  assert.ok(codexSchemaBytes(tools.find((x) => x.name === "record_concern_decisions").inputSchema) > 5000, "guard: the decision's tool no longer needs the larger size");
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// SEVERAL HELD RECORDS ARE READ IN ONE CALL, EACH EXACTLY AS IT IS READ ALONE.
//
// The decision opened held records one call at a time, and on saved runs a quarter of its turns did nothing else.
// `band_record` now takes `record_ids` as well as `record_id`. Each id is served by the one-record path, so a batch
// returns, for each record, what a call naming it alone returns, and writes the reading-log line that call writes. A
// record is recorded as read only when it arrives whole: a record served in parts, and one the answer has no room left
// for, is listed as not read and recorded as not read, to be opened alone. A malformed request reads nothing. The single
// call is unchanged. Nothing here fetches. Every record below is invented.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { codexBandAnswerChars, codexToolAnswerBytes } from "../engine/mcp/codex-config.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "..", "engine", "mcp", "band-server.mjs");
const DIRS = [];
test.after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

async function session(requests, env) {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
    child.stdout.setEncoding("utf8");
    const responses = {}; let buf = "";
    const want = new Set(requests.filter((r) => r.id != null).map((r) => r.id));
    const done = () => { try { child.kill("SIGKILL"); } catch { /* gone */ } resolve(responses); };
    const timer = setTimeout(done, 8000);
    child.stdout.on("data", (d) => {
      buf += d; let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        try { const m = JSON.parse(line); if (m.id != null) { responses[m.id] = m; want.delete(m.id); } } catch { /* not a reply */ }
      }
      if (!want.size) { clearTimeout(timer); done(); }
    });
    child.on("error", reject);
    for (const r of requests) child.stdin.write(JSON.stringify(r) + "\n");
  });
}
const INIT = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } };
const call = (id, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "band_record", arguments: args } });
const textOf = (r, id) => r[id]?.result?.content?.[0]?.text ?? "";
const isErr = (r, id) => r[id]?.result?.isError === true;
const env = (dir, extra = {}) => ({ CLEAROTRON_BAND_RUN_DIR: dir, CLEAROTRON_GATHER_SESSION_KEY: "clearotron-x-y-concern-decision", CLEAROTRON_GATHER_AGENT: "mailagent", ...extra });
const readLog = (dir) => existsSync(driverDir(dir, "reading-log.jsonl"))
  ? readFileSync(driverDir(dir, "reading-log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
// A reading-log line as evidence: everything but the moment it was written.
const evidence = (rows) => rows.filter((r) => r.tool === "band_record").map(({ ts, ...rest }) => rest);

// Three held records of invented owners, one of them large enough to be served in parts at a small answer size, and
// a band that lists a fourth record the run never fetched.
function seed({ big = 0, pad = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "band-records-")); DIRS.push(dir);
  mkdirSync(driverDir(dir), { recursive: true }); mkdirSync(join(dir, "_records"), { recursive: true });
  const band = { enumerated: [
    { record_id: "/mark/eu/1001", mark_text: "QUILLAVEN", classes: [9], status: "Registered", owner_name: "Alder Fen Ltd" },
    { record_id: "/mark/eu/1002", mark_text: "QUILLAVEN", classes: [9], status: "Registered", owner_name: "Birch Moor Ltd" },
    { record_id: "/mark/eu/1003", mark_text: "QUILLAVEN", classes: [9], status: "Expired", owner_name: "Cedar Holt Ltd" },
    { record_id: "/mark/eu/1004", mark_text: "QUILLAVEN", classes: [9], status: "Registered", owner_name: "Dunmore Ltd" },
  ], crowds: [] };
  writeFileSync(join(dir, "register-named-band.json"), JSON.stringify(band, null, 2));
  const rec = (id, goods) => writeFileSync(join(dir, "_records", `eu-${id}.json`), JSON.stringify({ record_id: `/mark/eu/${id}`, status: "Registered", goods: pad ? `${goods}; ${"invented goods ".repeat(pad)}` : goods }, null, 2));
  rec(1001, "class 9 joysticks for video games");
  rec(1002, "class 9 printers");
  rec(1003, big ? Array.from({ length: big }, (_, i) => `class 9 invented goods line ${i}`).join("; ") : "class 9 game controllers");
  return dir;
}
const IDS = ["/mark/eu/1001", "/mark/eu/1002", "/mark/eu/1003"];

test("a batch returns each record as a call naming it alone does, and writes the same reading evidence", async () => {
  const alone = seed(), together = seed();
  const a = await session([INIT, ...IDS.map((record_id, i) => call(2 + i, { record_id }))], env(alone));
  const b = await session([INIT, call(2, { record_ids: IDS })], env(together));
  assert.equal(isErr(b, 2), false, textOf(b, 2));
  const text = textOf(b, 2);
  for (const [i, id] of IDS.entries()) assert.ok(text.includes(`\n${textOf(a, 2 + i)}\n`), `${id} is not served as it is alone`);
  assert.deepEqual(evidence(readLog(together)), evidence(readLog(alone)), "the batch's reading evidence differs from the separate calls'");
  assert.match(text, /^\[band_record: 3 record\(s\) asked; 3 served whole below\]/);
});

test("a record the run never fetched is answered in the batch as it is alone, and is not recorded as read", async () => {
  const alone = seed(), together = seed();
  const a = await session([INIT, call(2, { record_id: "/mark/eu/1004" }), call(3, { record_id: "/mark/eu/1001" })], env(alone));
  const b = await session([INIT, call(2, { record_ids: ["/mark/eu/1004", "/mark/eu/1001"] })], env(together));
  assert.equal(isErr(a, 2), true, "guard: the unfetched record is on file");
  assert.ok(textOf(b, 2).includes(textOf(a, 2)), "the miss is not answered as it is alone");
  assert.deepEqual(evidence(readLog(together)), evidence(readLog(alone)));
  assert.equal(readLog(together).find((r) => r.args?.record_id === "/mark/eu/1004").ok, false);
  assert.match(textOf(b, 2), /^\[band_record: 2 record\(s\) asked; 1 served whole below\]/, "a miss was counted as served");
});

test("a record served in parts is never part of a batch: listed, recorded as not read, and opened alone part by part", async () => {
  const dir = seed({ big: 400 });
  const small = env(dir, { CLEAROTRON_BAND_RESPONSE_CHARS: "4096" });
  const b = await session([INIT, call(2, { record_ids: IDS })], small);
  const text = textOf(b, 2);
  assert.match(text, /\[not read in this answer: \/mark\/eu\/1003\./);
  assert.ok(!text.includes("invented goods line 0"), "a part of a record went out in a batch");
  const log = readLog(dir).filter((r) => r.args?.record_id === "/mark/eu/1003");
  assert.deepEqual(log.map((r) => [r.ok, r.reason]), [[false, "batch-record-in-parts"]], "a record in parts was recorded as read");
  // Alone, it is served in parts as before.
  const alone = await session([INIT, call(3, { record_id: "/mark/eu/1003" })], small);
  assert.match(textOf(alone, 3), /^\[band_record part 1\/\d+/);
});

test("a record the answer has no room left for is listed and recorded as not read, and the answer stays inside one answer's size", async () => {
  // Each record is about 1,500 characters and fits an answer alone; at 4,096 the answer holds two and has no room for the third.
  const dir = seed({ pad: 100 });
  const b = await session([INIT, call(2, { record_ids: IDS })], env(dir, { CLEAROTRON_BAND_RESPONSE_CHARS: "4096" }));
  const text = textOf(b, 2);
  assert.ok(text.length <= 4096, `${text.length}`);
  const notRead = (text.match(/\[not read in this answer: ([^\]]+?)\. Open/) ?? [])[1]?.split(", ") ?? [];
  assert.deepEqual(notRead, ["/mark/eu/1003"], "guard: the answer had room for every record, or for fewer than two");
  const log = readLog(dir);
  for (const id of IDS) {
    const rows = log.filter((r) => r.args?.record_id === id);
    if (notRead.includes(id)) assert.deepEqual(rows.map((r) => [r.ok, r.reason]), [[false, "batch-answer-full"]], `${id} was not served and recorded as read`);
    else { assert.deepEqual(rows.map((r) => r.ok), [true]); assert.ok(text.includes(`[end of ${id}]`)); }
  }
});

test("a malformed request reads nothing, and the single call is unchanged", async () => {
  const dir = seed();
  const r = await session([INIT,
    call(2, { record_ids: [] }), call(3, { record_ids: "/mark/eu/1001" }), call(4, { record_ids: ["/mark/eu/1001", ""] }),
    call(5, { record_ids: ["/mark/eu/1001"], record_id: "/mark/eu/1002" }), call(6, { record_ids: ["/mark/eu/1001"], part: 2 }),
    call(7, {}), call(8, { record_id: "/mark/eu/1002" })], env(dir));
  for (const id of [2, 3, 4, 5, 6, 7]) assert.equal(isErr(r, id), true, `request ${id} was served`);
  const log = readLog(dir);
  assert.equal(log.filter((l) => l.ok === true).length, 1, "a malformed request recorded a read");
  assert.equal(log.at(-1).args.record_id, "/mark/eu/1002");
  assert.equal(JSON.parse(textOf(r, 8)).goods, "class 9 printers", "the single call changed");
});

test("an id asked twice is served once", async () => {
  const dir = seed();
  const r = await session([INIT, call(2, { record_ids: ["/mark/eu/1001", "/mark/eu/1001"] })], env(dir));
  assert.equal((textOf(r, 2).match(/\[end of \/mark\/eu\/1001\]/g) ?? []).length, 1);
  assert.equal(readLog(dir).filter((l) => l.ok === true).length, 1);
});

test("at the answer sizes codex's band server is given, a batch stays inside them and records as read only what arrived whole", async () => {
  // codex-config.mjs gives every band server, the decision's included, its own band size and answer bytes.
  const codex = { CLEAROTRON_BAND_RESPONSE_CHARS: String(codexBandAnswerChars({})), CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) };
  // Each record about 11,000 characters: two fit codex's band size, the third does not, and none is served in parts.
  const dir = seed({ pad: 730 });
  const b = await session([INIT, call(2, { record_ids: IDS })], env(dir, codex));
  const text = textOf(b, 2);
  assert.ok(text.length <= codexBandAnswerChars({}), `${text.length} characters`);
  assert.ok(Buffer.byteLength(JSON.stringify(text)) <= codexToolAnswerBytes({}), "the answer passes codex's answer bytes");
  const notRead = (text.match(/\[not read in this answer: ([^\]]+?)\. Open/) ?? [])[1]?.split(", ") ?? [];
  assert.deepEqual(notRead, ["/mark/eu/1003"], "guard: the answer had room for every record, or for fewer than two");
  const log = readLog(dir);
  for (const id of IDS) {
    const rows = log.filter((r) => r.args?.record_id === id);
    if (notRead.includes(id)) assert.deepEqual(rows.map((r) => [r.ok, r.reason]), [[false, "batch-answer-full"]]);
    else { assert.deepEqual(rows.map((r) => r.ok), [true]); assert.ok(text.includes(`[end of ${id}]`), `${id} did not arrive whole`); }
  }
});

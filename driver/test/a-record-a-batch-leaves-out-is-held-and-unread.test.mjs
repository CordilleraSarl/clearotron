// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A RECORD A BATCH LEAVES OUT IS OWED ITS OPENING, NEVER CALLED ABSENT.
//
// Asked for several records at once, `band_record` serves none of a record whose answer has no room left in the batch's,
// or that comes in parts, and lists it to be opened alone. Nothing about it was read, and nothing says the run lacks it.
// The decision tool read the line the batch writes for it as a record the run has no body of, and told the decision to
// name it as goods not read, so a held record's goods could go unweighed. A record a batch leaves out is owed its
// opening like any record not yet opened, and is never credited as read; opened alone, its own answer says whether the
// run holds it. A record the run truly lacks, a malformed request and a single read are answered as before, and the
// reading audit still lists a record asked for and never read. Every record and owner below is invented; the reading
// log is written by the real record tool.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { buildConcernRecord } from "../concern-record.mjs";
import { decisionReading, recordConcernDecisionsCall } from "../concern-record-run.mjs";
import { recordsNeverDelivered } from "../publish/audit-from-spine.mjs";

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
// The decision's own session, so its reads count as the decision's (concern-record-run.mjs `isDecisionRow`).
const SMALL = (dir) => ({ CLEAROTRON_BAND_RUN_DIR: dir, CLEAROTRON_GATHER_SESSION_KEY: "clearotron-x-y-concern-decision",
  CLEAROTRON_GATHER_AGENT: "mailagent", CLEAROTRON_BAND_RESPONSE_CHARS: "4096" });
const readLog = (dir) => existsSync(driverDir(dir, "reading-log.jsonl"))
  ? readFileSync(driverDir(dir, "reading-log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];

const HELD = ["/mark/eu/1001", "/mark/eu/1002", "/mark/eu/1003"];
const MISSING = "/mark/eu/1004";   // on the band, never fetched: the run truly has no body of it

// Three held records and one the band lists that the run never fetched; one register group owes the goods of all four.
// `pad` makes each record about 1,500 characters, so at a 4,096-character answer a batch has room for two and leaves the
// third out; `big` makes the third a record served in parts.
function seed({ pad = 0, big = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "batch-left-out-")); DIRS.push(dir);
  mkdirSync(driverDir(dir), { recursive: true }); mkdirSync(join(dir, "_records"), { recursive: true });
  const owners = ["Alder Fen Ltd", "Birch Moor Ltd", "Cedar Holt Ltd", "Dunmore Ltd"];
  writeFileSync(join(dir, "register-named-band.json"), JSON.stringify({ enumerated: [...HELD, MISSING].map((record_id, i) => (
    { record_id, mark_text: "QUILLAVEN", classes: [9], status: "Registered", owner_name: owners[i] })), crowds: [] }, null, 2));
  const rec = (id, goods) => writeFileSync(join(dir, "_records", `eu-${id}.json`), JSON.stringify(
    { record_id: `/mark/eu/${id}`, status: "Registered", goods: pad ? `${goods}; ${"invented goods ".repeat(pad)}` : goods }, null, 2));
  rec(1001, "class 9 joysticks for video games");
  rec(1002, "class 9 printers");
  rec(1003, big ? Array.from({ length: big }, (_, i) => `class 9 invented goods line ${i}`).join("; ") : "class 9 game controllers");
  const record = buildConcernRecord({ scale: ["Low", "Manageable", "Medium", "High"], groups: [{ groupId: "b", group: "b", owners,
    recordIds: [...HELD, MISSING], lineKeys: ["line:owner:alder fen ltd|quillaven"], goodsToRead: [...HELD, MISSING], reason: "the same word on other goods" }] });
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  return dir;
}
const groupOf = (dir) => JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === "group:b");
// The group's one answer; `open` names what the decision says it could not read.
const answer = (dir, open = []) => ({ concernKey: "group:b", outcome: "finding", band: "Low", reasons: "the same word on goods far from the client's",
  changesAdvice: { value: false, why: "other goods" }, for: [groupOf(dir).evidence.groups[0].id], ...(open.length ? { open: [{ what: "goods not read", items: open }] } : {}) });
const problemsOf = (dir, decision) => (recordConcernDecisionsCall(dir ? paths(dir) : null, { decisions: [decision] }).refused ?? [])
  .filter((x) => x.concernKey === "group:b").flatMap((x) => x.problems).join(" | ");
const NO_BODY = /have no record body in this run/;
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const owedOpen = (ids) => new RegExp(esc(`${ids.length} of the 4 records whose whole goods its lines do not show have not had their goods in the ordered classes read — read them with band_record {"record_ids": [the record ids], "goods": true} before answering the group; goods that come in parts are read alone, every part (${ids.join(", ")})`));

test("a record the answer had no room for is owed its opening, never named as a record the run lacks", async () => {
  const dir = seed({ pad: 100 });
  const r = await session([INIT, call(2, { record_ids: HELD })], SMALL(dir));
  assert.match(textOf(r, 2), /\[not read in this answer: \/mark\/eu\/1003\./, "guard: the batch had room for every record");
  assert.deepEqual(readLog(dir).filter((l) => l.args?.record_id === "/mark/eu/1003").map((l) => [l.ok, l.reason]), [[false, "batch-answer-full"]]);
  const reading = decisionReading(paths(dir));
  assert.equal(reading.unavailable, 0, "a held record a batch left out was counted as one the run has no body of");
  assert.equal(reading.opened, 2, "a record a batch left out was credited as read");
  // The decision's actual refusal: the left-out record and the never-asked one are owed their opening, by name.
  const problems = problemsOf(dir, answer(dir));
  assert.doesNotMatch(problems, NO_BODY, problems);
  assert.match(problems, owedOpen(["/mark/eu/1003", MISSING]), problems);
  // Naming the held record as goods not read does not discharge it: it is held, and is to be opened.
  assert.match(problemsOf(dir, answer(dir, ["/mark/eu/1003"])), owedOpen(["/mark/eu/1003", MISSING]));
});

test("a record a batch left out because it comes in parts is owed its opening, and is not credited as read", async () => {
  const dir = seed({ big: 400 });
  const r = await session([INIT, call(2, { record_ids: HELD })], SMALL(dir));
  assert.ok(!textOf(r, 2).includes("invented goods line 0"), "guard: a part of a record went out in a batch");
  assert.deepEqual(readLog(dir).filter((l) => l.args?.record_id === "/mark/eu/1003").map((l) => [l.ok, l.reason]), [[false, "batch-record-in-parts"]]);
  const reading = decisionReading(paths(dir));
  assert.equal(reading.unavailable, 0);
  assert.equal(reading.opened, 2);
  const problems = problemsOf(dir, answer(dir));
  assert.doesNotMatch(problems, NO_BODY, problems);
  assert.match(problems, owedOpen(["/mark/eu/1003", MISSING]), problems);
  // Opened alone, it is served part by part, as before. One part of it is not its goods read, and the refusal says what
  // reached the step; its goods, read, settle it, and the record the run lacks stays owed.
  const alone = await session([INIT, call(3, { record_id: "/mark/eu/1003" })], SMALL(dir));
  const parts = Number(textOf(alone, 3).match(/^\[band_record part 1\/(\d+)/)?.[1]);
  assert.ok(parts > 1, textOf(alone, 3).slice(0, 80));
  assert.match(problemsOf(dir, answer(dir)), owedOpen([`/mark/eu/1003 (1 of ${parts} parts of its record read)`, MISSING]));
  await session([INIT, call(4, { record_id: "/mark/eu/1003", goods: true })], SMALL(dir));
  assert.match(problemsOf(dir, answer(dir)), owedOpen([MISSING]));
});

test("the retry: the record a batch left out, opened alone, is read, and the group's answer then stands on what the run holds", async () => {
  const dir = seed({ pad: 100 });
  await session([INIT, call(2, { record_ids: HELD }), call(3, { record_id: "/mark/eu/1003" }), call(4, { record_id: MISSING })], SMALL(dir));
  const reading = decisionReading(paths(dir));
  assert.equal(reading.opened, 3, "the record opened alone was not read");
  assert.equal(reading.unavailable, 1, "only the record the run never fetched has no body");
  // The real refusal is kept: the record the run lacks is named as such until the decision names it under `open`.
  const problems = problemsOf(dir, answer(dir));
  assert.match(problems, NO_BODY, problems);
  assert.match(problems, /1 record\(s\) whose whole goods are owed have no record body in this run, so band_record cannot open them — name each under `open` .*\(\/mark\/eu\/1004\)/);
  assert.doesNotMatch(problems, /unopened/, problems);
  assert.equal(problemsOf(dir, answer(dir, [MISSING])), "", "the answer that names the record the run lacks was refused");
});

test("a record the run lacks is the same absence whether it was asked for alone or in a batch", async () => {
  const one = seed(), many = seed();
  await session([INIT, call(2, { record_id: MISSING })], SMALL(one));
  await session([INIT, call(2, { record_ids: [MISSING, ...HELD] })], SMALL(many));
  for (const dir of [one, many]) {
    const row = readLog(dir).find((l) => l.args?.record_id === MISSING);
    assert.equal(row.ok, false); assert.notEqual(row.reason, "batch-answer-full"); assert.notEqual(row.reason, "batch-record-in-parts");
    assert.equal(decisionReading(paths(dir)).unavailable, 1);
    assert.match(problemsOf(dir, answer(dir)), NO_BODY);
  }
});

test("a single read and a malformed request are answered as before", async () => {
  const dir = seed();
  // Malformed: a batch with an empty entry, and a call with no id. Neither reads anything or makes any record absent.
  await session([INIT, call(2, { record_ids: ["/mark/eu/1001", ""] }), call(3, {}), call(4, { record_id: "/mark/eu/1002" })], SMALL(dir));
  const reading = decisionReading(paths(dir));
  assert.equal(reading.opened, 1, "only the single read is a read");
  assert.equal(reading.unavailable, 0, "a malformed request made a record absent");
  assert.match(problemsOf(dir, answer(dir)), owedOpen(["/mark/eu/1001", "/mark/eu/1003", MISSING]));
});

test("the reading audit still lists a record a batch left out and nothing opened, with the batch's reason", () => {
  // Asked for and never read: the gap stays visible, and its reason tells it apart from a record never fetched.
  const row = (record_id, ok, reason) => ({ tool: "band_record", args: { record_id }, ok, ...(reason ? { reason } : {}), session: "clearotron-x-y-concern-decision" });
  const log = [
    row("/mark/eu/1003", false, "batch-answer-full"), row("/mark/eu/1005", false, "batch-record-in-parts"),   // left out, never opened
    row("/mark/eu/1006", false, "batch-answer-full"), row("/mark/eu/1006", true),                           // left out, then opened
    row(MISSING, false, "not-fetched"),                                                                     // a record never fetched
  ];
  assert.deepEqual(recordsNeverDelivered(log).map((n) => [n.record_id, n.reasons]),
    [["/mark/eu/1003", ["batch-answer-full"]], ["/mark/eu/1004", ["not-fetched"]], ["/mark/eu/1005", ["batch-record-in-parts"]]]);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// The one decision asks the owner checks itself: it names the owner and the filings, the question is the owner check's
// own words, an identical question is asked once, and every answer the run holds is printed on its concern. Under a
// research replay nothing is sent. Invented names throughout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../run-record.mjs";
import { RESEARCH_REPLAY_FILE } from "../research-answers.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { composeOwnerQuery, ownerPayloadFile } from "../owner-use-check.mjs";
import { checksForConcern, heldOwnerCheck, ownerCheckRow, renderHeldCheck, withOwnerCheck } from "../decision-owner-checks.mjs";
import { concernRecordForDecision } from "../concern-record-run.mjs";
import { buildConcernRecord } from "../concern-record.mjs";

const SERVER = fileURLToPath(new URL("../engine/mcp/owner-check-server.mjs", import.meta.url));
const BAND = { enumerated: [
  { record_id: "/mark/eu/q1", mark_text: "QZORVAK", owner_name: "Birch Moor Ltd", classes: ["9", "42"] },
  { record_id: "/mark/eu/q2", mark_text: "QZORVAK PRO", owner_name: "Birch Moor Ltd", classes: ["9"] },
  { record_id: "/mark/eu/z1", mark_text: "ZELVORA", owner_name: "Cedar Holt Ltd", classes: ["25"] },
] };

function runDir(t, { replayAnswers = null } = {}) {
  const d = mkdtempSync(join(tmpdir(), "decision-owner-checks-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(driverDir(d), { recursive: true });
  const P = paths(d);
  writeFileSync(P.registerNamedBand, JSON.stringify(BAND));
  writeFileSync(P.searchPolicy, JSON.stringify({ web: { questionPreset: "pro-search" } }));
  if (replayAnswers) {
    const file = join(d, "..", `${join(d).split("/").pop()}-saved-answers.jsonl`);
    writeFileSync(file, replayAnswers.map((a) => JSON.stringify(a)).join("\n") + "\n");
    t.after(() => rmSync(file, { force: true }));
    writeFileSync(driverDir(d, RESEARCH_REPLAY_FILE), JSON.stringify({ answersFrom: file }));
  }
  return { d, P };
}

/** One call of the server's tool, as a stage makes it. */
function ask(dir, args) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, CLEAROTRON_BAND_RUN_DIR: dir, CLEAROTRON_GATHER_SESSION_KEY: "clearance-invented-run-concern-decision" };
    delete env.PERPLEXITY_API_KEY;
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env });
    child.stdout.setEncoding("utf8");
    let buf = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(null); }, 15000);
    child.stdout.on("data", (chunk) => {
      buf += chunk; let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        try {
          const m = JSON.parse(line);
          if (m.id === 2) { clearTimeout(timer); child.kill("SIGKILL"); resolve(JSON.parse(m.result.content[0].text)); }
        } catch { /* not ours */ }
      }
    });
    child.on("error", reject);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) + "\n");
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ask_owner_check", arguments: args } }) + "\n");
  });
}

test("the question is the owner check's own, built from the filings the decision names, in the register's spelling", () => {
  const { row } = ownerCheckRow({ owner: "birch moor ltd", recordIds: ["/mark/eu/q2", "/mark/eu/q1"] }, BAND);
  assert.equal(row.owner, "Birch Moor Ltd", "the owner was not written as the register writes it");
  assert.deepEqual(row.classes, [9, 42]);
  assert.deepEqual(row.filingMarks, [{ mark: "QZORVAK", classes: [9, 42] }, { mark: "QZORVAK PRO", classes: [9] }]);
  assert.match(composeOwnerQuery(row), /^What goods or services does the company "Birch Moor Ltd" actually sell or trade in\? /);
  assert.deepEqual(ownerCheckRow({ owner: "Birch Moor Ltd", recordIds: ["/mark/eu/none"] }, BAND), { refused: "not records of this run's register band: /mark/eu/none" });
  const web = ownerCheckRow({ owner: "Larch Field GmbH", recordIds: [] }, BAND).row;
  assert.equal(composeOwnerQuery(web), `What goods or services does the company "Larch Field GmbH" actually sell or trade in? Report what the business does today, with sources. If nothing can be established about this company, say so plainly.`);
});

test("an identical question is held whichever filings it was first asked with, and the record keeps one row per question", (t) => {
  const { d } = runDir(t);
  const { row } = ownerCheckRow({ owner: "Birch Moor Ltd", recordIds: ["/mark/eu/q1"] }, BAND);
  mkdirSync(join(d, "research"), { recursive: true });
  const asked = { ...row, query: composeOwnerQuery(row), preset: "pro-search", ok: true, payloadFile: ownerPayloadFile(row), source: "https://example.invalid/birch" };
  writeFileSync(join(d, "research", asked.payloadFile), "Birch Moor Ltd makes printers. https://example.invalid/birch");
  assert.equal(heldOwnerCheck([asked], row, { runDir: d, preset: "pro-search" })?.query, asked.query);
  assert.equal(heldOwnerCheck([asked], row, { runDir: d, preset: "deep-research" }), null, "a question at another depth was held");
  const twice = withOwnerCheck(withOwnerCheck(null, asked), { ...asked, source: "https://example.invalid/again" });
  assert.equal(twice.checks.length, 1);
  assert.equal(twice.checks[0].source, "https://example.invalid/again");
});

test("every answer the run holds is printed on the concern it bears on, by owner or by filing", () => {
  const checks = [
    { owner: "Birch Moor Ltd", recordIds: ["/mark/eu/q1"], ok: true, payloadFile: "owner-birch.md", source: "https://example.invalid/birch" },
    { owner: "Cedar Holt Ltd", recordIds: ["/mark/eu/z1"], ok: false, cause: "no result" },
  ];
  // A group's owners are the concern's aliases (concern-record.mjs); an owner is matched as the record keys it.
  const concern = { owner: { name: "Group of the register", aliases: ["BIRCH MOOR LTD"] }, evidence: { records: [{ uri: "/mark/eu/q2" }], groups: [] } };
  assert.deepEqual(checksForConcern(concern, checks).map((c) => c.owner), ["Birch Moor Ltd"], "an owner's check did not reach its concern");
  const byFiling = { owner: { name: "Someone Else", aliases: [] }, evidence: { records: [{ uri: "/mark/eu/z1" }], groups: [] } };
  assert.deepEqual(checksForConcern(byFiling, checks).map((c) => c.owner), ["Cedar Holt Ltd"]);
  assert.match(renderHeldCheck(checks[0], "Birch Moor Ltd makes printers."), /owner check on Birch Moor Ltd: Birch Moor Ltd makes printers\. \[source: https:\/\/example\.invalid\/birch\]/);
  assert.match(renderHeldCheck(checks[1]), /owner check on Cedar Holt Ltd: no answer — no result/);
});

test("under a replay the saved answer is given and recorded, a question the run never asked is not sent, and a held one is not asked again", async (t) => {
  const { row } = ownerCheckRow({ owner: "Birch Moor Ltd", recordIds: ["/mark/eu/q1"] }, BAND);
  const { d, P } = runDir(t, { replayAnswers: [{ task: composeOwnerQuery(row), text: "Birch Moor Ltd makes printers. https://example.invalid/birch", ts: "2026-12-01T00:00:00Z" }] });
  writeFileSync(P.concernRecord, JSON.stringify(buildConcernRecord({ scale: ["Low", "High"], records: [
    { uri: "/mark/eu/q1", owner: "Birch Moor Ltd", why: "a", status: "Registered" }, { uri: "/mark/eu/z1", owner: "Cedar Holt Ltd", why: "a", status: "Registered" }] })));
  const first = await ask(d, { owner: "Birch Moor Ltd", record_ids: ["/mark/eu/q1"] });
  assert.match(first.answer, /makes printers/);
  // Every reply names the id a ground cites the check by, on the concerns it bears on: answered, held or unanswered.
  assert.equal(first.cite, "A ground on owner:birch moor ltd cites this check as h1");
  const record = JSON.parse(readFileSync(P.ownerChecks, "utf8"));
  assert.equal(record.checks.length, 1);
  assert.equal(record.checks[0].ok, true);
  assert.equal(record.checks[0].query, composeOwnerQuery(row));
  assert.ok(existsSync(join(d, "research", record.checks[0].payloadFile)), "the answer was not kept where the writer's owner block reads it");
  const ledger = () => readFileSync(P.ownerCheck, "utf8").trim().split("\n").length;
  assert.equal(ledger(), 1);
  const again = await ask(d, { owner: "Birch Moor Ltd", record_ids: ["/mark/eu/q1"] });
  assert.equal(again.held, true, "a question the run holds an answer to was asked again");
  assert.equal(again.cite, "A ground on owner:birch moor ltd cites this check as h1");
  assert.equal(ledger(), 1);
  const unknown = await ask(d, { owner: "Cedar Holt Ltd", record_ids: ["/mark/eu/z1"] });
  assert.equal(unknown.answer, null);
  assert.match(unknown.unanswered, /replay: no saved answer/);
  assert.equal(unknown.cite, "A ground on owner:cedar holt ltd cites this check as h2");
  const after = JSON.parse(readFileSync(P.ownerChecks, "utf8"));
  assert.equal(after.checks.find((c) => c.owner === "Cedar Holt Ltd").notRun, true, "a question never sent was not recorded as never sent");
  assert.deepEqual(after.checks.map((c) => c.checkId), ["h1", "h2"]);
});

test("every decision dispatch prints the run's held answer on the concern it bears on, a re-decision's included", (t) => {
  const { d, P } = runDir(t);
  const concern = (key, name, uri) => ({ concernKey: key, owner: { name, aliases: [], identified: "register" },
    evidence: { pages: [], records: [{ id: "r1", uri, why: null, list: null, status: "registered", trademark: "QZORVAK" }], groups: [] },
    contrary: [], flags: [], coverage: [] });
  writeFileSync(P.concernRecord, JSON.stringify({ concerns: [concern("owner:birch moor ltd", "Birch Moor Ltd", "/mark/eu/q1"), concern("owner:cedar holt ltd", "Cedar Holt Ltd", "/mark/eu/z1")] }));
  mkdirSync(join(d, "research"), { recursive: true });
  const { row } = ownerCheckRow({ owner: "Birch Moor Ltd", recordIds: ["/mark/eu/q1"] }, BAND);
  const asked = { ...row, query: composeOwnerQuery(row), preset: "pro-search", ok: true, payloadFile: ownerPayloadFile(row), source: "https://example.invalid/birch" };
  writeFileSync(join(d, "research", asked.payloadFile), "Birch Moor Ltd makes printers.");
  writeFileSync(P.ownerChecks, JSON.stringify(withOwnerCheck(null, asked)));
  const whole = concernRecordForDecision(P).text;
  const block = (text, key) => text.slice(text.indexOf(`[${key}]`), (text.indexOf("\n\n", text.indexOf(`[${key}]`)) + 1 || text.length + 1) - 1);
  assert.match(block(whole, "owner:birch moor ltd"), /owner check on Birch Moor Ltd: Birch Moor Ltd makes printers\./);
  assert.doesNotMatch(block(whole, "owner:cedar holt ltd"), /owner check on/, "an answer was printed on a concern it does not bear on");
  assert.match(concernRecordForDecision(P, { only: ["owner:birch moor ltd"] }).text, /owner check on Birch Moor Ltd/, "a re-decision was not shown the answer");
});

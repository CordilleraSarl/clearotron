// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented filings, a temporary workspace, and an in-memory receiver.
import { settleNotice } from "./_watch-courier.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deliverNotices, markRouteSeen, noticeRecords, owedNotices, watchStatusLines } from "../notice-delivery.mjs";
import { paths } from "../run-record.mjs";
import { settleProgress } from "../outbox-backoff.mjs";
import { startWatch } from "../watch/watches.mjs";
import { afterCheck } from "../watch/filing-state.mjs";
import { noticePass, outboxName, WATCH_PACKETS } from "../watch/deliver.mjs";
import { deliveryTestFile, filingFile, load, receiptFile, save } from "../watch/store.mjs";
import { receipts } from "../watch/notices.mjs";

const at = (minute) => new Date(Date.UTC(2026, 0, 3, 0, minute)).toISOString();
const route = { CLEAROTRON_NOTICE_URL: "http://localhost/notices", CLEAROTRON_NOTICE_AUDIENCES: "operator" };
const first = "000000041", second = "000000042";
const office = "EU", source = "euipo", intervalMs = 3_600_000;
const good = (number, minute) => ({ ok: true, office, source, applicationNumber: number, statusKey: "PENDING", readAt: at(minute) });
const denied = { ok: false, kind: "denied" };
const operator = { role: "operator" };
const interrupted = "watch-checks-interrupted", recovered = "watch-checks-resumed";

function setAside(outbox, markers) {
  const dir = join(outbox, "quarantine");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "STUCK-ALERTS.jsonl"), markers.map((m) => JSON.stringify(m)).join("\n"));
}

function install(t, env = route) {
  const root = mkdtempSync(join(tmpdir(), "watch-operator-"));
  const outbox = join(root, "outbox");
  for (const [k, v] of Object.entries({ CLEAROTRON_WORK_DIR: root, CLEAROTRON_OUTBOX_DIR: outbox, CLEAROTRON_OUTBOX_NOPROGRESS_MAX: "5" })) {
    const before = process.env[k];
    process.env[k] = v;
    t.after(() => { if (before == null) delete process.env[k]; else process.env[k] = before; });
  }
  t.after(() => rmSync(root, { recursive: true, force: true }));
  markRouteSeen({ env, now: Date.parse(at(0)) });
  const posts = [], handed = [];
  const follow = async (number, account = "example-a") => {
    const who = { account, email: account + "@example.invalid", emailVerified: true, agent: "invented" };
    const r = await startWatch(root, who, { read: good(number, 0), now: at(0), intervalMs });
    assert.ok(r.started);
    return filingFile(root, r.started.filingKey);
  };
  const check = (file, minute, outcome = denied) => {
    save(file, afterCheck(load(file), outcome, { now: at(minute), intervalMs }).filing);
  };
  const pass = (minute, since = null) => noticePass(root, {
    now: at(minute), since, handOff: (name, packet) => handed.push({ name, packet }),
  });
  const send = (minute, outcome = "confirmed", serve = env) => deliverNotices({
    env: serve, queueDirs: [], now: () => Date.parse(at(minute)), post: async (_url, body, { deliveryId }) => {
      assert.equal(body.deliveryId, deliveryId);
      posts.push(body);
      return { outcome };
    },
  });
  return { root, outbox, follow, check, pass, send, posts, handed };
}

test("two workspaces, one shared filing and one other produce one count and a paired recovery, across passes", async (t) => {
  const { root, follow, check, pass, send, posts, handed } = install(t);
  const a = await follow(first);
  await follow(first, "example-b");
  const b = await follow(second, "example-b");
  check(a, 60);
  pass(60, at(0));
  assert.equal((await send(60)).sent, 0, "another filing on the source has yet to be tried");
  check(b, 80);
  pass(80, at(0));
  assert.equal((await send(80)).confirmed, 1);
  const fields = { office, source, reason: "key-refused", since: at(60), filings: 2 };
  assert.deepEqual(posts, [{ deliveryId: posts[0].deliveryId, kind: interrupted, audience: "operator", recipient: operator, at: at(60),
    fault: { kind: interrupted, ...fields, nextAction: "check-watch-source" } }]);
  assert.match(posts[0].deliveryId, /^[0-9a-f]{24}$/);
  assert.deepEqual(handed.map(({ packet }) => packet.filings.length).sort(), [1, 2], "each person gets only their own filings");
  assert.equal(receipts(root).length, 2, "the operator consumes no personal receipt");
  check(a, 120, good(first, 120));
  pass(120, at(0));
  assert.equal((await send(120)).sent, 0, "the second filing is still interrupted");
  assert.match(watchStatusLines()[0], /Checks interrupted/);
  check(b, 140, good(second, 140));
  pass(140, at(0));
  assert.equal((await send(140)).confirmed, 1);
  assert.deepEqual(posts[1], { deliveryId: posts[1].deliveryId, kind: recovered, audience: "operator", recipient: operator, at: at(140),
    fault: { kind: recovered, ...fields, resumedAt: at(140), nextAction: null } });
  assert.notEqual(posts[0].deliveryId, posts[1].deliveryId);
  assert.deepEqual(handed.map(({ packet }) => packet.kind).sort(), [interrupted, interrupted, recovered, recovered]);
  pass(150, at(0));
  assert.equal((await send(150)).sent, 0);
  assert.deepEqual(noticeRecords().map((r) => r.state), ["confirmed", "confirmed"]);
  const [opening, closing] = owedNotices({ queueDirs: [] });
  assert.equal(opening.eventKey.split("\0")[1], closing.eventKey.split("\0")[1]);
  check(a, 180);
  check(b, 181);
  pass(181);
  assert.equal((await send(181)).confirmed, 1);
  assert.equal(new Set(posts.map((n) => n.deliveryId)).size, 3, "a later interruption gets a new id");
});

test("without an operator route status carries the episode and adding the route later sends neither half", async (t) => {
  const env = { ...route, CLEAROTRON_NOTICE_AUDIENCES: "submitter" };
  const { root, follow, check, pass, send, posts, handed } = install(t, env);
  const status = () => execFileSync(process.execPath, [fileURLToPath(new URL("../../bin/status.mjs", import.meta.url))],
    { encoding: "utf8", env: { ...process.env, HOME: root, USERPROFILE: root, CLEAROTRON_NO_ENV_FILE: "1" } });
  const a = await follow(first);
  check(a, 60);
  pass(60);
  assert.equal((await send(60)).sent, 0);
  assert.equal((await send(61, "confirmed", {})).skipped, "no-route");
  // The approved operator line: the source by its board name, the board's time in UTC, and a refused key's reason.
  assert.ok(status().includes("  Watch · EUIPO: Checks interrupted 3 Jan 01:00 UTC · 1 filing · The office refused this installation's key. Change sources and keys in terminal setup.\n"),
    "status does not carry the approved interrupted line");
  assert.equal(handed.length, 0);
  markRouteSeen({ env: route, now: Date.parse(at(70)) });
  check(a, 120, good(first, 120));
  pass(120);
  assert.equal((await send(120, "confirmed", route)).sent, 0);
  assert.deepEqual(posts, []);
  const closed = status();
  assert.ok(closed.includes("  Watch · EUIPO: Checks resumed 3 Jan 02:00 UTC · 1 filing. Changes during the interruption may be missing.\n"),
    "status does not carry the approved resumed line");
  assert.doesNotMatch(closed, /Checks interrupted|check-watch-source|key-rejected|euipo|\d{4}-\d\d-\d\dT|000000041|example-a/);
});

test("a recovery waits for the receiver to confirm the interruption and both retry with stable ids", async (t) => {
  const { follow, check, pass, send, posts } = install(t);
  const a = await follow(first);
  check(a, 60);
  pass(60);
  await send(60, "failed");
  check(a, 61, good(first, 61));
  pass(61);
  assert.deepEqual(owedNotices({ queueDirs: [] }).map((n) => n.kind), [interrupted]);
  await send(61);
  await send(62, "failed");
  await send(63);
  assert.deepEqual(posts.map((p) => p.kind), [interrupted, interrupted, recovered, recovered]);
  assert.equal(posts[0].deliveryId, posts[1].deliveryId);
  assert.equal(posts[2].deliveryId, posts[3].deliveryId);
});

test("the hold ends after one interval and one pass, and a later filing cannot change an earlier id", async (t) => {
  const { follow, check, pass, send, posts } = install(t);
  const a = await follow(first), b = await follow(second);
  check(a, 60);
  pass(124);
  assert.equal((await send(124)).sent, 0);
  pass(125);
  assert.equal((await send(125)).sent, 1);
  check(b, 130);
  check(a, 131);
  pass(131);
  assert.equal((await send(131)).sent, 1);
  assert.deepEqual(posts.map((p) => p.fault.filings), [1, 1]);
  assert.notEqual(posts[0].deliveryId, posts[1].deliveryId);
});

test("two reasons from one source have separate episodes and each keeps its own start time", async (t) => {
  const { follow, check, pass, send, posts } = install(t);
  const a = await follow(first), b = await follow(second);
  check(a, 1500);
  check(b, 1500, { ok: false, kind: "temporary" });
  pass(1500);
  await send(1500);
  assert.deepEqual(posts.map(({ fault }) => [fault.reason, fault.since, fault.filings]).sort(),
    [["key-refused", at(1500), 1], ["no-valid-read", at(1440), 1]]);
});

test("after a restart, two interruptions of the same filing stay separate even if no notice pass ran between them", async (t) => {
  const { follow, check, pass, send, posts } = install(t);
  const a = await follow(first);
  check(a, 60);
  check(a, 120, good(first, 120));
  check(a, 180);
  pass(180);
  await send(180);
  pass(181);
  await send(181);
  assert.deepEqual(posts.map((p) => [p.kind, p.fault.since, p.fault.filings]),
    [[interrupted, at(60), 1], [interrupted, at(180), 1], [recovered, at(60), 1]]);
});

test("a Watch packet set aside after five wakes names the notice, then a confirmed send silences the alert", async (t) => {
  const { outbox, root, follow, check, pass, handed } = install(t);
  const a = await follow(first);
  check(a, 60);
  pass(60, at(0));
  const [{ name, packet }] = handed;
  const id = packet.deliveryId;
  save(join(outbox, name + ".pending"), packet);
  settleNotice(root, id, { outcome: "failed", now: at(61) });
  for (let i = 1; i <= 5; i++) {
    const wake = settleProgress("invented", Date.parse(at(61 + i)));
    assert.equal(wake.outcome, i === 5 ? "quarantine" : "stuck");
  }
  const alerts = () => owedNotices({ queueDirs: [] }).filter((n) => n.kind === "delivery-stuck");
  const [notice] = alerts();
  assert.deepEqual(notice.body.fault, { kind: "delivery-stuck", runId: null, deliveryId: id, notice: interrupted, strikes: 5, nextAction: "release-the-delivery" });
  assert.equal(notice.audience, "operator");
  assert.notEqual(notice.id, id);
  assert.equal(load(receiptFile(root, id)).state, "failed");
  assert.ok(existsSync(join(outbox, "quarantine", name + ".pending")));
  settleNotice(root, id, { outcome: "sent", messageId: "invented-proof", now: at(67) });
  assert.deepEqual(alerts(), []);
});

test("the marker identifies every Watch kind, with a matching receipt required to skip it", (t) => {
  const { root, outbox } = install(t);
  const markers = WATCH_PACKETS.map(({ kind }, i) => {
    const id = String(i + 1).repeat(24);
    return { ts: at(1), marker: outboxName({ id, kind }) + ".pending", kind: "unknown" };
  });
  setAside(outbox, markers);
  const alerts = () => owedNotices({ queueDirs: [] }).map((n) => n.body.fault.notice);
  save(deliveryTestFile(root), { id: "5".repeat(24), state: "verified" });
  assert.deepEqual(alerts(), ["watch-status-changed", interrupted, recovered, "watch-delivery-test", "watch-activity"]);
  save(deliveryTestFile(root), { id: "4".repeat(24), state: "verified" });
  assert.deepEqual(alerts(), ["watch-status-changed", interrupted, recovered, "watch-activity"]);
  const id = "5".repeat(24);
  save(receiptFile(root, id), { id, kind: "watch-activity", state: "sent" });
  assert.deepEqual(alerts(), ["watch-status-changed", interrupted, recovered]);
});

test("existing order, stopped run, stuck run and engine check event keys and delivery ids are byte-stable", (t) => {
  const { root, outbox } = install(t);
  const q = join(root, "queue"), run = join(root, "example", "session");
  for (const id of ["refused", "stopped"]) save(join(q, id + ".failed"), { id, profileKey: "example-a", forwarderEmail: "desk@example.invalid" });
  save(join(q, "refused.failed.result"), { failedStage: "pre-run" });
  save(join(q, "stopped.failed.result"), { failedStage: "example-stage", runDir: run });
  save(paths(run).failure, { failureId: "example-failure" });
  setAside(outbox, [{ marker: "example-run.pending", ts: at(1) }]);
  save(join(root, "engine-check", "mock.check.json"), { ok: false, lane: "configuration", alertedAt: at(2) });
  const rows = owedNotices({ queueDirs: [q] });
  const expected = {
    "order-refused": ["order", q, "refused"],
    "run-stopped": ["run", "example-session", "example-failure"],
    "delivery-stuck": ["stuck", "example-run.pending", at(1)],
    "engine-check-failed": ["engine", "mock", at(2)],
  };
  assert.deepEqual(rows.map((n) => [n.kind, n.audience]).sort(), [
    ["delivery-stuck", "operator"], ["engine-check-failed", "operator"], ["order-refused", "operator"],
    ["order-refused", "submitter"], ["run-stopped", "operator"], ["run-stopped", "submitter"],
  ]);
  for (const n of rows) {
    const key = expected[n.kind].join("\0");
    const who = n.audience === "operator" ? "operator" : ["submitter", "example-a", "", "desk@example.invalid"].join("\0");
    const id = createHash("sha256").update([key, n.audience, who].join("\0")).digest("hex").slice(0, 24);
    assert.deepEqual([n.eventKey, n.id], [key, id]);
  }
});

test("a check record status cannot read is said to be unreadable, never taken as no interruption", (t) => {
  const { root } = install(t);
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "operator-checks.json"), "{ not json");
  assert.deepEqual(watchStatusLines(root),
    ["· whether Watch checks are interrupted could not be determined — the check record was unreadable. This is not a report that checks are running."]);
});

test("a check that stopped for any reason but a refused key names no reason, and gives the operator the same action", (t) => {
  const { root } = install(t);
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "operator-checks.json"), JSON.stringify({ episodes: [
    { key: "k1", at: at(30), office: "US", source: "uspto-tsdr", reason: "no-valid-read", since: at(30), resumedAt: null, members: ["a", "b", "c"] }] }));
  assert.deepEqual(watchStatusLines(root),
    ["Watch · USPTO: Checks interrupted 3 Jan 00:30 UTC · 3 filings · Change sources and keys in terminal setup."]);
});

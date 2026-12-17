// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — a watch notice written to a temporary outbox and settled over the operations door; nothing is sent
//
// A WATCH NOTICE IS SETTLED BY ITS DELIVERY ID WITH THE SEND'S EVIDENCE, ONLY INSIDE ITS COMPANY, AND NEVER ACKNOWLEDGED.
//
// The packet reaches the outbox through the worker's own writer, a courier scoped to its company lists it, and
// mark_sent settles it: sent with a message id or an attestation and nothing less, failed keeping the packet for the
// next wake, uncertain taking it out. A courier outside the company is told what an unknown id is told. ack_event
// refuses a watch packet by its name. Every person, company and filing here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "watch-settle-"));
const OUTBOX = join(ROOT, "clearance-outbox");
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_OUTBOX_DIR", OUTBOX);
mkdirSync(OUTBOX, { recursive: true });
const accessFile = join(ROOT, "guest-list.json");
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", accessFile);
const allow = (run = true, organisation = "example") => writeFileSync(accessFile, JSON.stringify({
  tenants: { [organisation]: { accounts: ["example-studio"], users: { "anna@example.invalid": "*" } } },
  people: { "anna@example.invalid": { run } },
}));
allow();

const { claimDelivery, markSent, ackEvent, listOutboxEvents } = await import("../lib/ops.mjs");
const { filterByAccounts } = await import("../server.mjs");
const { writeOutboxPacket } = await import("../../driver/outbox.mjs");
const { startWatch } = await import("../../driver/watch/watches.mjs");
const { checkPass } = await import("../../driver/watch/checker.mjs");
const { noticePass, watchPairs } = await import("../../driver/watch/deliver.mjs");
const driverClaims = await import("../../driver/watch/delivery-claims.mjs");
const { withLockSync } = await import("../../driver/watch/store.mjs");
const { receipts } = await import("../../driver/watch/notices.mjs");
const { requestDeliveryTest, deliveryStatus, deliveryTestOf } = await import("../../driver/watch/delivery-test.mjs");
const { HOUR_MS } = await import("../../driver/watch/health.mjs");
const { structuredResult, outputSchemaFor } = await import("../lib/result-shapes.mjs");
const { AjvJsonSchemaValidator } = await import("@modelcontextprotocol/sdk/validation/ajv-provider.js");

const MINE = { kind: "ops", sub: "courier", accounts: ["example-studio"] };
const THEIRS = { kind: "ops", sub: "courier", accounts: ["other-example"] };
const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
const S = { A: ["APPLICATION_PUBLISHED", "2026-11-02"], B: ["OPPOSITION_PENDING", "2026-12-03"] };
mkdirSync(join(ROOT, "watching"), { recursive: true });
writeFileSync(join(ROOT, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));

/** One watched filing whose status changes once, handed to the outbox by the worker's own writer. */
async function oneNotice(number, home = { account: "example-studio", organisation: null }) {
  const who = { ...home, email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
  const read = { ok: true, office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", owners: [], classes: [],
    status: { text: S.A[0], code: S.A[0], date: S.A[1] }, statusKey: S.A[0], source: "euipo", readAt: at(0.5).toISOString(), officeRecord: null, history: null, limitations: [] };
  await startWatch(ROOT, who, { read, now: at(0.5), intervalMs: HOUR_MS });
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", statusCode: S.B[0], statusText: S.B[0], statusDate: S.B[1] }] }) };
  await checkPass(ROOT, { sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(2) });
  const before = new Set(readdirSync(OUTBOX));
  noticePass(ROOT, { now: at(2), handOff: writeOutboxPacket, outboxHas: (name) => existsSync(join(OUTBOX, `${name}.pending`)) });
  const file = readdirSync(OUTBOX).find((f) => !before.has(f) && f.startsWith("watch-"));
  assert.ok(file, "the notice reached the outbox");
  return { file, id: file.slice("watch-".length, "watch-".length + 24) };
}
const listed = (scope) => filterByAccounts(scope, "list_outbox_events", listOutboxEvents()).events.map((e) => e.file);
const claim = (deliveryId, scope = MINE, courier = "example-service") => {
  const result = claimDelivery({ deliveryId, courier }, { scope });
  assert.equal(result.claimed, true);
  assert.ok(result.claimToken);
  return { deliveryId, courier, claimToken: result.claimToken };
};
const stateOf = (id) => receipts(ROOT).find((r) => r.id === id)?.state;

test("a courier scoped to the notice's company lists it, and one scoped elsewhere does not", async () => {
  const { file } = await oneNotice("099999952");
  assert.ok(listed(MINE).includes(file));
  assert.ok(!listed(THEIRS).includes(file));
});

test("sent needs a message id or an attestation; with one the receipt reads sent and the packet leaves", async () => {
  const { file, id } = await oneNotice("099999971");
  const grant = claim(id);
  assert.throws(() => markSent({ ...grant, outcome: "sent", via: "email" }, { scope: MINE }), /message identifier or a written proof/);
  assert.throws(() => markSent({ ...grant, outcome: "sent", messageId: "invented-message-4" }, { scope: MINE }), /via is required/);
  assert.equal(stateOf(id), "pending");
  const r = markSent({ ...grant, outcome: "sent", via: "email", attestation: "the mail step reported the message accepted" }, { scope: MINE });
  assert.deepEqual([r.state, r.alreadySent, existsSync(join(OUTBOX, file))], ["sent", false, false]);
  assert.equal(markSent({ ...grant, outcome: "sent", via: "email", messageId: "x" }, { scope: MINE }).alreadySent, true, "a repeat is success");
});

test("failed keeps the packet for the next wake; uncertain takes it out", async () => {
  const one = await oneNotice("099999988");
  assert.equal(markSent({ ...claim(one.id), outcome: "failed", via: "whatsapp" }, { scope: MINE }).state, "failed");
  assert.ok(existsSync(join(OUTBOX, one.file)), "a failed send stays owed");
  assert.equal(markSent({ ...claim(one.id), outcome: "uncertain", via: "whatsapp" }, { scope: MINE }).state, "uncertain");
  assert.ok(!existsSync(join(OUTBOX, one.file)), "an uncertain send is never sent again blindly");
});

test("a courier outside the company is told what an unknown id is told, and nothing changes", async () => {
  const { file, id } = await oneNotice("099999911");
  const asUnknown = (() => { try { markSent({ deliveryId: "0".repeat(24), outcome: "sent", via: "email", messageId: "x" }, { scope: THEIRS }); } catch (e) { return e.message.replace("0".repeat(24), "<id>"); } })();
  const asForeign = (() => { try { markSent({ deliveryId: id, outcome: "sent", via: "email", messageId: "x" }, { scope: THEIRS }); } catch (e) { return e.message.replace(id, "<id>"); } })();
  assert.equal(asForeign, asUnknown);
  assert.deepEqual([stateOf(id), existsSync(join(OUTBOX, file))], ["pending", true]);
});

test("ack_event refuses a watch notice by its name, and still acknowledges every other event", async () => {
  const { file, id } = await oneNotice("099999922");
  assert.throws(() => ackEvent({ file }, { scope: MINE }), /settled by mark_sent/);
  assert.deepEqual([stateOf(id), existsSync(join(OUTBOX, file))], ["pending", true]);
  writeFileSync(join(OUTBOX, "intake-job-x.prerun-failed.pending"), JSON.stringify({ kind: "pre-run-failed", base: "job-x", account: "example-studio", organisation: null }));
  assert.equal(ackEvent({ file: "intake-job-x.prerun-failed.pending" }, { scope: MINE }).alreadyGone, false);
});

test("a run's settle is unchanged, and naming both a run and a notice is refused", () => {
  assert.throws(() => markSent({}), /runId is required/);
  assert.throws(() => markSent({ runId: "a-run", deliveryId: "0".repeat(24) }), /not both/);
});

test("every answer a watch settle gives matches the shape mark_sent declares, and says which outcome it recorded", async () => {
  const valid = new AjvJsonSchemaValidator().getValidator(outputSchemaFor("mark_sent"));
  const one = await oneNotice("099999933");
  const two = await oneNotice("099999944");
  let grant;
  const answers = [
    markSent({ ...claim(one.id), outcome: "failed", via: "email" }, { scope: MINE }),
    markSent({ ...(grant ??= claim(one.id)), outcome: "sent", via: "email", messageId: "invented-message-5" }, { scope: MINE }),
    markSent({ ...(grant ??= claim(one.id)), outcome: "sent", via: "email", messageId: "invented-message-5" }, { scope: MINE }),
    markSent({ ...claim(two.id), outcome: "uncertain", via: "email" }, { scope: MINE }),
  ].map((a) => structuredResult("mark_sent", a));
  assert.deepEqual(answers.map((a) => a.outcome), ["marked-failed", "marked-sent", "already-sent", "marked-uncertain"]);
  for (const a of answers) assert.equal(valid(a).valid, true, JSON.stringify(a));
});

test("a Generic notice is listed and settled by a courier scoped to Generic, and by no courier scoped elsewhere", async () => {
  const { file, id } = await oneNotice("099999955", { account: "generic", organisation: "example" });
  const GENERIC = { kind: "ops", sub: "courier", accounts: ["generic"] };
  assert.ok(listed(GENERIC).includes(file));
  assert.ok(!listed(THEIRS).includes(file));
  assert.throws(() => markSent({ deliveryId: id, outcome: "sent", via: "email", messageId: "x" }, { scope: THEIRS }), /no watch notice/);
  assert.equal(markSent({ ...claim(id, GENERIC), outcome: "sent", via: "email", messageId: "invented-message-6" }, { scope: GENERIC }).state, "sent");
});

const admin = { account: "example-studio", organisation: null, organisationName: "Rovimel Atelier", email: "admin@example.invalid", agent: "example-assistant" };

test("the read after a claim verifies the notice's route and current access without giving up the claim", async () => {
  const { id, file } = await oneNotice("099999963");
  const packet = () => filterByAccounts(MINE, "list_outbox_events", listOutboxEvents()).events.find((p) => p.deliveryId === id);
  const first = packet();
  assert.equal(first.recipient.email, "anna@example.invalid");
  assert.ok(first.title && first.line && first.sentence);
  const path = join(OUTBOX, file);
  const original = readFileSync(path, "utf8");
  const grant = claim(id);
  assert.deepEqual(packet(), first);
  try {
    allow(false);
    assert.equal(packet(), undefined);
    rmSync(accessFile);
    assert.equal(packet(), undefined);
    assert.equal(stateOf(id), "pending");
    allow();
    assert.deepEqual(packet(), first);
    for (const recipient of [{ ...first.recipient, email: "other@example.invalid" }, { ...first.recipient, account: "other-example" }]) {
      writeFileSync(path, JSON.stringify({ ...JSON.parse(original), recipient }));
      assert.equal(packet(), undefined);
    }
    rmSync(path);
    assert.equal(packet(), undefined);
  } finally { allow(); writeFileSync(path, original); }
  assert.equal(claimDelivery({ deliveryId: id, courier: "other" }, { scope: MINE }).claimed, false);
  assert.equal(markSent({ ...grant, outcome: "failed", via: "email" }, { scope: MINE }).state, "failed");
});

test("the second read keeps the administrator test's supplied words and rejects a different address", () => {
  const { test: t } = requestDeliveryTest(ROOT, admin, { now: at(2), handOff: writeOutboxPacket });
  const packet = () => filterByAccounts(MINE, "list_outbox_events", listOutboxEvents()).events.find((p) => p.deliveryId === t.id);
  const first = packet();
  const grant = claim(t.id);
  const current = packet();
  assert.deepEqual(current, first);
  assert.deepEqual([current.to, current.title, current.line, current.sentence], [admin.email, "Test notification",
    admin.organisationName, `Watch notifications for ${admin.organisationName} will arrive like this.`]);
  const path = join(OUTBOX, current.file);
  const original = readFileSync(path, "utf8");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(original), to: "other@example.invalid" }));
  assert.equal(packet(), undefined);
  writeFileSync(path, original);
  assert.equal(markSent({ ...grant, outcome: "failed", via: "email" }, { scope: MINE }).state, "failed");
});

test("a test without a company is two lines and only an installation-wide courier can see and settle it", () => {
  const all = { kind: "ops", sub: "courier", accounts: "*" };
  const { test: t } = requestDeliveryTest(ROOT, { ...admin, account: null, organisationName: null }, { now: at(2), handOff: writeOutboxPacket });
  const packet = filterByAccounts(all, "list_outbox_events", listOutboxEvents()).events.find((p) => p.deliveryId === t.id);
  assert.deepEqual([packet.to, packet.title, packet.sentence, packet.unworded],
    [admin.email, "Test notification", "Watch notifications will arrive like this.", []]);
  assert.equal(Object.hasOwn(packet, "line"), false);
  assert.ok(!listed(MINE).includes(packet.file));
  const proof = { ...claim(t.id, all), outcome: "sent", via: "email", messageId: "invented-test-confirmation" };
  assert.throws(() => markSent(proof, { scope: MINE }), /no watch notice/);
  assert.equal(markSent(proof, { scope: all }).alreadySent, false);
  assert.equal(markSent(proof, { scope: all }).alreadySent, true);
  assert.ok(!listed(all).includes(packet.file));
});

test("an administrator's delivery test is listed, settled and refused exactly as a notice is, inside its company", async () => {
  const before = new Set(readdirSync(OUTBOX));
  const { test: t } = requestDeliveryTest(ROOT, admin, { now: at(3), handOff: writeOutboxPacket });
  const file = readdirSync(OUTBOX).find((f) => !before.has(f));
  assert.equal(file, `watch-${t.id}.delivery-test.pending`);
  assert.ok(listed(MINE).includes(file));
  assert.ok(!listed(THEIRS).includes(file));
  assert.throws(() => ackEvent({ file }, { scope: MINE }), /settled by mark_sent/);
  assert.throws(() => markSent({ deliveryId: t.id, outcome: "sent", via: "email", messageId: "x" }, { scope: THEIRS }), /no watch notice/);
  const grant = claim(t.id);
  assert.throws(() => markSent({ ...grant, outcome: "sent", via: "email" }, { scope: MINE }), /message identifier or a written proof/);
  const since = deliveryStatus(ROOT).since;
  const r = markSent({ ...grant, outcome: "sent", via: "email", messageId: "invented-test-7" }, { scope: MINE });
  assert.deepEqual([r.state, r.alreadySent], ["sent", false]);
  const shaped = structuredResult("mark_sent", r);
  assert.equal(new AjvJsonSchemaValidator().getValidator(outputSchemaFor("mark_sent"))(shaped).valid, true, JSON.stringify(shaped));
  assert.equal(existsSync(join(OUTBOX, file)), false, "a sent test leaves the outbox");
  assert.deepEqual([deliveryStatus(ROOT).state, deliveryStatus(ROOT).since], ["verified", since], "notices already running keep their start");
});

test("a failed test's packet leaves the outbox when the administrator repeats the test, so nothing re-sends it", async () => {
  const removePacket = (name) => rmSync(join(OUTBOX, `${name}.pending`), { force: true });
  const first = requestDeliveryTest(ROOT, admin, { now: at(5), handOff: writeOutboxPacket, removePacket }).test;
  const firstFile = `watch-${first.id}.delivery-test.pending`;
  markSent({ ...claim(first.id), outcome: "failed", via: "email" }, { scope: MINE });
  assert.ok(listed(MINE).includes(firstFile), "a failed test stays for the delivery service to see");
  const second = requestDeliveryTest(ROOT, admin, { now: at(6), handOff: writeOutboxPacket, removePacket }).test;
  assert.ok(!listed(MINE).includes(firstFile), "the repeat takes the failed one out");
  assert.ok(listed(MINE).includes(`watch-${second.id}.delivery-test.pending`));
});

test("one claim before submission, even for the same name, and only its authenticated key can confirm", async () => {
  const { id } = await oneNotice("099999956");
  const args = { deliveryId: id, courier: "example-service" };
  const scope = { ...MINE, jti: "invented-first" };
  const other = { ...MINE, jti: "invented-second" };
  const listedBefore = [scope, other].map((s) => listed(s).some((file) => file.includes(id)));
  assert.deepEqual(listedBefore, [true, true]);
  assert.throws(() => claimDelivery(args, { scope: THEIRS }), /no watch notice/);
  assert.throws(() => claimDelivery(args, { scope: { ...scope, verbs: ["claim_delivery"] } }), /requires mark_sent/);
  assert.throws(() => claimDelivery(args, { scope: { ...scope, verbs: ["mark_sent"] } }), /verb-scoped/);
  assert.throws(() => claimDelivery({ ...args, courier: " " }, { scope }), /courier/);
  const contenders = [scope, other, scope].map((s) => claimDelivery(args, { scope: s }));
  const submitted = contenders.filter((c) => c.claimed);
  assert.equal(submitted.length, 1);
  const [winner, lost, repeated] = contenders;
  assert.equal(winner.claimed, true);
  assert.deepEqual(lost, { ok: true, deliveryId: id, claimed: false });
  assert.deepEqual(repeated, lost);
  assert.deepEqual(claimDelivery({ ...args, courier: "different-service" }, { scope: other }), lost);
  const receipt = receipts(ROOT).find((r) => r.id === id);
  assert.equal(Date.parse(winner.expiresAt) - Date.parse(receipt.claim.claimedAt), 65 * 60_000);
  assert.ok(!JSON.stringify([receipt, listOutboxEvents()]).includes(winner.claimToken));
  const proof = { ...args, outcome: "sent", via: "email", messageId: "invented-acceptance" };
  assert.throws(() => markSent(proof, { scope }), /current delivery claim/);
  proof.claimToken = winner.claimToken;
  assert.throws(() => markSent(proof, { scope: other }), /current delivery claim/);
  assert.throws(() => markSent(proof, { scope: { ...scope, sub: "different" } }), /current delivery claim/);
  assert.throws(() => markSent({ ...proof, courier: "different-service" }, { scope }), /current delivery claim/);
  assert.equal(markSent(proof, { scope }).alreadySent, false);
  assert.equal(markSent(proof, { scope }).alreadySent, true);
  assert.deepEqual(claimDelivery(args, { scope }), lost);
  assert.equal(receipts(ROOT).find((r) => r.id === id).attempts.length, 1);
});

test("only proved rejection opens a fresh attempt and old proof cannot supersede the winner", async () => {
  const { id } = await oneNotice("099999957");
  const first = { ...claim(id), via: "email", outcome: "failed" };
  assert.equal(markSent(first, { scope: MINE }).state, "failed");
  assert.equal(markSent(first, { scope: MINE }).state, "failed");
  const second = { ...claim(id), via: "email", outcome: "sent", messageId: "invented-retry" };
  assert.ok(first.claimToken !== second.claimToken);
  assert.throws(() => markSent(first, { scope: MINE }), /current delivery claim/);
  assert.equal(markSent(second, { scope: MINE }).state, "sent");
  assert.throws(() => markSent(first, { scope: MINE }), /current delivery claim/);
  assert.equal(stateOf(id), "sent");
});

test("a lost response becomes uncertain at 65 minutes and no other sender can submit", async () => {
  const { id, file } = await oneNotice("099999958");
  const first = claim(id);
  const { expiresAt } = receipts(ROOT).find((r) => r.id === id).claim;
  const again = () => claimDelivery({ deliveryId: id, courier: "second" }, { scope: MINE });
  const pass = (ms) => noticePass(ROOT, { now: new Date(ms), handOff: writeOutboxPacket,
    removePacket: (name) => rmSync(join(OUTBOX, name + ".pending"), { force: true }) });
  pass(Date.parse(expiresAt) - 1);
  assert.equal(stateOf(id), "pending");
  assert.equal(again().claimed, false);
  pass(Date.parse(expiresAt));
  assert.equal(stateOf(id), "uncertain");
  assert.equal(existsSync(join(OUTBOX, file)), false);
  assert.equal(again().claimed, false);
  assert.throws(() => markSent({ ...first, outcome: "failed", via: "email" }, { scope: MINE }), /attempt has ended/);
  assert.equal(stateOf(id), "uncertain");
  assert.equal(again().claimed, false);
});

test("withdrawal removes an in-flight claim's authority, even after access returns", async () => {
  const { id } = await oneNotice("099999959");
  const first = claim(id);
  noticePass(ROOT, { now: new Date(), mayFollow: () => false, handOff: writeOutboxPacket,
    removePacket: (name) => rmSync(join(OUTBOX, name + ".pending"), { force: true }) });
  noticePass(ROOT, { now: new Date(), mayFollow: () => true, handOff: writeOutboxPacket });
  assert.equal(stateOf(id), "saved");
  assert.equal(claimDelivery({ deliveryId: id, courier: "another" }, { scope: MINE }).claimed, false);
  assert.throws(() => markSent({ ...first, outcome: "failed", via: "email" }, { scope: MINE }), /current delivery claim/);
});

test("an expired test is unverified and unclaimable until an administrator asks for a new test", () => {
  const removePacket = (name) => rmSync(join(OUTBOX, name + ".pending"), { force: true });
  const request = (who = admin) => requestDeliveryTest(ROOT, who, { handOff: writeOutboxPacket, removePacket, reusePending: true });
  const id = request().test.id;
  const { claimDelivery: acquire } = driverClaims;
  const result = acquire(ROOT, id, { test: true, caller: { courier: "first" }, now: new Date(Date.now() - 66 * 60_000),
    outboxHas: () => true, removePacket });
  assert.equal(result.claimed, true);
  assert.equal(claimDelivery({ deliveryId: id, courier: "second" }, { scope: MINE }).claimed, false);
  assert.equal(deliveryTestOf(ROOT, id).settled.outcome, "uncertain");
  assert.equal(deliveryStatus(ROOT).state, "unverified");
  assert.ok(!listed(MINE).some((file) => file.includes(id)));
  const fresh = request().test;
  assert.notEqual(fresh.id, id);
  const grant = claim(fresh.id);
  assert.equal(request().test.id, fresh.id);
  assert.equal(request({ ...admin, email: "other@example.invalid" }).busy, true);
  assert.equal(claimDelivery({ deliveryId: fresh.id, courier: "other" }, { scope: MINE }).claimed, false);
  const proof = { ...grant, outcome: "sent", via: "email", messageId: "invented-repeat" };
  assert.equal(markSent(proof, { scope: MINE }).state, "sent");
  assert.equal(markSent(proof, { scope: MINE }).alreadySent, true);
});

test("a second process cannot steal the receipt lock before its owner's pid is written", () => {
  const file = join(ROOT, "example-receipt.json");
  writeFileSync(file + ".lock", "");
  assert.equal(withLockSync(file, () => assert.fail("second writer"), { waitMs: 0 }).busy, true);
  rmSync(file + ".lock");
  assert.equal(withLockSync(file, () => "available", { waitMs: 0 }), "available");
});

test("simultaneous pickups from separate workers permit exactly one submission", async () => {
  const { Worker } = await import("node:worker_threads");
  const { id } = await oneNotice("099999960");
  const signal = new SharedArrayBuffer(4);
  const url = new URL("../../driver/watch/delivery-claims.mjs", import.meta.url).href;
  const contenders = Array.from({ length: 6 }, () => new Worker(`
    const { parentPort, workerData: { root, id, url, signal } } = require("node:worker_threads");
    import(url).then(({ claimDelivery }) => {
      parentPort.postMessage("ready");
      Atomics.wait(new Int32Array(signal), 0, 0, 5000);
      const result = claimDelivery(root, id, { caller: { courier: "same" }, outboxHas: () => true, removePacket: () => {} });
      parentPort.postMessage(result.claimed ? "submitted" : result.claimed === false ? "skipped" : "unexpected");
    });
  `, { eval: true, workerData: { root: ROOT, id, url, signal } }));
  const receive = (worker) => new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("message", resolve);
  });
  const ready = await Promise.all(contenders.map(receive));
  assert.ok(ready.every((message) => message === "ready"));
  const results = Promise.all(contenders.map(receive));
  Atomics.store(new Int32Array(signal), 0, 1);
  Atomics.notify(new Int32Array(signal), 0);
  assert.deepEqual((await results).sort(), ["skipped", "skipped", "skipped", "skipped", "skipped", "submitted"]);
});

test("current access is checked on pickup and retry, and unreadable grants preserve the packet", async () => {
  const { id, file } = await oneNotice("099999961");
  const tryClaim = () => claimDelivery({ deliveryId: id, courier: "service" }, { scope: MINE });
  try {
    rmSync(accessFile);
    assert.equal(tryClaim().claimed, false);
    writeFileSync(accessFile, "{");
    assert.equal(tryClaim().claimed, false);
    assert.equal(stateOf(id), "pending");
    assert.ok(existsSync(join(OUTBOX, file)));
    allow();
    const grant = claim(id);
    markSent({ ...grant, outcome: "failed", via: "email" }, { scope: MINE });
    allow(false);
    assert.equal(tryClaim().claimed, false);
    assert.equal(stateOf(id), "saved");
    assert.equal(existsSync(join(OUTBOX, file)), false);
    allow();
    assert.equal(tryClaim().claimed, false);
    const { watch } = watchPairs(ROOT).pairs.find((pair) => pair.watch.number === "099999961");
    assert.deepEqual([watch.state, watch.stopReason], ["stopped", "access-lost"]);
  } finally { allow(); }
});

test("a move to another organisation before the first pickup withdraws a Generic notice", async () => {
  const { id, file } = await oneNotice("099999962", { account: "generic", organisation: "example" });
  try {
    allow(true, "different");
    const result = claimDelivery({ deliveryId: id, courier: "service" }, { scope: { ...MINE, accounts: ["generic"] } });
    assert.equal(result.claimed, false);
    assert.equal(stateOf(id), "saved");
    assert.ok(!existsSync(join(OUTBOX, file)));
  } finally { allow(); }
});

test("A mixed notice always offers the ordinary status. Proof covers activity only on an explicit matching claim", async () => {
  const { filingFile, load, save } = await import("../../driver/watch/store.mjs");
  const pass = (activityNotices) => noticePass(ROOT, {
    now: new Date(), activityNotices, handOff: writeOutboxPacket, outboxHas: (name) => existsSync(join(OUTBOX, name + ".pending")),
  });
  const who = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
  const ops = { scope: MINE }, courier = "example-service";
  for (const [i, mode] of ["ordinary", "both", "off", "failed", "changed", "in-flight"].entries()) {
    const number = "0999998" + i;
    const read = { ok: true, office: "US", applicationNumber: number, mark: "Example", source: "uspto-tsdr",
      statusKey: "630", status: { text: "Filed", code: "630", date: "2026-12-01" }, readAt: at(1).toISOString() };
    const { started } = await startWatch(ROOT, who, { read, now: at(1), intervalMs: HOUR_MS });
    const file = filingFile(ROOT, started.filingKey), filing = load(file);
    const owedTo = [started.id], part = "us-prosecution";
    filing.events.push({ at: at(2).toISOString(), seq: ++filing.seq, owedTo, kind: "change", from: { text: "Filed" }, to: { text: "Examined" } });
    filing.events.push({ at: at(2).toISOString(), seq: ++filing.seq, owedTo, kind: "activity", part, entries: ["row"] });
    filing.activity = { [part]: { entries: [{ key: "row", firstSeq: filing.seq, text: "Amendment" }] } };
    save(file, filing);
    pass(true);
    const offered = () => listOutboxEvents().events.find((p) => p.values?.applicationNumber === number);
    const packet = offered();
    assert.equal(packet.kind, "watch-status-changed");
    assert.equal(packet.activity.filings[0].entries[0].text, "Amendment");
    const { deliveryId } = packet, activityDeliveryId = packet.activity.deliveryId;
    assert.notEqual(activityDeliveryId, deliveryId);
    const request = { deliveryId, courier, activityDeliveryId };
    assert.equal(claimDelivery({ ...request, activityDeliveryId: deliveryId }, ops).claimed, false);
    if (mode === "failed") {
      const first = claimDelivery(request, ops);
      assert.equal(first.activityDeliveryId, activityDeliveryId);
      assert.equal(markSent({ ...first, courier, via: "email", outcome: "failed" }, ops).state, "failed");
    }
    if (mode === "off" || mode === "failed") pass(false);
    if (mode === "changed") {
      packet.activity.filings[0].entries[0].text = "Different entry";
      writeFileSync(join(OUTBOX, packet.file), JSON.stringify(packet));
    }
    if (["off", "failed", "changed"].includes(mode)) {
      assert.equal(offered().activity, undefined);
      assert.equal(claimDelivery(request, ops).claimed, false);
      assert.equal(offered().deliveryId, deliveryId);
    }
    const both = mode === "both" || mode === "in-flight";
    const grant = claimDelivery(both ? request : { deliveryId, courier }, ops);
    assert.equal(grant.claimed, true);
    assert.equal(grant.activityDeliveryId, both ? activityDeliveryId : undefined);
    if (mode === "in-flight") pass(false);
    assert.equal(offered().title, packet.title);
    if (both) assert.deepEqual(offered().activity, packet.activity);
    assert.equal(claimDelivery(request, ops).claimed, false);
    const proof = { deliveryId, courier, claimToken: grant.claimToken, outcome: "sent", via: "email", messageId: "example-" + i };
    assert.equal(markSent(proof, ops).state, "sent");
    assert.equal(markSent({ ...proof, activityDeliveryId }, ops).alreadySent, true);
    assert.equal(stateOf(deliveryId), "sent");
    assert.equal(stateOf(activityDeliveryId), both ? "sent" : "saved");
    assert.equal(receipts(ROOT).find((r) => r.id === activityDeliveryId).sent?.messageId, both ? proof.messageId : undefined);
    pass(true);
    assert.equal(offered(), undefined);
    assert.equal(claimDelivery(request, ops).claimed, false);
    assert.equal(receipts(ROOT).filter((r) => r.watches.includes(started.id)).length, 2);
  }
});

test("Only a matching activity claim may send a standalone notice, with the supplied rows and gaps unchanged", async () => {
  const { recordNotices } = await import("../../driver/watch/notices.mjs");
  const deliveryId = "facade".repeat(4), kind = "watch-activity", account = "example-studio";
  const recipient = { account, organisation: null, email: "anna@example.invalid" };
  const notice = { id: deliveryId, kind, recipient, watches: [], events: [], deliverable: true };
  const packet = { deliveryId, kind, account, recipient, title: "Example · New activity", filings: [{
    line: "Example · US 00000011", lines: [{ text: "2 Dec 2032 · Amendment" }], coverage: [], displayLinks: [],
  }] };
  const handOff = (id, value) => writeOutboxPacket("watch-" + id + ".activity", value);
  recordNotices(ROOT, [notice], { now: new Date(), packetOf: () => packet, handOff });
  const ops = { scope: MINE }, courier = "example-courier", alone = { deliveryId, courier };
  const both = { ...alone, activityDeliveryId: deliveryId };
  const offered = () => listOutboxEvents().events.find((p) => p.deliveryId === deliveryId);
  assert.equal(offered().title, packet.title);
  assert.equal(claimDelivery(alone, ops).claimed, false);
  assert.equal(claimDelivery({ ...alone, activityDeliveryId: "a".repeat(24) }, ops).claimed, false);
  assert.throws(() => claimDelivery(both, { scope: THEIRS }), /no watch notice/);
  const tampered = structuredClone(packet);
  tampered.filings[0].coverage.push("Board entries not checked for 1 Dec 2032.");
  handOff(deliveryId, tampered);
  assert.equal(offered(), undefined);
  assert.equal(claimDelivery(both, ops).claimed, false);
  handOff(deliveryId, packet);
  const win = claimDelivery(both, ops);
  assert.equal(win.claimed, true);
  assert.equal(win.activityDeliveryId, deliveryId);
  assert.equal(claimDelivery(both, ops).claimed, false);
  assert.deepEqual(offered().filings, packet.filings);
  const proof = { ...alone, via: "email", claimToken: win.claimToken, messageId: "example-proof", outcome: "sent" };
  assert.equal(markSent(proof, ops).state, "sent");
  assert.equal(markSent(proof, ops).alreadySent, true);
  assert.equal(offered(), undefined);
});

test("the stdio client accepts the complete delivery exchange for status, activity and both together", async (t) => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { fileURLToPath } = await import("node:url");
  const { filingFile, load, save } = await import("../../driver/watch/store.mjs");
  const { afterCheck } = await import("../../driver/watch/filing-state.mjs");
  const client = new Client({ name: "example-courier", version: "1" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL("../server.mjs", import.meta.url))], stderr: "ignore",
    env: { ...process.env, TRADEMARK_MCP_AUDIT_LOG: join(ROOT, "courier-audit.jsonl") },
  }));
  // Listing the tools first makes the SDK validate each structured reply against the advertised schema.
  const { tools } = await client.listTools();
  for (const name of ["list_outbox_events", "claim_delivery", "mark_sent"]) assert.ok(tools.find((tool) => tool.name === name)?.outputSchema);
  const valid = new AjvJsonSchemaValidator().getValidator(tools.find((tool) => tool.name === "claim_delivery").outputSchema);
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError && result.structuredContent, name);
    return result.structuredContent;
  };
  const who = { account: "example-studio", email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
  const courier = "example-courier";
  for (const [i, mode] of ["status", "activity", "mixed"].entries()) {
    const number = "0888800" + i;
    const read = { ok: true, office: "US", applicationNumber: number, mark: "Example", source: "uspto-tsdr",
      statusKey: "630", status: { text: "Filed", code: "630" }, readAt: at(1).toISOString(),
      activity: [{ part: "us-documents", complete: true, entries: [] }] };
    const { started } = await startWatch(ROOT, who, { read, now: at(1), intervalMs: HOUR_MS });
    const file = filingFile(ROOT, started.filingKey);
    const next = { ...read, readAt: at(2).toISOString() };
    if (mode !== "activity") Object.assign(next, { statusKey: "640", status: { text: "Examined", code: "640" } });
    if (mode !== "status") next.activity = [{ part: "us-documents", complete: true, entries: [{ text: "Amendment" }] }];
    save(file, afterCheck(load(file), next, { now: at(2), intervalMs: HOUR_MS }).filing);
    noticePass(ROOT, { now: at(2), activityNotices: true, handOff: writeOutboxPacket });
    const offered = async () => (await call("list_outbox_events")).events.find((p) =>
      p.values?.applicationNumber === number || p.filings?.some((f) => f.applicationNumber === number));
    const packet = await offered();
    assert.equal(packet.kind, mode === "activity" ? "watch-activity" : "watch-status-changed");
    const { deliveryId } = packet;
    const activityDeliveryId = mode === "activity" ? deliveryId : packet.activity?.deliveryId;
    if (mode === "mixed") assert.ok(activityDeliveryId && activityDeliveryId !== deliveryId);
    if (mode === "status") assert.equal(activityDeliveryId, undefined);
    const request = { deliveryId, courier, ...(activityDeliveryId ? { activityDeliveryId } : {}) };
    const grant = await call("claim_delivery", request);
    assert.equal(grant.outcome, "claimed");
    assert.equal(grant.activityDeliveryId, activityDeliveryId);
    assert.ok(grant.claimToken);
    assert.equal(valid({ ...grant, activityDeliveryId: "x".repeat(24) }).valid, false);
    assert.equal(valid({ ...grant, activityDeliveryId: "a".repeat(23) }).valid, false);
    assert.equal(valid({ ...grant, unexpected: true }).valid, false);
    assert.deepEqual(await offered(), packet);
    const denied = await call("claim_delivery", request);
    assert.equal(denied.outcome, "not-claimed");
    assert.ok(!Object.hasOwn(denied, "activityDeliveryId") && !Object.hasOwn(denied, "claimToken"));
    assert.equal(valid({ ...denied, activityDeliveryId: deliveryId }).valid, false);
    const proof = { deliveryId, courier, claimToken: grant.claimToken, outcome: "sent", via: "email", messageId: "example-proof-" + i };
    assert.equal((await call("mark_sent", proof)).outcome, "marked-sent");
    assert.equal((await call("mark_sent", proof)).outcome, "already-sent");
    assert.equal(await offered(), undefined);
    if (activityDeliveryId) assert.equal(stateOf(activityDeliveryId), "sent");
  }
});

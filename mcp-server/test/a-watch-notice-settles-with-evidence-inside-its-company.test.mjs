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
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "watch-settle-"));
const OUTBOX = join(ROOT, "clearance-outbox");
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_OUTBOX_DIR", OUTBOX);
mkdirSync(OUTBOX, { recursive: true });

const { markSent, ackEvent, listOutboxEvents } = await import("../lib/ops.mjs");
const { filterByAccounts } = await import("../server.mjs");
const { writeOutboxPacket } = await import("../../driver/outbox.mjs");
const { startWatch } = await import("../../driver/watch/watches.mjs");
const { checkPass } = await import("../../driver/watch/checker.mjs");
const { noticePass } = await import("../../driver/watch/deliver.mjs");
const { receipts } = await import("../../driver/watch/notices.mjs");
const { requestDeliveryTest, deliveryStatus } = await import("../../driver/watch/delivery-test.mjs");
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
const stateOf = (id) => receipts(ROOT).find((r) => r.id === id)?.state;

test("a courier scoped to the notice's company lists it, and one scoped elsewhere does not", async () => {
  const { file } = await oneNotice("099999952");
  assert.ok(listed(MINE).includes(file));
  assert.ok(!listed(THEIRS).includes(file));
});

test("sent needs a message id or an attestation; with one the receipt reads sent and the packet leaves", async () => {
  const { file, id } = await oneNotice("099999971");
  assert.throws(() => markSent({ deliveryId: id, outcome: "sent", via: "email" }, { scope: MINE }), /message identifier or a written proof/);
  assert.throws(() => markSent({ deliveryId: id, outcome: "sent", messageId: "invented-message-4" }, { scope: MINE }), /via is required/);
  assert.equal(stateOf(id), "pending");
  const r = markSent({ deliveryId: id, outcome: "sent", via: "email", attestation: "the mail step reported the message accepted" }, { scope: MINE });
  assert.deepEqual([r.state, r.alreadySent, existsSync(join(OUTBOX, file))], ["sent", false, false]);
  assert.equal(markSent({ deliveryId: id, outcome: "sent", via: "email", messageId: "x" }, { scope: MINE }).alreadySent, true, "a repeat is success");
});

test("failed keeps the packet for the next wake; uncertain takes it out", async () => {
  const one = await oneNotice("099999988");
  assert.equal(markSent({ deliveryId: one.id, outcome: "failed", via: "whatsapp" }, { scope: MINE }).state, "failed");
  assert.ok(existsSync(join(OUTBOX, one.file)), "a failed send stays owed");
  assert.equal(markSent({ deliveryId: one.id, outcome: "uncertain", via: "whatsapp" }, { scope: MINE }).state, "uncertain");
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
  const answers = [
    markSent({ deliveryId: one.id, outcome: "failed", via: "email" }, { scope: MINE }),
    markSent({ deliveryId: one.id, outcome: "sent", via: "email", messageId: "invented-message-5" }, { scope: MINE }),
    markSent({ deliveryId: one.id, outcome: "sent", via: "email", messageId: "invented-message-5" }, { scope: MINE }),
    markSent({ deliveryId: two.id, outcome: "uncertain", via: "email" }, { scope: MINE }),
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
  assert.equal(markSent({ deliveryId: id, outcome: "sent", via: "email", messageId: "invented-message-6" }, { scope: GENERIC }).state, "sent");
});

const admin = { account: "example-studio", organisation: null, organisationName: "Rovimel Atelier", email: "admin@example.invalid", agent: "example-assistant" };

test("a test without a company is two lines and only an installation-wide courier can see and settle it", () => {
  const all = { kind: "ops", sub: "courier", accounts: "*" };
  const { test: t } = requestDeliveryTest(ROOT, { ...admin, account: null, organisationName: null }, { now: at(2), handOff: writeOutboxPacket });
  const packet = filterByAccounts(all, "list_outbox_events", listOutboxEvents()).events.find((p) => p.deliveryId === t.id);
  assert.deepEqual([packet.to, packet.title, packet.sentence, packet.unworded],
    [admin.email, "Test notification", "Watch notifications will arrive like this.", []]);
  assert.equal(Object.hasOwn(packet, "line"), false);
  assert.ok(!listed(MINE).includes(packet.file));
  const proof = { deliveryId: t.id, outcome: "sent", via: "email", messageId: "invented-test-confirmation" };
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
  assert.throws(() => markSent({ deliveryId: t.id, outcome: "sent", via: "email" }, { scope: MINE }), /message identifier or a written proof/);
  const since = deliveryStatus(ROOT).since;
  const r = markSent({ deliveryId: t.id, outcome: "sent", via: "email", messageId: "invented-test-7" }, { scope: MINE });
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
  markSent({ deliveryId: first.id, outcome: "failed", via: "email" }, { scope: MINE });
  assert.ok(listed(MINE).includes(firstFile), "a failed test stays for the delivery service to see");
  const second = requestDeliveryTest(ROOT, admin, { now: at(6), handOff: writeOutboxPacket, removePacket }).test;
  assert.ok(!listed(MINE).includes(firstFile), "the repeat takes the failed one out");
  assert.ok(listed(MINE).includes(`watch-${second.id}.delivery-test.pending`));
});

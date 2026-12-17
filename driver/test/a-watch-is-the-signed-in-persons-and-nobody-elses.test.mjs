// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the portal's watch routes on a temporary disk with an invented guest list and a stand-in office
//
// A WATCH IS THE SIGNED-IN PERSON'S, STAMPED AT THE DOOR, AND NOBODY ELSE'S.
//
// The routes ask the permission a clearance order asks. Who a watch is for comes from the sign-in, never the body:
// the address, whether the sign-in verified it, and the assistant the portal's orders go through. Another person's
// watch is answered exactly as one that does not exist. Finding a filing saves nothing; opening a watch marks
// nothing read; a changed office answer saves nothing until it is confirmed. Every person and filing is invented.
import { settleNotice, settleDeliveryTest } from "./_watch-courier.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { installerGrants } from "../../bin/start.mjs";
import { makePrincipal, PortalDeny } from "../portal-access.mjs";
import { watchRoutes } from "../portal-routes/watch.mjs";
import { checkPass } from "../watch/checker.mjs";
import { noticePass, watchPairs } from "../watch/deliver.mjs";
import { owedWatchNotices, recordNotices } from "../watch/notices.mjs";
import { watchDetail } from "../watch/service.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const grants = {
  tenants: { example: { name: "Example", accounts: ["example-studio"], users: { "anna@example.invalid": ["example-studio"], "ben@example.invalid": ["example-studio"], "viewer@example.invalid": ["example-studio"] } } },
  people: { "anna@example.invalid": { run: true }, "ben@example.invalid": { run: true }, "viewer@example.invalid": {} },
};
const ANNA = makePrincipal({ email: "anna@example.invalid", grants });
const BEN = makePrincipal({ email: "ben@example.invalid", grants });
const VIEWER = makePrincipal({ email: "viewer@example.invalid", grants });
const T0 = Date.parse("2026-12-15T09:00:00Z");

function office() {
  const o = { status: ["APPLICATION_PUBLISHED", "2026-11-02"], refusing: false };
  o.source = { id: "euipo", office: "EU", available: true, label: "EUIPO", checks: "hourly", recordsOf: (b) => b,
    fetchOne: async (n) => (o.refusing ? { httpStatus: 401, body: null } : { httpStatus: 200, body: [{ office: "EU", applicationNumber: n.number, kind: "application", mark: "Kivolune", owners: ["Example Studio"],
      statusCode: o.status[0], statusText: o.status[0], statusDate: o.status[1] }] }) };
  return o;
}
function door({ watching = true, localSignIn = false, grantsHere = grants, svc: extra = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "watch-routes-"));
  MADE.push(root);
  const o = office();
  let t = T0;
  const svc = { workspaceRoot: root, watching, localSignIn, defaultAgent: "example-assistant", now: () => new Date(t), watchSourceFor: () => o.source, ...extra };
  const ask = (principal, method, path, data = {}) => watchRoutes(svc, { method, parts: path.split("/").filter(Boolean), principal, grantsHere,
    query: method === "GET" ? { account: "example-studio", ...data } : {}, body: method === "POST" ? { account: "example-studio", ...data } : undefined });
  return { root, o, ask, later: (h) => { t = T0 + h * HOUR_MS; } };
}
const watchFiles = (root) => { try { return readdirSync(join(root, "watching", "watches"), { recursive: true }).filter((f) => String(f).endsWith(".json")); } catch { return []; } };
async function started(d, principal = ANNA, extra = {}) {
  const found = await d.ask(principal, "POST", "/portal/api/watch/find", { office: "EU", number: "99999952" });
  const r = await d.ask(principal, "POST", "/portal/api/watch", { office: "EU", number: "99999952", preview: found.json.read, ...extra });
  assert.ok(r.json.started, JSON.stringify(r.json));
  return r.json.started;
}

test("with watching off every route says so, and a person who may not order clearances gets no watch routes at all", async () => {
  const off = door({ watching: false });
  assert.deepEqual((await off.ask(ANNA, "GET", "/portal/api/watch")).json, { watching: false });
  const on = door();
  await assert.rejects(on.ask(VIEWER, "GET", "/portal/api/watch"), (e) => e instanceof PortalDeny && e.status === 404);
});

test("finding a filing reads the office and saves nothing", async () => {
  const d = door();
  const r = await d.ask(ANNA, "POST", "/portal/api/watch/find", { office: "EU", number: "99999952" });
  assert.deepEqual([r.json.read.ok, r.json.read.applicationNumber, r.json.read.mark], [true, "099999952", "Kivolune"]);
  assert.equal(existsSync(join(d.root, "watching")), false);
  assert.deepEqual([r.json.source, r.json.notifications], [{ label: "EUIPO", every: HOUR_MS }, { address: "anna@example.invalid", delivering: false }],
    "the source that would check it, and no destination while delivery is not set up");
});

test("starting without a successful preview is refused before asking the office or saving a watch", async () => {
  const d = door();
  const filing = { office: "EU", number: "99999952" };
  const { read } = (await d.ask(ANNA, "POST", "/portal/api/watch/find", filing)).json;
  const fetchOne = d.o.source.fetchOne;
  let requests = 0;
  d.o.source.fetchOne = async (n) => { requests++; return fetchOne(n); };
  for (const preview of [undefined, null, {}, [], "yes", 1, { ...read, ok: false }, { ...read, office: "" },
    { ...read, applicationNumber: " " }, { ...read, statusKey: null }, { ...read, status: null }, { ...read, status: [] }]) {
    const r = await d.ask(ANNA, "POST", "/portal/api/watch", preview === undefined ? filing : { ...filing, preview });
    assert.equal(r.status, 400);
    assert.equal(requests, 0);
    assert.deepEqual(watchFiles(d.root), []);
  }
  const start = () => d.ask(ANNA, "POST", "/portal/api/watch", { ...filing, preview: read });
  const first = (await start()).json.started;
  assert.equal((await start()).json.existing.id, first.id);
  assert.equal(requests, 2);
  assert.equal(watchFiles(d.root).length, 1);
});

test("who a watch is for comes from the sign-in, whatever the body says", async () => {
  const d = door({ localSignIn: true });
  const w = await started(d, ANNA, { email: "someone@example.invalid", emailVerified: true, agent: "another-assistant" });
  assert.deepEqual([w.email, w.emailVerified, w.agent], ["anna@example.invalid", false, "example-assistant"],
    "a local sign-in's address was never verified, and the assistant is the one the portal's orders go through");
  const verified = door();
  assert.equal((await started(verified)).emailVerified, true);
});

test("opening a watch marks nothing read; marking a change read marks only this person's", async () => {
  const d = door();
  const w = await started(d);
  const benWatch = await started(d, BEN);
  d.o.status = ["REGISTERED", "2026-12-14"];
  d.later(2);
  await checkPass(d.root, { sourceFor: () => d.o.source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => new Date(T0 + 2 * HOUR_MS) });
  const list = await d.ask(ANNA, "GET", "/portal/api/watch");
  assert.deepEqual([list.json.counts.all, list.json.counts.unread, list.json.items[0].unread], [1, 1, 1]);
  const open = await d.ask(ANNA, "GET", `/portal/api/watch/${w.id}`);
  const change = open.json.watch.history.find((e) => e.kind === "change");
  assert.deepEqual([change.read, open.json.watch.previousStatus?.key, open.json.watch.source.label], [false, "APPLICATION_PUBLISHED", "EUIPO"]);
  assert.equal((await d.ask(ANNA, "GET", "/portal/api/watch")).json.counts.unread, 1, "opening it changed nothing");
  assert.equal((await d.ask(ANNA, "POST", `/portal/api/watch/${w.id}/read`, { seq: change.seq })).json.marked, true);
  assert.equal((await d.ask(ANNA, "GET", "/portal/api/watch")).json.counts.unread, 0);
  assert.equal((await d.ask(BEN, "GET", "/portal/api/watch")).json.counts.unread, 1, "Ben's own change is still unread");
  assert.ok(benWatch.id !== w.id);
});

test("another person's watch is answered exactly as one that does not exist, and is left alone", async () => {
  const d = door();
  const w = await started(d);
  const unknown = "0".repeat(24);
  for (const [method, suffix] of [["GET", ""], ["POST", "/stop"], ["POST", "/resume"], ["POST", "/read"]]) {
    const theirs = await d.ask(BEN, method, `/portal/api/watch/${w.id}${suffix}`, { seq: 1 });
    const none = await d.ask(BEN, method, `/portal/api/watch/${unknown}${suffix}`, { seq: 1 });
    assert.deepEqual(theirs, none, `${method} ${suffix || "(open)"}`);
  }
  assert.equal((await d.ask(ANNA, "GET", `/portal/api/watch/${w.id}`)).json.watch.state, "active");
});

test("the office, mark, owners and status must still match the preview even when the status key is unchanged", async () => {
  const d = door();
  const filing = { office: "EU", number: "99999952" };
  const { read } = (await d.ask(ANNA, "POST", "/portal/api/watch/find", filing)).json;
  for (const difference of [{ office: "US" }, { mark: "Zuflome" }, { owners: ["Another Invented Holder"] },
    { status: { ...read.status, text: "Earlier wording" } }]) {
    const r = await d.ask(ANNA, "POST", "/portal/api/watch", { ...filing, preview: { ...read, ...difference } });
    assert.deepEqual(r.json.changed, read);
    assert.deepEqual(watchFiles(d.root), []);
  }
  assert.ok((await d.ask(ANNA, "POST", "/portal/api/watch", { ...filing, preview: read })).json.started);
});

test("an office answer that changed after confirmation saves nothing and comes back to be confirmed", async () => {
  const d = door();
  const found = await d.ask(ANNA, "POST", "/portal/api/watch/find", { office: "EU", number: "99999952" });
  d.o.status = ["REGISTERED", "2026-12-14"];
  const r = await d.ask(ANNA, "POST", "/portal/api/watch", { office: "EU", number: "99999952", preview: found.json.read });
  assert.equal(r.json.changed.statusKey, "REGISTERED");
  assert.deepEqual(watchFiles(d.root), []);
  const corrected = await d.ask(ANNA, "POST", "/portal/api/watch", { office: "EU", number: "99999952", preview: r.json.changed });
  assert.equal(corrected.json.started.startKey, "REGISTERED");
  assert.equal(watchFiles(d.root).length, 1);
});

test("stopping keeps the history, and starting again offers the stopped watch to resume", async () => {
  const d = door();
  const w = await started(d);
  assert.equal((await d.ask(ANNA, "POST", `/portal/api/watch/${w.id}/stop`)).json.stopped.state, "stopped");
  const list = await d.ask(ANNA, "GET", "/portal/api/watch", { filter: "stopped" });
  assert.deepEqual([list.json.counts.all, list.json.counts.stopped, list.json.items.length], [0, 1, 1]);
  const found = await d.ask(ANNA, "POST", "/portal/api/watch/find", { office: "EU", number: "99999952" });
  assert.deepEqual(found.json.watch, { id: w.id, state: "stopped" });
  assert.ok((await d.ask(ANNA, "POST", "/portal/api/watch", { office: "EU", number: "99999952", preview: found.json.read })).json.stopped, "a stopped watch needs resuming, never a silent restart");
  d.later(24);
  const resumed = (await d.ask(ANNA, "POST", `/portal/api/watch/${w.id}/resume`)).json;
  assert.equal(resumed.resumed.state, "active");
  assert.equal(resumed.message, "Checks resumed on 16 December. Review the office record for activity while checks were stopped.");
  await d.ask(ANNA, "POST", `/portal/api/watch/${w.id}/resume`);
  const detail = (await d.ask(ANNA, "GET", `/portal/api/watch/${w.id}`)).json.watch;
  assert.deepEqual(detail.history.map((e) => [e.kind, e.read, e.send, e.message]),
    [["resumed", true, null, "Checks resumed on 16 December. Review the office record for activity while checks were stopped."]]);
  assert.deepEqual(detail.unread, []);
  const lookup = (person) => d.ask(person, "POST", "/portal/api/watch/find", { office: "EU", number: "099999952" });
  assert.deepEqual((await lookup(ANNA)).json.watch, { id: w.id, state: "active" });
  assert.equal((await lookup(BEN)).json.watch, null);
});

const passAt = (d, h) => checkPass(d.root, { sourceFor: () => d.o.source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => new Date(T0 + h * HOUR_MS) });

test("an interruption and a recovery are shown but never counted unread; only a change is", async () => {
  const d = door();
  await started(d);
  d.o.refusing = true;
  await passAt(d, 2);
  const during = (await d.ask(ANNA, "GET", "/portal/api/watch")).json;
  const detail = () => watchDetail(d.root, { account: "example-studio", email: ANNA.email }, during.items[0].id, { timeZone: "Europe/Zurich" });
  assert.equal(detail().lastSuccessfulCheckMessage, "We last checked this filing successfully on 15 December at 10:00 CET.");
  assert.deepEqual([during.counts.interrupted, during.counts.unread, during.items[0].unread], [1, 0, 0]);
  d.o.refusing = false;
  await passAt(d, 3);
  const after = (await d.ask(ANNA, "GET", "/portal/api/watch", { filter: "unread" })).json;
  assert.deepEqual([after.counts.interrupted, after.counts.unread, after.items.length], [0, 0, 0]);
  assert.equal(detail().lastSuccessfulCheckMessage, null);
  assert.deepEqual(detail().history.map((e) => e.kind), ["interrupted", "recovered"]);
});

test("two unread changes are read one at a time, newest first, and only then is the filing read", async () => {
  const d = door();
  const w = await started(d);
  d.o.status = ["OPPOSITION_PENDING", "2026-12-03"];
  await passAt(d, 2);
  d.o.status = ["REGISTERED", "2026-12-14"];
  await passAt(d, 4);
  const changes = (await d.ask(ANNA, "GET", `/portal/api/watch/${w.id}`)).json.watch.history.filter((e) => e.kind === "change");
  assert.equal((await d.ask(ANNA, "GET", "/portal/api/watch")).json.items[0].unread, 2);
  await d.ask(ANNA, "POST", `/portal/api/watch/${w.id}/read`, { seq: changes.at(-1).seq });
  assert.deepEqual([(await d.ask(ANNA, "GET", "/portal/api/watch")).json.counts.unread, (await d.ask(ANNA, "GET", "/portal/api/watch")).json.items[0].unread], [1, 1]);
  await d.ask(ANNA, "POST", `/portal/api/watch/${w.id}/read`, { seq: changes[0].seq });
  assert.equal((await d.ask(ANNA, "GET", "/portal/api/watch")).json.counts.unread, 0);
});

test("Home's summary with no company named spans every company this person may watch in, and nobody else's watches", async () => {
  const two = {
    tenants: { example: { name: "Example", accounts: ["example-studio", "other-example"],
      users: { "anna@example.invalid": ["example-studio", "other-example"], "ben@example.invalid": ["example-studio"] } } },
    people: { "anna@example.invalid": { run: true }, "ben@example.invalid": { run: true } },
  };
  const anna = makePrincipal({ email: "anna@example.invalid", grants: two });
  const ben = makePrincipal({ email: "ben@example.invalid", grants: two });
  const d = door();
  for (const account of ["example-studio", "other-example"]) {
    const found = await d.ask(anna, "POST", "/portal/api/watch/find", { account, office: "EU", number: "99999952" });
    await d.ask(anna, "POST", "/portal/api/watch", { account, office: "EU", number: "99999952", preview: found.json.read });
  }
  const benFound = await d.ask(ben, "POST", "/portal/api/watch/find", { office: "EU", number: "99999952" });
  await d.ask(ben, "POST", "/portal/api/watch", { office: "EU", number: "99999952", preview: benFound.json.read });
  d.o.status = ["REGISTERED", "2026-12-14"];
  await passAt(d, 2);
  const across = (p) => watchRoutes({ workspaceRoot: d.root, watching: true }, { method: "GET", parts: ["portal", "api", "watch", "summary"], principal: p, query: {} });
  const mine = (await across(anna)).json;
  assert.deepEqual([mine.active, mine.unread.map((r) => r.account).sort()], [2, ["example-studio", "other-example"]], "both companies, Anna's own watches only");
  const narrowed = makePrincipal({ email: "anna@example.invalid", grants: { ...two, tenants: { example: { ...two.tenants.example, users: { ...two.tenants.example.users, "anna@example.invalid": ["other-example"] } } } } });
  assert.deepEqual((await across(narrowed)).json.unread.map((r) => r.account), ["other-example"], "a company she can no longer order in drops out");
  await assert.rejects(across(VIEWER), (e) => e instanceof PortalDeny && e.status === 404);
});

test("on an organisation with no company yet, its Generic is watched, listed and summed up like a company", async () => {
  const org = { tenants: { example: { name: "Example", accounts: [], users: { "dana@example.invalid": "*" } } }, people: { "dana@example.invalid": { run: true } } };
  const dana = makePrincipal({ email: "dana@example.invalid", grants: org });
  const d = door();
  const onGeneric = { account: "generic", tenant: "example" };
  const found = await d.ask(dana, "POST", "/portal/api/watch/find", { ...onGeneric, office: "EU", number: "99999952" });
  const r = await d.ask(dana, "POST", "/portal/api/watch", { ...onGeneric, office: "EU", number: "99999952", preview: found.json.read });
  assert.deepEqual([r.json.started.account, r.json.started.organisation], ["generic", "example"]);
  assert.equal((await d.ask(dana, "GET", "/portal/api/watch", onGeneric)).json.counts.all, 1);
  d.o.status = ["REGISTERED", "2026-12-14"];
  await passAt(d, 2);
  const across = await watchRoutes({ workspaceRoot: d.root, watching: true }, { method: "GET", parts: ["portal", "api", "watch", "summary"], principal: dana, query: {} });
  assert.deepEqual(across.json.unread.map((x) => [x.account, x.organisation]), [["generic", "example"]]);
});

test("Installation settings is for a person who sees everything: each office's source and its health, and the test goes to their own address", async () => {
  const g = { tenants: { example: { name: "Example", accounts: ["example-studio"],
    users: { "admin@example.invalid": ["example-studio"], "anna@example.invalid": ["example-studio"] } } },
    people: { "admin@example.invalid": { everything: true, run: true }, "anna@example.invalid": { run: true, manage: true } } };
  const admin = makePrincipal({ email: "admin@example.invalid", grants: g });
  const anna = makePrincipal({ email: "anna@example.invalid", grants: g });
  const packets = [];
  let d;
  // The EU source has its settings and the US one none; the EU one is proved here so that an interruption can show.
  const sourceFor = (office) => (office === "EU" ? { ...d.o.source, configured: true } : { label: "USPTO", checks: "hourly", configured: false, available: false });
  d = door({ grantsHere: g, svc: { watchSourceFor: sourceFor, handOff: (name, packet) => { packets.push({ name, packet }); return name; }, removePacket: () => {} } });
  await assert.rejects(d.ask(anna, "GET", "/portal/api/watch/settings"), (e) => e instanceof PortalDeny && e.status === 404,
    "a manager of one company sees nothing installation-wide: another organisation's counts, or a test that starts notices for everyone");
  const before = (await d.ask(admin, "GET", "/portal/api/watch/settings")).json;
  assert.deepEqual(before.sources.map((x) => [x.office, x.state]), [["US", "not-set-up"], ["EU", "untested"]], "proved, but nothing read here yet");
  assert.deepEqual([before.delivery.state, before.address], ["off", "admin@example.invalid"]);

  await started(d, anna);
  assert.equal((await d.ask(admin, "GET", "/portal/api/watch/settings")).json.sources.find((x) => x.office === "EU").state, "connected",
    "a filing read on this installation makes it Connected");
  d.o.refusing = true;
  await passAt(d, 2);
  const eu = (await d.ask(admin, "GET", "/portal/api/watch/settings")).json.sources.find((x) => x.office === "EU");
  assert.deepEqual([eu.state, eu.interrupted], ["interrupted", 1]);

  const r = await d.ask(admin, "POST", "/portal/api/watch/settings/delivery-test", { email: "someone@example.invalid" });
  assert.deepEqual([r.json.test.state, r.json.test.to, r.json.test.handedOff], ["pending", "admin@example.invalid", true], "the address is the sign-in's, whatever the body says");
  assert.deepEqual([packets.length, packets[0].packet.account, packets[0].packet.to], [1, "example-studio", "admin@example.invalid"]);
  assert.equal((await d.ask(admin, "GET", "/portal/api/watch/settings")).json.delivery.state, "pending");
  assert.equal(existsSync(join(d.root, "watching", "delivery.json")), false, "asking for a test starts no notices");
  assert.equal(packets[0].packet.title, "Test notification");
  await d.ask(admin, "POST", "/portal/api/watch/settings/delivery-test");
  assert.equal(packets.length, 1, "a repeat click reuses the pending test");
  const state = async () => (await d.ask(admin, "GET", "/portal/api/watch/settings")).json.delivery.state;
  settleDeliveryTest(d.root, packets[0].packet.deliveryId, { outcome: "uncertain" });
  assert.equal(await state(), "unverified");
  await d.ask(admin, "POST", "/portal/api/watch/settings/delivery-test");
  assert.equal(packets.length, 2, "a repeat after a failed test sends a new test");
  assert.equal(await state(), "pending");
  settleDeliveryTest(d.root, packets[1].packet.deliveryId, { outcome: "sent", messageId: "example-proof" });
  assert.equal(await state(), "verified");
});

test("the test names the organisation in the administrator's grants, even without a company profile", async () => {
  const user = "operator@example.invalid";
  const { grants: g } = installerGrants(null, { user, organisation: "Tuvori & Velpène" });
  const [key] = Object.keys(g.tenants);
  const packets = [];
  const d = door({ grantsHere: g, svc: {
    loadProfilesImpl: () => assert.fail("the test must not need a company profile"),
    handOff: (name, packet) => { packets.push(packet); return name; }, removePacket: () => {},
  } });
  const send = async (data) => {
    const principal = makePrincipal({ email: user, grants: g });
    await d.ask(principal, "POST", "/portal/api/watch/settings/delivery-test", { account: null, ...data });
    return packets.at(-1);
  };
  const alone = await send({});
  assert.deepEqual([alone.account, alone.organisation, alone.line, alone.sentence],
    [null, null, "Tuvori & Velpène", "Watch notifications for Tuvori & Velpène will arrive like this."]);
  const generic = await send({ account: "generic" });
  assert.deepEqual([generic.account, generic.organisation, generic.line], ["generic", key, alone.line]);

  g.tenants.other = { name: "Rovimel Atelier", accounts: ["example-studio"], users: {} };
  const company = await send({ account: "example-studio", tenant: key, organisationName: "Forged", email: "someone@example.invalid" });
  assert.deepEqual([company.to, company.organisation, company.line, company.sentence],
    [user, null, "Rovimel Atelier", "Watch notifications for Rovimel Atelier will arrive like this."]);
  const selected = await send({ account: "generic", tenant: key });
  assert.deepEqual([selected.organisation, selected.line, selected.sentence], [key, alone.line, alone.sentence]);
  await assert.rejects(send({ account: "generic", tenant: "absent" }), (e) => e instanceof PortalDeny && e.status === 404);
  g.tenants[key].name = "Tuvori Atelier";
  const renamed = await send({ account: "generic", tenant: key });
  assert.equal(renamed.line, "Tuvori Atelier", "a pending test with the old name cannot be reused");
  assert.equal(packets.length, 5);
});

test("without an unambiguous organisation the test sends two lines to the administrator and never borrows a name", async () => {
  const user = "operator@example.invalid";
  const { grants: g } = installerGrants(null, { user });
  const packets = [];
  const d = door({ grantsHere: g, svc: { handOff: (name, packet) => { packets.push(packet); return name; }, removePacket: () => {} } });
  const path = "/portal/api/watch/settings/delivery-test";
  await assert.rejects(d.ask(ANNA, "POST", path, { account: null, email: user }), (e) => e instanceof PortalDeny && e.status === 404);
  assert.equal(packets.length, 0);
  const check = async (data) => {
    const principal = makePrincipal({ email: user, grants: g });
    const body = { account: null, organisationName: "Forged", line: "Forged", email: "someone@example.invalid", ...data };
    const before = packets.length;
    const r = await d.ask(principal, "POST", path, body);
    assert.deepEqual([r.status, r.json.test.state, r.json.test.to], [200, "pending", user]);
    await d.ask(principal, "POST", path, body);
    assert.equal(packets.length, before + 1);
    const packet = packets.at(-1);
    assert.deepEqual([packet.to, packet.title, packet.sentence, packet.unworded],
      [user, "Test notification", "Watch notifications will arrive like this.", []]);
    assert.equal(Object.hasOwn(packet, "line"), false);
    return packet;
  };
  const first = await check({});
  const state = async () => (await d.ask(makePrincipal({ email: user, grants: g }), "GET", "/portal/api/watch/settings")).json.delivery.state;
  assert.equal(await state(), "pending");
  settleDeliveryTest(d.root, first.deliveryId, { outcome: "failed" });
  assert.equal(await state(), "unverified");
  const retry = await check({});
  assert.notEqual(retry.deliveryId, first.deliveryId);
  settleDeliveryTest(d.root, retry.deliveryId, { outcome: "sent", messageId: "invented-confirmation" });
  assert.equal(await state(), "verified");
  g.tenants.first = { name: "Rovimel Atelier", accounts: [], users: {} };
  await check({ account: "unplaced" });
  g.tenants.second = { accounts: ["example-studio"], users: {} };
  await check({});
  await check({ account: "generic" });
  await check({ account: "generic", tenant: "second" });
  await check({ account: "example-studio", tenant: "first" });
});

test("an untested source is shown as untested, and with watching off settings say so", async () => {
  const g = { tenants: { example: { name: "Example", accounts: ["example-studio"], users: { "admin@example.invalid": ["example-studio"] } } },
    people: { "admin@example.invalid": { everything: true } } };
  const admin = makePrincipal({ email: "admin@example.invalid", grants: g });
  const sourceFor = (office) => ({ label: office === "US" ? "USPTO" : "EUIPO", checks: "hourly", configured: office === "EU", available: false });
  const d = door({ svc: { watchSourceFor: sourceFor } });
  assert.deepEqual((await d.ask(admin, "GET", "/portal/api/watch/settings")).json.sources.map((x) => x.state), ["not-set-up", "untested"]);
  assert.deepEqual((await door({ watching: false }).ask(admin, "GET", "/portal/api/watch/settings")).json, { watching: false });
});

test("an office switched off is not read, so its watchers are not told their checks were interrupted", async () => {
  const g = { tenants: { example: { name: "Example", accounts: ["example-studio"], users: { "admin@example.invalid": ["example-studio"], "anna@example.invalid": ["example-studio"] } } },
    people: { "admin@example.invalid": { everything: true }, "anna@example.invalid": { run: true } } };
  const admin = makePrincipal({ email: "admin@example.invalid", grants: g });
  const anna = makePrincipal({ email: "anna@example.invalid", grants: g });
  let off = false;
  let d;
  const sourceFor = () => (off ? { ...d.o.source, configured: false, off: true, available: false, unavailableReason: "off" } : { ...d.o.source, configured: true });
  d = door({ svc: { watchSourceFor: sourceFor } });
  const w = await started(d, anna);
  off = true;
  const detail = (await d.ask(anna, "GET", `/portal/api/watch/${w.id}`)).json.watch;
  assert.equal(detail.source.off, true);
  assert.equal(detail.source.message, "EU filings aren't being checked on this installation. Ask your administrator.");
  const passes = [];
  for (const h of [2, 4, 8, 30]) passes.push(await checkPass(d.root, { sourceFor, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => new Date(T0 + h * HOUR_MS) }));
  assert.deepEqual(passes.map((p) => [p.read, p.off]), [[0, 1], [0, 1], [0, 1], [0, 1]], "nothing is read");
  assert.equal(passes.flatMap((p) => p.events).length, 0, "and nothing happens to the filing");
  assert.equal((await d.ask(anna, "GET", "/portal/api/watch")).json.counts.interrupted, 0);
  const eu = (await d.ask(admin, "GET", "/portal/api/watch/settings")).json.sources.find((x) => x.office === "EU");
  assert.deepEqual([eu.off, eu.interrupted], [true, 0]);
});

test("an uncertain email stays separate from a failed send until delivery is confirmed", async () => {
  const d = door();
  const w = await started(d);
  d.o.status = ["REGISTERED", "2026-12-14"];
  await passAt(d, 2);
  const handed = [];
  const now = new Date(T0 + 2 * HOUR_MS);
  noticePass(d.root, { now, since: new Date(T0).toISOString(), handOff: (name, packet) => { handed.push(packet); return name; } });
  assert.equal(handed.length, 1);
  const confirm = (outcome) => settleNotice(d.root, handed[0].deliveryId, { now, outcome, via: "email", messageId: "example-proof" });
  const detail = async () => (await d.ask(ANNA, "GET", `/portal/api/watch/${w.id}`)).json.watch;
  const summary = async () => (await d.ask(ANNA, "GET", "/portal/api/watch/summary")).json;
  confirm("uncertain");
  assert.equal((await detail()).history[0].send.message, "We can't confirm the email was sent. The change is saved.");
  assert.deepEqual((await summary()).sendUnconfirmed.map((x) => x.id), [w.id]);
  assert.deepEqual((await summary()).sendFailed, []);
  confirm("sent");
  assert.deepEqual((await summary()).sendUnconfirmed, []);
  assert.equal((await detail()).history[0].send.state, "sent");
  assert.equal((await detail()).history[0].send.message, undefined);
});

test("a grouped receipt covers only the named sequence on each filing", async () => {
  const d = door();
  const first = await started(d);
  d.o.status = ["REGISTERED", "2026-12-14"];
  await passAt(d, 1);
  d.later(1);
  const filing = { office: "EU", number: "000000002" };
  const { read } = (await d.ask(ANNA, "POST", "/portal/api/watch/find", filing)).json;
  const second = (await d.ask(ANNA, "POST", "/portal/api/watch", { ...filing, preview: read })).json.started;
  d.o.refusing = true;
  await passAt(d, 2);
  const now = new Date(T0 + 2 * HOUR_MS);
  const grouped = owedWatchNotices(watchPairs(d.root).pairs, { deliverySince: new Date(T0).toISOString(), now })
    .filter((n) => n.kind === "watch-checks-interrupted");
  assert.deepEqual(grouped.map((n) => n.events.length), [2]);
  recordNotices(d.root, grouped, { now, handOff: () => true, packetOf: () => ({}) });
  settleNotice(d.root, grouped[0].id, { outcome: "uncertain", via: "email", now });
  const history = async (id) => (await d.ask(ANNA, "GET", `/portal/api/watch/${id}`)).json.watch.history.map((e) => [e.seq, e.send?.state]);
  assert.deepEqual(await history(first.id), [[1, undefined], [2, "uncertain"]]);
  assert.deepEqual(await history(second.id), [[1, "uncertain"]]);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the watch tools over an invented guest list, a temporary store and a stand-in office
//
// A WATCH TOOL ACTS ONLY FOR A PERSON WHO HOLDS THE ACCESS, AND SAYS NOTHING ELSE EXISTS.
//
// On the operations connector a service token is nobody: it acts for the person it names, who needs the company
// and, to read an office or change a watch, the right to order clearances there; the token's own companies must
// cover it too. On the connector a person signs in to, it is that person. Everything that is not there for the
// caller (an unknown person, a company they cannot see, one the token is not for, a person without the right, a
// watch that is not theirs) gets one and the same answer. Every person, company and filing here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pinEnv } from "../../shared/env-aliases.mjs";

pinEnv(process.env, "CLEAROTRON_WORK_DIR", mkdtempSync(join(tmpdir(), "watch-tools-work-")));
const { watchTool, callerOf, NOT_HERE } = await import("../lib/watch.mjs");
const { config } = await import("../lib/driver.mjs");
const { structuredResult, outputSchemaFor } = await import("../lib/result-shapes.mjs");
const { AjvJsonSchemaValidator } = await import("@modelcontextprotocol/sdk/validation/ajv-provider.js");

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const grants = {
  tenants: {
    example: { name: "Example", accounts: ["example-studio", "other-example"],
      users: { "anna@example.invalid": ["example-studio"], "ben@example.invalid": ["other-example"], "carl@example.invalid": ["example-studio"] } },
  },
  people: { "anna@example.invalid": { run: true }, "ben@example.invalid": { run: true }, "carl@example.invalid": {} },
};
const OPS = { kind: "ops", sub: "courier", verbs: null, accounts: "*" };
const OPS_ELSEWHERE = { kind: "ops", sub: "courier", verbs: null, accounts: ["other-example"] };
const ANNA_SIGNED_IN = { kind: "account", sub: "anna@example.invalid", accounts: ["example-studio"], permissions: { run: true } };
const ENV = { CLEAROTRON_WATCHING: "on" };

function office() {
  const o = { status: ["APPLICATION_PUBLISHED", "2026-11-02"] };
  o.source = { id: "euipo", office: "EU", available: true, label: "EUIPO", checks: "hourly", recordsOf: (b) => b,
    fetchOne: async (n) => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: n.number, kind: "application", mark: "Kivolune",
      statusCode: o.status[0], statusText: o.status[0], statusDate: o.status[1] }] }) };
  return o;
}
function deps(over = {}) {
  const root = mkdtempSync(join(tmpdir(), "watch-tools-"));
  MADE.push(root);
  const o = office();
  return { root, grants, env: ENV, now: () => new Date("2026-12-15T09:00:00Z"), sourceFor: () => o.source, office: o, ...over };
}
const refusedAsNotHere = (p) => assert.rejects(p, (e) => e.message === NOT_HERE);
const find = (d, scope, extra = {}) => watchTool("watch_find", { office: "EU", number: "99999952", account: "example-studio", ...extra }, { scope }, d);

test("on the operations connector a token acts for the named person, in a company that person and the token both reach", async () => {
  const d = deps();
  assert.equal((await find(d, OPS, { person: "anna@example.invalid" })).read.ok, true, "both pass");
  await refusedAsNotHere(find(d, OPS, { person: "carl@example.invalid" }));   // in the company, without the right to order
  await refusedAsNotHere(find(d, OPS, { person: "ben@example.invalid" }));    // the right to order, in another company only
  await refusedAsNotHere(find(d, OPS_ELSEWHERE, { person: "anna@example.invalid" }));   // the token is for another company
  await refusedAsNotHere(find(d, OPS, { person: "nobody@example.invalid" }));
  await refusedAsNotHere(find(d, OPS, {}));   // a token is nobody: it must name a person
});

test("on the connector a person signs in to, it is that person; a report link reaches no watch tool", async () => {
  const d = deps();
  assert.equal((await find(d, ANNA_SIGNED_IN, { person: "ben@example.invalid" })).notifications.address, "anna@example.invalid", "a named person is ignored there");
  await refusedAsNotHere(find(d, { kind: "user", runId: "a-run", sub: "anna@example.invalid" }));
});

test("where notices go: the sign-in address, unverified on a local sign-in install, through the named assistant on operations", () => {
  const anna = (scope, env = ENV, args = {}) => callerOf("watch_find", scope, { account: "example-studio", person: "anna@example.invalid", ...args }, { grants, env });
  assert.deepEqual([anna(ANNA_SIGNED_IN).emailVerified, anna(ANNA_SIGNED_IN).agent], [true, config.defaultAgent]);
  assert.equal(anna(ANNA_SIGNED_IN, { ...ENV, PORTAL_AUTH_MODE: "local" }).emailVerified, false);
  assert.equal(anna(OPS, ENV, { agent: "example-assistant" }).agent, "example-assistant");
});

test("from finding to resuming, and another person's watch is answered as one that does not exist", async () => {
  const d = deps();
  const as = (tool, args, scope = ANNA_SIGNED_IN) => watchTool(tool, { account: "example-studio", ...args }, { scope }, d);
  const found = await as("watch_find", { office: "EU", number: "99999952" });
  const started = await as("watch_start", { office: "EU", number: "99999952", evidence: found.read });
  const id = started.started.id;
  assert.equal((await as("watch_list", {})).counts.all, 1);
  assert.equal((await as("watch_get", { watchId: id })).watch.state, "active");
  assert.equal((await as("watch_start", { office: "EU", number: "99999952", evidence: found.read })).existing.id, id, "a repeated add returns the existing watch");
  const bens = { kind: "account", sub: "carl@example.invalid", accounts: ["example-studio"], permissions: { run: false } };
  await refusedAsNotHere(as("watch_get", { watchId: id }, bens));
  await refusedAsNotHere(as("watch_get", { watchId: "0".repeat(24) }));
  assert.equal((await as("watch_stop", { watchId: id })).stopped.state, "stopped");
  assert.equal((await as("watch_resume", { watchId: id })).resumed.state, "active");
});

test("with watching off the tools say so, after the caller is resolved", async () => {
  const d = deps({ env: {} });
  assert.deepEqual(await find(d, ANNA_SIGNED_IN), { watching: false });
  await refusedAsNotHere(find(d, OPS, { person: "nobody@example.invalid" }));
});

test("every answer a watch verb gives matches its declared shape and says what it did", async () => {
  const d = deps();
  const as = (tool, args) => watchTool(tool, { account: "example-studio", ...args }, { scope: ANNA_SIGNED_IN }, d);
  const shaped = (tool, answer) => {
    const r = structuredResult(tool, answer);
    assert.equal(new AjvJsonSchemaValidator().getValidator(outputSchemaFor(tool))(r).valid, true, `${tool}: ${JSON.stringify(r)}`);
    return r.outcome;
  };
  const found = await as("watch_find", { office: "EU", number: "99999952" });
  const started = await as("watch_start", { office: "EU", number: "99999952", evidence: found.read });
  const id = started.started.id;
  const seen = [
    shaped("watch_start", started),
    shaped("watch_start", await as("watch_start", { office: "EU", number: "99999952", evidence: found.read })),
    shaped("watch_mark_read", await as("watch_mark_read", { watchId: id, seq: 999 })),
    shaped("watch_stop", await as("watch_stop", { watchId: id })),
    shaped("watch_start", await as("watch_start", { office: "EU", number: "99999952", evidence: found.read })),
    shaped("watch_resume", await as("watch_resume", { watchId: id })),
    shaped("watch_stop", await watchTool("watch_stop", { account: "example-studio", watchId: id }, { scope: ANNA_SIGNED_IN }, { ...d, env: {} })),
  ];
  assert.deepEqual(seen, ["started", "already-watching", "not-marked", "stopped", "stopped", "resumed", "watching-off"]);
});

test("a token scoped to verbs needs watch_find on its list, since finding a filing reads an office", async () => {
  const { authorize } = await import("../../shared/scope.mjs");
  const scoped = { ...OPS, verbs: ["start_run"] };
  assert.throws(() => authorize(scoped, "watch_find", {}), /verb-scoped/);
  assert.doesNotThrow(() => authorize({ ...OPS, verbs: ["watch_find"] }, "watch_find", {}));
  assert.doesNotThrow(() => authorize(scoped, "watch_list", {}), "a read needs no verb");
});

test("an organisation's Generic is reached by a person who holds it, on both connectors, and by nobody else", async () => {
  // An organisation with no company yet, as on a watching-only installation: Dana holds the organisation, which is its
  // Generic; Erin holds one company of another organisation and no Generic at all.
  const g = {
    tenants: {
      example: { name: "Example", accounts: [], users: { "dana@example.invalid": "*" } },
      other: { name: "Other", accounts: ["example-studio"], users: { "erin@example.invalid": ["example-studio"] } },
    },
    people: { "dana@example.invalid": { run: true }, "erin@example.invalid": { run: true } },
  };
  const d = deps({ grants: g });
  const onGeneric = { account: "generic", tenant: "example", office: "EU", number: "99999952" };
  const dana = { kind: "account", sub: "dana@example.invalid", accounts: [], genericOrgs: ["example"], permissions: { run: true } };
  assert.equal((await watchTool("watch_find", onGeneric, { scope: dana }, d)).read.ok, true, "the client door, for a person who holds only the organisation");
  assert.equal((await watchTool("watch_find", { ...onGeneric, person: "dana@example.invalid" }, { scope: OPS }, d)).read.ok, true, "the operations door");
  await refusedAsNotHere(watchTool("watch_find", { ...onGeneric, person: "erin@example.invalid" }, { scope: OPS }, d));
});

test("the assistant explains a refused filing the same way at lookup and confirmation", async () => {
  const d = deps();
  const valid = { office: "EU", number: "000000001" };
  // A confirmation carries the read the person confirmed: found while the office answered, refused once it no longer does.
  const confirmed = (await watchTool("watch_find", { account: "example-studio", ...valid }, { scope: ANNA_SIGNED_IN }, d)).read;
  assert.equal(confirmed.ok, true);
  const failed = async (input, message, reply) => {
    d.office.source.fetchOne = async () => reply;
    const args = { account: "example-studio", ...valid, ...input };
    const found = await watchTool("watch_find", args, { scope: ANNA_SIGNED_IN }, d);
    assert.deepEqual([found.read.ok, found.read.message, found.watch], [false, message, null]);
    const start = await watchTool("watch_start", { ...args, evidence: confirmed }, { scope: ANNA_SIGNED_IN }, d);
    assert.equal(start.message, message);
    assert.equal(start.refused.message, message);
    assert.equal(structuredResult("watch_start", start).outcome, "office-refused");
  };
  await failed({ number: "00.1" }, "Enter the application number as the office shows it: 8 digits for the US, up to 9 for the EU.");
  await failed({ office: "US", number: "1234567" }, "This looks like a registration number. Enter the application number instead.");
  await failed({ office: "ZZ" }, "Only US and EU applications can be watched.");
  await failed({ number: "W12345678" }, "Only US and EU applications can be watched.");
  await failed({}, "The office has no application with this number. Check the number and try again.", { httpStatus: 200, body: [] });
  const mismatch = "The office's answer didn't match this number, so nothing was started. Try again later.";
  const row = { office: "EU", applicationNumber: valid.number, kind: "application", statusCode: "A" };
  await failed({}, mismatch, { httpStatus: 200, body: [{ ...row, applicationNumber: "000000002" }] });
  await failed({}, mismatch, { httpStatus: 200, body: [row, { ...row, statusCode: "B" }] });
  await failed({}, mismatch, { httpStatus: 404 });
  await failed({}, "The office didn't answer just now. Try again in a few minutes.", { transport: "timeout" });
  await failed({}, "The office refused this installation's key. Ask your administrator to check the EU connection.", { httpStatus: 403 });
  const unavailable = "EU filings aren't being checked on this installation. Ask your administrator.";
  await failed({}, unavailable, { refused: { kind: "denied", reason: "no-credential" } });
  d.office.source.available = false;
  await failed({ admin: true }, unavailable);
  assert.equal((await watchTool("watch_list", { account: "example-studio" }, { scope: ANNA_SIGNED_IN }, d)).counts.all, 0);
  d.grants = { ...grants, people: { ...grants.people, "admin@example.invalid": { run: true, everything: true } } };
  const admin = await find(d, OPS, { person: "admin@example.invalid" });
  assert.equal(admin.read.message, "Change sources and keys in terminal setup.");
});

test("the installation controls activity in chat and the portal, including unread counts and notice failures", async (t) => {
  const { REHEARSAL_ACTIVITY_SETTING } = await import("../../driver/watch/source-catalogue.mjs");
  const { filingFile, receiptFile, save, watchFile, watchIdOf } = await import("../../driver/watch/store.mjs");
  const { watchRoutes } = await import("../../driver/portal-routes/watch.mjs");
  const { makePrincipal } = await import("../../driver/portal-access.mjs");
  const d = deps();
  const account = ANNA_SIGNED_IN.accounts[0], email = ANNA_SIGNED_IN.sub;
  const principal = makePrincipal({ email, grants });
  const w = { email, account, organisation: null, filingKey: "US:00000123", office: "US", number: "00000123" };
  const id = watchIdOf(w), part = "us-prosecution", at = "2032-05-03T08:00:00Z", startedAt = "2032-05-01T08:00:00Z";
  const prior = { key: "prior", text: "Earlier document", dates: [], sources: [], firstSeq: 0 };
  const entry = { key: "entry", text: "More evidence", dates: [], sources: [], firstSeq: 1 };
  const startedActivity = { at: startedAt, parts: { [part]: { complete: true, entries: [prior] } } };
  const watch = { ...w, id, state: "active", startedAt, startedActivity, read: [], periods: [{ fromSeq: 0, from: startedAt, toSeq: null }] };
  save(watchFile(d.root, watch), watch);
  const events = [{ seq: 1, kind: "activity", at, part, entries: ["entry"], owedTo: [id] },
    { seq: 2, kind: "change", at, to: { text: "Registered" }, owedTo: [id] }];
  save(filingFile(d.root, w.filingKey), { lastGood: { status: { text: "Registered" } }, events,
    activity: { [part]: { entries: [prior, entry], baselineAt: startedAt, lastCompleteAt: at } } });
  for (const [seq, state] of [[1, "failed"], [2, "uncertain"]]) {
    save(receiptFile(d.root, state), { state, watches: [id], events: [{ filing: w.filingKey, seq }], sent: { at, via: "email" } });
  }
  const old = process.env[REHEARSAL_ACTIVITY_SETTING];
  t.after(() => {
    if (old === undefined) delete process.env[REHEARSAL_ACTIVITY_SETTING];
    else process.env[REHEARSAL_ACTIVITY_SETTING] = old;
  });
  for (const on of [true, false, true]) {
    // The connector and the portal can run in separate processes. Each follows its own switch.
    const request = { account, activity: !on, [REHEARSAL_ACTIVITY_SETTING]: on ? "off" : "on" };
    const portal = async (tail, query = request) => (await watchRoutes({ workspaceRoot: d.root, watching: true }, {
      method: "GET", parts: ["portal", "api", "watch", ...tail], principal, grantsHere: grants, query,
    })).json;
    process.env[REHEARSAL_ACTIVITY_SETTING] = on ? "on" : "off";
    const detail = await portal([id]);
    const list = await portal([]);
    assert.equal(list.usActivity, on ? true : undefined);
    const summaries = [await portal(["summary"]), await portal(["summary"], {})];
    process.env[REHEARSAL_ACTIVITY_SETTING] = on ? "off" : "on";
    const as = (tool) => watchTool(tool, { ...request, watchId: id }, { scope: ANNA_SIGNED_IN },
      { ...d, env: on ? { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" } : ENV });
    for (const { watch: view } of [detail, await as("watch_get")]) {
      assert.deepEqual(view.unread, on ? [1, 2] : [2]);
      assert.deepEqual(view.history.map((x) => x.kind), on ? ["activity", "change"] : ["change"]);
      assert.equal(view.history.at(-1).send.state, "uncertain");
      assert.equal(view.startedActivity?.parts[part].entries[0].text, on ? prior.text : undefined);
      assert.equal(view.coverage?.[part].complete, on ? true : undefined);
      assert.equal(Object.hasOwn(view, "earlier"), false);
      if (!on) assert.doesNotMatch(JSON.stringify(view), /Earlier document|More evidence|us-prosecution/);
    }
    for (const summary of summaries) {
      assert.equal(summary.sendFailed.length, on ? 1 : 0);
      assert.equal(summary.sendUnconfirmed.length, 1);
    }
    for (const row of [list.items[0], (await as("watch_list")).items[0], ...summaries.map((s) => s.unread[0])]) {
      assert.equal(row.unread, on ? 2 : 1);
      assert.equal(row.latestActivity?.text, on ? entry.text : undefined);
      assert.equal(row.coverage[part]?.complete, on ? true : undefined);
      assert.equal(row.sendFailed, on);
      assert.equal(row.sendUnconfirmed, true);
    }
  }
});

test("the portal and connector date each company's coverage from its own complete read, including after a partial or disabled start", async (t) => {
  const { REHEARSAL_ACTIVITY_SETTING } = await import("../../driver/watch/source-catalogue.mjs");
  const { filingFile, load, save } = await import("../../driver/watch/store.mjs");
  const { recordActivity } = await import("../../driver/watch/filing-state.mjs");
  const { watchRoutes } = await import("../../driver/portal-routes/watch.mjs");
  const { makePrincipal } = await import("../../driver/portal-access.mjs");
  const old = process.env[REHEARSAL_ACTIVITY_SETTING];
  t.after(() => {
    if (old === undefined) delete process.env[REHEARSAL_ACTIVITY_SETTING];
    else process.env[REHEARSAL_ACTIVITY_SETTING] = old;
  });
  const second = { ...ANNA_SIGNED_IN, sub: "ben@example.invalid", accounts: ["other-example"] };
  const filing = { office: "US", number: "00000123" }, part = "us-documents";
  const time = (day) => new Date(Date.UTC(2032, 4, day, 12));
  const at = (day) => time(day).toISOString();
  for (const portal of [true, false]) for (const disabled of [true, false]) {
    const d = deps();
    let day = 1, on = true;
    const now = () => time(day);
    const sourceFor = () => ({ office: "US", id: "uspto-tsdr", available: true, recordsOf: (b) => b, activityParts: [part],
      fetchOne: async (n) => ({ httpStatus: 200, body: [{ office: "US", applicationNumber: n.number, kind: "application",
        statusCode: "X", statusText: "Recorded", activity: [{ part, complete: day === 1, entries: [] }] }] }) });
    const act = async (scope, action, args = {}) => {
      process.env[REHEARSAL_ACTIVITY_SETTING] = on ? "on" : "off";
      const request = { account: scope.accounts[0], ...args };
      if (!portal) return watchTool("watch_" + action, request, { scope },
        { ...d, sourceFor, now, env: on ? { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" } : ENV });
      const principal = makePrincipal({ email: scope.sub, grants });
      const tail = action === "get" ? [args.watchId] : action === "find" ? ["find"] : [];
      return (await watchRoutes({ workspaceRoot: d.root, now, watching: true, watchSourceFor: sourceFor }, {
        method: ["get", "list"].includes(action) ? "GET" : "POST", parts: ["portal", "api", "watch", ...tail],
        principal, grantsHere: grants, body: request, query: request,
      })).json;
    };
    const start = async (scope) => {
      const { read } = await act(scope, "find", filing);
      return (await act(scope, "start", { ...filing, [portal ? "preview" : "evidence"]: read })).started;
    };
    const first = await start(ANNA_SIGNED_IN);
    const file = filingFile(d.root, first.filingKey);
    const check = (day, data) => save(file, recordActivity(load(file), { part, source: "uspto-tsdr", entries: [], ...data }, { now: time(day) }).filing);
    check(1, { part: "us-board", from: "2032-05-01", through: "2032-05-01" });
    check(2, { part: "us-board", failed: true });
    if (!disabled) check(2, { failed: true });
    day = 3;
    on = !disabled;
    const added = await start(second);
    on = true;
    const coverage = async () => {
      const { watch } = await act(second, "get", { watchId: added.id });
      const row = (await act(second, "list")).items[0];
      assert.deepEqual(row.coverage, watch.coverage);
      assert.equal(watch.firstReadActivity, null, "another company's snapshot cannot fill this watch");
      assert.doesNotMatch(JSON.stringify([watch.coverage, row.coverage]), /2032-05-0[12]|\b[12] May 2032/);
      return watch.coverage;
    };
    const before = await coverage();
    assert.equal(before[part].firstCompleteAt, null);
    assert.equal(before[part].lastCompleteAt, null);
    assert.equal(before[part].unverifiedSince, disabled ? null : at(3));
    assert.equal(before[part].message, "Documents not checked.");
    assert.equal(before["us-board"].through, null);
    assert.equal(before["us-board"].failedSince, at(3));
    check(4, { complete: true });
    check(4, { part: "us-board", from: "2032-05-03", through: "2032-05-04", missing: [{ from: "2032-05-03" }] });
    const recovered = await coverage();
    assert.equal(recovered[part].firstCompleteAt, at(4));
    assert.equal(recovered[part].message, "Documents checked from 4 May 2032.");
    assert.equal(recovered["us-board"].message, "Board entries not checked for 3 May 2032.");
    check(5, { complete: true });
    const later = await coverage();
    assert.equal(later[part].firstCompleteAt, at(4), "the first success survives later empty reads");
    assert.equal(later[part].lastCompleteAt, at(5));
    const original = (await act(ANNA_SIGNED_IN, "get", { watchId: first.id })).watch;
    assert.equal(original.coverage[part].firstCompleteAt, at(1));
  }
});

test("turning off activity protects earlier starts and read markers through every personal action", async (t) => {
  const { REHEARSAL_ACTIVITY_SETTING } = await import("../../driver/watch/source-catalogue.mjs");
  const { filingFile, load, save, watchFile, WATCHING_DIR } = await import("../../driver/watch/store.mjs");
  const { recordActivity, afterCheck } = await import("../../driver/watch/filing-state.mjs");
  const { watchRoutes } = await import("../../driver/portal-routes/watch.mjs");
  const { makePrincipal } = await import("../../driver/portal-access.mjs");
  const old = process.env[REHEARSAL_ACTIVITY_SETTING];
  t.after(() => {
    if (old === undefined) delete process.env[REHEARSAL_ACTIVITY_SETTING];
    else process.env[REHEARSAL_ACTIVITY_SETTING] = old;
  });
  const second = { ...ANNA_SIGNED_IN, sub: "ben@example.invalid", accounts: ["other-example"] };
  const part = "us-prosecution", filing = { office: "US", number: "00000123" };
  const entry = { code: "X1", text: "First document", date: "2031-12-30" };
  const next = { code: "X2", text: "Later document", date: "2032-01-02" };
  const fresh = { code: "X3", text: "New document", date: "2032-01-04" };
  for (const portal of [true, false]) for (const phase of ["off", "pending-key", "pending-file", "disabled-client"]) {
    const d = deps();
    let on = true, day = 1, scope = ANNA_SIGNED_IN;
    const now = () => new Date(Date.UTC(2032, 0, day));
    let entries = [entry];
    const sourceFor = () => ({ office: "US", id: "uspto-tsdr", available: true, recordsOf: (b) => b,
      fetchOne: async (n) => ({ httpStatus: 200, body: [{ office: "US", applicationNumber: n.number, kind: "application",
        statusCode: "X", statusText: "Recorded", ...(on ? { activity: [{ part, complete: true, entries }] } : {}) }] }) });
    const act = async (action, watchId, args = {}) => {
      process.env[REHEARSAL_ACTIVITY_SETTING] = portal === on ? "on" : "off";
      const principal = makePrincipal({ email: scope.sub, grants });
      const request = { account: scope.accounts[0], ...args, activity: !on };
      if (!portal) return watchTool("watch_" + (action === "read" ? "mark_read" : action), { ...request, watchId },
        { scope }, { ...d, sourceFor, now, env: on ? { ...ENV, [REHEARSAL_ACTIVITY_SETTING]: "on" } : ENV });
      const tail = action === "get" ? [watchId] : watchId ? [watchId, action] : action === "find" ? ["find"] : [];
      return (await watchRoutes({ workspaceRoot: d.root, now, watching: true, watchSourceFor: sourceFor }, {
        method: ["get", "list"].includes(action) ? "GET" : "POST", parts: ["portal", "api", "watch", ...tail], principal, grantsHere: grants, body: request, query: request,
      })).json;
    };
    const start = async () => {
      const { read } = await act("find", null, filing);
      return act("start", null, { ...filing, [portal ? "preview" : "evidence"]: read });
    };
    const { started } = await start();
    assert.equal(started.startedActivity.parts[part].entries[0].text, entry.text);
    day++;
    const file = filingFile(d.root, started.filingKey);
    // In a fresh store the confirmed list is valid. After an off pass, a request can see
    // the switch on before the worker has given this filing its new silent baseline.
    const period = join(d.root, WATCHING_DIR, "activity-period.json");
    const initial = load(file);
    const pending = phase.startsWith("pending");
    const transition = phase === "off" ? { state: "off", version: 2, since: now().toISOString() }
      : { state: "on", version: 3, since: now().toISOString(),
        pending: pending ? [phase === "pending-key" ? { file, key: started.filingKey } : { file }] : [] };
    save(period, transition);
    if (phase === "disabled-client") on = false;
    entries = [entry, next];
    if (pending) assert.ok((await act("find", null, { ...filing, number: "00000456" })).read.activity);
    const found = (await act("find", null, filing)).read;
    assert.equal(found.activity, null);
    assert.deepEqual(found.activityExpected, []);
    assert.equal((await start()).existing.startedActivity, null);
    scope = second;
    const { started: added } = await start();
    assert.equal(added.startedActivity, null);
    assert.equal(load(watchFile(d.root, added)).startedActivity, null);
    const waiting = (await act("get", added.id)).watch;
    assert.equal(waiting.firstReadActivity, null);
    if (pending) assert.equal(waiting.coverage[part].warning, "unchecked");
    else assert.equal(waiting.coverage, null);
    assert.deepEqual(load(file).activity, initial.activity);
    assert.deepEqual(load(file).events.filter((e) => e.kind === "activity"), []);
    day++;
    if (phase === "disabled-client") {
      // Only this client withheld the lists. The worker must still tell the first
      // follower about the change that arrived between its own active reads.
      assert.equal(load(file).activityOff, undefined);
      save(file, recordActivity(load(file), { part, source: "uspto-tsdr", complete: true, entries }, { now: now() }).filing);
      assert.deepEqual((await act("get", added.id)).watch.unread, []);
      scope = ANNA_SIGNED_IN;
      on = true;
      const current = (await act("get", started.id)).watch;
      assert.equal(current.unread.length, 1);
      assert.deepEqual(current.history.filter((e) => e.kind === "activity").map((e) => e.entries[0].text), [next.text]);
      continue;
    }
    assert.equal(load(file).activityOff, true);
    save(period, { state: "on", version: 3, since: now().toISOString(), pending: [] });
    assert.ok((await act("find", null, filing)).read.activity);
    assert.equal((await act("get", added.id)).watch.firstReadActivity, null, "an older baseline is still not this period's first read");
    save(file, recordActivity(load(file), { part, source: "uspto-tsdr", complete: true, entries: [entry, next] }, { now: now() }).filing);
    assert.deepEqual(load(file).events.filter((e) => e.kind === "activity"), [], "the first read is silent");
    assert.equal((await act("get", added.id)).watch.firstReadActivity.at, now().toISOString());
    scope = ANNA_SIGNED_IN;
    const saved = () => load(watchFile(d.root, started));
    day++;
    entries = [entry, next, fresh];
    save(file, recordActivity(load(file), { part, source: "uspto-tsdr", complete: true, entries }, { now: now() }).filing);
    const seq = load(file).events.find((e) => e.kind === "activity").seq;
    assert.equal((await act("list")).items[0].latestActivity.text, fresh.text);
    if (pending) save(period, { ...transition, since: now().toISOString() });
    else on = false;
    assert.equal((await act("list")).items[0].latestActivity, null);
    assert.deepEqual((await act("get", started.id)).watch.unread, []);
    assert.equal((await start()).existing.startedActivity, null);
    assert.equal((await act("read", started.id, { seq })).marked, false);
    assert.deepEqual(saved().read, []);
    assert.equal((await act("stop", started.id)).stopped.startedActivity, null);
    assert.equal((await start()).stopped.startedActivity, null);
    assert.equal((await act("resume", started.id)).resumed.startedActivity, null);
    assert.deepEqual(saved().startedActivity, started.startedActivity);
    if (pending) save(period, { state: "on", version: 3, since: now().toISOString(), pending: [] });
    on = true;
    assert.deepEqual((await start()).existing.startedActivity, started.startedActivity);
    assert.equal((await act("read", started.id, { seq })).marked, true);
    assert.deepEqual(saved().read, [seq]);
    on = false;
    const { read } = await act("find", null, filing);
    const changed = { ...read, statusKey: "Y", status: { text: "Registered", code: "Y", date: "2032-01-02" } };
    const status = afterCheck(load(file), changed, { now: now(), intervalMs: 3_600_000 });
    save(file, status.filing);
    const change = status.newEvents.find((e) => e.kind === "change").seq;
    assert.equal((await act("read", started.id, { seq: change })).marked, true);
    assert.deepEqual((await start()).existing.read, [change]);
    assert.deepEqual((await act("stop", started.id)).stopped.read, [change]);
    assert.deepEqual((await start()).stopped.read, [change]);
    assert.deepEqual((await act("resume", started.id)).resumed.read, [change]);
    assert.deepEqual(saved().read, [seq, change]);
    on = true;
    assert.deepEqual((await start()).existing.read, [seq, change]);
  }
});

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

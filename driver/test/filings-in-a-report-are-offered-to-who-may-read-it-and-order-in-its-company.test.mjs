// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the portal's report-filings route on a temporary pool, an invented guest list and a stand-in office
//
// FILINGS IN THIS REPORT ARE OFFERED TO WHO MAY READ THE REPORT AND ORDER CLEARANCES IN ITS COMPANY, WITH WATCHING ON.
//
// Three checks in order: the report's own (who may read this run), then the clearance-order permission in the report's
// company, then watching on. Any check failing gives no list. A report published before the list has none. Each row is
// the list's as saved, with the reader's own watch matched on office and normalised number, and a row whose number
// cannot be watched says why. Every person, company and filing is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makePrincipal } from "../portal-access.mjs";
import { watchRoutes } from "../portal-routes/watch.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const grants = {
  tenants: {
    example: { name: "Example", accounts: ["example-studio"], users: { "anna@example.invalid": ["example-studio"], "viewer@example.invalid": ["example-studio"] } },
    other: { name: "Other", accounts: ["other-studio"], users: { "outsider@example.invalid": ["other-studio"] } },
  },
  people: { "anna@example.invalid": { run: true }, "viewer@example.invalid": {}, "outsider@example.invalid": { run: true } },
};
const ANNA = makePrincipal({ email: "anna@example.invalid", grants });
const VIEWER = makePrincipal({ email: "viewer@example.invalid", grants });
const OUTSIDER = makePrincipal({ email: "outsider@example.invalid", grants });
const RUN = "tmpwatch-2026-12-16-a";
const LIST = { version: 1, issued: "2026-12-16 · 09:00 GMT+1", issuedAt: "2026-12-16T08:00:00.000Z", rows: [
  { uri: "/mark/em/099999952", office: "EU", applicationNumber: "99999952", registrationNumber: null, mark: "KIVOLUNA", owner: "Example Holdings", status: "Application published", document: null },
  { uri: "/mark/us/00000045", office: "US", applicationNumber: "00000045", registrationNumber: "7000001", mark: "KIVOLUNE", owner: "Example Studio", status: "Registered", document: null },
  { uri: "/mark/us/7000002", office: "US", applicationNumber: null, registrationNumber: "7000002", mark: "KIVOLUNE", owner: "Example Studio", status: "Registered", document: null },
  { uri: "/mark/us/7000003", office: "US", applicationNumber: "7000003", registrationNumber: null, mark: "KIVOLUNE", owner: "Example Studio", status: "Registered", document: null },
] };

function door({ watching = true, list = LIST } = {}) {
  const root = mkdtempSync(join(tmpdir(), "report-filings-"));
  MADE.push(root);
  const poolRoot = join(root, "pool");
  mkdirSync(join(poolRoot, RUN), { recursive: true });
  writeFileSync(join(poolRoot, RUN, "meta.json"), JSON.stringify({ runId: RUN, customerKey: "example-studio", organisation: null }));
  if (list) writeFileSync(join(poolRoot, RUN, "watch-filings.json"), JSON.stringify(list));
  const source = { id: "euipo", office: "EU", available: true, label: "EUIPO", checks: "hourly", recordsOf: (b) => b,
    fetchOne: async (n) => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: n.number, kind: "application", mark: "KIVOLUNA", owners: ["Example Holdings"],
      statusCode: "APPLICATION_PUBLISHED", statusText: "APPLICATION_PUBLISHED", statusDate: "2026-11-02" }] }) };
  const svc = { workspaceRoot: join(root, "ws"), poolRoot, watching, defaultAgent: "example-assistant", now: () => new Date("2026-12-16T09:00:00Z"), watchSourceFor: () => source };
  const ask = (principal, method, path, data = {}) => watchRoutes(svc, { method, parts: path.split("/").filter(Boolean), principal,
    query: method === "GET" ? data : {}, body: method === "POST" ? { account: "example-studio", ...data } : undefined });
  return { ask };
}
const REPORT = `/portal/api/watch/report/${RUN}`;

test("each row is the list's as saved, with the reader's own watch matched on office and normalised number", async () => {
  const d = door();
  const before = await d.ask(ANNA, "GET", REPORT);
  assert.equal(before.status, 200);
  assert.deepEqual([before.json.watching, before.json.statusesAt, before.json.company], [true, LIST.issuedAt, { account: "example-studio", organisation: null }]);
  assert.deepEqual(before.json.filings.map((r) => [r.office, r.applicationNumber, r.number, r.watch, r.refused]), [
    ["EU", "99999952", "099999952", null, null],
    ["US", "00000045", "00000045", null, null],
    ["US", null, null, null, "no-application-number"],
    ["US", "7000003", null, null, "registration-number"],
  ]);
  assert.deepEqual(before.json.filings[1], { office: "US", applicationNumber: "00000045", registrationNumber: "7000001", mark: "KIVOLUNE", owner: "Example Studio",
    status: "Registered", uri: "/mark/us/00000045", document: null, number: "00000045", watch: null, refused: null });

  const found = await d.ask(ANNA, "POST", "/portal/api/watch/find", { office: "EU", number: "099999952" });
  const started = await d.ask(ANNA, "POST", "/portal/api/watch", { office: "EU", number: "099999952", preview: found.json.read });
  const id = started.json.started.id;
  assert.deepEqual((await d.ask(ANNA, "GET", REPORT)).json.filings[0].watch, { id, state: "active" }, "Watching");
  await d.ask(ANNA, "POST", `/portal/api/watch/${id}/stop`);
  assert.deepEqual((await d.ask(ANNA, "GET", REPORT)).json.filings[0].watch, { id, state: "stopped" }, "Stopped");
});

test("no list for a reader who may not read the report, or may read it but not order clearances in its company", async () => {
  const d = door();
  assert.equal((await d.ask(OUTSIDER, "GET", REPORT)).status, 404, "another company's report is not there");
  const viewer = await d.ask(VIEWER, "GET", REPORT);
  assert.equal(viewer.status, 404, "reading the report is not enough");
  assert.equal(viewer.json.filings, undefined);
  for (const bad of ["../pool", "..", ".hidden"]) assert.equal((await d.ask(ANNA, "GET", `/portal/api/watch/report/${encodeURIComponent(bad)}`)).status, 404);
  assert.equal((await d.ask(ANNA, "GET", "/portal/api/watch/report/no-such-run")).status, 404);
});

test("with watching off there is no list, and a report published before the list has none", async () => {
  assert.deepEqual((await door({ watching: false }).ask(ANNA, "GET", REPORT)).json, { watching: false });
  assert.deepEqual((await door({ list: null }).ask(ANNA, "GET", REPORT)).json, { watching: true, filings: null });
});

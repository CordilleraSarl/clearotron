// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ORGANISATION'S OWN KEY IS ADDED, REPLACED AND REMOVED ON ITS KEY PAGE, by a person with Manage on the whole
// organisation, and the New clearance screen then names that organisation's register.
//
// The key is checked with its register before it is kept, by a call stubbed here (no request leaves the test), and it
// is in no answer and no audit line. A person without Manage on the whole organisation meets the portal's 404. An
// invented installation: Orchard Trial on the free registers, the installation itself on Clarivate.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerKeyRoutes } from "../portal-routes/register-key.mjs";
import { makePrincipal, PortalDeny } from "../portal-access.mjs";
import { openOwnKey } from "../register-keys.mjs";
import { registerShownFor } from "../order-register.mjs";
import { buildFlagSnapshot, registerLabelFor, registerTerritoriesFor } from "../flag-snapshot.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
// Invented, and joined at run time so the tree's secret scan does not read it as a real key.
const KEY = ["invented", "orchard", "register", "key"].join("-");

const GRANTS = {
  tenants: {
    "orchard-trial": { name: "Orchard Trial", accounts: ["orchard-goods"], register: "free-tier",
      users: { "manager@orchard.example": "*", "member@orchard.example": "*", "brand-lead@orchard.example": ["orchard-goods"] } },
  },
  people: {
    "manager@orchard.example": { run: true, manage: true },
    "member@orchard.example": { run: true },
    "brand-lead@orchard.example": { run: true, manage: true },
    "staff@install.example": { run: true, manage: true, everything: true },
  },
};

function page() {
  const dir = join(mkdtempSync(join(tmpdir(), "clearotron-key-page-")), "register-keys");
  TEMP.push(join(dir, ".."));
  const audited = [];
  const checked = [];
  const svc = {
    audit: (row) => audited.push(row), registerKeysAt: () => dir, installRegister: "clarivate",
    checkKey: async (register, key) => { checked.push(register); return key === KEY ? { ok: true } : register === "signa" ? { ok: false, refused: true } : { ok: false, refused: false, unchecked: true }; },
  };
  const ask = (email, method, { body = {}, query = {} } = {}) => registerKeyRoutes(svc,
    { method, parts: ["portal", "api", "register-key"], principal: makePrincipal({ email, grants: GRANTS }), grantsHere: GRANTS, body, query });
  return { ask, dir, audited, checked };
}

test("a manager of the whole organisation sees its register, and no key", async () => {
  const { ask } = page();
  const r = await ask("manager@orchard.example", "GET");
  assert.equal(r.status, 200);
  assert.equal(r.json.organisation, "orchard-trial");
  assert.equal(r.json.register.id, "free-tier");
  assert.equal(r.json.register.label, "Free tier (EUIPO + USPTO local index)");
  assert.equal(r.json.own, null);
  assert.deepEqual(r.json.choices.map((c) => c.id), ["signa", "clarivate", "corsearch"]);
});

test("a key the register accepts is kept, and the organisation's next searches use that register", async () => {
  const { ask, dir, audited, checked } = page();
  const r = await ask("manager@orchard.example", "POST", { body: { tenant: "orchard-trial", register: "signa", key: KEY } });
  assert.equal(r.status, 200);
  assert.equal(r.json.outcome, "saved");
  assert.equal(r.json.register.id, "signa");
  assert.equal(r.json.own.register.id, "signa");
  assert.deepEqual(checked, ["signa"], "the key was kept without being checked");
  assert.equal(openOwnKey("orchard-trial", "signa", { dir }), KEY);
  assert.ok(!JSON.stringify(r.json).includes(KEY), "the key came back in the answer");
  assert.ok(!JSON.stringify(audited).includes(KEY), "the key is in the audit");
  assert.deepEqual(audited.map((a) => [a.by, a.organisation, a.register, a.action]), [["manager@orchard.example", "orchard-trial", "signa", "added"]]);
  // Removed: back to the register it was assigned, never the installation's.
  const d = await ask("manager@orchard.example", "DELETE", { query: { tenant: "orchard-trial" } });
  assert.equal(d.json.outcome, "removed");
  assert.equal(d.json.register.id, "free-tier");
  assert.equal(openOwnKey("orchard-trial", "signa", { dir }), null);
});

test("a key the register refuses, or one it cannot be asked about, is not kept", async () => {
  const { ask, dir } = page();
  const refused = await ask("manager@orchard.example", "POST", { body: { tenant: "orchard-trial", register: "signa", key: "sk_wrong" } });
  assert.deepEqual({ ok: refused.json.ok, outcome: refused.json.outcome }, { ok: false, outcome: "refused" });
  const unchecked = await ask("manager@orchard.example", "POST", { body: { tenant: "orchard-trial", register: "corsearch", key: "a-session" } });
  assert.deepEqual({ ok: unchecked.json.ok, outcome: unchecked.json.outcome }, { ok: false, outcome: "unchecked" });
  assert.equal(openOwnKey("orchard-trial", "signa", { dir }), null);
  assert.equal(openOwnKey("orchard-trial", "corsearch", { dir }), null);
  const bad = await ask("manager@orchard.example", "POST", { body: { tenant: "orchard-trial", register: "free-tier", key: KEY } });
  assert.equal(bad.status, 400, "a key was taken for the free registers");
});

test("no one without Manage on the whole organisation reaches the page", async () => {
  const { ask } = page();
  for (const who of ["member@orchard.example", "brand-lead@orchard.example", "stranger@elsewhere.example"]) {
    await assert.rejects(() => ask(who, "GET", { query: { tenant: "orchard-trial" } }), (e) => e instanceof PortalDeny && (e.status === 404 || e.status === 403), who);
  }
  // A person who sees everything manages any organisation's key, naming it.
  const staff = await ask("staff@install.example", "GET", { query: { tenant: "orchard-trial" } });
  assert.equal(staff.status, 200);
});

test("New clearance names the order's organisation register, and what it reaches", () => {
  const snapshot = buildFlagSnapshot({}, { capturedAt: "2026-12-17T00:00:00Z", registerProvider: "clarivate", registerLabel: "Clarivate Compumark",
    registerTerritories: ["European Union", "France", "United States"],
    organisationRegisters: { "free-tier": { label: "Free tier (EUIPO + USPTO local index)", canCount: true, territories: ["European Union", "United States"] } } });
  const dir = join(mkdtempSync(join(tmpdir(), "clearotron-key-shown-")), "register-keys");
  TEMP.push(join(dir, ".."));
  const shown = registerShownFor({ profileKey: "orchard-goods" }, { snapshot, grants: GRANTS, keysDir: dir });
  assert.equal(shown, "free-tier");
  assert.equal(registerLabelFor(snapshot, shown), "Free tier (EUIPO + USPTO local index)");
  assert.deepEqual(registerTerritoriesFor(snapshot, shown), ["European Union", "United States"], "France was offered on the free registers");
  // A company no organisation holds keeps the installation's register, as before.
  assert.equal(registerShownFor({ profileKey: "unfiled" }, { snapshot, grants: GRANTS, keysDir: dir }), undefined);
  assert.deepEqual(registerTerritoriesFor(snapshot, undefined), ["European Union", "France", "United States"]);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A YES ON THE WAITING LIST ENROLS THE PERSON, WITH NOBODY ELSE ACTING, AND REMOVAL UNDOES IT.
//
// After a yes, in one step: a new organisation named for the firm, one company, the free registers, the trial plan, the
// person with Run and Manage, the address at the sign-in door, and the welcome owed. An organisation or address that
// already exists is never joined or changed. An enrolment stopped part-way resumes without making a second
// organisation. Removing an organisation takes its people out of the access file and off the sign-in door. The sign-in
// door here is the stand-in that records each call; every name and address is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addRequest, answerRequest, listRequests } from "../access-requests.mjs";
import { enrolRequest, removeOrganisationPeople, addressesIn, ENROLMENT_REGISTER } from "../access-enrolment.mjs";
import { recordingDoor } from "../access-door.mjs";
import { TRIAL_PLAN } from "../../shared/organisation-plan.mjs";
import { assertGrantsShape } from "../../shared/scope.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const T0 = new Date("2026-12-18T09:00:00Z");

/** A workspace with a waiting list, an access file holding the installation's own organisation, and a company store. */
function install() {
  const root = mkdtempSync(join(tmpdir(), "clearotron-enrol-"));
  TEMP.push(root);
  const grantsPath = join(root, "grants.json");
  writeFileSync(grantsPath, JSON.stringify({ tenants: { "harbour-firm": { name: "Harbour Firm", accounts: ["harbour-house"], users: { "staff@harbour.example": "*" } } },
    people: { "staff@harbour.example": { run: true, manage: true } } }));
  const companies = new Set(["harbour-house"]);
  const created = [];
  const store = { companyExists: (k) => companies.has(k), createCompany: async ({ key, name, by }) => { companies.add(key); created.push({ key, name, by }); } };
  const doorFile = join(root, "door.jsonl");
  const door = recordingDoor({ file: doorFile, now: () => T0 });
  const grants = () => JSON.parse(readFileSync(grantsPath, "utf8"));
  const doorCalls = () => { try { return readFileSync(doorFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const ask = (over = {}) => addRequest(root, { name: "Ana Field", email: "ana.field@ridgeline.example", firm: "Ridgeline Partners", role: "Counsel",
    country: "CH", wantsToSearch: "A coffee brand", termsAccepted: true, ...over }, { termsVersion: "trial-terms-1", now: T0 }).id;
  const yes = (id) => answerRequest(root, { id, decision: "yes", by: "assistant-of-the-owner", now: T0 });
  const enrol = (id, over = {}) => enrolRequest(root, id, { grantsPath, ...store, door, now: () => T0, ...over });
  return { root, grantsPath, grants, doorCalls, created, ask, yes, enrol, door };
}

test("a yes makes the organisation, its company, the free registers, the trial plan and the person, and admits them at the door", async () => {
  const s = install();
  const id = s.ask();
  s.yes(id);
  const r = await s.enrol(id);
  assert.equal(r.enrolment.state, "done");
  const g = s.grants();
  assertGrantsShape(g, "after enrolment");
  const org = g.tenants["ridgeline-partners"];
  assert.equal(org.name, "Ridgeline Partners");
  assert.deepEqual(org.accounts, ["ridgeline-partners"]);
  assert.equal(org.register, ENROLMENT_REGISTER, "an enrolled organisation always has a register assigned");
  assert.deepEqual(org.plan, JSON.parse(JSON.stringify(TRIAL_PLAN)));
  assert.equal(org.users["ana.field@ridgeline.example"], "*");
  assert.deepEqual(g.people["ana.field@ridgeline.example"], { run: true, manage: true });
  assert.deepEqual(s.created, [{ key: "ridgeline-partners", name: "Ridgeline Partners", by: "assistant-of-the-owner" }]);
  assert.deepEqual(s.doorCalls().map((c) => [c.call, c.email]), [["admit", "ana.field@ridgeline.example"]]);
  assert.deepEqual(r.welcome, { email: "ana.field@ridgeline.example", name: "Ana Field", organisation: "Ridgeline Partners", company: "ridgeline-partners" });
  const [listed] = listRequests(s.root, { state: "all", by: "assistant-of-the-owner", now: T0 }).requests;
  assert.ok(listed.owedToYou.includes("welcome"), "the welcome is owed once enrolment is done");
  // Done is done: a second call changes nothing.
  await s.enrol(id);
  assert.equal(s.doorCalls().length, 1);
});

test("a firm whose name is taken gets a new organisation and company of its own, never the existing one", async () => {
  const s = install();
  const first = s.ask();
  s.yes(first);
  await s.enrol(first);
  const second = s.ask({ email: "ben.ward@another-ridgeline.example" });
  s.yes(second);
  const r = await s.enrol(second);
  assert.deepEqual([r.enrolment.organisation, r.enrolment.company], ["ridgeline-partners-2", "ridgeline-partners-2"]);
  const g = s.grants();
  assert.deepEqual(Object.keys(g.tenants["ridgeline-partners"].users), ["ana.field@ridgeline.example"], "the first organisation gained nobody");
  assert.deepEqual(Object.keys(g.tenants["ridgeline-partners-2"].users), ["ben.ward@another-ridgeline.example"]);
});

test("an address that already has access is not enrolled, and nothing it holds changes", async () => {
  const s = install();
  const id = s.ask({ email: "staff@harbour.example" });
  s.yes(id);
  const before = s.grants();
  const r = await s.enrol(id);
  assert.equal(r.enrolment.state, "stopped");
  assert.equal(r.enrolment.stopped.why, "already-has-access");
  assert.deepEqual(s.grants(), before);
  assert.equal(s.doorCalls().length, 0);
});

test("an enrolment stopped part-way resumes from the step it reached, and never makes a second organisation", async () => {
  const s = install();
  const id = s.ask();
  s.yes(id);
  // The door is down: the company and the grants are done, the door is not, and nothing says the person is in.
  const down = { kind: "record", admit: async () => { throw new Error("the sign-in door could not be reached"); } };
  await assert.rejects(s.enrol(id, { door: down }), /could not be reached/);
  let r = listRequests(s.root, { state: "all", by: "x", now: T0 }).requests[0];
  assert.equal(r.enrolment.state, "enrolling");
  assert.match(r.enrolment.lastError.message, /could not be reached/);
  assert.ok(r.enrolment.steps.company && r.enrolment.steps.grants && !r.enrolment.steps.door);
  assert.ok(!r.welcome, "no welcome is owed before the person can sign in");
  // No door configured at all: the same, with the reason, and nothing more is done.
  r = await s.enrol(id, { door: null });
  assert.equal(r.enrolment.state, "enrolling");
  assert.match(r.enrolment.lastError.message, /no sign-in door is configured/);
  // The door is back: it resumes at the door.
  r = await s.enrol(id);
  assert.equal(r.enrolment.state, "done");
  assert.equal(r.enrolment.lastError, undefined);
  assert.equal(Object.keys(s.grants().tenants).filter((k) => k.startsWith("ridgeline-partners")).length, 1, "one organisation");
  assert.equal(s.created.length, 1, "one company");
});

test("an installation with no sign-in door makes nothing for a yes, and says why", async () => {
  const s = install();
  const id = s.ask();
  s.yes(id);
  const before = s.grants();
  const r = await s.enrol(id, { door: null });
  assert.equal(r.enrolment.state, "enrolling");
  assert.match(r.enrolment.lastError.message, /no sign-in door is configured/);
  assert.deepEqual(s.grants(), before, "no organisation or person was written");
  assert.equal(s.created.length, 0, "no company was made");
});

test("a request answered no, or not yet, is never enrolled", async () => {
  const s = install();
  const id = s.ask();
  await assert.rejects(s.enrol(id), /was not answered yes/);
  answerRequest(s.root, { id, decision: "no", by: "assistant-of-the-owner", now: T0 });
  await assert.rejects(s.enrol(id), /was not answered yes/);
  assert.equal(addressesIn(s.grants()).has("ana.field@ridgeline.example"), false);
});

test("removing an organisation takes its people out of the access file and off the door, and keeps anyone who holds other access", async () => {
  const s = install();
  const id = s.ask();
  s.yes(id);
  await s.enrol(id);
  // A colleague who also holds the installation's own organisation.
  const g = s.grants();
  g.tenants["ridgeline-partners"].users["staff@harbour.example"] = "*";
  writeFileSync(s.grantsPath, JSON.stringify(g));
  const out = await removeOrganisationPeople("ridgeline-partners", { grantsPath: s.grantsPath, door: s.door });
  assert.deepEqual(out.removed, ["ana.field@ridgeline.example"]);
  assert.deepEqual(out.keptElsewhere, ["staff@harbour.example"]);
  const after = s.grants();
  assert.equal(addressesIn(after).has("ana.field@ridgeline.example"), false, "the access file no longer admits the address");
  assert.deepEqual(after.tenants["ridgeline-partners"].users, {}, "the organisation stays, with nobody in it");
  assert.equal(after.tenants["harbour-firm"].users["staff@harbour.example"], "*", "the other access is untouched");
  assert.deepEqual(s.doorCalls().map((c) => [c.call, c.email]), [["admit", "ana.field@ridgeline.example"], ["remove", "ana.field@ridgeline.example"]]);
});

test("the daily summary counts the enrolled organisations' searches per organisation and per person, the failed ones, and own keys, as the usage record holds them", async () => {
  const { appendFileSync, mkdirSync } = await import("node:fs");
  const { summariseRequests } = await import("../access-requests.mjs");
  const { trialActivity } = await import("../trial-summary.mjs");
  const { matterLedgerPath } = await import("../usage-ledger.mjs");
  const s = install();
  const id = s.ask();
  s.yes(id);
  await s.enrol(id);
  const qdir = join(s.root, "queue");
  mkdirSync(qdir, { recursive: true });
  const day = "2026-12-18";
  const at = Date.parse("2026-12-18T10:00:00Z");
  const row = (over) => appendFileSync(matterLedgerPath(qdir), JSON.stringify({ ts: at, organisation: "ridgeline-partners", profileKey: "ridgeline-partners",
    person: "ana.field@ridgeline.example", product: "knockout-search", clientPrincipal: true, ...over }) + "\n");
  row({});
  row({ product: "full-country-search", searches: 2 });
  row({ failed: true });
  row({ organisation: "harbour-firm", profileKey: "harbour-house", person: "staff@harbour.example" });   // not enrolled by the list
  row({ ts: Date.parse("2026-12-17T10:00:00Z") });   // another day
  const keysDir = join(s.root, "keys");
  mkdirSync(keysDir, { recursive: true });
  appendFileSync(join(keysDir, "changes.jsonl"), JSON.stringify({ at: "2026-12-18T11:00:00Z", by: "ana.field@ridgeline.example", organisation: "ridgeline-partners", register: "signa", action: "added" }) + "\n");
  const activity = ({ day: d, organisations }) => trialActivity({ day: d, organisations, queueDirs: [qdir], keysDir });
  const sum = summariseRequests(s.root, { day, activity });
  assert.deepEqual(sum.organisations, { "ridgeline-partners": "Ridgeline Partners" });
  assert.deepEqual(sum.searches, { total: 4, failed: 1, byOrganisation: { "ridgeline-partners": { searches: 4, failed: 1 } }, byPerson: { "ana.field@ridgeline.example": 4 } });
  assert.deepEqual(sum.ownKeys, ["ridgeline-partners"]);
  assert.equal(sum.empty, false);
  // A day on which nothing happened has nothing to report, and no summary is owed.
  assert.equal(summariseRequests(s.root, { day: "2026-12-20", activity }).empty, true);
});

test("a removal the door stopped leaves the access file as it was, and running it again finishes it", async () => {
  const s = install();
  const id = s.ask();
  s.yes(id);
  await s.enrol(id);
  const before = s.grants();
  const down = { remove: async () => { throw new Error("the sign-in door could not be reached"); } };
  await assert.rejects(removeOrganisationPeople("ridgeline-partners", { grantsPath: s.grantsPath, door: down }), /could not be reached/);
  assert.deepEqual(s.grants(), before, "the file kept the person, so a second run still knows whom to take off the door");
  const out = await removeOrganisationPeople("ridgeline-partners", { grantsPath: s.grantsPath, door: s.door });
  assert.deepEqual(out.removed, ["ana.field@ridgeline.example"]);
  assert.equal(addressesIn(s.grants()).has("ana.field@ridgeline.example"), false);
});

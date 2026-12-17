// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE SIGN-IN DOOR ADMITS EVERY ADDRESS IT IS GIVEN, KEEPS THE POLICY'S OWN SETTINGS, AND FREES A REMOVED PERSON'S SEAT.
//
// Admitting an address reads the trial policy and writes it back with the address added. Two enrolments at once must
// not each write back a list missing the other's address: the read and the write are held under one lock, and each
// change is read back before it is reported. A Cloudflare stand-in plays the API here; nothing leaves the machine.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudflareDoor } from "../access-door.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });

/** A stand-in for Cloudflare's policy, user and seat calls, slow enough that two callers interleave. */
function fakeCloudflare() {
  const policy = { id: "pol-1", uid: "pol-1", name: "Trial people", decision: "allow", reusable: true, app_count: 2,
    include: [{ email: { email: "earlier@trial.example" } }], exclude: [], require: [], session_duration: "24h",
    approval_required: false, purpose_justification_required: false, created_at: "2026-12-17T00:00:00Z" };
  const calls = [];
  const users = [{ email: "ana@trial.example", seat_uid: "seat-ana" }];
  const fetchImpl = async (url, init) => {
    const method = init?.method ?? "GET";
    const path = new URL(url).pathname.replace(/^\/client\/v4\/accounts\/acct-1/, "");
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    await new Promise((r) => setTimeout(r, 15));
    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result: structuredClone(result) }) });
    if (path === "/access/policies/pol-1" && method === "GET") return ok(policy);
    if (path === "/access/policies/pol-1" && method === "PUT") { Object.assign(policy, body); return ok(policy); }
    if (path === "/access/users" && method === "GET") return ok(users.filter((u) => u.email === new URL(url).searchParams.get("email")));
    if (path === "/access/seats" && method === "PATCH") return ok(body);
    return { ok: false, status: 404, json: async () => ({ success: false, errors: [{ code: 7003 }] }) };
  };
  return { policy, calls, fetchImpl };
}

const lockFile = () => { const d = mkdtempSync(join(tmpdir(), "clearotron-door-")); TEMP.push(d); return join(d, "grants.json.sign-in-door"); };
const emails = (p) => p.include.map((r) => r.email.email);

test("two admissions at once both land, because the policy's read and write are held together", async () => {
  const cf = fakeCloudflare();
  const door = cloudflareDoor({ token: "invented-token", accountId: "acct-1", policyId: "pol-1", fetchImpl: cf.fetchImpl, lockFile: lockFile() });
  await Promise.all([door.admit("ana@trial.example"), door.admit("Ben@Trial.example")]);
  assert.deepEqual(emails(cf.policy).sort(), ["ana@trial.example", "ben@trial.example", "earlier@trial.example"]);
});

test("CONTROL: without the lock, the second write drops the first address, and the read-back refuses to call it done", async () => {
  const cf = fakeCloudflare();
  const door = cloudflareDoor({ token: "invented-token", accountId: "acct-1", policyId: "pol-1", fetchImpl: cf.fetchImpl, lockFile: null });
  const results = await Promise.allSettled([door.admit("ana@trial.example"), door.admit("ben@trial.example")]);
  assert.ok(results.some((r) => r.status === "rejected" && /not in it when read back/.test(r.reason?.message)),
    `an address lost to the race was reported as admitted: ${JSON.stringify(results.map((r) => r.status))}`);
});

test("a write carries every setting the policy holds, and none of the fields Cloudflare sets itself", async () => {
  const cf = fakeCloudflare();
  const door = cloudflareDoor({ token: "invented-token", accountId: "acct-1", policyId: "pol-1", fetchImpl: cf.fetchImpl, lockFile: lockFile() });
  await door.admit("ana@trial.example");
  const put = cf.calls.find((c) => c.method === "PUT").body;
  for (const k of ["name", "decision", "exclude", "require", "session_duration", "approval_required", "purpose_justification_required"]) assert.ok(k in put, `${k} was not written back`);
  for (const k of ["id", "uid", "created_at", "app_count", "reusable"]) assert.ok(!(k in put), `${k} was written`);
  // Admitting an address already in the policy writes nothing.
  const writes = cf.calls.filter((c) => c.method === "PUT").length;
  assert.deepEqual(await door.admit("ana@trial.example"), { admitted: true, already: true, via: "cloudflare" });
  assert.equal(cf.calls.filter((c) => c.method === "PUT").length, writes);
});

test("removal takes the address off the policy and frees the person's seat", async () => {
  const cf = fakeCloudflare();
  const door = cloudflareDoor({ token: "invented-token", accountId: "acct-1", policyId: "pol-1", fetchImpl: cf.fetchImpl, lockFile: lockFile() });
  await door.admit("ana@trial.example");
  const out = await door.remove("ana@trial.example");
  assert.deepEqual(out, { removed: true, seatsFreed: 1, via: "cloudflare" });
  assert.deepEqual(emails(cf.policy), ["earlier@trial.example"]);
  assert.deepEqual(cf.calls.find((c) => c.method === "PATCH").body, [{ seat_uid: "seat-ana", access_seat: false, gateway_seat: false }]);
  // The token reaches Cloudflare only in its header, never in a body.
  assert.equal(JSON.stringify(cf.calls).includes("invented-token"), false);
});

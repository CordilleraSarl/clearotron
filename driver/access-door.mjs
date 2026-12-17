// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// access-door.mjs — admitting one address at the sign-in door in front of the portal, and taking it away again.
//
// The portal and the operations door admit an address from the grants file at every sign-in, with no restart
// (shared/scope.mjs addressesInGrants). In front of them, Cloudflare Access decides who reaches them at all. Enrolment
// after a yes (access-enrolment.mjs) therefore adds the address to one Access policy kept for the people the waiting
// list admits, and removal takes it off again and frees the seat the person held.
//
// Three doors, chosen by the settings:
//   cloudflare  CF_ACCESS_API_TOKEN, CF_ACCOUNT_ID and CF_ACCESS_TRIAL_POLICY are all set. The token needs
//               "Access: Policies Write" to change the policy and "Access: Users Write" to free a seat. Only the one
//               policy named is ever read or written.
//   record      CLEAROTRON_ACCESS_DOOR_RECORD names a file: every call is written there as one JSON line, and none
//               leaves the machine. For an installation with no Cloudflare door, such as a test machine.
//   none        neither: an admission cannot be made, and enrolment stops before it says the person is in.
//
// The endpoints and permissions are Cloudflare's, read on its pages on 2026-12-16 and 2026-12-17:
//   policies  GET and PUT /accounts/{account_id}/access/policies/{policy_id}
//   users     GET /accounts/{account_id}/access/users?email=…, whose rows carry `seat_uid`
//   seats     PATCH /accounts/{account_id}/access/seats with [{ seat_uid, access_seat: false, gateway_seat: false }]
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { withLock } from "./watch/store.mjs";
import { envFrom } from "../shared/env-aliases.mjs";

const API = "https://api.cloudflare.com/client/v4";
const lower = (s) => String(s ?? "").trim().toLowerCase();

/** The include rule that admits one address. */
const emailRule = (email) => ({ email: { email } });
const ruleEmail = (r) => lower(r?.email?.email);

/** A Cloudflare call that did not do what was asked, with the status and Cloudflare's own error codes, never the token. */
export class DoorRefused extends Error {
  constructor(what, status, errors) {
    super(`the sign-in door refused to ${what} (HTTP ${status}${errors?.length ? `; ${errors.map((e) => e?.code ?? "?").join(", ")}` : ""})`);
    this.name = "DoorRefused"; this.status = status;
  }
}

// The fields Cloudflare sets on a policy itself, which a write does not send back. Every other field read is written
// back as it was, so a setting someone put on the trial policy in the dashboard survives every enrolment.
const READ_ONLY = new Set(["id", "uid", "created_at", "updated_at", "app_count", "reusable"]);

/**
 * The door over Cloudflare Access. `fetchImpl` is the network, for a test to stand in for. `lockFile` is held across
 * each read-and-write of the policy, so two enrolments at once cannot each write back a list missing the other's
 * address; and each change is read back before it is reported, so a change that did not land is never recorded as done.
 */
export function cloudflareDoor({ token, accountId, policyId, fetchImpl = fetch, timeoutMs = 10_000, lockFile = null }) {
  if (!token || !accountId || !policyId) throw new Error("cloudflareDoor: token, accountId and policyId are required");
  const call = async (method, path, body, what) => {
    const res = await fetchImpl(`${API}/accounts/${encodeURIComponent(accountId)}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeoutMs) });
    let json = null;
    try { json = await res.json(); } catch { /* an empty or non-JSON answer is a refusal below */ }
    if (!res.ok || json?.success !== true) throw new DoorRefused(what, res.status, json?.errors);
    return json.result;
  };
  const policyPath = `/access/policies/${encodeURIComponent(policyId)}`;
  // The policy is written back whole, as read, with only its include list changed: a PUT replaces the policy.
  const writePolicy = (p, include, what) => call("PUT", policyPath,
    { ...Object.fromEntries(Object.entries(p ?? {}).filter(([k]) => !READ_ONLY.has(k))), include }, what);
  const readPolicy = () => call("GET", policyPath, undefined, "read the trial sign-in policy");
  const includes = (p, e) => (Array.isArray(p?.include) ? p.include : []).some((r) => ruleEmail(r) === e);
  const held = async (fn) => {
    if (!lockFile) return fn();
    const out = await withLock(lockFile, fn);
    if (out && out.busy === true && Object.keys(out).length === 1) throw new Error("another change to the trial sign-in policy is under way; try again");
    return out;
  };
  return {
    kind: "cloudflare",
    admit: (email) => held(async () => {
      const e = lower(email);
      const p = await readPolicy();
      if (includes(p, e)) return { admitted: true, already: true, via: "cloudflare" };
      await writePolicy(p, [...(Array.isArray(p?.include) ? p.include : []), emailRule(e)], "add an address to the trial sign-in policy");
      if (!includes(await readPolicy(), e)) throw new Error("the address was written to the trial sign-in policy and is not in it when read back");
      return { admitted: true, already: false, via: "cloudflare" };
    }),
    remove: (email) => held(async () => {
      const e = lower(email);
      const p = await readPolicy();
      const include = Array.isArray(p?.include) ? p.include : [];
      const kept = include.filter((r) => ruleEmail(r) !== e);
      if (kept.length !== include.length) {
        await writePolicy(p, kept, "take an address off the trial sign-in policy");
        if (includes(await readPolicy(), e)) throw new Error("the address was taken off the trial sign-in policy and is still in it when read back");
      }
      // The seat a person held is freed only by Cloudflare's seats call; removing them from the policy alone keeps it.
      const users = await call("GET", `/access/users?email=${encodeURIComponent(e)}`, undefined, "look up the person's seat");
      const seats = (Array.isArray(users) ? users : []).filter((u) => lower(u?.email) === e && u?.seat_uid).map((u) => u.seat_uid);
      if (seats.length) await call("PATCH", "/access/seats", seats.map((seat_uid) => ({ seat_uid, access_seat: false, gateway_seat: false })), "free the person's seat");
      return { removed: kept.length !== include.length, seatsFreed: seats.length, via: "cloudflare" };
    }),
  };
}

/** The stand-in: every call written to `file` as one JSON line; nothing leaves the machine. */
export function recordingDoor({ file, now = () => new Date() }) {
  if (!file) throw new Error("recordingDoor: file is required");
  const write = (row) => { mkdirSync(dirname(file), { recursive: true }); appendFileSync(file, `${JSON.stringify({ at: now().toISOString(), ...row })}\n`); };
  return {
    kind: "record",
    async admit(email) { write({ call: "admit", email: lower(email) }); return { admitted: true, already: false, via: "record" }; },
    async remove(email) { write({ call: "remove", email: lower(email) }); return { removed: true, seatsFreed: 0, via: "record" }; },
  };
}

/**
 * The door the settings name, or null when none is (see the header for which settings choose which). Its lock sits
 * beside the access file, which every process that enrols or removes shares.
 */
export function doorFromEnv(env = process.env, { fetchImpl, lockFile = null } = {}) {
  const token = env.CF_ACCESS_API_TOKEN, accountId = env.CF_ACCOUNT_ID, policyId = env.CF_ACCESS_TRIAL_POLICY;
  const grants = envFrom(env, "CLEAROTRON_ACCESS_FILE") || null;
  const lock = lockFile ?? (grants ? `${grants}.sign-in-door` : null);
  if (token && accountId && policyId) return cloudflareDoor({ token, accountId, policyId, lockFile: lock, ...(fetchImpl ? { fetchImpl } : {}) });
  if (env.CLEAROTRON_ACCESS_DOOR_RECORD) return recordingDoor({ file: env.CLEAROTRON_ACCESS_DOOR_RECORD });
  return null;
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// portal-routes/register-key.mjs — /portal/api/register-key, an organisation's own register key.
//
//   GET     what the organisation searches with: the register in force, the one it was assigned, and the key it holds,
//           by register and date. Never the key.
//   POST    { tenant, register, key }: the key is checked with its register by a call that charges nothing
//           (register-key-check.mjs), and kept only if the register accepts it.
//   DELETE  the organisation's key is removed, and its next searches use the register it was assigned.
//
// FOR A PERSON WITH MANAGE ON THE WHOLE ORGANISATION: the organisation's own Generic is in their reach, or they see
// everything. Anyone else meets 404, the portal's answer for a page that is not theirs. Every change is audited by who,
// when, which organisation and which register; the key is in no answer, no audit line and no log.
import { assertPrincipal, genericOrgOf, organisationName, PortalDeny } from "../portal-access.mjs";
import { capabilitiesFor } from "../register-capabilities.mjs";
import { checkRegisterKey } from "../register-key-check.mjs";
import { REGISTER_PROVIDER } from "../driver.config.mjs";
import { ownKeyOf, registerKeysDir, removeOwnKey, saveOwnKey } from "../register-keys.mjs";
import { OWN_KEY_REGISTERS, registerInForce } from "../../shared/organisation-register.mjs";

const MAX_KEY_LENGTH = 4096;
const labelOf = (id) => { try { return capabilitiesFor(id)?.label ?? id; } catch { return id; } };
const named = (id) => (id ? { id, label: labelOf(id) } : null);

/** What the page shows for an organisation. Never the key. */
export function registerKeyState(organisation, grants, { keysDir = registerKeysDir(), installRegister = REGISTER_PROVIDER ?? null } = {}) {
  const own = ownKeyOf(organisation, { dir: keysDir });
  const now = registerInForce({ grants, organisation, ownKey: own, installRegister });
  // What removing the key returns the organisation to: the register it was assigned, else the installation's.
  const without = registerInForce({ grants, organisation, ownKey: null, installRegister });
  return {
    organisation, organisationName: organisationName(grants, organisation),
    register: named(now.register),
    withoutKey: named(without.register),
    assigned: named(now.assigned ?? null),
    own: own ? { register: named(own.register), setAt: own.setAt } : null,
    choices: OWN_KEY_REGISTERS.map(named),
  };
}

export async function registerKeyRoutes({ audit, registerKeysAt = registerKeysDir, checkKey = checkRegisterKey, installRegister = REGISTER_PROVIDER ?? null },
  { method, parts, principal, grantsHere, body, query }) {
  if (parts[1] !== "api" || parts[2] !== "register-key" || parts.length !== 3) return undefined;
  assertPrincipal(principal, { door: true, manage: true });
  const organisation = genericOrgOf(principal, (method === "POST" ? body?.tenant : null) ?? query.tenant ?? null);
  if (!organisation) throw new PortalDeny(400, "name an organisation (?tenant=)");
  const keysDir = registerKeysAt();
  const state = () => registerKeyState(organisation, grantsHere, { keysDir, installRegister });

  if (method === "GET") return { status: 200, json: state() };

  if (method === "POST") {
    const register = String(body?.register ?? "").trim().toLowerCase();
    if (!OWN_KEY_REGISTERS.includes(register))
      return { status: 400, json: { ok: false, error: `register must be one of ${OWN_KEY_REGISTERS.join(", ")}` } };
    const key = typeof body?.key === "string" ? body.key.trim() : "";
    if (!key || key.length > MAX_KEY_LENGTH || /[\r\n]/.test(key))
      return { status: 200, json: { ok: false, outcome: "refused", register: named(register) } };
    const checked = await checkKey(register, key);
    if (!checked.ok) {
      const outcome = checked.refused ? "refused" : "unchecked";
      audit({ event: "register-key", by: principal.email, organisation, register, action: outcome });
      return { status: 200, json: { ok: false, outcome, register: named(register) } };
    }
    const r = saveOwnKey({ organisation, register, key, by: principal.email }, { dir: keysDir });
    audit({ event: "register-key", by: principal.email, organisation, register, action: r.action });
    return { status: 200, json: { ok: true, outcome: "saved", ...state() } };
  }

  if (method === "DELETE") {
    const r = removeOwnKey({ organisation, by: principal.email }, { dir: keysDir });
    if (r.action === "removed") audit({ event: "register-key", by: principal.email, organisation, register: r.register, action: "removed" });
    return { status: 200, json: { ok: true, outcome: r.action === "removed" ? "removed" : "none", ...state() } };
  }
  return { status: 405, json: { error: "method not allowed" } };
}

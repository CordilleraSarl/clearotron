// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// organisation-register.mjs — which register an organisation's searches use, decided in one place.
//
// An installation has one register of its own, chosen when it is installed. An organisation may be given a
// register of its own as well, and separately a key of its own. The register in force for an organisation is:
//
//   1. the register its own key is for, when it holds one;
//   2. else the register it was assigned (`tenants.<org>.register` in the grants file);
//   3. else the installation's register, and only when it was never assigned one.
//
// THE THIRD STEP IS THE ONLY ROAD TO THE INSTALLATION'S REGISTER. An organisation that was assigned a register never
// reaches the installation's register or its key, whatever happens to its own key: removing that key returns it to
// the register it was assigned, and a paid register assigned with no key of its own refuses the order rather than
// borrow the installation's account. The free registers need no key: they are searched with the installation's free
// access to the EU register and its copy of the US register, and no paid account is reached.
//
// `key` names whose credential serves the search, so every later reader can tell the three apart from the run's
// record alone:
//   organisation  the organisation's own key, from the key store (driver/register-keys.mjs);
//   free          the free registers, which use no paid account;
//   install       the installation's register and key, for an organisation never assigned one.
//
// PURE. No file is read here: the grants object and the key store's answer are handed in.

/** The registers an organisation can be assigned or hold a key for, in the order a person is offered them. */
export const ORGANISATION_REGISTERS = Object.freeze(["free-tier", "signa", "clarivate", "corsearch"]);
/** The registers searched on an account of the organisation's own, and so only with its own key. */
export const OWN_KEY_REGISTERS = Object.freeze(["signa", "clarivate", "corsearch"]);
/** Whose credential serves a search. */
export const KEY_OWNERS = Object.freeze(["organisation", "free", "install"]);

/**
 * Refuse a malformed `register` on an organisation, at the read of the grants file. Absent is the organisation that
 * was never assigned one, and is the only absent value: a misspelt register would otherwise read as never assigned and
 * send the organisation to the installation's register.
 */
export function assertOrganisationRegister(tenant, at) {
  if (!tenant || tenant.register === undefined) return;
  const v = tenant.register;
  if (typeof v !== "string" || !ORGANISATION_REGISTERS.includes(v)) {
    const shown = typeof v === "string" ? JSON.stringify(v) : v === null ? "null" : `a ${Array.isArray(v) ? "list" : typeof v}`;
    throw new Error(`${at} is ${shown} — it must be one of ${ORGANISATION_REGISTERS.map((r) => `"${r}"`).join(", ")}, `
      + `or left out for an organisation that uses the installation's register.`);
  }
}

/**
 * The organisation an order belongs to: the one holding its company, or for a Generic search the organisation it was
 * filed under. Null for a company no organisation holds and for a Generic search filed under none, which is how both
 * were filed before organisations existed.
 */
export function organisationOfOrder(grants, { account = null, tenant = null } = {}) {
  const tenants = grants?.tenants && typeof grants.tenants === "object" ? grants.tenants : {};
  const a = account == null ? "" : String(account).trim().toLowerCase();
  if (!a || a === "generic") {
    const t = tenant == null ? "" : String(tenant).trim();
    return t && Object.hasOwn(tenants, t) ? t : null;
  }
  for (const [key, t] of Object.entries(tenants)) {
    if (Array.isArray(t?.accounts) && t.accounts.includes(a)) return key;
  }
  return null;
}

/**
 * The register in force for an organisation, and whose credential serves it.
 *
 * `ownKey` is what the key store says the organisation holds (`{ register }`), or null; it is never the key itself.
 * `installRegister` is the installation's register, or null when it has none.
 *
 * Returns `{ register, key, organisation, assigned }`, where `assigned` is the organisation's assigned register or null.
 * `register` is null, with `refused` saying why, when nothing may serve the order: a paid register assigned with no key
 * of the organisation's own, or an organisation never assigned one on an installation that has none.
 */
export function registerInForce({ grants = null, organisation = null, ownKey = null, installRegister = null } = {}) {
  const t = organisation && grants?.tenants && Object.hasOwn(grants.tenants, organisation) ? grants.tenants[organisation] : null;
  const assigned = t && typeof t.register === "string" ? t.register : null;
  const own = ownKey && OWN_KEY_REGISTERS.includes(ownKey.register) ? ownKey.register : null;
  if (t && own) return { register: own, key: "organisation", organisation, assigned };
  if (assigned === "free-tier") return { register: "free-tier", key: "free", organisation, assigned };
  if (assigned) return { register: null, key: null, organisation, assigned, refused: "assigned-without-key" };
  if (!installRegister) return { register: null, key: null, organisation: t ? organisation : null, assigned: null, refused: "no-register" };
  return { register: installRegister, key: "install", organisation: t ? organisation : null, assigned: null };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// MAY THIS PERSON STILL FOLLOW THIS FILING?
//
// A watch belongs to a person in a company, and following a filing there takes the permission that orders a
// clearance there: the portal's own question, asked here through the portal's own answer (portal-access.mjs). A
// person who no longer has it is stopped and sent nothing more.
//
// THREE ANSWERS, NOT TWO. Yes, no, and could not look. A guest list that cannot be read stops nobody: read as "no",
// one broken file would stop every watch on the installation without a word to anyone, and only an explicit
// resume would bring each back.

import { makePrincipal, assertPrincipal, PortalDeny } from "../portal-access.mjs";
import { loadGrants } from "../../shared/scope.mjs";

/** `(watch) => true | false | null` for one pass, over `grants` as loaded at its start (null: could not look). */
export function followerAccess(grants) {
  return (watch) => {
    if (!grants) return null;
    try {
      assertPrincipal(makePrincipal({ email: watch.email, grants }), { account: watch.account, tenant: watch.organisation, run: true });
      return true;
    } catch (e) {
      if (e instanceof PortalDeny) return false;
      return null;
    }
  };
}

/** The guest list for one pass, or null when it cannot be read. */
export function grantsForPass(load = loadGrants) {
  try { return load(); } catch { return null; }
}

/**
 * The organisation a company is filed under on the guest list: an organisation's Generic is its own, and a company
 * belongs to the first organisation that lists it, as the guest list's own resolver reads it. Null when none does.
 */
export function organisationOfCompany(grants, account, organisation = null) {
  if (account === "generic") return typeof organisation === "string" && organisation ? organisation : null;
  for (const [org, t] of Object.entries(grants?.tenants ?? {}))
    if (Array.isArray(t?.accounts) && t.accounts.includes(account)) return org;
  return null;
}

/**
 * MAY A KEY ISSUED FOR ONE PERSON IN ONE ORGANISATION CARRY THIS WATCH NOTICE OR TEST? (shared/scope.mjs `watchFor`.)
 * `route` is where it goes: `{ email, account, organisation }`, a test's address as `email`. It must be addressed to the
 * key's person, always. Then, by the step it is asked at (an administrator's test asks only that the person sees the
 * company, as the portal does before sending one, where a notice asks that they may follow it):
 *
 *   list     also in a company of the key's organisation, which the person may follow now;
 *   claim    also in that organisation now. Whether they may still follow it is asked under the claim's own lock
 *            (delivery-claims.mjs), which withdraws a notice queued before they lost it, never sends it;
 *   settle   nothing more: the claim already passed, and a send under way must be confirmed even if access went
 *            meanwhile, or it would be owed and sent again.
 *
 * A guest list that cannot be read (`grants` null) carries nothing at list or claim.
 */
export function keyCarries(watchFor, route, { grants, step, test = false }) {
  const email = typeof route?.email === "string" ? route.email.trim().toLowerCase() : "";
  if (!watchFor?.person || email !== watchFor.person) return false;
  if (step === "settle") return true;
  if (!grants || organisationOfCompany(grants, route.account ?? null, route.organisation ?? null) !== watchFor.organisation) return false;
  if (step === "claim") return true;
  const home = { email, account: route.account ?? null, organisation: route.organisation ?? null };
  if (!test) return followerAccess(grants)(home) === true;
  try { return assertPrincipal(makePrincipal({ email, grants }), { account: home.account, tenant: home.organisation }) === home.account; }
  catch { return false; }
}

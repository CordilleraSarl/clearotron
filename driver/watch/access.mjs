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

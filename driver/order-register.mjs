// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// order-register.mjs — the register an order is searched on, decided once, when its run starts.
//
// THE ONE DECISION. A run's register used to be the installation's setting, read at the start and recorded with the
// run (engine/run-choices.mjs). It is now the register in force for the organisation the order belongs to
// (shared/organisation-register.mjs), decided here from the grants file and the key store, and recorded the same way.
// Every door reaches it, because every order starts a run: the portal, the AI-assistant door and the command line.
// Everything after reads the record, never this module and never the installation's setting.
//
// WHAT IT READS. The grants file the doors read (`CLEAROTRON_ACCESS_FILE`), and the key store's list of which
// organisation holds a key for which register; never a key. An installation with no grants file has no
// organisations, and every order is the installation's, as before. A grants file that is named and cannot be read,
// and a key store that cannot be read, refuse the order: deciding without them could send an organisation's order to
// the installation's register.
import { envFrom } from "../shared/env-aliases.mjs";
import { loadGrants } from "../shared/scope.mjs";
import { organisationOfOrder, registerInForce } from "../shared/organisation-register.mjs";
import { ownKeyOf, registerKeysDir } from "./register-keys.mjs";
import { REGISTER_PROVIDER } from "./driver.config.mjs";

/** The grants file this process reads, or null when none is named. Throws when one is named and cannot be read. */
export function grantsForDecision(env = process.env) {
  const p = envFrom(env, "CLEAROTRON_ACCESS_FILE");
  if (!p) return null;
  try { return loadGrants({ grantsPath: p }); }
  catch (e) { throw new Error(`the grants file (CLEAROTRON_ACCESS_FILE) cannot be read, so the order's register cannot be decided: ${String(e?.message ?? e).slice(0, 200)}`); }
}

/**
 * The register an order is searched on: `{ register, key, organisation, assigned }` (shared/organisation-register.mjs
 * `registerInForce`), or `{ register: null, refused }` when nothing may serve it.
 *
 * `account` is the company the run is frozen for, `generic` for a Generic search; `tenant` the organisation a Generic
 * search was filed under. Both are as the run resolves them, so staff ordering for an organisation are decided by that
 * organisation, never by who they are.
 */
export function decideOrderRegister({ account = null, tenant = null } = {}, {
  grants = undefined, env = process.env, installRegister = REGISTER_PROVIDER ?? null, keysDir = registerKeysDir(),
} = {}) {
  const g = grants === undefined ? grantsForDecision(env) : grants;
  const organisation = organisationOfOrder(g, { account, tenant });
  const ownKey = organisation ? ownKeyOf(organisation, { dir: keysDir }) : null;
  return registerInForce({ grants: g, organisation, ownKey, installRegister });
}

/**
 * Why an order was refused before anything was spent, for the operator's log and the staff view. Never shown to a
 * client in these words: the doors word a refusal for a client themselves.
 */
export function refusalDetail(decided) {
  if (decided?.refused === "assigned-without-key")
    return `organisation "${decided.organisation}" is assigned the ${decided.assigned} register and holds no key of its own for it; `
      + "it is never searched on the installation's key. Add the organisation's key, or assign it the free registers";
  if (decided?.refused === "no-register")
    return "no register is set for this installation, and the organisation holds none of its own";
  return null;
}

/**
 * The register a door names for an order before it is placed: what the New clearance screen marks as reachable, what
 * it calls the register, and what the order check refuses. `undefined` means the installation's, as the snapshot
 * records it, and so does any decision that cannot be taken here: a door fails open, and the run's own decision above
 * is the wall. `snapshot` is the flag snapshot the door reads (flag-snapshot.mjs), whose `register.provider` is the
 * installation's register as the engine wired it.
 */
export function registerShownFor(job, { snapshot = null, grants = undefined, env = process.env, keysDir = registerKeysDir() } = {}) {
  if (!job) return undefined;
  const installRegister = snapshot?.register?.provider ?? null;
  try {
    const d = decideOrderRegister({ account: job.profileKey ?? job.account ?? null, tenant: job.tenant ?? null }, { grants, env, installRegister, keysDir });
    // An organisation assigned a paid register with no key of its own is shown that register, never the installation's.
    if (d.refused === "assigned-without-key") return d.assigned;
    return d.register && d.key !== "install" ? d.register : undefined;
  } catch { return undefined; }
}

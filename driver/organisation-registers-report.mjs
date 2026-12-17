// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// organisation-registers-report.mjs — each organisation's register, by organisation and register name, for `doctor`
// and Installation settings. Never a key: the key store is asked which register an organisation holds a key for, and
// nothing is opened.
import { loadGrants } from "../shared/scope.mjs";
import { registerInForce } from "../shared/organisation-register.mjs";
import { ownKeyOf, registerKeysDir } from "./register-keys.mjs";
import { capabilitiesFor } from "./register-capabilities.mjs";

const labelOf = (id) => { try { return capabilitiesFor(id)?.label ?? id; } catch { return id; } };

/**
 * `{ rows: [{ organisation, name, register, label, how }], ownKeys, couldNotLook }`. `how` is `own key`, `assigned`,
 * `installation's` or `refused` (a paid register assigned with no key of its own). `couldNotLook` names the file that
 * could not be read, and then `rows` is empty: a could-not-look is never reported as "no organisations".
 */
export function organisationRegisters({ grantsPath = null, grants = undefined, installRegister = null, keysDir = registerKeysDir() } = {}) {
  let g = grants;
  if (g === undefined) {
    if (!grantsPath) return { rows: [], ownKeys: 0, couldNotLook: null };
    try { g = loadGrants({ grantsPath }); } catch (e) { return { rows: [], ownKeys: 0, couldNotLook: `the grants file (${String(e?.message ?? e).slice(0, 160)})` }; }
  }
  const rows = [];
  let ownKeys = 0;
  try {
    for (const [organisation, t] of Object.entries(g?.tenants ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
      const own = ownKeyOf(organisation, { dir: keysDir });
      if (own) ownKeys += 1;
      const now = registerInForce({ grants: g, organisation, ownKey: own, installRegister });
      const how = !now.register ? "refused" : now.key === "organisation" ? "own key" : now.key === "install" ? "installation's" : "assigned";
      rows.push({ organisation, name: typeof t?.name === "string" && t.name.trim() ? t.name.trim() : organisation,
        register: now.register ?? now.assigned ?? null, label: labelOf(now.register ?? now.assigned ?? ""), how });
    }
  } catch (e) { return { rows: [], ownKeys: 0, couldNotLook: `the register key store (${String(e?.message ?? e).slice(0, 160)})` }; }
  return { rows, ownKeys, couldNotLook: null };
}

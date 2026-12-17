// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// company-store.mjs — the company store as the portal's New company reaches it, for a process that is not the portal.
//
// Enrolment after a yes (access-enrolment.mjs) creates a company the way the portal does: through the profile
// service's own create, which builds the profile, checks the whole roster and records the change in the store's git
// history with an audit row. This wires that service from the same settings the portal reads, so the two cannot make a
// company two ways.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { customerStoreDir } from "../shared/customer-store.mjs";
import { makeCommittableAudit, makeStoreCommit, storeInRepo, storeOutsideRepoMessage } from "../shared/store-in-repo.mjs";
import { makeProfileService } from "./profile-service.mjs";
import { loadProfiles } from "./profiles.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * `{ exists(key), create({ key, name, by }) }` over the configured store. `create` throws with the store's own refusal
 * when it does not answer 201, so nothing that follows runs on a company that was not made.
 */
export function companyStoreFromEnv({ env = process.env, log = () => {} } = {}) {
  const store = customerStoreDir({ env, bundledDir: join(HERE, "profiles") });
  const profileDir = store.dir;
  const repoRoot = env.PROFILE_REPO_ROOT || join(HERE, "..");
  const reach = storeInRepo(profileDir, repoRoot);
  if (!reach.ok) throw new Error(storeOutsideRepoMessage({ storeVar: "CLEAROTRON_CUSTOMERS_DIR", storeDir: reach.store, repoVar: "PROFILE_REPO_ROOT", repoRoot: reach.repo }));
  const auditPath = env.PROFILE_AUDIT || join(profileDir, "_audit.log");
  const service = makeProfileService({ profileDir, readLayered: true,
    gitCommit: makeStoreCommit({ repoRoot, log, what: "profile" }), audit: makeCommittableAudit({ auditPath, repoRoot }) });
  return {
    exists: (key) => loadProfiles({ force: true }).has(key),
    async create({ key, name, by }) {
      const r = await service.route("POST", "/profiles", { email: by }, { name, key });
      if (r?.status !== 201) throw new Error(`the company "${key}" was not created: ${r?.json?.message ?? r?.json?.error ?? `HTTP ${r?.status}`}`);
      return r.json;
    },
  };
}

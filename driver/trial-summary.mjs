// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// trial-summary.mjs — one calendar day of the organisations the waiting list enrolled: their searches, per
// organisation and per person, the searches that failed, and the organisations that added their own register key.
//
// The daily summary's waiting-list figures (requests and answers) are access-requests.mjs's. These are the rest,
// counted from the records the product already keeps: the usage ledger every claimed order writes a row to (who
// ordered, the organisation, the search, and whether it failed), and the register key change log, which records who
// added, replaced or removed a key, never the key. The day is a calendar day in the summary's time zone.
import { readFileSync } from "node:fs";
import { dayOf } from "./access-requests.mjs";
import { ledgerSearches, matterLedgerPath } from "./usage-ledger.mjs";
import { keyChanges, registerKeysDir } from "./register-keys.mjs";

/**
 * The day's activity of `organisations` (the keys the waiting list enrolled):
 *   searches   { total, failed, byOrganisation: { <org>: { searches, failed } }, byPerson: { <email>: searches } }
 *   ownKeys    [<org>] that added or replaced their own register key that day
 *   empty      true when none of it happened
 * Each search counts as the order counted it (an Urgent order counts 2), as the allowance does.
 */
export function trialActivity({ day, organisations = [], queueDirs = [], keysDir = registerKeysDir() } = {}) {
  const ours = new Set(organisations);
  const searches = { total: 0, failed: 0, byOrganisation: {}, byPerson: {} };
  for (const qdir of [...new Set(queueDirs.filter((d) => typeof d === "string" && d))]) {
    let rows = [];
    try { rows = readFileSync(matterLedgerPath(qdir), "utf8").split("\n").filter(Boolean); } catch { continue; }
    for (const line of rows) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (typeof e.ts !== "number" || !ours.has(e.organisation) || dayOf(new Date(e.ts)) !== day) continue;
      const n = ledgerSearches(e);
      const org = (searches.byOrganisation[e.organisation] ??= { searches: 0, failed: 0 });
      org.searches += n; searches.total += n;
      if (e.failed === true) { org.failed += n; searches.failed += n; }
      if (typeof e.person === "string" && e.person) searches.byPerson[e.person] = (searches.byPerson[e.person] ?? 0) + n;
    }
  }
  const ownKeys = [...new Set(keyChanges({ dir: keysDir })
    .filter((c) => ours.has(c.organisation) && (c.action === "added" || c.action === "replaced") && typeof c.at === "string" && dayOf(new Date(c.at)) === day)
    .map((c) => c.organisation))];
  return { searches, ownKeys, empty: searches.total === 0 && ownKeys.length === 0 };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// plan-allowance.mjs — an organisation's plan, applied to one order: the search it may order, and what the person
// ordering has used of their day.
//
// ONE COUNT, READ BY EVERY DOOR AND THE WALL. The runner's claim refuses an order the plan does not allow (the wall);
// the portal's order and the assistant door's start refuse it first, in the same terms, so a person is answered where
// they ordered. All three call `planRefusal` over the same ledger the wall writes (usage-ledger.mjs), counted the same
// way: today's orders by this person in this organisation, of this kind, that did not fail, by whoever-could-be-charged
// (`clientPrincipal`). A person who sees everything is never counted, as with every allowance (owner, 2026-07-20).
//
// A LEAF beside usage-ledger.mjs: node:fs, the ledger's own path, and the pure plan and organisation rules. No
// environment is read; the caller hands the grants in.
import { readFileSync } from "node:fs";
import { ledgerSearches, matterLedgerPath } from "./usage-ledger.mjs";
import { kindOfProduct, personAllowance, planAllows, planOf } from "../shared/organisation-plan.mjs";
import { organisationOfOrder } from "../shared/organisation-register.mjs";
import { oneLeftRefusal } from "./urgent-count.mjs";
import { BRAND } from "../shared/brand.mjs";

const lower = (v) => String(v ?? "").trim().toLowerCase();

/**
 * What one person has used of an organisation's plan today: `{ knockout, bigger, complete }`, counted from the ledger
 * rows that name the organisation, the person and the search, by the orders' own counts (an Urgent order counts 2). A
 * failed order frees its place. `complete` is false when no ledger could be read, and the counts are then a floor.
 */
export function personPlanUsage({ queueDirs, organisation, person, now = Date.now() }) {
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const who = lower(person);
  const out = { knockout: 0, bigger: 0, complete: false };
  for (const qdir of (Array.isArray(queueDirs) ? queueDirs : []).filter((d) => typeof d === "string" && d)) {
    let rows;
    try { rows = readFileSync(matterLedgerPath(qdir), "utf8").split("\n").filter(Boolean); out.complete = true; }
    catch { continue; }
    for (const line of rows) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (e.failed === true || e.clientPrincipal !== true || typeof e.ts !== "number") continue;
      if ((e.organisation ?? null) !== organisation || lower(e.person) !== who) continue;
      if (new Date(e.ts).toISOString().slice(0, 10) !== dayKey) continue;
      const kind = kindOfProduct(e.product);
      if (kind) out[kind] += ledgerSearches(e);
    }
  }
  return out;
}

/**
 * Whether an organisation's plan refuses this order, and why. Null where it does not: no plan, an order inside it, or
 * one ordered by a person who sees everything (`clientRun` false), whom no allowance counts.
 *
 *   { why: "level", organisation, product, levels }       the plan does not include this search, for anyone
 *   { why: "no-person", organisation }                    a counted order names no person to count it against
 *   { why: "allowance", organisation, kind, used, limit, searches, person }
 *                                                         the person has used this kind's allowance today
 *
 * `account` is the company the order is for, `generic` for a Generic search filed under `tenant`. `product` is the
 * resolved search, a saved search's base. `searches` is what the order counts (urgent-count.mjs admittedSearches).
 */
export function planRefusal({ queueDirs, grants, account, tenant = null, person = null, product, searches = 1, clientRun = false, now = Date.now() }) {
  const organisation = organisationOfOrder(grants, { account, tenant });
  const plan = planOf(grants, organisation);
  if (!plan) return null;
  if (!planAllows(plan, product)) return { why: "level", organisation, product: lower(product), levels: [...plan.levels] };
  if (!clientRun) return null;
  const kind = kindOfProduct(product);
  if (!kind) return null;
  const who = lower(person);
  if (!/^[^@\s]+@[^@\s]+$/.test(who)) return { why: "no-person", organisation };
  const limit = personAllowance(plan, who)[kind];
  if (limit === null) return null;
  const used = personPlanUsage({ queueDirs, organisation, person: who, now })[kind];
  return used + searches > limit ? { why: "allowance", organisation, kind, used, limit, searches, person: who } : null;
}

/** The organisation an order's ledger row is filed under: the one holding its company, or a Generic search's own. */
export const ledgerOrganisation = (grants, { account, tenant = null }) => organisationOfOrder(grants, { account, tenant });

/**
 * The wall's words for an organisation's plan refusing an order (plan-allowance.mjs `planRefusal`), for the requester's
 * clarify and the operator's log. Null when the plan does not refuse.
 */
export function planWallLine(refused, grants) {
  if (!refused) return null;
  const org = grants?.tenants?.[refused.organisation]?.name ?? refused.organisation;
  if (refused.why === "level")
    return `search "${refused.product}" is not in ${org}'s plan (${refused.levels.join(", ")}) — pick a search the plan allows, or ask staff to widen the organisation's plan`;
  if (refused.why === "no-person")
    return `organisation plan: this order names no signed-in person, so ${org}'s plan cannot count it — order it signed in`;
  const what = refused.kind === "knockout" ? "Knockout search(es)" : "other search(es)";
  // One left and an order that counts two: refused in the order screen's words, as every allowance is.
  return oneLeftRefusal({ used: refused.used, limit: refused.limit, searches: refused.searches })
    ?? `daily allowance: ${refused.person} has used ${refused.used} of ${refused.limit} ${what} today in ${org}'s plan — the allowance resets at midnight UTC, or ask your ${BRAND.name} contact to run this one for you`;
}


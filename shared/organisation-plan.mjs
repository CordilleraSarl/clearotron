// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// organisation-plan.mjs — the plan an organisation holds: the searches its companies may run, and each person's daily
// allowance.
//
// `tenants.<org>.plan` in the grants file, beside the organisation's register (organisation-register.mjs):
//
//   "plan": {
//     "levels": ["knockout-search", "global-preliminary-search", "multi-country-focus-search", "full-country-search"],
//     "daily":  { "knockout": 1, "bigger": 1 },
//     "people": { "dana@trial-firm.example": { "knockout": 3 } }
//   }
//
//   levels  the searches the organisation's companies and Generic may order; a saved search counts as its base. Absent
//           means every search. A company's own list narrows it further and never widens it.
//   daily   each person's allowance per day, by kind. A Knockout search is one search whatever its number of names; the
//           other three searches share the `bigger` count. An Urgent order counts 2, as everywhere. A kind left out
//           carries no limit for that kind.
//   people  one person set differently, kind by kind, by staff; a kind left out falls back to `daily`.
//
// AN ORGANISATION WITH NO PLAN APPLIES NO ORGANISATION-WIDE LIMIT: its companies' own settings work as they always
// have. The plan is written by enrolment, staff configuration and the terminal, never by a page a member uses.
//
// PURE. No file is read here.

/** The two kinds a person's allowance counts. */
export const PLAN_KINDS = Object.freeze(["knockout", "bigger"]);
/** Every search a plan can allow, by the product's id. */
export const PLAN_LEVELS = Object.freeze(["knockout-search", "global-preliminary-search", "multi-country-focus-search", "full-country-search"]);

/** The trial's plan (ruled 2026-12-17): every search, and each person 1 Knockout search and 1 other search a day. */
export const TRIAL_PLAN = Object.freeze({ levels: PLAN_LEVELS, daily: Object.freeze({ knockout: 1, bigger: 1 }) });

/** Which count a search uses: `knockout` for a Knockout search, `bigger` for the other three, null for none. PURE. */
export function kindOfProduct(product) {
  const p = product == null ? "" : String(product).trim().toLowerCase();
  if (p === "knockout-search") return "knockout";
  return PLAN_LEVELS.includes(p) ? "bigger" : null;
}

const count = (v) => Number.isInteger(v) && v >= 0;
const shown = (v) => (v === null ? "null" : Array.isArray(v) ? "a list" : typeof v === "object" ? "an object" : JSON.stringify(v));

/**
 * Refuse a malformed `plan` on an organisation, at the read of the grants file, so a mistyped allowance never reads as
 * "no limit". `at` is the path into the file for the message.
 */
export function assertOrganisationPlan(tenant, at) {
  if (!tenant || tenant.plan === undefined) return;
  const p = tenant.plan;
  if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error(`${at} is ${shown(p)} — it must be an object holding "levels", "daily" and "people".`);
  for (const k of Object.keys(p)) {
    if (!["levels", "daily", "people"].includes(k))
      throw new Error(`${at}.${k} is not a field of a plan — a plan holds "levels", "daily" and "people". A misspelt field would read as no limit, so it is refused.`);
  }
  if (p.levels !== undefined) {
    if (!Array.isArray(p.levels) || !p.levels.length || p.levels.some((l) => !PLAN_LEVELS.includes(l)))
      throw new Error(`${at}.levels must be a non-empty list of searches, each one of ${PLAN_LEVELS.join(", ")}.`);
  }
  const kinds = (o, where) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error(`${where} is ${shown(o)} — it must be an object such as {"knockout": 1, "bigger": 1}.`);
    for (const [k, v] of Object.entries(o)) {
      if (!PLAN_KINDS.includes(k)) throw new Error(`${where}.${k} is not a kind of search — the kinds are ${PLAN_KINDS.join(" and ")}.`);
      if (!count(v)) throw new Error(`${where}.${k} is ${shown(v)} — it must be a whole number of searches, 0 or more.`);
    }
  };
  if (p.daily !== undefined) kinds(p.daily, `${at}.daily`);
  if (p.people !== undefined) {
    if (!p.people || typeof p.people !== "object" || Array.isArray(p.people)) throw new Error(`${at}.people is ${shown(p.people)} — it must map each email address to its allowance.`);
    for (const [who, a] of Object.entries(p.people)) {
      if (!/^[^@\s]+@[^@\s]+$/.test(who)) throw new Error(`${at}.people has ${JSON.stringify(who)}, which is not one email address.`);
      kinds(a, `${at}.people.${JSON.stringify(who)}`);
    }
  }
}

/** The plan an organisation holds, or null for none. PURE. */
export function planOf(grants, organisation) {
  const t = organisation && grants?.tenants && Object.hasOwn(grants.tenants, organisation) ? grants.tenants[organisation] : null;
  return t?.plan && typeof t.plan === "object" ? t.plan : null;
}

/** A person's daily allowance under a plan: `{ knockout, bigger }`, each a count or null for no limit. PURE. */
export function personAllowance(plan, person) {
  const daily = plan?.daily ?? {};
  const e = String(person ?? "").trim().toLowerCase();
  const own = Object.entries(plan?.people ?? {}).find(([k]) => k.trim().toLowerCase() === e)?.[1] ?? {};
  const pick = (k) => (count(own[k]) ? own[k] : count(daily[k]) ? daily[k] : null);
  return { knockout: pick("knockout"), bigger: pick("bigger") };
}

/** Whether a plan lets its organisation order a search (its base product). No plan, or no `levels`, allows every one. PURE. */
export function planAllows(plan, product) {
  if (!plan || !Array.isArray(plan.levels)) return true;
  return plan.levels.includes(String(product ?? "").trim().toLowerCase());
}

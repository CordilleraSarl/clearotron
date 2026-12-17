// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// access-enrolment.mjs — what a yes on the waiting list does, with nobody else acting, and what removal undoes.
//
// ENROLMENT, for a request answered yes (access-requests.mjs), in this order, each step recorded on the request before
// the next starts, so an enrolment stopped part-way resumes where it stopped and never makes a second organisation:
//   1. the keys: a new organisation named for the firm, and one company of the same name, each on a key nothing holds
//      yet. An organisation or company that already exists is never joined: the next free key is taken instead.
//   2. the company, created through the company store's own create, as the portal's New company creates one.
//   3. the grants, in ONE write of the access file: the organisation with the company, the free registers assigned
//      (shared/organisation-register.mjs), the trial plan (shared/organisation-plan.mjs) and the person with Run and
//      Manage. There is no moment when the person is admitted to an organisation with no register.
//   4. the sign-in door (access-door.mjs): the address is added to the trial sign-in policy. The portal and the
//      operations door already admit it from the access file at every sign-in, with no restart.
//   5. the welcome becomes owed, for whoever sends it (the welcome notice, access-requests.mjs).
// AN ADDRESS THAT ALREADY HAS ACCESS IS NOT ENROLLED. A person is one entry in the file, and their Run and Manage belong
// to them, not to an organisation: granting the trial's would change what they hold everywhere. Enrolment stops with
// the reason recorded, for staff to settle.
//
// REMOVAL takes an organisation's people out of the access file and, for each address that then holds nothing else,
// off the trial sign-in policy, freeing the seat. The organisation, its company and its searches stay.
import { readGrantsFile, editGrantsFile, grantsFilePath } from "./grants-file.mjs";
import { loadRequest, updateRequest } from "./access-requests.mjs";
import { organisationKeyFrom, withCompany, withOrganisation, withOrganisationPlan, withOrganisationRegister, withPerson, withoutPerson, personPoints } from "../shared/grants-edit.mjs";
import { TRIAL_PLAN } from "../shared/organisation-plan.mjs";
import { companyKeyFrom } from "./company-bundle.mjs";

/** The register every organisation the waiting list enrols is assigned. */
export const ENROLMENT_REGISTER = "free-tier";

const lower = (s) => String(s ?? "").trim().toLowerCase();

/** Every address the file names, under `people` or in any organisation, lowercased. PURE. */
export function addressesIn(grants) {
  const out = new Set(Object.keys(grants?.people ?? {}).map(lower));
  for (const t of Object.values(grants?.tenants ?? {})) for (const e of Object.keys(t?.users ?? {})) out.add(lower(e));
  return out;
}

/** The first of `base`, `base-2`, `base-3`… that `taken` does not hold. PURE. */
export function freeKey(base, taken) {
  if (!taken(base)) return base;
  for (let n = 2; n < 1000; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
  throw new Error(`no free key near "${base}"`);
}

const stop = (record, why, at) => ({ ...record, enrolment: { ...record.enrolment, state: "stopped", stopped: { why, at } } });

/**
 * Enrol the person a request answered yes names. Idempotent: a done enrolment answers as done, and one stopped
 * part-way resumes from the first step it has not recorded.
 *
 * deps:
 *   grantsPath      the access file (CLEAROTRON_ACCESS_FILE)
 *   companyExists   (key) => whether the company store holds that key
 *   createCompany   async ({ key, name, by }) => creates it through the store's own create, or throws
 *   door            the sign-in door (access-door.mjs), or null when the installation names none
 *   now             the clock
 *
 * Returns the request record as it stands afterwards; `enrolment.state` is done, stopped or enrolling (a step threw,
 * whose message is in `enrolment.lastError`, and the next call resumes).
 */
export async function enrolRequest(root, id, { grantsPath = grantsFilePath(), companyExists, createCompany, door, now = () => new Date() } = {}) {
  let record = loadRequest(root, id);
  if (!record) throw new Error(`no access request "${id}"`);
  if (record.answer?.decision !== "yes") throw new Error(`access request "${id}" was not answered yes`);
  if (record.enrolment?.state === "done") return record;
  const at = () => now().toISOString();
  const email = lower(record.email);
  const step = (name, extra = {}) => (r) => ({ ...r, enrolment: { ...r.enrolment, ...extra, steps: { ...(r.enrolment?.steps ?? {}), [name]: at() } } });
  const fail = (e) => updateRequest(root, id, (r) => ({ ...r, enrolment: { ...r.enrolment, state: "enrolling", lastError: { message: String(e?.message ?? e).slice(0, 300), at: at() } } }), "enrol");
  try {
    // NO DOOR, NO START. A person written into the access file but not admitted at the sign-in door holds an
    // organisation they cannot reach, so an installation that names no door makes nothing at all, and says why.
    if (!door) return updateRequest(root, id, (r) => ({ ...r, enrolment: { ...(r.enrolment ?? {}), state: "enrolling", lastError: { message: "no sign-in door is configured, so the person cannot be admitted to it", at: at() } } }), "enrol");
    // 1. The keys, chosen once and kept on the record before anything is written.
    if (!record.enrolment?.organisation) {
      const grants = readGrantsFile(grantsPath);
      if (addressesIn(grants).has(email))
        return updateRequest(root, id, (r) => stop(r, "already-has-access", at()), "enrol");
      const firm = String(record.firm ?? "").trim();
      const companyBase = companyKeyFrom(firm);
      if (!companyBase) return updateRequest(root, id, (r) => stop(r, "no-key-from-firm", at()), "enrol");
      const heldCompany = new Set(Object.values(grants.tenants ?? {}).flatMap((t) => (Array.isArray(t?.accounts) ? t.accounts : [])));
      const keys = {
        organisation: freeKey(organisationKeyFrom(firm), (k) => Boolean(grants.tenants?.[k])),
        organisationName: firm,
        company: freeKey(companyBase, (k) => heldCompany.has(k) || companyExists(k)),
      };
      record = updateRequest(root, id, (r) => ({ ...r, enrolment: { state: "enrolling", ...keys, steps: {}, ...(r.enrolment?.lastError ? { lastError: r.enrolment.lastError } : {}) } }), "enrol");
    }
    const { organisation, organisationName, company } = record.enrolment;

    // 2. The company, through the store's own create.
    if (!record.enrolment.steps?.company) {
      if (!companyExists(company)) await createCompany({ key: company, name: organisationName, by: record.answer.by });
      record = updateRequest(root, id, step("company"), "enrol");
    }

    // 3. The grants, in one write.
    if (!record.enrolment.steps?.grants) {
      editGrantsFile((g) => {
        // Resuming after this write landed: the person is already in the organisation, so nothing is written twice.
        const there = g.tenants?.[organisation];
        if (there && Object.keys(there.users ?? {}).map(lower).includes(email)) return g;
        if (!there && addressesIn(g).has(email)) throw Object.assign(new Error("the address was given access meanwhile"), { stop: "already-has-access" });
        let next = g;
        if (!there) next = withOrganisation(next, { name: organisationName, key: organisation }).grants;
        next = withCompany(next, { tenant: organisation, account: company });
        next = withOrganisationRegister(next, { tenant: organisation, register: ENROLMENT_REGISTER });
        next = withOrganisationPlan(next, { tenant: organisation, plan: TRIAL_PLAN });
        return withPerson(next, { email, points: [{ tenant: organisation }], switches: { run: true, manage: true } });
      }, { path: grantsPath });
      record = updateRequest(root, id, step("grants"), "enrol");
    }

    // 4. The sign-in door.
    if (!record.enrolment.steps?.door) {
      const admitted = await door.admit(email);
      record = updateRequest(root, id, step("door", { door: admitted.via }), "enrol");
    }

    // 5. Done: the welcome is owed.
    return updateRequest(root, id, (r) => {
      const { lastError: _gone, ...enrolment } = r.enrolment;
      return { ...r, enrolment: { ...enrolment, state: "done", doneAt: at() },
        welcome: { email, name: r.name ?? null, organisation: organisationName, company } };
    }, "enrol");
  } catch (e) {
    if (e?.stop) return updateRequest(root, id, (r) => stop(r, e.stop, at()), "enrol");
    fail(e);
    throw e;
  }
}

/** The grants with an organisation's people taken out, each person's own entry too when they hold nothing else. PURE. */
function withoutOrganisationPeople(g, organisation) {
  const t = g.tenants?.[organisation];
  if (!t) throw new Error(`there is no organisation "${organisation}"`);
  const people = Object.keys(t.users ?? {}).map(lower);
  let next = g;
  for (const email of people) {
    const inHere = personPoints(next, email).points.filter((p) => p.tenant === organisation);
    if (inHere.length) next = withoutPerson(next, { email, points: inHere });
    const held = personPoints(next, email);
    if (!held.points.length && !held.switches.everything) next = withoutPerson(next, { email, all: true });
  }
  return { next, people };
}

/**
 * Remove an organisation's people: off the trial sign-in policy with their seats freed, for each address that will
 * then hold no other access, and then out of the access file. The door goes FIRST: its calls change nothing on a second
 * run, so a removal stopped by the door is finished by running it again, which would find nobody left to take off the
 * door if the file had been written first. The organisation, its company and its searches stay. Returns
 * `{ organisation, removed: [email], keptElsewhere: [email], door: [{ email, ... }] }`.
 */
export async function removeOrganisationPeople(organisation, { grantsPath = grantsFilePath(), door } = {}) {
  const { next: planned, people } = withoutOrganisationPeople(readGrantsFile(grantsPath), organisation);
  const stillIn = addressesIn(planned);
  const out = { organisation, removed: [], keptElsewhere: [], door: [] };
  for (const email of people) {
    if (stillIn.has(email)) { out.keptElsewhere.push(email); continue; }
    out.removed.push(email);
    if (door) out.door.push({ email, ...(await door.remove(email)) });
  }
  // The file, re-read under its lock: a change made meanwhile is kept, and only this organisation's people go.
  editGrantsFile((g) => withoutOrganisationPeople(g, organisation).next, { path: grantsPath });
  return out;
}

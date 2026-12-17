// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// lib/access-requests.mjs — the waiting list, as the people who answer it reach it through their assistants.
//
// Every tool here is ops-only and on a verb-scoped key needs its own name among the key's verbs (shared/scope.mjs).
// Who answered, claimed or sent is the calling key's own name, never anything the call supplied: two assistants
// with two keys are two answerers, and the list records which one spoke first.
//
// A YES ENROLS, IN THE SAME CALL. The answer is recorded first, and settles the request whatever follows; then the
// person is enrolled (driver/access-enrolment.mjs) and the answer says how far that got. An enrolment that stopped
// part-way is finished by `enrol_access_request`, which resumes from the first step not done.
import { config } from "./driver.mjs";
import {
  listRequests, answerRequest, claimNotice, markNotice, claimSummary, markSummary, summariseRequests, dayOf,
} from "../../driver/access-requests.mjs";
import { enrolRequest } from "../../driver/access-enrolment.mjs";
import { doorFromEnv } from "../../driver/access-door.mjs";
import { trialActivity } from "../../driver/trial-summary.mjs";

/** The enrolled organisations' day, from this installation's usage ledger and register key log. */
const activity = ({ day, organisations }) => trialActivity({ day, organisations, queueDirs: config.queueDirs });

/** How far an enrolment got, as an answer gives it: its state, the step that stopped it, and why. */
const enrolmentOf = (record) => {
  const e = record?.enrolment ?? null;
  if (!e) return null;
  return { state: e.state, organisation: e.organisation ?? null, ...(e.company ? { company: e.company } : {}),
    ...(e.stopped ? { stopped: e.stopped.why } : {}), ...(e.lastError ? { lastError: e.lastError.message } : {}) };
};

/** Enrol, wired to this installation's access file, company store and sign-in door. */
async function enrol(root, id) {
  try {
    // The company store is wired inside: a store this installation cannot open is the enrolment's failure, recorded on
    // the request, never the answer's, which is already settled.
    let store;
    try { store = (await import("../../driver/company-store.mjs")).companyStoreFromEnv(); }
    catch (e) {
      const { updateRequest } = await import("../../driver/access-requests.mjs");
      return updateRequest(root, id, (r) => ({ ...r, enrolment: { ...(r.enrolment ?? {}), state: "enrolling",
        lastError: { message: `the company store could not be opened: ${String(e?.message ?? e).slice(0, 240)}`, at: new Date().toISOString() } } }), "enrol");
    }
    return await enrolRequest(root, id, { companyExists: store.exists, createCompany: store.create, door: doorFromEnv() });
  } catch (e) {
    // A step that threw left its error on the record (enrolment.lastError), and the answer reports the record. Anything
    // else, such as a request that was never answered yes, is the call's own error.
    const { loadRequest } = await import("../../driver/access-requests.mjs");
    const record = loadRequest(root, id);
    if (record?.enrolment?.lastError) return record;
    throw e;
  }
}

export const ACCESS_TOOLS = Object.freeze([
  "list_access_requests", "answer_access_request", "enrol_access_request", "claim_access_notice", "mark_access_notice", "trial_daily_summary",
]);

function caller(scope, tool) {
  const sub = typeof scope?.sub === "string" ? scope.sub.trim() : "";
  if (!sub) throw new Error(`${tool}: this connection's key carries no name, so nothing it does here could be attributed`);
  return sub;
}

export async function accessTool(name, args = {}, { scope } = {}) {
  const root = config.workspaceRoot;
  switch (name) {
    case "list_access_requests":
      return listRequests(root, { state: args.state ?? "waiting", by: caller(scope, name) });
    case "answer_access_request": {
      const answered = answerRequest(root, { id: args.requestId, decision: args.decision, by: caller(scope, name) });
      if (!answered.settled || answered.decision !== "yes") return answered;
      return { ...answered, enrolment: enrolmentOf(await enrol(root, answered.id)) };
    }
    case "enrol_access_request": {
      caller(scope, name);
      return { id: String(args.requestId ?? ""), enrolment: enrolmentOf(await enrol(root, String(args.requestId ?? ""))) };
    }
    case "claim_access_notice":
      return args.notice === "summary"
        ? claimSummary(root, { day: args.day, by: caller(scope, name), activity })
        : claimNotice(root, { id: args.requestId, notice: args.notice, by: caller(scope, name) });
    case "mark_access_notice":
      return args.notice === "summary"
        ? markSummary(root, { day: args.day, outcome: args.outcome, via: args.via, by: caller(scope, name) })
        : markNotice(root, { id: args.requestId, notice: args.notice, outcome: args.outcome, via: args.via, by: caller(scope, name) });
    case "trial_daily_summary":
      return summariseRequests(root, { day: args.day ?? dayOf(new Date()), activity });
    default:
      throw new Error(`unknown waiting-list tool "${name}"`);
  }
}

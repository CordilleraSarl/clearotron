#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// access.mjs — the waiting list of people asking for access, from the terminal.
//
//   clearotron access                          the requests, oldest first, with each answer and how far enrolment got
//   clearotron access enrol <request-id>       finish enrolling a request answered yes, from the step it reached
//   clearotron access remove <organisation>    take an organisation's people out of the access file and the sign-in
//                                              door, freeing their seats; the organisation and its searches stay
//
// THE SAME CODE THE OPERATIONS DOOR RUNS (driver/access-enrolment.mjs): a yes answered there enrols by itself, and this
// is for whoever runs the machine, to finish one that stopped part-way and to remove an organisation in one step.
// Answering is not here: an answer is given by the people who admit newcomers, through their own keys, so the list
// records which of them answered.
import "../shared/env-local.mjs";
import { config } from "../driver/driver.config.mjs";
import { listRequests } from "../driver/access-requests.mjs";
import { enrolRequest, removeOrganisationPeople } from "../driver/access-enrolment.mjs";
import { doorFromEnv } from "../driver/access-door.mjs";
import { grantsFilePath } from "../driver/grants-file.mjs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";

const say = (s) => process.stdout.write(`${s}\n`);
const die = (s, code = 1) => { process.stderr.write(`clearotron access: ${s}\n`); process.exit(code); };

const HELP = `clearotron access — the waiting list of people asking for access

  clearotron access                          the requests, oldest first, with each answer and how far enrolment got
  clearotron access enrol <request-id>       finish enrolling a request answered yes, from the step it reached
  clearotron access remove <organisation>    take an organisation's people out of the access file and off the
                                             sign-in door, freeing their seats; the organisation and its searches stay

A yes is answered through the operations door, by the people who admit newcomers, and enrols by itself.`;

const enrolmentLine = (e) => {
  if (!e) return "";
  if (e.state === "done") return ` · enrolled in ${e.organisationName ?? e.organisation}`;
  if (e.state === "stopped") return ` · enrolment stopped: ${e.stopped?.why ?? "?"}`;
  return ` · enrolling${e.lastError ? `: ${e.lastError.message}` : ""}`;
};

async function main() {
  const [verb, arg] = process.argv.slice(2);
  if (verb === "--help" || verb === "-h") { say(HELP); process.exit(0); }
  const root = config.workspaceRoot;
  if (!verb) {
    const { requests, unreadable } = listRequests(root, { state: "all", by: "terminal" });
    if (!requests.length) say("No requests.");
    for (const r of requests) {
      const answer = r.answer ? `${r.answer.decision} by ${r.answer.by}` : "waiting";
      say(`${r.id}  ${r.receivedAt.slice(0, 10)}  ${r.email}  ${r.firm}  ${answer}${enrolmentLine(r.enrolment)}`);
    }
    if (unreadable?.length) say(`${unreadable.length} record(s) could not be read: ${unreadable.join(", ")}`);
    process.exit(0);
  }
  const door = doorFromEnv();
  if (verb === "enrol") {
    if (!arg) die("name the request: clearotron access enrol <request-id>");
    const { companyStoreFromEnv } = await import("../driver/company-store.mjs");
    const store = companyStoreFromEnv();
    let r;
    try { r = await enrolRequest(root, arg, { grantsPath: grantsFilePath(), companyExists: store.exists, createCompany: store.create, door }); }
    catch (e) { die(e.message); }
    say(`${r.id}${enrolmentLine(r.enrolment)}`);
    process.exit(r.enrolment?.state === "done" ? 0 : 1);
  }
  if (verb === "remove") {
    if (!arg) die("name the organisation: clearotron access remove <organisation>");
    if (!door) die("no sign-in door is configured, so the people could not be taken off it. Nothing was changed.");
    let out;
    try { out = await removeOrganisationPeople(arg, { grantsPath: grantsFilePath(), door }); } catch (e) { die(e.message); }
    say(`Removed ${out.removed.length} person(s) from ${arg} and the sign-in door${out.keptElsewhere.length ? `; ${out.keptElsewhere.length} kept, who hold other access` : ""}.`);
    process.exit(0);
  }
  die(`unknown verb "${verb}". ${HELP}`);
}

if (isEntrypoint(import.meta.url)) await main();

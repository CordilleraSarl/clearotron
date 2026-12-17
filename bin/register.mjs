#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// register.mjs — which register each organisation searches, and its own key, from the terminal.
//
//   clearotron register                                  list each organisation's register, by name; never a key
//   clearotron register <organisation> --assign <register>
//                                                        assign it free-tier, signa, clarivate or corsearch
//   clearotron register <organisation> --key <register>  add or replace its own key, read from standard input
//   clearotron register <organisation> --remove-key      remove its own key
//
// THE SAME CHANGES THE PORTAL'S KEY PAGE MAKES, for whoever runs the machine, through the same code: the key is checked
// with its register by a call that charges nothing (driver/register-key-check.mjs) and kept only if accepted, sealed in
// the key store (driver/register-keys.mjs), and the change is recorded without it. The key is read from standard input,
// never from the command line, where the shell's history and every process listing would keep it.
//
// ASSIGNING is the staff half the portal does not offer: enrolment assigns a trial organisation the free registers,
// and this is how anyone else is assigned one. There is no way to clear an assignment: an organisation that was
// assigned a register never goes back to the installation's (shared/organisation-register.mjs).
import "../shared/env-local.mjs";
import { readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { writeGrantsOver } from "../driver/grants-file.mjs";   // one lock for every writer of the file
import { envFrom } from "../shared/env-aliases.mjs";
import { loadGrants } from "../shared/scope.mjs";
import { withOrganisationRegister } from "../shared/grants-edit.mjs";
import { ORGANISATION_REGISTERS, OWN_KEY_REGISTERS, registerInForce } from "../shared/organisation-register.mjs";
import { organisationsWithOwnKey, ownKeyOf, registerKeysDir, removeOwnKey, saveOwnKey } from "../driver/register-keys.mjs";
import { checkRegisterKey } from "../driver/register-key-check.mjs";
import { REGISTER_PROVIDER } from "../driver/driver.config.mjs";
import { capabilitiesFor } from "../driver/register-capabilities.mjs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";

const say = (s) => process.stdout.write(`${s}\n`);
const die = (s, code = 1) => { process.stderr.write(`clearotron register: ${s}\n`); process.exit(code); };
const labelOf = (id) => { try { return capabilitiesFor(id)?.label ?? id; } catch { return id; } };
const who = () => { try { return `${userInfo().username} (terminal)`; } catch { return "operator (terminal)"; } };

const HELP = `clearotron register — which register each organisation searches, and its own key

  clearotron register                                  each organisation's register, by name; never a key
  clearotron register <organisation> --assign <register>
                                                       assign one of: ${ORGANISATION_REGISTERS.join(", ")}
  clearotron register <organisation> --key <register>  add or replace its own key for one of: ${OWN_KEY_REGISTERS.join(", ")}
                                                       The key is read from standard input, checked with the register, and kept only if accepted.
  clearotron register <organisation> --remove-key      remove its own key; its searches return to the register it was assigned

An organisation never assigned a register searches the installation's.`;

// The command runs only when this file IS the command: importing it to read the module dispatches nothing.
async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) { say(HELP); process.exit(0); }

  const FILE = envFrom(process.env, "CLEAROTRON_ACCESS_FILE");
  if (!FILE) die("this installation has no grants file (CLEAROTRON_ACCESS_FILE), so it has no organisations: every search uses the installation's register.");
  let grants;
  try { grants = loadGrants({ grantsPath: FILE }); } catch (e) { die(`the grants file cannot be read: ${e.message}`); }
  const keysDir = registerKeysDir();
  const install = REGISTER_PROVIDER ?? null;

  function line(org) {
    const own = ownKeyOf(org, { dir: keysDir });
    const now = registerInForce({ grants, organisation: org, ownKey: own, installRegister: install });
    const assigned = now.assigned ? `assigned ${labelOf(now.assigned)}` : "never assigned";
    const searches = now.register ? labelOf(now.register) : "nothing: refused until it holds its own key";
    const key = own ? `own ${labelOf(own.register)} key since ${own.setAt ?? "an unknown date"}` : "no key of its own";
    return `  ${org}: searches ${searches} · ${assigned} · ${key}`;
  }

  const [org, flag, value] = args;
  if (!org) {
    const orgs = Object.keys(grants.tenants ?? {}).sort();
    say(`The installation's register: ${install ? labelOf(install) : "none set"}.`);
    // WHICH STORE, said every time: a key added by another login lands in that login's store, which the services never read.
    say(`Organisations' own keys are kept in ${keysDir}, this login's store. Run this command as the login that runs the services.`);
    if (!orgs.length) { say("No organisations."); process.exit(0); }
    for (const o of orgs) say(line(o));
    say(`${organisationsWithOwnKey({ dir: keysDir }).length} of ${orgs.length} organisations hold their own key.`);
    process.exit(0);
  }
  if (!Object.hasOwn(grants.tenants ?? {}, org)) die(`there is no organisation "${org}". Organisations: ${Object.keys(grants.tenants ?? {}).join(", ") || "none"}.`);

  if (flag === "--assign") {
    if (!ORGANISATION_REGISTERS.includes(value)) die(`--assign takes one of: ${ORGANISATION_REGISTERS.join(", ")}.`);
    let next;
    try { next = withOrganisationRegister(grants, { tenant: org, register: value }); } catch (e) { die(e.message); }
    try { writeGrantsOver(next, grants, { path: FILE }); } catch (e) { die(e.message); }
    grants = next;
    say(`Assigned. ${line(org).trim()}`);
    process.exit(0);
  }

  if (flag === "--key") {
    if (!OWN_KEY_REGISTERS.includes(value)) die(`--key takes one of: ${OWN_KEY_REGISTERS.join(", ")}.`);
    if (process.stdin.isTTY) process.stderr.write(`Paste the ${labelOf(value)} key and press Enter, then Ctrl-D. It is not shown and not kept on the command line.\n`);
    let key = "";
    try { key = readFileSync(0, "utf8").trim(); } catch { key = ""; }
    if (!key) die("no key was given on standard input. Nothing was saved.");
    const checked = await checkRegisterKey(value, key);
    if (!checked.ok) {
      die(checked.refused ? `${labelOf(value)} did not accept this key. Nothing was saved.`
        : `${labelOf(value)} could not be asked whether it accepts this key${checked.unchecked ? " (no check that costs nothing is known for it)" : ""}. Nothing was saved.`);
    }
    const r = saveOwnKey({ organisation: org, register: value, key, by: who() }, { dir: keysDir });
    say(`${r.action === "added" ? "Added" : "Replaced"}. ${line(org).trim()}`);
    process.exit(0);
  }

  if (flag === "--remove-key") {
    const r = removeOwnKey({ organisation: org, by: who() }, { dir: keysDir });
    say(`${r.action === "removed" ? "Removed" : "It held no key of its own"}. ${line(org).trim()}`);
    process.exit(0);
  }

  if (!flag) { say(line(org)); process.exit(0); }
  die(`unknown option "${flag}".\n\n${HELP}`, 2);
}

if (isEntrypoint(import.meta.url)) await main();

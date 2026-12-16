// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WATCH TOOLS: WHAT THE PORTAL'S WATCH LIST DOES, FOR AN ASSISTANT, OVER THE SAME SERVICE (driver/watch/service.mjs).
//
// WHO THE CALL IS FOR. On the connector a person signs in to, the signed-in person. On the operations connector, the
// person the background assistant names in `person`: a service token is nobody, so it acts only for somebody who
// holds the access themselves. Either way the person is resolved from the guest list exactly as the portal resolves
// them, and the company passes the same gate a clearance order passes, with the right to order clearances wherever
// the call reads an office or changes a watch. A key or token capped to some companies reaches only those.
//
// ONE ANSWER FOR EVERYTHING THAT IS NOT THERE. A person who is not on the guest list, a company they cannot see, a
// company the token is not for, a person without the right to order there, and a watch id that is not theirs are all
// told the same thing, so a call can never learn that a watch or a company exists by being refused differently.
//
// Where notices go is the person's own sign-in address, unless the installation's portal runs local sign-in, whose
// addresses were typed and never verified. They are routed through the assistant the call names, else the one
// clearance orders queue under by default.

import { config } from "./driver.mjs";
import { loadGrants, accountVisible } from "../../shared/scope.mjs";
import { portalAuthMode } from "../../shared/install-auth.mjs";
import { makePrincipal, assertPrincipal, genericOrgOf } from "../../driver/portal-access.mjs";
import { watchSourceFor } from "../../driver/watch/sources.mjs";
import { settingsFromEnv } from "../../driver/watch/schedule.mjs";
import { deliverySince } from "../../driver/watch/deliver.mjs";
import { HOUR_MS, DAY_MS } from "../../driver/watch/health.mjs";
import { listWatches, watchDetail, findFiling, startFor, stopFor, resumeFor, markWatchRead } from "../../driver/watch/service.mjs";

export const WATCH_TOOLS = Object.freeze(["watch_find", "watch_start", "watch_list", "watch_get", "watch_mark_read", "watch_stop", "watch_resume"]);
const NEEDS_RUN = new Set(["watch_find", "watch_start", "watch_mark_read", "watch_stop", "watch_resume"]);

/** The one answer for a person, company or watch that is not there for this caller. */
export const NOT_HERE = "watch: there is no such watch or company for this person";
const notHere = () => new Error(NOT_HERE);

const watchingOn = (env) => String(env.CLEAROTRON_WATCHING ?? "").trim() === "on";

/** Who the call is for, in which company, or the one refusal. */
export function callerOf(tool, scope, args = {}, { grants = loadGrants(), env = process.env } = {}) {
  if (!scope || scope.kind === "user") throw notHere();
  const email = scope.kind === "ops" ? args.person : scope.sub;
  if (typeof email !== "string" || !email.includes("@") || !grants) throw notHere();
  const principal = makePrincipal({ email, grants });
  if (!principal) throw notHere();
  let account;
  try { account = assertPrincipal(principal, { account: args.account ?? null, tenant: args.tenant ?? null, run: NEEDS_RUN.has(tool) }); }
  catch { throw notHere(); }
  if (!account) throw notHere();
  const organisation = account === "generic" ? genericOrgOf(principal, args.tenant ?? null) : null;
  // A token or key capped to some companies reaches those alone, whatever the person could reach; an organisation's
  // Generic is asked of the session the way every other door asks it.
  if (!accountVisible(scope, account, organisation)) throw notHere();
  return {
    account, organisation, email: email.trim().toLowerCase(),
    emailVerified: portalAuthMode(env) !== "local",
    agent: scope.kind === "ops" && typeof args.agent === "string" && args.agent.trim() ? args.agent.trim() : config.defaultAgent,
  };
}

const sourcesFrom = (env) => (office) => watchSourceFor(office, { settings: settingsFromEnv(env) });

/** One watch tool's answer. `deps` are for tests: the store, the clock, the sources, the guest list and the settings. */
export async function watchTool(tool, args = {}, { scope } = {}, deps = {}) {
  const env = deps.env ?? process.env;
  const who = callerOf(tool, scope, args, { grants: deps.grants === undefined ? loadGrants() : deps.grants, env });
  if (!watchingOn(env)) return { watching: false };
  const root = deps.root ?? config.workspaceRoot;
  const now = deps.now ?? (() => new Date());
  const sourceFor = deps.sourceFor ?? sourcesFrom(env);
  const mine = (r) => { if (r === null) throw notHere(); return { watching: true, ...r }; };
  switch (tool) {
    case "watch_list": return { watching: true, ...listWatches(root, who, { filter: String(args.filter ?? "all") }) };
    case "watch_get": {
      const watch = watchDetail(root, who, args.watchId, { sourceFor });
      return mine(watch ? { watch } : null);
    }
    case "watch_find": {
      const read = await findFiling({ office: args.office, number: args.number }, { sourceFor, now });
      const source = sourceFor(args.office);
      return { watching: true, read,
        source: source ? { label: source.label ?? null, every: source.checks === "daily" ? DAY_MS : HOUR_MS } : null,
        notifications: { address: who.email, delivering: Boolean(deliverySince(root)) && who.emailVerified } };
    }
    case "watch_start": {
      const r = await startFor(root, who, { office: args.office, number: args.number, preview: args.evidence ?? null }, { sourceFor, now });
      if (r.busy) throw new Error("watch_start: the filing is being recorded right now; call again");
      return { watching: true, ...r };
    }
    case "watch_mark_read": return mine(await markWatchRead(root, who, args.watchId, args.seq));
    case "watch_stop": return mine(await stopFor(root, who, args.watchId, { now }));
    case "watch_resume": return mine(await resumeFor(root, who, args.watchId, { now }));
    default: throw new Error(`watch: unknown tool ${tool}`);
  }
}

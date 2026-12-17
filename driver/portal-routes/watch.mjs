// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// portal-routes/watch.mjs — /portal/api/watch/*, the signed-in person's watches on a filing's status.
//
// The same permission a clearance order asks: a person who may start clearances in a company may watch its filings,
// and nobody else sees these routes. Who the watch is for is stamped here from the signed-in person, as `jobFor`
// stamps an order: the account through the same gate, the address from the sign-in, whether that address was verified
// (a local sign-in's never was), and the assistant the portal's own orders go through. A body never supplies them.
//
//   GET  /portal/api/watch?account=&tenant=&filter=    the watch list and its counts
//   GET  /portal/api/watch/summary?account=&tenant=    what Home shows for one company; with no company, for every one
//                                                      this person may watch in
//   GET  /portal/api/watch/<id>?account=&tenant=       one watch in full; reading it changes nothing
//   POST /portal/api/watch/find   { account, tenant, office, number }            the office's record, saving nothing
//   POST /portal/api/watch        { account, tenant, office, number, preview }   start watching what was confirmed
//   POST /portal/api/watch/<id>/stop | /resume | /read { account, tenant, seq }
//   GET  /portal/api/watch/report/<runId>                    Filings in this report: the US and EU filings it cites
//   GET  /portal/api/watch/settings                           Installation settings: each office's source, and notifications
//   POST /portal/api/watch/settings/delivery-test { account?, tenant? }   send the administrator a test through the delivery service
//
// With watching off every route answers `{ watching: false }`, which the screens explain.
import { assertPrincipal, seesEverything, genericOrgOf, mayReadRun } from "../portal-access.mjs";
import { config } from "../driver.config.mjs";
import { rehearsalActivityOn } from "../watch/source-catalogue.mjs";
import { watchSourceFor } from "../watch/sources.mjs";
import { settingsFromEnv } from "../watch/schedule.mjs";
import { listWatches, watchSummary, personSummary, watchDetail, previewFor, startFor, stopFor, resumeFor, markWatchRead, reportFilings } from "../watch/service.mjs";
import { readJson } from "../run-record.mjs";
import { WATCH_FILINGS_FILE } from "../publish/watch-filings.mjs";
import { installationWatchSettings } from "../watch/settings.mjs";
import { requestDeliveryTest } from "../watch/delivery-test.mjs";
import { writeOutboxPacket } from "../outbox.mjs";
import { rmSync } from "node:fs";
import { join } from "node:path";

// Both places that open the form get their US capability from this installation alone.
const watchForm = () => (rehearsalActivityOn() ? { usActivity: true } : {});
const NOT_FOUND = { status: 404, json: { error: "not_found" } };

// A direct request must include the same successful office read as the confirmation screen.
// The start operation compares it with a fresh answer and returns any change for confirmation.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const filled = (v) => typeof v === "string" && v.trim() !== "";
const isConfirmedRead = (r) => isRecord(r) && r.ok === true && filled(r.office) && filled(r.applicationNumber)
  && filled(r.statusKey) && isRecord(r.status);

export async function watchRoutes(svc, { method, parts, principal, grantsHere, body, query }) {
  if (parts[1] !== "api" || parts[2] !== "watch") return undefined;
  const params = method === "GET" ? (query ?? {}) : (body ?? {});
  // HOME, ACROSS EVERY COMPANY: the summary with no company named answers for each company this person may watch in,
  // each asked through the same gate a clearance order asks, so a company they can no longer order in drops out.
  if (method === "GET" && parts[3] === "summary" && parts.length === 4 && !params.account) {
    assertPrincipal(principal, { door: true, run: true });
    if (!(svc.watching ?? config.envValue("CLEAROTRON_WATCHING") === "on")) return { status: 200, json: { watching: false } };
    const mayReach = (account, organisation) => {
      try { return assertPrincipal(principal, { account, tenant: organisation, run: true }) === account; } catch { return false; }
    };
    return { status: 200, json: { watching: true, ...personSummary(svc.workspaceRoot, principal.email, mayReach) } };
  }
  // INSTALLATION SETTINGS: installation-wide, so for a person who sees everything, as the portal's Installation settings
  // is. The test message goes to their own sign-in address. Its packet carries the company they named, so a delivery
  // service scoped to that company settles it; with none named, only a delivery service for the whole installation does.
  if (parts[3] === "settings") {
    assertPrincipal(principal, { door: true, everything: true });
    const inCompany = params.account ? assertPrincipal(principal, { account: params.account, tenant: params.tenant ?? null }) : null;
    if (!(svc.watching ?? config.envValue("CLEAROTRON_WATCHING") === "on")) return { status: 200, json: { watching: false } };
    const sourceFor = svc.watchSourceFor ?? ((office) => watchSourceFor(office, { settings: settingsFromEnv(process.env) }));
    if (method === "GET" && parts.length === 4)
      return { status: 200, json: { watching: true, ...installationWatchSettings(svc.workspaceRoot, { sourceFor }), address: principal.email } };
    if (method === "POST" && parts.length === 5 && parts[4] === "delivery-test") {
      // The display name comes from the same grants that admitted this request. A company belongs to its
      // recorded organisation. With no company selected there is a name only if the choice is unambiguous.
      // Only Generic needs an organisation key for routing.
      const organisation = inCompany === "generic" ? genericOrgOf(principal, params.tenant ?? null) : null;
      const key = inCompany === "generic" ? organisation : inCompany ? principal.accountOrgs[inCompany] : genericOrgOf(principal);
      const admin = { account: inCompany, organisation, organisationName: key ? grantsHere?.tenants?.[key]?.name : null,
        email: principal.email, agent: svc.defaultAgent ?? config.defaultAgent };
      const r = requestDeliveryTest(svc.workspaceRoot, admin, { now: (svc.now ?? (() => new Date()))(),
        reusePending: true, handOff: svc.handOff ?? writeOutboxPacket, removePacket: svc.removePacket ?? ((name) => rmSync(join(config.outboxDir, `${name}.pending`), { force: true })) });
      if (r.busy) return { status: 409, json: { error: "busy" } };
      return { status: 200, json: { watching: true, test: { state: r.test.state, to: r.test.to, requestedAt: r.test.requestedAt, handedOff: Boolean(r.test.handedOffAt) } } };
    }
    return undefined;
  }
  // FILINGS IN THIS REPORT: the list publish saved beside a delivered report, behind three checks in order: who may read
  // the report (from its record, as the report's own route asks), then who may order clearances in its company, then
  // watching on. Any check failing gives no list; a report published before the list has none, and says nothing new.
  if (method === "GET" && parts[3] === "report" && parts.length === 5) {
    assertPrincipal(principal, { door: true });
    const runId = String(parts[4] ?? "");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(runId) || runId.includes("..") || !svc.poolRoot) return NOT_FOUND;
    const dir = join(svc.poolRoot, runId);
    let meta; try { meta = readJson(join(dir, "meta.json")); } catch { return NOT_FOUND; }
    const owner = meta.customerKey || "generic", organisation = meta.organisation ?? null;
    if (!mayReadRun(principal, { owner, organisation })) return NOT_FOUND;
    let orders; try { orders = assertPrincipal(principal, { account: owner, tenant: organisation, run: true }) === owner; } catch { orders = false; }
    if (!orders) return NOT_FOUND;
    if (!(svc.watching ?? config.envValue("CLEAROTRON_WATCHING") === "on")) return { status: 200, json: { watching: false } };
    let list = null; try { list = readJson(join(dir, WATCH_FILINGS_FILE)); } catch { list = null; }
    if (!list) return { status: 200, json: { watching: true, filings: null } };
    // A watch started from a row belongs to the report's company.
    const reportWho = { account: owner, organisation: owner === "generic" ? organisation : null, email: principal.email };
    return { status: 200, json: { watching: true, ...watchForm(), company: { account: owner, organisation: reportWho.organisation },
      statusesAt: list.issuedAt ?? null, filings: reportFilings(svc.workspaceRoot, reportWho, list) } };
  }
  const account = assertPrincipal(principal, { account: params.account ?? null, tenant: params.tenant ?? null, run: true });
  if (!account) return { status: 400, json: { error: "name an account (?account=)" } };
  const watching = svc.watching ?? config.envValue("CLEAROTRON_WATCHING") === "on";
  if (!watching) return { status: 200, json: { watching: false } };
  const who = {
    admin: seesEverything(principal), account, organisation: account === "generic" ? genericOrgOf(principal, params.tenant ?? null) : null,
    email: principal.email, emailVerified: !svc.localSignIn, agent: svc.defaultAgent ?? config.defaultAgent,
  };
  const root = svc.workspaceRoot;
  const now = svc.now ?? (() => new Date());
  const sourceFor = svc.watchSourceFor ?? ((office) => watchSourceFor(office, { settings: settingsFromEnv(process.env) }));
  const [, , , id, action] = parts;

  if (method === "GET" && parts.length === 3) return { status: 200, json: { watching: true, ...watchForm(), ...listWatches(root, who, { filter: String(params.filter ?? "all") }) } };
  if (method === "GET" && id === "summary" && parts.length === 4) return { status: 200, json: { watching: true, ...watchSummary(root, who) } };
  if (method === "GET" && parts.length === 4) {
    const detail = watchDetail(root, who, id, { sourceFor });
    return detail ? { status: 200, json: { watching: true, watch: detail } } : NOT_FOUND;
  }
  if (method !== "POST") return undefined;
  if (id === "find" && parts.length === 4) {
    const preview = await previewFor(root, who, params, { sourceFor, now });
    return { status: 200, json: { watching: true, ...preview } };
  }
  if (parts.length === 3) {
    if (!isConfirmedRead(params.preview)) return { status: 400, json: { error: "preview_required" } };
    const r = await startFor(root, who, { office: params.office, number: params.number, preview: params.preview }, { sourceFor, now });
    if (r.busy) return { status: 409, json: { error: "busy" } };
    return { status: 200, json: { watching: true, ...r } };
  }
  if (parts.length === 5) {
    const r = action === "stop" ? await stopFor(root, who, id, { now })
      : action === "resume" ? await resumeFor(root, who, id, { now })
        : action === "read" ? await markWatchRead(root, who, id, params.seq)
          : undefined;
    if (r === undefined) return undefined;
    if (r === null) return NOT_FOUND;
    if (r.busy) return { status: 409, json: { error: "busy" } };
    return { status: 200, json: { watching: true, ...r } };
  }
  return undefined;
}

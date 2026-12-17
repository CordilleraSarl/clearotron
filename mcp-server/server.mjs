#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// trademark-artifacts-mcp — interrogate clearotron trademark-clearance runs over MCP.
//
// One stdio binary, any number of consumers: an operator's own agent platform spawns it, and the user's
// own Claude spawns the SAME binary, as an account that can read the run-dirs.
//
// Most of the surface READS and nothing else — runs, artifacts, findings, trace, telemetry, usage,
// coverage, search. The ops tools are the exception and they WRITE: start_run, stop_run, feed_context,
// mark_sent and ack_event all route through ./lib/ops.mjs, and start_run enqueues a job that spends real
// money once the runner claims it. The only tool that SPAWNS THE ENGINE BINARY is what_if_run, sandboxed +
// gated via a confirmationToken handshake; the what-if module is imported LAZILY so the server starts
// without pulling exceljs/native addons. For a CLIENT ACCOUNT what_if_run does not spawn anything at all
//: it queues the experiment into the run dir and driver/whatif-worker.mjs runs
// it, which is how a client reaches the engine without a remote face ever shelling.
//
// Imports the clearotron-driver read-only via ./lib/* — touches no driver/template/deploy file.

import "../shared/env-local.mjs";   // side effect: apply <repo>/.env when THIS file is the CLI entry (never on library import)
// THE PROTOCOL'S TWO REVISIONS, ONE SERVER (2026-11-27). SDK v2 serves the 2026-07-28 revision, which has no opening
// handshake and no sessions, beside the older one from the same server: a handler is registered by its method name.
import { Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { appendAudit } from "./lib/audit.mjs";
import { existsSync, readdirSync } from "node:fs";
import { join, basename, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { enumerateRuns, queuedOrders, resolveRun, runAccountKey, runOrganisation, runProfileFacts, productIdentityFor, unreadableRunsReason } from "./lib/runs.mjs";
import { ORDERABLE_PRODUCTS } from "../driver/search-policy.mjs";
import { demoServing } from "./demo-mode.mjs";
import { DEMO_SWAPS, demoText, demoGuidance } from "./lib/demo-texts.mjs";   // — a demo names no tool it withholds
import { PRODUCTS } from "../driver/products.mjs";

// The offering writes its own schema prose. A hand-typed "up to 20 names" beside a wall that refuses at
// eight is the invitation/enforcement mismatch, said to a client's assistant.
// WHAT A TERRITORY ALREADY COVERS, on the surface where the search is composed. A requester who asked
// to clear a mark in one EU member state was sold that state AND the EU as two territories — which
// resolves a different product, one carrying no case-law reading and no automatic native-language
// investigation — because nothing here said that the member state already carries the EU-wide right.
// The engine has searched on that basis since the ruling driver/binding-layers.mjs quotes; this is the
// same fact, said where the composition happens. It states what BINDS a territory, never what a
// particular register will return: plan_run's `scope.bindingLayers` reports the first per territory.
const TERRITORY_DESC = "Name only the territories the requester actually wants cleared. A country already "
  + "carries the regional register that binds it and international registrations designating either — an EU "
  + "member state is bound by its national register, the EU-wide register and international registrations, "
  + "and a clearance for that country covers all three. So DO NOT add the region as a second territory to "
  + "\"include\" it: two territories resolve to a multi-country focus search, which carries no case-law or "
  + "opposition reading and no automatic native-language investigation, so the wider-looking list buys less. "
  + "If the requester asks for the country AND its region anyway, say what it costs before composing it, and "
  + "never quietly rewrite what they asked for. plan_run's scope.bindingLayers lists what each territory binds.";

// ONE definition for both doors. plan_run takes the SAME arguments as start_run, so a field described
// on one and not the other teaches an assistant to compose the preview differently from the run it is
// previewing — which is how the preview stopped mentioning the authoritative list, the account default
// and the worldwide switch.
const JURISDICTIONS_DESC = "WHERE the search points — and, for a clearance, WHICH search it is: one country "
  + "is a full-country-search, a region or two-or-more countries a multi-country-focus-search. AUTHORITATIVE "
  + "(the matter frame is told not to widen past them). Omit \u21d2 the project/customer default territories; "
  + "send worldwide:true to search everywhere instead. Names or codes both read; max 20. " + TERRITORY_DESC;

const PRODUCT_DESC = `WHICH of the four searches. ${PRODUCTS.map((p) => `"${p.id}" — ${p.geography}; up to ${p.maxNames} name${p.maxNames === 1 ? "" : "s"}${p.caseLaw ? "; carries the case-law and opposition reading" : ""}${p.nativeLanguage === "offered" ? "; native language optional" : p.nativeLanguage === "automatic" ? "; native language automatic" : ""}`).join(". ")}. Omit it for the account's default, or for the search this request's own territories name. See describe_options.`;
import { loadFindings, getFinding, filterFindings, loadCards } from "./lib/findings.mjs";
import { buildBrief } from "./lib/brief.mjs";
import { providerUsage } from "./lib/usage.mjs";
import { coverage, artifactStatus } from "./lib/coverage.mjs";
import { trace } from "./lib/trace.mjs";
import { REGISTER_AXES, STAGE_ORDER, parseFront, parseSections, paths, compareCmd, loadProfiles, loadProjects, config, reportIdentityFor } from "./lib/driver.mjs";
import { RUN_STATES } from "../driver/portal-runs.mjs";   // the one list of run states the portal folds and the connector passes through
import { readCapped, mimeFor } from "./lib/util.mjs";
import { readEvents, projectTimeline } from "./lib/events.mjs";
import { tokenize, scoreLine } from "./lib/lexsearch.mjs";
import { artifactToStage, listArtifactVersions, assertDiffRefsSafe } from "./lib/artifacts.mjs";
import { authorize, visibleTools, USER_ARTIFACTS, ACCOUNT_ARTIFACTS, accountMayReadArtifact, assertAccountAccess, accountVisible, TOOL_SCOPES, readOnlyFor } from "./lib/scope.mjs";
// The AUDIT-CHAIN projections (ruling 2026-08-27). Imported eagerly: it pulls only scrub.mjs, which
// this file already loads, so there is nothing here for a lazy import to save.
import { accountRun, accountTrace, accountTimeline, accountFinding, accountFindingList,
  accountWhatIfPlan, accountWhatIfQueued, accountWhatIfResult, CLIENT_FAILURE_NOTE as clientFailureNote } from "./lib/audit-view.mjs";
import { coverageView, measuredRow, recordText, traceView } from "./lib/run-record-view.mjs";   // the run's own record, as a connector may hand it on
import { outputSchemaFor, structuredResult, structuredRefusal } from "./lib/result-shapes.mjs";
import { withDocumentReads } from "./lib/document-reads.mjs";   // which report document version a call read   // each tool's declared result (mcp-server/result-shapes.json)
import { scrubMarkdown, scrubBody, scrubFrontMatter, scrubCards } from "./lib/scrub.mjs";
import { evidenceRecords, searchLog, coverageStatement, registrationGoods, deliveredRegistration } from "./lib/evidence.mjs";
// The knockout lane's projections. Every audit tool below branches on `isKnockoutRun` because the
// clearance projections read artifacts this product does not write, and returned empty rather than saying
// so.
import {
  isKnockoutRun, knockoutDoc, knockoutArtifacts, knockoutArtifactPath, knockoutFindings, knockoutFinding,
  knockoutEvidence, knockoutSearches, knockoutCoverage, traceKnockout, notProducedOnThisProduct,
} from "./lib/knockout.mjs";
import { instructionsFor } from "./lib/instructions.mjs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";   // — one entry-point test, all spellings
import { BRAND } from "../shared/brand.mjs";   // — the operator name a client is told to expect, from the tenant seam
import { productIdentity } from "../shared/product-identity.mjs";   // AGPL §13 — one answer, three surfaces
import { driverDir, readJson } from "../driver/run-record.mjs";

const NS = "trademark-artifacts";
const log = (...a) => process.stderr.write(`[${NS}] ${a.join(" ")}\n`);

// Audience hint riding on the plain-layer tool outputs. NOT EVERY CLIENT FORWARDS MCP server-level
// `instructions` — one agent platform's runtime was verified reading only tools/capabilities/name — so
// the steer travels in the output itself and works on a client that ignores instructions entirely. Context-phrased, not imperative, so the MCP metadata
// injection-scrubber (which redacts "ignore previous instructions" patterns) leaves it intact.
export const BRIEFING_NOTE =
  "Plain-language layer — brief the user in this voice. Translate any risk codes (e.g. 'Level 5 = C + " +
  "[dispute type]') into plain English. Name no internal model, step, tool or document in the answer. You may identify " +
  "a public filing or evidence source to explain the result.";

// ---- run / artifact helpers --------------------------------------------------------------------

function mustRun(runId) {
  const run = resolveRun(runId);
  if (!run) throw new Error(`run "${runId}" not found. Call list_runs to see available runIds/codenames.`);
  return run;
}

// THE RUN'S PRIVATE RECORD IS NOT ONE OF ITS DOCUMENTS (design, 2026-11-27). Under `_driver/` the engine keeps its own
// record of the run: the failure packet, the repairs it tried, the checks that refused, the delivery routing and the
// per-attempt logs. What a connector returns is user output, with full access as without, so it serves from there only
// what a reader asks for by name and can use: the event log, as measured (lib/run-record-view.mjs), and the register
// counts and the filings behind them. Default deny, so a file the engine adds there later is served by no door.
// Every document at the run's root is served as before; `status.json` is handed on as measured too.
function servable(run, path) {
  if (!path) return null;
  const P = paths(run.runDir);
  if (!path.startsWith(driverDir(run.runDir) + sep)) return path;
  return [P.run, P.registerCounts, P.registerRecords].includes(path) ? path : null;
}
/** A served file's text: the run's own record as measured, every document as written. */
function servedText(run, path) {
  const text = readCapped(path);
  if (path === paths(run.runDir).run) return recordText("run.jsonl", text);
  if (path === join(run.runDir, "status.json")) return recordText("status.json", text);
  return text;
}
function artifactPath(run, name) {
  return servable(run, resolveArtifactPath(run, name));
}
function resolveArtifactPath(run, name) {
  const { P, runDir } = run;
  if (name === "status.json") return join(runDir, "status.json");
  // THE KNOCKOUT TABLE IS TERMINAL ON A KNOCKOUT, and both halves of that matter.
  //
  // Resolving FIRST is what fixes `report`: a knockout's report.md is written to the POOL and never into
  // the run dir, so the clearance table returned the run dir's own `report` slot — a path that does not
  // exist — and the tool answered `exists: false` about a file sitting on disk.
  //
  // Not FALLING THROUGH is the other half, and it was caught by an arm rather than by design. With a
  // fall-through, `read_artifact narrative` on a knockout resolves against the clearance table, finds the
  // slot, and returns `exists: false` — reporting a document this product never writes as a missing one.
  // That is the defect this issue is about, reappearing one layer down. Returning null instead makes the
  // tool refuse the name and name the artifacts this run actually has.
  if (isKnockoutRun(run)) return knockoutArtifactPath(run, name);
  if (name === "run.jsonl" || name === "telemetry/run.jsonl") return paths(runDir).run;
  if (REGISTER_AXES.includes(name)) return P.registerUnit(name);
  // validate the axis against the known set — never let a "registerUnit:../../x" escape the run-dir
  if (name.startsWith("registerUnit:")) { const ax = name.split(":")[1]; return REGISTER_AXES.includes(ax) ? P.registerUnit(ax) : null; }
  if (name !== "runDir" && P[name] && typeof P[name] !== "function") return P[name];
  for (const [k, v] of Object.entries(P)) { if (k === "runDir" || typeof v === "function") continue; if (basename(v) === name) return v; }
  for (const ax of REGISTER_AXES) { if (basename(P.registerUnit(ax)) === name) return P.registerUnit(ax); }
  return null;
}

function listArtifacts(run) {
  // The error message a caller sees when a name does not resolve is built from this list, so on a knockout
  // it has to name the knockout's own artifacts — otherwise the tool refuses a name and then suggests
  // eleven documents this product does not write.
  if (isKnockoutRun(run)) return knockoutArtifacts(run).filter((a) => a.exists && (!resolveArtifactPath(run, a.name) || artifactPath(run, a.name)))
    .map(({ name, file }) => ({ name, file }));
  const { P } = run; const out = [];
  for (const [k, v] of Object.entries(P)) { if (k === "runDir" || typeof v === "function" || !servable(run, v)) continue; if (existsSync(v)) out.push({ name: k, file: basename(v) }); }
  for (const ax of REGISTER_AXES) { const p = P.registerUnit(ax); if (existsSync(p)) out.push({ name: `registerUnit:${ax}`, file: basename(p) }); }
  if (existsSync(join(run.runDir, "status.json"))) out.push({ name: "status.json", file: "status.json" });
  if (existsSync(paths(run.runDir).run)) out.push({ name: "run.jsonl", file: "_driver/run.jsonl" });
  return out;
}

// latest stage/skip event per stage label, ordered by STAGE_ORDER.
// Model identity is confined to get_telemetry — get_run is a narrative surface; failovers keep the fact only.
function getStages(runDir) {
  const events = readEvents(runDir);
  const byLabel = new Map();
  for (const e of events) if (e.event === "stage" || e.event === "skip") byLabel.set(e.stage, e);
  const failover = events.filter((e) => e.event === "failover").map((e) => ({ stage: e.stage, attempt: e.attempt ?? null }));
  const stages = [...byLabel.values()].map((e) => ({
    stage: e.stage, trigger: e.trigger, ok: e.ok ?? (e.event === "skip" ? true : null),
    attempts: e.attempts ?? null, fail: e.fail ?? null,
    // `output` is what LANDED (AD-4 made it unconditional, so a FAILED stage's row can carry a real file —
    // either its own mid-write or one inherited from an earlier pass). Projecting it alone let a failed
    // stage read on this surface — the one the babysit protocol polls — as having produced its artifact.
    // `outputWritten` is the discriminator that was already on the run.jsonl row and was simply not
    // forwarded: true = THIS dispatch emitted it, false = it was inherited, null = not observed. Absent
    // outputs now arrive as {present:false} (driver/log.mjs outputMeta) instead of a zero-size record.
    output: e.output ?? null, outputWritten: e.outputWritten ?? null, summary: e.summary ?? null,
    // — the stage's own wall boundaries. Forwarded EXPLICITLY, because this projection is a
    // whitelist and the comment above is the primary-source record of what happens when a new row field
    // is not added to it: `outputWritten` "was already on the run.jsonl row and was simply not forwarded".
    // `?? null` is the vintage discriminator, and it is the whole point — a run archived before
    // genuinely has no boundaries and must say so. `?? 0` would state that a stage took no time.
    dispatchedAt: e.dispatchedAt ?? null, settledAt: e.settledAt ?? null, wallSec: e.wallSec ?? null,
  }));
  stages.sort((a, b) => STAGE_ORDER.indexOf(String(a.stage).split(":")[0]) - STAGE_ORDER.indexOf(String(b.stage).split(":")[0]));
  return { stages, failover };
}

// THE DEMO SAYS IT IS THE DEMO, on every row, in the demo's own two sentences (bin/example.mjs prints both
// before anything else). `clearotron mcp` serves the demo's sample runs where a machine has no install,
// and an assistant reading a row must not take a sample for one of the person's own searches.
export const DEMO_LABEL = "Real engine output for the fictional mark VENQORI, captured against Clarivate Compumark. "
  + "It is an example, not advice.";

/** The code a folder's read fails with, or null where it reads. */
function readError(dir) {
  try { readdirSync(dir); return null; } catch (e) { return e?.code ?? "unreadable"; }
}

function runSummary(run) {
  const s = run.status ?? {};
  // WHO THE SEARCH WAS FOR, on every row. A session that holds several clients was handed eight rows
  // naming none of them, so no reading of that list could answer "which of these is for <client>" —
  // and the assistant answered that none were, of a search delivered to that client the same day. The
  // engine knew: the same sidecar decides who may see the run, and it was read for the gate and never
  // shown. An unreadable one says so on the row rather than leaving the field out, because a missing
  // field is what made the list unanswerable in the first place.
  const facts = runProfileFacts(run);
  return {
    ...(demoServing() ? { demo: DEMO_LABEL } : {}),
    runId: run.runId, slug: run.slug, codename: run.codename, date: run.date, agent: run.agent,
    client: facts.known
      ? { key: facts.account, name: facts.clientName }
      : { key: null, name: null, known: false, note: "this run's client could not be read from its own record" },
    project: facts.projectKey ? { key: facts.projectKey, name: facts.projectName ?? facts.projectKey } : null,
    // WHAT KIND OF SEARCH IT WAS, on every row, and it is the same defect as the client above one turn
    // later. A mark and a date do not name one run: on the bundled demo data alone, one mark and one day
    // return nine rows across four products — a full country search, a multi-country focus search, a
    // global preliminary search and two knockouts. A session bound to one report is safe whatever the
    // row says, because the scope carries the runId; an account-scoped session has only these rows, and
    // nothing in them told the two apart except the runId string, which is an internal slug a client has
    // never seen and which this tool's own description warns is not theirs to read.
    //
    // RESOLVED AT READ TIME THROUGH THE REGISTRY, never a stored string, for the reason `runs.mjs` gives
    // where this resolver lives: a run freezes its product ID and the name is today's name, so the row,
    // the brief and the report masthead cannot disagree and a renamed product renames everywhere at
    // once. null where the registry cannot name it — the row says nothing rather than guessing, because
    // a hardcoded fallback is how a knockout once announced itself as a product it provably was not.
    product: productIdentityFor(run),
    // The band and the report's own conclusion; the gate's word stays in the run record (824), and no
    // second summary rides beside them (ruled 2026-09-22).
    state: run.state, location: run.location, tier: run.tier, caption: run.caption, url: run.url,
    markName: run.markName, ref: run.ref, classes: run.classes,
    step: s.stepN ? `${s.stepN}/${s.stepTotal} ${s.stepLabel ?? ""}`.trim() : null,
    startedAt: run.startedAt, updatedAt: run.updatedAt, deliveredAt: run.deliveredAt,
    // A failed run's stage and the kind it ended on are the run's own record, never a row (design, 2026-11-27): the
    // state says it failed, and `reason` is one sentence for every session (presentForPrincipal).
    reason: run.reason,
    resetsAt: run.resetsAt ?? s.resetsAt ?? null,   // when state === "postponed": the cap-reset / auto-resume time
    recoveryResumesAt: run.recoveryResumesAt ?? s.recoveryResumesAt ?? null,   // when state === "recovering": the backoff clock (A4 split)
    // Why a parked run was parked is the engine's own classification, kept in its record (design, 2026-11-27): the
    // state says it is parked and resumes on the next activation.
    // Handoff-mode delivery state (2026-07-10 fix): the driver has no gateway tools, so an agent turn sends
    // the packet and marks it here. This is the ONE place that state should be checked from. Previously this
    // summary omitted sendPending entirely, so callers fell back to guessing a run-dir path from prose and
    // scanning for a .sent file themselves — two independent guesses that could (and did) disagree.
    sendPending: s.sendPending === true,
    sent: existsSync(join(run.runDir, ".sent")),
    // B4 (per-channel receipts, 2026-07 duplicate-email fix): channel-level delivery state, dual-read.
    // A channel counts as sent when the run's _driver/send-receipts.json has that channel's receipt
    // (clearotron-deliver writes one right after EACH send lands, before the final .sent) OR the legacy
    // all-channels .sent marker exists (pre-receipts runs wrote only that, after both sends). SKILL.md
    // step 2b reads this on a retry to skip already-receipted channels instead of re-emailing.
    channels: channelState(run.runDir),
  };
}

/**
 * An order no worker has claimed, as a run-list row: the run row's fields, with what an order has not got yet set to
 * null. Its step is the portal's own words for the same order (driver/portal-runs.mjs queuedStep). No queue position:
 * this list is filtered to the caller's companies after it is built, and a position counted before that filter
 * would tell one company how much work another has queued.
 */
function queuedSummary(o) {
  const none = { sent: false, messageId: null, sentAt: null };
  return {
    ...(demoServing() ? { demo: DEMO_LABEL } : {}),
    runId: o.runId, slug: null, codename: null, date: o.queuedAt.slice(0, 10), agent: o.agent,
    client: { key: o.account, name: null },
    project: o.projectKey ? { key: o.projectKey, name: o.projectKey } : null,
    product: o.product ? reportIdentityFor(o.product).identity ?? null : null,
    state: "queued", location: "queue", tier: null, caption: null, url: null,
    markName: o.markName, ref: o.ref, classes: o.classes,
    step: o.step,
    // How many searches are ahead of this one in the installation's line, every organisation's: a count only.
    searchesAhead: o.searchesAhead ?? null,
    startedAt: null, updatedAt: o.queuedAt, deliveredAt: null,
    reason: null, resetsAt: null, recoveryResumesAt: null,
    sendPending: false, sent: false,
    channels: { email: none, whatsapp: none },
  };
}

function channelState(runDir) {
  const legacySent = existsSync(join(runDir, ".sent"));
  let receipts = {};
  try { receipts = readJson(paths(runDir).sendReceipts) ?? {}; }
  catch { /* absent (fresh/legacy run) or unreadable — fall back to the .sent marker alone */ }
  const chan = (key, idField) => ({
    sent: Boolean(receipts[key]) || legacySent,
    messageId: receipts[key]?.[idField] ?? null,
    sentAt: receipts[key]?.sentAt ?? null,
  });
  return { email: chan("email", "emailMessageId"), whatsapp: chan("whatsapp", "whatsappMessageId") };
}

// ---- tool implementations ----------------------------------------------------------------------

/** Whether an audit block's "Filed …; Expiry …" line states the delivered registration's dates, "—" standing for none. */
function sameDates(line, { filed, expiry }) {
  const at = (word) => { const v = String(line ?? "").match(new RegExp(`${word}\\s+([^;]+)`, "i"))?.[1]?.trim(); return v && v !== "—" ? v : null; };
  return at("Filed") === (filed ?? null) && at("Expiry") === (expiry ?? null);
}

const tools = {
  // / AGPL §13. One line, because the answer is not this file's to compose: shared/product-identity.mjs
  // is the single place all three network faces read, so the portal's About page, this tool and the CLI
  // cannot report three different running commits — which is the failure mode the module was built for.
  server_info() {
    return productIdentity();
  },
  brief({ runId }) {
    return { _note: BRIEFING_NOTE, ...buildBrief(mustRun(runId)) };
  },
  // ── ASKING FOR OWED RUNS IS A COMPLETENESS QUESTION, NOT A BROWSING ONE ──────────────────────────
  //
  // The default cap of 50 is right for "show me the recent runs" and wrong for "which runs still owe
  // their requester a notice". An integrator polls the second to decide what to send; a cap silently
  // drops the fifty-first, and the run it dropped is indistinguishable from a run that owes nothing.
  // Nothing in the reply says a page was cut, so the caller cannot tell the difference either.
  //
  // So `sendPending: true` returns ALL of them unless the caller names a limit itself. Every other call
  // keeps the cap it has always had: an explicit limit is still obeyed, and an unfiltered list is still
  // 50, so no existing caller changes.
  list_runs({ agent, state, slug, mark, sendPending, limit } = {}) {
    const unreadable = unreadableRunsReason({
      workSet: !!config.envValue("CLEAROTRON_WORK_DIR"), workRoot: config.workspaceRoot,
      workExists: existsSync(config.workspaceRoot), poolSet: !!config.poolRootOrNull,
      workReadError: readError(config.workspaceRoot),
    });
    if (unreadable) throw new Error(unreadable);
    let out = enumerateRuns({ agent, state, slug, mark, listed: true }).map(runSummary);
    // AN ACCEPTED ORDER IS LISTED BEFORE A WORKER STARTS IT, as the portal lists it. A slug names a started run,
    // so a slug filter leaves orders out; a state filter keeps them only when it asks for `queued`. Merged by time
    // into the newest-first list, where a stable sort keeps every run where it was.
    if (!slug && (state == null || state === "queued"))
      out = [...out, ...queuedOrders({ agent, mark }).map(queuedSummary)].sort((x, y) => String(y.updatedAt ?? "").localeCompare(String(x.updatedAt ?? "")));
    if (sendPending === true || sendPending === false) out = out.filter((r) => r.sendPending === sendPending);
    const cap = limit ?? (sendPending === true ? out.length : 50);
    return out.slice(0, cap);
  },
  list_profiles() {
    // Each customer carries its PROJECTS (engagements) so intake can resolve a projectKey too. A bad
    // project file must never blank the whole roster, so the project read is best-effort (its own loud failure
    // surfaces at run time via loadProjects in the driver).
    //
    // READ FRESH ON EVERY CALL. `loadProfiles()` and `loadProjects()` answer from module caches with no
    // expiry, filled by this process's first read — the boot line's — so a company or project created in
    // the portal after the door started was missing here until the door restarted, while start_run, which
    // re-reads on a miss (driver/enqueue-schema.mjs), already accepted it. This is the list an assistant
    // resolves a customer against: a company it cannot see is a company it cannot pick. One read of the
    // roster, handed to the project walk, so the two cannot come from different moments.
    //
    // A COMPANY FILE THAT CANNOT BE READ must not take every other company off this list. Re-reading made
    // that possible: a bad file added after the door started used to go unread, because the door answered
    // from its boot read, and now it would fail every call until fixed. So a failed re-read keeps the
    // roster this process last read, and the reply says so. With no earlier read there is nothing to keep,
    // and the call fails as it always did.
    let roster, storeError = null;
    try { roster = loadProfiles({ force: true }); }
    catch (e) { storeError = String(e?.message ?? e); roster = loadProfiles(); }
    let byCustomer = new Map();
    try {
      for (const [fq, ov] of loadProjects({ profiles: roster, force: true })) {
        // An ARCHIVED project is not offered for new work: this list is what the intake AI resolves a
        // projectKey against, so a name it cannot see is a name it cannot pick. Already-queued and
        // finished runs are untouched — a run freezes its effective profile at admission.
        if (ov.archived) continue;
        const list = byCustomer.get(ov.customerKey) ?? [];
        list.push({ key: ov.projectKey, name: ov.projectName });
        byCustomer.set(ov.customerKey, list);
      }
    } catch { byCustomer = new Map(); }
    const clients = [...roster.values()]
      .filter((p) => p.key !== "generic")
      .map((p) => ({ key: p.key, name: p.name, industry: p.industry ?? null,
        projects: (byCustomer.get(p.key) ?? []).sort((a, b) => a.key.localeCompare(b.key)) }))
      .sort((a, b) => a.key.localeCompare(b.key));
    return {
      _note: "Customer roster for intake resolution. Resolve by JUDGMENT — an explicit name, a misspelling of one of the keys below, or an implicit reference (\"our functional-beverage client\") all map to a key. Set the job's profileKey to the chosen customer key; OMIT it for a new/unknown customer (⇒ the neutral generic profile, which is the non-blocking answer: say that is what is happening, and offer setting the customer up in the portal as the alternative). If the request names a specific PROJECT/engagement under that customer (listed in `projects[]`), also set projectKey to that project's key; OMIT projectKey when no project is meant (⇒ the customer profile). CLARIFY if you cannot tell either. Never pick a profile from the sender's email domain.",
      clients,
      genericFallback: "generic",
      // Staff-only tool (TOOL_SCOPES), so the reason may name the file: no client door sees this reply.
      ...(storeError ? { storeUnreadable: `The company store could not be re-read (${storeError}). This is the list as `
        + "last read, so a company added or changed since may be missing until that file is fixed." } : {}),
      // A company whose own file would not load is left off `clients` and named here with the reason, so a
      // missing company reads as a fault to fix rather than as a company that does not exist.
      ...(roster?.unreadable?.length ? { unreadable: roster.unreadable.map((u) => ({ key: u.key, reason: u.reason })) } : {}),
    };
  },
  async describe_options(args, extra) {
    const { describeOptions } = await import("./lib/options.mjs");
    return describeOptions(args, extra);
  },
  async plan_run(args, extra) {
    // Lazy import for the same reason start_run is: the read-only HTTP face should not pull the
    // enqueue machinery in just to describe a search.
    const { planRun } = await import("./lib/plan.mjs");
    return planRun(args, extra);
  },
  get_run({ runId }) {
    const run = mustRun(runId);
    const { stages, failover } = getStages(run.runDir);
    // THE LANE DECIDES THE ARTIFACT LIST. Appending REGISTER_AXES unconditionally is what manufactured
    // eleven `exists: false` rows on a product that writes none of those documents — a wall of false
    // negatives, which a reader is entitled to read as a run with nothing on disk.
    if (isKnockoutRun(run)) {
      const doc = knockoutDoc(run);
      const negatives = knockoutFindings(run, { kind: "negatives" }).items;
      return {
        run: runSummary(run),
        product: "knockout",
        stages, failover,
        artifacts: knockoutArtifacts(run),
        coverageSummary: {
          // No ledger EXISTS on this lane, and saying so as a fact beats reporting it as a missing file.
          coverageLedgerPresent: false,
          coverageLedgerNote: "A Knockout search keeps no coverage ledger; get_search_coverage answers "
            + "from the run's own per-mark record instead.",
          complete: Boolean(doc),
          findings: knockoutFindings(run).items.length,
          negativeResults: negatives.length,
        },
      };
    }
    return {
      run: runSummary(run),
      stages, failover,
      artifacts: [...artifactStatus(run.P), ...REGISTER_AXES.map((ax) => {
        const p = run.P.registerUnit(ax); return { name: `registerUnit:${ax}`, file: basename(p), exists: existsSync(p) };
      })],
      coverageSummary: (() => { const c = coverage(run.P); return { complete: c.complete, coverageLedgerPresent: c.coverageLedgerPresent, findings: c.findings, negativeResults: c.negativeResults }; })(),
    };
  },
  read_artifact({ runId, name, section, frontMatterOnly }) {
    const run = mustRun(runId);
    const path = artifactPath(run, name);
    if (!path) throw new Error(`artifact "${name}" not recognized for ${runId}. Known: ${listArtifacts(run).map((a) => a.name).join(", ")}`);
    if (!existsSync(path)) return { name, file: basename(path), exists: false };
    const text = servedText(run, path);   // the run's own record is handed on as measured (lib/run-record-view.mjs)
    const hint = name === "report" ? { _note: BRIEFING_NOTE } : {};   // one report — the plain-language layer
    if (frontMatterOnly) return { ...hint, name, frontMatter: parseFront(text).fm };
    if (section) { const secs = parseSections(parseFront(text).body); return { ...hint, name, section, text: secs[section] ?? `(section "${section}" not found; available: ${Object.keys(secs).join(", ")})` }; }
    return { ...hint, name, file: basename(path), text };
  },
  list_findings({ runId, kind, sourceLayer, group }, { scope } = {}) {
    const run = mustRun(runId);
    if (isKnockoutRun(run)) {
      // `group` is the clearance report's on-field/off-field/out-of-scope curation. A knockout report has
      // no such sectioning, so the honest answer names that rather than filtering to nothing. A report link
      // cannot call without `group` (shared/scope.mjs), so it is sent where its findings are (design, 2026-11-24).
      if (group) {
        return {
          _note: BRIEFING_NOTE, kind: "cards", group, items: [],
          ...notProducedOnThisProduct("on-field/off-field/out-of-scope card groups", scope?.kind === "user"
            ? "Read this run's findings in brief and in the report."
            : "Call list_findings without `group` for this run's findings, each with its band."),
        };
      }
      return { _note: BRIEFING_NOTE, ...knockoutFindings(run, { kind, sourceLayer }) };
    }
    if (group) { const cards = loadCards(run.P); return { _note: BRIEFING_NOTE, kind: "cards", group, items: cards.cards.filter((c) => c.group === group), note: cards.note }; }
    return { _note: BRIEFING_NOTE, ...filterFindings(run.P, { kind, sourceLayer }) };
  },
  // ---- the evidence layer (accountSafe) --------------------------------------------------------
  // Data, not narrative: no BRIEFING_NOTE rides on these. The projections — and the reasoning about what
  // is evidence and what is method — live in lib/evidence.mjs; nothing is decided here.
  list_evidence({ runId, layer }) {
    const run = mustRun(runId);
    const out = isKnockoutRun(run) ? knockoutEvidence(run) : evidenceRecords(run);
    return layer ? { ...out, records: out.records.filter((r) => r.layer === layer) } : out;
  },
  list_searches({ runId, outcome }) {
    const run = mustRun(runId);
    const out = isKnockoutRun(run) ? knockoutSearches(run) : searchLog(run);
    if (!outcome) return out;
    const searches = out.searches.filter((s) => s.outcome === outcome);
    return { ...out, count: searches.length, searches, totalCount: out.count };
  },
  get_search_coverage({ runId }) {
    const run = mustRun(runId);
    return isKnockoutRun(run) ? knockoutCoverage(run) : coverageStatement(run);
  },
  get_finding({ runId, id }) {
    const run = mustRun(runId);
    // A Knockout's ids are the ones its list_findings gives; the clearance's audit trail holds none of them.
    if (isKnockoutRun(run)) {
      const item = knockoutFinding(run, id);
      if (!item) throw new Error(`finding "${id}" not found in ${runId}. Use list_findings to see ids.`);
      return item;
    }
    const f = getFinding(run.P, id);
    if (!f) throw new Error(`finding "${id}" not found in ${runId}. Use list_findings to see ids (F#, NR#, AT#).`);
    // THE REPORT'S FINDING (2026-11-19): where the run's report document delivered the record this block names, its
    // owner, classes, status and dates are the delivered ones, and each registration the finding cites is listed apart.
    // The id stays the block's. A run published before the document answers from its audit.md (lib/evidence.mjs).
    const delivered = deliveredRegistration(run, f);
    const answer = delivered ? {
      ...f, owner: delivered.owner ?? f.owner, owner_country: delivered.ownerCountry ?? f.owner_country,
      classes: delivered.registration.classes.join(", ") || f.classes, status: delivered.registration.status ?? f.status,
      dates: sameDates(f.dates, delivered.registration) ? f.dates
        : [delivered.registration.filed && `Filed ${delivered.registration.filed}`, delivered.registration.expiry && `Expiry ${delivered.registration.expiry}`].filter(Boolean).join("; ") || f.dates,
      registrations: delivered.registrations,
    } : f;
    // The register record this block names, its goods in the register's own words (lib/evidence.mjs).
    const goods = registrationGoods(run, f.url);
    return goods ? { ...answer, goodsAsRegistered: goods } : answer;
  },
  trace({ runId, target, depth, shallow }) {
    const run = mustRun(runId);
    // The clearance trace's target table is built from STAGE_ORDER, the register axes and the clearance
    // findings spine, so on a knockout it resolved nothing at all — including "verdict" — and its error
    // enumerated fifteen stages, none of them from this lane.
    if (isKnockoutRun(run)) return traceKnockout(run, target, readEvents(run.runDir));
    return trace(run, target, { depth: depth ?? 2, shallow: shallow === true });
  },
  get_telemetry({ runId, stage, axis }) {
    const run = mustRun(runId);
    const events = readEvents(run.runDir);
    const label = stage ? stage + (axis ? `:${axis}` : "") : null;
    let attempts = [];
    if (label) {
      try { attempts = readCapped(driverDir(run.runDir, `${label}.jsonl`)).trim().split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { /* none */ }
    }
    return {
      runId, stage: label,
      runEvents: stage ? events.filter((e) => String(e.stage ?? "").split(":")[0] === stage || e.event === "verdict" || e.event === "failover") : events,
      attempts,
      providerUsage: events.find((e) => e.event === "provider-usage") ?? null,
    };
  },
  get_provider_usage({ runId }) {
    return providerUsage(mustRun(runId));
  },
  get_coverage({ runId }) {
    return coverage(mustRun(runId).P);
  },
  search({ runId, query, kind, mode = "all", limit = 60 }) {
    const run = mustRun(runId);
    if (!query) throw new Error("search: query is required");
    if (!["all", "any", "phrase"].includes(mode)) throw new Error(`search: mode must be one of all|any|phrase (got "${mode}")`);
    if (kind && !artifactPath(run, kind)) throw new Error(`search: artifact kind "${kind}" not recognized. Known: ${listArtifacts(run).map((a) => a.name).join(", ")}`);
    const tokens = tokenize(query), rawLower = query.toLowerCase();
    const names = kind ? [kind] : listArtifacts(run).map((a) => a.name);
    const hits = [];
    for (const name of names) {
      const path = artifactPath(run, name);
      if (!path || !existsSync(path)) continue;
      let text; try { text = servedText(run, path); } catch { continue; }
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const score = scoreLine(lines[i].toLowerCase(), tokens, mode, rawLower);
        if (score > 0) hits.push({ artifact: name, line: i + 1, score, snippet: lines[i].trim().slice(0, 240) });
      }
    }
    hits.sort((a, b) => b.score - a.score || a.artifact.localeCompare(b.artifact) || a.line - b.line);
    return { runId, query, mode, hits: hits.slice(0, limit), truncated: hits.length > limit };
  },
  decision_timeline({ runId }) {
    const run = mustRun(runId);
    const { timeline, verdictHistory } = projectTimeline(readEvents(run.runDir), run.P, { steps: run.status?.steps });
    // Honest: the risk ladder is only recoverable if the DIGEST itself has a prior snapshot;
    // a generic _history dir for some OTHER stage does not make register-findings diffable.
    const riskLadderAvailable = listArtifactVersions(run.P, run.runDir, "register-digest", null).length > 1;
    return {
      // The chain narrates the gate's decisions, and every one of them is on the timeline and in
      // `verdictHistory`, which is where they belong. The run's own headline is its BAND (824).
      runId: run.runId, state: run.state, tier: run.tier, verdictHistory, timeline,
      riskLadderAvailable,
      note: riskLadderAvailable
        ? "A prior register-findings (digest) snapshot exists — diff_artifact can show the word-by-word change."
        : "Per-finding wording across digest versions isn't recoverable on this run: the escalation re-digest / corrective re-synthesis overwrite in place. Milestones + the changedFromPrevious SHA marker show where/when/why a document changed; the prior TEXT is gone.",
    };
  },
  run_changes({ runId, since, kinds }) {
    const run = mustRun(runId);
    // `since` is a stable seq cursor (number, from a prior call) OR an ISO timestamp (the first/human call).
    const sinceSeq = (typeof since === "number" || (typeof since === "string" && /^\d+$/.test(since.trim()))) ? Number(since) : null;
    const sinceTs = sinceSeq == null ? (since ?? null) : null;
    const { timeline } = projectTimeline(readEvents(run.runDir), run.P, { sinceTs, sinceSeq, steps: run.status?.steps });
    const cursor = timeline.length ? timeline[timeline.length - 1].seq : (sinceSeq ?? null);
    let changes = timeline;
    if (Array.isArray(kinds) && kinds.length) changes = changes.filter((c) => kinds.includes(c.kind));
    return {
      // `since` echoed as the string the declared shape names, whichever form the caller polled with: the cursor is a
      // number, and a client that checks results against their declared shape refuses a number here.
      runId: run.runId, state: run.state, tier: run.tier, since: since == null ? null : String(since), cursor,
      count: changes.length, changes,
      note: "Poll again with since=cursor (a stable sequence number) for only newer events — MCP has no push. cursor is independent of the kinds filter.",
    };
  },
  diff_artifact({ runId, name, a, b, axis }) {
    const run = mustRun(runId);
    if (!name) throw new Error("diff_artifact: name is required");
    const map = artifactToStage(run.P, name);
    if (!map) throw new Error(`diff_artifact: artifact "${name}" not recognized. Try a stage output (registerFindings, narrative, report, …) or a register axis (e.g. primary-sweep).`);
    const stage = map.stage, resolvedAxis = axis ?? map.axis ?? null;
    if (stage === "register-unit") {
      if (!resolvedAxis) throw new Error(`diff_artifact: a register-unit needs an axis — pass axis (one of ${REGISTER_AXES.join(", ")}) or a fully-qualified name like "primary-sweep".`);
      if (!REGISTER_AXES.includes(resolvedAxis)) throw new Error(`diff_artifact: invalid axis "${resolvedAxis}". Known: ${REGISTER_AXES.join(", ")}.`);
    }
    const versions = listArtifactVersions(run.P, run.runDir, stage, resolvedAxis);
    assertDiffRefsSafe(versions, a, b); // reject a/b path-escape (absolute / ".." / cross-run) before compareCmd reads raw
    const r = compareCmd({ runDir: run.runDir, stage, axis: resolvedAxis, a, b });
    if (r.aRef === r.bRef) {
      return {
        runId: run.runId, name, stage, axis: resolvedAxis, a: r.aRef, b: r.bRef,
        identical: null, diff: null, snapshotsAvailable: versions,
        note: "Only one version of this artifact exists on disk (no _history snapshot or what-if experiment to compare). The driver overwrites in place on escalation/correction, so prior versions aren't kept unless something snapshotted one.",
      };
    }
    return {
      runId: run.runId, name, stage, axis: resolvedAxis, a: r.aRef, b: r.bRef,
      identical: !r.diff, diff: r.diff || "(identical)", telemetryDelta: r.table, snapshotsAvailable: versions,
    };
  },
  search_runs({ query, mode = "all", scope = "findings", agent, state, slug, maxRuns = 100, limit = 60 }) {
    if (!query) throw new Error("search_runs: query is required");
    if (!["all", "any", "phrase"].includes(mode)) throw new Error(`search_runs: mode must be one of all|any|phrase (got "${mode}")`);
    if (!["findings", "audit", "key-artifacts", "all-artifacts"].includes(scope)) throw new Error(`search_runs: scope must be findings|audit|key-artifacts|all-artifacts (got "${scope}")`);
    const tokens = tokenize(query), rawLower = query.toLowerCase();
    const runs = enumerateRuns({ agent, state, slug }).slice(0, maxRuns);
    const idy = (r) => ({ runId: r.runId, slug: r.slug, codename: r.codename, state: r.state, location: r.location, markName: r.markName });
    const hits = [];
    for (const r of runs) {
      const run = { ...r, P: paths(r.runDir) };
      if (scope === "findings") {
        let f; try { f = loadFindings(run.P); } catch { continue; }
        const rows = [
          ...f.findings.map((x) => ({ where: "finding", id: x.id, text: [x._title, x.owner, x.search_terms, x.status, x.classes].filter(Boolean).join(" | ") })),
          ...f.negatives.map((x) => ({ where: "negative", id: x.id, text: [x.search_term, x.platform, x.result].filter(Boolean).join(" | ") })),
          ...f.audit.map((x) => ({ where: "audit", id: x.id, text: [x.query, x.rationale, x.finding_ref, x.result_summary].filter(Boolean).join(" | ") })),
        ];
        for (const row of rows) {
          const score = scoreLine(row.text.toLowerCase(), tokens, mode, rawLower);
          if (score > 0) hits.push({ ...idy(r), where: row.where, id: row.id, score, snippet: row.text.slice(0, 240) });
        }
      } else {
        const names = scope === "audit" ? ["audit"]
          : scope === "key-artifacts" ? ["report", "registerFindings", "commonLaw", "narrative"]
          : listArtifacts(run).map((x) => x.name);
        for (const name of names) {
          const path = artifactPath(run, name);
          if (!path || !existsSync(path)) continue;
          let text; try { text = servedText(run, path); } catch { continue; }
          const lines = text.split("\n");
          for (let i = 0; i < lines.length; i++) {
            const score = scoreLine(lines[i].toLowerCase(), tokens, mode, rawLower);
            if (score > 0) hits.push({ ...idy(r), artifact: name, line: i + 1, score, snippet: lines[i].trim().slice(0, 240) });
          }
        }
      }
    }
    hits.sort((a, b) => b.score - a.score || String(a.runId).localeCompare(String(b.runId)));
    return { query, mode, scope, runsScanned: runs.length, hits: hits.slice(0, limit), truncated: hits.length > limit };
  },
  async what_if_plan({ runId, stage, axis, instructions, model, kind }) {
    const run = mustRun(runId);
    const { whatIfPlan } = await import("./lib/whatif.mjs");
    // `kind` DEFAULTS TO "stage", so every existing caller is unchanged. A memo is the other kind
    //: a bounded re-read of a DELIVERED run's archived evidence under a stated
    // assumption, which re-runs no stage and therefore cannot carry one.
    const asked = kind === "memo" ? "memo" : "stage";
    // A STAGE PLAN WITH NO STAGE IS A REFUSAL, NOT A THROW. `stage` cannot be schema-required any more:
    // it is required for one kind and meaningless for the other, and JSON Schema's `required` cannot say
    // that. So the check moves here, and it answers in the shape the caller can read — the alternative
    // was whatIfPlan throwing `unknown stage "undefined"`, which names the symptom and not the fix.
    if (asked === "stage" && !stage) {
      return { runnable: false, reason: "what_if_plan needs a `stage` to re-run. For a supplementary memo over "
        + "a delivered report's archived evidence — no searching, no spend — pass `kind: \"memo\"` and put the "
        + "assumption in `instructions` instead." };
    }
    return whatIfPlan({ run, stage, axis, instructions, model, kind: asked });
  },
  // TWO PATHS, AND WHICH ONE RUNS IS A FACT ABOUT THE PRINCIPAL.
  //
  // ops/stdio EXECUTES: whatIfRun shells the engine, which is why what-if has always been local-only.
  // A client ACCOUNT ENQUEUES: it never reaches whatIfRun, so the remote surfaces' "NEVER shells"
  // property (http-server.mjs's header) stays a fact about what the code can do rather than a habit.
  // The branch is on scope.kind rather than on a flag, because that is the thing that differs.
  async what_if_run({ confirmationToken, runId }, extra = {}) {
    const scope = extra.scope ?? {};
    if (scope.kind === "account") {
      const { whatIfEnqueue } = await import("./lib/whatif.mjs");
      return whatIfEnqueue({ run: mustRun(runId), confirmationToken, requestedBy: scope.sub ?? null,
        account: Array.isArray(scope.accounts) ? scope.accounts.join(",") : null });
    }
    const { whatIfRun } = await import("./lib/whatif.mjs");
    return whatIfRun({ confirmationToken });
  },
  // The result of a queued what-if, addressed by the RUN it belongs to — so the dispatch chokepoint's
  // account gate covers this read with no second gate of its own. Omit experimentId to list this run's.
  async what_if_result({ runId, experimentId }) {
    const run = mustRun(runId);
    const { readWhatIf, listWhatIf } = await import("../driver/whatif-queue.mjs");
    if (!experimentId) return { runId, experiments: listWhatIf(run.runDir) };
    return { runId, ...readWhatIf(run.runDir, experimentId) };
  },
  // ---- OPS write-face (ops token / stdio only; gated in scope.authorize). Lazy-imported so the read-only
  //      HTTP path never loads the enqueue/queue machinery. The dispatch threads { scope } as a second
  //      param: start_run stamps the verified principal (`sub`) into the job for attribution,
  //      and stop_run's QUEUE-id form account-gates against the queued manifest (the runId form is
  //      already gated at the chokepoint; without this an accounts-scoped token could dequeue any
  //      customer's pending job).
  async start_run(args, extra) { const { startRun } = await import("./lib/ops.mjs"); return startRun(args, extra); },
  async order_status(args, extra) { const { orderStatus } = await import("./lib/ops.mjs"); return orderStatus(args, extra); },
  async stop_run(args, extra) { const { stopRun } = await import("./lib/ops.mjs"); return stopRun(args, extra); },
  async feed_context(args) { const { feedContext } = await import("./lib/ops.mjs"); return feedContext(args); },
  async claim_delivery(args, extra) { const { claimDelivery } = await import("./lib/ops.mjs"); return claimDelivery(args, extra); },
  async mark_sent(args, extra) { const { markSent } = await import("./lib/ops.mjs"); return markSent(args, extra); },
  async list_outbox_events() { const { listOutboxEvents } = await import("./lib/ops.mjs"); return listOutboxEvents(); },
  async get_delivery_packet(args) { const { getDeliveryPacket } = await import("./lib/ops.mjs"); return getDeliveryPacket(args); },
  // ack_event is addressed by FILENAME, not runId, so the `authedArgs.runId != null` account gate in
  // attachHandlers below never fires for it. It must carry { scope } into ops.mjs and gate itself there
  // (fix-list A3) — the same reason stop_run's queue-id form takes `extra`.
  async ack_event(args, extra) { const { ackEvent } = await import("./lib/ops.mjs"); return ackEvent(args, extra); },
  // THE WATCH TOOLS (lib/watch.mjs): a person's watches on a filing's status, as the portal's watch list keeps them.
  async watch_find(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_find", args, extra); },
  async watch_start(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_start", args, extra); },
  async watch_list(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_list", args, extra); },
  async watch_get(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_get", args, extra); },
  async watch_mark_read(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_mark_read", args, extra); },
  async watch_stop(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_stop", args, extra); },
  async watch_resume(args, extra) { const { watchTool } = await import("./lib/watch.mjs"); return watchTool("watch_resume", args, extra); },
  // THE WAITING LIST (lib/access-requests.mjs): requests for access, answered by the people who admit newcomers.
  async list_access_requests(args, extra) { const { accessTool } = await import("./lib/access-requests.mjs"); return accessTool("list_access_requests", args, extra); },
  async answer_access_request(args, extra) { const { accessTool } = await import("./lib/access-requests.mjs"); return accessTool("answer_access_request", args, extra); },
  async enrol_access_request(args, extra) { const { accessTool } = await import("./lib/access-requests.mjs"); return accessTool("enrol_access_request", args, extra); },
  async claim_access_notice(args, extra) { const { accessTool } = await import("./lib/access-requests.mjs"); return accessTool("claim_access_notice", args, extra); },
  async mark_access_notice(args, extra) { const { accessTool } = await import("./lib/access-requests.mjs"); return accessTool("mark_access_notice", args, extra); },
  async trial_daily_summary(args, extra) { const { accessTool } = await import("./lib/access-requests.mjs"); return accessTool("trial_daily_summary", args, extra); },
};

// ---- tool schemas ------------------------------------------------------------------------------

const runIdProp = { runId: { type: "string", description: "The run's full runId (slug-date-codename) OR just its codename." } };
const WATCH_ACTIVITY = "For a status change, omit activityDeliveryId to send only the status and leave activity saved. "
  + "Only a receiver sending the entire matching section in that email may add activity.deliveryId as activityDeliveryId to claim_delivery. "
  + "Require the claim to echo that ID and the second read to include the unchanged section. "
  + "Leave watch-activity pending unless explicitly configured for activity. Never claim, send, mark or acknowledge an activity notice without its own valid title. "
  + "For standalone watch-activity pass its deliveryId as both deliveryId and activityDeliveryId. Require the exact echo and the unchanged second read. "
  + "Copy the supplied lines, coverage and displayLinks in order. Never compose an entry or infer a date.";
const WATCH_LINKS = "Copy each displayLinks item in order on its own line, label then one space then href. Use Open watch and Office record exactly as supplied. Send each link once. For older packets use supplied labels verbatim or plain URLs. openWatch and officeRecord are field names, never labels.";

const TOOL_DEFS = [
  // NO RECOMMENDATION. This description used to promise one ("each conflict in 1–2 plain sentences, the
  // recommendation"), which is the contract the brief was honouring when it emitted a `**Recommendation:**`
  // line. The deliverable carries prioritized facts and never advice — the
  // recipient is a lawyer who layers advice on top, and a tool description promising advice is how it
  // comes back. The brief names WHICH PRODUCT the run was instead, resolved from the registry.
  { name: "brief", description: "START HERE for any 'what do you have on X / what did the search find' question — ONE plain-language briefing of a run, in the client-voiced wording (which search product this run was, overall risk in plain words, each conflict in 1–2 plain sentences, any conditions on the result). Facts, never advice. No internal stage names, no risk-formula codes, no model names. Reach for the audit tools (get_run, trace, decision_timeline, get_telemetry) only when the user asks HOW the system reached a conclusion.", inputSchema: { type: "object", properties: { ...runIdProp }, required: ["runId"] } },
  { name: "list_runs", description: "List the searches this session can see (in progress and finished), newest first. A session may hold more than one client, so the list is NOT one client's: every row names the client it was run for, and the project where there is one. TO FIND ONE CLIENT'S SEARCHES, pass `mark` with the client's name — the same name-shaped filter reads the client and the project as well as the mark. TO FIND A SEARCH BY THE NAME IT CLEARED, pass `mark` — the stored identifier is a longer prefixed slug a client has never seen, so a bare mark name will not match `slug`. If a filtered call comes back empty, list unfiltered and read down the mark names before telling anyone there is nothing there. States: 'postponed' = paused on a provider cap and resuming by itself (resetsAt); 'recovering' = backing off and retrying (recoveryResumesAt); 'parked-for-human' = interrupted mid-search, resumes on the next activation. sendPending:true is the authoritative list of finished searches still owed their delivery notification. Follow up with brief for a plain-language summary of one search.", inputSchema: { type: "object", properties: { agent: { type: "string" }, state: { type: "string", enum: [...RUN_STATES] }, mark: { type: "string", description: "Find a search by NAME: the mark it cleared, the client it was run for, the project it was run under, or the identifier — case-insensitively, on part of the word. This is the parameter a name-shaped question wants, whichever of those names the asker holds." }, slug: { type: "string", description: "EXACT identifier match, for a caller that already holds one. A mark name is not a slug — use `mark`." }, sendPending: { type: "boolean", description: "true = only searches still owed a delivery notification; false = only already-settled ones." }, limit: { type: "number" } } } },
  { name: "list_profiles", description: "List the customer ACCOUNTS the firm runs clearotron clearances for (key + name + industry + their PROJECTS) — the roster the intake step resolves a job's profileKey (and optional projectKey) against. profileKey selects that customer's marketplaces, default classes/jurisdictions, report format and risk posture; a project (spec 62) is an engagement UNDER a customer that overlays its own marketplaces/classes/sector/posture. Resolve by JUDGMENT (explicit name, misspelling, or implicit reference); OMIT profileKey for a new/unknown customer (uses the neutral generic profile — a customer who does not exist here yet never blocks a search; tell the requester it is running under the neutral profile, and that their own company can be set up in the portal if they want its framework, territories and marketplaces applied instead); set projectKey only when the request names a specific project in that customer's projects[], else OMIT it (runs on the customer profile); never pick a profile from the sender's email domain. Read-only.", inputSchema: { type: "object", properties: {} } },
  { name: "get_run", description: "What actually happened during this search: which steps ran, in what order, what each produced, whether anything was retried, and where it stands now. Use it when the user asks how the search was carried out; for what it found, call brief instead.", inputSchema: { type: "object", properties: { ...runIdProp }, required: ["runId"] } },
  { name: "read_artifact", description: "Read a run artifact's raw text (or one '# Section', or its front-matter). For briefing a person, the report is the plain-language layer; the rest are internal working documents. Names: report, audit, narrative, registerFindings, commonLaw, placement, matterContext, variantManifest, skepticFlags, seniorEyeReview, caseLaw, clientSummary (internal cover-note source; ops only), a register axis (e.g. primary-sweep), status.json, run.jsonl.", inputSchema: { type: "object", properties: { ...runIdProp, name: { type: "string" }, section: { type: "string", description: "Return only this '# Section'." }, frontMatterOnly: { type: "boolean" } }, required: ["runId", "name"] } },
  { name: "list_evidence", description: "The records this search considered — every register and common-law entry, including ones the report does not name individually. Each carries the mark, owner and country, the classes, the register status, the source link, whether the provider record was actually retrieved (`retrieved`), and `superseded: true` if a later pass withdrew it. Use this to answer 'what exactly did you find, and who owns it?'. Filter with layer: register | common-law.", inputSchema: { type: "object", properties: { ...runIdProp, layer: { type: "string", enum: ["register", "common-law"] } }, required: ["runId"] } },
  { name: "list_searches", description: "What the search looked for and where — the searches that came back empty as well as the ones that surfaced something. Each row carries the term, the match shapes tried (exact, fuzzy, phonetic, transliteration…), the classes and jurisdictions, the register office where one was named, and the outcome (no-hit | found | out-of-scope | screened-out | excluded-own-rights | negligible). This is the defensibility record: proof of where the search looked and found nothing. Filter by outcome.", inputSchema: { type: "object", properties: { ...runIdProp, outcome: { type: "string", enum: ["no-hit", "found", "out-of-scope", "screened-out", "excluded-own-rights", "negligible", "recorded"] } }, required: ["runId"] } },
  { name: "get_search_coverage", description: "What the search covered and what is still open, in the report's own words — each area with its state (Searched — clean / Partially covered / Open item / Not searched). An area that is not clean is NOT cleared: read it as open. Reach for this whenever a result looks clean and the user is about to rely on it.", inputSchema: { type: "object", properties: { ...runIdProp }, required: ["runId"] } },
  { name: "list_findings", description: "Structured findings from the deterministic audit. kind: findings (default) | negatives | audit (audit-trail). Filter by sourceLayer (Register/Common-law). Pass group (on-field/off-field/out-of-scope) to get the curated report cards instead — the cards' one-liners are already plain-language.", inputSchema: { type: "object", properties: { ...runIdProp, kind: { type: "string", enum: ["findings", "negatives", "audit"] }, sourceLayer: { type: "string" }, group: { type: "string", enum: ["on-field", "off-field", "out-of-scope"] } }, required: ["runId"] } },
  { name: "get_finding", description: "One finding/negative/audit-trail record by id (F#, NR#, AT#). When a cited register record has saved goods or services, `goodsAsRegistered` gives the register’s wording in its original language, with the provider’s English translation where available.", inputSchema: { type: "object", properties: { ...runIdProp, id: { type: "string" } }, required: ["runId", "id"] } },
  { name: "trace", description: "ENGINEERING/AUDIT view — HOW a conclusion was reached; use only when the user asks how/why, not for briefing findings. Walks the full logic flow from any target (a stage, an artifact name, a finding id, or 'verdict') back through the stage that emitted it (and whether a failover occurred), its inputs (with sha-at-consumption vs now), the audit-trail rationale, search terms + record URL, skeptic escalations, and the refutation verdict. Pass shallow:true for a fast skeleton (stage→input lineage + verdict only; skips the findings rebuild and the live provider-usage tally).", inputSchema: { type: "object", properties: { ...runIdProp, target: { type: "string", description: "stage | artifact | finding id (F#/NR#/AT#) | 'verdict' | a mark/owner substring" }, depth: { type: "number", description: "upstream recursion depth (default 2)" }, shallow: { type: "boolean", description: "Fast skeleton: lineage + verdict only, skipping the slow enrichments. Use when a full trace is slow or you only need the chain." } }, required: ["runId", "target"] } },
  { name: "get_telemetry", description: "ENGINEERING/AUDIT view — per-run + per-stage execution telemetry (models, tokens, wall, failovers, and which attempts failed) from run.jsonl + the per-attempt logs. The ONLY tool that reports model identity — keep model names out of answers unless explicitly asked. Pass stage (+axis) to focus.", inputSchema: { type: "object", properties: { ...runIdProp, stage: { type: "string" }, axis: { type: "string" } }, required: ["runId"] } },
  { name: "get_provider_usage", description: "ENGINEERING/AUDIT view — billed register-search provider call counts for the run, RECOMPUTED live from the ledger (more correct than the cached value) with a drift/low-confidence flag.", inputSchema: { type: "object", properties: { ...runIdProp }, required: ["runId"] } },
  { name: "get_coverage", description: "What was searched vs what's a gap: per-register-axis presence/validity, the coverage-ledger marker, negative-results count, and per-artifact validity.", inputSchema: { type: "object", properties: { ...runIdProp }, required: ["runId"] } },
  { name: "search", description: "Keyword search across one run's artifacts (single-run scope), ranked. mode 'all' (default) = every query word must appear on the line, any order (so 'MYRKUR similar mark conflict' matches a line about all four); 'any' = ≥1 word, ranked by how many; 'phrase' = the exact substring (old behaviour). Returns {artifact, line, score, snippet}. Optional kind to scope to one artifact.", inputSchema: { type: "object", properties: { ...runIdProp, query: { type: "string" }, kind: { type: "string" }, mode: { type: "string", enum: ["all", "any", "phrase"] }, limit: { type: "number" } }, required: ["runId", "query"] } },
  { name: "decision_timeline", description: "The search's decisions as a dated list: steps completed and recomputed, escalations and why, the verdict as it evolved, the screening gate, and the outcome. Answers 'how did the verdict change?' in one call; for what it found, call brief instead.", inputSchema: { type: "object", properties: { ...runIdProp }, required: ["runId"] } },
  { name: "run_changes", description: "Change-feed for monitoring a live run: the timeline events since a timestamp, plus a cursor to poll with. MCP has no push, so poll again with since=cursor. Optional kinds[] to filter event kinds (e.g. ['verdict','skeptic-escalation','failed']).", inputSchema: { type: "object", properties: { ...runIdProp, since: { type: "string", description: "Poll cursor — a stable sequence number from a prior call's `cursor` (preferred), OR an ISO timestamp for the first call. Returns only newer events; omit for the full timeline." }, kinds: { type: "array", items: { type: "string" }, description: "Optional event-kind filter." } }, required: ["runId"] } },
  { name: "diff_artifact", description: "Diff two versions of an artifact (what actually changed between them). Versions exist only when something snapshotted them — an in-place re-dispatch (_history) or a what-if experiment (_experiments); the automated escalation/correction overwrites in place, so a normal run has only 'canonical' and there's nothing to diff (reported honestly). Defaults: a=canonical, b=newest snapshot.", inputSchema: { type: "object", properties: { ...runIdProp, name: { type: "string", description: "Artifact: registerFindings, narrative, report, placement, a register axis (e.g. primary-sweep), …" }, a: { type: "string", description: "ref for THIS run: canonical | _history/<dir> | _experiments/<dir> (must be a real snapshot of this artifact; absolute/`..` paths are rejected). Default canonical." }, b: { type: "string", description: "ref (same grammar as a). Default = newest _history snapshot for this artifact." }, axis: { type: "string", description: "Required (and validated against the known axes) only if name is a bare 'register-unit'." } }, required: ["runId", "name"] } },
  { name: "search_runs", description: "Cross-run search across ALL runs (in-flight + archived) — e.g. 'has the MYRK- root shown up in prior clearances?'. scope: findings (default; the mark/owner/search-term columns — cheapest), audit, key-artifacts (report+registerFindings+commonLaw+narrative), or all-artifacts (full text, most expensive). Same ranked all|any|phrase modes as search. Capped by maxRuns.", inputSchema: { type: "object", properties: { query: { type: "string" }, mode: { type: "string", enum: ["all", "any", "phrase"] }, scope: { type: "string", enum: ["findings", "audit", "key-artifacts", "all-artifacts"] }, agent: { type: "string" }, state: { type: "string", enum: ["running", "delivered", "failed", "postponed", "recovering", "parked-for-human", "cancelled"] }, slug: { type: "string" }, maxRuns: { type: "number" }, limit: { type: "number" } }, required: ["query"] } },
  { name: "what_if_plan", description: "DRY-RUN a what-if (no spend), in one of two kinds. kind 'stage' (the default) re-runs a single stage of a LIVE run: what re-runs, the cost prior, what downstream is NOT recomputed, a completeness verdict, and a confirmationToken — pass `stage`, and express the change via instructions (e.g. 'treat ACME as expired') and/or model. kind 'memo' answers a what-if about a DELIVERED clearance report instead: a bounded re-read of that run's archived findings under a stated assumption, spending model tokens only — no searching, no register calls, and the report and its archive are never modified. A memo takes no stage; put the reader's own words in `instructions`.", inputSchema: { type: "object", properties: { ...runIdProp, kind: { type: "string", enum: ["stage", "memo"], description: "'stage' (default) re-runs one stage of a live run; 'memo' reasons over a delivered run's archived evidence." }, stage: { type: "string", description: "Required for kind 'stage'. A memo re-runs no stage and must not pass one." }, axis: { type: "string" }, instructions: { type: "string", description: "For kind 'memo' this is REQUIRED and is the assumption to apply, in the reader's own words." }, model: { type: "string" } }, required: ["runId"] } },
  { name: "what_if_run", description: "EXECUTE a planned what-if (SPENDS tokens / maybe billed calls): a stage what-if re-runs ONE stage in a sandbox (original untouched) and diffs it; a memo writes a short document beside the delivered report. Requires the confirmationToken from what_if_plan. Approval-gated — confirm cost before calling. Over the client connector this QUEUES the experiment on the server and returns an experimentId instead of a diff — pass `runId` too, and collect the result with what_if_result.", inputSchema: { type: "object", properties: { confirmationToken: { type: "string" }, ...runIdProp }, required: ["confirmationToken"] } },
  { name: "what_if_result", description: "Collect a QUEUED what-if: its state (queued | running | done | failed) and, once done, the diff against the canonical run. Pass runId and the experimentId what_if_run returned; omit experimentId to list every what-if asked of this run. The original run is never modified — the experiment lives in its own sandbox.", inputSchema: { type: "object", properties: { ...runIdProp, experimentId: { type: "string" } }, required: ["runId"] } },
  // ---- Option discovery + the free preview (NO ops token; both accountSafe, both write nothing —
  // a client connector's first two calls) ----
  { name: "describe_options", description: "START HERE before composing a search — the option space, for free. Returns the four searches this deployment can actually run — each with the geography it accepts, how many names it reads, its turnaround, whether it carries the case-law reading, whether the native-language investigation is optional or automatic, and a plain note when one is unavailable — plus the combination rules the servers enforce (territories, native-language routing, marketplaces, classes, names per search), and — for a client connector — YOUR OWN account: its key (the profileKey plan_run and start_run require), its projects, its saved searches (the recipeKey slugs) and what is left of today's allowance. Omit profileKey to be answered about your own account(s); pass it to ask about a specific one. Reserves nothing, spends nothing, starts nothing. Then: plan_run (free) with the arguments you intend, and start_run with the SAME arguments.", inputSchema: { type: "object", properties: { profileKey: { type: "string", description: "OPTIONAL: the customer ACCOUNT key to describe. Omit it to be answered about the account(s) this session holds — that is how a client connector discovers the key it must pass to plan_run/start_run." } } } },
  { name: "plan_run", description: "FREE PREVIEW — resolve what a search WOULD do and return it, spending nothing and queueing nothing. Takes the SAME arguments as start_run. Use this BEFORE start_run whenever the requester has not already confirmed the specifics: it reports the PRODUCT that resolves and WHERE it came from (their request, the account default, a saved search, or the territories themselves), the territories and marketplaces that would ACTUALLY be searched, the turnaround, and any blockers as questions to put back. Show the result to the requester; then call start_run with the SAME arguments to actually run it. Nothing here reserves or holds anything.", inputSchema: { type: "object", properties: { markName: { type: "string", description: "The mark (single-mark form). REQUIRED unless marks[] is given." }, marks: { type: "array", items: { type: "object", properties: { name: { type: "string" }, classes: { type: "array", items: { type: "number" } }, ref: { type: "string" } }, required: ["name"] } }, classes: { type: "array", items: { type: "number" } }, goods: { type: "string" }, jurisdictions: { type: "array", items: { type: "string" }, description: JURISDICTIONS_DESC }, platforms: { type: "array", items: { type: "string" } }, customer: { type: "string" }, profileKey: { type: "string", description: "The customer ACCOUNT key (see list_profiles). OMIT it for a new or unknown client and the search runs under the neutral generic profile, which is never a reason to refuse a search — offer that and the portal route (their own company, with its own framework and territories) in the same reply. On a session whose access names accounts, omitting it needs the generic profile to be one of them; when it is not, the refusal says so and names what the session does hold (see describe_options)." }, projectKey: { type: "string" }, forwarder: { type: "string", description: "Requester/reply-routing key — same as start_run, so the preview describes the job that would actually be built. Account sessions may omit it — it is stamped from your verified identity." }, forwarderEmail: { type: "string" }, ref: { type: "string" }, product: { type: "string", enum: ORDERABLE_PRODUCTS, description: PRODUCT_DESC }, urgent: { type: "boolean" }, nativeLanguage: { type: "boolean", description: "OPTIONAL, and only on a multi-country-focus-search: the native-language investigation. Send TRUE or omit the field — FALSE IS REFUSED, not honoured: the toggle only ever added, so there is nothing for false to switch off, and accepting it would let you believe you had removed a reading that runs anyway. It runs AUTOMATICALLY on a full-country-search and is not part of the other two, so asking for it there is refused rather than accepted and ignored. It routes on territory — the scope must name one it covers." }, worldwide: { type: "boolean", description: "Search EVERYWHERE, and refuse to be narrowed by the account's own default territories. This is not the same as omitting jurisdictions, which means \"whatever the account says\" — the two used to be indistinguishable on this wire, which is how a request that bought everywhere ran an account's seven countries. Never send \"Worldwide\" as a jurisdictions entry." }, recipeKey: { type: "string" }, upfrontInstructions: { type: "string" }, deadline: { type: "string" }, deliveryRoute: { type: "string", enum: ["email", "portal"], description: "OPTIONAL: how the delivered packet leaves — email (default). \"portal\" is reserved for the portal delivery lane and CLARIFIES at admission until it ships (never a silent no-op) — so the preview BLOCKS it here rather than describing a job start_run could not run." }, commercialFlexibility: { type: "string" }, priorUse: { type: "string" }, campaignShape: { type: "string", description: "Campaign-shape FACTS from the request/client — how the mark will be deployed: standalone brand vs flavour/sub-brand under a NAMED house mark; seasonal/limited vs permanent; launch scale. Verbatim facts only — the engine records them on the matter frame instead of inferring a launch shape." }, customerUnknown: { type: "boolean" } }, required: ["forwarder"] } },
  // ---- OPS write-face (requires an ops token; never exposed to a user/internal session) ----
  { name: "start_run", description: "OPS-ONLY. Enqueue a NEW clearance/search run the driver will pick up. Provide markName (or marks[] for a batch) + forwarder (and ideally classes/goods/customer/profileKey/ref). Returns the queue id + slug; the runId/codename is assigned when the runner claims it — poll list_runs (by markName) or run_changes for progress. Sending an id already filed for the same account returns that order (outcome already-filed) instead of a second one; order_status answers what became of an order by its id. Spends real money once it runs.", inputSchema: { type: "object", properties: { agent: { type: "string", description: "Which agent workspace's queue. An assistant passes its own agent id: the run's events name the queue's agent, and a courier takes only its own. Omitted, the job goes to the deployment default (CLEAROTRON_QUEUE_DIR or the default agent's queue — docs/INTAKE.md), which on a box with more than one assistant may be another one's." }, markName: { type: "string", description: "The mark (single-mark form). Required unless marks[] is provided." }, marks: { type: "array", items: { type: "object", properties: { name: { type: "string" }, classes: { type: "array", items: { type: "number" } }, ref: { type: "string" } }, required: ["name"] }, description: "Batch form: EVERY name of the batch in ONE job. Only a knockout-search reads more than one name at a time; a clearance reads one, and more is refused rather than truncated." }, classes: { type: "array", items: { type: "number" }, description: "Nice classes — whole numbers 1–45 (1–34 goods, 35–45 services). classes OR goods; either suffices." }, goods: { type: "string" }, jurisdictions: { type: "array", items: { type: "string" }, description: JURISDICTIONS_DESC }, platforms: { type: "array", items: { type: "string" }, description: "OPTIONAL per-run SCOPE: extra marketplaces to sweep, as bare store domains e.g. [\"gnc.com\"]. ADDED to the account's own marketplaces — additive only, never a replacement (a client's platform list is a mandate). Max 10; \"web\" is implicit and must not be listed." }, customer: { type: "string" }, profileKey: { type: "string", description: "The customer ACCOUNT key (see list_profiles) whose profile rates this run; omit for the neutral generic profile — that is how a clearance for a NEW client runs, and a client with no account yet is never a reason to refuse one. Offer it alongside the portal route (their own company, with its own framework, territories and marketplaces) so the requester chooses. On a session whose access names accounts, omitting it needs the generic profile to be one of them; when it is not, the refusal says so and names what the session does hold (see describe_options)." }, forwarder: { type: "string", description: "Requester/reply-routing key — rides the delivery packet so the integrator knows who gets the report (docs/DELIVERY.md). Account sessions may omit it — it is stamped from your verified identity." }, forwarderEmail: { type: "string" }, ref: { type: "string" }, provider: { type: "string" }, brief: { type: "string" }, upfrontInstructions: { type: "string" }, projectKey: { type: "string", description: "OPTIONAL (spec 62): the PROJECT/engagement key UNDER profileKey (see that customer's projects[] in list_profiles) whose overlay rates this run; omit to run on the customer profile. An unknown key clarifies at intake." }, product: { type: "string", enum: ORDERABLE_PRODUCTS, description: PRODUCT_DESC }, urgent: { type: "boolean" }, nativeLanguage: { type: "boolean", description: "OPTIONAL, and only on a multi-country-focus-search: the native-language investigation. Send TRUE or omit the field — FALSE IS REFUSED, not honoured: the toggle only ever added, so there is nothing for false to switch off, and accepting it would let you believe you had removed a reading that runs anyway. It runs AUTOMATICALLY on a full-country-search and is not part of the other two, so asking for it there is refused rather than accepted and ignored. It routes on territory — the scope must name one it covers." }, worldwide: { type: "boolean", description: "Search EVERYWHERE, and refuse to be narrowed by the account's own default territories. This is not the same as omitting jurisdictions, which means \"whatever the account says\" — the two used to be indistinguishable on this wire, which is how a request that bought everywhere ran an account's seven countries. Never send \"Worldwide\" as a jurisdictions entry." }, recipeKey: { type: "string", description: "OPTIONAL alternative selector: a saved search (recipe) slug for this customer. Mutually exclusive with product — a saved search already carries one." }, deliveryRoute: { type: "string", enum: ["email", "portal"], description: "OPTIONAL: how the delivered packet leaves — email (default). \"portal\" is reserved for the portal delivery lane and CLARIFIES at admission until it ships (never a silent no-op)." }, parentRunId: { type: "string", description: "OPTIONAL escalation lineage: the runId this run escalates from (e.g. a knockout HIGH mark → this clearotron)." }, deliverableSpec: { type: "string" }, commercialFlexibility: { type: "string" }, priorUse: { type: "string" }, campaignShape: { type: "string", description: "Campaign-shape FACTS from the request/client — how the mark will be deployed: standalone brand vs flavour/sub-brand under a NAMED house mark; seasonal/limited vs permanent; launch scale. Verbatim facts only — the engine records them on the matter frame instead of inferring a launch shape." }, deadline: { type: "string", description: "ISO-8601 — drives the deadline envelope." }, customerUnknown: { type: "boolean" }, dupOverride: { type: "boolean", description: "Requester-confirmed force-run past matter dedup." }, clientPrincipal: { type: "boolean", description: "Set by the client portal only: this run was started by a CLIENT and consumes that account's runCaps.dailyRuns allowance. Omit for staff, agent and email-door runs — absence means uncapped, and setting it can only restrict the run that carries it." }, rawRequest: { type: "string" }, forwarderDomain: { type: "string" }, msgId: { type: "string" }, conversationId: { type: "string" }, id: { type: "string" } }, required: ["forwarder"] } },
  { name: "order_status", description: "What became of an order start_run accepted. Pass id: the id start_run returned, or the one you sent with it. found:true gives its state: waiting (accepted and waiting for a worker), checking (taken by a worker; its checks before starting are under way), running (passed its checks; its run has started), resumable (parked, and will resume by itself), refused (refused before a run started), failed (its run stopped before delivering), delivered (its run finished) or cancelled (stopped on request); runId names its run once it has one. reasonKind describes a refusal before the order started: run-cap, details, policy, setup, duplicate or other. Older refusals can report other. found:false gives basis: not-found, invalid-reference, ambiguous (more than one order answers to that id: pass the full id start_run returned and, if more than one still answers, the agent it was filed under) or could-not-look (a queue could not be read: this is not an answer). Reads only; spends nothing.", inputSchema: { type: "object", properties: { agent: { type: "string", description: "The agent workspace whose queue the order went to, as given to start_run. Given, only that queue is read. Omitted, the deployment default and every known queue are read." }, id: { type: "string", description: "The order's id: the one start_run returned, or the one you sent with it." } }, required: ["id"] } },
  { name: "stop_run", description: "OPS-ONLY. Cancel a run. Pass id to remove a not-yet-claimed queued job (a real cancel, no spend). Pass runId to file a cancel request on a started run. By default the cancel is COOPERATIVE — the sentinel is written and a turn already in flight is allowed to finish, which has no deadline: a reasoning turn can run for tens of minutes. Add immediate:true to also end that turn: it is sent a stop, anything of it still running a few seconds later is killed, and the answer says the turn ended only once it has seen it end. If it could not be ended, the run ends at its next step boundary, and the answer says that instead.", inputSchema: { type: "object", properties: { agent: { type: "string" }, id: { type: "string", description: "A queued job id (from start_run) — dequeues before the runner claims it." }, runId: { type: "string", description: "A started run's runId — files a cancel sentinel." }, immediate: { type: "boolean", description: "Stop NOW instead of at the next step boundary. The cancel sentinel is written FIRST and then the run's own recorded engine turn is stopped, in that order — the sentinel is what makes the record clean, so the terminal names the stage, the actor and the request time instead of leaving a run that reads as still running. The turn is sent SIGTERM (to its whole process group when it leads one, as both engines spawn it, so the tools it started are reached too), watched, and sent SIGKILL if anything of it is still running when the grace runs out; the answer waits for that, which takes seconds. A turn that is stopped loses its step's work; everything already recorded is kept. Sending the stop is not the same as the turn ending, and the answer claims the second only when it has seen it (immediate.ended). Falls back to the boundary stop, and SAYS SO in the answer, when there is no live turn to signal — a run between steps, or one whose turn has already exited — or when the turn was still there after the SIGKILL. The answer states which of the two actually happened."}, onBehalfOf: { type: "string", description: "The identifier of a human this caller has itself verified. RECORDED BESIDE the token's own principal, never instead of it — a stop by the portal for alice@x is written `portal:alice@x`, so an asserted name is never mistaken for a proved one. Bare identifiers only; anything else is dropped." } } } },
  { name: "server_info", description: "The AGPL §13 source offer: this server's name, version, licence, source repository and the COMMIT IT IS RUNNING. Callable by every session kind — the offer is owed to whoever interacts with the service. Reads no run and no account data.", inputSchema: { type: "object", properties: {} } },
  { name: "list_outbox_events", description: "List pending outbox events (docs/DELIVERY.md). Settle delivered and run-failed events with mark_sent. Watch messages and tests require claim_delivery before sending and mark_sent afterwards. Call list_outbox_events again after each winning claim, immediately before sending. Use only the unchanged packet from that second read. Copy title exactly as the subject and first body line. " + WATCH_LINKS + " " + WATCH_ACTIVITY + " Leave operator alerts pending. Use ack_event for the remaining kinds.", inputSchema: { type: "object", properties: {} } },
  { name: "get_delivery_packet", description: "Returns the delivery message, the failure notice, or both, with the subject, recipient routing, email and messaging text, and whether sending is pending or complete. Requires delivery access.", inputSchema: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] } },
  { name: "ack_event", description: "OPS-ONLY. Consume ONE routed outbox event by its file name (from list_outbox_events). Idempotent (ok+alreadyGone). Delivered and run-failed events are settled by mark_sent instead. Watch messages and tests require claim_delivery before sending and mark_sent afterwards.", inputSchema: { type: "object", properties: { file: { type: "string" } }, required: ["file"] } },
  { name: "claim_delivery", description: "OPS-ONLY. Claim one Watch notice or test. If claimed=true, your next call MUST be list_outbox_events again, immediately before email. Require one unchanged packet with the same deliveryId, company, recipient, wording and links. Send once before expiresAt using only that second read. Use the field `to` for a test and `recipient.email` for a notice. Copy title exactly as the subject and first body line. Only for a status change, interruption or recovery, leave the subject blank if title is absent. " + WATCH_LINKS + " " + WATCH_ACTIVITY + " Add no punctuation or words. Keep claimToken private and pass it with the same courier to mark_sent. If the claim or second read fails, is unclear or expires, send nothing.", inputSchema: { type: "object", properties: { deliveryId: { type: "string" }, activityDeliveryId: { type: "string", pattern: "^[0-9a-f]{24}$", description: "For standalone watch-activity, repeat its deliveryId here. Optional activity.deliveryId from a status change. Include only when sending the whole activity section with that status. Omit for status alone." }, courier: { type: "string", minLength: 1, maxLength: 100 } }, required: ["deliveryId", "courier"] } },
  { name: "mark_sent", description: "OPS-ONLY. Integrator write-back after sending a delivered run's packet (docs/DELIVERY.md step 3): writes the .sent idempotency guard, clears status.sendPending, removes the outbox marker. Idempotent — an already-sent run returns ok+alreadySent. SETTLING REQUIRES EVIDENCE: pass messageId or attestation, or the call refuses. For a run, never call this for a send that was blocked or failed — leave the marker so the send stays owed. A WATCH NOTICE (kind watch-status-changed, watch-activity, watch-checks-interrupted or watch-checks-resumed) or an administrator's watch-delivery-test requires claim_delivery before sending. For a status with activity, confirm only the top-level deliveryId. Its claim determines whether the activity is included. Pass its deliveryId, courier and private claimToken instead of a runId, with outcome sent, failed or uncertain and via naming the channel: sent needs messageId or attestation; failed keeps the packet for the next wake; uncertain removes it so it is never sent twice blindly.", inputSchema: { type: "object", properties: { runId: { type: "string" }, deliveryId: { type: "string", description: "A watch notice's id, exactly as its packet carries it. Pass this instead of runId." }, courier: { type: "string", description: "For Watch, the name used in claim_delivery." }, claimToken: { type: "string", description: "For Watch, the private receipt from the successful claim." }, outcome: { type: "string", enum: ["sent", "failed", "uncertain"], description: "Watch notices only: what happened to the send. Default sent." }, via: { type: "string", description: "Watch notices only: the channel the notice went through, such as email or whatsapp." }, messageId: { type: "string", description: "The sent email's messageId — the send receipt." }, attestation: { type: "string", description: "Out-of-band evidence when there is no messageId: an explicit statement of how the packet actually reached the reader (channel + when), recorded VERBATIM in .sent." } } } },
  { name: "watch_find", description: "Find a US or EU trademark filing by office and application number, to confirm before watching. Reads the office's own record and saves nothing. Needs the right to order clearances in the company.", inputSchema: { type: "object", properties: { office: { type: "string", enum: ["US", "EU"] }, number: { type: "string", description: "The application number as the office shows it." }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." } }, required: ["office", "number", "account"] } },
  { name: "watch_start", description: "Start watching the filing watch_find returned, after the person confirmed it. Pass its read back unchanged as evidence: the office is read again, and if its answer changed nothing is saved and the new answer comes back to confirm. A filing already watched returns the existing watch; a stopped one must be resumed.", inputSchema: { type: "object", properties: { office: { type: "string", enum: ["US", "EU"] }, number: { type: "string" }, evidence: { type: "object", description: "The read watch_find returned, unchanged." }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." }, agent: { type: "string", description: "Operations connector only: the assistant that delivers this person's notices." } }, required: ["office", "number", "evidence", "account"] } },
  { name: "watch_list", description: "The person's watched filings in one company, with counts of active, unread, interrupted and stopped. filter: all (active), unread, interrupted or stopped.", inputSchema: { type: "object", properties: { filter: { type: "string", enum: ["all", "unread", "interrupted", "stopped"] }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." } }, required: ["account"] } },
  { name: "watch_get", description: "One of the person's watches in full: the status as the office recorded it, the previous status, the office date where known, the last successful check, whether checks are interrupted, the history with each notice's send result, and the office record. Reading it marks nothing read.", inputSchema: { type: "object", properties: { watchId: { type: "string" }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." } }, required: ["watchId", "account"] } },
  { name: "watch_mark_read", description: "Mark one change read, for this person only. A later change stays unread; checks and delivery are unaffected.", inputSchema: { type: "object", properties: { watchId: { type: "string" }, seq: { type: "number", description: "The change, by its seq in watch_get's history." }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." } }, required: ["watchId", "seq", "account"] } },
  { name: "watch_stop", description: "Stop the person's own watch. Their history stays; other people's watches on the filing are unaffected.", inputSchema: { type: "object", properties: { watchId: { type: "string" }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." } }, required: ["watchId", "account"] } },
  { name: "watch_resume", description: "Resume the person's stopped watch. A status that moved while it was stopped is reported once as a change.", inputSchema: { type: "object", properties: { watchId: { type: "string" }, account: { type: "string", description: "The company, as a profile key; \"generic\" with tenant for an organisation's Generic." }, tenant: { type: "string" }, person: { type: "string", description: "Operations connector only: the sign-in address of the person this call acts for. They need access to the company themselves." } }, required: ["watchId", "account"] } },
  { name: "list_access_requests", description: "OPS-ONLY. The waiting list of people asking for access, oldest first. state: waiting (the default), answered or all. Each request carries owedToYou: the notices this key may claim on it now. Reads; changes nothing.", inputSchema: { type: "object", properties: { state: { type: "string", enum: ["waiting", "answered", "all"] } } } },
  { name: "answer_access_request", description: "OPS-ONLY. Answer one request yes or no, for the person this key belongs to. The first answer settles it; a later answer from anyone changes nothing and returns the first in alreadyAnswered. On yes, the person is enrolled in the same call (their organisation, company, trial plan, free registers, access and sign-in), and the answer's enrolment says how far that got; enrol_access_request finishes one that stopped part-way. On no, nothing is sent to the requester.", inputSchema: { type: "object", properties: { requestId: { type: "string" }, decision: { type: "string", enum: ["yes", "no"] } }, required: ["requestId", "decision"] } },
  { name: "enrol_access_request", description: "OPS-ONLY. Finish enrolling the person a request answered yes names, when the answer's enrolment did not reach done: it resumes from the first step not done and never makes a second organisation. A yes enrols by itself; this is only for an enrolment that stopped part-way, such as when the sign-in door could not be reached. Returns the enrolment's state (done, enrolling with lastError, or stopped with the reason staff must settle).", inputSchema: { type: "object", properties: { requestId: { type: "string" } }, required: ["requestId"] } },
  { name: "claim_access_notice", description: "OPS-ONLY. Claim one notice before sending it, so it is sent once. notice: request (a new request, once to each key), answered (who answered, once to each key that did not), welcome (to the requester, once in all, after enrolment) or summary (one day's summary, with day in place of requestId). If claimed is true, send from the request it returns, then call mark_access_notice. If claimed is false, send nothing.", inputSchema: { type: "object", properties: { requestId: { type: "string" }, notice: { type: "string", enum: ["request", "answered", "welcome", "summary"] }, day: { type: "string", description: "For notice summary: the calendar day, YYYY-MM-DD, Europe/Zurich." } }, required: ["notice"] } },
  { name: "mark_access_notice", description: "OPS-ONLY. Say what happened to a notice this key claimed. outcome sent or uncertain closes it for good; failed gives the claim back for the next attempt. via names the channel, such as email or whatsapp.", inputSchema: { type: "object", properties: { requestId: { type: "string" }, notice: { type: "string", enum: ["request", "answered", "welcome", "summary"] }, day: { type: "string" }, outcome: { type: "string", enum: ["sent", "failed", "uncertain"] }, via: { type: "string" } }, required: ["notice", "outcome", "via"] } },
  { name: "trial_daily_summary", description: "OPS-ONLY. One calendar day's figures for the waiting list, in Europe/Zurich time: requests received, answers given and requests still waiting; and for the organisations the list enrolled, their searches per organisation and per person, the failed ones, and those that added their own register key. empty is true on a day with nothing to report. Reads; changes nothing.", inputSchema: { type: "object", properties: { day: { type: "string", description: "YYYY-MM-DD; today when omitted." } } } },
  { name: "feed_context", description: "OPS-ONLY. Late-bind context onto a run: the applicant + exclusions (written as customer-bind.json, the pipeline's pre-start applicant bind). Use to resolve a customer-unknown run.", inputSchema: { type: "object", properties: { runId: { type: "string" }, customer: { type: "string" }, exclusions: { type: "array", items: { type: "string" } } }, required: ["runId"] } },
];

// ---- handler wiring (shared by the stdio + HTTP entrypoints) ------------------------------------

// Resources: raw artifact bytes, addressable as trademark://run/<runId>/<artifact>. ListResources is bounded
// to the latest few runs' key artifacts; ReadResource resolves any run/artifact. All read-only.
// / AGPL §13 — the source offer's resource URI, named once so the lister and the reader cannot
// drift apart. Not under trademark://run/ because it is about the SERVER, not about any run.
export const ABOUT_URI = "trademark://about";

const KEY_ARTIFACTS = ["report", "audit", "narrative", "registerFindings", "commonLaw", "matterContext", "status.json", "run.jsonl"];

// Attach the MCP request handlers to a Server. toolDefs/toolImpls let the HTTP entrypoint pass a restricted
// (read-only) surface while the stdio entrypoint gets the full set; resources are always read-only.
// A user token is pinned to ONE run; resolve both ids to runDirs so a codename and a full runId for the
// SAME run are treated as equal (and anything else is refused). Returns true if reqId resolves to scopeRunId.
function sameRun(reqId, scopeRunId) {
  if (!scopeRunId) return false;
  if (String(reqId) === String(scopeRunId)) return true;
  const a = resolveRun(String(reqId)), b = resolveRun(String(scopeRunId));
  return !!(a && b && a.runDir === b.runDir);
}

// ---- named prompts: the one-click questions a client actually asks --------------
//
// MCP prompts are surfaced by the client as named actions, so this is the connector's front door for a
// user who has not yet typed anything. Each one is written the way the owner asks the question, and its
// text steers the ANSWER — the layers to read before answering, and the register to answer in — because
// the failure these exist to prevent is an articulate answer that is wrong about the product.
//
// SCOPE-GATED like the packs. A report-link principal holds one finished search and four tools; offering
// it "Compare the search options" would advertise a thing its own briefing calls out of scope. The gate
// is guidance-shaped, not authority: a prompt cannot reach a tool the principal may not call, and
// authorize() is untouched by anything here.
const PROMPTS = [
  {
    name: "explain-my-report",
    title: "Explain my report",
    description: "A plain-language walk through what this search concluded and what it means for the filing decision.",
    audiences: ["user", "account"],
    text: "Walk me through this clearance report. Lead with the conclusion and the conditions attached to it, then the conflicts that drive it, most material first. Use the report's own verdict language and its own qualifications — do not soften or sharpen them. Write for a lawyer: short sentences, ordinary nouns, no internal names of documents, steps or systems.",
  },
  {
    name: "walk-me-through-the-risks",
    title: "Walk me through the risks",
    description: "The conflicts in order of how much they actually threaten the filing, with the evidence behind each.",
    audiences: ["user", "account"],
    text: "Take me through the risks in this search, most material first. For each: who holds the right, where, over what goods or services, how close it is to my mark, and what it would take to get past it. Keep the report's ranking — an on-field conflict outranks a watchlist note, and do not promote one into the other. Say for each whether the underlying record was actually retrieved or the citation rests on a write-up.",
  },
  {
    name: "what-wasnt-covered",
    title: "What wasn't covered",
    description: "The honest edges of this search: what it did not reach, and what came back empty rather than clean.",
    audiences: ["user", "account"],
    text: "Tell me what this search did NOT cover, and be precise about the difference between an area that was searched and came back empty and an area that was never reached. Read the coverage statement and the searches that returned nothing before you answer. A reading that ran and found nothing is a result — report it as one, and do not describe it as a gap. Then state the real gaps plainly, in one place, without burying them under the clean parts.",
  },
  {
    name: "compare-the-search-options",
    title: "Compare the search options",
    description: "What this account can order, what each search covers, and which one fits the question being asked.",
    audiences: ["account"],
    text: "What searches can I order on this account? Check what this deployment can actually run rather than reciting a menu, and put the real choices to me: what each one covers, the geography it accepts, how many names it reads, its turnaround, and whether it carries the case-law reading. Say which one fits my question and why, and tell me anything about my account that constrains the choice — the allowance left, the saved searches, the default territories. Do not start anything.",
  },
  {
    name: "draft-a-note-to-my-team",
    title: "Draft a note to my team about this result",
    description: "A short internal note stating the result, the conditions on it, and what happens next.",
    audiences: ["user", "account"],
    text: "Draft a short note I can send my team about this result. State the conclusion in the first sentence, then the conditions attached to it, then the one or two conflicts that a colleague needs to know about, then what happens next. Keep the report's qualifications intact and flag anything the search did not cover that bears on the decision. Plain professional prose, no internal system names, no headings unless the note runs past a screen.",
  },
];

/** The prompts this audience is offered. Ops and staff get none — they are not the client surface. */
export function promptsFor(kind) {
  return PROMPTS.filter((p) => p.audiences.includes(kind))
    .map(({ name, title, description }) => ({ name, title, description }));
}

/** One prompt's text, or null when this audience is not offered it. */
export function promptText(kind, name) {
  const p = PROMPTS.find((x) => x.name === name && x.audiences.includes(kind));
  return p ? p.text : null;
}

// ---- the client-facing cut of a tool description ---------------------------------
//
// THE HOLE THIS FILLS. visibleTools() filters tool NAMES per audience and nothing filtered the text
// that rides with them, so a lawyer's assistant on an account token was handed descriptions written
// for our own operators: "ENGINEERING/AUDIT view", run.jsonl, status.json, the skeptic stage — and,
// worst of the set, `start_run` opening with "OPS-ONLY" at the one principal that is entitled to call
// it, which is a description training the assistant to refuse the thing the client is paying for.
//
// This is the same class as the pack itself: pack, BRIEFING_NOTE and tool descriptions
// are three surfaces instructing one actor, and only the first two had a wall. The client cut is a
// TEXT swap only — the tool set, the schemas and every gate are untouched, exactly as instructionsFor
// widens what an assistant is told and never what it may do.
//
// The readable-artifact lists are COMPUTED from the same sets authorize() enforces, never re-typed: a
// hand-written list is how a description comes to advertise an artifact the gate refuses by name.
// get_run and decision_timeline have no entry: every session reads them through the same projection and is told so in
// the same words (design, 2026-11-27).
const CLIENT_TOOL_TEXT = {
  watch_find: () =>
    "Preview a US or EU application for the signed-in person. installation.watchingOn is the installation setting. Check yourWatchState for this filing. Show the full preview in chat before calling watch_start. Include the mark, owner, office, number, status, date, check frequency, notification destination and whether delivery is set up. Give facts only. Never add legal interpretation, opposition periods or deadline estimates. If confirmation is form, open the form without asking a question in chat. Otherwise ask the person and end this turn without calling watch_start. This lookup saves nothing.",
  watch_start: () =>
    "Show the full watch_find preview in chat first. If confirmation is form, call this to ask the person directly in the client. Otherwise call only in a later turn after the person explicitly confirms the preview. The initial request does not count. Pass that read unchanged as evidence. If the filing changed, find it again and obtain a fresh confirmation. Every watch returned here belongs to the signed-in person.",
  read_artifact: (kind) =>
    `Read one of this search's documents, or a single "# Section" of one. "report" is the report itself — the plain-language layer, and the right answer to almost every question about what the search concluded. Readable here: ${[...(kind === "user" ? USER_ARTIFACTS : ACCOUNT_ARTIFACTS)].join(", ")}${kind === "user" ? "" : ', or one register pass as "registerUnit:<axis>". "commonLaw" carries the off-register use layer AND the meaning-and-connotation reading — read it before saying a search did not look at what a name means'}. Anything else on the search is internal and refused by name.`,
  // THE DESCRIPTION WAS HALF THE DEFECT, and this tool had no client cut at all — so a lawyer's session
  // was handed the operator's line, "the searches on this account", while holding several clients. Told
  // the list is one client's, an empty result reads as "that client has nothing" rather than "this list
  // was not asked the right way". It names no client and offers no way to enumerate them: it says the
  // rows carry their own, which is true whatever this session happens to hold.
  list_runs: () =>
    "Every search this session can see, newest first, in progress and finished. Each row says which client the search was run for, and which project where there is one — so a session acting for several clients can tell them apart without asking again. To find one client's searches, pass `mark` with that client's name; the same filter also matches the mark and the project, on part of the word, case-insensitively. If a filtered call comes back empty, list unfiltered and read down the rows before telling anyone there is nothing there. Follow up with brief for a plain-language summary of one search.",
  trace: () =>
    "How a conclusion was reached. Give it a finding id, a document name or 'verdict' and it walks back through the step that produced it, the inputs that step read, the recorded rationale, the search terms and record link, any escalation, and the review that gated delivery. This is the drill-through for a conclusion being questioned — not for briefing findings. Pass shallow:true for the chain and verdict alone.",
  plan_run: () =>
    "FREE PREVIEW — what a search WOULD do, spending nothing and starting nothing. Takes the SAME arguments as start_run and reports the search that resolved and where that came from (the request, the account default, a saved search, or the territories themselves), the territories and marketplaces that would actually be searched, the turnaround, and any blockers to put back to the requester. Show the result to them, then call start_run with the SAME arguments.",
  start_run: () =>
    "Commissions a real search. It costs the client money. plan_run gives its turnaround. Provide markName (or marks[] for a batch that a knockout search reads) plus the classes or goods, the territories, and the account key. Call plan_run first and have the requester confirm. The search's own identifier is assigned when it starts — find it afterwards with list_runs by mark. Sending the same id again places nothing new: the answer is the order already filed under it (outcome already-filed), with its state. order_status answers what became of an order by its id.",
  order_status: () =>
    "What became of a search you commissioned, by its id: the id start_run returned, or the one you sent with it. found:true gives its state: waiting (accepted and waiting for a worker), checking (taken by a worker; its checks before starting are under way), running (passed its checks; its run has started), resumable (parked, and will resume by itself), refused (refused before a run started), failed (its run stopped before delivering), delivered (its run finished) or cancelled (stopped on request); runId names its run once it has one. reasonKind describes a refusal before the order started: run-cap, details, policy, setup, duplicate or other. Older refusals can report other. found:false gives basis: not-found, invalid-reference, ambiguous (more than one of your orders answers to that id: pass the full id start_run returned and, if more than one still answers, the agent it was filed under) or could-not-look (it could not be checked just now: this is not an answer). Spends nothing.",
  stop_run: () =>
    "Cancels a search that is waiting or in progress. Nothing already delivered is affected.",
  // THE CLIENT CUT OF THE TWO DESCRIPTIONS THAT NAMED WHAT THE SESSION DOES NOT HOLD (design, 2026-11-24): a report link
  // was pointed at audit tools it cannot call and offered a findings list without the group it must pass; an account was
  // invited to pass a model its gate refuses. Null keeps the operator's text for that audience.
  brief: (kind) =>
    "Start here for any question about what a search found: one plain-language briefing of the search — which product it was, the overall risk in plain words, each conflict in one or two plain sentences, and any conditions on the result. Facts, never advice."
    + (kind === "account" ? " Reach for get_run, trace and decision_timeline only when the user asks how the search reached a conclusion." : ""),
  // A report link reaches the cards only (shared/scope.mjs), and a Knockout has none, so its link is sent to the brief and the report.
  list_findings: (kind) => (kind === "user"
    ? "On a clearance report, the individual findings behind the brief, as plain-language report cards. Pass group: on-field, off-field or out-of-scope; on this connection it is required. A Knockout report has no report cards here: read its findings in brief and in the report."
    : null),
  what_if_plan: () =>
    "Free: plans a what-if and spends nothing. kind 'stage' (the default) re-runs one step of a LIVE search: pass `stage`, and put the change in `instructions`. It reports what re-runs, what downstream is not recomputed, how complete the answer is, and a confirmationToken. kind 'memo' answers a what-if about a DELIVERED clearance report: a bounded re-read of its archived findings under a stated assumption, spending model tokens only — no searching, no register calls, and the report and its archive are never modified. A memo takes no stage; put the reader's own words in `instructions`.",
  what_if_result: () =>
    "Collect a what-if: its state (queued, running, done or failed) and, once done, what it changed against the original search. Pass runId and the experimentId what_if_run returned; omit experimentId to list every what-if asked of this search. The original is never modified — the experiment runs in its own sandbox.",
};

// THE CLIENT CUT OF A SCHEMA, for the two arguments a client's session was offered and then overruled (design,
// 2026-11-24). `forwarder` was required while the account branch stamps it from the verified identity, so an assistant
// invented a value to satisfy the schema; `model` was offered on what_if_plan while the account branch refuses it by name.
// The gate is unchanged: what a client may send is still decided in shared/scope.mjs.
const CLIENT_SCHEMA_CUT = {
  // A personal connection already identifies the person. Only an operations caller can select one.
  watch_find: { withheld: ["person"] },
  watch_start: { withheld: ["person", "agent"] },
  watch_list: { withheld: ["person"] },
  watch_get: { withheld: ["person"] },
  watch_mark_read: { withheld: ["person"] },
  watch_stop: { withheld: ["person"] },
  watch_resume: { withheld: ["person"] },
  plan_run: { optional: ["forwarder"] },
  start_run: { optional: ["forwarder"] },
  what_if_plan: { withheld: ["model"] },
};
function clientSchema(name, schema) {
  const cut = CLIENT_SCHEMA_CUT[name];
  if (!cut || !schema) return schema;
  const withheld = new Set(cut.withheld ?? []);
  const optional = new Set([...(cut.optional ?? []), ...withheld]);
  const properties = Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([k]) => !withheld.has(k)));
  return { ...schema, properties, ...(schema.required ? { required: schema.required.filter((k) => !optional.has(k)) } : {}) };
}

/**
 * The tool list as THIS audience should read it. A client principal (a report link) and an account
 * principal get the client cut where one exists; ops and staff get the operator text unchanged.
 * The client cut is the description, and the schema's arguments a client session is overruled on; the
 * name and everything the gate reads pass through untouched.
 */
/** A tool's description as a demo's assistant reads it: the owner's demo words where a real install's send it to a withheld tool. */
export function inDemo(def, kind) {
  const key = `${def.name}:${kind === "user" || kind === "account" ? "client" : "ops"}`;
  return DEMO_SWAPS[key] ? { ...def, description: demoText(key, def.description) } : def;
}

export function describeForAudience(def, kind) {
  if (kind !== "user" && kind !== "account") return def;
  const text = CLIENT_TOOL_TEXT[def.name]?.(kind) ?? null;
  const inputSchema = clientSchema(def.name, def.inputSchema);
  return { ...def, ...(text ? { description: text } : {}), ...(inputSchema !== def.inputSchema ? { inputSchema } : {}) };
}

/**
 * Attach MCP tool annotations.
 *
 * No tool declared any, so a client could not tell `brief` from `start_run` and asked before every
 * call. `readOnlyHint` is DERIVED from the scope table's `write` flag (`readOnlyFor`) rather than
 * hand-maintained here: a second name for one fact desynchronises the moment one is edited, and this
 * fact already decides who may call the tool at all.
 *
 * `destructiveHint` is deliberately NOT set. The SDK's default for a non-read-only tool is the
 * cautious one, and claiming a write is non-destructive is a promise this table cannot keep.
 */
export function withAnnotations(def) {
  return { ...def, annotations: { readOnlyHint: readOnlyFor(def.name) } };
}

/** The tool's declared result for this session's audience (lib/result-shapes.mjs); a tool that declares none is listed as before. */
export function withOutputSchema(def, kind) {
  const outputSchema = outputSchemaFor(def.name, { client: CLIENT_KINDS.has(kind) });
  return outputSchema ? { ...def, outputSchema } : def;
}

/**
 * A refused call: the same text as ever, and for a write verb the refusal's own sentence in a named field as well, so a
 * caller can tell a refusal from a verb that ran without parsing the sentence.
 */
function refusal(name, text, reason) {
  const structured = structuredRefusal(name, reason);
  return { isError: true, content: [{ type: "text", text }], ...(structured ? { structuredContent: structured } : {}) };
}

export function attachHandlers(server, { scope = { kind: "ops", runId: null }, local = true } = {}) {
  const demo = demoServing();
  const allow = visibleTools({ kind: scope.kind, local, demo });
  const toolDefs = TOOL_DEFS.filter((d) => allow(d.name)).map((d) => withOutputSchema(withAnnotations(demo ? inDemo(describeForAudience(d, scope.kind), scope.kind) : describeForAudience(d, scope.kind)), scope.kind));
  server.setRequestHandler("tools/list", async () => ({ tools: toolDefs }));

  // Prompts are guidance, like the pack: offered to the two client audiences, empty for everyone else.
  server.setRequestHandler("prompts/list", async () => ({ prompts: promptsFor(scope.kind) }));
  server.setRequestHandler("prompts/get", async (req) => {
    const name = req.params?.name;
    const text = promptText(scope.kind, name);
    // An unoffered name is refused BY NAME rather than answered with an empty message — an empty prompt
    // reads to the model as "there is nothing to ask here", which is the absence-as-pass shape.
    if (!text) throw new Error(`unknown prompt "${name}"`);
    return { messages: [{ role: "user", content: { type: "text", text } }] };
  });

  server.setRequestHandler("tools/call", async (req, ctx) => {
    const { name, arguments: args = {} } = req.params;
    const fn = tools[name];
    if (!fn) return { isError: true, content: [{ type: "text", text: `unknown tool "${name}"` }] };
    // INNER GATE: authorize() throws if this scope may not call this tool / reach this run; it returns the
    // (run-pinned) args to dispatch. The single chokepoint every tool call flows through.
    let authedArgs;
    try { authedArgs = authorize(scope, name, args); }
    catch (e) { log(`authz deny ${name} [${scope.kind}]: ${e.message}`); return refusal(name, `FORBIDDEN (${name}): ${e.message}`, e.message); }
    // THE LISTING IS THE WALL. A tool this session's audience is not shown is one it cannot call: this
    // used to filter only the listing, and a hidden tool called by name ran anyway once authorize()
    // passed it. That is how an ops token reached what_if_run over HTTP, where the listing hides it and
    // the engine starts. After authorize(), so a caller it already refuses keeps the refusal it names;
    // this catches only what it lets through. Same answer as a name that does not exist, because to this
    // session it does not.
    if (!allow(name)) {
      log(`listing deny ${name} [${scope.kind}${local ? "" : ", http"}]: not offered to this session`);
      return { isError: true, content: [{ type: "text", text: `unknown tool "${name}"` }] };
    }
    // ACCOUNT GATE (GRANTS, INSTALL.md §8): a run-addressed call from an account-scoped session must
    // target a run inside the grant. Enforced BEFORE dispatch so a denied run leaks nothing — not even
    // its existence (the deny message names the account, never the run's contents).
    if (Array.isArray(scope?.accounts) && authedArgs?.runId != null) {
      try {
        const run = resolveRun(String(authedArgs.runId));
        if (run) assertAccountAccess(scope, runAccountKey(run), `run "${authedArgs.runId}"`, runOrganisation(run));
      } catch (e) {
        log(`account deny ${name} [${scope.sub ?? scope.kind}]: ${e.message}`);
        return refusal(name, `FORBIDDEN (${name}): ${e.message}`, e.message);
      }
    }
    try {
      // Run inside the call's own record of which report document it read (lib/document-reads.mjs).
      const { value, documents } = await withDocumentReads(() => fn(authedArgs, { scope, mcpReq: ctx?.mcpReq }));
      if (name === "watch_start" && scope.kind === "account" && value?.resultType === "input_required") return value;
      let result = value;
      // ACCOUNT FILTER: enumeration results narrow to the grant. Events with no resolvable run
      // (intake rejections before a run exists) stay visible only to full-grant sessions.
      if (Array.isArray(scope?.accounts)) result = filterByAccounts(scope, name, result);
      // CLIENT VIEW: a client principal gets the client cut of artifact text ( R1).
      result = presentForPrincipal(scope, name, result);
      // THE TEXT IS TODAY'S, BYTE FOR BYTE; the structured result rides beside it for a tool that declares one.
      const structured = structuredResult(name, result, { documents });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], ...(structured ? { structuredContent: structured } : {}) };
    } catch (e) {
      log(`tool ${name} error: ${e.message}`);
      return refusal(name, `ERROR (${name}): ${e.message}`, e.message);
    }
  });

  server.setRequestHandler("resources/templates/list", async () => ({
    resourceTemplates: [{ uriTemplate: "trademark://run/{runId}/{artifact}", name: "clearotron run artifact", description: "Raw text of a run artifact (report, audit, narrative, registerFindings, commonLaw, matterContext, a register axis, status.json, run.jsonl).", mimeType: "text/markdown" }],
  }));
  server.setRequestHandler("resources/list", async () => {
    // / AGPL §13 — LISTED FIRST, AND FOR EVERY SCOPE. An offer nobody can find is not an offer, and
    // the whole point of the resource form is that a client which never calls a tool still meets it.
    const resources = [{ uri: ABOUT_URI, name: "about this server", mimeType: "application/json",
      description: "Source offer (AGPL §13): name, version, licence, source repository and the commit this server is running." }];
    // A run-scoped (user) token sees ONLY its bound run's artifacts; ops/internal see the latest few runs.
    const runs = scope.kind === "user"
      ? (() => { const r = scope.runId && resolveRun(scope.runId); return r ? [r] : []; })()
      : enumerateRuns()
          .filter((r) => !Array.isArray(scope?.accounts) || accountVisible(scope, runAccountKey(r), runOrganisation(r)))
          .slice(0, 8).map((r) => ({ ...r, P: paths(r.runDir) }));
    // A user (report-link) token sees ONLY the report (one report — never a second version by another
    // name), never the internal KEY_ARTIFACTS (narrative/audit/run.jsonl/…) — the same gate authorize()
    // puts on read_artifact.
    //
    // AND THE TWO CLIENT KINDS NO LONGER AGREE (ruling 2026-08-27). They did while both read only
    // the report; the account layer now reads the audit chain and the report link still does not. This
    // is keyed on the KIND rather than on CLIENT_KINDS for exactly that reason — leaving it collapsed
    // would have made the tool surface serve an account the audit chain while this door went on sealing
    // it to the report, which is two surfaces disagreeing about one grant.
    const artifactsFor = (kind) =>
      kind === "account" ? [...ACCOUNT_ARTIFACTS, ...REGISTER_AXES.map((ax) => `registerUnit:${ax}`)]
        : CLIENT_KINDS.has(kind) ? [...USER_ARTIFACTS] : KEY_ARTIFACTS;
    for (const run of runs) {
      for (const name of artifactsFor(scope.kind)) {
        const p = artifactPath(run, name);
        if (p && existsSync(p)) resources.push({ uri: `trademark://run/${run.runId}/${name}`, name: `${run.runId} · ${name}`, mimeType: mimeFor(p) });
      }
    }
    return { resources };
  });
  server.setRequestHandler("resources/read", async (req) => {
    // / AGPL §13 — the same offer as a RESOURCE, above the run gate because it is about the server
    // and not about any run. A client token reaches it for the same reason it reaches the tool.
    if (req.params.uri === ABOUT_URI)
      return { contents: [{ uri: ABOUT_URI, mimeType: "application/json", text: JSON.stringify(productIdentity(), null, 2) }] };
    const m = /^trademark:\/\/run\/([^/]+)\/(.+)$/.exec(req.params.uri);
    if (!m) throw new Error(`bad resource uri: ${req.params.uri}`);
    const reqRunId = decodeURIComponent(m[1]);
    const reqArtifact = decodeURIComponent(m[2]);
    if (scope.kind === "user" && !sameRun(reqRunId, scope.runId)) throw new Error("forbidden: this token is scoped to a single run");
    // THE SAME GATE authorize() APPLIES TO read_artifact, kind for kind — a report link to the report, a
    // client account to the audit chain. A single CLIENT_KINDS test here would seal the account layer's
    // own artifacts behind the URI door the tool door opens.
    if (scope.kind === "account" && !accountMayReadArtifact(reqArtifact))
      throw new Error(`forbidden: artifact "${reqArtifact}" is not readable by a client account`);
    if (scope.kind === "user" && !USER_ARTIFACTS.has(reqArtifact))
      throw new Error("forbidden: a client may only read the report");
    const run = resolveRun(reqRunId);
    if (!run) throw new Error(`run not found: ${m[1]}`);
    if (Array.isArray(scope?.accounts)) assertAccountAccess(scope, runAccountKey(run), `run "${reqRunId}"`, runOrganisation(run));
    const path = artifactPath(run, reqArtifact);
    if (!path || !existsSync(path)) throw new Error(`artifact not found: ${m[2]}`);
    // CLIENT VIEW ( R1): the Resources surface is a second door to the same bytes — it applies the
    // same client cut the read_artifact tool does, so a client cannot route around the scrub via a URI.
    const text = servedText(run, path);
    return { contents: [{ uri: req.params.uri, mimeType: mimeFor(path), text: CLIENT_KINDS.has(scope.kind) ? scrubMarkdown(text) : text }] };
  });
  return server;
}

// ---- CLIENT VIEW ( R1) --------------------------------------------------------------------
// OUTPUT policy, at the same chokepoint as INPUT policy (authorize): a client principal is handed the
// CLIENT cut of any artifact text — the same one the delivered report shows — never the internal cut.
// read_artifact returned raw report.md, which carries `- [internal]` bullets, the internal band code and
// the framework profile hash; brief scrubbed its own output and read_artifact did not. Keeping the rule
// HERE (not in each tool) is why that asymmetry cannot come back: a new client-reachable read is scrubbed
// by default. Staff/ops principals are untouched — they read the internal cut, byte-identical to before.
// Exported for the unit test.
export const CLIENT_KINDS = new Set(["user", "account"]);

/** Thrown when a client-reachable tool has no declared disposition. Never reached by staff or ops. */
export class UndeclaredPresentation extends Error {
  constructor(name) {
    super(`${name} has no declared client presentation — add \`present\` to TOOL_SCOPES in shared/scope.mjs`);
    this.name = "UndeclaredPresentation";
    this.tool = name;
  }
}

export function presentForPrincipal(scope, name, result) {
  if (!CLIENT_KINDS.has(scope?.kind)) return presentForEveryone(name, result);

  // — DEFAULT DENY, and it is the SHAPE that enforces it, not a longer if-chain.
  //
  // This function used to fall through to `return result`, so a tool with no branch was handed to a
  // client UNSCRUBBED — while the header above says, in as many words, that a new client-reachable read
  // is scrubbed by default. The comment described the design and the code did the reverse.
  //
  // The disposition now lives in TOOL_SCOPES beside the tool's other policy flags, and an undeclared one
  // REFUSES. Loudly, and before any bytes move: a client seeing an empty result would believe it, which
  // is the quieter and worse of the two failures the issue weighs.
  const declared = TOOL_SCOPES[name]?.present ?? null;
  if (declared === null) throw new UndeclaredPresentation(name);

  // `project` — THE AUDIT CHAIN (ruling 2026-08-27). lib/audit-view.mjs holds the allowlist over
  // each result's structure and the prose transform; nothing about what travels is decided here.
  //
  // The four tools are accountSafe and NOT clientSafe, so a `user` (report-link) token never reaches this
  // branch — authorize() refuses it before dispatch. That is asserted rather than assumed: an unhandled
  // `project` tool falls to the refusal at the bottom of this function, exactly as an unhandled `scrub`
  // one does, so a future tool declared `project` without a branch here fails loudly instead of returning
  // its raw result to a client.
  if (declared === "project") {
    if (name === "get_run") return accountRun(result, { brandName: BRAND.name });
    if (name === "trace") return accountTrace(result);
    if (name === "decision_timeline") return accountTimeline(result, { brandName: BRAND.name });
    if (name === "get_finding") return accountFinding(result);
    if (name === "what_if_plan") return accountWhatIfPlan(result);
    if (name === "what_if_run") return accountWhatIfQueued(result);
    if (name === "what_if_result") return accountWhatIfResult(result);
    throw new UndeclaredPresentation(name);
  }
  // The watch belongs to this person, even when the owner of the filing is someone else.
  // Describe that relationship without copying a sign-in address into every answer.
  if (declared === "passthrough" && scope.kind === "account" && name.startsWith("watch_") && typeof result?.watching === "boolean") {
    // Only a successful lookup answers whether this person already watches this filing.
    const { watching, ...answer } = result;
    const installation = { watchingOn: watching };
    if (!watching) return { installation };
    const personal = { installation, watchOwner: "you", ...answer };
    if (name === "watch_find" && result.read?.ok) personal.yourWatchState = result.watch?.state ?? "not-watched";
    return personal;
  }
  if (declared !== "scrub") return result;   // `bounded` and `passthrough` are declared decisions

  if (!result || typeof result !== "object") return result;
  if (name === "read_artifact") {
    const out = { ...result };
    // a section body carries no front matter; the whole document does
    if (typeof out.text === "string") out.text = out.section ? scrubBody(out.text) : scrubMarkdown(out.text);
    if (out.frontMatter) out.frontMatter = scrubFrontMatter(out.frontMatter);
    return out;
  }
  // list_findings answers on TWO paths and they get different treatment. The curated cards path is
  // client-authored prose and takes the card rules alone. The RAW path — the audit trail itself, opened
  // to an account by the 2026-08-27 ruling and still refused to a report link — is model prose out of
  // audit.md, so it takes the card rules PLUS the body transform (lib/audit-view.mjs scrubBlocks).
  // Keyed on the RESULT's own `kind`, which the tool stamps "cards" on the group path: the alternative
  // is re-deriving the path from the args, and a chokepoint that re-guesses what the tool did is how the
  // two drift apart.
  if (name === "list_findings" && Array.isArray(result.items))
    return result.kind === "cards" ? { ...result, items: scrubCards(result.items) } : accountFindingList(result);
  if (name === "brief" && typeof result.brief === "string") return { ...result, brief: scrubBody(result.brief) };
  // Run listings: a failure `reason` is the engine's raw stack (absolute paths, module names, provider
  // error text — pipeline writes String(e?.stack ?? e)). The portal already refuses to hand that to a
  // client browser; the MCP must refuse for the same reason, or the connector becomes the softer door to
  // the same string. The client keeps what tells them something true — the state and a stable sentence — and loses the
  // trace and the stage it stopped at. `url` and `agent` are internal routing.
  // search_runs was in this branch and could never fire: it is neither clientSafe nor accountSafe, so
  // authorize() refuses it for both CLIENT_KINDS before dispatch ever reaches here. A dead branch inside
  // a security chokepoint reads as coverage that is not there, so it is gone rather than kept "just in
  // case" — and if search_runs ever becomes client-reachable, the declaration above is what will refuse
  // it until somebody decides what it should show.
  if (name === "list_runs" && Array.isArray(result)) return result.map(sanitizeRunForClient);

  // Not reachable: `declared === "scrub"` and every scrub tool is handled above, which the registry test
  // asserts in both directions. Refusing rather than returning keeps the property true if that ever slips.
  throw new UndeclaredPresentation(name);
}

// A SESSION THAT SEES EVERY COMPANY IS A PERSON TOO (design, 2026-11-27): what a connector returns to a person or their
// assistant is user output, with full access as without. So a run's mechanics and its failure reason leave these
// doors as they leave a company's: get_run and decision_timeline through the same projection, and a failed run in
// list_runs with the same sentence. What it does not change is whose runs a session sees, and it keeps what an
// operator's assistant routes by: a run's `agent` and its report's `url`. The full diagnostic stays in the run's own
// record: the engineering doors only a full-access session reads hand on what it measured, not what it wrote.
function presentForEveryone(name, result) {
  if (name === "get_run") return accountRun(result, { brandName: BRAND.name });
  if (name === "decision_timeline") return accountTimeline(result, { brandName: BRAND.name });
  // The run's own record, read by the engineering doors: what was measured and what it belongs to, never the prose it was
  // written in (lib/run-record-view.mjs). run_changes is decision_timeline polled, so it is told in the same rows.
  if (name === "run_changes" && Array.isArray(result?.changes)) {
    const changes = accountTimeline({ timeline: result.changes }, { brandName: BRAND.name }).timeline;
    return { ...result, count: changes.length, changes };
  }
  if (name === "get_telemetry" && result && typeof result === "object")
    return { ...result, runEvents: (result.runEvents ?? []).map(measuredRow), attempts: (result.attempts ?? []).map(measuredRow),
      providerUsage: result.providerUsage ? measuredRow(result.providerUsage) : null };
  if (name === "get_coverage") return coverageView(result);
  if (name === "trace") return traceView(result);
  if (name === "list_runs" && Array.isArray(result))
    return result.map((r) => (r && typeof r === "object" && r.state === "failed"
      ? { ...r, reason: CLIENT_FAILURE_NOTE, reasonRedacted: true } : r));
  return result;
}

// ONE sentence, composed in lib/audit-view.mjs — get_run and decision_timeline hand a client the same
// words list_runs does when a run failed, because three doors telling a client three different things
// about one failure is the disagreement this file keeps catching elsewhere.
const CLIENT_FAILURE_NOTE = clientFailureNote(BRAND.name);
function sanitizeRunForClient(r) {
  if (!r || typeof r !== "object") return r;
  const { url: _u, agent: _a, ...rest } = r;
  return r.state === "failed" ? { ...rest, reason: CLIENT_FAILURE_NOTE, reasonRedacted: true } : { ...rest, reason: undefined };
}

// ---- GRANTS result filtering (INSTALL.md §8) -----------------------------------------------------
// Narrow enumeration results to an account-scoped session's grant. Exported for the unit test.
// Anything without a resolvable account (a pre-grants run, a notice for an order that named no account)
// is dropped for scoped sessions — visible only to full grants. A notice filed before any run exists has
// no run to resolve; it carries the account its order named (runner.mjs noticeAccount) and is judged on that.
export function filterByAccounts(scope, name, result) {
  if (!Array.isArray(scope?.accounts)) return result;
  // one status-scan per call builds runId → account for the array filters
  const accountOf = () => {
    const map = new Map();
    for (const r of enumerateRuns()) map.set(r.runId, { account: runAccountKey(r), organisation: runOrganisation(r) });
    return map;
  };
  const seen = (map, id) => { const o = id != null ? map.get(id) : null; return o != null && accountVisible(scope, o.account, o.organisation); };
  if (name === "list_profiles" && result && Array.isArray(result.clients))
    return { ...result, clients: result.clients.filter((c) => scope.accounts.includes(c.key)) };
  if ((name === "list_runs" || name === "search_runs") && Array.isArray(result)) {
    const map = accountOf();
    // An order is not a run yet, so its owner comes from the order itself, read by the same walk.
    if (name === "list_runs") for (const o of queuedOrders()) if (!map.has(o.runId)) map.set(o.runId, { account: o.account, organisation: o.organisation });
    return result.filter((r) => seen(map, r.runId ?? r.id ?? null));
  }
  // search_runs answers an OBJECT ({query, mode, scope, runsScanned, hits, truncated}) — the array
  // guard above never matched it, so scoped sessions saw EVERY hit — a real cross-account content
  // leak. Filter the hits by their run's account like the array shapes.
  if (name === "search_runs" && result && Array.isArray(result.hits)) {
    const map = accountOf();
    const hits = result.hits.filter((h) => seen(map, h.runId ?? h.id ?? null));
    return { ...result, hits, ...(typeof result.count === "number" ? { count: hits.length } : {}) };
  }
  if (name === "list_outbox_events" && result && Array.isArray(result.events)) {
    const map = accountOf();
    const events = result.events.filter((ev) => (ev.runId != null
      ? seen(map, ev.runId) : accountVisible(scope, ev.account ?? null, ev.organisation ?? null)));
    return { ...result, events, count: events.length };
  }
  return result;
}

// READONLY_EXCLUDED / READONLY_TOOL_DEFS were DELETED 2026-08-03. They were kept "for any external
// importer" and there were none, tree-wide, including tests. They were also advisory-only next to a
// real gate — the visible-tool set is derived per-scope in attachHandlers (scope.visibleTools) — and an
// advisory copy of a security boundary is exactly the thing that drifts out of step with the boundary
// and then gets read as if it were one.

// Build a fresh Server with handlers attached, scoped. Default = trusted local stdio (ops, full set incl.
// what-if). The HTTP entrypoint passes a resolved {scope, local:false} per session: a user token → read-only
// + run-pinned; an ops token → reads + write verbs (what-if stays stdio-only); no token → internal read-all.
// `readonly:true` is still accepted (maps to the internal HTTP profile) so existing callers keep working.
export function makeServer({ scope = null, local = null, readonly = false } = {}) {
  const eff = scope ?? (readonly ? { kind: "internal", runId: null } : { kind: "ops", runId: null });
  const isLocal = local ?? !readonly;
  // A CLIENT principal's assistant is briefed with skills/clearotron-client/SKILL.md over MCP `instructions` — the
  // pack was previously a file no connecting client ever saw. Guidance only; never a substitute for the
  // authorize()/scrub gates. Staff and ops get no instructions (see lib/instructions.mjs).
  const server = new Server(
    { name: NS, version: productIdentity().version ?? "unknown" },   // the package's own version, the one server_info reports
    // `prompts` is declared for every kind; promptsFor() returns [] for the audiences that get none, so
    // an ops client sees an empty list rather than a protocol error on a capability we did not announce.
    { capabilities: { tools: {}, resources: {}, prompts: {} }, instructions: demoServing() ? demoGuidance(instructionsFor(eff)) : instructionsFor(eff) },
  );
  attachHandlers(server, { scope: eff, local: isLocal });
  return server;
}

export { tools, TOOL_DEFS, NS, log };

// stdio bootstrap — ONLY when this file is executed directly, so importing it (from http-server.mjs / tests)
// does NOT start a stdio server. stdio is the trusted local surface and keeps the full tool set incl. what-if.
const isMain = isEntrypoint(import.meta.url);
if (isMain) {
  // `serveStdio` decides the revision from the opening message and pins one server for the connection: an assistant that
  // opens with the older handshake is served as before, one that asks `server/discover` is served the newer revision.
  Promise.resolve(serveStdio(() => makeServer()))
    .then(() => {
      log("ready — read-only interrogation + gated what-if over clearotron runs");
      // ── LEAVE A RECORD THE PORTAL CAN READ ────────────────────────────────────────────────────────
      //
      // The HTTP doors write the caller's email to the access log on every request; this route wrote
      // nothing, so a reader whose only connector is the local one was invisible to the portal and its
      // Ask-AI control could only offer them setup they had already done.
      //
      // NO EMAIL, AND NONE IS SYNTHESIZED. This transport has no signed-in identity — it is a process an
      // assistant spawned on somebody's own machine — and an invented address would match a person who
      // did nothing. The record says what is true: a connector on this box was started over the local
      // route. On an install with no hosted client door the reader IS the operator, which is the same
      // split `stdioConnectOffer` already trusts, so that fact answers the question by itself; on a
      // hosted install it answers for nobody and the portal ignores it.
      appendAudit({ email: null, sub: null, body: { method: "initialize" }, status: "connected", transport: "stdio", door: "local" });
    })
    .catch((e) => { log(`fatal: ${e?.stack ?? e}`); process.exit(1); });
}

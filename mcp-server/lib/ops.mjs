// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// lib/ops.mjs — the OPS write-face for the MCP server: start_run / stop_run / feed_context.
//
// ops-token-only (enforced centrally in scope.authorize — these are never reachable by a user/internal
// session). Writes ONLY within an agent's own clearotron queue + run dirs (the same surface the runner already
// drains); shells nothing, spawns nothing. start_run enqueues a job the live runner picks up; stop_run
// dequeues a not-yet-claimed job (a real cancel) or files a cancel request for a running one; feed_context
// writes the late-bind applicant binding (customer-bind.json) the pipeline's pre-start bind already reads.

import { writeFileSync, existsSync, mkdirSync, rmSync, renameSync, readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./driver.mjs";
import { validateJob } from "../../driver/enqueue-schema.mjs";
import { doorGates } from "../../driver/door-gates.mjs";   // the resolved-product checks every door runs
import { probeQueueWatch, unwatchedQueueWarning } from "../../driver/queue-watch-probe.mjs";
import { accountUsage, DEFAULT_CLIENT_DAILY_RUNS } from "../../driver/usage-ledger.mjs";   // the ledger the wall counts
import { resolveEffectiveProfile } from "../../driver/profiles.mjs";
import { admittedSearches, oneLeftRefusal } from "../../driver/urgent-count.mjs";   // one search left and an Urgent order
import { ORDER_REF_RE, orderRefRefusal, filedReference, orderAlreadyFiled, orderReceipt, orderAnswer, RECEIPT_STATES } from "../../driver/order-receipt.mjs";   // one rule for filing and finding an order
import { orderUrgency } from "./urgent.mjs";   // whether this installation can run an Urgent order, as the run asks it   //
import { resolveRun, runAccountKey, runOrganisation } from "./runs.mjs";
import { authorize, accountVisible, assertAccountAccess, attributionOf, grantsGeneric, GENERIC_NOT_GRANTED } from "../../shared/scope.mjs";
import { requestCancel, isCancelled } from "../../driver/cancel.mjs";   // one marker shape, shared with the engine
import { readEngineChild, engineChildIsLive, endEngineChild } from "../../driver/engine/child-record.mjs";   //
import { killEscalateMs } from "../../driver/engine/common.mjs";   // the watchdogs' grace, reused by an immediate stop
import { userFailurePacket } from "../../driver/run-outcome.mjs";   // a failure packet leaves only as its notice and routing
import { userOutboxPacket } from "../../driver/outbox-notices.mjs";   // so does every outbox packet
import { stopReason } from "../../shared/stop-reason.mjs";   //
import { envFrom } from "../../shared/env-aliases.mjs";   // — resolves EITHER spelling; names the retired one because that is the live-writable half
import { driverDir, paths, readJson } from "../../driver/run-record.mjs";   // — one definition of where `_driver/` is
import { owedPacket, sendSettled, clearSendMarkers, settleSend } from "../../driver/send-settle.mjs";
import { activityDigest, claimDelivery as acquireDelivery, claimExpired, claimHeldBy } from "../../driver/watch/delivery-claims.mjs";
import { followerAccess, grantsForPass, keyCarries } from "../../driver/watch/access.mjs";
import { stopForLostAccess } from "../../driver/watch/watches.mjs";
import { settleNotice, receiptFile, recipientKey } from "../../driver/watch/notices.mjs";   // a watch notice's receipt, settled by mark_sent
import { outboxName, WATCH_PACKET, watchPairs, withdrawUnreachable } from "../../driver/watch/deliver.mjs";
import { watchPacket } from "../../driver/watch/packet-names.mjs";
import { deliveryTestOf, settleDeliveryTest, testPacketName } from "../../driver/watch/delivery-test.mjs";
import { load as loadWatchRecord } from "../../driver/watch/store.mjs";   // one settle for every sender

// Queue resolution (mirrors the enqueue CLI, docs/INTAKE.md): with NO explicit agent, a
// headless deployment's CLEAROTRON_QUEUE_DIR wins; otherwise the default agent's workspace queue. An
// EXPLICIT agent must actually exist — either the default agent or one with a real workspace queue —
// derived from config, never a hardcoded roster (the old closed set of three fixed agent ids
// rejected every other deployment's agents).
function queueDir(agent) {
  if (!agent) {
    return envFrom(process.env, "CLEAROTRON_QUEUE_DIR") || config.queueDirForAgent(config.defaultAgent);
  }
  const q = config.queueDirForAgent(agent);
  if (agent !== config.defaultAgent && !existsSync(q)) {
    const known = [config.defaultAgent, ...config.queueDirs.map((d) => config.agentIdFromQueueDir(d)).filter(Boolean)];
    throw new Error(`unknown agent "${agent}" — no workspace queue exists for it (known: ${[...new Set(known)].join(", ")})`);
  }
  return q;
}

// The job start_run WOULD enqueue, built from tool args. Extracted so plan_run can preview the EXACT
// job start_run builds rather than a lookalike: a preview assembled by separate code is a preview that
// can drift from what actually runs, which is worse than no preview at all.
//
// Pure apart from the id/timestamp it mints. Does NOT validate, does NOT touch the queue.
// — the door token each verified principal enters through. EXPORTED so the value is testable and
// so a consumer needing "was this the portal?" reads one function rather than a string literal spelled
// in two places. The set is deliberately tiny: this names DOORS, and a new one is a decision somebody
// makes here rather than a sub that happens to arrive.
//
// `portal` is the sub bin/start.mjs mints for the portal's own trigger key (`--sub portal`, and
// docs/PORTAL.md prints the same command). Everything else is the MCP door proper: a connector, a
// staff key, an integrator — all of which reach start_run the same way and are told apart by
// `enqueuedBy`, which is what that field is for.
export const PORTAL_TOKEN_SUB = "portal";
export function enqueuedViaFor(scope) {
  return String(scope?.sub ?? "") === PORTAL_TOKEN_SUB ? "portal/start_run" : "mcp/start_run";
}

// THE QUEUE ID'S RULE, STATED WHOLE IN THE REFUSAL (driver/order-receipt.mjs: ORDER_REF_RE, orderRefRefusal). The id
// becomes a queue file name, so it is held to a slug of at most 128 characters that starts with a letter or digit. The
// refusal named only the characters, and an assistant whose id was too long read it as a bad character, changed nothing
// that mattered, and lost the order's first call on three mornings before it made one up that fit. stop_run's queue
// form holds a queued id to the same rule.
//
// ── AN ACCOUNT'S REFERENCE IS ITS OWN (design, 2026-11-26) ──────────────────────────────────────────────────────────
//
// A session that does not see every account names its order by a reference it may have chosen itself, and a session of
// another account may choose the same one. Any answer that differed only when they met (a refusal, a fresh reference,
// the order's state) would tell one account about the other's order, and the file could only hold one of them. So
// every order such a session files carries a fixed mark of its account, and of the organisation for Generic: two
// accounts' references never meet, and a retry by the same account meets its own order and spends nothing. The reply
// gives the reference the order is filed under; a reference that already ends in the session's own mark is that
// reference, not a new one. A session that sees every account (an operator) files the reference as sent. The rule
// lives in the driver (filedReference, orderAlreadyFiled, orderReceipt), so every door files and finds by one rule.
const seesEveryAccount = (scope) => scope?.accounts == null || scope.accounts === "*";
/** This session's visibility, in the form the receipt takes: every order, or the accounts its grant reaches. */
const receiptScope = (scope) => (seesEveryAccount(scope) ? { everything: true } : { sees: (account, organisation) => accountVisible(scope, account, organisation) });
/** A client's session is told why an order was refused before it ran; why a run stopped is the operator's to read. */
const isClientSession = (scope) => scope?.kind === "account" || scope?.kind === "user";

export function buildJob(args = {}, { scope } = {}) {
  // marks[] (search-depth spine): a knockout BATCH is ONE job carrying every mark — accept an explicit
  // marks array ({name, classes?, ref?} each) as the batch form; markName remains the single-mark form
  // (and defaults to the first batch mark for slug/display continuity).
  const marksIn = Array.isArray(args.marks)
    ? args.marks.map((m) => (m && typeof m === "object" ? { ref: m.ref || undefined, name: m.name != null ? String(m.name) : undefined, classes: Array.isArray(m.classes) ? m.classes.map(Number).filter(Number.isFinite) : undefined } : null)).filter((m) => m?.name)
    : null;
  if (!args.markName && !marksIn?.length) throw new Error("markName is required (or provide marks[] with named marks for a batch)");
  if (!args.forwarder) throw new Error("forwarder is required — the requester/reply-routing key that rides the delivery packet (docs/DELIVERY.md)");
  const id = String(args.id || `mcp-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`);
  // Input hardening: the id becomes a QUEUE FILENAME (join(qdir, `${id}.json`)) — a
  // path-shaped id would escape the queue directory. Slug-validated unconditionally, every caller.
  if (id !== basename(id) || id.includes("..") || !ORDER_REF_RE.test(id)) throw new Error(orderRefRefusal(id));
  const classes = Array.isArray(args.classes) ? args.classes.map(Number).filter(Number.isFinite) : undefined;
  // `||` not `??`: markName "" is falsy-but-not-nullish and must fall through to the
  // first batch mark, never enqueue an empty display name.
  const markName = String(args.markName || marksIn?.[0]?.name);
  const job = {
    id,
    msgId: args.msgId || `<${id}@${process.env.TRADEMARK_MSGID_DOMAIN || "enqueue.local"}>`,
    conversationId: args.conversationId || id,
    forwarder: String(args.forwarder),
    forwarderEmail: args.forwarderEmail || `${args.forwarder}@example.com`,
    forwarderDomain: args.forwarderDomain || "example.com",
    provider: args.provider || undefined,
    ref: args.ref || undefined,
    markName,
    marks: (marksIn?.length ? marksIn : [{ ref: args.ref || undefined, name: markName, classes }]).map((m) => { const o = { ...m }; if (!o.classes) delete o.classes; if (!o.ref) delete o.ref; return o; }),
    classes,
    // The two selectors + route + lineage (validated by validateJob — an unknown product or recipe
    // throws at the door, before any queue write)
    product: args.product || undefined,
    recipeKey: args.recipeKey || undefined,
    deliveryRoute: args.deliveryRoute || undefined,
    parentRunId: args.parentRunId || undefined,
    customer: args.customer || undefined,
    profileKey: args.profileKey || undefined,
    // the project/engagement under the customer — its overlay rates the matter
    projectKey: args.projectKey || undefined,
    // which organisation's Generic — `authorize` stamps it on a Generic job from the verified person, and
    // an ops caller is trusted to route it. Dropped here, a Generic run lost the organisation it belongs to.
    tenant: args.tenant || undefined,
    // per-run SCOPE — where the machinery points, as against the selectors above which choose WHICH
    // machinery runs. Passed through verbatim: validateJob owns the vocabulary (shape, caps, dedupe,
    // the bare-string normalization) so this door cannot drift from the CLI or the portal.
    jurisdictions: args.jurisdictions ?? undefined,
    // THE GEOGRAPHY STAMP. `worldwide` is a positive instruction that the account's own default
    // territories may not narrow — and without it, "search everywhere" and "I said nothing about
    // geography" are byte-identical on this wire, which is how a request that bought everywhere ran an
    // account's seven countries. validateJob refuses the contradiction (worldwide alongside named
    // territories) rather than picking a side, so this is carried verbatim and never reconciled here.
    geography: args.worldwide === true ? { mode: "worldwide", origin: "request" } : undefined,
    platforms: Array.isArray(args.platforms) ? args.platforms.map(String) : undefined,
    goods: args.goods || undefined,
    upfrontInstructions: args.upfrontInstructions || undefined,
    brief: args.brief || undefined,
    rawRequest: args.rawRequest || undefined,
    // full §B3 intake-fidelity passthrough (change-spec v3): posture + defaults the pipeline reads
    deliverableSpec: args.deliverableSpec || undefined,
    commercialFlexibility: args.commercialFlexibility || undefined,
    priorUse: args.priorUse || undefined,
    campaignShape: args.campaignShape || undefined,   // P2-C (Round-2 §8a): campaign-shape facts, verbatim
    deadline: args.deadline || undefined,
    // The ONE toggle in the offering. Additive-only, like the portal's own rule: it can add the
    // native-language investigation and can never take one away, so an explicit false would imply a
    // suppression that does not exist.
    // The one toggle in the offering, carried VERBATIM including `false`. The schema declares it a plain
    // boolean, so `false` is a shape an agent will send — and dropping it made this door one of four
    // that accepted a suppression request, recorded nothing, and ran the investigation anyway on the
    // product that carries it automatically. validateJob refuses it in products.mjs's own sentence.
    ...("nativeLanguage" in args && args.nativeLanguage != null ? { nativeLanguage: args.nativeLanguage } : {}),
    // `caseLaw` LEFT THE SCHEMA and is still carried, and the two go together. It is what a Full country
    // search IS, so it is not a field the tool offers — but an older client, a hand-rolled call or a
    // stored request will still send one, and dropping it here would make this the door that accepts the
    // field and silently ignores it. validateJob owns the vocabulary (see the note above); it refuses,
    // in the same sentence the portal and the CLI refuse with.
    ...("caseLaw" in args && args.caseLaw != null ? { caseLaw: args.caseLaw } : {}),
    // URGENT, carried verbatim like the toggle above: `true` orders the faster setting, `false` and absence are a
    // standard order, and any other value reaches validateJob, which refuses it rather than run it as Standard.
    ...("urgent" in args && args.urgent != null ? { urgent: args.urgent } : {}),
    ...("searchLevel" in args ? { searchLevel: args.searchLevel } : {}),   // presence, null included
    ...(args.customerUnknown === true ? { customerUnknown: true } : {}),
    ...(args.dupOverride === true ? { dupOverride: true } : {}),
    // The daily-allowance stamp, carried verbatim from the caller. Only the portal sets it, and only
    // for a verified client principal — see checkRunCaps. It can only ever ADD a cap to the run that
    // carries it, so a caller who sets it is restricting itself; absence is the uncapped default that
    // every staff, email and CLI job already relies on.
    ...(args.clientPrincipal === true ? { clientPrincipal: true } : {}),
    // — DECLARED IN `START_RUN_JOB_FIELDS.carries` SINCE THAT ISSUE, AND NEVER READ
    // HERE. `buildJob` is an allow-list that drops in silence what it does not name, so the operator
    // door declared it carried `demoRun` and did not: every `start_run` on a `demoData` account was
    // refused by `demoRunAgreement` with "cannot run a real clearance", and the one account that exists
    // to be demonstrated was the one account no door could start. Measured 2026-09-02 on
    // demo-brand-owner, through the portal, on a run the requester was watching.
    //
    // `=== true` and nothing looser, matching `demoRunShape`: a string or a number here is TRUTHY and
    // would mark a report as fiction on a value nobody typed deliberately.
    ...(args.demoRun === true ? { demoRun: true } : {}),
    enqueuedAt: new Date().toISOString(),
    // — THE FIELD WHOSE JOB IS TO SAY THE DOOR SAYS THE DOOR.
    //
    // This was the literal "mcp/start_run", so every portal-originated job recorded itself as MCP-door
    // traffic — the two production `portal-*` jobs carry exactly that. A provenance field that collapses
    // two doors into one value cannot support a per-door rule (rate limits, auth posture, audit) and
    // misattributes portal traffic in every consumer that trusts it.
    //
    // The answer was already on the job one line down. `enqueuedBy` carries the VERIFIED token sub, and
    // the portal's own key is minted `--sub portal` (bin/start.mjs, docs/PORTAL.md). So the door was
    // always identifiable — just never from the field that exists to name it, and reading two fields
    // together to answer one question is how the collapse survived.
    //
    // NO NEW TRUST BOUNDARY: this reads the same server-verified claim `enqueuedBy` already reads, at
    // the same moment. A caller cannot name its own door here any more than it could before — the
    // portal's sub is a MINTING convention, so a key minted `--sub portal` for something else stamps
    // `portal/start_run`, exactly as it already attributes that traffic to the portal in `enqueuedBy`.
    enqueuedVia: enqueuedViaFor(scope),
    // attribution: WHO triggered rides the job from the door — the VERIFIED principal
    // (token sub), server-stamped; a caller-supplied enqueuedBy is ignored by construction (not read).
    ...(scope?.sub ? { enqueuedBy: String(scope.sub) } : {}),
  };
  for (const k of Object.keys(job)) if (job[k] === undefined) delete job[k];
  return job;
}

/**
 * START_RUN'S HALF OF THE DECLARED-FIELD PARTITION (driver/enqueue-schema.mjs DECLARED_JOB_FIELDS).
 *
 * `buildJob` above is an allow-list and drops in silence what it does not name. This says the same list
 * out loud with a reason for every declared field left out, and doors-agree.test.mjs asserts the two
 * halves together are exactly the declared set — so a field declared tomorrow fails the suite until it is
 * classified here. plan_run reads the same builder, so this covers both MCP faces.
 */
export const START_RUN_JOB_FIELDS = Object.freeze({
  carries: Object.freeze([
    "id", "msgId", "conversationId", "forwarder", "forwarderEmail", "forwarderDomain", "provider",
    "ref", "markName", "marks", "classes", "goods",
    // — an OPERATOR door may declare a demo run; the client door may not.
    "demoRun",
    "jurisdictions", "platforms",
    // written from the `worldwide` argument, which is this door's wire name for the stamp: "everywhere"
    // and "I said nothing" are two different searches and only a positive instruction can tell them apart.
    "geography",
    "product", "recipeKey", "nativeLanguage", "caseLaw", "searchLevel", "deliveryRoute", "parentRunId",
    // the order's How soon option: true is Urgent. Carried as sent; validateJob refuses a value that is not a boolean.
    "urgent",
    "customer", "profileKey", "projectKey", "customerUnknown", "tenant",
    "upfrontInstructions", "brief", "rawRequest", "deliverableSpec", "commercialFlexibility",
    "priorUse", "campaignShape", "deadline",
    "dupOverride", "clientPrincipal", "enqueuedAt", "enqueuedVia",
    // the VERIFIED token sub, stamped server-side — a caller-supplied one is ignored by
    // construction, which is attribution the caller would otherwise be writing about themselves.
    "enqueuedBy",
  ]),
  notCarried: Object.freeze({
    registerFixtures: "a run that reads canned register payloads instead of calling a register. This door "
      + "starts real work for staff and agents; a fixture round is composed as job files by the e2e harness, "
      + "which writes the field directly rather than asking this tool for it.",
    promptParts: "the requester's declaration that the prose rides as SIDECAR files. This door assembles from "
      + "structured tool input and writes no sidecars, so a job it built cannot be in that shape. Carrying it "
      + "would make the manifest claim an intake it did not use, and the manifest check would then report sidecars "
      + "missing on a job that never had any.",
    name: "the pre-markName spelling of the search subject. The schema offers markName/marks[]; a second "
      + "name field would give one door two answers to 'what is being cleared'.",
    use: "the pre-goods spelling of the goods description. Same reason as `name`.",
    tmp: "the pre-ref spelling of the reference number. Same reason as `name`.",
  }),
});

// The accounts-scoped rule shared by start_run and plan_run: the job must NAME the account it runs
// under. The grant gate keys on profileKey, but the runner's forwarderDomain→matchDomains fallback could
// resolve a FOREIGN customer for an untagged job — so an untagged job is what the door refuses to build.
// plan_run goes through it too, so a scoped caller cannot use the free preview to probe another
// customer's configuration.
//
// NAMING IT IS NOT THE SAME AS THE CALLER TYPING IT, and reading the two as one refused the ordinary
// case this door exists to serve. A clearance for a NEW client has no account yet; the connector's own
// instructions say to omit profileKey then, and this threw on exactly that, so an assistant following
// its briefing hit a wall it could not explain. Where the session's access covers Generic, the neutral
// profile a job with no profileKey runs under anyway, the door now writes that key into the job itself:
// the bypass stays closed because the job is tagged, and the caller gets the run they asked for.
//
// Where it does not, the refusal says what to do next instead of only what is forbidden.
export function resolveScopedProfileKey(args, scope, verb) {
  if (!Array.isArray(scope?.accounts)) return args;
  if (args.profileKey && String(args.profileKey).trim()) return args;
  if (grantsGeneric(scope)) return { ...args, profileKey: "generic" };
  throw new Error(`${verb}: this session holds [${scope.accounts.join(", ")}] and the request names no account. `
    + `${GENERIC_NOT_GRANTED} A job that names no customer is never resolved from the requester's email domain.`);
}

// start_run — enqueue a clearotron job the runner will drain. Returns the queue id + slug; the runId/codename is
// assigned by the runner on claim, so the caller polls list_runs(slug) / run_changes for it.
/**
 * The one-left sentence for a session the daily allowance binds, or null. The same count the preview reads (plan.mjs
 * allowanceFor) and the same rule the wall applies (urgent-count.mjs). A ledger or profile that cannot be read refuses
 * nothing: the wall still holds. Generic is answered as the preview answers it, by the wall alone.
 */
function oneLeftAtStart(job, scope) {
  if (scope?.kind !== "account" || scope?.everything === true) return null;
  try {
    const profile = resolveEffectiveProfile(job).profile;
    if (!profile?.key || profile.key === "generic") return null;
    const limit = Number.isInteger(profile.runCaps?.dailyRuns) ? profile.runCaps.dailyRuns : DEFAULT_CLIENT_DAILY_RUNS;
    const used = accountUsage({ queueDirs: config.queueDirs, account: profile.key });
    if (!used?.complete) return null;
    return oneLeftRefusal({ used: used.today, limit, searches: admittedSearches(job) });
  } catch { return null; }
}

export function startRun(args = {}, { scope } = {}) {
  const agent = args.agent ? String(args.agent) : "";
  args = resolveScopedProfileKey(args, scope, "start_run");
  const qdir = queueDir(agent);
  // ONE builder shared with plan_run, so the preview a caller confirms is the job that actually runs.
  let job;
  try { job = buildJob(args, { scope }); job.id = filedReference(job.id, job, { everyAccount: seesEveryAccount(scope) }); }
  catch (e) { throw new Error(`start_run: ${e.message}`); }
  const { id } = job;
  // AN ID IN ANY STATE IS THAT ORDER, asked before anything else so a retry is recognised as one: before validation, and
  // before the allowance is counted again for an order already counted, so a retry at the day's limit is answered with
  // its order rather than refused. The same account's order under the reference it is filed under, or under the
  // reference as sent (an order filed before references carried a mark), IS this order: the answer is that order, and
  // nothing is written or spent. Another account's order this session may see is not this one, and is refused as before;
  // one it may not see is nothing at all under the reference as sent, and under the filed reference is refused naming
  // nothing of it, never written over.
  {
    const prior = orderAlreadyFiled({ queueDirs: [qdir], filed: id, asked: args.id != null ? String(args.id) : "", job, scope: receiptScope(scope) });
    if (prior?.held === "mine") {
      // The same answer as order_status, from the same builder: the kind of a refusal, never the reason as written.
      const { reference, ...answer } = orderAnswer(prior.receipt);
      return { ok: true, id: reference, existing: true, ...answer };
    }
    if (prior?.held === "hidden" || (prior?.held === "other" && ["waiting", "checking", "running"].includes(prior.state)))
      throw new Error(`start_run: a job with id "${prior.reference}" is already queued/processing`);
    if (prior?.held === "other") throw new Error(`start_run: a job with id "${prior.reference}" already exists: ${RECEIPT_STATES[prior.state]}`);
  }

  const v = validateJob(job);
  if (v.classify === "reject" || !v.ok) {
    // The joined sentence stays — it is what an assistant reads out — but the refusals also ride as an
    // ARRAY on the error. A caller comparing this door's answer to the portal's had only the glued
    // string, and the glue is "; ", which occurs inside the refusals themselves: "…one name at a time;
    // send one search per name…" splits into two sentences that match nothing. A refusal that cannot be
    // compared cannot be shown to agree with another door's.
    const e = new Error(`start_run: job rejected — ${(v.errors || []).join("; ")}`);
    e.errors = v.errors || [];
    e.classify = v.classify;
    throw e;
  }
  // THE RESOLVED PRODUCT'S OWN CHECKS. validateJob judges what the request STATES; this door was
  // queueing requests whose product only exists once the account's profile is read — a two-name
  // clearance under a profile default, a native-language toggle on a product that does not carry it, a
  // Full country search over an account's seven default territories — and the runner refused them hours
  // later at claim, in sentences this caller never saw. Same fold as the portal, plan_run and the CLI,
  // and the refusals ride as an ARRAY for the same reason validateJob's do: the joined string's glue
  // ("; ") occurs inside the sentences themselves.
  const gates = doorGates(job);
  if (gates.errors.length) {
    const e = new Error(`start_run: job rejected — ${gates.errors.join("; ")}`);
    e.errors = gates.errors;
    e.classify = "clarify";
    throw e;
  }
  // AN URGENT ORDER THIS INSTALLATION CANNOT RUN starts at Standard, counts one search, and says so; it is never
  // refused and never held. The job is written as Standard, so the run and its count agree with the reply.
  const urgency = orderUrgency(job);
  job = urgency.job;
  // ONE SEARCH LEFT AND AN ORDER THAT COUNTS TWO (design, 2026-11-26): refused here in the order screen's words, as the
  // portal's start and the runner's wall refuse it, rather than queued for the wall to refuse at claim, where this
  // caller never sees it. Never written as Standard instead.
  const oneLeft = oneLeftAtStart(job, scope);
  if (oneLeft) {
    const e = new Error(`start_run: job rejected — ${oneLeft}`);
    e.errors = [oneLeft];
    e.classify = "clarify";
    throw e;
  }

  mkdirSync(qdir, { recursive: true });
  const tmp = join(qdir, `${id}.json.tmp`);
  const dest = join(qdir, `${id}.json`);
  if (existsSync(dest) || existsSync(join(qdir, `${id}.processing`))) throw new Error(`start_run: a job with id "${id}" is already queued/processing`);
  writeFileSync(tmp, JSON.stringify(job, null, 2) + "\n");
  renameSync(tmp, dest);                     // atomic publish (the runner claims *.json)
  // — this door has no stderr a requester ever sees, so the ACCEPTANCE carries the warning. It
  // rides `warnings`, which the caller already surfaces, rather than a new field nothing reads.
  const watch = probeQueueWatch({ queueDirs: [qdir] });
  return {
    ok: true, id, agent: agent || config.defaultAgent, queue: qdir, queued: true, classify: v.classify,
    warnings: [...(v.warnings || []), ...gates.warnings, ...urgency.warnings,
      ...(watch.state === "fail" ? [unwatchedQueueWarning(qdir, watch.unitPath)] : [])],
    queuePath: dest, queueWatched: watch.state,
    note: "Queued. The runner assigns a runId/codename on claim — poll list_runs (filter by markName) or run_changes for progress.",
  };
}

// order_status — what became of an order, by the reference start_run returned or the one the caller sent, within this
// session's own visibility (driver/order-receipt.mjs). An order this session may not see answers exactly as no order
// at all. Reads only: nothing is written, counted or sent.
export function orderStatus(args = {}, { scope } = {}) {
  // A WORKSPACE THE CALLER NAMES IS THE ONLY ONE READ: the order went to that queue, so another queue can neither answer
  // for it nor, unreadable, spoil the answer. Named by no one, the default queue and every known queue are read, under the
  // same visibility, and two of them holding the reference is "ambiguous".
  const queueDirs = args.agent ? [queueDir(String(args.agent))] : [queueDir(""), ...config.queueDirs];
  const answer = orderReceipt({ queueDirs, reference: args.id, scope: receiptScope(scope) });
  if (!answer.found) return { found: false, basis: answer.basis };
  // NOBODY IS GIVEN THE REASON AS WRITTEN (design, 2026-11-27): it can name settings, profiles, a queue and, for a
  // duplicate, an earlier order that may be another company's. Every session is told which check refused the order, as
  // `reasonKind`, and `reason` keeps its place in the answer, empty. An order refused before kinds were recorded is
  // `other`. A session that sees every account is also told whose order it is.
  return { found: true, ...orderAnswer(answer.receipt, { withAccount: !isClientSession(scope) }) };
}

// stop_run — cancel. A not-yet-claimed queue job is removed (a REAL cancel before any spend). A running run
// gets a .cancel sentinel + honest status; its turn in flight is ended from here only when `immediate` asks
// for that. id cancels by queue id; runId cancels a started run.
//
// `endTurn` is what ends that turn. The dispatch passes `{ scope }` alone, so only a test reaches it.
export async function stopRun(args = {}, { scope, endTurn = endEngineChild } = {}) {
  const agent = args.agent ? String(args.agent) : "";
  if (args.id) {
    const qdir = queueDir(agent);
    // same filename hardening as start_run — the id is joined into the queue path
    const sid = String(args.id);
    if (sid !== basename(sid) || sid.includes("..") || !ORDER_REF_RE.test(sid)) throw new Error(`stop_run: ${orderRefRefusal(sid)}`);
    const f = join(qdir, `${String(args.id)}.json`);
    const NOT_FOUND = { ok: false, action: "not-found", id: args.id, note: "No queued job with that id (already run, or never queued)." };
    // ACCOUNT GATE: the runId form is gated at the dispatch chokepoint, but a QUEUED job
    // has no run yet — an accounts-scoped session may only touch jobs inside its grant, and a FOREIGN
    // job answers exactly like a nonexistent one (existence/ownership never leak; the old deny named
    // the owning account and the .processing branch was ungated). The manifest's
    // profileKey is the account (absent = "generic"); unreadable fails CLOSED for scoped sessions.
    const scopedOut = (file) => {
      if (!Array.isArray(scope?.accounts)) return false;
      let jobAccount = null;
      let jobOrganisation = null;
      try {
        const job = readJson(file);
        jobAccount = job.profileKey ?? "generic";
        jobOrganisation = typeof job.tenant === "string" && job.tenant ? job.tenant : null;   // a Generic job's organisation
      } catch { jobAccount = null; }
      try { assertAccountAccess(scope, jobAccount, `queued job "${args.id}"`, jobOrganisation); return false; } catch { return true; }
    };
    if (existsSync(f)) {
      if (scopedOut(f)) return NOT_FOUND;
      rmSync(f, { force: true }); return { ok: true, action: "dequeued", id: args.id, note: "Removed from the queue before the runner claimed it — no spend." };
    }
    const proc = join(qdir, `${String(args.id)}.processing`);
    if (existsSync(proc)) {
      if (scopedOut(proc)) return NOT_FOUND;
      return { ok: false, action: "already-claimed", id: args.id, note: "Already claimed by the runner; pass runId to file a cancel request for the in-flight run." };
    }
    return NOT_FOUND;
  }
  if (args.runId) {
    const run = resolveRun(String(args.runId));
    if (!run) throw new Error(`stop_run: run "${args.runId}" not found`);
    // Terminal states have nothing to stop. PAUSED ONES DO — and this used to refuse them, which was
    // exactly backwards: a rate-limit park can sit for hours, and that is precisely when someone gives
    // up and presses Stop.
    if (run.state === "delivered" || run.state === "failed" || run.state === "cancelled")
      return { ok: false, action: "noop", runId: run.runId, state: run.state, note: `Run is ${run.state}; nothing to cancel.` };

    // WHO, not just HOW. `via` is true of every UI stop ever made; the session already holds the
    // verified identity, and this was throwing it away.
    //
    // naming half — the session's verified identity is the PORTAL on every UI stop, because the
    // portal calls with one ops token for every human behind it. `onBehalfOf` is the human it says it
    // verified; attributionOf keeps both, so the record never presents an asserted name as a proved one.
    const by = attributionOf(scope, args.onBehalfOf);
    // A SECOND PRESS IS ANSWERED, NOT RE-FILED. The owner pressed Stop, saw no
    // change, and pressed again — each press filed another request against a run already stopping.
    // requestCancel is idempotent about the MARKER; this makes the ANSWER idempotent too, so the
    // caller can say "already stopping since <ts>" instead of implying a fresh act.
    const alreadyStopping = isCancelled(run.runDir);
    const rec = requestCancel(run.runDir, { via: "mcp/stop_run", by });

    // ── — IMMEDIATE MODE: SENTINEL FIRST, THEN THE SIGNAL ─────────────────────
    //
    // Ruling, on his second encounter with the same wait: "a stop is a stop — maybe it should be
    // a 'stop immediately or at next boundary to preserve data' kind of question when you press it."
    // The boundary stop is unchanged and stays the default; this is the other half of the choice.
    //
    // THE ORDER IS THE SAFETY, and it is why the kill is HERE and not before requestCancel. The
    // sentinel is what makes the kill clean: the gateway finds an already-recorded cancel instead of an
    // unexplained dead child, and writes a proper terminal with attribution rather than the
    // `state:running` orphan. A kill without the sentinel first is the unsafe version.
    // Measured on the owner's own run 2026-09-02: sentinel, then SIGTERM to the engine child, terminal
    // in THREE SECONDS with state=cancelled, the stage named, the actor and request time carried, and
    // the token receipt preserved.
    //
    // THE CHILD, NEVER THE RUNNER. Killing the runner cannot produce that record — the thing that
    // writes the terminal would be the thing that died — and on a `--watch` drainer it ends every other
    // run that process is draining. "Stop this run" has to mean this run.
    //
    // AND NEVER A PATTERN MATCH. The child's argv names its run and stage, which makes "find the claude
    // process mentioning this run dir" look reasonable; it is the exact match the box rule forbids,
    // because several deployments share this box under different users and a `claude` process here can
    // belong to somebody else's work entirely.
    let immediate = null;
    if (args.immediate === true) {
      const child = readEngineChild(run.runDir);
      if (!child) {
        // NOTHING RECORDED IS NOT AN ERROR and must not become a search. A run between turns, or one
        // that predates the recording, simply has no turn to end — the cancel stands and the
        // cooperative stop takes it at the boundary. Said out loud, because a silent fallback here
        // reads to the presser as the immediate stop they asked for.
        immediate = { attempted: false, why: "no engine turn is recorded for this run — the cancel stands and will be taken at the next boundary" };
      } else if (!engineChildIsLive(child)) {
        // The pid is recorded but is not that process any more: it exited, or the pid was reused. Both
        // resolve to "there is nothing of this run's to signal", and signalling anyway is how a stop
        // kills a stranger. This is acceptance 5's already-exited case.
        immediate = { attempted: false, why: "the recorded engine turn has already exited — the cancel stands", pid: child.pid };
      } else {
        // SIGNALLED IS NOT ENDED, so the answer waits to see. `endTurn` sends SIGTERM to the turn — to its
        // whole process group when the record names the group's leader, which both engines' detached
        // spawns make it — watches until nothing of it is left, and sends SIGKILL to whatever remains
        // when the grace runs out. `ended` is what it SAW, and the sentences below are written from that
        // field alone: `process.kill` returning says only that the OS accepted the signal for delivery.
        //
        // Measured on the owner's WSL install of 0.3.0-beta.1: this branch answered "the step in flight
        // has been ended ... terminal in seconds", read off the signal alone, and the run stopped at the
        // next step boundary.
        //
        // The portal waits 30 seconds for this answer, and this waits for the turn before answering: the
        // grace, then up to two seconds after a SIGKILL. The cap keeps a long grace set for the watchdogs
        // from outlasting the portal's wait.
        const took = await endTurn(child, { graceMs: Math.min(killEscalateMs(), 10000) });
        immediate = took?.signalled
          ? { attempted: true, signalled: took.signalled, escalated: took.escalated ?? null, group: took.group === true,
              pid: child.pid, ended: took.ended === true,
              ...(took.ended === true ? {} : { why: "the step in flight was told to stop and had not ended when it was last checked" }) }
          // ESRCH — it died between the liveness read and the signal, which is a race we lose harmlessly.
          // EPERM — it is not ours to signal, which is a real finding and must not read as success.
          : { attempted: true, signalled: null, pid: child.pid, error: took?.error ?? "no signal was sent" };
      }
    }

    // A PARKED run has NO TURN IN FLIGHT, so the driver's honour check — which fires between turns —
    // will never run for it. Nothing would ever write the terminal, and the run would read "Paused"
    // on the portal forever. So the terminal is written HERE, from the only side that knows.
    //
    // Writing status.json from outside writeRunStatus is in-idiom: postponeRun, backstopFailureNotice
    // and the repark-cap terminal all do it. The queue-side `.postponed` marker is retired separately,
    // by the runner's claimDuePostponed, which reads the same `.cancel` marker.
    if (run.state === "postponed" || run.state === "recovering" || run.state === "parked-for-human") {
      let wrote = false;
      try {
        const sp = join(run.runDir, "status.json");
        const s = readJson(sp);
        // BOTH due-clock keys are cleared (A4 split: resetsAt = rate-limit cap, recoveryResumesAt =
        // recovery backoff) — a cancelled recovery-parked run must not keep a stale resume clock.
        // — the sidecar written just below already carried `via`/`by`; status.json nulled it, so a
        // reader holding status.json ALONE could not tell this from a crash. Same facts, same builder.
        s.state = "cancelled";
        s.reason = stopReason({ stage: "parked", via: "mcp/stop_run", by, requestedAt: rec?.ts ?? null });
        s.resetsAt = null; s.recoveryResumesAt = null; s.updatedAt = new Date().toISOString();
        writeFileSync(sp, JSON.stringify(s, null, 2) + "\n");
        wrote = true;
      } catch { /* best-effort — the .cancel marker is the source of truth and every resume path reads it */ }
      try { writeFileSync(join(run.runDir, ".cancelled"), JSON.stringify({ stage: "parked", requestedAt: rec?.ts ?? null, via: "mcp/stop_run", by }) + "\n"); } catch { /* best-effort */ }
      return { ok: true, action: "cancelled", runId: run.runId, state: "cancelled", statusWritten: wrote, immediate,
        note: "Stopped while parked. It was waiting, not working, so nothing was in flight to interrupt and no further spend was possible." };
    }

    // RUNNING: the engine honours the marker at its next turn boundary. Deliberately not instant —
    // the run is a detached process tree the MCP cannot signal, and a turn already dispatched finishes.
    //
    // THE REQUEST BECOMES A STATE THE RUN CARRIES: stopRequestedAt rides
    // status.json as an ADDITIVE key — writeRunStatus spread-merges, so every later progress write
    // preserves it, and the driver's honour check replaces the whole story with the terminal. state
    // stays "running", because that is true; the SCREEN derives "Stopping…" from the pair. Best-effort
    // like the parked branch: the .cancel marker is the source of truth on every resume path.
    if (!alreadyStopping) {
      try {
        const sp = join(run.runDir, "status.json");
        const s = readJson(sp);
        s.stopRequestedAt = rec?.ts ?? new Date().toISOString();
        s.updatedAt = new Date().toISOString();
        writeFileSync(sp, JSON.stringify(s, null, 2) + "\n");
      } catch { /* the marker still stops the run; the screen just cannot show the wait */ }
    }
    // — the ANSWER says which stop is in progress, because "Stopping…" that does not
    // distinguish them is the state the owner already told us says nothing. A pressed-immediate that
    // could not find a turn to end is reported as the boundary stop it actually became; presenting it
    // as an immediate stop would be the second silent thing in a row on the same control.
    //
    // AND IT SAYS "ENDED" ONLY FROM `ended`, which is what the stop saw. A turn that was told to stop and
    // was still there afterwards is reported as the boundary stop it became.
    const fellBack = immediate?.why ?? immediate?.error ?? "the step in flight could not be ended";
    if (alreadyStopping) {
      return { ok: true, action: "already-stopping", runId: run.runId, requestedAt: rec?.ts ?? null, immediate,
        note: immediate?.ended === true
          ? `Already stopping — the request was filed at ${rec?.ts ?? "an earlier press"}, and the step in flight has now ended. Nothing will be delivered.`
          : immediate?.attempted
            ? `Already stopping — the request was filed at ${rec?.ts ?? "an earlier press"}. An immediate stop was asked for and could not be made: ${fellBack}. The run ends at its next step boundary.`
            : `Already stopping — the request was filed at ${rec?.ts ?? "an earlier press"} and the step in flight is being allowed to finish. Pressing again changes nothing.` };
    }
    if (immediate?.ended === true)
      return { ok: true, action: "cancel-requested", runId: run.runId, requestedAt: rec?.ts ?? null, immediate,
        note: "Stopping now. The step in flight has ended: what it had already spent is spent, everything recorded before it is kept, and nothing will be delivered." };
    if (args.immediate === true)
      return { ok: true, action: "cancel-requested", runId: run.runId, requestedAt: rec?.ts ?? null, immediate,
        note: `Stopping at the next step boundary. An immediate stop was asked for and could not be made: ${fellBack}. A step already under way finishes first. Nothing will be delivered.` };
    return { ok: true, action: "cancel-requested", runId: run.runId, requestedAt: rec?.ts ?? null,
      note: "Stopping. The run ends at its next step boundary; a step already under way finishes first, and what it has already spent is spent. Nothing will be delivered." };
  }
  throw new Error("stop_run: pass id (a queued job) or runId (a started run)");
}

// ── The PURE-MCP integrator loop (docs/DELIVERY.md) ────────────────────────────────────────────────
// An agent-platform integrator with NO filesystem access drives the whole delivery side over MCP:
//   list_outbox_events → get_delivery_packet → send → mark_sent → ack_event
// The outbox stays the source files; these verbs are its API face.

// list_outbox_events — discovery read: every *.pending in the outbox, parsed. JSON event packets
// return their full self-contained content; the legacy delivered marker (agent-id text body) is
// normalized to {kind:"delivered", runId} from its filename. Read-only; ack_event consumes.
export function listOutboxEvents() {
  let names = [];
  try { names = readdirSync(config.outboxDir).filter((f) => f.endsWith(".pending")); } catch { /* no outbox yet */ }
  let maySend;
  const events = names.sort().map((file) => {
    let raw;
    try { raw = readFileSync(join(config.outboxDir, file), "utf8"); } catch { return null; } // raced an ack — skip
    const watch = watchPacket(file);
    if (watch) {
      try {
        const packet = JSON.parse(raw);
        const test = watch.notice === "watch-delivery-test";
        const record = test ? deliveryTestOf(config.workspaceRoot, watch.deliveryId)
          : loadWatchRecord(receiptFile(config.workspaceRoot, watch.deliveryId));
        if (!record || record.id !== watch.deliveryId || packet?.kind !== watch.notice || !packetMatches(packet, record)) return null;
        const failed = test ? record.state === "unverified" && record.settled?.outcome === "failed" : record.state === "failed";
        if (record.state !== "pending" && !failed) return null;
        // The second read before submission can follow a withdrawal or a lost grant.
        // Listing never acquires or releases a claim. Only the claim holder can settle it.
        if (record.claim && record.state === "pending") {
          if (claimExpired(record, new Date())) return null;
          if (!test) {
            maySend ??= followerAccess(grantsForPass());
            if (maySend(record.recipient) !== true) return null;
          }
        }
        if (packet.activity && !matchesActivity(packet, record)) delete packet.activity;
        return { ...packet, file };
      } catch { return null; }
    }
    try { return { file, ...JSON.parse(raw) }; }
    catch { return { file, kind: "delivered", runId: file.replace(/\.pending$/, ""), agent: raw.trim() || null }; }
  }).filter(Boolean)
    // Every packet is handed on as the notice a person reads and the routing a courier sends by, whoever reads the
    // outbox and whichever version wrote the file (design, 2026-11-27): the shape it is written in (outbox-notices.mjs),
    // so a file an earlier version wrote, and the worker has not yet rewritten, is told in the same words as a new one.
    .map(userOutboxPacket);
  return { ok: true, count: events.length, events };
}

// `whatsappToReason` tells an install how to give a requester a chat number: it names the requester's address and the
// setting that holds the numbers. That is the install's own setup, never a person's to be handed (design, 2026-11-27);
// a courier routes by `whatsappTo`, which stays. The packet on disk keeps it.
function withoutSetupHint(p) {
  if (!p || typeof p !== "object" || !("whatsappToReason" in p)) return p;
  const { whatsappToReason: _hint, ...rest } = p;
  return rest;
}

// get_delivery_packet — the run's send payload(s): _driver/delivery.json (success) and/or
// _driver/failure.json, plus the send-state the courier needs (sendPending, .sent). NOT client-safe:
// the packet carries recipient routing + the full email body.
export function getDeliveryPacket(args = {}) {
  if (!args.runId) throw new Error("get_delivery_packet: runId is required");
  const run = resolveRun(String(args.runId));
  if (!run) throw new Error(`get_delivery_packet: run "${args.runId}" not found`);
  const read = (n) => { try { return readJson(driverDir(run.runDir, n)); } catch { return null; } };
  const delivery = read("delivery.json");
  const failure = read("failure.json");
  if (!delivery && !failure)
    throw new Error(`get_delivery_packet: run "${run.runId}" has no delivery/failure packet (still running, or a legacy stage-mode run)`);
  return {
    ok: true, runId: run.runId, state: run.state,
    sendPending: run.status?.sendPending ?? null, sent: existsSync(join(run.runDir, ".sent")),
    // `failure` is the notice and its routing, never `_driver/failure.json` as written: the stage, the reason and the
    // repairs stay in that file, the run's own record (design, 2026-11-27).
    delivery: withoutSetupHint(delivery), failure: failure ? userFailurePacket(failure) : null,
  };
}

// ack_event — consume ONE outbox event after routing it (the integrator's marker-clear for the
// non-delivered kinds; the delivered marker is cleared by mark_sent). Idempotent: an already-gone
// file returns ok+alreadyGone. The name is validated as a bare *.pending basename — never a path.
//
// ACCOUNT GATE (GRANTS, INSTALL.md §8 — fix-list A3). Every OTHER write verb is account-gated:
// start_run on args.profileKey (scope.authorize), mark_sent / feed_context / the runId form of
// stop_run at the server.mjs dispatch chokepoint (which only fires when `authedArgs.runId != null`),
// and the QUEUE-id form of stop_run right here in this file. ack_event was the one write addressed by
// a FILENAME, so it carried no runId into the chokepoint and fell through every one of those gates:
// an accounts-scoped ops token could DESTROY the outbox marker of a customer outside its grant, and
// the event — a delivered marker, a run-failed packet, an intake rejection — would simply never be
// routed to anyone. Not reachable from the portal today (that token is verb-scoped to start_run
// only), so this is defence in depth rather than a live breach; the gate belongs here regardless.
//
// The refusal SHAPE is forced, not a style choice. A foreign event must answer BYTE-IDENTICALLY to a
// file that is not there — otherwise a scoped caller distinguishes "exists but is not mine" from
// "does not exist" and has an existence oracle over other customers' runs. That is the same doctrine
// stop_run's queue form states above ("a FOREIGN job answers exactly like a nonexistent one" —
// the old deny named the owning account). So a foreign event returns
// {ok:true, alreadyGone:true} and, critically, is NOT deleted.
//
// "alreadyGone" is therefore true WITHIN THE CALLER'S GRANT, which is the only universe a scoped
// session has: list_outbox_events already account-filters (server.mjs filterByAccounts), so a scoped
// courier never SAW this event and cannot be misled into thinking it routed one it did not. Leaving
// the file on disk is the point — the full-grant courier still picks it up.
//
// Fail closed on every unknown: an unreadable file, a run with no account tag, or a notice filed before
// any run exists whose order named no account all resolve to "not in your grant" for a scoped session —
// exactly how assertAccountAccess already treats an untagged run everywhere else. A notice with no run
// is judged on the account its order named (runner.mjs noticeAccount), as list_outbox_events judges it.
export function ackEvent(args = {}, { scope } = {}) {
  const file = String(args.file || "");
  if (!file) throw new Error("ack_event: file is required (from list_outbox_events)");
  if (file !== basename(file) || !file.endsWith(".pending"))
    throw new Error("ack_event: file must be a bare *.pending name exactly as list_outbox_events returned it");
  // A watch notice is settled, never acknowledged: an acknowledgement would take it out of the outbox with no record of
  // whether it was sent. Refused on its name, before anything is read, so the answer says nothing about whether it exists.
  if (WATCH_PACKET.test(file))
    throw new Error("ack_event: a watch notice is settled by mark_sent { deliveryId, courier, claimToken, outcome, via } after claim_delivery with the send's evidence, never acknowledged");
  const p = join(config.outboxDir, file);
  const ABSENT = { ok: true, file, alreadyGone: true };   // the one answer a scoped caller may ever see for a foreign event
  if (!existsSync(p)) return ABSENT;
  if (Array.isArray(scope?.accounts) && !ackVisible(p, file, scope)) return ABSENT;
  rmSync(p, { force: true });
  return { ok: true, file, alreadyGone: false };
}

// Is this outbox event inside the scoped session's grant? Resolves the event's run EXACTLY as
// listOutboxEvents does — the JSON packet's `runId`, else the delivered marker's filename minus
// `.pending` — so the gate and the listing can never disagree about which run a file belongs to
// (a second, cleverer parser here would be a place for them to drift apart). Any failure to resolve
// is a refusal, never a pass.
function ackVisible(path, file, scope) {
  let runId = null;
  let packet = null;
  try {
    const raw = readFileSync(path, "utf8");
    try { packet = JSON.parse(raw); runId = packet?.runId ?? null; }
    catch { runId = file.replace(/\.pending$/, ""); }     // legacy delivered marker: agent-id text body, runId in the name
  } catch { return false; }                                // unreadable — fail CLOSED
  if (!runId) return packet ? accountVisible(scope, packet.account ?? null, packet.organisation ?? null) : false;
  const run = resolveRun(String(runId));
  if (!run) return false;
  try { assertAccountAccess(scope, runAccountKey(run), `outbox event "${file}"`, runOrganisation(run)); return true; }
  catch { return false; }
}

// mark_sent — the integrator's DELIVERY WRITE-BACK (docs/DELIVERY.md step 3) as an MCP verb: an agent
// integrator (whose file sandbox cannot reach the product's run dirs) confirms it sent the delivered
// packet. Writes the .sent idempotency guard + flips status.json sendPending + best-effort clears the
// outbox marker. IDEMPOTENT courier semantics: an already-.sent run returns ok+alreadySent (never an
// error — a retried courier must not treat its own success as failure).
//
// A FAILURE NOTICE SETTLES THROUGH THIS SAME DOOR, and until now it could not.
//
// When a run dies, the backstop lane deliberately gives the notice the same guaranteed treatment as a
// delivery ( T5): a code-authored packet, status.sendPending = true, and a `<runId>.pending` wake
// marker — "the failure NOTICE rides the SAME guaranteed lane as success delivery". The courier then sends
// it and calls mark_sent to settle, exactly as it does for a delivery.
//
// It threw. The packet it looked for was `_driver/delivery.json`, and a failed run has never had one — it
// has `_driver/failure.json`. So the courier's settle call errored, `.sent` was never written, sendPending
// stayed true, and outbox-backoff re-dropped the marker on its next sweep ("status.sendPending === true and
// no .sent" is precisely its re-arm condition). The client gets the same failure notice again, and again,
// until a person deletes the marker by hand. The lane built so a failure could never be silent instead made
// it impossible to quieten.
//
// So the packet is EITHER. Nothing else changes: the same .sent guard, the same atomic sendPending flip,
// the same idempotent marker cleanup. Delivery is checked first so a run that failed, was repaired and
// then delivered settles against its delivery — the newer, truer record of what the reader received.
export function markSent(args = {}, extra = {}) {
  if (args.deliveryId != null) {
    if (args.runId != null) throw new Error("mark_sent: pass runId for a run's packet or deliveryId for a watch notice, not both");
    return markWatchNoticeSent(args, extra);
  }
  if (!args.runId) throw new Error("mark_sent: runId is required (or deliveryId, for a watch notice)");
  const run = resolveRun(String(args.runId));
  if (!run) throw new Error(`mark_sent: run "${args.runId}" not found`);
  const owed = owedPacket(run.runDir);
  if (!owed)
    throw new Error(`mark_sent: run "${run.runId}" has no delivery or failure packet — nothing was pending a send`);
  // The settle itself (driver/send-settle.mjs) is shared with the route an install configures, so a send is settled
  // one way whichever sender made it. Its markers are cleared on the already-sent path too.
  if (sendSettled(run.runDir)) {
    clearSendMarkers({ run, askedId: args.runId, packetPath: owed.path });
    return { ok: true, runId: run.runId, alreadySent: true, note: "Already marked sent — outbox marker cleared (idempotent)." };
  }
  // SETTLING REQUIRES EVIDENCE (audit item 7, proven on a delivered run): the email was BLOCKED on the
  // send allowlist, yet the courier called mark_sent anyway — .sent was written with messageId:null, and
  // the .sent guard then suppressed every retry, so a metric or reader trusting .sent reported a delivery
  // that did not occur. A settle is a RECEIPT, not an intention: it carries the sent message's id, or an
  // explicit out-of-band attestation (a human-readable sentence saying how the packet actually reached
  // the reader — WhatsApp, a hand-off, a resend from a personal box) recorded VERBATIM in .sent so an
  // auditor reads exactly what the courier claimed. With neither, this refuses — the marker stays, the
  // outbox re-arms, and the send is still owed, which is the truth.
  const messageId = typeof args.messageId === "string" && args.messageId.trim() ? args.messageId.trim() : null;
  const attestation = typeof args.attestation === "string" && args.attestation.trim() ? args.attestation.trim() : null;
  if (!messageId && !attestation)
    throw new Error(`mark_sent: refusing to settle run "${run.runId}" without send evidence — pass messageId `
      + `(the sent email's id) or attestation (an explicit out-of-band statement of how the packet reached the reader, `
      + `recorded verbatim). If the send was blocked or failed, do NOT call mark_sent: leave the marker so the send stays owed.`);
  const { statusFlipped } = settleSend({ run, askedId: args.runId, evidence: { messageId, attestation }, via: "mcp/mark_sent" });
  return { ok: true, runId: run.runId, alreadySent: false,
    note: `.sent written${statusFlipped ? ", sendPending cleared" : " (status.json flip FAILED — the rollup settles from .sent)"}, outbox marker removed.` };
}

// Claim and settlement use the very same company gate. A foreign id looks exactly like an unknown one.
// The caller identity comes only from the authenticated scope. A courier name by itself proves nothing.
// A key issued for one person in one organisation is judged by that instead of its company list (access.mjs keyCarries):
// a test, which no claim lock looks at again, is judged as listing judges it, and a confirmation by the claim it holds,
// so a send under way still settles. Without that claim, a confirmation is judged as a claim is.
function reaches(scope, route, { tool, test, held }) {
  if (!scope?.watchFor) return seesEveryAccount(scope) || accountVisible(scope, route.account ?? null, route.organisation ?? null);
  const step = tool === "mark_sent" && held ? "settle" : test ? "list" : "claim";
  return keyCarries(scope.watchFor, { email: test ? route.to : route.email, account: route.account ?? null, organisation: route.organisation ?? null },
    { grants: step === "settle" ? null : grantsForPass(), step, test });
}

function watchDelivery(tool, args, scope) {
  authorize(scope, tool, args);
  const id = String(args.deliveryId ?? "");
  if (!/^[0-9a-f]{24}$/.test(id)) throw new Error(`${tool}: deliveryId is a watch notice's 24-character id, exactly as its packet carries it`);
  const notFound = new Error(`${tool}: no watch notice "${id}"`);
  const root = config.workspaceRoot;
  let receipt;
  try { receipt = loadWatchRecord(receiptFile(root, id)); } catch { throw notFound; }
  const record = receipt ?? deliveryTestOf(root, id);
  const route = receipt ? receipt.recipient : record;
  const courier = typeof args.courier === "string" ? args.courier.trim() : "";
  const caller = { sub: scope.sub, jti: scope.jti, courier, claimToken: args.claimToken };
  if (!route || !reaches(scope, route, { tool, test: !receipt, held: claimHeldBy(record, caller) })) throw notFound;
  if (!courier || courier.length > 100) throw new Error(`${tool}: courier is required and must be at most 100 characters`);
  return { id, root, test: !receipt, notFound, caller };
}

const pendingPacket = (name) => join(config.outboxDir, `${name}.pending`);
const removePacket = (name) => rmSync(pendingPacket(name), { force: true });

// A receipt can outlive a withdrawal or a move to quarantine. Require the current, matching packet as well.
function outboxHas(name, record, activityDeliveryId) {
  let packet;
  try { packet = readJson(pendingPacket(name)); } catch { return false; }
  return packetMatches(packet, record) && (activityDeliveryId == null ||
    (record.kind === "watch-activity" ? activityDeliveryId === record.id : matchesActivity(packet, record)));
}

// Activity is optional. A missing, disabled or changed section must never be
// acknowledged by a status-only claim or prevent delivery of that status.
function matchesActivity(packet, record) {
  return record.kind === "watch-status-changed" && !!record.activity?.id && !record.activity.disabled &&
    packet.activity?.deliveryId === record.activity.id && activityDigest(packet.activity) === record.activity.digest;
}

function packetMatches(packet, record) {
  const route = record.recipient ?? record;
  if (packet?.deliveryId !== record.id || packet.kind !== (record.kind ?? "watch-delivery-test")
      || packet.audience === "operator" || packet.account !== route.account
      || (packet.organisation ?? null) !== (route.organisation ?? null)) return false;
  if (record.kind === "watch-activity" && (typeof packet.title !== "string" || !packet.title.trim() ||
      !Array.isArray(packet.filings) || !packet.filings.length ||
      !packet.filings.every((f) => Array.isArray(f?.lines) && f.lines.length && Array.isArray(f.coverage)) ||
      activityDigest({ title: packet.title, filings: packet.filings }) !== record.activityDigest)) return false;
  if (!record.recipient) return packet.to === route.to && packet.recipient == null;
  return packet.recipient?.email === route.email && packet.to == null && packet.recipient.account === route.account
    && (packet.recipient.organisation ?? null) === (route.organisation ?? null);
}

export function claimDelivery(args = {}, { scope } = {}) {
  const { root, id, caller, test, notFound } = watchDelivery("claim_delivery", args, scope);
  const result = acquireDelivery(root, id, { test, caller, outboxHas, removePacket, activityDeliveryId: args.activityDeliveryId });
  if (result.withdrawn) {
    // Stop the same person's other watches in this company too, as the worker does on access loss.
    const now = new Date();
    const denied = (w) => recipientKey(w) === recipientKey(result.withdrawn);
    for (const { watch } of watchPairs(root).pairs)
      if (watch.state === "active" && denied(watch)) stopForLostAccess(root, watch, now);
    withdrawUnreachable(root, { now, removePacket, mayFollow: (w) => !denied(w) });
    return { ok: true, deliveryId: id, claimed: false };
  }
  if (result.unknown) throw notFound;
  if (result.busy) throw new Error("claim_delivery: the delivery record is busy. Do not send.");
  return result;
}

// One channel's report as given: the fields trimmed, an empty one absent.
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function markWatchNoticeSent(args = {}, { scope } = {}) {
  const { root, id, caller, test, notFound } = watchDelivery("mark_sent", args, scope);
  // Several channels of one send are reported together, so the notice is never offered to another collector between
  // them. The single form stays as it was; the two are never mixed, because a server without `outcomes` would read
  // the single fields of a mixed call alone.
  if (args.outcomes != null) {
    if (["outcome", "via", "messageId", "attestation"].some((k) => args[k] != null))
      throw new Error("mark_sent: pass outcomes, or a single outcome with via, not both");
    if (test) throw new Error("mark_sent: a delivery test takes one outcome with via");
    if (!Array.isArray(args.outcomes) || !args.outcomes.length || args.outcomes.some((x) => !x || typeof x !== "object"))
      throw new Error("mark_sent: outcomes lists each channel as { via, outcome, messageId, attestation }");
  }
  const outcomes = args.outcomes?.map((x) => ({ via: text(x.via), outcome: x.outcome ?? "sent", messageId: text(x.messageId), attestation: text(x.attestation) }));
  const outcome = args.outcome ?? "sent";
  if (!outcomes && !["sent", "failed", "uncertain"].includes(outcome)) throw new Error("mark_sent: outcome is sent, failed or uncertain");
  const via = text(args.via);
  if (!outcomes && !via) throw new Error("mark_sent: via is required for a watch notice: the channel it went through, such as email or whatsapp");
  const messageId = text(args.messageId);
  const attestation = text(args.attestation);
  const settle = test ? settleDeliveryTest : settleNotice;
  const res = settle(root, id, outcomes ? { outcomes, caller, removePacket } : { outcome, messageId, attestation, via, caller, removePacket });
  if (res.busy) throw new Error("mark_sent: the delivery record is busy. Retry the confirmation only.");
  if (res.unknown) throw notFound;
  if (res.refused) throw new Error(`mark_sent: ${res.refused}`);
  // Record the result first. A proof replay after a crash between these writes can still clean up the packet.
  const state = test ? res.settled.settled.outcome : res.settled.state;
  if (state === "sent" || state === "uncertain") removePacket(test ? testPacketName(id) : outboxName(res.settled));
  // `recorded` answers a report of several channels, and a single report whose outcome is not the notice's own state
  // (a channel that failed after another was sent); a single report answered as before carries none.
  const differs = res.recorded?.length === 1 && res.recorded[0].outcome !== state;
  return { ok: true, deliveryId: id, state, alreadySent: Boolean(res.alreadySent), ...(outcomes || differs ? { recorded: res.recorded ?? [] } : {}) };
}

// feed_context — late-bind the applicant + exclusions onto a run (the B5b binding the pipeline's pre-start
// bind reads from customer-bind.json).
export function feedContext(args = {}) {
  if (!args.runId) throw new Error("feed_context: runId is required");
  // REFUSED, NOT IGNORED. `instructions` wrote `_driver/fed-context.json` and nothing ever read it, so the
  // field is gone from this tool's schema. But the handler passes args straight through, so a lenient
  // caller's text would be dropped in silence while the call still answered ok — the same promise-with-no-
  // reader this removal exists to end. Refused before anything is written, so a mixed call writes nothing.
  if (args.instructions)
    throw new Error("feed_context: instructions is not accepted — what it wrote was read by nothing. Pass customer and/or exclusions[].");
  const run = resolveRun(String(args.runId));
  if (!run) throw new Error(`feed_context: run "${args.runId}" not found`);
  const wrote = [];
  if (args.customer || (Array.isArray(args.exclusions) && args.exclusions.length)) {
    const bind = {
      customer: args.customer ? String(args.customer) : null,
      exclusions: Array.isArray(args.exclusions) ? args.exclusions.map(String) : [],
      boundAt: new Date().toISOString(), source: "mcp/feed_context",
    };
    writeFileSync(run.P.customerBind, JSON.stringify(bind, null, 2) + "\n");
    wrote.push("customer-bind.json");
  }
  if (!wrote.length) throw new Error("feed_context: nothing to write — pass customer and/or exclusions[]");
  return { ok: true, runId: run.runId, wrote, note: "Late-bind written. Consumed by the pipeline's pre-start applicant bind (customer-bind.json) on the next claim/resume." };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// lib/runs.mjs — discover + resolve clearotron run-dirs (in-flight AND archived) across every agent workspace.
//
// Read-only. We MIRROR the driver's own status walk (progress.mjs `findStatusFiles`) here rather than
// importing it, so the MCP stays a pure additive consumer (no edit to the shared driver file the parallel
// skill work may also touch). Keep SKIP_DIRS in sync with progress.mjs if that walk ever changes.

import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { channelPackage } from "../../shared/permanent-install.mjs";   // — the check a reader is sent to, on this install's channel
import { config, paths, reportIdentityFor } from "./driver.mjs";
import { readJson, readJsonOrNull } from "../../driver/run-record.mjs";
import { walkRuns, queuedStep } from "../../driver/portal-runs.mjs";   // THE one walk of the runs, shared with the portal
import { batchMarkName } from "../../driver/mark-name.mjs";

/**
 * NOTHING TO READ IS NOT "NO RUNS", and the difference is what an assistant tells its user.
 *
 * With neither directory configured the enumeration looked in a default workspace that does not exist,
 * caught the error, and answered `[]` — so a coding agent that started this server from a fresh clone was
 * told, silently, that there are no searches, when the truth is that it was never pointed at any. This
 * names what is missing instead. It answers only when BOTH are true: the workspace variable is unset and
 * its default is absent, and no reports folder is set. A configured install, or one running on the default
 * workspace, lists exactly as before, and an empty list from either still means an empty list. PURE given
 * its inputs.
 */
// The three words the delivery gate decides in. They are engine vocabulary and never a rating.
const GATE_WORDS = new Set(["CLEAR", "CONDITIONAL", "BLOCKING"]);
/** A recorded outcome word read as a rating band, or null where it is the gate's decision. PURE. */
export const bandWord = (v) => {
  const w = String(v ?? "").trim();
  return w && !GATE_WORDS.has(w.toUpperCase()) ? w : null;
};

/**
 * The band a run recorded before `status.json` carried one: the verdict record's own `tier`. Read only
 * where the status has neither a band nor a band-shaped outcome word, so a current run costs no read.
 * Null where there is no record to read — an absence, never a guess. PURE of everything but the file.
 */
export function tierFromRecord(runDir) {
  if (!runDir) return null;
  try {
    const v = readJson(paths(runDir).verdict);
    const t = String(v?.tier ?? "").trim();
    return t || null;
  } catch { return null; }
}

// THE CHECK BOTH SENTENCES SEND A READER TO, ON THIS INSTALL'S CHANNEL. `npx clearotron doctor` fetches the
// stable, which on a beta reads the beta's install with the other channel's code.
const DOCTOR = `\`npx ${channelPackage()} doctor\``;

export function unreadableRunsReason({ workSet, workRoot, workExists, poolSet, workReadError = null }) {
  // A work folder that was named and is not there, or cannot be read, is said, never listed as empty.
  if (workSet && workReadError) {
    return `no searches can be read here: CLEAROTRON_WORK_DIR is ${workRoot}, which `
      + (workReadError === "ENOENT" ? "does not exist. " : `cannot be read (${workReadError}). `)
      + `${DOCTOR} prints where an install keeps them.`;
  }
  if (workSet || workExists || poolSet) return null;
  return `no searches can be read here: CLEAROTRON_WORK_DIR is unset and ${workRoot} does not exist, `
    + `and CLEAROTRON_REPORTS_DIR is unset. Set them to the install's directories — ${DOCTOR} `
    + "prints where an install keeps them, and mcp-server/CONNECT.md says how to connect this server.";
}

// Every workspace-<agent>/studio/clearance-search root under the live workspace root.


// Build a Run summary from a status.json path. runDir = its parent; location from the path (archive vs live).
function runFromStatus(runDir, s, agent) {
  if (!s || !s.slug || !s.codename) return null; // a torn/partial status.json is skipped, never thrown
  return {
    runId: s.runId ?? `${s.slug}-${s.date}-${s.codename}`,
    slug: s.slug, codename: s.codename, date: s.date,
    agent: s.agent ?? agent,
    // The BAND and the run's own composed sentence, never the delivery gate's word: `verdict` is
    // engine vocabulary (CLEAR / CONDITIONAL / BLOCKING) and stays in the run record.
    //
    // ONE FIELD, TWO LANES. The knockout lane records its BAND in `verdict` — "High", "Manageable" — and
    // every archived run of either lane has only that field, so the band is read from it where it is a
    // band and dropped where it is the gate's word. A clearance run recorded since 2026-09-20 carries
    // `tier` and needs no such reading.
    // THE BAND IS ALWAYS HERE, and the gate's word is not. Reading `bandWord` alone left a run recorded
    // before the band was written with NO band at all — `bandWord` answers null for a gate word — so an
    // assistant saw the gate's word and nothing beside it, which is the shape this whole item is about.
    // The verdict record holds the band for those runs, so it is read from there.
    state: s.state ?? null,
    tier: s.tier ?? bandWord(s.verdict) ?? tierFromRecord(runDir), caption: s.caption ?? null, url: s.url ?? null,   // the report's own conclusion, never a second summary (ruled 2026-09-22)
    markName: s.markName ?? null, ref: s.ref ?? null, classes: s.classes ?? null,
    stepN: s.stepN ?? null, stepLabel: s.stepLabel ?? null, stepTotal: s.stepTotal ?? null,
    failedStage: s.failedStage ?? null, reason: s.reason ?? null,
    resetsAt: s.resetsAt ?? null,   // rate-limit POSTPONE ONLY: cap-reset / auto-resume time (state === "postponed")
    recoveryResumesAt: s.recoveryResumesAt ?? null,   // recovery-park backoff clock (A4 split; state === "recovering")
    parkedKind: s.parkedKind ?? null,                 // state === "parked-for-human": why it was parked (grace-exit)
    terminalKind: s.terminalKind ?? null,             // state === "failed": why the run ended (invalid-artifact-loop | reclaim-exhausted | …)
    startedAt: s.startedAt ?? null, updatedAt: s.updatedAt ?? null, deliveredAt: s.deliveredAt ?? null,
    location: runDir.includes("/archive/") ? "archive" : "in-flight",
    runDir, status: s,
  };
}

// A client asks for a mark by its NAME. The stored slug is derived and usually prefixed
// ("tmpdemo2014knockoutsearch-venqori"), so a bare mark name matches no slug and an exact-slug filter
// answers a real account with an empty list — which an assistant then relayed to the owner as "no runs
// exist". `mark` is the name-shaped filter: case-insensitive, on a PART of the word, and
// over the mark name AND the slug, because a client may hold either. `slug` stays exact — enumerateRuns
// has driver consumers (status-snapshot.mjs, repair-digest.mjs) that pass a slug meaning that one run.
//
// AND OVER THE CLIENT'S NAME AND THE PROJECT'S, which is the same defect a second time. A lawyer asked
// for one client's recent searches by that client's name; every row matched the mark filter on nothing,
// the list came back empty, and the assistant answered that no such search existed — of work delivered
// to that client the same day. The note above records the first instance and fixed only the name the
// mark is filed under. A name-shaped question is asked with whichever name the asker holds, and for a
// firm acting for many clients that is the client's as often as the mark's.
//
// IT WIDENS WHAT IS FOUND, NEVER WHO MAY SEE IT. The account gate runs on the RESULT of the tool call
// (filterByAccounts), after this, so a scoped session naming another firm's client still receives
// nothing — the row is found here and dropped there, exactly as a row found by mark name always was.
function markMatches(run, mark) {
  const needle = String(mark).trim().toLowerCase();
  if (!needle) return true;
  const facts = runProfileFacts(run);
  return [run.markName, run.slug, facts.clientName, facts.projectName]
    .some((field) => String(field ?? "").toLowerCase().includes(needle));
}

// All runs (newest-first), optionally filtered by agent / state / slug / mark.
//
// `listed` asks for the run LIST, which leaves out a run retired from the portal's list (the pool's archive tags):
// retiring a run takes it out of discovery on both faces. Every other caller resolves runs, and a retired run stays
// readable by an already-authorised caller who names it, so links already sent keep working.
export function enumerateRuns({ agent, state, slug, mark, listed = false } = {}) {
  const runs = [];
  const walk = walkRuns({ poolRoot: listed ? config.poolRootOrNull : null, workspaceRoot: config.workspaceRoot, archive: true, orders: false });
  for (const { dir, agent: a, status } of walk.runs) {
    if (agent && a !== agent) continue;
    const r = runFromStatus(dir, status, a);
    if (!r) continue;
    if (state && r.state !== state) continue;
    if (slug && r.slug !== slug) continue;
    if (mark && !markMatches(r, mark)) continue;
    if (listed && (walk.retired.has(r.runId) || walk.retired.has(basename(dir)))) continue;
    runs.push(r);
  }
  const seen = new Set();
  return runs
    .sort((x, y) => String(y.updatedAt ?? "").localeCompare(String(x.updatedAt ?? "")))
    .filter((r) => (seen.has(r.runId) ? false : seen.add(r.runId)));
}

/**
 * THE ORDERS NO WORKER HAS CLAIMED YET, from the same walk the portal lists them from. A company that has just
 * ordered a search sees it here as the portal shows it: queued, waiting to start. Each carries its owner, so the
 * account gate drops another company's order exactly as it drops another company's run. Newest first.
 *
 * Read only for the run list: every run-addressed tool resolves runs, and an order is not one until it is claimed.
 */
export function queuedOrders({ agent, mark } = {}) {
  const walk = walkRuns({ workspaceRoot: config.workspaceRoot, queueDirs: config.queueDirs });
  const needle = String(mark ?? "").trim().toLowerCase();
  const out = [];
  for (const { lane, file, job, mtimeMs, ahead } of walk.queued) {
    const laneAgent = config.agentIdFromQueueDir(lane) ?? config.defaultAgent;
    if (agent && laneAgent !== agent) continue;
    const markName = batchMarkName(job.marks, typeof job.markName === "string" && job.markName ? job.markName : undefined) ?? null;
    const projectKey = typeof job.projectKey === "string" && job.projectKey ? job.projectKey : null;
    if (needle && ![markName, projectKey].some((v) => String(v ?? "").toLowerCase().includes(needle))) continue;
    const queuedAt = new Date(mtimeMs).toISOString();
    out.push({ runId: job.id ?? file.replace(/\.json$/, ""), agent: laneAgent, account: job.profileKey ?? "generic",
      organisation: typeof job.tenant === "string" && job.tenant ? job.tenant : null, markName, projectKey,
      product: typeof job.product === "string" ? job.product : null, ref: job.ref ?? null, classes: job.classes ?? null,
      queuedAt, step: queuedStep(walk.draining, ahead), searchesAhead: Number.isInteger(ahead) ? ahead : null });
  }
  return out.sort((a, b) => b.queuedAt.localeCompare(a.queuedAt));
}

// Resolve a run by full runId, else codename, else slug (newest match). Returns the Run + paths(P), or null.
export function resolveRun(idOrCodename) {
  if (!idOrCodename) return null;
  const all = enumerateRuns();
  const r =
    all.find((x) => x.runId === idOrCodename) ||
    all.find((x) => x.codename === idOrCodename) ||
    // The LEGACY delivery runId: "<slug>-<codename>", dateless — the form outbox markers and
    // delivery.json packets carried BEFORE 2026-07-30, while enumerateRuns' runId is the dated
    // pool id "<slug>-<date>-<codename>". Nothing resolved it, so the courier got "run not found"
    // for every delivery and fell back to guessing via list_runs — an observed 17-minute wake loop
    // and a 2-hour delay on 2026-07-19. As of 2026-07-30 every minting site writes the DATED
    // canonical form (charter P1 §3 — the split recurred as duplicate markers), so this arm now
    // exists for HISTORICAL packets/markers only. Keep it: old run dirs stay resolvable forever.
    all.find((x) => x.slug && x.codename && `${x.slug}-${x.codename}` === idOrCodename) ||
    all.find((x) => x.slug === idOrCodename) ||
    null;
  // `poolDir` beside `P`, because the run dir is only half of a delivered run. paths() is the CLEARANCE
  // run-dir table and it has no report-data entry at all: the published surfaces (report.html, report.md
  // for a knockout, and report-data.json for BOTH lanes) are written to <poolRoot>/<runId> by
  // publish/index.mjs and publish/knockout.mjs, which `P` cannot see. A consumer holding only `P` reads a
  // delivered knockout as a run with nothing on disk — see brief.mjs.
  // — poolRootOrNull, not poolRoot. The write side REFUSES when CLEAROTRON_REPORTS_DIR is unset; this is
  // a READ path, and an MCP face that threw here would turn "this box has no pool configured" into an
  // exception on a route that never writes. No pool ⇒ no poolDir ⇒ readReportData returns [], which
  // callers already treat as an absence rather than as an empty result.
  const poolRoot = config.poolRootOrNull;
  return r ? { ...r, P: paths(r.runDir), poolDir: poolRoot ? join(poolRoot, r.runId) : null } : null;
}

// The published client data files for a run: <poolRoot>/<runId>/report-data*.json, parsed, in name order.
//
// PLURAL ON PURPOSE. A single-mark run writes `report-data.json`; a MULTI-MARK knockout batch writes one
// file per name, `report-data-<slug>.json`, each carrying that name's own band and its own report URL
// (publish/knockout.mjs). A reader that stats the one filename returns "nothing published" for every
// batch of two or more names — which is the normal shape of a Knockout search, not an edge case.
//
// [] means NO DATA FILE, and callers must treat that as a finding rather than as an empty result: a run
// can legitimately have a report and no data file (publish stamps meta.reportSchema only when the write
// succeeded, and every run published before the file existed has none).
export function readReportData(run) {
  const poolRoot = config.poolRootOrNull;   // — read path: degrade to "no pool", never throw
  const dir = run?.poolDir ?? (run?.runId && poolRoot ? join(poolRoot, run.runId) : null);
  if (!dir) return [];
  let names = [];
  try { names = readdirSync(dir).filter((n) => /^report-data(-.+)?\.json$/.test(n)).sort(); } catch { return []; }
  const out = [];
  for (const n of names) { const d = readJsonOrNull(join(dir, n)); if (d && typeof d === "object") out.push(d); }
  return out;
}

// WHAT PRODUCT THIS RUN IS, resolved through the driver's registry at READ TIME — never a stored string.
//
// The run freezes its LEVEL (the product id) and nothing else: `_driver/search-policy.json`'s `level`, and
// report-data.json's `level.searchLevel`, are both that id. `reportIdentityFor` turns the id into today's
// name off the same registry row that chose the run's machinery, so the brief, the report masthead and the
// portal row cannot disagree, and a renamed product renames everywhere at once. Storing the NAME on a run
// record or a cache is the bug removed; the knockout data file's own `level.identity` is a rendered
// string and is deliberately NOT read here for the same reason.
//
// null = the registry cannot name this run's product (a level this build has never heard of, or a run
// older than the sidecar). Callers print NOTHING rather than a fallback name — a hardcoded fallback is
// how a knockout came to announce itself as a product it provably was not (renderKnockoutHtml in
// render-knockout.mjs).
export function productIdentityFor(run, docs = null) {
  try {
    const pol = readJson(paths(run.runDir).searchPolicy);
    const id = reportIdentityFor(pol).identity;
    if (id) return id;
  } catch { /* no frozen sidecar on this run — fall through to the published level id */ }
  for (const d of (docs ?? readReportData(run))) {
    const level = d?.level?.searchLevel;
    if (!level) continue;
    const id = reportIdentityFor(String(level)).identity;
    if (id) return id;
  }
  return null;
}

// GRANTS (INSTALL.md §8): a run's ACCOUNT is the customer profile frozen into it at start.
// The driver's freezeProfile writes `profileKey` (pipeline.mjs) — reading only `key` made EVERY real
// run untagged (null ⇒ invisible to scoped grants; fail-closed but wrong — Phase-3b review 2026-07-18,
// masked by a fixture that wrote the reader's shape instead of the sidecar's). Accept both, prefer the
// real field. null = pre-grants run or unreadable sidecar; the account gate makes null visible only to
// full-grant sessions.
export function runAccountKey(run) {
  try {
    const p = readJson(paths(run.runDir).profile);
    return p.profileKey ?? p.key ?? null;
  } catch { return null; }
}

// WHO THE RUN WAS FOR, from the sidecar the driver freezes at the start of every run. The engine has
// always known this — `runAccountKey` reads the same file to decide who may SEE a run — and no surface
// ever showed it, so a list of eight runs for two clients named neither.
//
// A SEPARATE READER RATHER THAN A REFACTOR of the two below. Those two are the access path: the grants
// tests pin them against the real frozen shape, the legacy `{key}` shape and the unreadable case, and
// this issue asks for a field on a row rather than a rewrite of who can see what. The cost is one more
// parse of a small file on the calls that ask for these facts.
//
// AN UNREADABLE SIDECAR IS ANSWERED, NOT OMITTED. A row with no client field reads as a run belonging
// to nobody in particular, which is how eight rows managed to say nothing about who they were for;
// `known: false` says the engine cannot tell, which is a different sentence and an actionable one.
export function runProfileFacts(run) {
  try {
    const p = readJson(paths(run.runDir).profile);
    const key = p.profileKey ?? p.key ?? null;
    return {
      known: true,
      account: key,
      clientName: typeof p.name === "string" && p.name ? p.name : null,
      projectKey: typeof p.projectKey === "string" && p.projectKey ? p.projectKey : null,
      projectName: typeof p.projectName === "string" && p.projectName ? p.projectName : null,
    };
  } catch {
    return { known: false, account: null, clientName: null, projectKey: null, projectName: null };
  }
}

// A Generic run's organisation, from the same frozen sidecar. Null for a company's run, for one filed
// before organisations existed, and for an unreadable sidecar — each of which the account gate treats as
// visible only to a full-grant session.
export function runOrganisation(run) {
  try {
    const p = readJson(paths(run.runDir).profile);
    return typeof p.organisation === "string" && p.organisation ? p.organisation : null;
  } catch { return null; }
}

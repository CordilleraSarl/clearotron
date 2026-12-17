#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// The flag snapshot — how the portal learns what the engine can actually run.
//
// ── THE PROBLEM THIS EXISTS FOR ──────────────────────────────────────────────────────────────────────
//
// Some flags change what a search DOES, and they live in the environment of the processes that run
// searches. portal-service is deliberately NOT one of those processes: its systemd unit carries no
// EnvironmentFile — the AUD-shadowing rule, written into the unit itself — because the portal must not
// inherit ambient secrets. The consequence is that every CLEAROTRON_* variable reads as unset inside the
// portal, and "unset" is indistinguishable from "off".
//
// This module is written to be run BY A PROCESS THAT HAS THE ENGINE ENVIRONMENT — the same environment
// the driver runs in — and to write down what it sees. Other services read the file.
//
// ── WHAT CHANGED, 2026-07-27 ────────────────────────────────────────────────────────────────────────
//
// This used to carry three ADMISSION kill switches (CLEAROTRON_KNOCKOUT_MODE, CLEAROTRON_JX_LANES,
// CLEAROTRON_RECIPES_MODE) as well, and `flagsFor` existed to feed them to gateResolvedPolicy so the portal
// would not grey out three depths that were in fact running. Those switches are retired: availability is
// now decided by BUILT and by the wired provider, in every process, with no environment involved. The
// workaround could only ever protect the callers someone remembered to wire — the ops-MCP was not one,
// and told clients three shipped depths were "not switched on".
//
// What remains here is the genuinely useful half, and the more dangerous half: the flags that change the
// OUTPUT of a search without refusing it. Nobody is told when one of those is off, which is exactly why
// a staff screen needs to be able to read them.
//
// ── WHAT IT DELIBERATELY DOES NOT DO ────────────────────────────────────────────────────────────────
//
// It writes an ALLOWLIST. Not "the environment", not "everything starting with CLEAROTRON_". A snapshot is
// a file on disk that a web service reads and may one day render, so its contents are a disclosure
// surface: no credential, no path, no port, no timeout, no gather tuning, no test-only variable. If a
// new switch needs to be visible, it gets added here on purpose.
//
// ── DEGRADATION IS THE POINT ────────────────────────────────────────────────────────────────────────
//
// A missing or stale snapshot must NEVER block the product. Unknown availability reads as AVAILABLE,
// the request falls through to the plan gate and then to run polling, and the user is told there rather
// than being unable to ask. Failing closed here would mean a file-read error takes the whole portal
// down — trading a rare wrong-greyed-out option for a total outage.

import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { BUILT } from "./search-policy.mjs";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";   // — one entry-point test, all spellings
import { readJson } from "./run-record.mjs";
import { installWebResearch } from "./web-research-install.mjs";   // the setting, read as the run door reads it

/**
 * How a flag's absence is felt by a user. This field is what stops the staff screen lying.
 *
 * `silent-output-change` — off means the output is different and NOBODY IS TOLD. These are the
 *                          dangerous ones, and the reason the distinction is recorded rather than
 *                          left for a reader to infer from a variable name.
 *
 * There is no longer a `clarify` tier: the three flags that refused a request outright were retired
 * (2026-07-27), so every flag this map ever held was one of the silent kind. The field is KEPT rather
 * than collapsed — it is how the NEXT flag is made to declare itself, and a flag that refuses honestly
 * should have to say so rather than be inferred from its name.
 */
/**
 * item 8 — THIS MAP IS EMPTY, AND THAT IS A CLAIM RATHER THAN AN ABSENCE.
 *
 * It held exactly four names and all four are deleted: the three `CLEAROTRON_JX_*` arms were default-OFF in
 * source and ON in production, and `CLEAROTRON_COMMONLAW_SPLIT` was a rollback switch that had been ON by
 * default since it landed, so its off setting selected a path no deployment ran. So the product
 * currently ships **no declared silent-output flag**, which is the state ADR-0002 was aiming at.
 *
 * THE SINGLE-MEMBER ASSEMBLY IS STILL THERE, and this file must not be read as saying otherwise — an
 * earlier draft of this comment said the path "no longer exists" and that was simply wrong. The SWITCH
 * is gone; two mechanical conditions still reach the assembly (a one-term grid, and a resume of a run
 * whose findings predate the split), each recorded on `ctx.clSplitDecision` and in
 * `_driver/common-law-path.json` with the reason that decided it. See the addendum to ADR-0002.
 *
 * The map is KEPT rather than deleted with its readers, because the readers are what make the next one
 * declare itself: `buildFlagSnapshot` writes `flagsDeclared` so a snapshot can say "tracks nothing" in
 * words, and `postureDelta` refuses to call an empty comparison agreement. An empty map with live
 * readers is a standing question; a deleted module is a question nobody asks again.
 */
const EFFECT = {};

/** The allowlist. Anything not named here is not in the snapshot, whatever it is. */
const EXPOSED = Object.keys(EFFECT);

/**
 * — the EUIPO posture, which is a MODE and a COUNT, never a credential.
 *
 * `EUIPO_ENVIRONMENT` picks sandbox or production, and the two answer about DIFFERENT REGISTERS —
 * separate deployments holding different corpora, not a thin copy and a full one.
 *
 * WHY THIS WAS ADDED (the original defect,): `gather-config.mjs` mapped the `register` tool group
 * to `["register","euipo"]`, so the EU tools were wired into every register stage on every instance,
 * credential-blind. An instance with no credentials could not authenticate them, which is not the same
 * as an instance pointed at the sandbox — and R1 disclosed exactly that, unprompted: "no EUIPO
 * cross-check was available in this run". The difference was invisible in every round report.
 *
 * WHAT CHANGED: the credential-blind attach is gone. EUIPO is a register PROVIDER now, selected
 * by `CLEAROTRON_DATABASE=euipo`, fail-closed on its credentials at preflight. So on a
 * paid-vendor deployment these two variables no longer affect a run at all, and on a EUIPO deployment
 * a missing credential aborts by name instead of degrading silently.
 *
 * THE SNAPSHOT STILL EARNS ITS PLACE, for a narrower reason: `EUIPO_ENVIRONMENT` decides WHICH EU
 * register a euipo-provider run searched, and a sandbox run that reads as a live one is the same class
 * of lie the original defect produced. Keep recording it.
 *
 * NOTE `PRODUCTION_POSTURE` below still describes production as it stands TODAY — the old build, where
 * these credentials fed the side tool. It is a factual record of a machine, so it is not edited ahead
 * of the deploy; re-read it after this ships.
 *
 * THE COUNT, NEVER THE VALUES. `credentials` is how many of the two OAuth variables are non-empty. A
 * snapshot is a file a web service reads and may render, so a credential must never reach it — and
 * "2 of 2 present" is the whole of what a reader needs to tell "pointed elsewhere" from "cannot
 * authenticate at all".
 */
const EUIPO_CREDENTIAL_VARS = ["EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"];

// Flags whose CODE default is ON (driver.config.mjs reads them as `(env || "on") !== "off"`). The
// snapshot must mirror the consumer's idiom or it reports "off" for a feature that is running —
// exactly the lie this file exists to prevent (observed for CLEAROTRON_COMMONLAW_SPLIT, 2026-07-22, which
// is now deleted). Empty today; the rule survives its last member because the next default-ON flag
// declared here needs it and would otherwise report backwards on its first run.
const DEFAULT_ON = new Set();

const truthy = (v) => ["1", "true", "yes", "on"].includes(String(v ?? "").trim().toLowerCase());

/**
 * Build the snapshot from an environment. PURE — pass it any object; it reads nothing else.
 *
 * `capturedAt` is supplied rather than read from the clock so this stays testable and so a caller can
 * stamp it from the same instant it stamps everything else.
 */
export function buildFlagSnapshot(env, { capturedAt, registerProvider = null, registerLabel = null, registerCanCount = null, registerTerritories = undefined, engine = undefined, providers = undefined, organisationRegisters = undefined }) {
  const flags = {};
  // Written unconditionally, true or false to a count: a reader must be able to tell "this snapshot
  // tracks no flags" from "this snapshot lost its flags", and `flags: {}` alone cannot say which.
  const flagsDeclared = EXPOSED.length;
  for (const name of EXPOSED) {
    const raw = env?.[name];
    flags[name] = {
      on: DEFAULT_ON.has(name)
        ? String(raw ?? "on").trim().toLowerCase() !== "off"
        : truthy(raw),
      // `set` distinguishes "explicitly off" from "never configured". They behave identically and read
      // very differently to a human deciding whether something is broken or just not switched on.
      set: raw != null && String(raw).trim() !== "",
      effect: EFFECT[name],
    };
  }
  // ── the one BUILT entry that is not a property of the build alone ─────────────────────────────────
  // Depth 2 is a count, and not every register provider can count (capabilities.countProbe "none" —
  // signa). BUILT says the machinery exists; it cannot say the ACTIVE provider will answer. Left
  // alone, the portal would offer the level from `built` and the engine would refuse it at the lane's
  // preflight — enforcement with no matching control over what OFFERS the option.
  //
  // The snapshot is the right place to reconcile them: it is written by a process that has the engine
  // environment AND knows which provider is wired, which is exactly the knowledge search-policy.mjs (a
  // pure leaf) cannot have. Passed IN rather than imported so this function stays pure.
  // `null` = the caller did not say ⇒ leave BUILT untouched (the degradation rule: unknown reads as
  // available, and the request falls through to the gate rather than being hidden).
  const built = { ...BUILT };
  if (built.registerProbe && registerCanCount === false) built.registerProbe = false;

  // WHO RUNS THE INSTALLATION'S WEB RESEARCH, read as the run door reads it. A service outside the engine environment
  // (the portal, the connector) cannot read the engine's setting, so it reads this. `invalid` is a yes or no and never
  // the value written: an operator's mistyped line may hold anything, a pasted key included, and this file is read by a
  // web service.
  const research = installWebResearch(env ?? {});
  return {
    capturedAt,
    webResearch: { service: research.service, chosen: research.chosen, invalid: Boolean(research.invalid) },
    // The build map. Env is meaningless without it: a level can be switched ON and still not exist,
    // and the two produce completely different conversations with a user.
    built,
    // WHICH register is wired, and whether it can count at all. Recorded because `built.registerProbe`
    // above is derived from it: a staff screen showing "Depth 2: not available" needs to be able to
    // say why, and "the register in use cannot count" is a different fix from "not built yet".
    //
    // `territories` is the composer display names this register can actually search — `null` for a
    // provider with no declared restriction, an array for one that enumerates, and ABSENT when the
    // writer could not work it out. Those three are different answers and the wire keeps them apart
    // all the way to the browser: absent must fail OPEN, because a snapshot written before says
    // nothing about coverage and must not grey out the territories a deployment has always offered.
    //
    // Display names, never office codes: `covered` is in each provider's own vocabulary (signa keys,
    // compumark codes) and `offices.translate` is a FUNCTION, so the office half cannot ride JSON.
    // register-coverage.mjs holds that argument in full.
    register: registerProvider
      ? {
        provider: registerProvider,
        // The register's own DISPLAY label ("Signa"), beside the key the engine switches on ("signa").
        // A door that names the register to a client must not print the key, and capabilities — where
        // the label lives — is a provider module this process may not be able to import. Same split as
        // `territories` directly below: the writer runs in the engine environment and resolves it once.
        // Omitted rather than guessed when the writer had none, and every reader falls back to the key.
        ...(registerLabel ? { label: registerLabel } : {}),
        canCount: registerCanCount,
        ...(registerTerritories === undefined ? {} : { territories: registerTerritories }),
      }
      : undefined,
    // EVERY REGISTER AN ORGANISATION CAN SEARCH ON, in the same three-way shape as `register` above, so a service with
    // no engine environment can say what an organisation's own register reaches and what it is called
    // (shared/organisation-register.mjs). Omitted when the writer did not say: every reader then fails open.
    ...(organisationRegisters === undefined ? {} : { registers: organisationRegisters }),
    // — WHAT THIS INSTANCE SEARCHES WITH. Built by config-inventory.mjs, which reads the driver's
    // own engine and provider tables; passed IN for the same reason `register` above is, so this stays
    // pure and the portal never imports driver.config through this file.
    //
    // OMITTED WHEN THE WRITER DID NOT SAY, and that third state is the one that ships the lie if it is
    // collapsed. Every snapshot written before has no `engine` and no `providers` key at all, and
    // every deployment is in that state until its driver next drains. Absent means THIS SNAPSHOT CANNOT
    // ANSWER; it must never render as "no providers are configured", which is what an empty array would
    // say and is the exact inversion of the fact. `registerTerritoriesFor` holds the same argument for
    // the same reason ("Never read as 'covers nothing'") and the readers here mirror it.
    ...(engine === undefined ? {} : { engine }),
    ...(providers === undefined ? {} : { providers }),
    // Which of the exposed flags the admission gate consults: NONE, since the kill switches were retired
    // (2026-07-27). The field is kept and emitted empty rather than dropped — readers already branch on
    // it (portal-config-view marks a row as a kill switch from this list), and `[]` is the truthful
    // answer. If a flag that refuses honestly is ever added back, it belongs in here.
    killSwitches: [],
    flags, flagsDeclared,
    // — mode and count only; see EUIPO_CREDENTIAL_VARS. `environment` mirrors the server's own
    // default so the snapshot says what the server WILL do, not what the variable happens to hold.
    euipo: {
      environment: String(env?.EUIPO_ENVIRONMENT ?? "").trim() || "sandbox",
      set: env?.EUIPO_ENVIRONMENT != null && String(env.EUIPO_ENVIRONMENT).trim() !== "",
      credentials: EUIPO_CREDENTIAL_VARS.filter((n) => String(env?.[n] ?? "").trim() !== "").length,
      of: EUIPO_CREDENTIAL_VARS.length,
    },
  };
}

/**
 * WHAT PRODUCTION RUNS. Read from the production unit's environment on 2026-08-04 with the owner's
 * authorisation, named variables only, and recorded.
 *
 * This is here so a check on ANY instance can say plainly how that instance differs from production
 * without reading production.
 *
 * THE FLAG HALF IS RETIRED, AND THIS RECORDS WHY, because the reason is the whole argument for
 * item 8. Three units shipped dark in the source, ran live in production, and — when this was first
 * written — had never once executed under test. `CLEAROTRON_JX_CONSUME=1` was the sharpest of them:
 * production's synthesis took an input no test run had ever produced. That is not a delta worth
 * reporting on every instance forever, it is a defect — and the fix was to delete the switches so the
 * source ships what production runs. `flags: {}` below is that fix having landed, not an omission.
 *
 * UPDATE THIS WHEN PRODUCTION CHANGES, and say on what it was read from. A stale expectation here
 * reports a delta that does not exist, which is the same class of lie as reporting none.
 */
export const PRODUCTION_POSTURE = {
  source: "production unit environment, read 2026-08-04 with owner authorisation; the flag half "
    + "retired 2026-08-20 when every switch it named was deleted",
  // The three it named are gone — deleted BECAUSE production ran them on while the source shipped them
  // off, which is the delta this block existed to expose. There is nothing left to differ about, and
  // saying that in an empty object beats leaving three names that no code reads.
  flags: {},
  euipo: { environment: "production", credentials: 2, of: 2 },
};

/**
 * How this snapshot differs from production. Returns one row per difference, `[]` when they agree, and
 * `null` when there is no snapshot to compare — which is NOT agreement and must not read as it. PURE.
 */
export function postureDelta(snapshot, expected = PRODUCTION_POSTURE) {
  if (!snapshot || typeof snapshot.flags !== "object") return null;
  const rows = [];
  // item 8 — AN EMPTY FLAG COMPARISON IS NOT AGREEMENT. With no flag declared on either side the
  // loop below runs zero times, and a caller reading `[]` would hear "this instance matches production"
  // when what happened is that nothing was checked. The EUIPO rows below are still real, so the answer
  // is a row rather than a null: the delta stays computable and says which half of it was vacuous.
  if (!Object.keys(expected.flags ?? {}).length) {
    rows.push({ what: "flags", here: Object.keys(snapshot.flags ?? {}).length, production: 0,
      effect: "no flag is declared on either side — the flag half of this comparison checked nothing, "
        + "which is not the same as finding no difference (all four were deleted)" });
  }
  for (const [name, want] of Object.entries(expected.flags ?? {})) {
    const here = snapshot.flags?.[name]?.on === true;
    if (here !== want) rows.push({ what: name, here, production: want, effect: snapshot.flags?.[name]?.effect ?? EFFECT[name] ?? null });
  }
  const e = snapshot.euipo ?? null;
  if (!e) rows.push({ what: "EUIPO_ENVIRONMENT", here: null, production: expected.euipo?.environment ?? null, effect: "snapshot predates the EUIPO block" });
  else {
    if (e.environment !== expected.euipo?.environment) rows.push({ what: "EUIPO_ENVIRONMENT", here: e.environment, production: expected.euipo.environment, effect: "silent-output-change" });
    if (e.credentials !== expected.euipo?.credentials) rows.push({ what: "EUIPO credentials", here: `${e.credentials} of ${e.of}`, production: `${expected.euipo.credentials} of ${expected.euipo.of}`, effect: "the EUIPO tools are wired either way and cannot authenticate without these" });
  }
  return rows;
}

/**
 * WHERE THIS CAPTURE DISAGREES WITH THE DEPLOYMENT READING IT.
 *
 * `postureDelta` above answers a different question — how a snapshot differs from PRODUCTION, against a
 * hardcoded expectation. This answers how it differs from the box it is being read on, which is the
 * question a staff member actually has in front of the capability page.
 *
 * WHY AN AGE IS NOT THE GUARD IT LOOKS LIKE. The snapshot's only writers were a run
 * and the launcher, so a deployment being CONFIGURED — which runs nothing by definition — holds a
 * capture that is stale for exactly as long as somebody is working on it, which is exactly when they
 * are looking at the page. Found live: the register provider was moved from signa to clarivate and every
 * service restarted onto it, and the page still said Signa. It was 26 hours old, so a banner happened to
 * appear and the owner asked. An hour earlier the same page would have shown the same wrong answer in
 * silence. "This capture says signa; this deployment is configured for clarivate" is actionable; "26
 * hours old" is not, and on a busy box it never fires at all.
 *
 * PURE, and it takes both sides as snapshots rather than reading anything: the caller decides what
 * "live" means, and a comparison that read its own second operand could not be tested against a
 * disagreement that does not exist on the machine running the test.
 *
 * Returns `[]` when they agree, one row per disagreeing field, and `null` when either side is missing —
 * which is NOT agreement. An absent capture and an agreeing capture are different facts and the caller
 * renders them differently.
 */
export function postureDisagreement(snapshot, live) {
  if (!snapshot || typeof snapshot !== "object") return null;
  if (!live || typeof live !== "object") return null;
  const rows = [];
  // HOW MANY FIELDS THIS COMPARISON COULD ACTUALLY SEE. Without it an empty result means two different
  // things — "five fields checked, all agree" and "nothing was comparable" — and they render the same.
  // That is the defect `postureDelta` already carries a row for one function above, and it arrives here
  // by the same route: a capture written before a field existed is SILENT about it, not agreeing.
  let compared = 0;
  const differ = (what, a, b, effect) => {
    // Absent on EITHER side is not a disagreement. A capture written before a field existed does not
    // disagree with a deployment that has it — it is silent about it, and reporting silence as conflict
    // would light this page up on every box the moment a new field ships.
    if (a === undefined || a === null || b === undefined || b === null) return;
    compared += 1;
    if (a !== b) rows.push({ what, capture: a, live: b, effect });
  };

  differ("register provider", snapshot.register?.provider ?? null, live.register?.provider ?? null,
    "the capture and this deployment name different registers — searches run against the deployment's, and this page is describing the other one");
  differ("engine", snapshot.engine?.id ?? null, live.engine?.id ?? null,
    "silent-output-change — a different engine answers differently and nobody is told");
  differ("billing mode", snapshot.engine?.billing?.mode ?? null, live.engine?.billing?.mode ?? null,
    "what a run costs, and who it is billed to");
  // THE FIELD THAT DECIDES WHETHER A SEARCH CAN START, and the one this comparison could not see.
  //
  // The configuration page reads the LIVE posture and the New clearance screen reads this capture, so a
  // box where they differ on this one boolean draws a green Engine row on one screen while the other
  // replaces its start button with "no search engine is attached". That is not a hypothetical: it is
  // what an outside user photographed, and he gave up on the product because the greener screen looked
  // more authoritative. Both readings were correct about their own question and nothing compared them.
  //
  // Worse than silence, before this line: `disagrees` came back `[]` — which this page renders as "the
  // last run ran under this same configuration". The one field they actually disagreed on was not in the
  // comparison, so the page positively affirmed agreement while the two surfaces contradicted each other.
  // STRINGS, NOT THE BOOLEANS THEMSELVES. Every other row here compares names and modes, so the browser
  // contract parses `capture` and `live` with `asString` — handed `false` it yields null, and the row
  // would reach the page with its two values blank and only the effect sentence left. The words are also
  // the better answer for a reader: "found" against "not found" says it without a legend.
  const found = (v) => (v === true ? "found" : v === false ? "not found" : null);
  differ("engine program", found(snapshot.engine?.binaryPresent), found(live.engine?.binaryPresent),
    "whether a NEW search can start — the services, when they last started, and this deployment do not agree "
    + "that the engine program can be found, so one screen offers a search the other refuses. Restart the "
    + "services so they look again; if they still disagree, `clearotron doctor` says which side to fix and how");

  // Flags: compare only names BOTH sides declare, for the same reason `differ` skips absent values —
  // a build that adds a flag must not read as every older capture disagreeing with it.
  for (const [name, f] of Object.entries(snapshot.flags ?? {})) {
    const here = live.flags?.[name];
    if (!here) continue;
    differ(`flag ${name}`, f.on === true, here.on === true, f.effect ?? EFFECT[name] ?? null);
  }

  differ("EUIPO environment", snapshot.euipo?.environment ?? null, live.euipo?.environment ?? null,
    "silent-output-change — sandbox and production answer differently and nobody is told");

  // NOTHING COMPARABLE IS NOT AGREEMENT, and it must not return the same `[]` that agreement does.
  // A caller reading a bare empty array would tell a staff member this capture matches their box when
  // what happened is that no field on it could be checked at all.
  if (compared === 0) {
    return [{ what: "the comparison itself", capture: null, live: null,
      effect: "no field on this capture could be compared with this deployment — it predates every "
        + "field this check knows how to read, so it is not evidence that they agree" }];
  }
  return rows;
}

/** Where the snapshot lives. Beside the pool, so it shares the pool's lifecycle and backup. */
export function snapshotPath(poolRoot) {
  return join(poolRoot, "_state", "clearance-flag-snapshot.json");
}

/**
 * Read a snapshot. Returns null for missing, unreadable or malformed — every failure is the same
 * answer, because the caller's response to all of them is identical: degrade to available.
 */
export function readFlagSnapshot(poolRoot) {
  // — an empty/null pool root is `config.poolRootOrNull` saying "no pool is configured on this
  // machine", and it gets the same answer as a missing file: null. It is stated rather than left to
  // `join()` throwing into the catch below, because the two are the same fact and only one of them
  // reads as intentional.
  if (!poolRoot) return null;
  try {
    // The file's pre-rename name is read when the new one is not there yet, so an upgraded install does
    // not read as "no snapshot" until its first write under the new name.
    const legacy = join(poolRoot, "_state", "prelim-flag-snapshot.json");
    const raw = readJson(existsSync(snapshotPath(poolRoot)) || !existsSync(legacy) ? snapshotPath(poolRoot) : legacy);
    if (!raw || typeof raw !== "object" || typeof raw.flags !== "object") return null;
    return raw;
  } catch {
    return null;
  }
}

// `flagsFor(snapshot)` lived here until 2026-07-27. It shaped the snapshot into the `flags` object
// `gateResolvedPolicy` wanted, and its missing-snapshot answer was a Proxy that said "1" to everything —
// fail-open, so a portal could never be unable to start a search because a file was absent. It is gone
// because no gate reads flags any more. The staff config screen reads `snapshot.flags` directly.

/**
 * The build map shaped for `productAvailability({ built })`.
 *
 * A missing snapshot degrades to the module's own BUILT: unknown availability reads as AVAILABLE, and
 * the request falls through to the gate. The snapshot's map is preferred when present because it is the
 * only one that knows whether the deployment's register can count (see buildFlagSnapshot) — a service
 * outside the engine environment cannot work that out from its own import.
 */
/**
 * Who runs the installation's web research, as the snapshot saw it: `{ service, chosen, invalid }`. `service` is "own",
 * "perplexity" or null; null with `chosen: false` is an installation that names no service, and null with `invalid: true`
 * one whose setting names none. Every search is refused in both. NULL FOR A SNAPSHOT TAKEN BEFORE THE FIELD EXISTED:
 * not known, and never read as "no service".
 */
export function webResearchFor(snapshot) {
  const w = snapshot?.webResearch;
  if (!w || typeof w !== "object" || Array.isArray(w)) return null;
  const service = w.service === "own" || w.service === "perplexity" ? w.service : null;
  return { service, chosen: w.chosen === true, invalid: w.invalid === true };
}

/** Whether the register wired to THIS deployment can take a filing count. Null = unknown, and unknown
 *  must not be read as "cannot": productAvailability only splits the cause on an explicit false. */
export function registerCanCountFor(snapshot, register = undefined) {
  if (register !== undefined && register !== (snapshot?.register?.provider ?? null)) return registerViewFor(snapshot, register).canCount;
  const v = snapshot?.register?.canCount;
  return typeof v === "boolean" ? v : null;
}

/**
 * One register's coverage, label and counting as the snapshot recorded them for organisations
 * (`registers`), in the readers' three-way shapes: territories `undefined` and label `null` when the snapshot does not
 * say, which fails open exactly as for the installation's register. PURE.
 */
export function registerViewFor(snapshot, register) {
  const r = register && snapshot?.registers && typeof snapshot.registers === "object" ? snapshot.registers[register] : null;
  if (!r || typeof r !== "object") return { territories: undefined, label: null, canCount: null };
  const t = !("territories" in r) ? undefined : r.territories === null ? null : Array.isArray(r.territories) ? r.territories.filter((n) => typeof n === "string") : undefined;
  return { territories: t, label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : register, canCount: typeof r.canCount === "boolean" ? r.canCount : null };
}

/**
 * Which composer territories the wired register can search. THREE answers, and a caller that
 * collapses any two of them has the bug this function exists to prevent:
 *
 *   `null`      — no declared restriction. Every territory stays offerable.
 *   `[...]`     — exactly these, in composer display names.
 *   `undefined` — the snapshot does not say. FAIL OPEN: an older writer, or a provider whose
 *                 capabilities threw. Never read as "covers nothing".
 *
 * The trap is `covered ?? []`, which turns both "unrestricted" and "unknown" into "nothing" and offers
 * a client zero territories on a production deployment. It is written down at
 * the `covered` entry of CAPABILITIES in providers/corsearch/src/capabilities.js as well: "Never read as
 * 'covers nothing'".
 */
export function registerTerritoriesFor(snapshot, register = undefined) {
  if (register !== undefined && register !== (snapshot?.register?.provider ?? null)) return registerViewFor(snapshot, register).territories;
  if (!snapshot?.register || !("territories" in snapshot.register)) return undefined;
  const v = snapshot.register.territories;
  if (v === null) return null;
  return Array.isArray(v) ? v.filter((n) => typeof n === "string") : undefined;
}

/**
 * The wired register's DISPLAY label, for a sentence a client reads — `null` when the snapshot does not
 * carry one, which every snapshot written before this shipped does not.
 *
 * FALLS BACK TO THE PROVIDER KEY rather than to nothing: a door that names the register is better off
 * saying "signa" than saying nothing at all, and the caller decides whether a key is good enough to
 * print. It is deliberately NOT title-cased on the way out — "uspto-local" title-cased is worse prose
 * than the key, and inventing a display name is the provider module's job, not this reader's.
 */
export function registerLabelFor(snapshot, register = undefined) {
  if (register !== undefined && register !== (snapshot?.register?.provider ?? null)) return registerViewFor(snapshot, register).label;
  const l = snapshot?.register?.label;
  if (typeof l === "string" && l.trim()) return l.trim();
  const p = snapshot?.register?.provider;
  return typeof p === "string" && p.trim() ? p.trim() : null;
}

/**
 * What this instance searches. THREE answers, exactly as `registerTerritoriesFor` above:
 *
 *   an object   — the writer said, and this is what it said.
 *   `null`      — THE SNAPSHOT DOES NOT SAY. A snapshot written before, or none at all.
 *
 * There is no "nothing is configured" answer here, and that is the point: a fully unconfigured instance
 * still produces a `providers` ARRAY, every row of it saying `configured: false`. Null is not that. A
 * reader that renders null as an empty list tells a staff member the instance has no providers when what
 * happened is that nobody asked — the failure this whole file exists to prevent, one field over.
 */
export function engineFor(snapshot) {
  const e = snapshot?.engine;
  return (e && typeof e === "object" && !Array.isArray(e)) ? e : null;
}

export function providersFor(snapshot) {
  return Array.isArray(snapshot?.providers) ? snapshot.providers : null;
}

/**
 * ── — CAN THIS DEPLOYMENT READ CASE LAW AT ALL? ─────────────────────────────
 *
 * The owner ordered the one product that declares it needs case law, and first heard of the lane in the
 * finished report: "it was NOWHERE in setup … neither was it flagged when selecting the report in the
 * new clearance screen."
 *
 * A READER, in the file every snapshot reader already imports, so the portal can answer it without an
 * engine environment — the same split `registerCanCountFor` and `registerTerritoriesFor` are here for.
 *
 * THREE ANSWERS AND THEY ARE NOT TWO. `null` is "the snapshot does not say", which is every snapshot
 * written before this shipped and every box whose writer has not run since; it must NOT render as "no
 * case-law source", which would put a warning on a working deployment. `true` means at least one source
 * is enrolled. `false` means the snapshot listed the sources and none of them is.
 *
 * ENROLLED IS NOT REACHABLE. The owner's own report says `CONNECTION_CLOSED` on a source that was set
 * up. Nothing readable from a snapshot can promise a live server, and the sentence this feeds says only
 * what a `false` here justifies: that the lane is dark on this box.
 */
export function caseLawReadyFor(snapshot) {
  const rows = providersFor(snapshot);
  if (!rows) return null;
  // ── ONLY THE ROWS THAT ARE AN ANSWER TO THE QUESTION ───────────────────────────────────────────
  //
  // `enrolment: "oauth"` are the sources somebody has to sign in to. EUR-Lex reads through the engine's
  // own fetch tool and is therefore always `configured: true`, so a plain "any configured case-law row"
  // would report EVERY deployment as ready and the warning this feeds would never fire — on the exact
  // box it was written for. Measured before it shipped, not after.
  const caseLaw = rows.filter((r) => r?.key === "caselaw" && r?.enrolment === "oauth");
  // An older snapshot carries provider rows and no case-law ones at all. That is "does not say", not
  // "none configured" — the distinction the three-state rule above exists for.
  if (!caseLaw.length) return null;
  return caseLaw.some((r) => r.configured === true);
}

export function builtFor(snapshot) {
  const b = snapshot?.built;
  return (b && typeof b === "object" && !Array.isArray(b)) ? { ...BUILT, ...b } : { ...BUILT };
}

/** True when the snapshot is older than `maxAgeMs`. Staleness is shown, never acted on. */
export function isStale(snapshot, { now, maxAgeMs = 24 * 60 * 60 * 1000 }) {
  if (!snapshot?.capturedAt) return true;
  const t = Date.parse(snapshot.capturedAt);
  return !Number.isFinite(t) || now - t > maxAgeMs;
}

// ── the writer ───────────────────────────────────────────────────────────────────────────────────────
// Run as a oneshot from a unit that DOES have the engine environment:
//     node driver/flag-snapshot.mjs
// Wire it into the restart step. A snapshot that only refreshes when somebody remembers is a snapshot
// that will one day describe a configuration nobody is running any more.
/**
 * Write the snapshot for THIS process's environment, and answer where it went.
 *
 * — EXPORTED, because `bin/start.mjs` is the one first-run entry that can write one. The portal
 * deliberately has no engine environment (it says so three times in its own header), so it can only
 * READ a snapshot; and until this was callable, nothing on a fresh install wrote one at all — no
 * runtime caller outside this module and its tests, and neither `bin/start.mjs` nor `bin/example.mjs`
 * touched it. So the install where naming the mode matters most was the one where the portal's only
 * channel answered `engine: null`.
 *
 * `quiet` suppresses the operator lines below; a launcher prints its own one-liner instead of four.
 */
// `env` and `poolRoot` are seams, not configuration. A SUPERVISOR knows the install it just created;
// this writer otherwise learns it only from `process.env`, which is true for `clearotron start` because
// it writes and reads a `.env` — and FALSE for the demo, which deliberately writes no secrets and no
// paths anywhere. The demo's children were handed the install through `childEnv`
// while this call, in the parent, still read an environment nothing had set: `config.poolRoot` threw by
// name, no snapshot was written, and the portal's configuration page answered "cannot be read from
// here" for exactly the first-time visitor the paragraph below names. Defaults keep every existing
// caller reading `process.env` and `config.poolRoot` as before.
/**
 * THIS DEPLOYMENT'S POSTURE, DERIVED AND NOT WRITTEN.
 *
 * Exactly the derivation `writeFlagSnapshot` performs, minus the write — factored out so the capability
 * page's disagreement check and the writer cannot drift into two answers about what "live" means. A
 * second copy of this derivation would be a second authority on the deployment's configuration, which is
 * the class of defect the snapshot exists to remove rather than to add to.
 *
 * Callable from the portal because the portal HAS the engine environment: one configuration per server
 * box, ruling 2026-08-26, `EnvironmentFile=%h/.env` on every unit. Its result is for COMPARISON
 * only — see portal-config-view.mjs on why the page still renders the capture and never this.
 */
export async function livePosture({ env = process.env } = {}) {
  const { warnRetiredEnv } = await import("../shared/env-aliases.mjs");
  warnRetiredEnv();
  const { REGISTER_PROVIDER } = await import("./driver.config.mjs");
  const { capabilitiesFor } = await import("./register-capabilities.mjs");
  const canCount = (() => { try { return capabilitiesFor(REGISTER_PROVIDER).countProbe !== "none"; } catch { return null; } })();
  const label = (() => { try { return capabilitiesFor(REGISTER_PROVIDER).label ?? null; } catch { return null; } })();
  const { coveredTerritoryNames } = await import("./register-coverage.mjs");
  const territories = await (async () => { try { return await coveredTerritoryNames(capabilitiesFor(REGISTER_PROVIDER)); } catch { return undefined; } })();
  const { engineInventory, providerInventory } = await import("./config-inventory.mjs");
  // THE WEB-RESEARCH SETTING AS THIS PROCESS'S SETTINGS FILES HOLD IT, when its own environment has none: a unit started
  // before the worker wrote the line (web-research-upgrade.mjs), or a choice setup wrote to the command line's file
  // only, is read here as the worker reads it, so a screen reading this snapshot agrees with the order check.
  const { withWebResearchFromFiles } = await import("./web-research-files.mjs");
  const researchEnv = withWebResearchFromFiles(env);
  // Each register an organisation can be given, worked out the same way as the installation's.
  const { ORGANISATION_REGISTERS } = await import("../shared/organisation-register.mjs");
  const organisationRegisters = {};
  for (const id of ORGANISATION_REGISTERS) {
    let caps = null;
    try { caps = capabilitiesFor(id); } catch { continue; }
    const covered = await (async () => { try { return await coveredTerritoryNames(caps); } catch { return undefined; } })();
    organisationRegisters[id] = { label: caps.label ?? id, canCount: caps.countProbe !== "none", ...(covered === undefined ? {} : { territories: covered }) };
  }
  return buildFlagSnapshot(researchEnv, {
    capturedAt: new Date().toISOString(), registerProvider: REGISTER_PROVIDER, registerLabel: label, registerCanCount: canCount,
    registerTerritories: territories,
    engine: engineInventory(env), providers: providerInventory(env), organisationRegisters,
  });
}

export async function writeFlagSnapshot({ quiet = false, env = process.env, poolRoot = null } = {}) {
  // ── — THE NAMES AN INSTALLER ACTUALLY TYPES, TRANSLATED BEFORE ANYTHING CAPTURES THEM ────────
  //
  // MEASURED, not inferred. On 2026-08-20, with `.env.example`'s own spellings and nothing else set:
  //
  //     CLEAROTRON_REPORTS_DIR=… CLEAROTRON_DATABASE=corsearch node driver/flag-snapshot.mjs
  //     Error: CLEAROTRON_REPORTS_DIR is not set, and it has NO default.
  //
  // No snapshot was written at all. The same environment spelled `CLEAROTRON_*` wrote one naming corsearch.
  //
  // The cause is a gap in `shared/env-local.mjs`'s entry list, not in the translation: `applyEnvAliases`
  // runs ungated, but only inside processes that IMPORT env-local, and env-local is imported by the
  // declared CLI entries alone. This file is started directly by `prelim-driver.service` ExecStartPost
  // and was never declared one — so on a deployment that followed `.env.example`, every variable this
  // writer and driver.config read was invisible to it.
  //
  // IT FAILED SILENTLY, which is why it survived: that ExecStartPost carries a `-` prefix ("a snapshot
  // failure must never fail the drain"), so the crash was swallowed on every drain and the only symptom
  // was a staff config page reading "Configuration cannot be read from here" forever.
  //
  // FIXED HERE RATHER THAN BY DECLARING THIS A CLI ENTRY, deliberately. env-local is imported for its
  // side effect at module top, and this file is a LIBRARY to portal-service, door-gates, dev-portal and
  // the MCP server — so that import would apply the translation, and env-local's `.env` read, inside
  // five processes that neither want it nor were measured for it. Applying the aliases inside the isMain
  // block reaches exactly the process that needs them and no other.
  //
  // THREE MORE PROGRAMS ARE STILL BLIND, and this fixes only its own: profile-service, the client MCP
  // http server and the oauth bridge's warm server are all unit-started and undeclared too.
  // carries them, with the measurement — profile-service silently reads the BUNDLED demo profile store
  // instead of the customer one — and the missing guard that would stop a fifth appearing.
  //
  // BEFORE driver.config, and that ordering is load-bearing: `REGISTER_PROVIDER` is a module-top capture
  // (REGISTER_PROVIDER declared in driver.config.mjs), so a translation applied after this import
  // would report success and change nothing — the failure env-local's own header measures.
  const { config } = await import("./driver.config.mjs");
  // THE DERIVATION LIVES IN `livePosture`, and this calls it rather than repeating it. Everything the
  // long comment above describes — the ordering against driver.config's module-top capture, the two
  // degradations on an unknown provider id, the deliberately UNCAUGHT engine/provider inventories — is
  // in that function and applies unchanged here. Two copies of it would be two answers to "what is this
  // deployment configured for", which is precisely the condition this file exists to detect.
  const snap = await livePosture({ env });
  // `??` and not `||`: `config.poolRoot` THROWS by name when unset, so the short-circuit is what
  // keeps a caller that supplied its own pool from paying for the getter's refusal.
  const path = snapshotPath(poolRoot ?? config.poolRoot);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(snap, null, 2));
  if (quiet) return { path, snapshot: snap };
  const on = Object.entries(snap.flags).filter(([, f]) => f.on).map(([n]) => n);
  // The provider line names what is MISSING rather than what is present: the drain's journal is where
  // an operator looks after a run came out thin, and "perplexity: PERPLEXITY_API_KEY" is the answer.
  const gaps = snap.providers.filter((p) => !p.configured)
    .map((p) => `${p.provider ?? p.key}: ${p.missing.join(" + ") || "not selected"}`);
  process.stderr.write(
    `[flag-snapshot] wrote ${path}\n`
    + `[flag-snapshot] on: ${on.length ? on.join(", ") : "(none)"}\n`
    + `[flag-snapshot] built: ${Object.entries(snap.built).map(([k, v]) => `${k}=${v}`).join(" ")}\n`
    + `[flag-snapshot] engine: ${snap.engine.id}${snap.engine.known ? "" : " (UNKNOWN to this build)"}`
    + ` · billing ${snap.engine.billing.mode}${snap.engine.binaryPresent ? "" : " · BINARY NOT FOUND"}\n`
    + `[flag-snapshot] providers missing: ${gaps.length ? gaps.join(", ") : "(none)"}\n`,
  );
  return { path, snapshot: snap };
}

const isMain = isEntrypoint(import.meta.url);
if (isMain) await writeFlagSnapshot();

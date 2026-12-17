// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// run-choices.mjs — the engine and the register a run started on, frozen in the run so a resume keeps them.
//
// Both used to be read from the environment at every activation and recorded nowhere. A run parked on one engine
// and resumed after the machine's setting changed carried on under the other, and nothing in its record said so.
// The choice is now written once, when the run starts, and belongs to the run from then on:
//
//   - a later change to the machine's setting applies to new runs only;
//   - a resumed run keeps its recorded engine, and one this driver cannot serve is refused by name rather than
//     swapped for the machine's default;
//   - a run with no record is left without one. Nothing here writes a record for a run that has already started,
//     because that would date today's setting back to a start nobody recorded.
//
// The record holds the two names and the run's Urgent decision, nothing else. Each name must name an engine this driver
// ships or a register it knows, and the decision is two booleans and a fixed word (engine/speed.mjs), so no other
// string (a credential included) can be written into it.
//
// WHOSE REGISTER. A run ordered for an organisation also records that organisation and whose credential serves its
// register (`key`: the organisation's own, the free registers', or the installation's; shared/organisation-register.mjs).
// Every place that calls the register reads those two from here, so a run decided on an organisation's register never
// falls back to the installation's. A run recorded before them reads as the installation's, which is what it ran on.
//
// A LEAF: it reads the shipped-engine table, not the engine registry. The jurisdiction lanes' turn runner reads the
// record, tool servers reach that runner, and the registry would bring both engine adapters and every setting they
// read into each tool server's imports. The registry's `engineForRun` serves a run's turns from this record.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { driverDir, ensureDriverDir } from "../../shared/driver-dir.mjs";
import { ENGINE_BINARIES, PROVIDERS, REGISTER_PROVIDER, activeProvider } from "../driver.config.mjs";
import { WEB_RESEARCH_BEFORE_THE_SETTING, WEB_RESEARCH_SERVICES } from "../web-research-names.mjs";
import { KEY_OWNERS } from "../../shared/organisation-register.mjs";
import { allRegisterCredentials, paidRegisterCredentials, registerEnvForRecord } from "../register-keys.mjs";

export const RUN_CHOICES_FILE = "run-choices.json";

const nameOf = (v) => (v == null ? null : String(v).trim().toLowerCase() || null);

/**
 * Write the run's engine and register, once. A record already on disk is never rewritten: the call answers
 * with what is there and `written: false`, so a cold start that is retried keeps its first choice.
 * `register` is null when the machine has none set; that is recorded as it was, not guessed.
 * `research` is the web-research service the run's door admitted (web-research.mjs); null records that the installation
 * chose none, which a Knockout runs without; left out, nothing is recorded about it.
 */
export function recordRunChoices(runDir, { engine, register, urgent = null, research, organisation = null, key = null }) {
  const held = readRunChoices(runDir);
  if (held.state !== "none") return { written: false, ...held };
  const e = nameOf(engine), r = nameOf(register), w = research == null ? null : nameOf(research);
  const researchKey = research === undefined ? {} : { research: w };
  const owner = ownerOf({ organisation, key });
  if (key != null && !owner) throw new Error(`run-choices: "${key}" is not whose key serves a register (${KEY_OWNERS.join(", ")})`);
  if (owner?.key === "organisation" && !r) throw new Error("run-choices: an organisation's own key serves a register, and none was named");
  if (w !== null && !WEB_RESEARCH_SERVICES.includes(w))
    throw new Error(`run-choices: "${w}" is not a web-research service (${WEB_RESEARCH_SERVICES.join(", ")})`);
  if (!e || !Object.hasOwn(ENGINE_BINARIES, e))
    throw new Error(`run-choices: "${e}" is not an engine this driver ships (${Object.keys(ENGINE_BINARIES).join(", ")})`);
  if (r !== null && !Object.hasOwn(PROVIDERS, r))
    throw new Error(`run-choices: "${r}" is not a register this driver knows (${Object.keys(PROVIDERS).join(", ")})`);
  const u = urgentOf(urgent);
  ensureDriverDir(runDir);
  const p = driverDir(runDir, RUN_CHOICES_FILE);
  writeFileSync(`${p}.tmp`, JSON.stringify({ schema: 1, engine: e, register: r, ...(owner ?? {}), ...(u ? { urgent: u } : {}), ...researchKey }, null, 2) + "\n");
  renameSync(`${p}.tmp`, p);
  return { written: true, state: "recorded", engine: e, register: r, ...(owner ?? {}), ...(u ? { urgent: u } : {}), ...researchKey };
}

/** The organisation and key owner in the one shape the record holds, or null for neither. PURE. */
function ownerOf({ organisation = null, key = null } = {}) {
  const k = key == null ? null : String(key);
  if (k === null) return null;
  if (!KEY_OWNERS.includes(k)) return null;
  const o = organisation == null ? null : String(organisation).trim() || null;
  if (o !== null && !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(o)) return null;
  return { organisation: o, key: k };
}

/**
 * The Urgent decision in the one shape the record holds (engine/speed.mjs urgentDecision), or null for none or for
 * anything else. A record that predates the decision, or holds one in another shape, runs at standard speed: nothing
 * here parks or fails a run over its speed. PURE.
 */
function urgentOf(u) {
  if (!u || typeof u !== "object" || typeof u.ordered !== "boolean" || typeof u.fast !== "boolean") return null;
  const reason = u.reason == null ? null : String(u.reason);
  if (reason !== null && !/^[a-z-]{1,40}$/.test(reason)) return null;
  return { ordered: u.ordered, fast: u.ordered && u.fast, reason };
}

/** The run's recorded Urgent decision, or null for a run with no record or none in it. PURE but for the read. */
export function urgentForRun(runDir) {
  const rec = readRunChoices(runDir);
  return rec.state === "recorded" ? rec.urgent ?? null : null;
}

/**
 * The web-research service a run keeps: the one it recorded (null where it recorded that none was chosen), Perplexity
 * for a run recorded before the service was (WEB_RESEARCH_BEFORE_THE_SETTING: it ran there), and null for a run with no
 * readable record, which the caller meets with the installation's setting as before. PURE but for the read.
 */
export function researchForRun(runDir) {
  const rec = readRunChoices(runDir);
  return rec.state === "recorded" ? (Object.hasOwn(rec, "research") ? rec.research : WEB_RESEARCH_BEFORE_THE_SETTING) : null;
}


/**
 * What the run recorded: `{ state: "recorded", engine, register, urgent?, research? }`, `{ state: "none" }` for a run
 * that has no record, or `{ state: "unreadable", detail }` for one whose record does not read back as the two names.
 * A research value that names no service is unreadable: it is never read as either service.
 */
export function readRunChoices(runDir) {
  if (!runDir) return { state: "none" };
  const p = driverDir(runDir, RUN_CHOICES_FILE);
  if (!existsSync(p)) return { state: "none" };
  let o;
  try { o = JSON.parse(readFileSync(p, "utf8")); }
  catch (err) { return { state: "unreadable", detail: `does not parse: ${String(err?.message ?? err).slice(0, 200)}` }; }
  const engine = nameOf(o?.engine), register = nameOf(o?.register);
  if (!engine) return { state: "unreadable", detail: "names no engine" };
  if (o?.register != null && typeof o.register !== "string") return { state: "unreadable", detail: "its register is not a name" };
  const urgent = urgentOf(o?.urgent);
  const research = o?.research == null ? null : nameOf(o.research);
  if (o?.research != null && !WEB_RESEARCH_SERVICES.includes(research)) return { state: "unreadable", detail: "its web-research service is not one this driver knows" };
  // WHOSE KEY: a value that names no owner is unreadable, never read as the installation's; that reading would be the
  // one road from an organisation's run to the installation's register.
  const owner = o?.key == null ? null : ownerOf({ organisation: o.organisation, key: o.key });
  if (o?.key != null && !owner) return { state: "unreadable", detail: "its register's key owner is not one this driver knows" };
  if (owner?.key === "organisation" && !register) return { state: "unreadable", detail: "it names an organisation's own key and no register" };
  return { state: "recorded", engine, register, ...(owner ?? {}), ...(urgent ? { urgent } : {}),
    ...(research ? { research } : Object.hasOwn(o ?? {}, "research") && o.research === null ? { research: null } : {}) };
}

/**
 * A resumed run whose recorded engine or register this process cannot serve.
 *
 * It is a PARK, not a failure. It is raised before any check spends anything and before the run's markers are cleared,
 * so the run keeps every stage it finished, and `dependency` names what it waits for. The pipeline holds the run until
 * a process that serves the recorded choice resumes it. There is no deadline, and the run is never moved to the
 * machine's choice. `run` is the run's identity, because this is raised before the pipeline holds one.
 *
 * `kind` is one of:
 *   register        this runner cannot serve the run's register: a credential or a capability it needs is missing here;
 *   engine          this driver has no adapter for the run's engine;
 *   engine-program  the run's engine program is not installed here;
 *   engine-sign-in  the run's engine refused a turn for a configuration fault (signed out, no key);
 *   research        this runner cannot serve the run's web-research service (web-research.mjs, webResearchCapability).
 */
export const RUN_CHOICE_KINDS = Object.freeze(["register", "engine", "engine-program", "engine-sign-in", "research"]);
export class RunChoiceUnavailable extends Error {
  constructor({ kind, recorded, machine = null, detail = null, run = null }) {
    if (!RUN_CHOICE_KINDS.includes(kind)) throw new Error(`RunChoiceUnavailable: unknown kind "${kind}"`);
    const what = kind === "register" ? `the ${recorded} register`
      : kind === "research" ? (recorded === "own" ? "the AI program's own web search" : `the ${recorded} web research`) : `the ${recorded} engine`;
    const why = kind === "register" || kind === "research" ? "this runner cannot serve it"
      : kind === "engine" ? "this driver has no adapter for it"
      : kind === "engine-program" ? "its program is not installed here"
      : "it cannot take a turn here";
    // THE PLAIN STATUS AND HOW IT RESUMES, AND NOTHING ELSE (design, 2026-11-28). The door's own words, which can carry an
    // administrator's command such as a sign-in, stay in `dependency.detail`: the park's marker and the run's log.
    super(`run ${run?.codename ?? "(unnamed)"} started on ${what}, and ${why}. It is parked with its work kept, and resumes on ${what}.`);
    this.name = "RunChoiceUnavailable";
    this.dependency = { kind, recorded, machine, detail: detail == null ? null : String(detail).slice(0, 300) };
    this.run = run;
    // For the park's own record, as the rate-limit park writes its two lines: what it waits for, and what ends the wait.
    this.waitingOn = `${what}, which this run started on (${why})`;
    this.resolvedBy = kind === "register" || kind === "research"
      ? `${what}'s credentials and capabilities set for this runner, on this build; the run resumes where it stopped`
      : `${what} made available to this runner (installed and signed in), on this build; the run resumes where it stopped`;
  }
}

/**
 * Which recorded choice this process cannot serve, before anything is checked or spent, or null. The engine is
 * unservable here only when no adapter is registered for it; a missing program or sign-in is found by the engine doors.
 * The register is not decided here: a recorded register is served wherever this runner holds what it needs, whatever
 * the machine's default, and the register's own door finds out (`registerEnvFor`, steps/open-run.mjs). PURE.
 */
export function unservedChoice(recorded, { engineRegistered }) {
  if (recorded?.state !== "recorded") return null;
  if (!engineRegistered) return { kind: "engine", recorded: recorded.engine, machine: null };
  return null;
}

/**
 * The environment the register's door checks for this run: a copy of `env` naming the run's recorded register, or `env`
 * itself for a run with no record or one that started with none set. A copy, so one run's register never changes the
 * process environment every concurrent run shares. PURE.
 */
export function registerEnvFor(recorded, env = process.env) {
  if (recorded?.state !== "recorded" || !recorded.register) return env;
  // A RUN ON AN ORGANISATION'S REGISTER is checked with that organisation's settings alone (register-keys.mjs): its own
  // key, or the free registers' access, and never the installation's credential for the same register.
  const base = ownedByOrganisation(recorded) ? registerEnvForRecord(recorded, { env }).env : env;
  return { ...base, CLEAROTRON_DATABASE: recorded.register };
}

/** Whether a run's register was decided for an organisation: its own key, or the free registers it was assigned. PURE. */
export function ownedByOrganisation(recorded) {
  return recorded?.state === "recorded" && (recorded.key === "organisation" || recorded.key === "free");
}

/**
 * The register door a run meets: null where it skips the door, else `{ env, parks }`. `env` is what the door checks
 * (`registerEnvFor`), and `parks` says a refusal parks the run rather than failing it, which it does only for a
 * recorded register that is not the machine's. A run whose record fetches are injected (an offline replay) skips the
 * door. So does a Knockout on the machine's own register, as it always has; a Knockout recorded on another register
 * meets the door, because its counts and filings are that register's. PURE.
 */
export function registerDoor(recorded, { machineRegister = null, knockout = false, fetchesInjected = false, env = process.env } = {}) {
  if (fetchesInjected) return null;
  const differs = recorded?.state === "recorded" && Boolean(recorded.register) && recorded.register !== (machineRegister ?? null);
  // AN ORGANISATION'S REGISTER is never compared by name with the machine's: the same register on the installation's
  // key is somebody else's account. It meets the door on its own settings, a Knockout's included, and a refusal on a
  // resume never parks it waiting for the machine (`organisation`: the caller lets it run on and disclose the outage).
  const owned = ownedByOrganisation(recorded);
  if (knockout && !differs && !owned) return null;
  return { env: registerEnvFor(recorded, env), parks: differs && !owned, ...(owned ? { organisation: true } : {}) };
}

/**
 * The register that serves this run: the one it recorded when it started, or the machine's for a run with no record or
 * one that started with none set, whatever the machine's default is now. It is the one place a run's register is
 * decided. A recorded register this runner cannot serve parks the run at the register's door before any stage. PURE
 * but for reading the record.
 */
export function registerForRun(runDir) {
  const rec = readRunChoices(runDir);
  return rec.state === "recorded" && rec.register ? rec.register : (REGISTER_PROVIDER ?? null);
}

/** The register the run recorded, or null for a run with no record or one that started with none set. PURE but for the read. */
export function recordedRegister(runDir) {
  const rec = readRunChoices(runDir);
  return rec.state === "recorded" && rec.register ? rec.register : null;
}

/**
 * The register adapter for a run's register (`ctx.register`), or the machine's when none is named: the one way a place
 * that reads a register for a run asks for its adapter. A name this driver does not know throws, as `activeProvider` does.
 */
export function registerAdapter(register = null) {
  if (!register) return activeProvider();
  const a = PROVIDERS[register];
  if (!a) throw new Error(`[register-provider] unknown register "${register}". Known: ${Object.keys(PROVIDERS).join(", ")}`);
  return a;
}

/**
 * The register adapter a run's own calls go through: `registerAdapter` for the run's register, and for a run on an
 * organisation's register, each call handed that organisation's settings (register-keys.mjs `registerEnvForRecord`),
 * opened at the call. The one way the driver calls a register for a run. Reading the record at the call, rather than
 * carrying settings on the run's context, means no copy of the context can lose them and fall back to the
 * installation's credential.
 */
export function runRegisterAdapter(ctx) {
  const runDir = ctx?.run?.runDir ?? ctx?.paths?.runDir ?? null;
  const rec = readRunChoices(runDir);
  const adapter = registerAdapter(ctx?.register ?? (rec.state === "recorded" ? rec.register : null));
  if (!ownedByOrganisation(rec)) return adapter;
  const bound = { ...adapter };
  for (const [name, fn] of Object.entries(adapter)) {
    if (typeof fn !== "function") continue;
    bound[name] = (arg, callCtx = {}, ...rest) => fn.call(adapter, arg, { ...(callCtx ?? {}), env: registerEnvForRecord(rec).env }, ...rest);
  }
  return bound;
}

/**
 * A register tool server's own settings, settled from its run's record before the provider reads any: `env` is the
 * server's process environment, changed in place. The run comes from `CLEAROTRON_BAND_RUN_DIR`, which every server
 * started for a run is given (gather-config.mjs).
 *
 *   a run on an organisation's register   every register credential the server inherited is taken out, then its
 *                                         organisation's own key is put in, opened now, or the free registers'
 *                                         access is kept alone (register-keys.mjs `registerEnvForRecord`);
 *   a record that cannot be read          every register credential is taken out, so the server refuses rather
 *                                         than guess whose account it searches;
 *   any other run                         nothing changes: the installation's register, as before.
 *
 * Returns whose credential the server was left with, for a test; the key is never in the answer.
 */
export function settleServerCredentials(env = process.env) {
  const runDir = String(env.CLEAROTRON_BAND_RUN_DIR ?? "").trim() || null;
  const rec = runDir ? readRunChoices(runDir) : { state: "none" };
  if (rec.state !== "unreadable" && !ownedByOrganisation(rec)) return { owner: "install" };
  const own = rec.state === "unreadable" ? { env: {}, opened: false } : registerEnvForRecord(rec, { env });
  for (const name of allRegisterCredentials()) {
    if (own.env[name] !== undefined) env[name] = own.env[name];
    else delete env[name];
  }
  return { owner: rec.state === "unreadable" ? "unreadable" : rec.key, opened: own.opened };
}

/**
 * The environment a run's AI program starts from: `base` itself, except on a run whose register was decided for an
 * organisation, where every paid register's credential is taken out first. The installation's paid keys then never
 * reach the program, nor the tool servers that inherit from it, on a run that is not the installation's. The free
 * registers' access stays, which a run on them is served with. An organisation's own key is never added here: only its
 * register's tool server opens it (`settleServerCredentials`). A copy; `base` is not changed. PURE but for the read.
 */
export function programEnvFor(runDir, base = process.env) {
  const rec = runDir ? readRunChoices(runDir) : { state: "none" };
  if (!ownedByOrganisation(rec)) return base;
  const out = { ...base };
  for (const n of paidRegisterCredentials()) delete out[n];
  return out;
}

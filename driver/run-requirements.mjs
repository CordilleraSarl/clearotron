// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// run-requirements.mjs — what a clearance needs from its environment, in ONE place.
//
// ── THE OUTCOME THIS EXISTS TO STOP ─────────────────────────────────────────────────────────────────
//
// A lawyer ordered a Knockout search on a fully configured install that had delivered a real report an
// hour earlier. It failed at the first stage with `CLEAROTRON_DATABASE is not set`, and what reached the
// client was: "stopped before it finished, and nothing was delivered. Clearotron has been notified and
// will follow up." Nobody had been notified — the box has no outbox.
//
// The only difference between that run and the delivered one was HOW THE PRODUCT WAS STARTED.
// `clearotron start` hands its children the supervisor's own environment by inheritance.
// `clearotron start --background` installs user units that read `%h/.env` with
// `CLEAROTRON_NO_ENV_FILE=1`, which severs that inheritance — so only what the supervisor WRITES
// survives. It wrote the paths and the door secrets. It did not write the register, its credential, the
// research key, the engine or the engine path: everything that makes a clearance possible.
//
// ── ONE AUTHORITY, TWO USES, AND THAT IS THE WHOLE DESIGN ───────────────────────────────────────────
//
// The same list composes the unit environment and guards it. A composer and a checker written
// separately are two opinions about what a run needs, and they drift in the direction that hurts: the
// checker passes because it asks for less than the composer forgot.
//
// ── DERIVED, NEVER RE-LISTED — AND THE TABLES ARE HANDED IN ─────────────────────────────────────────
//
// Which credential a register needs is the wizard's register table (`bin/onboard.mjs` PROVIDERS, the
// SELECTION table an operator picks from — not `driver.config.mjs`'s adapter table of the same name,
// which is keyed differently and carries a different field). Which binary an engine needs is
// `ENGINE_BINARIES[…].env`. Both already exist and are already what the wizard and the doctor read; a
// hand-written copy here would be a third opinion that goes stale the first time a provider gains a
// credential — silently, because a shorter list passes.
//
// They are PARAMETERS rather than imports, and that is deliberate: this module lives under `driver/`
// and the register table lives in a CLI entry point, so importing it would point the driver at `bin/`.
// The caller already holds both tables legitimately. Same shape, and the same reason, as
// `liveRunDirs(studioRoots)` taking its roots rather than reading config.
//
// ── AND THE LINE BETWEEN "REFUSE" AND "SAY SO", WHICH IS A PRODUCT DECISION AND NOT A TIDY ONE ──────
//
// A guard that refuses on everything a run COULD want turns working installs into dead ones. Measured
// against the product's own behaviour rather than assumed:
//
//   BLOCKING — without these nothing runs at all, in any product. The register and its credential (the
//     driver throws by name at the first stage), the engine and the binary it drives, and the pool the
//     report is written into. This is the set whose absence produced the outcome at the top of this file.
//     And what the billing word needs, because the run door refuses without it before any turn: under
//     `cloud` the switch of the cloud it pays through (or the gateway address), under `api-key` the
//     engine's key; and the billing word itself, whenever the run door refuses the way it is set.
//
//   NARROWING — `PERPLEXITY_API_KEY`. Its absence does NOT crash a run and does not deliver a false
//     notice: the three clearance searches carry the common-law grid and cannot switch it off, so they
//     refuse AT PREFLIGHT, honestly, before anything is spent — and a Knockout search still runs and
//     discloses the half it skipped. Refusing to start over it would take a box that can legitimately
//     serve Knockout searches and stop it serving anything, which is a worse client outcome than the one
//     this module was written to fix. It is carried into the environment like everything else and named
//     to the operator; it is not a reason to refuse.
//
// The split is about what the CLIENT receives, not about how important a value feels.
//
// ── AND WHEN EACH ONE IS ASKED FOR, WHICH IS A SECOND AXIS AND NOT THE SAME ONE ─────────────────────
//
// Ruling 2026-09-06, in session: "someone can install and select key later so it should still
// start." So a hosted install comes up with no register configured — the doors answer, the portal
// answers, and the box is a working install waiting for one value.
//
// THE PROTECTION MOVES; IT DOES NOT GO AWAY. What F41 cost was never the refusal, it was a run that
// died at its first stage and told a client "Clearotron has been notified" on a box that notified
// nobody. That outcome is impossible whether the refusal lands at start or at order time, and only one
// of the two also bricks an install somebody is halfway through configuring.
//
//   at:"start"   the value START ITSELF WRITES. Absent, this process failed to do its own job, and the
//     units it is about to place would read a file missing something no operator was ever asked for.
//     Refusing here is refusing over OUR bug, and there is nothing for a reader to go and set.
//
//   at:"order"   the value an OPERATOR supplies — the register, its credential, the engine and the
//     binary it drives, and what the billing word needs (above). Absent, the install is not finished.
//     The doors come up and every run is refused AT ORDER TIME, before a stage dispatches and before
//     anything is spent, naming what is missing.
//
// The axis is on the ROW, not in the caller, for the reason the whole module exists: a start that
// decides for itself which names are its own and a runner that decides separately are two opinions
// about one list, and they drift in the direction where the second asks for less.

import { RESEARCH_PROBLEM_REMEDY, RESEARCH_PROBLEM_WORDS, WEB_RESEARCH_ADMIN_SENTENCE, WEB_RESEARCH_SETTING, WEB_RESEARCH_SUBMITTER_SENTENCE } from "./web-research-names.mjs";   // — who runs the web research, carried beside its key, and the owner's words for none
import { installWebResearch, webResearchCapability } from "./web-research-install.mjs";   // — the setting read as the run door reads it, and whether its route can run here
import { BILLING_MODES, CLOUD_SWITCH, CLOUD_SETTINGS, CLOUD_CREDENTIAL_CHECK, billingMode, cloudsSwitchedOn, resolveAuthMode } from "./engine/auth.mjs";   // — the billing row asks the one resolver which ways an engine can be paid for, and the cloud rows read its own lists

/** The pool a report is written into. Named once; the supervisor already writes it. */
export const POOL_ENV = "CLEAROTRON_REPORTS_DIR";
/** The register selection, and the engine selection. */
export const REGISTER_ENV = "CLEAROTRON_DATABASE";
export const ENGINE_ENV = "CLEAROTRON_AI";
/** Narrowing, never blocking — see the header. */
export const RESEARCH_ENV = "PERPLEXITY_API_KEY";
/** The settings that decide WHICH cloud a Claude turn goes to: each cloud's switch, and the gateway address.
 *  Any one of them answers the cloud billing word; start compares all of them against the services' file. */
export const CLOUD_ROUTES = Object.freeze([...Object.values(CLOUD_SWITCH), "ANTHROPIC_BASE_URL"]);

/** WHEN a blocking value is asked for. `START` is what `clearotron start` writes itself; `ORDER` is what
 *  an operator configures, and its absence refuses a RUN rather than an install. See the header. */
export const START = "start";
export const ORDER = "order";

const val = (env, name) => String(env?.[name] ?? "").trim();

// THE WAYS AN ENGINE CAN BE PAID FOR, AS THE BILLING ROW SAYS THEM. The row named all three for every engine,
// and Codex refuses a cloud account (engine/auth.mjs, resolveAuthMode), so a Codex install was offered a way
// to pay its run door refuses.
const PAY_WORDS = Object.freeze({ subscription: "subscription", "api-key": "API key", cloud: "cloud account" });

/**
 * The billing words `engineId` can be paid by, in BILLING_MODES order: each one asked of the resolver, the
 * one authority on it, with what that word needs set (the engine's key for `api-key`, a cloud's switch for
 * `cloud`), so a word the resolver accepts only when its settings are present is not read as refused. An
 * import of a leaf with no imports of its own, so this module stays pure.
 */
export function payWays(engineId, engine = {}) {
  return BILLING_MODES.filter((mode) => {
    const env = { [engine.authEnv ?? "CLEAROTRON_AI_BILLING"]: mode,
      ...(mode === "api-key" && engine.apiKeyEnv ? { [engine.apiKeyEnv]: "set" } : {}),
      ...(mode === "cloud" ? { [CLOUD_SWITCH.vertex]: "1" } : {}) };
    try { resolveAuthMode({ engineName: engineId, env }); return true; } catch { return false; }
  });
}

/**
 * A billing refusal from the run door, in words that carry no value. Every refusal names settings and the
 * billing word, except the one for a word that is not a billing mode, which quotes the word as it is set;
 * that quote is replaced by the setting's name. PURE. Any other message comes back unchanged.
 */
export function billingRefusalWords(message) {
  return String(message ?? "").replace(/^([A-Z][A-Z0-9_]*)=[\s\S]*? is not a billing mode/, "$1 is set to a word that is not a billing mode");
}

/**
 * Every environment name this box's configuration says a clearance needs, with the reason each one is
 * there and whether its absence blocks or narrows.
 *
 * Takes the environment rather than reading `process.env`, because both callers have a DIFFERENT
 * environment in hand: the composer has the supervisor's, and the guard has the one it just wrote into
 * the unit file. A function that read the ambient environment would answer about neither.
 *
 * PURE, apart from the engine resolver a caller passes in `tables.resolveEngine` (see the engine row).
 */
export function runRequirements(env = {}, { registers = [], engines = {}, defaultEngine = null, resolveEngine = null } = {}) {
  const out = [];
  // What each row is about, for the words an install's operator is shown (whatIsMissing): set before each part below.
  let about = "store";
  const push = (name, blocking, why, at = ORDER) =>
    out.push({ name, blocking, why, at, about, present: Boolean(val(env, name)) });

  // WRITTEN BY START ITSELF, so its absence is this product's fault and not a reader's — see the header.
  push(POOL_ENV, true, "the directory a finished report is written into — without it a run has nowhere to deliver", START);

  // ── THE REGISTER, AND ITS CREDENTIALS FROM THE PROVIDER'S OWN ROW ────────────────────────────────
  const register = val(env, REGISTER_ENV);
  about = "register";
  push(REGISTER_ENV, true, "the register a search reads — the driver refuses by name at the first stage when it is unset, and there is no default");
  const spec = (registers ?? []).find((p) => p.id === register);
  if (spec) {
    about = "credentials";
    for (const k of spec.credentials ?? [])
      push(k, true, `required by the ${spec.id} register — a run cannot verify a registry citation without it`);
    // OPTIONAL ON THE PROVIDER'S OWN TERMS: an absent one narrows the offices searched and the run
    // DISCLOSES what it could not reach. Carried, named, never blocking.
    for (const k of spec.optionalCredentials ?? [])
      push(k, false, `${spec.id} runs without it and discloses the offices it cannot reach as deferred coverage`);
  }
  // A register naming no adapter is not this module's refusal to make — `requireRegisterProvider` owns
  // that sentence and says it better. What is reported here is only that the NAME is set.

  // ── THE ENGINE, AND THE BINARY IT DRIVES ─────────────────────────────────────────────────────────
  about = "ai";
  push(ENGINE_ENV, true, "which reasoning engine runs the stages");
  const engineId = val(env, ENGINE_ENV) || defaultEngine || "";
  const engine = (engines ?? {})[engineId];
  if (engine?.env) {
    about = "program";
    push(engine.env, true, `the path to the ${engine.vendor} CLI this engine drives — a stage cannot dispatch without it`);
    // FOUND IS WHAT COUNTS, NOT SET. A program on this environment's PATH, or the copy installed with
    // Clearotron, needs no path written anywhere, and asking only whether the variable was set refused an
    // install whose engine the run door would have started. The resolver arrives through the tables, like
    // everything else this module knows about the install; a caller that passes no resolver gets the
    // variable's own answer, which is all it can see. The module's one import is engine/auth.mjs, for the
    // billing row below: a driver leaf with no imports of its own, pure, and the one authority on which
    // billing words an engine takes, so importing it keeps this module pure and reaches nothing in `bin/`.
    const row = out[out.length - 1];
    if (!row.present && typeof resolveEngine === "function") {
      try { row.present = Boolean(resolveEngine(engineId, { env })?.resolved); } catch { /* not found is not present */ }
    }
  }
  if (engine?.authEnv) {
    about = "payment";
    const ways = payWays(engineId, engine);
    const said = ways.map((m) => PAY_WORDS[m]);
    push(engine.authEnv, false, `how the engine is paid for — ${said.length > 1 ? `${said.slice(0, -1).join(", ")} or ${said.at(-1)}` : said[0]}; `
      + `unset means the subscription, and the adapter refuses before spending if the ${ways.includes("cloud") ? "key or cloud account" : "key"} it names is absent`);
    const billingRow = out[out.length - 1];
    const billingRows = out.length;
    const word = billingMode(env);
    const refused = "without it the engine refuses every search before spending";
    // ── THE KEY, WHEN THE WORD IS `api-key` ──────────────────────────────────────────────────────────
    //
    // The same defect as the cloud below, one billing word over: the word travelled to the services' file
    // and the key did not, so the run door refused every search after intake ("api-key but
    // ANTHROPIC_API_KEY is not set"), while start and doctor reported nothing. Blocking at order time, like
    // the switch: an operator's value, and the run door's own refusal without it.
    if (word === "api-key" && engine.apiKeyEnv && ways.includes("api-key"))
      push(engine.apiKeyEnv, true, `the key ${engine.authEnv}=api-key bills every turn to — ${refused}`);
    // ── THE LONG-LIVED SIGN-IN, WHEN THE WORD IS THE SUBSCRIPTION ────────────────────────────────────
    //
    // Setup captures it on a machine that cannot complete a sign-in, which is the server a background
    // install runs on, and the program reads it from its environment. Carried when set and never asked
    // for: a machine signed in through the program itself needs none.
    const tokenEnv = engine.headless?.tokenEnv;
    if (word === "subscription" && tokenEnv && val(env, tokenEnv))
      push(tokenEnv, false, `the long-lived sign-in the ${engine.vendor} CLI uses for the subscription on a machine it cannot sign in on; carried as set, and not asked for`);
    // ── A CLOUD ACCOUNT, AND THE SETTINGS THAT REACH IT ──────────────────────────────────────────────
    //
    // The billing word travelled and the cloud did not. A machine set up to pay through a cloud account and
    // started as background services wrote CLEAROTRON_AI_BILLING=cloud into the services' file and none of
    // the cloud's own settings, so the run door refused every search: "none of CLAUDE_CODE_USE_VERTEX, …
    // is set". Measured 2026-09-15 on a Microsoft Foundry configuration.
    //
    // ONLY WHEN THE WORD IS `cloud` AND THE ENGINE TAKES ONE — the resolver's answer through `payWays`, not
    // a list of engines here. Under subscription or api-key nothing of a cloud is carried: a switch left on
    // in a shell and written into the services' file sends Claude to that cloud, and the run door refuses
    // a switch beside either word. Codex refuses a cloud account outright, so its rows do not change.
    if (word === "cloud" && ways.includes("cloud")) {
      const on = cloudsSwitchedOn(env);
      const payWord = `${engine.authEnv}=cloud`;
      // BLOCKING, AT ORDER TIME. Without the switch the run door refuses (engine/auth.mjs), so this is the
      // same class as the engine and its program: an operator's value, whose absence refuses a run at
      // intake and never a start.
      for (const c of on)
        push(CLOUD_SWITCH[c], true, `sends Claude to ${CLOUD_CREDENTIAL_CHECK[c].who}, the account ${payWord} pays through — ${refused}`);
      if (!on.length && val(env, "ANTHROPIC_BASE_URL"))
        push("ANTHROPIC_BASE_URL", true, `the gateway ${payWord} pays through — ${refused}`);
      if (!on.length && !val(env, "ANTHROPIC_BASE_URL")) {
        // NOTHING SAYS WHICH CLOUD, and a row has one name. Any one of four settings satisfies it. The row is
        // NAMED by one real setting, Google's switch, the representative `payWays` above already uses for "a
        // cloud account", because every reader of a row treats its name as a variable: start and doctor print
        // it, the runner logs it, and a composite name read as four more items in doctor's list of what is
        // missing. The REASON names all four, with whose each is. And the row carries all four as `anyOf`,
        // which `runRequiredNames` hands out as names to read: doctor fills its view of the services by name,
        // and reading only Google's switch reported an Azure machine's switch, held by its services, as
        // missing.
        //
        // A SWITCH THAT IS SET AND NOT ON IS SAID, because it reads as on to a person and as off to the
        // program: `CLAUDE_CODE_USE_FOUNDRY=0` on an Azure machine was answered with Google's switch
        // and nothing else, and the reader was left to work out why the one they set did not count.
        // And it is not an alternative to read or carry: `anyOf` is handed to the composer too, and the
        // set-and-off line would travel through it.
        const off = Object.values(CLOUD_SWITCH).filter((k) => val(env, k));
        out.push({ name: CLOUD_SWITCH.vertex, anyOf: CLOUD_ROUTES.filter((k) => !off.includes(k)), blocking: true, at: ORDER, about, present: false,
          why: `${payWord} pays through a cloud account and nothing names which one — set `
            + `${["vertex", "foundry", "bedrock"].map((c) => `${CLOUD_SWITCH[c]}=1 for ${CLOUD_CREDENTIAL_CHECK[c].who}`).join(", ")}, `
            + `or ANTHROPIC_BASE_URL for a gateway`
            + (off.length ? ` (${off.join(" and ")} ${off.length > 1 ? "are" : "is"} set, but not on: a switch is on at 1, true, yes or on)` : "")
            + `; ${refused}` });
      }
      // EVERY OTHER CLOUD SETTING THAT IS SET, CARRIED AND NEVER ASKED FOR. Which of them a cloud needs
      // depends on how the machine signs in to it — an Azure key or the Azure sign-in, an AWS profile, an
      // instance role or keys, gcloud or a key file — and the model pins are optional everywhere. The run
      // door asks for none of them; the cloud refuses a missing one at the first turn. So a row is made
      // only for a name that is set: present by construction, it can never be reported missing or refuse
      // anything, and exists so the composer carries it. Names on CLOUD_SETTINGS only — never the rest of
      // the environment, which would put every secret in a shell into the services' file.
      //
      // NEVER A SWITCH. One that is on is a row above. One that is set and not on switches nothing, and
      // carried into the services' file it held that line there, where the add-only merge kept a later
      // `=1` out of it for good.
      const who = on.length === 1 ? CLOUD_CREDENTIAL_CHECK[on[0]].who : !on.length && val(env, "ANTHROPIC_BASE_URL") ? "the gateway" : "the cloud account";
      const named = new Set(out.flatMap((r) => r.anyOf ?? [r.name]));
      for (const k of CLOUD_SETTINGS)
        if (!named.has(k) && !Object.values(CLOUD_SWITCH).includes(k) && val(env, k))
          push(k, false, `one of the settings Claude reads to reach and pay ${who}; carried as set, and not asked for, because which ones a cloud needs depends on how this machine signs in to it`);
    }
    // ── AND ANY OTHER WAY THE RUN DOOR REFUSES HOW THIS IS PAID FOR ──────────────────────────────────
    //
    // The rows above name what is MISSING. The run door also refuses what is set wrongly: two clouds
    // switched on, a switch left on beside `subscription` or `api-key`, a word that is not a billing mode,
    // a cloud account on Codex. Each passed start's guard, the order wall and doctor, and the run was then
    // refused after intake. Measured 2026-09-15: a services' file holding Azure's switch from one start
    // and Google's from the next read clean everywhere and refused every search.
    //
    // ASKED OF THE RUN DOOR ITSELF, `resolveAuthMode`, over the environment being judged, and its refusal
    // is the reason: one authority, so this check can be neither stricter nor laxer than the door. Its
    // words carry names and the billing word, never a key. The row that turns blocking is the billing
    // word's own, so no new name is handed to the composer: a switch beside `subscription` stays out of
    // the services' file, as the cloud rows above intend. `present` on a row means SATISFIED, which is
    // what every reader of it asks; for this row, set is not enough. When a row above already names what
    // is missing, that row is the answer and this adds nothing, because the door's refusal is the same one.
    //
    // ONE OF THE DOOR'S REFUSALS QUOTES A VALUE: the word that is not a billing mode. A key pasted into the
    // billing word by mistake is that value, and this reason is printed by start, by doctor and in the
    // runner's log. So it is said by name, through billingRefusalWords below.
    if (!out.slice(billingRows).some((r) => r.blocking && !r.present)) {
      try { resolveAuthMode({ engineName: engineId, env }); } catch (e) {
        if (e?.billingRefusal)
          Object.assign(billingRow, { blocking: true, present: false, at: ORDER,
            why: `every search is refused before spending, over how this machine is set to pay: ${billingRefusalWords(e.message)}` });
      }
    }
  }

  about = "research";
  // WHO RUNS THE WEB RESEARCH, BLOCKING AT ORDER TIME: no search runs without web research (owner, 2026-11-27; design,
  // 2026-11-29), so every new order, a Knockout's included, is refused before anything is spent when no service is
  // chosen, when the setting names none, or when the chosen one cannot run here. Never a reason to refuse a start,
  // which is how an installation gets the choice set. Carried to the services' file.
  //
  // READ AS THE RUN DOOR READS IT (web-research-install.mjs): set is not enough, a service must resolve, so a value
  // that names none refuses here too rather than at the door after the order is taken. Each row says which of the
  // three it is (`cause`): the owner's two sentences answer the first two (orderTimeRefusal); a chosen service that
  // cannot run keeps its choice and its own words, which name the problem.
  const research = installWebResearch(env);
  // The engine program's version as the run door reads it, from the copy's own files with nothing spawned, for own
  // search's Codex check: unread, it is not refused here, as at the door.
  // Asked only where it decides something: own search on Codex.
  const engineVersion = research.service === "own" && engineId === "openai-agent" && typeof resolveEngine === "function"
    ? (() => { try { return resolveEngine(engineId, { env })?.version ?? null; } catch { return null; } })() : null;
  const own = research.service === "own" ? webResearchCapability({ service: "own", engine: engineId || null, env, engineVersion }) : null;
  out.push({ name: WEB_RESEARCH_SETTING, blocking: true, at: ORDER, about,
    present: Boolean(research.service) && (!own || own.ok),
    cause: !research.service ? (research.invalid ? "invalid" : "not-chosen") : own && !own.ok ? (own.engineVersion ? "codex-model" : "own-unavailable") : null,
    why: research.invalid ? "names no web-research service (own or perplexity), so every search is refused before anything is spent"
      : own && !own.ok ? `names own search, which cannot run here: ${own.why}; every search is refused before anything is spent`
        : "names who runs a search's web research (own or perplexity); without it every search is refused before anything is spent" });
  // THE PERPLEXITY KEY BLOCKS AT ORDER TIME WHEREVER PERPLEXITY RUNS THE RESEARCH, a Knockout's included: a Knockout
  // used to run its register half without it and disclose the half it skipped. Under own search it is not read.
  const onPerplexity = research.service === "perplexity";
  out.push({ name: RESEARCH_ENV, blocking: onPerplexity, at: ORDER, about, present: Boolean(val(env, RESEARCH_ENV)),
    cause: onPerplexity ? "no-key" : null,
    why: onPerplexity ? "the web research runs on Perplexity, and every search, a Knockout's included, is refused before anything is spent without its key"
      : "read only when Perplexity runs the web research" });

  return out;
}

/**
 * The names a composer must carry into a unit environment: everything above, blocking or not.
 *
 * NARROWING VALUES TRAVEL TOO. The split in the header is about what may REFUSE A START, never about
 * what may be dropped on the floor — a research key left behind turns three of the four products off on
 * a box whose operator configured them, which is the same shape of defect one size down.
 */
export function runRequiredNames(env = {}, tables = {}) {
  // A row any one of several settings satisfies names them in `anyOf`, and each is a name to carry or read.
  // Each name once: a name handed out twice is read twice and reported twice.
  return [...new Set(runRequirements(env, tables).flatMap((r) => r.anyOf ?? [r.name]))];
}

/**
 * What is missing, split the way the header splits it.
 *
 * `blocking` is what a start may refuse over. `narrowing` is what an operator must be TOLD and never
 * refused over. A caller that treats the two the same has re-made the decision this module exists to
 * hold in one place.
 */
export function missingRequirements(env = {}, tables = {}) {
  const rows = runRequirements(env, tables).filter((r) => !r.present);
  const blocking = rows.filter((r) => r.blocking);
  return {
    blocking,
    narrowing: rows.filter((r) => !r.blocking),
    // THE TWO HALVES OF `blocking`, SPLIT HERE AND NOWHERE ELSE. A caller that filtered on `at` itself
    // would be the second opinion this module exists to prevent — and the failure mode is the quiet one:
    // a start that decides fewer names are its own than the runner thinks, so neither refuses.
    /** What a START may refuse over: only what start itself writes. */
    atStart: blocking.filter((r) => r.at === START),
    /** What an ORDER must refuse over, before a stage dispatches and before anything is spent. */
    atOrder: blocking.filter((r) => r.at === ORDER),
  };
}

// ── WHAT IS MISSING, IN THE WORDS THE PERSON WHO RUNS THE INSTALL IS SHOWN ─────────────────────────────────
//
// The owner's words (2026-11-06): one phrase per kind of missing setting, in this order, joined by "and". The
// portal's refusal to that person and `clearotron start`'s line about ordering both fill their gap with these.
const MISSING_WORDS = Object.freeze([
  ["ai", "no AI is chosen"],
  ["register", "no register is chosen"],
  ["credentials", "the register's credentials are missing"],
  ["program", "the AI's program is not installed"],
  ["payment", "the AI's payment is not set up"],
]);

/**
 * The phrases for what the order-time rows `rows` are about, joined by "and"; "" when none has one. With no AI
 * chosen, the program and the payment rows are the default AI's, which nobody chose, so "no AI is chosen" says
 * all of it.
 */
export function whatIsMissing(rows = []) {
  const kinds = new Set(rows.map((r) => r.about));
  if (kinds.has("ai")) { kinds.delete("program"); kinds.delete("payment"); }
  // A chosen web-research service that cannot run says which way it cannot (PENDING the owner's words, in
  // web-research-names.mjs); no service at all has the owner's own sentence instead (orderTimeRefusal).
  const research = [...new Set(rows.filter((r) => r.about === "research" && RESEARCH_PROBLEM_WORDS[r.cause]).map((r) => RESEARCH_PROBLEM_WORDS[r.cause]))];
  return [...MISSING_WORDS.filter(([k]) => kinds.has(k)).map(([, words]) => words), ...research].join(" and ");
}

/**
 * The order-time rows a person is told to set. With no AI chosen, the program and payment rows are the default AI's,
 * which nobody chose, for the reason `whatIsMissing` gives: choosing an AI is what settles them.
 */
export function rowsToName(rows = []) {
  return rows.some((r) => r.about === "ai") ? rows.filter((r) => r.about !== "program" && r.about !== "payment") : rows;
}

/**
 * What the person who runs the install is told to do, for how the refusing process runs (the owner's words,
 * 2026-11-07). `how` is driver/how-it-runs.mjs's answer. The portal and the run's refusal say the same remedy;
 * `it` names the refusing process where the remedy speaks of it ("the portal", "this runner"), and `install` is
 * the setup command as the reader types it. Null when `how` names no state. PURE.
 *
 * LAUNCHER UNITS, NO LINE YET: setup writes the install's settings and `clearotron start --background` adds what
 * the services' file lacks, then restarts them. Anywhere else that route is not the whole remedy. A background
 * start keeps a line already in the file, an empty one included, and it does not manage units it did not write.
 * There the reader sets each setting where the process reads it and restarts it, by the restart this machine
 * has: `systemctl --user` for the product's own user units, nothing named for a service this cannot see.
 */
export function remedyFor(how, { it = "the portal", install = "clearotron install" } = {}) {
  switch (how?.kind) {
    case "launcher":
      return how.noLineYet
        ? `Its background services read their settings from ${how.file}. Run \`${install}\` in a terminal to set it up, then \`clearotron start --background\`: it adds the missing lines to that file and restarts the services.`
        : `Its background services read their settings from ${how.file}. \`clearotron start --background\` only adds a setting that file has no line for; it never replaces one. Set each missing setting in that file and in ${how.launcherFile ?? "the environment you run `clearotron start --background` in"}, then restart the services: \`systemctl --user restart ${how.units.join(" ")}\`.`;
    case "units":
      return `Its background services read their settings from ${how.file}. Set each missing setting in that file, then restart the services: \`systemctl --user restart ${how.units.join(" ")}\`.`;
    case "service":
      return "Its services take their settings from the service manager that runs them. Set each missing setting there, then restart the services.";
    case "start":
      return `Run \`${install}\` in a terminal to set it up, then stop \`clearotron start\` with Ctrl-C and run it again: it reads the settings setup writes when it starts.`;
    case "hand":
      return `Set each missing setting in ${how.file ? `${how.file}, which ${it} reads when it starts` : `the environment ${it} runs in`}, then start ${it} again.`;
    default:
      return null;
  }
}

/** Whether the remedy has the reader set settings by hand: then the portal, which never names one, points at doctor. */
const setsByHand = (how) => Boolean(how?.kind) && !(how.kind === "start" || (how.kind === "launcher" && how.noLineYet));

/**
 * The refusal the person who runs the install is shown, up to its closing sentence: what the install lacks for a
 * search (`missing`, as whatIsMissing words it), and the remedy for how the refusing process runs (`how`, see
 * remedyFor). With no `how`, the words for a machine nothing is known about: run setup. `install` is the setup
 * command as the reader types it: the portal names `clearotron install`, and `doctor` names it as it runs from
 * where doctor ran. One composer, so the portal's sentence and doctor's opening cannot drift apart. PURE.
 */
export function cannotSearchYet(missing, install = "clearotron install", how = null) {
  const head = `This install cannot run a search yet: ${missing}.`;
  const remedy = remedyFor(how, { install });
  return remedy ? `${head} ${remedy}` : `${head} Run \`${install}\` in a terminal to set it up.`;
}

/**
 * What `clearotron run` says before anything else when the install cannot run a search: doctor's sentence for the
 * same install, from the same composer. Null when no order-time setting is missing, or when what is missing has no
 * phrase; then the run's own doors speak, as before.
 *
 * Measured in a stranger walk of a beta, 2026-11-10: with no AI chosen, setup, doctor and the portal said "no AI is
 * chosen", and the run refused by naming the default AI's program and its setting, which nobody had chosen, and did
 * not mention the missing register. PURE.
 */
export function commandLineRefusal(env = {}, tables = {}, install = "clearotron install") {
  const gap = whatIsMissing(missingRequirements(env, tables).atOrder);
  return gap ? cannotSearchYet(gap, install) : null;
}

/**
 * The order-time refusal, in two vocabularies, from ONE list.
 *
 * `operator` NAMES THE VARIABLES AND THE FILE, because the person reading it can go and set them.
 * `client` NAMES NEITHER, and that is not tidiness: `driver/test/portal-service.test.mjs` refuses any
 * `CLEAROTRON_*` or variable-shaped name in a body a browser renders, and it is right to — a client
 * cannot act on an environment variable and should never be shown one.
 *
 * BOTH ARE HONEST REFUSALS. Neither says the run was accepted, neither promises a report, and neither
 * says anybody has been notified — which is the sentence F41 delivered while nobody had been.
 *
 * Returns null when nothing blocks, so a caller cannot mistake "configured" for "could not look".
 *
 * `howFor` is how the caller runs: given the missing rows, it answers driver/how-it-runs.mjs's `howItRuns`. The
 * portal passes one (portalOrderRefusal) and so does the runner (runner.mjs), each for its own process, so the
 * remedy names the configuration that process actually uses and how to reload it. Without one, the operator is
 * pointed at setup and the units' file, and the person who runs the install at setup: the words for a process
 * nothing is known about.
 */
export function orderTimeRefusal(env = {}, tables = {}, { howFor = null } = {}) {
  const missing = missingRequirements(env, tables).atOrder;
  if (!missing.length) return null;
  // NO SERVICE CHOSEN, OR NONE NAMED: the owner's two sentences (his item 1375), when that is the only gap. Beside other
  // gaps, the person who runs the install is told those first and then this; the client keeps the one sentence.
  const noService = missing.filter((r) => r.about === "research" && (r.cause === "not-chosen" || r.cause === "invalid"));
  if (noService.length && noService.length === missing.length) {
    return { names: missing.map((r) => r.name), missing: "", operator: `${WEB_RESEARCH_ADMIN_SENTENCE}\n`
      + missing.map((r) => `    ${r.name} — ${r.why}`).join("\n") + "\n\n  Nothing has been searched and nothing has been spent.",
    client: WEB_RESEARCH_REFUSAL.client, installer: WEB_RESEARCH_REFUSAL.installer };
  }
  const names = missing.map((r) => r.name);
  const gap = whatIsMissing(missing);
  // A route that cannot run, alone: setup is not the whole remedy for own search on a route with none, or an old Codex.
  const routeOnly = missing.length === 1 && missing[0].about === "research" ? RESEARCH_PROBLEM_REMEDY[missing[0].cause] ?? null : null;
  const how = howFor ? howFor(missing) : null;
  const forOperator = remedyFor(how, { it: "this runner" })
    ?? "Run `clearotron install` in a terminal to configure them, or set them in the file this install's units read.";
  return {
    names,
    missing: gap,
    operator: `this installation cannot run a search yet — it is installed but not configured:\n`
      + missing.map((r) => `    ${r.name} — ${r.why}`).join("\n")
      + `\n\n  Nothing has been searched and nothing has been spent. ${forOperator}`,
    // ONE SENTENCE, NO NAMES, AND NO PROMISE. "Contact" rather than "we have been notified": this
    // product has no outbox on a box in this state, so a notice would be the F41 lie one level up.
    client: CLIENT_REFUSAL,
    // THE PERSON WHO RUNS THE INSTALL is shown what is missing and what to do, in the owner's words. The portal shows
    // this to a person who sees everything, the one its Installation settings page is for, and the client sentence
    // to everyone else. A gap with no phrase keeps the client sentence. The browser is never shown a setting's
    // name, so where the remedy has the reader set settings by hand, it points at doctor, which names them.
    installer: (routeOnly ? `This install cannot run a search yet: ${gap}. ${routeOnly} Nothing has been searched and nothing has been charged.` : gap
      ? `${cannotSearchYet(gap, "clearotron install", how)}${setsByHand(how) ? " `clearotron doctor` names each setting." : ""} `
        + "Nothing has been searched and nothing has been charged."
      : CLIENT_REFUSAL) + (noService.length ? ` ${WEB_RESEARCH_REFUSAL.installer}` : ""),
  };
}

/** The owner's two sentences for an installation with no web-research service (his item 1375): one for whoever
 *  administers it, one for whoever placed the order. Character for character, from web-research-names.mjs. */
export const WEB_RESEARCH_REFUSAL = Object.freeze({ installer: WEB_RESEARCH_ADMIN_SENTENCE, client: WEB_RESEARCH_SUBMITTER_SENTENCE });

const CLIENT_REFUSAL = "This installation is not configured to run searches yet. Nothing has been searched and "
  + "nothing has been charged. Please contact whoever administers it.";

// THE ENV FILE `clearotron start` READ, when it started this process: the file the settings of a process that
// read none itself came from, and the sign that a foreground start is what must be run again to reload them
// (driver/how-it-runs.mjs, the `start` state). A command-line flag rather than a variable, for two reasons. A
// unit's ExecStart is fixed and never carries it, so a process holding it was started by that command. And a
// variable read by product code belongs in the environment catalogue, which describes settings an operator
// makes, and this is not one. `bin/start.mjs` puts it on the worker's and the portal's command lines.
export const START_ENV_FILE_FLAG = "--start-env-file=";

/** The path `argv` carries in `--start-env-file=<path>`, or null when it carries none or an empty one. PURE. */
export function startEnvFileOf(argv = []) {
  const flag = argv.find((t) => String(t).startsWith(START_ENV_FILE_FLAG));
  return flag ? flag.slice(START_ENV_FILE_FLAG.length) || null : null;
}

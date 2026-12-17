# 04 — Configuration Reference

> Part of the architecture pack (`docs/architecture/`). The driver's module tree and the headless
> integrator contract are in [`driver/README.md`](../../driver/README.md).

> **Scope note:** this reference has a row for every setting product code reads, named in the row's
> first column. When adding a setting anywhere in the repo, add its row here; a setting named only in
> another row's text is not found by a reader looking it up, and the audit counts it as missing.
> [05-config-governance.md](05-config-governance.md) carries the same settings with their ownership
> tiers and the drift and rotation map. `node scripts/env-audit.mjs` reports every name read by code,
> splits product from harness-only, and lists the product names with no row here; the
> placeholder-default guards in `driver/test/deployment-hostnames.test.mjs` enforce the fallback
> rules mechanically.

Configuration lives in three layers, resolved in this order:

1. **Environment variables** → `driver.config.mjs` — mechanics: paths, caps, timeouts, engine and
   provider selection, feature gates. In production these come from the systemd unit's
   `EnvironmentFile=%h/.env` (the single secrets/overrides file) plus `Environment=` lines in the
   unit files.
2. **The stage table** → `stages.mjs` — the single source of truth for what each pipeline stage
   runs: model tier, reasoning effort, timeouts, skills, output file, validator, message. Per-stage
   behaviour changes happen here, nowhere else.
3. **Company profiles** → `profiles/` — per-company knowledge and delivery configuration, frozen
   per run. Documented in [05 — Company profiles](05-customer-profiles.md).

**Resolution semantics matter.** Every value on the `config` object is a **getter**, read at access
time, so all of them honour a mid-process env flip — the file's own NOTE beside `config` says why:
`./driver.config.mjs` resolves to ONE cached module instance across the offline test fleet, so
import-time captures silently pinned every test to the first test's env. What IS frozen at first import
is the module-level declarations beside it — the consts `REGISTER_PROVIDER` and
`UNREACHABLE_SENIOR_POLICY`.
Because the driver runs as a systemd **oneshot** (a fresh process per activation), editing the
deployment's `.env` takes effect on the next queue-triggered run with no deploy and no restart — that is the
supported way to change caps and A/B toggles. One trap: `synthesis.model` reads
`CLEAROTRON_SYNTHESIS_MODEL` at module load (`stages.mjs`), which is fine for the oneshot service
but stale in a long-lived test process.

**A numeric setting either parses or refuses — it is never `NaN`.** The two ways a numeric line can
say nothing are different questions and get different answers:

| What you wrote | What you get |
|---|---|
| the line is absent, `NAME=`, or only whitespace | **the default.** An `X=` line means "not configured". |
| `NAME=two`, `NAME=3x`, a stray letter | **a refusal naming the variable**, at the read, before the value is used. |

Nothing falls back past a value it could not parse. Running the deployment on a number nobody chose is
the failure this rule exists to prevent, and the shape it replaced was worse than a wrong number:
`Number("two")` is `NaN`, every comparison against `NaN` is false, so a typo'd
`CLEAROTRON_MAX_CONCURRENT_RUNS` left the driver accepting work and starting none of it — no error, no log
line, no timeout, presenting only as a queue that would not drain.

Range is a separate question and is unchanged: `0` and negative values are numbers, and each setting
floors them as its row describes. An explicit `CLEAROTRON_MAX_CLAIM_AGE_MS=0` is a choice and still
disables the ceiling.

One exception, and it is a rule rather than an oversight: `CLEAROTRON_CARD_CONCURRENCY` falls back to its
default rather than refusing, because it is read mid-run and changes only how long a phase takes, never
what the phase concludes. **A configuration typo discovered mid-run must never turn a delivering search
into a refusal.**

The fallback is loud. The run's record carries a line naming the variable, quoting what it holds, and
stating the number the run actually used — because a fallback nobody can see is how a deployment ends up
running on a number nobody chose, which is the defect this whole rule exists to prevent, one register
quieter. Continuing silently is not one of the two options.

## The stage table

All 16 stages, exactly as declared in `stages.mjs` (`STAGES`). Timeouts are
seconds; the engine's hard kill lands at `timeoutSec + 60`. An empty stall
column means the global watchdog (`CLEAROTRON_STALL_MS`, 120 s) applies. Fatality is what the pipeline
does after the stage's full retry ladder fails ([03 §5](03-run-lifecycle.md#5--failure-handling)).

| # | Stage | Model · effort | Timeout / stall | Gated output (file truth) | Fatality |
|---|---|---|---|---|---|
| 1 | `matter-frame` | opus · high | 300 / 300 | `matter-context.md` | fatal |
| 2 | `clearance-variants` | opus · high | 600 / 450 | `variant-manifest.md` (+ `.json` sibling, strict-parsed) | fatal |
| 3 | `blind-frame` | opus · high | 600 / 450 | `blind-frame-model.json` (strict-parsed; the prose twin was retired 2026-08-03 — nothing read it) | non-fatal (frame-diff skipped this run) |
| 4 | `common-law` | haiku · low | 2250 / 1100 | `common-law-findings.md` (+ grid ledger, plugin-written) | fatal at fan-in |
| 5 | `common-law-half` | per seat: `COMMON_LAW_SEAT_TIER` — halves `a`/`b` haiku · low; meaning seat `m` `CLEAROTRON_MEANING_SEAT_MODEL` \|\| haiku · low | 2250 / 1100 | `common-law-findings.half-{a,b,m}.md` (+ per-seat grid ledgers) | fatal at fan-in; one-half transient quarantine allowed |
| 6 | `register-unit` | per axis: `primary-sweep` opus · adaptive (`PRIMARY_SWEEP_TIER`, from 2026-10-30); `transliteration-numeric` and `incumbent-class` sonnet · adaptive; `saturation-probe` haiku · off | 1500 / 1100 | `register-units/<axis>.md` + `<axis>-band.json` (plan mode: tool-written, qid-stamped) | fatal at fan-in (after band-vocabulary quarantine / collapsed-band repair) |
| 7 | `placement-inquiry` | opus · high | 2700 / 600 | `placement-recommendations.md` | fatal |
| 8 | `register-digest` | opus · **low** (was high until 2026-08-01 — 3.49× wall/output against a 1.03× fixed-effort control, with no detectable effect on which records it tiers; override an arm with `CLEAROTRON_STAGE_THINKING`) | 2400 / 900 | `register-findings.md` (coverage-ledger JSON is code-derived from its prose) | fatal (every digest pass) |
| 9 | `skeptic` | sonnet · high | 600 / 600 | `skeptic-flags.md` (verbatim `ESCALATE: <axis>` lines) | non-fatal (no escalation on failure) |
| 10 | `frame-diff` | sonnet · low | 600 / — | `frame-diff.md` + `frame-diff.json` | non-fatal (no reopen) |
| 11 | `synthesis` | `CLEAROTRON_SYNTHESIS_MODEL` \|\| opus · high | 2500 / 900 | `narrative.md` + **`findings.json`** (schema v7 — `FINDINGS_SCHEMA_VERSION`, interpolated into the contract the stage message dictates: `findings`, `coverage`, `mark_assessment`, `four_answers`, `actions`, `coverage_judgment` and `rated_under_framework`, plus `context_notes` / `ask_answers` where they apply) | quasi-fatal: unrepaired finding defects are terminal; corrective re-synthesis is fatal on failure |
| 12 | `case-law` | sonnet · adaptive | 900 / — | `case-law-findings.md` | non-fatal; conditional on the PRODUCT — `decideCaseLaw` (`pipeline.mjs`) runs it on **every** `full-country-search`, because the case-law and opposition reading is what that product IS and `policy.caseLaw` is set from the product spec. A narrative that turns on a precedent or an opposition is the second, redundant arm there; on any other product that reading is recorded as `declined`, never run |
| 13 | `narrative-refutation` | opus · high | 900 / 600 | `senior-eye-review.md` (verdict on first line) | fatal: the STAGE failing to produce a review. Its **verdict** is not — a still-BLOCKING verdict delivers (ruling 2026-08-26), see [03](03-run-lifecycle.md) step 12 |
| 14 | `report-overview` | sonnet · low | 900 / — | `report-overview.md` (shell only; cards + "Only you can close these" are code-built) | fatal |
| 15 | `report-card` | sonnet · low | 600 / — | `report-cards/<ord>.md` | non-fatal per card (structured-only fallback) |
| 16 | `doubt-closure` | sonnet · low | 300 / — | `doubt-closure.md` (dictated `SETTLED`/`IMMATERIAL`/`OPEN` lines; code re-verifies every quote) | non-fatal (the open doubts and asks ship `OPEN`, as they would without the stage) |

Notes that keep maintainers out of trouble (all verified against code):

- **`skillReads` on a stage entry is declarative metadata only.** The live skill reads are the
  `reads([...])` call inside each stage's `message()`, which resolves per-company framework and
  worked-examples files via the profile. Do not "reconcile" the two — that breaks per-company
  framework selection (guarded by `test/profiles.test.mjs`).
- **Stage messages embed verbatim machine contracts** (`ESCALATE:` lines, `- ord:` stamps, closed
  enums, band `state` values). Code parses these strings; rewording a message can break the parser.
- **`register-unit` and `common-law-half` take their tier from `axisTier(axis)`**, not from their
  own entry — declaring a static `model` on either would win over the function and make the
  per-axis/per-seat map dead. `axisTier` names the three grid seats explicitly, so a seat id can
  never fall through to the register default.
- **haiku + `adaptive` is forbidden** (the model rejects it and silently bounces to sonnet);
  `assertTierSanity()` throws at startup on any such pairing.
- **`--from` ordinals** come from `STAGE_ORDER` (`stages.mjs`), which is not the whole table above. The
  code-only steps (audit, publish) are deliberately absent — they self-gate — and so is one model
  stage, `doubt-closure` (condition-only), with its reason recorded in `STAGE_ORDER_EXCLUDED`.
  `stageOrdinal` returns -1 for it, so it is not a `--from` target. Three SEND stages sat at the end
  of this table until  (`notify`, `notify-chat`, `notify-fail-chat`); they ran only under a
  delivery mode that has been deleted, so `--from report-card` is now the last resume target and
  everything after it is code.
- Timeout values carry their calibration history in code comments beside each entry in `stages.mjs`
  — dense-marketplace matters measured ~1854–1904 s in the common-law grid, hence 2250;
  treat those comments as the changelog and extend them when re-calibrating.

## Model tiers and resolution

Two resolution levels sit between a stage's declared alias and what actually runs:

**Level 1 — driver aliases** (`MODELS`, `driver.config.mjs`; `resolveModel()` passes
through anything containing `/`):

| Alias | Full catalog id |
|---|---|
| haiku | `anthropic/claude-haiku` |
| sonnet | `anthropic/claude-sonnet` |
| opus | `anthropic/claude-opus` |
| gemini | `google/gemini-3.1-pro-preview` |
| gemini-flash | `google/gemini-3-flash-preview` |
| deepseek-v4-pro | `together/deepseek-ai/DeepSeek-V4-Pro` |
| azure | `azure-openai/gpt-5.4` |

The three tiers record a **tier, not a version**, because a tier is what a run asks for: the tier goes
to the program as the vendor's alias and the vendor answers with its newest model of that tier. This
id is what a dispatch row and a token-rollup row carry as the model *asked for*; what actually served
the turn is recorded beside it, and the report names that. A version here would be a claim about a
request nobody made, and wrong the day a newer model of the tier shipped.

The bottom four are **legacy names that no stage declares and no engine can run** — they resolve at
level 1 and then throw at level 2 (below). They are catalogue entries, not available tiers.

**Level 2 — the active engine** maps aliases to the CLI's own model names. On `anthropic-agent`
(`CLAUDE_MODEL` in `engine/anthropic-agent.mjs`): `opus`, `sonnet`, `haiku` and `fable` pass through
as aliases, so each tier follows the vendor's newest model; to hold one still, set
`ANTHROPIC_DEFAULT_OPUS_MODEL` (or `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`,
`ANTHROPIC_DEFAULT_FABLE_MODEL`).
An id that names a family and a version — `anthropic/claude-opus-5-5`, `claude-sonnet-5`, the dated
`claude-haiku-4-5-20251001` — is passed to the CLI as that model, so naming an exact model runs it
and keeps running it when a newer model of the tier ships. A family with no version
(`anthropic/claude-opus`) is the tier, not a model: the CLI has no model by that name, so it follows
the family like the bare alias. Telemetry keeps the level-1 catalog id as the model asked for, and
the attempt row records the id the program reports it served.

**The CLI must be new enough for the model.** Each release carries its own list of accepted models,
and one that predates a model refuses it outright while the tier alias goes on serving the previous
generation — a 400 at the first turn, or a run that quietly used an older model. Setup installs
`2.1.293` or newer for this reason, the first release whose `haiku` reaches Claude Haiku 5.5 (`opus` and
`sonnet` reached 5.5 from `2.1.284`); a copy already on the machine is used as it is, so `doctor`'s
version is the one to read before assuming which model a tier reaches.

**Anything else throws.** There is no regex fall-through to sonnet and no cross-provider
substitution: the `gemini`/`gemini-flash`/`deepseek-v4-pro`/`azure` mappings are gone with the
failover chain that needed them. The reason is attribution — a silent substitution logged the alias
that was *asked for* while billing the model that *ran*, so an A/B arm and every token rollup
downstream of it were keyed to a model that never executed. `openai-agent` refuses a non-GPT id the
same way. Register a new alias in the engine's map before naming it anywhere.

**Thinking → effort remap** (the CLI has no `--thinking`): off/low → low, medium/adaptive → medium,
high → high, max → max, unknown → medium.

**One model per stage.** `chainEntries(stage, axis)` resolves the single model a stage runs on — its
own declared `model`, or `axisTier(axis)` where it declares none (`register-unit`, `common-law-half`)
— with the thinking tier `thinkingFor()` gives it. There is no fallback rung and no cross-provider tail.

There used to be: a model-failover chain (same-family fallback, then `azure` and `gemini`) gated on a
multi-provider engine. It is **deleted** (2026-08-03). It had never run — no stage ever declared
a fallback and the engine gate was never true — so it was dead machinery with a report-HTML block and a
test attached. It was deleted rather than armed, because arming it means untested code firing for the
first time in the middle of a production failure, and a silent mid-run model swap changes which model
makes judgment calls inside one matter. A stage whose model cannot do its work is a capability problem
fixed at assignment time. **Recovery is the retry ladder** (`runStage` attempts, the one extended
timeout shot, warm patch, backoff), the lane-wedge re-dispatch, and the rate-limit park.

## Engine and auth selection

| Setting | Values | Effect |
|---|---|---|
| `CLEAROTRON_AI` | `anthropic-agent` \| `openai-agent` | Compute engine (a registered provider adapter). `anthropic-agent` = `claude -p`; `openai-agent` = `codex exec` (both off-gateway, same normalized contract). An **unregistered** value — a typo, or the gateway-runtime adapter removed in the extraction — **fails loud**: no silent wrong-provider run. Production default is unchanged. |
| `CLEAROTRON_AI_BILLING` | `subscription` (default) \| `api-key` \| `cloud` | Billing mode for the selected engine. ONE variable for both, and only the LIVE engine's setting is read — it fills each engine's billing knob, and the engine that is not selected is never consulted. **`anthropic-agent`:** subscription **deletes `ANTHROPIC_API_KEY` from the child env** so `claude -p` uses OAuth subscription credentials (a present key would override them); `api-key` keeps the key — the scale setting and standing fallback; **`cloud`** bills Claude per use through the reader's own cloud account, named by the Claude program's own switch — `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY` or `CLAUDE_CODE_USE_BEDROCK`, or `ANTHROPIC_BASE_URL` alone for a gateway (see the credentials table below) — and deletes `ANTHROPIC_API_KEY` as subscription does. **`openai-agent`:** subscription seeds `auth.json` into the per-run `CODEX_HOME` from `CLEAROTRON_OPENAI_AUTH_FILE` (default `~/.codex/auth.json`) and strips API keys; `api-key` keeps `CODEX_API_KEY`; `cloud` is refused. **Fail-loud, never a guess, never the subscription in its place:** `api-key` with no `ANTHROPIC_API_KEY` / `CODEX_API_KEY` throws; on `anthropic-agent`, `cloud` with two switches on, or with none and no `ANTHROPIC_BASE_URL`, throws, and so does a switch left on under `subscription` or `api-key`, because the program bills that cloud whatever this says; a value that is none of the three throws on both engines. `clearotron start` and `clearotron doctor` report each refusal against the settings the services read, naming a value that is not a billing mode by its setting and never quoting it, and the runner refuses the search when it is ordered, before anything is spent. The resolved mode is stamped on every stage telemetry row (`engine`, `authMode`, `apiBilled`, and `cloud`, null when no cloud bills), and the attempt row also carries `providerReported`, the program's own word for who served the turn. |
| `CLEAROTRON_CLAUDE_PATH` · `CLEAROTRON_CODEX_PATH` | `claude` / `codex` on `PATH`, then the copy Clearotron installed | The engine binary to spawn, ONE PER ENGINE: `CLEAROTRON_CLAUDE_PATH` under `anthropic-agent`, `CLEAROTRON_CODEX_PATH` under `openai-agent`. Only the live engine's is read, and a machine that runs both sets both — they were one variable until it met a machine needing two different paths. A path set here must be **absolute**: stage subprocesses run with cwd set to the run directory, so a relative path does not resolve there, and `clearotron doctor` refuses one. **Unset**, or set to the bare word `claude` / `codex` (which means the same), the engine uses the program on `PATH` when the machine has one, and otherwise the copy Clearotron installed in `~/.local/share/clearotron/engines`: `clearotron install` offers to put the chosen engine's program there (`@anthropic-ai/claude-code` or `@openai/codex`, this platform's build only), and `clearotron update` refreshes it. Nothing is bundled into the package. A value naming anything else is used as given and never falls back. `clearotron doctor` says which copy it found, and its version when npm installed that copy. |
| `CLEAROTRON_OPENAI_AUTH_FILE` | `~/.codex/auth.json` | The credentials file seeded into the per-run `CODEX_HOME` under subscription billing. Was exempted from the August 2026 rename as an `openai-agent` internal rather than an install-surface name; a decision of 2026-09-04 **reversed that exemption** and renamed the whole namespace, so it carries the house prefix like everything else. One spelling, no exceptions. |
| `CLEAROTRON_OPENAI_MODEL_JUDGMENT` / `CLEAROTRON_OPENAI_MODEL_SWEEP` / `CLEAROTRON_OPENAI_MODEL_CHEAP` | `gpt-6.2-sol` / `gpt-6.1-terra` / `gpt-6-luna` (from 2026-12-03; from 2026-10-28 the judgment tier was `gpt-6.1-sol`; from 2026-10-09 the sweep tier shared `gpt-6.1-sol`, and before that they were `gpt-5.6-sol` / `gpt-5.6-terra` / `gpt-5.6-luna`). Codex `0.166.0` or newer is required on a ChatGPT sign-in: older releases refuse `gpt-6.2-sol` with a 400. | Maps the driver's abstract `opus`/`sonnet`/`haiku` tiers onto the codex ladder, the way the anthropic engine maps onto its own (ruling 2026-09-02, superseding the single-model mapping). A tier that cannot hold its stage contract announces itself at that stage — `missing:negative-results`, `no_coverage_status_row`, `named_band_missing` in `_driver/<stage>.jsonl` — not at delivery. |
| ↳ why they are three, and what the old measurement still says | superseded 2026-09-02, not erased | The three defaulted to `sol` alone on a MEASUREMENT, never a placeholder: on 2026-08-11/12, with `SWEEP=gpt-5.6-terra` / `CHEAP=gpt-5.6-luna`, every codex clearance died on structural-output gates — `missing:negative-results`, `no_coverage_status_row`, `named_band_missing` — over 2 scenarios × 3 stage families, **byte-identically on retry**, so no retry budget rescued it. That measurement stands for the code and the codex CLI **of that date**, and it is why the judgment tier keeps `sol`. Three weeks of stage-contract work and several codex minor versions sit between it and the 2026-09-02 ruling that split the three. **The symptom to match against this cause is unchanged**: those same three gates, as a fail row in`_driver/<stage>.jsonl`, inside the first few dispatches of a clearance and identical on every retry — a model incapable of a contract is not flaky at it. It reads as an engine bug when the only fault is this configuration. A cheap-tier experiment still belongs in the three constants in `driver/engine/openai-agent.mjs` where a reviewer sees it, not in an untraceable env line. |
| `CLEAROTRON_DATABASE` | **REQUIRED — no default.** `corsearch` \| `clarivate` \| `signa` \| `euipo` \| `uspto-local` \| `free-tier` | Active register provider — one per run, set in the environment the deploy carries, in every environment including production. There is **no default**: unset resolves to `null` and every use of it throws, so a run refuses at start rather than calling a vendor nobody chose (the removed `corsearch` fallback named a vendor the deployment did not choose). Three are paid global sweeps; `euipo` (EU) and `uspto-local` (US) are free single-office sources, and `free-tier` composes those two as one register. Choosing a free value makes every territory outside its coverage a disclosed *deferred* row. Unknown ids throw loudly, and the gather layer throws at stage time for any provider without a built MCP server. |
| `CLEAROTRON_CODEX_SANDBOX_BYPASS` | unset | `1` runs `codex exec` with its own sandbox bypassed, for hosts where that sandbox cannot run (setup and `doctor --probe-engine` report it). It removes a defence: with it set, a stage's commands run with every permission of the account Clearotron runs as, not only in the run folder. Codex has no guard against a stage writing into the run's `_driver/` folder, with the sandbox or without it. Set it because the host forces it, never for convenience. |

## Environment variable reference

Grouped by concern. "Default" is the code default at the grounding commit; the live `.env` on a
deployment may override (verify live values per deployment).

### Paths and locations

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_WORK_DIR` | `$HOME/trademark/workspace` | Root holding `workspace-<agent>/` (queues, run dirs). Same name as before, new default: it used to be an agent platform's own dot-directory, which README says in bold the engine does not require. Nothing to migrate — the variable's spelling did not change — but **a deployment that ran on the old default and does not pin this variable moves its run directories on upgrade**, and`driver/systemd/prelim-driver.path` / `prelim-outbox.path` hardcode absolute globs that no environment variable can reach (read the units — the literal is in them). Set it explicitly on every deployed box; the units' globs must name the same root. |
| `CLEAROTRON_CHECKOUT_DIR` | the installed package root | Where the running code lives, and what the service units execute — every unit's `ExecStart` is `${CLEAROTRON_CHECKOUT_DIR}/…`. On a packaged install that is `<home>/app/node_modules/clearotron`, which is npm-owned and **replaced wholesale on upgrade**: an install deletes and recreates that tree, so anything kept inside it does not survive. This is why the settings file lives outside it. A running service holds its own copy of the deleted tree until restarted, so after an upgrade the units serve the OLD code until they are restarted deliberately — including any hand-made unit nobody remembered to restart. |
| `CLEAROTRON_INSTRUCTIONS_DIR` | `<driver>/skills` | Compute-skills tree; the engine absolutizes `skills/…` refs against it and grants `--add-dir`. |
| `CLEAROTRON_SKILLS_STORE_STRICT` | unset (warn) | Hard mode for the run door's doctrine-store check (`driver/skills-store-provenance.mjs`). The door classifies the store `CLEAROTRON_INSTRUCTIONS_DIR` names into the publication gate's three outcomes — **pass**, **fail** (uncommitted changes under the served path, or a HEAD not contained in the main line), **blocked** (could not be determined: git absent, an unreadable ancestor, no main-line ref, or a store no commit tracks). A store affirmatively outside any checkout passes: the walk to the filesystem root must complete with every step readable, so "no git evidence" can never be inferred from a directory this process cannot see. Unset, a non-pass prints one `[preflight]` line to stderr and stamps a `skills-store` event into the run's `_driver/run.jsonl`, and the run proceeds. Set (`1`; `0`/`off`/`false`/`no`/empty do not arm it), any non-pass **refuses the run before any spend** — `blocked` included, because a store whose state nobody can name is not a store anybody can reproduce. |
| `CLEAROTRON_SKILLS_STORE_MAIN_BRANCH` | `main` | Which branch name the check above treats as the main line. A deployment whose config store is on `master` sets this; otherwise that store has no main-line ref to be measured against and every run reports `blocked`. Only the branch name — the check prefers `origin/<name>` and falls back to the local ref. |
| `CLEAROTRON_MIN_FREE_DISK_MB` | `500` | Free space the run door requires on the filesystem holding `CLEAROTRON_WORK_DIR`, in MB. Below it a run is **refused** before anything is written — a disk that fills mid-run surfaces as a *missing artifact* at some later stage, which is indistinguishable from an engine or provider fault. Not a sizing estimate: one real delivered run measured 5.85 MB, so 500 MB is the line below which the filesystem is in trouble for reasons of its own.`0` disables the check; a non-numeric value **throws** rather than silently disabling it. A disk that cannot be measured is reported and the run proceeds — never read as room. |
| `CLEAROTRON_REPORTS_DIR` | **none — set it** | Publish pool (web-served). **No default since: unset refuses and names the variable.** It read`/srv/trademark-archive` — a deployed server's real archive — so a forgotten export published into somebody else's clearances, and two entry points already carried hand-written defences against exactly that (`bin/onboard.mjs`, `bin/example.mjs`). Same shape as `CLEAROTRON_DATABASE` and `scripts/purge-runs.mjs`: guessing wrong is expensive, so it does not guess. Read-only surfaces (flag snapshot, status page, MCP options) degrade to "no pool" instead of throwing; anything that writes refuses. `driver/production-pool-guard.mjs` still names `/srv/trademark-archive` on purpose — that constant is a fact about where the archive is, not a default. |
| `CLEAROTRON_REPORTS_URL` | **none — set it** | Pool base URL used in notification links. No placeholder default: unset ⇒ the link is omitted and the runner logs `deployment config MISSING` at activation. It does not gate the queue (a missing hostname costs a link, not the deliverable), so treat that log line as the alarm. |
| `CLEAROTRON_ACCESS_DOMAIN` | unset (note omitted) | Identity domain named in the delivery email's access note ("sign in with a `<domain>` account"). Unset ⇒ the note is omitted rather than naming the wrong domain. |
| `CLEAROTRON_RUN_LOCK_DIR` | `<workspaceRoot>/clearance-run-locks` | Run-slot lock dir (turn locks under `…/turns`). |
| `CLEAROTRON_OUTBOX_DIR` | `<workspaceRoot>/clearance-outbox` | Delivery outbox (`<runId>.pending` wake markers). Renamed from `clearance-outbox`; when this variable is unset the old directory is still READ, so a box that never pinned it does not orphan markers it has already written. Writers use the new name only. |
| `CLEAROTRON_ACCESS_FILE` | `<base>/grants.json`: the base is the parent of `CLEAROTRON_REPORTS_DIR` when that is set, else `~/trademark` (`~/trademark-demo` for the demo) | The grants file: each person who may use the portal, and each connection `clearotron connect` records. `clearotron start` writes it the first time it runs and passes its path to the services it starts; `clearotron grant`, `connect` and `disconnect` edit it. Set this only when the file lives elsewhere. *(read from `bin/start.mjs`, `bin/grant.mjs`, `bin/connect.mjs`, `bin/disconnect.mjs`)* |
| `CLEAROTRON_OAUTH_BRIDGE` | module-relative `providers/oauth-mcp-bridge/bridge.mjs` | Case-law MCP bridge script. (Portable since the module-relative default; set explicitly only for a bridge outside the repo tree.) |
| `CLEAROTRON_REGISTER_CALL_LOG` | `~/trademark/telemetry/register-calls.jsonl`, or the existing file wherever it already is | Billing-grade provider-call ledger, shared by whichever ONE register provider is wired — not a vendor artifact. Every read site derives the default from`homedir()` at call time (2026-07-19: two sites had hardcoded a literal home directory, splitting the ledger under any other service account — guarded by `test/deployment-hostnames.test.mjs`). |
| `CLEAROTRON_REGISTER_RECORD_LOG` | **runtime-injected per run**: `<runDir>/_driver/register-record-bodies.jsonl` | Citation-fidelity log: the BODY of every fetched official record. ** moved it INTO the run** — created with the run, unioned into the run's`_records/`, archived and purged with it. There is no retention setting and no cleanup job, because it no longer grows on the box: held globally it reached 432 MB in 61 days on production and needed a rotation timer on every install. **Do not set this by hand** — a fixed value pins every run's bodies to one file and restores the problem. A box upgraded across still holds its old global file; nothing writes or reads it, the driver names it once per process on stderr, and archiving it is one`mv`. An empty log cannot read as verified: the run's successful `record_fetch` rows in the (still global) call ledger are compared against the assembled record set, and a gap is reported as a failure. |
| `CORSEARCH_CALL_LOG` / `CORSEARCH_RECORD_LOG` | — | **Deprecated, honoured for one release.** These are the names these two variables carried before the rename. Unset on every deployed box (all three ran the homedir default), so what actually protects an upgrade is the filename fallback: a`corsearch-calls.jsonl` / `corsearch-records.jsonl` already on disk keeps being read where it sits. Resolution order is in `providers/_shared/ledger-path.mjs`. |
| `CLEAROTRON_BAND_RUN_DIR` | set per dispatch | The run dir the band MCP server writes into, injected per stage — unset means the server has no run to write to and says so rather than guessing one. |
| `CLEAROTRON_BAND_GROUPS` | set per dispatch: `1` for the placement step alone, unset for every other | Whether the band MCP server offers `band_lookup`'s group filter and serves the band shape with the placement step's orders under its groups. Driver-set from `GROUP_READING_STAGES` in `driver/stages.mjs`; not operator configuration. |
| `CLEAROTRON_FEEDBACK_DIR` | `<poolRoot>/_feedback` | Where report feedback flags are stored. Beside the pool by default so a deployment that moves the pool moves the flags with it. |
| `USPTO_LOCAL_DB` | **none — set it to use `uspto-local`** | The local USPTO index (`node:sqlite` + FTS5) that `bin/uspto-sync.mjs` builds and the free US register reads. Named in `.env.example`; this is the reference row. |
| `CLEAROTRON_JX_SUBCLASS_DB` | unset ⇒ the lane refuses by name | Path to the built similar-group database the JX subclass lane reads, produced by `providers/jx-subclass/load-public.mjs` from the committed public tables. It names WHERE the table lives; what the table says is the build's. Absence is a refusal rather than an empty answer — a clearance that silently found no similar groups is indistinguishable from one where the file was missing. |
| `CLEAROTRON_SUITE_TELEMETRY_DIR` | unset ⇒ the box's ledger | Redirects the provider telemetry ledger into a suite run's own temp root, so a suite never writes the box's ledger and never inherits it. Sits BELOW an explicitly-named ledger file: a test naming its own path is being deliberate, and this exists for the runs that name nothing. |
| `CLEAROTRON_ENGINES_DIR` | unset ⇒ `~/.local/share/clearotron/engines` | The folder `clearotron install` installs the chosen engine's program into, `clearotron update` refreshes, and the engine resolver reads as its last step after the explicit setting and `PATH`: an npm project holding `node_modules/@anthropic-ai/claude-code` or `node_modules/@openai/codex`, where an empty directory means there is none. The test suite points it at an empty directory, so a test never reaches a program the developer's own setup installed. |
| `FEEDBACK_GH_TOKEN` | unset ⇒ `gh`'s own auth | GitHub token for the unattended feedback minter (`scripts/feedback-mint.mjs`), for a service account with no `gh auth` login. Present ⇒ exported to `gh` as `GH_TOKEN` for that call only. A credential: it is not a placeholder value and must not be committed. |
| `USPTO_API_KEY` | unset ⇒ the download path refuses | API key for the USPTO bulk download path in `bin/uspto-sync.mjs`. The INGEST path needs no key and says so; only the download half reads this. Watch's Board reads use the same key when `CLEAROTRON_WATCH_REHEARSAL_ACTIVITY` is `on`; without it, no Board day is read. A credential. |
| `CLEAROTRON_CUSTOMERS_DIR` | unset ⇒ the bundled demo roster | The config store's company profiles. *(read from `driver/profiles.mjs`)* |
| `CLEAROTRON_RECIPES_DIR` | unset ⇒ saved searches off | The store saved searches are read from and written to. Unset, the portal answers its saved-search routes with 404 and the recipe service refuses to start. *(read from `driver/portal-service.mjs`, `driver/recipe-service.mjs`)* |
| `CLEAROTRON_QUEUE_DIR` | unset | A queue folder drained in addition to each workspace's own queue. A job claimed from it runs as `CLEAROTRON_DEFAULT_AGENT`. *(read from `driver/driver.config.mjs`)* |
| `CLEAROTRON_WORKSPACE_PREFIX` | `workspace-` | The prefix of the per-agent folders under `CLEAROTRON_WORK_DIR`. *(read from `driver/driver.config.mjs`)* |
| `CLEAROTRON_DEFAULT_AGENT` | `localagent` | The agent id a job runs as when nothing names one, such as a job claimed from `CLEAROTRON_QUEUE_DIR`. *(read from `driver/driver.config.mjs`)* |
| `CLEAROTRON_STAFF_POOL_ROOT` | unset ⇒ the publish pool | The pool the staff profiles page is written into when that page is regenerated from the command line. *(read from `driver/publish/profiles-page.mjs`)* |
| `PROFILE_REPO_ROOT` | the install's own folder | The git repository the profile service commits profile changes in. With `CLEAROTRON_INSTRUCTIONS_DIR` unset, the portal also reads the config store's manuals from it. *(read from `driver/profile-service.mjs`, `driver/portal-service.mjs`)* |
| `RECIPE_REPO_ROOT` | unset ⇒ `PROFILE_REPO_ROOT` | The git repository saved searches are committed in, which holds `CLEAROTRON_RECIPES_DIR`. *(read from `bin/start.mjs`, `driver/portal-service.mjs`)* |
| `PORTAL_AUDIT` | `portal-audit.log` beside the installed code | The portal's audit log: every admin write, refusal and 500. *(read from `driver/portal-service.mjs`)* |
| `PROFILE_AUDIT` | `_audit.log` in the profile store | The profile service's audit log. *(read from `driver/profile-service.mjs`)* |
| `RECIPE_AUDIT` | `_audit.log` in `CLEAROTRON_RECIPES_DIR` | The recipe service's audit log. *(read from `driver/recipe-service.mjs`)* |
| `TRADEMARK_MCP_AUDIT_LOG` | `~/trademark/telemetry/trademark-mcp-access.jsonl`, or the file at its older location if one exists there | The staff MCP door's access log. *(read from `mcp-server/lib/audit.mjs`)* |
| `TRADEMARK_MCP_TOKEN_DENYLIST` | a file in the install's home | The list of revoked access keys, which the doors read and refuse. *(read from `shared/client-door.mjs`, `mcp-server/mint-token.mjs`)* |
| `TRADEMARK_MCP_KEY_SOCKET` | unset ⇒ no key door | The local key door, and it is a PATH rather than a port on purpose: a tunnel forwards to a port and cannot reach a unix socket, so the transport separates programs on this machine holding a scoped access key from people arriving through a tunnel. Unset means no key door, and a deployment gets exactly the door it had before. |

### Concurrency and admission

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_MAX_CONCURRENT_RUNS` | **2** (min 1; re-read at call time) | Global run-slot cap — concurrently executing whole runs, however launched (manual CLI runs included). A deployment's `.env` may set a different value; read the live value rather than this column when you need the one in force. A value that is not a number is refused at the read, by name; the staff status page and the portal report the cap as absent with the reason rather than stating a number nobody chose. |
| `CLEAROTRON_GATHER_CONCURRENCY` | 7 | Parallel gather members per run (also batches escalation re-runs, the closure fan-out, the envelope close and the frame-reopen sweep). A split gather is three common-law seats + four register units = 7, so the default runs them in one wave; it was 6 before the meaning seat got its own dispatch. Report cards have their own knob, `CLEAROTRON_CARD_CONCURRENCY` (default 8). |
| `CLEAROTRON_CARD_CONCURRENCY` | 8 | How many report cards are written at once, a cap shared with the report overview while it runs. A value that is not a number falls back to 8, and the run's record says so, rather than refusing mid-run (see the rule above the tables). *(read from `driver/driver.config.mjs`, `driver/steps/overview-and-cards.mjs`)* |
| `CLEAROTRON_RUN_LOCK_POLL_MS` | 15000 | Run-slot acquire poll cadence. |
| `CLEAROTRON_ADMISSION_BUDGET_MS` | 7200000 (2 h) | Runner stops claiming new jobs after this per activation; leftovers re-trigger a fresh activation. |
| `CLEAROTRON_QUEUE_SCAN_MS` | 10000 (min 1000) | Mid-drain re-scan for newly arrived jobs. |
| `CLEAROTRON_WHATIF_MAX_CONCURRENT` | 1 (min 1) | How many queued what-ifs the runner drains at once. Deliberately NOT a run-slot: an experiment that took one from `CLEAROTRON_MAX_CONCURRENT_RUNS` could block an admitted paid clearance rather than merely share the box with it. This is a concurrency bound and not a spend control — spend controls were deliberately left out when what-if opened to each company's people (2026-08-27), and nothing here refuses the next experiment. |
| `CLEAROTRON_STOP_GRACE_MS` | 60000 | Grace after first SIGTERM before exit(1). |
| `CLEAROTRON_MAX_CLAIM_AGE_MS` | 172800000 (48 h; 0 disables) | Hard ceiling on a claim's age (from the `.pid` sidecar mtime) — beyond it, re-claim regardless of liveness. |
| `CLEAROTRON_KNOCKOUT_VARIANT_CAP` | unset (⇒ the lane's own cap) | Ceiling on variants a knockout screens per name. Set only to bound an unusually wide batch; absent means the lane decides. |
| `CLEAROTRON_SIGNA_ANSWER_MEMORY` | `on` | On the Signa register, whether a run reuses an answer it already holds instead of asking again. `off` asks every time. `watch` also asks every time, and records whether a held answer would have matched. `on` reuses held answers. |
| `CLEAROTRON_CLARIVATE_ANSWER_MEMORY` | `on` | On the Clarivate register, whether a run reuses a count, a search, an owner lookup or a record it already holds instead of asking again. `off` asks every time. |
| `CLEAROTRON_CLARIVATE_GOODS_REFUSALS` | beside the register call log | The file in which the installation keeps the Clarivate offices that refused a goods-narrowed search, each with the day it last refused. A search leaves those offices out of its goods-narrowed requests for 30 days, then asks them again. Unset, the file sits beside `CLEAROTRON_REGISTER_CALL_LOG`. |

### Retries, timeouts, watchdogs

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_MAX_RETRIES` | 2 (⇒ 3 attempts) | Per-stage same-model retry budget; fresh session key per retry. |
| `CLEAROTRON_RETRY_BACKOFF_MS` | 20000 (`0` disables) | Inter-attempt backoff; attempt 1 never waits. |
| `CLEAROTRON_WARM_RETRY` | on (`0` disables) | The single warm-patch retry for allowlisted content defects. |
| `CLEAROTRON_STALL_MS` | 120000 | Global zero-streamed-output stall watchdog; per-stage `stallSec` overrides. A stall kill maps to `timeout`/`lane_wedge` for the ordinary ladder. |
| `CLEAROTRON_KILL_ESCALATE_MS` | 5000 (min 50) | Watchdog group SIGTERM → SIGKILL grace. |
| `CLEAROTRON_ENGINE_MAX_BUFFER` | 64 MiB of chars (min 1024) | Same cap on an engine subprocess's stdout/stderr: an endless newline-free stream resets the stall clock forever and would otherwise grow to the V8 string limit; overflow tree-kills and fails the turn as a plain `nonzero_exit` (never a timeout/wedge), and the truncated tail is never parsed. |
| `CLEAROTRON_RATE_LIMIT_DEFAULT_BACKOFF_MS` | 1200000 (20 min) | Park backoff for a 429 with no reset timestamp (immediate resume would hot-loop on the 90 s tick). |
| `CLEAROTRON_RECOVERY_MAX` | 3 | Auto-recovery park budget per run (backoffs 2/15/60 min). |
| `CLEAROTRON_ENGINE_CHECK_ROUTINE` | `7d` | Check the engine on its own when it has had no successful call for this long: a whole number of hours or days (`12h`, `7d`, `30d`), or `off`. Every turn the engine completes moves the clock, so a busy install is never checked. The worker makes the check on a tick with nothing to run, with the run door's one real turn; it also checks when it starts and when the installed build changes, whatever this says. A fault no search can get past writes one `engine-check-failed` packet to the outbox ([DELIVERY.md](../DELIVERY.md)) and no second one until a check passes. Any other value runs at `7d`, and the worker's log says so. |
| `CLEAROTRON_MAX_BUDGET_USD` | unset | Optional `--max-budget-usd` ceiling passed to the engine subprocess. |
| `CLEAROTRON_NO_PROGRESS_MS` | unset (⇒ derived, see below) | PINS the no-progress watchdog to a fixed wall. Set only to reproduce a stall deliberately — a pinned value overrides the derivation entirely. |
| `CLEAROTRON_HARD_MS` | unset (⇒ stage timeout + 60s, else 660s) | PINS the hard turn ceiling, ms. That ceiling measures ACTIVE time — elapsed minus tool wait — so a turn waiting on a slow register call is not killed for waiting; a turn generating for the whole budget still is. Set only to drive the ceiling in a test: the derivation floors at 61s. A non-positive or unparseable value falls through to the derivation, so this cannot disable the wall. |
| `CLEAROTRON_NO_PROGRESS_FLOOR_MS` | `300000` (5 min) | The FLOOR under the derived no-progress wall: the watchdog waits `max(stage stall clock, this)`. A stage whose own clock is shorter still gets five minutes of silence before it is called stalled. |
| `CLEAROTRON_RATE_LIMIT_PROBE_MS` | `600000` (10 min) | How long a run parked on a provider cap waits before re-probing. Clamped to a 60s minimum — a probe loop tighter than that bills the cap it is waiting on. |
| `CLEAROTRON_RATE_LIMIT_PROBE_CEILING_MS` | `2400000` (40 min) | The longest that backoff may grow to. Also clamped to 60s minimum. |
| `CLEAROTRON_WALL_RESCUE` | **on** | The wall-clock rescue that salvages a torn draft when a stage hits its wall. `0`/`off`/`false`/`no` disarms it; anything else, including unset, leaves it armed. |
| `CLEAROTRON_OUTBOX_BACKOFF_BASE_SEC` | `60` | The first wait before a failed delivery wake is retried, in seconds; it doubles with each consecutive failure. *(read from `driver/outbox-backoff.mjs`)* |
| `CLEAROTRON_OUTBOX_BACKOFF_CAP_SEC` | `900` | The longest wait between delivery retries, in seconds. *(read from `driver/outbox-backoff.mjs`)* |
| `CLEAROTRON_OUTBOX_BACKOFF_MAX_RETRIES` | `5` | Consecutive failures before the outbox gives up on a delivery. *(read from `driver/outbox-backoff.mjs`)* |
| `CLEAROTRON_OUTBOX_GIVEUP_COOLDOWN_SEC` | `3600` | How long a given-up delivery waits before it is tried again, in seconds. Note that this one drops `BACKOFF` from the prefix. *(read from `driver/outbox-backoff.mjs`)* |
| `CLEAROTRON_OUTBOX_NOPROGRESS_MAX` | `5` | Consecutive wakes that return ok without delivering anything before the marker is set aside and an alert is queued. *(read from `driver/outbox-backoff.mjs`)* |
| `CLEAROTRON_NOTICE_URL` | unset (no route: nothing is sent) | The receiver on this machine that failure notices are sent to, one JSON POST each ([DELIVERY.md](../DELIVERY.md), "A route of the install's own"). Loopback addresses only (`127.0.0.1`, `::1`, `localhost`); any other is refused and nothing is sent. *(read from `driver/notice-route.mjs`)* |
| `CLEAROTRON_NOTICE_AUDIENCES` | unset (required with the URL) | Which audiences the route serves: `submitter`, `operator`, or both, comma-separated. An audience left out stays with the courier through the outbox. *(read from `driver/notice-route.mjs`)* |
| `CLEAROTRON_NOTICE_DEDUPE` | unset | `1` when the receiver drops a repeated delivery id: a notice whose answer was lost is then sent again. Otherwise it is left ambiguous for the operator. *(read from `driver/notice-route.mjs`)* |
| `CLEAROTRON_HTTP_TIMEOUT_MS` | 30 minutes | How long the engine's outbound HTTP waits for a response's headers, in the tool servers and the driver. Under a second, or not a number, falls back to the default. *(read from `driver/engine/mcp/http-dispatcher.mjs`)* |
| `CLEAROTRON_SPAWN_GRACE_MS` | 2 s, and only where it exceeds the stall window | A floor under the stall window at a stage program's start, so its start-up is not charged to the stall clock. *(read from `driver/engine/common.mjs`)* |
| `CLEAROTRON_MIN_TOKENS_PER_SEC` | `1` | The trickle floor, counted in output tokens per second of ACTIVE time (elapsed minus tool wait). A turn under the floor is stopped there and recorded as a stall. `0` disables the floor entirely and is read as "no floor", never as a floor of zero. |
| `CLEAROTRON_MIN_TOKENS_WARMUP_MS` | 5 minutes | How long a turn is left alone before the trickle floor applies. |
| `CLEAROTRON_JX_SERP_DEADLINE_MS` | 5 minutes | The wall clock for the whole native-language web grid; `0` is a valid instant deadline. *(read from `driver/jx-units.mjs`)* |

### Pipeline feature gates and caps

The **gates** default on, and `0` disables most of them. Three do not read it that way:
`CLEAROTRON_PLAN_DISPATCH`, `CLEAROTRON_MODEL_WIRE_CHECK` and `CLEAROTRON_FORM_REPAIR` go through
`envGateOn` and so take any off-word. (`CLEAROTRON_COMMONLAW_SPLIT`
was the other, and its `!== "off"` test meant `0` left the split armed — a spelling trap that is gone
with the switch, deleted by item 8.) The numeric
**caps** and the policy enum in the last three rows are not on/off switches at all: `0` disables none of
them — it falls back to the stated default, and on `CLEAROTRON_UNREACHABLE_SENIOR` it is simply an
unrecognised policy value that leaves the default behaviour standing.

| Var | Gates |
|---|---|
| `CLEAROTRON_PLAN_DISPATCH` (`0` or `off` disables) | Pure-code provider `executePlan` repairs at fan-in and reopen. **Never silently inert:** every entry in `PROVIDERS` ships an `executePlan` adapter, and `preflightCredentials` refuses the run before any spend under one that does not — a credential is not a capability. §5.4 of [05-config-governance.md](05-config-governance.md) still lists `signa` as the exception to that and has not been updated since its two missing tools were mounted. |
| `CLEAROTRON_FRAME_REOPEN` (+ `CLEAROTRON_FRAME_REOPEN_MAX`, default 1) | The bounded frame-diff reopen. |
| `CLEAROTRON_REGISTER_GAP_CLAMP` | The registerGap verdict clamp arm. |
| `CLEAROTRON_UNREACHABLE_SENIOR` (`open-item` \| `clamp`, default `open-item`) | Policy when a verdict-driving senior right can't be retrieved. |
| `CLEAROTRON_SATPROBE_CODESIDE` | The code-side saturation probe in the register sweep. It needs an `executePlan` adapter (it rides the same lane as `CLEAROTRON_PLAN_DISPATCH`). *(read from `driver/steps/register-sweep.mjs`)* |
| `CLEAROTRON_BAND_TRUTH_GATE` | The band truth gate in the register sweep. **Never disable in prod — restores the fabrication.** *(read from `driver/steps/register-sweep.mjs`)* |
| `CLEAROTRON_MODEL_WIRE_CHECK` (`0`, `off`, `false` or `no` disables) | Fails a turn whose provider reports a different model FAMILY than the driver asked for; disarming it silences the refusal and never the record: `modelActual`/`modelMismatch` keep landing on every dispatch row. *(the off-words read from `driver/driver.config.mjs`)* |
| `CLEAROTRON_FORM_REPAIR` (`0`, `off`, `false` or `no` disables) | Repairs a form-class stage failure inside the dispatch, up to twice; disarmed, the defect falls through to the retry ladder exactly as it did before, visibly, and is never swallowed as "validated fine". *(the off-words read from `driver/driver.config.mjs`)* |
| `CLEAROTRON_WHATSAPP_OPERATOR_COPY` (`0`, `false` or `no` disables) | Keeps or drops the operator's own copy of the completion notice. It is independent of `CLEAROTRON_REQUESTER_WHATSAPP`: an operator can stop receiving copies of other people's runs without changing who the requester notice reaches. |

### Payload ceilings

Chunking bounds, not timeouts. The one that remains is clamped to a floor so a mistyped value cannot
shrink a payload to nothing — a ceiling of `1` would otherwise turn a working sweep into a silent stream
of truncations.

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_BAND_RESPONSE_CHARS` | five sixths of `CLEAROTRON_TOOL_ANSWER_BYTES`: 37,500 on the Claude engine, 30,000 on the OpenAI engine; 70,000 with no answer size | Characters per band-server response, the band summary's parts included; a summary part is never longer than 70,000 whatever this says. Floor 4096. The sixth left over is room for the quotes and line breaks a printout adds and for a banner, so a band answer is never split again into answer parts. On the OpenAI engine it is at most 30,000; a smaller value set here still applies. |
| `CLEAROTRON_TOOL_ANSWER_BYTES` | 45,000 on the Claude engine, 36,000 on the OpenAI engine | Bytes per tool answer from every local tool server and the case-law bridge, counted as a quoted string (a quote or line break counts two). A longer answer is served in parts, each naming the next, and the tool runs once: a later part is read from the answer the server holds. Each engine writes its size into every server's entry: Claude Code saves an answer longer than 50,000 characters to a file the model must read for itself, and Codex removes the middle of a tool read longer than about 39,000 bytes. A smaller value set here still applies on both. A server started outside a stage, with no size, serves every answer whole. Floor 8192. |
| `CLEAROTRON_ENUMERATE_NAMES_CHUNK` | `80` | How many names one register enumerate call carries before it is split into windows. *(read from `providers/clarivate/src/core.js`)* |
| `TRADEMARK_MCP_MAX_BYTES` | 64 MiB | The largest file an MCP face reads; a larger one fails and names this setting. *(read from `mcp-server/lib/util.mjs`)* |

### Surfaces beside the driver — portal, demo, e2e harness

These are read by code that ships in this repository but is not a clearance stage. They are here
because the rule is about what PRODUCT CODE reads, not about what a run reads.

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_DEMO` | unset | `1` puts this install in the DEMO posture. **Ordering is real**: the four products are listed and orderable, the form, the plan and the confirmation are the product's own, and the confirmation resolves to a finished report that already exists rather than dispatching — no engine turn, no register call, no queue entry, no run directory (ruling 2026-08-31, superseding the greyed-control ruling of the same day). A product the demo carries no finished report for refuses and names which one. It also re-aims two boot warnings written for an operator of a real deployment at the visitor who is not one, from one place (`driver/demo-posture.mjs`). **Set by `npx clearotron demo`, not by an operator** — it is passed explicitly to the two processes that have a reason to know (the portal and the MCP door; the worker is not told, because a demo never queues anything for it to drain), and those run with `CLEAROTRON_NO_ENV_FILE=1`, so a stray `.env` can neither put a live install into demo mode nor take a demo out of one. Anything but the literal `1` is not a demo. Replaces `PORTAL_DEMO`, which named only one of the processes that has to know. |
| `CLEAROTRON_TEST_FIXTURE_PROFILES` | unset | `1` makes the profile loader return the three suite fixtures, which are refused from every roster otherwise. Set by `scripts/test-run.mjs`, never by an operator; an explicit `includeTestFixtures` argument beats it. Effect class `harness`; the full contract is its row in `.env.example`. |
| `CLEAROTRON_DEMO_PROFILES` | unset | `1` makes the profile loader return the bundled demo company, which a fresh install does not resolve (ruling 2026-09-08). Set by `clearotron demo`, `start --demo` and the suite runner, never by an operator. The gate is on the bundled layer, so a deployment's own configured store keeps its `demoData` companies either way. Effect class `harness`; the full contract is its row in `.env.example`. |
| `CLEAROTRON_ORGANISATION_NAME` | unset | Your organisation's name, written quoted by `npx clearotron install`, which asks for it and not for a sign-in address. The first `clearotron start` files it as the first organisation in the grants file (`CLEAROTRON_ACCESS_FILE`) when that file holds none; from then on the grants file holds the name and renaming is an edit there. The portal also reads it, to name the organisation on its top bar and on its sign-in refusal page. Unset ⇒ no organisation is invented. `clearotron start --organisation <name>` supplies it for one start, and a demo never reads it. Effect class `deployment`; the full contract is its row in `.env.example`. |
| `CLEAROTRON_ADMINISTRATOR_CONTACT` | unset | Who a signed-in person contacts to change the address, the permissions or the companies on their sign-in: a mail address (with or without `mailto:`) or an http(s) address. The portal reads it where it reads the organisation name and sends it on the same `/me` answer; Preferences then links the words "Clearotron administrator" to it. Unset, or any value that is neither a mail nor a web address, ⇒ the words are plain text. Effect class `deployment`; the full contract is its row in `.env.example`. |
| `PORTAL_LOCAL_CREDENTIAL` | `~/.cordillera/portal-local-credential.json` | Where local sign-in keeps its passphrase DIGEST. `clearotron start` points it inside the install's own base directory for a new install, so it mints its own passphrase instead of adopting a digest another install left; an install that has been signing in with the shared file keeps it. `npx clearotron demo` always points it inside the demo's own base directory and mints a new passphrase there on every start, so a demo never inherits a digest minted for another address, and removing the demo stays one `rm -rf`. |
| `PORTAL_LOCAL_PASSPHRASE` | unset | **NEVER set this in a file.** An internal one-shot handoff, not an operator control: on a first FOREGROUND start the supervisor mints the passphrase and hands it to the portal it spawns *at the spawn call*, so the closing summary can print the value beside the address rather than sending a first-time reader back into eleven startup log lines for the one value in this product that cannot be read back. It is deliberately absent from the composed child environments, because that composition is what `--background` writes into the units' env file — a passphrase there would be a permanent plaintext copy on disk and the product's own sentence, "it is stored only as a digest", would stop being true. Setting it in any env file recreates exactly that. Lost passphrase: `clearotron passphrase --reset`. |
| `PORTAL_SERVICE_HOST`, `PORTAL_SERVICE_PORT` | `127.0.0.1`, `18802` | The address the portal listens on. `clearotron start` sets both from the ports it resolves. In `local` sign-in mode the portal refuses to start on any address but loopback, because the passphrase and the session cookie would cross the network in plain text. *(read from `driver/portal-service.mjs`, `bin/start.mjs`)* |
| `PORTAL_URL` | `http://127.0.0.1:18802`, or built from `PORTAL_SERVICE_HOST`/`PORTAL_SERVICE_PORT` | Where the deploy tick's live-surface check expects to reach the portal. |
| `PORTAL_OPS_TOKEN_FILE` | `~/.config/systemd/user/trademark-portal.service.d/secrets.conf` | The systemd drop-in the live-surface check reads `PORTAL_OPS_TOKEN` out of. It reads the FILE rather than the environment so a check run by hand sees the same token the service does. |
| `CLEAROTRON_INVOKED_AS` | unset (⇒ the verb's own `argv[1]`) | How the reader typed the command, so every command a verb prints for them to type next is spelled the way they type it: `clearotron …` after a global install, `npx clearotron …` otherwise. The dispatcher runs each verb as a process of its own, whose `argv[1]` is always `bin/<verb>.mjs`, so `bin/clearotron.mjs` passes its own `argv[1]` down in this name. **Set by the dispatcher, never by an operator.** Effect class `deployment`; the full contract is its row in `.env.example`. |
| `CLEAROTRON_RELOCATED` | unset (⇒ an install running from npx's cache moves itself to `~/.local` first) | Marks an install that has already made that move. `npx clearotron install` installs the same version under `~/.local`, then runs that copy's install with this set to `1`, so the copy does not try to move itself again. **Set by the install on the one process it starts, never by an operator.** Effect class `deployment`; the full contract is its row in `.env.example`. |
| `CLEAROTRON_REQUIRE_EXPLICIT_PORTS` | unset | `1` makes a service that would listen on a built-in default port refuse to start instead of warning. For a box that runs more than one instance, where one instance's default is another's port on the day that other instance is down. Unset, a service on a default port still says so as it starts. Effect class `deployment`. |
| `CLEAROTRON_UPDATER_STAMP` | `_updater-identity.json` beside the update script, in the directory the updater runs from | The full path of the file in which the updater that deploys this box records which copy of itself ran. The updater writes it and deploy health reads it under this one name, so a box that moves the stamp sets it once for both. On a box with no updater unit, setting it says an updater exists elsewhere and is to be judged. Effect class `deployment`. |
| `CLEAROTRON_CUT_REF` | `HEAD` | Which ref the cut decision reads the version from. **Read only by the release workflow, never set on a deployment.** The jobs that ask about `main` set it to `origin/main` explicitly, because their checkout is pinned to the run's own ref and `HEAD` there is that ref rather than the branch they are deciding about. A job that asks the wrong subject gets a confident wrong answer. |
| `CLEAROTRON_RELEASE_WAIT_MS` | 25 minutes | How long a requested cut waits for the version pull request to merge itself before giving up. **Read only by the release workflow.** A rehearsal sets it to `0` so the wiring is exercised without holding a runner. Giving up is a quiet success by design — the scheduled run underneath catches a cut whose wait expired — so this budget failing shows up as a slow job rather than a red one. |
| `CLEAROTRON_CUT_REQUESTED` | unset (⇒ not dispatched) | Whether this release run was dispatched to cut. **Read only by the release workflow, never set on a deployment.** The workflow sets `true` on a dispatch that is not a rehearsal. Set, a wait that expires with no version published is a failure that names why; a push or the schedule leaves expiry a quiet success. Effect class `tuning`. |
| `CLEAROTRON_CUT_PR` | unset | The number of the version pull request the same run opened. **Read only by the release workflow, never set on a deployment.** A failed wait reads why that pull request did not merge from it. Unset or not a whole number, a dispatched wait says it found no pull request to wait on. Effect class `tuning`. |
| `ACTIONS_APPROVE_TOKEN` | unset | A GitHub token with Actions read and write, used to approve the version pull request's parked CI run so a cut does not wait for a person. **Read only by the release workflow, never set on a deployment.** The built-in token cannot approve a run — GitHub blocks self-approval — so this is a second, separate credential. Unset is the ordinary case and not an error: the script names the absent token and exits successfully, and the version run waits for a person as it did before. Actions write is broader than approval alone — it also dispatches workflows, cancels any run in the repository and deletes run logs. |
| `CLEAROTRON_AGENT_MCP_URL` | unset (⇒ `null`) | The API-key MCP door advertised to a signed-in person. Null until that door is deployed, and the UI keeps its honest empty state rather than inventing a URL. |
| `CLEAROTRON_AGENTS` | derived | Comma-separated agent ids for `scripts/purge-runs.mjs` to sweep. |
| `CLEAROTRON_E2E_DIR` | **none — the script refuses without it** | The config repo's `e2e/` directory. There is one suite and it is not in this repo (ruling 2026-08-07), so the comparison script names the variable rather than defaulting anywhere. |
| `CLEAROTRON_E2E_EXPECT_DEMO_ROSTER` | unset | `1` makes the live-surface check REQUIRE the bundled demo roster. For a box that is meant to ship the demos; off elsewhere, so a real deployment is not failed for lacking them. |
| `CLEAROTRON_BOX` | none — required (unset or unrecognised ⇒ the unit-inventory line fails and names this variable) | Which deployment this is (`prod` \| `test`), for `scripts/live-surface-check.mjs`'s unit inventory. Self-declared, never inferred from the login name. |
| `CLEAROTRON_BRAND_NAME` / `CLEAROTRON_BRAND_TAGLINE` / `CLEAROTRON_BRAND_PRODUCT` | reference-deployment literals in `shared/brand.mjs` | Installation brand seam (single-sourced). |
| `CLEAROTRON_AGENT_WHATSAPP` | unset ⇒ an empty roster | A JSON map of agent id → chat number for the completion notice. Every user of a deployment shares one agent, so this reaches the operator and never the person who ordered the search. Unset is an EMPTY roster and never a demo one. *(the JSON map read from `driver/stages.mjs`)* |
| `CLEAROTRON_REQUESTER_WHATSAPP` | empty | A JSON map of requester email or handle → number: who the completion notice reaches. It holds contact data; treat it as a mirror-aware value wherever an integrator holds a copy. |
| `TRADEMARK_MSGID_DOMAIN` | `enqueue.local` | The domain in the message id of a job queued through the staff MCP door. *(read from `mcp-server/lib/ops.mjs`)* |
| `TRADEMARK_MCP_HTTP_PORT` | `18790` | The staff MCP door's port. Every caller there gets the read tools; an ops token also gets the write tools that start and stop runs, `start_run` among them. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_HTTP_HOST` | `127.0.0.1` | The address the staff MCP door listens on; in `token` mode it must be a loopback address. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_ALLOWED_HOSTS` | **none — set it** | The `host:port` values the staff MCP door answers to. With authentication on, or in `token` mode, unset refuses to start, because DNS-rebinding protection would be off. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_RATE_PER_MIN` | `120` | Request rate limit on the staff MCP door, per minute. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_OPS_RATE_PER_MIN` | `30` | Rate limit on the staff MCP door's ops requests, per minute. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_AUTH_MODE` | unset ⇒ `cf-access` | Selects the door: unset or `cf-access` is a JWT-fronting proxy at the edge; `token` requires a valid HMAC-signed scoped access key on **every** request and runs no auth proxy at all. An unrecognised value is fatal. |
| `TRADEMARK_MCP_OIDC_ISSUER` / `TRADEMARK_MCP_JWKS_URL` | unset ⇒ the shapes derived from `CF_ACCESS_TEAM` | The issuer, and the signing-key set, the staff MCP door verifies sign-in tokens against. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_EMAIL_CLAIM` | `email` | The token claim the staff MCP door reads the email address from. *(read from `mcp-server/http-server.mjs`)* |
| `TRADEMARK_MCP_AUTH_HEADER` | `cf-access-jwt-assertion` | The request header carrying the sign-in token to the staff MCP door; lowercased when read. *(read from `mcp-server/http-server.mjs`)* |
| `CLIENT_MCP_HTTP_PORT` | `18811` | The client MCP door's port. It was 18795, which collided with a co-hosted warm-MCP block, so keep any unit override that names a port. |
| `CLIENT_MCP_HTTP_HOST` | `127.0.0.1` | The address the client MCP door listens on. *(read from `mcp-server/http-server-client.mjs`)* |
| `CLIENT_MCP_ALLOWED_HOSTS` | **none — set it** | The `host:port` values the client MCP door answers to. With authentication on, or in key-only mode, unset refuses to start. *(read from `mcp-server/http-server-client.mjs`)* |
| `CLIENT_MCP_RATE_PER_MIN` | `120` | Request rate limit on the client MCP door, per minute. *(read from `mcp-server/http-server-client.mjs`)* |
| `CLIENT_MCP_OIDC_ISSUER` / `CLIENT_MCP_JWKS_URL` / `CLIENT_MCP_EMAIL_CLAIM` / `CLIENT_MCP_AUTH_HEADER` | unset ⇒ the staff face's matching value, then the shapes derived from `CF_ACCESS_TEAM` | The client MCP door's issuer, signing-key set, email claim and token header. |
| `CF_ACCESS_TEAM` | **none — set it, or an issuer** | The JWT-fronting proxy's team, from which the doors derive their issuer and signing-key shapes. With `CLEAROTRON_OIDC_AUDIENCE` and `MCP_ALLOWED_EMAIL_DOMAINS` it appears in unit files as a **mirror of the dashboard**, not a second setup; they must match the edge. The boot guard is an audience PLUS either a team or an issuer. |
| `CLEAROTRON_OIDC_AUDIENCE` | **none — set it** | The proxy application's audience tag, which the portal, the staff MCP door and the profile and recipe services verify. A mirror of the dashboard; missing it is a refusal to start. *(which services verify it, read from `driver/portal-service.mjs`, `driver/profile-service.mjs`, `driver/recipe-service.mjs`, `mcp-server/http-server.mjs`)* |
| `CLEAROTRON_CLIENT_OIDC_AUDIENCE` | **none — set it** | The audience the client MCP door verifies. It may not be one of the audiences `CLEAROTRON_OIDC_AUDIENCE` accepts. *(read from `mcp-server/http-server-client.mjs`)* |
| `ACCESS_REQUEST_TERMS_VERSION` | **none — set it to run the request endpoint** | The version of the trial terms the request form shows, kept on each request. *(read from `driver/access-request-service.mjs`)* |
| `ACCESS_REQUEST_TURNSTILE_SECRET` | **none — set it to run the request endpoint** | The request form's bot check secret (Cloudflare Turnstile). Never printed. *(read from `driver/access-request-service.mjs`)* |
| `ACCESS_REQUEST_ORIGINS` | unset | Comma-separated web origins whose pages may post to the request endpoint. *(read from `driver/access-request-service.mjs`)* |
| `ACCESS_REQUEST_CLIENT_IP_HEADER` | unset ⇒ the connection's own address | The header a proxy in front puts the visitor's address in, such as `CF-Connecting-IP`, for the endpoint's limits. *(read from `driver/access-request-service.mjs`)* |
| `ACCESS_REQUEST_HOST` / `ACCESS_REQUEST_PORT` | `127.0.0.1` / `18806` | Where the request endpoint listens. *(read from `driver/access-request-service.mjs`)* |
| `CF_ACCESS_API_TOKEN` / `CF_ACCOUNT_ID` / `CF_ACCESS_TRIAL_POLICY` | unset | The sign-in door enrolment admits a person at: a Cloudflare API token with "Access: Policies Write" and "Access: Users Write", the Cloudflare account it belongs to, and the one Access policy kept for the people the waiting list admits. All three set ⇒ a yes adds the address to that policy, and removal takes it off and frees the seat. Never printed. *(read from `driver/access-door.mjs`)* |
| `CLEAROTRON_ACCESS_DOOR_RECORD` | unset | For an installation with no Cloudflare door: a file every admission and removal is written to as one JSON line, in place of a call to Cloudflare. With neither this nor the three `CF_` settings, a yes is recorded and nobody is enrolled, and the answer says why. *(read from `driver/access-door.mjs`)* |
| `MCP_ALLOWED_EMAIL_DOMAINS` | **none — set it, or `MCP_ALLOWED_EMAILS`** | Comma-separated email domains the doors admit; a mirror of the dashboard. The portal and the staff MCP door start with this or `MCP_ALLOWED_EMAILS`; the profile service and the recipe service require this one when sign-in is on. *(read from `driver/portal-service.mjs`, `driver/profile-service.mjs`, `driver/recipe-service.mjs`, `mcp-server/http-server.mjs`)* |
| `MCP_ALLOWED_EMAILS` | unset | Comma-separated email addresses the portal and the staff MCP door admit, beside `MCP_ALLOWED_EMAIL_DOMAINS`. *(read from `driver/portal-service.mjs`, `mcp-server/http-server.mjs`)* |
| `PORTAL_AUTH_MODE` | unset ⇒ `auth-proxy` | Selects the door: unset or `auth-proxy` (the default for a hosted deployment) means any login system in front that authenticates in the browser and forwards a verifiable JWT per request; `local` means one address and one passphrase on loopback. `cf-access` is the older word for `auth-proxy`, accepted forever and meaning exactly the same thing. |
| `PORTAL_OIDC_ISSUER` / `PORTAL_JWKS_URL` | unset ⇒ the shapes derived from `CF_ACCESS_TEAM` | Bringing your own login provider: the issuer, and the signing-key set, the portal verifies against. |
| `PORTAL_EMAIL_CLAIM` | `email` | The token claim the portal reads the email address from. *(read from `driver/portal-service.mjs`)* |
| `PORTAL_AUTH_HEADER` | `cf-access-jwt-assertion` | The request header carrying the sign-in token to the portal. Lowercased when read, because Node lowercases incoming header names. *(the default read from `driver/portal-service.mjs`)* |
| `PORTAL_LOCAL_USER` | none — required in `local` mode | The one email address that signs in to the portal in `local` mode. The service refuses to start without it, and the address must ALSO be enrolled in `CLEAROTRON_ACCESS_FILE`, because signing in is not being enrolled. |
| `PORTAL_LOCAL_WORKER` | unset | Set only by `bin/start.mjs` when it supervises a worker, and what licenses the portal to say a queued job is waiting for one. |
| `PORTAL_MCP_URL` | unset ⇒ starting and stopping a run is not wired | The staff MCP door the portal sends start and stop requests to, with `PORTAL_OPS_TOKEN`. `clearotron start` derives it from its resolved ports. *(read from `driver/portal-service.mjs`)* |
| `PORTAL_OPS_TOKEN` | unset ⇒ starting and stopping a run is not wired | The access key the portal presents to the staff MCP door at `PORTAL_MCP_URL` to start and stop runs. `clearotron start` mints it, capped to the companies on the roster when it started. *(read from `driver/portal-service.mjs`, `bin/brandowner.mjs`, `bin/onboard.mjs`)* |
| `PORTAL_RATE_PER_MIN` | `120` | Request rate limit on the portal, per minute. *(read from `driver/portal-service.mjs`)* |
| `PORTAL_PORT` / `PORTAL_HOST` | `18899` / `127.0.0.1` | The dev cockpit's port and address. *(read from `driver/dev-portal.mjs`)* |
| `PROFILE_PORT` / `PROFILE_HOST` | `18794` / `127.0.0.1` | The profile service's port and address. *(read from `driver/profile-service.mjs`)* |
| `PROFILE_RATE_PER_MIN` | `60` | Request rate limit on the profile service, per minute. *(read from `driver/profile-service.mjs`)* |
| `PROFILE_OIDC_ISSUER` / `PROFILE_JWKS_URL` / `PROFILE_EMAIL_CLAIM` / `PROFILE_AUTH_HEADER` | unset ⇒ the shapes derived from `CF_ACCESS_TEAM`; `email`; `cf-access-jwt-assertion` | The profile service's issuer, signing-key set, email claim and token header. *(read from `driver/profile-service.mjs`)* |
| `RECIPE_PORT` / `RECIPE_HOST` | `18801` / `127.0.0.1` | The recipe service's port and address. *(read from `driver/recipe-service.mjs`)* |
| `RECIPE_RATE_PER_MIN` | `60` | Request rate limit on the recipe service, per minute. *(read from `driver/recipe-service.mjs`)* |
| `RECIPE_OIDC_ISSUER` / `RECIPE_JWKS_URL` / `RECIPE_EMAIL_CLAIM` / `RECIPE_AUTH_HEADER` | unset ⇒ the shapes derived from `CF_ACCESS_TEAM`; `email`; `cf-access-jwt-assertion` | The recipe service's issuer, signing-key set, email claim and token header. *(read from `driver/recipe-service.mjs`)* |

### Gates that are OFF by default

The section above is default-on switches. This one is the opposite and is kept separate so the two
cannot be read as one list.

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_SCREEN_GATE_UNNAMED` | unset (⇒ evidence only) | `enforce` arms the unnamed-row screen gate as terminal. Unset, the run RECORDS whether it enumerated anything under each unnamed row and does not fail — the evidence a decision about the semantics would be built from. Named in `.env.example`; this is the reference row. |
| `TRADEMARK_MCP_AUTH_DISABLED` / `TRADEMARK_MCP_DEV` | unset | Dev seams — never set in prod. `1` on both turns authentication off on the staff MCP door; the first without the second refuses to start, and it contradicts `TRADEMARK_MCP_AUTH_MODE=token`. *(read from `mcp-server/http-server.mjs`)* |
| `CLIENT_MCP_AUTH_DISABLED` / `CLIENT_MCP_DEV` | unset | Dev seams — never set in prod. `1` on both turns authentication off on the client MCP door; the first without the second refuses to start. *(read from `mcp-server/http-server-client.mjs`)* |
| `PROFILE_AUTH_DISABLED` / `PROFILE_DEV` | unset | Auth seams for the profile service. `1` on both turns its authentication off; the first without the second refuses to start. *(read from `driver/profile-service.mjs`)* |
| `RECIPE_AUTH_DISABLED` / `RECIPE_DEV` | unset | Auth seams for the recipe service. `1` on both turns its authentication off; the first without the second refuses to start. *(read from `driver/recipe-service.mjs`)* |
| `CLEAROTRON_WATCHING` | unset (⇒ off) | `on` reads the filings people watch, in the worker's loop beside the notice pass: each filing when its office's interval comes due. Unset, no filing is read. An upgrade leaves it unset. *(read from `driver/runner.mjs`)* |
| `CLEAROTRON_WATCH_REHEARSAL_ACTIVITY` | unset (⇒ off) | With `on`, US watches also read office history, documents and the Board’s daily files even when the filing’s status stays the same. The worker, portal and connector each read this setting from their own environment. Restart each one after changing it. EU watches are unaffected. *(read from `driver/watch/source-catalogue.mjs`)* |
| `CLEAROTRON_WATCH_US_SOURCE` | unset (⇒ the US office's one source, `uspto-tsdr`) | `off` switches US watches off: no US filing is read, and finding one says the office is off. Otherwise the source's id. Setup writes it. *(read from `driver/watch/schedule.mjs`)* |
| `CLEAROTRON_WATCH_EU_SOURCE` | unset (⇒ the EU office's one source, `euipo`) | `off` switches EU watches off, even where the EUIPO settings are there for clearances. Otherwise the source's id. Setup writes it. *(read from `driver/watch/schedule.mjs`)* |
| `CLEAROTRON_WATCH_TSDR_KEY` | unset (⇒ US watches are not set up) | The installation's TSDR key, from USPTO's API key manager at https://account.uspto.gov/profile/api-manager (reached in a fresh browser, measured 2026-12-16); the Open Data Portal's own key page manages the bulk key, not this one. It is sent only to USPTO's TSDR address (`tsdrapi.uspto.gov`), in its `USPTO-API-KEY` header, never after a redirect. US status, office history and documents are all read with it. Separate from `USPTO_API_KEY`, the Open Data Portal key: watches read that one only for the Board's daily files, when `CLEAROTRON_WATCH_REHEARSAL_ACTIVITY` is `on`, sending it to `api.uspto.gov` in `X-API-KEY` and never after the redirect to `data.uspto.gov`. A credential. *(read from `driver/watch/source-catalogue.mjs`)* |
| `CLIENT_MCP_TOKEN_ONLY` | unset | `1` runs the client MCP door as a key-only door: every request carries a scoped access key. It requires `TRADEMARK_MCP_TOKEN_SECRET`, `CLIENT_MCP_ACCOUNT_ACCESS=1` and `CLIENT_MCP_ALLOWED_HOSTS`, and refuses `CLIENT_MCP_AUTH_DISABLED`. *(read from `mcp-server/http-server-client.mjs`)* |


### Credentials and gather services (names only — values live in the deployment `.env`)

| Var | Consumer |
|---|---|
| `ANTHROPIC_API_KEY` | Engine child env in `api-key` mode only (deleted in subscription and cloud modes). |
| `CLAUDE_CODE_DISABLE_AUTO_MEMORY` | **Read by the Claude program**: `1` turns off its automatic memory, the notes a session can leave for later sessions in the same project, and outranks the program's own settings in either direction. Clearotron sets it to `1` for every session it starts, over any value in the operator's environment, and also sends `autoMemoryEnabled: false` in each session's settings, so no stage loads a note an earlier one left. An operator's value is never passed on. |
| `CLAUDE_CODE_OAUTH_TOKEN` | The headless subscription sign-in's token, printed by `claude setup-token` on any machine that can sign in. Read by the Claude program itself: the engine's stage process inherits it untouched in every billing mode, which is how a browserless server authenticates the subscription lane. Setup names it as the token to paste. |
| `CLAUDE_CODE_SIMPLE` | **Read by the Claude program**: set, it starts in its minimal mode, which skips the hooks the write boundary is, offers fewer built-in tools and reads no subscription sign-in. Clearotron never sets it. The engine check before every search and in `clearotron doctor` refuses a session that started in that mode, and reads this setting only to name it as the cause; `scripts/engine-footing.mjs --simulate-minimal-mode` sets it on purpose, for the control run. |
| `CLAUDE_CODE_USE_VERTEX` / `CLAUDE_CODE_USE_FOUNDRY` / `CLAUDE_CODE_USE_BEDROCK` | **Read by the Claude program**, which sends every turn to that cloud; `1`, `true`, `yes` or `on` switches one on. Clearotron reads them to name the cloud under `CLEAROTRON_AI_BILLING=cloud` and to refuse a switch left on under `subscription` or `api-key`. Under `CLEAROTRON_AI_BILLING=cloud`, `clearotron start --background` carries the switch that is on, and every setting in the five rows below that is set, the model pins included, into `~/.env` (a switch that is set and not on stays behind); under `subscription` or `api-key` it carries none. It adds only a line `~/.env` lacks, and names any of these on which that file and its own configuration differ. A missing switch is reported by `clearotron start` and `clearotron doctor`, and refuses a search when it is ordered. Doctor and setup's proof turn carry these and the five rows below from the settings file a search reads, which is the one at the old location while an install is still configured there (`CLOUD_SETTINGS` in `driver/engine/auth.mjs`). A value in the shell wins over the file's: setup's proof turn keeps a blank one, as a run does, where doctor passes over it and takes the file's. In setup, an answer given wins over both. A run takes the whole file. |
| `ANTHROPIC_VERTEX_PROJECT_ID` / `CLOUD_ML_REGION` / `GOOGLE_APPLICATION_CREDENTIALS` | Vertex AI's project, region and service-account key, read by the Claude program. Without the key file it uses gcloud's sign-in. |
| `ANTHROPIC_FOUNDRY_RESOURCE` / `ANTHROPIC_FOUNDRY_API_KEY` | The Foundry resource and its key, read by the Claude program. Without the key it uses the machine's Azure sign-in. |
| `AWS_REGION` / `AWS_PROFILE` / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN` | Bedrock's region, optionally the AWS profile, and the standard AWS key variables (the session token only for temporary credentials), read by the Claude program. Without the keys it uses the machine's other AWS credentials, such as an instance role. |
| `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` | A gateway in front of a cloud, and its token, read by the Claude program. With no cloud switch, `ANTHROPIC_BASE_URL` is the gateway form of `CLEAROTRON_AI_BILLING=cloud`; the gateway's credential must then be the token, because `ANTHROPIC_API_KEY` is deleted. |
| `ANTHROPIC_DEFAULT_OPUS_MODEL` / `ANTHROPIC_DEFAULT_SONNET_MODEL` / `ANTHROPIC_DEFAULT_HAIKU_MODEL` / `ANTHROPIC_DEFAULT_FABLE_MODEL` | The model each tier's alias resolves to, read by the Claude program: on Foundry, the deployment names; anywhere, a way to hold a tier still. Set the fable one to your Fable deployment's name if you set `CLEAROTRON_SYNTHESIS_MODEL=fable`; setup does not ask for it. |
| `CODEX_API_KEY` | unset | The OpenAI key the `openai-agent` engine bills under `CLEAROTRON_AI_BILLING=api-key`. With that billing and no key, the engine refuses rather than billing the ChatGPT subscription instead. *(read from `driver/engine/auth.mjs`, `driver/driver.config.mjs`)* |
| `OPENAI_API_KEY` | **Read only to be DELETED.** The `openai-agent` adapter strips it from the `codex exec` environment under subscription billing, so an unrelated key exported on the box cannot spoil a clean subscription bill. It is never the api-key credential for this product — that is `CODEX_API_KEY`. Listed because a reader who has one set needs to know it is removed. |
| `CORSEARCH_SESSION_KEY` | Register provider auth (session cookie). **Preflighted at run start — a missing credential fails fast before any model spend.** |
| `CLARIVATE_API_KEY` / `CLARIVATE_API_BASE` | Clarivate adapter — on the engine path: `providers/clarivate/src/mount.js` in `gather-config.mjs`'s stage-grant table, plus driver-side `recordFetch` / `countHits` / `listRecords` / `executePlan`. `CLARIVATE_API_BASE` overrides the core's `DEFAULT_BASE`. |
| `SIGNA_API_KEY` / `SIGNA_BASE_URL` | Signa adapter — the recommended tier's credential pair, with the same four driver-side adapters and its own `providers/signa/src/mount.js`. `SIGNA_BASE_URL` is optional and falls back to the core's `DEFAULT_BASE`. See [`providers/README.md`](../../providers/README.md), which carries the one open gap on this path: the stage grant in `gather-config.mjs` hands Signa a far narrower register-tool set than the other providers, `register_enumerate` among the withheld, and gives no probed reason for it. |
| `CLEAROTRON_WEB_RESEARCH` | unset | Which service runs the web research: `own`, the AI program's own web search, or `perplexity`. Own search runs on Claude with a subscription or an API key, and on Codex; it is not offered through Amazon Bedrock, Google Vertex, Microsoft Foundry or a gateway. Own search needs no `PERPLEXITY_API_KEY`: its dictated searches, a Knockout's owner lookups and every stage's research questions are answered by research-only sessions of the run's own program, on the model ruled for the product. Unset chooses none, and every search, Knockout included, is refused at the run door with the setting to add, before anything is spent. Setup sets it. An installation upgraded from before this setting is given `perplexity` once, by `clearotron start` or by the worker before it claims its first order, when its own runs show research Perplexity completed and no other service; a choice in the environment or either settings file stands. A chosen service that cannot run here (Perplexity with no key, own search on a route with none, or on a Codex older than 0.172.0, the earliest version measured running its model) refuses every new order too; a resumed Knockout delivers its register half and says the web half did not run. A value that names neither refuses every run. A run keeps the service it started on, and a resume that cannot serve it parks. *(read from `driver/web-research.mjs`)* |
| `PERPLEXITY_API_KEY` | Marketplace grid research server. |
| `EUIPO_CLIENT_ID` / `EUIPO_CLIENT_SECRET` / `EUIPO_ENVIRONMENT` | EUIPO OAuth2 client-credentials; environment defaults to **sandbox** — production requires an explicit set. |
| `CLEAROTRON_MCP_URL` | Staff "Ask your AI" connector base, baked into the report at render — there is one report, and `portal-report.mjs` strips the block for non-staff readers at serve time. Fails closed → link omitted when unset. |
| `CLEAROTRON_CLIENT_MCP_URL` | The client connector's "Ask your AI" base address, served LIVE by the portal's `/portal/api/mcp-access` (the Connect your AI page) — set it on the portal unit, or the screen shows its (correct) empty state. The render no longer reads it: the baked block is the staff connector above. Fails closed → `{url:null}` when unset. **Never pin a placeholder value:** the fail-closed branch keys on the var being EMPTY, so a placeholder host defeats the guard and hands out a dead connector address. |
| `CLIENT_MCP_ACCOUNT_ACCESS` | `1` admits the signed-in principal from outside your staff (kind `account`) on the client MCP surface: no token, scoped to the companies the CF-verified email is granted. Off by default. Set WITHOUT `CLEAROTRON_ACCESS_FILE` ⇒ fatal start (`accountsForEmail` answers `"*"` with no guest list, and an unscoped wildcard must never be admitted). See `docs/CLIENT-MCP.md` — enabling this for a company with no `runCaps.dailyRuns` lets it start paid searches all day. |
| `PORTAL_SECRET` | The portal. Required in BOTH modes, and signs both token families; unset refuses to start. *(the refusal read from `driver/portal-service.mjs`)* |
| `SERPAPI_API_KEY` | The SerpAPI web search behind the grid's marketplace cells; absent, those cells are not searched. *(read from `driver/driver.config.mjs`)* |
| `TRADEMARK_MCP_TOKEN_SECRET` | Signs and verifies the scoped access keys the doors accept. *(read from `shared/scope.mjs`, `driver/systemd/render-units.mjs`)* |
| `TRADEMARK_MCP_TOKEN_SECRET_PREVIOUS` | The previous signing secret, still accepted during a rotation window. *(read from `shared/scope.mjs`)* |
| `OAUTH_BRIDGE_CREDS_DIR` / `OAUTH_BRIDGE_CLIENT_NAME` | The case-law bridge: where its sign-in lives (unset ⇒ `~/.config/trademark-oauth-mcp`), and the name it registers under (unset ⇒ `trademark-oauth-mcp-bridge`). *(read from `providers/oauth-mcp-bridge/bridge.mjs`)* |

### Scrub guard

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_IDENTIFIER_BLOCKLIST` | unset (⇒ sentinels) | Path to `identifier-blocklist.json` in the config store: every real company and mark this repo has carried, paired with the demo twin that replaced it. Read by the identifier guard and the publication scan, never on a run path. **Unset is a supported mode**, not a degraded one — the guard runs on synthetic sentinels built into it, which exercise every branch of the matcher and identify nobody; that is how the public repository runs it. Set but unreadable, malformed, or below the size floor ⇒ **throws** (a truncated table reads as a smaller blocklist, and a smaller blocklist reads as a cleaner repo). The table is kept out of the product repo because the list of names *is* the thing the guard protects. |

### A/B, telemetry, debug

| Var | Default | Meaning |
|---|---|---|
| `CLEAROTRON_SYNTHESIS_MODEL` | unset (⇒ opus) | Stage-specific synthesis model override — the live A/B toggle (e.g. `fable`). Alias must be registered in the engine map or the dispatch REFUSES by name (; it used to run sonnet silently and log the alias asked for). Read at module load; effective per fresh oneshot process. |
| `CLEAROTRON_MEANING_SEAT_MODEL` | unset (⇒ `haiku`) | The common-law MEANING seat's model (`COMMON_LAW_SEAT_TIER[MEANING_SEAT]`, `stages.mjs`). The default moved sonnet → haiku on measured evidence: 2 attempts / 423 s against 1 attempt / 1674 s for the same outcome. **Margin:** sufficient at every load the test suite exercises, but at its densest scenario haiku used the last rung of the retry ladder — suspect this variable first if a dense matter's meaning seat goes terminal. Set`sonnet` to roll back with no code change. The thinking budget is NOT overridable (one variable, by design). |
| `CLEAROTRON_STAGE_THINKING` | unset (⇒ each stage's declared tier) | Per-stage thinking-tier override, `<stage>=<tier>[,…]` (e.g. `register-digest=high`) — the A/B instrument, so a suite arm needs no code fork or redeploy between runs. Thinking only: models are deliberately not overridable here, so one arm can never move two variables. **The env override is a dev/test instrument**; a permanent change edits the tier in `stages.mjs` and ships. Unknown stage or tier **throws** — `effortFor()` falls back to `medium`, so a typo would otherwise run a stage at a tier nobody chose and every number measured against it would be wrong. Read per call, so an arm can flip mid-process. |
| `CLEAROTRON_DUMP_JSON` | unset | Dump each attempt's raw engine envelope to `_driver/<stage>.attempt<N>.rawjson.json`. Opt-in: any value except `0`/`off`/`false`/`no`/empty arms it. |
| `CLEAROTRON_DISPATCH_RECORD` | **on** | Write the verbatim message of every stage dispatch to `_driver/<stage>.attempt<N>[.repair<M>].dispatch.txt`, with `{file, sha, bytes, chars, kind}` on the attempt row. **Default ON** — `0`/`off`/`false`/`no` disarms it. Unlike `CLEAROTRON_DUMP_JSON` beside it, this is opt-OUT: the question it answers ("was the model given this?") is asked *after* the run that raised it, so a flag someone had to remember would be off on exactly the run that needed it. The files carry the company's identity verbatim and are deliberately not in the artifact table. |
| `CLEAROTRON_GATHER_SESSION_KEY` / `CLEAROTRON_GATHER_AGENT` / `CLEAROTRON_GATHER_SESSION_ID` | set per stage | Telemetry attribution into the provider-call ledger (set by the gather config; not operator-set). |
| `CLEAROTRON_GATHER_SEND_UNTIL_MS` | set per turn | When a turn's register tools stop sending new questions: a quarter of the turn, at most five minutes, ahead of its deadline (set by the gather config; not operator-set). |
| `CLEAROTRON_RECORD_AXIS` | set per dispatch (unset ⇒ the stage is not fanned out) | Binds one fan-out turn of a recording stage to the single member it may write. `stageOnce` suffixes a fan-out stage's label with its axis, the gather config resolves `<stage>:<axis>` back to the base stage's tool group, and this carries the axis to the recording server. A call whose payload names a different member than the turn is bound to is REFUSED, so a seat cannot write into a sibling's file — without the binding every turn of the fan-out would record over member one. Set by the driver; not operator-set. |
| `CLEAROTRON_CORRECTION_POSITIONS` | set per dispatch (unset ⇒ the dispatch is not a correction's) | The excluded positions named by the review flags a correction answers, as a JSON list of record ids, carried to the recording server for that correction's dispatch and its retries. The writer's save may add a finding for one of those positions; on any other dispatch it adds none (set by the gather config; not operator-set). |
| `PORTAL_READ_MODEL` | `sonnet` | The model the portal's own compose-read turn uses. Distinct from the pipeline's tiers: this is a portal surface, not a stage. |
| `CLEAROTRON_ORDER_PROBE_SEED` | unset | Seed for `scripts/band-shape-probe.mjs`, so an ordering probe can be replayed. A diagnostic script's knob, not a run's. |
| `PROBE_TERM` | `DELTA` | The mark word `providers/uspto-local/bin/verify-index.mjs` searches when verifying a built local USPTO index. A diagnostic script's knob, not a run's. Change it when a row reports MEASURES NOTHING: that means the term had no exact hit, so the row's timing is not a result. |
| `CLEAROTRON_KNOCKOUT_MODEL` | unset ⇒ opus | Model override for every Knockout stage. *(read from `driver/pipeline-knockout.mjs`)* |
| `CLEAROTRON_JX_FIXTURES` | unset ⇒ live | A folder of canned answers the native-language lanes read instead of calling out: the $0 test seam. *(read from `driver/jx-units.mjs`, `driver/jx.mjs`)* |
| `CLEAROTRON_KNOCKOUT_SWEEP_FIXTURES` | unset ⇒ live | A folder of saved grid ledgers and answers the Knockout's web sweep reads instead of calling out. *(read from `driver/pipeline-knockout.mjs`)* |
| `SIGNA_FIXTURES_DIR` | the provider's own test fixtures | The fixtures the Signa provider's mock lane reads. *(read from `providers/signa/src/core.js`)* |
| `CLEAROTRON_REPLAY_SNAPSHOT` / `CLEAROTRON_REPLAY_ROOTS` | a snapshot file in the home folder / every workspace under `CLEAROTRON_WORK_DIR` | The validator-replay harness's recorded verdict snapshot, and the colon-separated run roots it replays. *(read from `driver/replay-archive.mjs`)* |
| `SIGNA_SYNC_STAMP` | unset ⇒ the clock | Read only by `bin/signa-sync.mjs`, to make its output reproducible: it pins the generated office snapshot's `fetched_at`, so the same vendor response yields the same bytes. Unset in every deployment, and never read at run time. |
| `CLEAROTRON_DOCTOR_ASSUME_PINNED` | unset | A CI workspace declaration, read only by `bin/onboard.mjs`, and only to answer whether this checkout being behind its upstream is a question worth asking. |

### Retired — set these and nothing happens

The settings below were deleted. Nothing in any environment set them, so each became the constant it
had always resolved to. **They are listed because an operator whose `.env` still carries one needs to
know it is inert** — an unread setting is indistinguishable from a setting that works.

`CLEAROTRON_AZURE_MODEL` left for a different reason, on 2026-09-15: it retargeted the `azure` alias,
which no stage names and no engine runs, so no run ever used its value.

| Was | Now fixed at |
|---|---|
| `CLEAROTRON_AZURE_MODEL` | `azure-openai/gpt-5.4`, the target of the `azure` alias (see model tiers above) |
| `CLEAROTRON_BAND_SHAPE_PART_CHARS` | 70000 characters per shape part |
| `CLEAROTRON_DEDUP_WINDOW_HOURS` | 24 hours, and the window can no longer be disabled |
| `CLEAROTRON_FETCH_MAX_CHARS` | 200000 characters per fetched page |
| `CLEAROTRON_FETCH_TIMEOUT_MS` | 30 seconds per fetch request |
| `CLEAROTRON_KNOCKOUT_COUNT_CONCURRENCY` | 3 parallel count calls |
| `CLEAROTRON_KNOCKOUT_SWEEP_CONCURRENCY` | 3 parallel sweep calls |
| `CLEAROTRON_NATIVE_LANGUAGE_WEDGE_BACKOFF_MS` | 60 seconds between whole-stage re-dispatches |
| `CLEAROTRON_NATIVE_LANGUAGE_WEDGE_CHAIN_RETRIES` | 2 re-dispatches |
| `CLEAROTRON_SUPPLEMENTAL_MAX` | 24 supplemental queries per axis |
| `CLEAROTRON_SUPPLEMENTAL_PER_CALL` | 12 supplemental queries per call |
| `CLEAROTRON_WALL_RESCUE_QUIESCE_MS` | 60 seconds waiting for a killed tree to quiesce |

**`PORTAL_STAFF_DOMAINS` is retired differently, because deployments did set it.** Everyone at a listed
email domain used to be staff. Who may use the portal is now each person's own entry in the grants file
(`CLEAROTRON_ACCESS_FILE`), with `"everything": true` under `people` for anyone who should see every
company, and no domain admits anyone. A portal that still finds the setting starts, and says at boot that
it is ignored and what replaced it.

## Change management

- **Live env flip (no deploy):** caps, backoffs, feature gates, A/B toggles — edit the deployment's
  `.env`; next activation picks it up. Keep the committed default and the live value reconciled, or
  note the divergence: config drift between code and `.env` has produced stale documentation before.
- **Deploy required:** stage-table changes, anything in `stages.mjs`/`driver.config.mjs`, and
  systemd unit changes — see [06](06-operations-runbook.md).
- **A/B required:** any grade-moving change — model family, effort level, tier remap
  (the model-swap doctrine: paid A/B against the reference library —
  [07 §7](07-quality-and-audit.md#7--the-memory-that-keeps-it-honest)).

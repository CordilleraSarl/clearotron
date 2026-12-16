# clearotron driver — deterministic orchestration for the trademark clearance workflow

Orchestration in **code**; the LLM does only judgment leaves. Each pipeline stage is **one blocking
engine turn** (default engine: `anthropic-agent`, shelling `claude -p` per stage); fan-out/fan-in/
gating/retries happen in Node. This replaces LLM-orchestrator designs that park on a continuation
decision: a code driver **cannot park** — there is no LLM continuation decision anywhere. It IS the
deterministic fan-in barrier.

## Why this is a plain OS process, not an agent

Integrator agents should never run the compute (they typically have shell access denied, and the run
must survive their session lifecycle). The driver is a plain **UNIX process** owned by the operator
account and launched by systemd. An integrator's only role at the trigger is to **submit a job** —
either a queue file, the `enqueue` CLI, or the ops-MCP `start_run` tool (see `../docs/INTAKE.md`).
The driver then runs each judgment leaf through the configured engine adapter, where provider keys +
the gather MCP servers live.

```
integrator ──job JSON (enqueue CLI / start_run / queue file)──┐
                                                              ▼
                    clearotron-worker.service (the built-in worker, watches every queue)
   └─ node runner.mjs ─▶ for each queue: claim ─▶ pipeline(job, {agent}) ─▶ runStage() ─▶
                         engine turn (`claude -p`, blocking) ─▶ leaf turn
```

## Per-agent execution (multi-queue)

A clearotron job runs **as the identity that forwarded it** — derived from the queue LOCATION it was
claimed from (`<workspacePrefix><agentId>/…/queue`, see `driver.config.mjs`), so there is no
forwarder→agent map to maintain. The run-dir sits in that identity's workspace and the delivery
packet names that identity as the reply route. **Publishing stays centralized** — `publish/` writes
the report + audit into the shared pool (`config.poolRoot`, `CLEAROTRON_REPORTS_DIR`) regardless of which
identity ran it. Headless deployments with no per-agent workspaces use one explicit queue
(`CLEAROTRON_QUEUE_DIR`) instead.

## Intake and delivery are contracts, not glue

- **Intake** (`../docs/INTAKE.md`): `enqueue.mjs` CLI and the ops-MCP `start_run` tool are the two
  supported paths; both validate against `enqueue-schema.mjs` before a job lands in a queue.
- **Delivery** (`../docs/DELIVERY.md`): the driver **sends nothing**. Every requester-facing event —
  delivered report, run failure, intake rejection, duplicate skip, late-bind ack — is a
  self-contained packet in the outbox (`outbox.mjs`). Couriers discover events through `list_outbox_events`.
  Before sending any personal Watch message or test, a courier must win `claim_delivery` and then
  confirm the outcome with `mark_sent`. Follow the [delivery procedure](../docs/DELIVERY.md) for each kind. `deliver-trigger.sh` is the reference wake-up for an
  agent-based integrator. The outbox units beside it are retired — see the units row below.

## What a file name tells you

Eleven suffixes carry a meaning across the whole directory. They are a naming convention rather than
a framework — nothing enforces them — but they are consistent enough that the suffix tells you what
kind of thing a module is before you open it.

| suffix | what the module is |
|---|---|
| `-model` | a pure parser or shape: text or JSON in, a validated structure out, no I/O |
| `-record` | a recording transport — the typed call a stage makes and the row it writes |
| `-form` | a driver-written form a stage fills in, with its own validation |
| `-io` | the reader and writer for a form's file, kept apart from the form's shape |
| `-union` | the accumulator that merges many writes into one form |
| `-call` | the model-call half of a pair: what the stage is asked to send |
| `-tool` | the driver-write half of the same pair: what the driver does with what came back |
| `-duty` | an obligation check — was something the run owed actually done |
| `-gate` | a refusal: a condition that stops a run or a stage rather than reporting on it |
| `-ledger` | an append-only account of what happened, read back for coverage and audit |
| `-verdict` | a pure function from evidence to a stated answer, with its reason |

## Files

| File | Role |
|---|---|
| `engine/` | The swappable compute substrate (`engine/CONTRACT.md`). `anthropic-agent.mjs` is the production adapter (`claude -p`, stream-json, warm `--resume`); `registerEngine()`/`selectEngine()` key on `CLEAROTRON_AI`. `engine/mcp/` hosts the per-provider gather servers. |
| `gateway.mjs` | `runStage()` — the engine-agnostic orchestration ladder: blocking call, output parse, file-truth gating, failure classification, bounded retries (fresh session key each), warm-resume. |
| `stages.mjs` | The single per-stage table (agent/model-tier/thinking/timeout/skillReads/output/validator/message). Centralizes tiers (fixes the old cross-file drift). |
| `pipeline.mjs` | The clearance run: the run slot, the preflight and the freezes, then its ordered steps, handed to `runShell` in `run-shell.mjs`. CLI: `node pipeline.mjs --job <file.json>`. |
| `pipeline-knockout.mjs` | The Knockout run: its own steps, handed to the same `runShell`. |
| `run-shell.mjs` | What every run does around its steps, for both products: it runs the steps in order, ends a failure through `run-failed.mjs` and a delivery through the product's ending. |
| `run-failed.mjs` | The failure path of both products: postpone, stop, park for recovery or end, and the notice it sends. |
| `run-delivered.mjs` | How a clearance ends delivered: the publish, the packet, the delivered state and the archive. |
| `run-outcome.mjs` | How a run that cannot finish is described: the failure a stage raises, the designed refusal, and the packet that tells the requester. |
| `run-park.mjs` | The one writer of `.postponed`, the marker a parked run resumes from. |
| `run-record.mjs` | The one door to a run's files: where they are, and how they are read and written. |
| `steps/` | One module for each phase of a run, called in order from `pipeline.mjs`, and `corrections.mjs`, the functions the correction phases share. This row is its front door, so it has no README of its own. |
| `ladder/` | The stage ladder's steps, carved out of `gateway.mjs` `runStageLadder` one at a time; each file's header says which step it is. This row is its front door, so it has no README of its own. |
| `phase0.mjs` | Pure: slug, codename (re-rolled on run-dir collision), run-dir, customer template. |
| `verify.mjs` | Structural file-truth validators + `parseVerdict` (the verdict gate). |
| `runner.mjs` | Drains **every** queue (`config.queueDirs`) **concurrently across queues** (serial within one; per-queue failure isolation); per job: atomic claim (+ claimer-pid sidecar so a live claim is never re-claimed; an orphaned claim is re-claimed next activation), run, mark `.done`/`.failed` in the origin queue. |
| `enqueue.mjs` | Headless intake CLI (validate-first, atomic; exit 0 queued / 2 validation refused it / 3 id collision — a job with this id is already queued or processing, the re-delivery no-op `start_run` mirrors / 1 anything else, including bad flags, an unreadable `--job` file and fs errors). |
| `outbox.mjs` | `writeOutboxPacket()` — atomic self-contained event packets (the delivery contract's write side). |
| `slot-lock.mjs` | Cross-process counting lock (pid:nonce slot files, mutex-gated stale reclaim). Backs the RUN-slot cap (`CLEAROTRON_MAX_CONCURRENT_RUNS`), and since nothing else: it also backed a TURN cap over an agent gateway's command lanes, which never gated COMPUTE (the engines return`laneWaitMs: 0`) and left the product with the gateway it fenced. The compute-parallelism knobs are `CLEAROTRON_GATHER_CONCURRENCY` (default 7 — the gather's MEMBER COUNT: `common-law-half` a/b/m + `register-unit` × 4, so every member gets a slot in one wave rather than leaving one to wait) × `CLEAROTRON_MAX_CONCURRENT_RUNS`. Raise via a controlled experiment first: one live matter, watching per-stage walls, `rate_limited` events, provider `took_ms`/429s and RSS. |
| `profiles.mjs` + `profiles/` | Per-customer config: `profileKey`-then-forwarder-domain resolution, derived floor/batch, the run-frozen `_driver/profile.json` sidecar. Real customer bundles load from an EXTERNAL store via `CLEAROTRON_CUSTOMERS_DIR`; the repo ships `generic` + synthetic demo customers. See `profiles/README.md`. |
| `coverage-ledger.mjs` | Machine coverage-ledger contract: strict JSON-mirror parser (token-first throws), prose parser, `REGISTER_AXES`/`decideAxes`. |
| `enqueue-schema.mjs` | Job-file shape + `validateJob`. |
| `portal-service.mjs` · `portal-routes/` · `portal-runs.mjs` · `portal-confirmation.mjs` | The portal: the service, its routes grouped one module per area (`portal-routes/README.md`), the runs a reader can see, and the token that confirms an order. |
| `dev-portal.mjs` | Loopback-only dev-instance UI (static pool + `/profiles/*` proxy) for dry-run testing — see `../docs/E2E.md` Tier 1b. |
| `systemd/*` | `clearotron-worker.service` is the live worker and what a deployment runs. The path/timer/oneshot drain units and the outbox-wake units beside them are RETIRED: the built-in worker replaced that posture. Their files stay until the production rebuild — `unit-inventory.mjs` records the ruling and the reason, and reports a retired unit's absence as expected rather than as a fault. They keep their original names because a deployed box still holds them under those names. |

## Key engine facts

- The `anthropic-agent` engine shells `claude -p` per stage (stream-json, blocking to the final
  result); warm retries `--resume` the same session, fresh retries start clean — see
  `engine/CONTRACT.md §3` for the model-tier map and `§8` for runtime caveats.
- Stage identity keys are `clearance-<slug>-<codename>-<stage>`; telemetry ledgers record every attempt.
- A stage's output is judged by **file truth** (the validator on the written artifact), never by the
  engine's own success claim.
- Retries never re-dispatch the same second an attempt failed: every retry waits
  `CLEAROTRON_RETRY_BACKOFF_MS` first (default 20000; attempt 1 never waits; the wait holds no turn
  slot). Anthropic 529/overload failures are classified `status_overloaded` and stop the same-model
  ladder after ONE attempt — the recovery park (`.postponed` + escalating backoff) owns the
  re-attempt, on the same model: there is no model cascade.

## Run it ($0 first, then live)

```
# offline, mock engine — full pipeline, no spend:
CLEAROTRON_AI=anthropic-agent CLEAROTRON_CLAUDE_PATH=driver/test/mock-claude.mjs \
  node driver/pipeline.mjs --job /path/to/job.json

# live (provider creds + claude auth in env):
node driver/pipeline.mjs --job /path/to/job.json
```

See `../docs/E2E.md` for the full validation ladder (offline suite → dev instance → integrator
conformance → paid run).

## Single path

clearance-search runs **only** via this driver — every intake path lands a job JSON in a queue and the
driver does the rest. There is no legacy spawn path and no enable/dormant flag. (The old
LLM-orchestrator `sessions_yield` WAIT/PROCEED/SUPPRESS machinery was stripped from
`skills/clearance-search/phase2-execution.md` — only the historical removal note at its head remains;
the file is live methodology the stages read.)

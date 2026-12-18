# Delivery contract — how results leave the system

*What the engine emits when a run finishes, and who does the sending.*

The engine sends nothing of its own unless the install names a route for failure notices (see
"A route of the install's own" below). It publishes the report to the pool and writes
**self-contained event packets** to the outbox; the integrator consumes them and does the sending. This is the productized seam: wire your channel layer
(email/chat/webhook) against the packets below and you never touch engine internals.

## Comms mode — there isn't one

The heading is kept for the reader who came looking for it. There is no comms mode and no setting:
everything below always applies, no gateway, no messaging binary, the driver fully headless. A second
mode existed until — it routed the same events through one agent platform's gateway as chat
pings, wrote no packets, and needed a binary this product does not ship. If your environment still
sets `CLEAROTRON_DELIVERY` (or `CLEAROTRON_DELIVERY`), the driver prints a warning on every run and
ignores the value.

## The outbox

`config.outboxDir` = `CLEAROTRON_OUTBOX_DIR` (default `<CLEAROTRON_WORK_DIR>/clearance-outbox`; the
earlier `clearance-outbox` is still read, so markers written before the rename still drain).
All packets are written atomically (`.tmp` + rename) — a watcher never sees a half-written
file. Every packet carries a `ts` ISO timestamp. Watch the dir for `*.pending` (systemd
`.path`, inotify, or poll); a periodic scan of run `status.json` files is the recommended
backstop (the markers are edge-triggers, **not** the source of truth — see Write-back below).

## Event packet catalog

| Event | Outbox file | Body | Also written |
|---|---|---|---|
| **delivered** | `<runId>.pending` | ⚠ legacy shape: the agent id + `\n` (plain text, NOT JSON) | the full packet: `_driver/delivery.json` in the run dir |
| **run-failed** | `<runId>.failed.pending` | JSON packet (self-contained) | `_driver/failure.json` in the run dir |
| **intake-rejected** | `intake-<base>.failed.pending` | JSON packet | `<base>.failed` + `.reason` in the queue |
| **duplicate-skipped** | `intake-<base>.duplicate.pending` | JSON packet | `<base>.duplicate` + `.reason` in the queue |
| **pre-run-failed** | `intake-<base>.prerun-failed.pending` | JSON packet | `<base>.failed` + `.result` in the queue |
| **late-bind-ack** | `<runId>.bindack.pending` | JSON packet | `customer-late-bind-ack` event in `_driver/run.jsonl` |
| **engine-check-failed** | `engine-check-<engine>.failed.pending` | JSON packet for the operator: no run, no requester | `<CLEAROTRON_WORK_DIR>/engine-check/<engine>.check.json` |
| **watch-status-changed** | `watch-<deliveryId>.status-changed.pending` | JSON packet: one person's notice of one status change on a filing they watch | its receipt, `<CLEAROTRON_WORK_DIR>/watching/notices/<deliveryId>.json` |
| **watch-checks-interrupted** | `watch-<deliveryId>.checks-interrupted.pending` | JSON packet: one person's notice for every filing one episode interrupted on one source | its receipt, as above |
| **watch-checks-resumed** | `watch-<deliveryId>.checks-resumed.pending` | JSON packet: one person's notice for every filing whose checks resumed | its receipt, as above |
| **watch-delivery-test** | `watch-<deliveryId>.delivery-test.pending` | JSON packet: an administrator's test message, sent to their own address | `<CLEAROTRON_WORK_DIR>/watching/delivery-test.json` |

An outbox packet holds the notice a person reads and the routing it is sent by, and nothing else. The stage, the reason
as the engine reported it and the check's own words stay in the record in the last column. A packet an earlier version
wrote is rewritten in this shape, under its own name, when the worker starts and before it delivers anything: its
routing and its failure's id are kept, so it is neither lost nor sent twice.

`runId` is `<slug>-<date>-<codename>` — the SAME id `status.json`, the pool and every status surface
carry. **There is one canonical form, and every minting site writes it.** Packets and outbox markers
were once minted dateless as `<slug>-<codename>` while the outbox rescan re-dropped markers under the
dated form, so a single delivery could carry TWO markers minutes apart. Older dateless packets stay
resolvable (`resolveRun` accepts both), and the `.sent` orphan guard (`outbox-backoff.mjs`) matches
both forms as defence.

### `delivered` — `_driver/delivery.json`

| Key | Type | Notes |
|---|---|---|
| `runId` | string | `<slug>-<date>-<codename>` (canonical; older packets may carry the dateless `<slug>-<codename>` — both resolve) |
| `agent` | string | forwarding-agent/namespace id |
| `forwarder` | string | requester handle (absent if the job omitted it) |
| `forwarderEmail` | string | absent if omitted |
| `msgId` | string | thread with `In-Reply-To:` on the email |
| `subject` | string | on a clearance, `<the product's own name> — <mark>` (`deliverySubject`, e.g. `Global preliminary search — NOVAPULSE`; the mark falls back to `ref`, then `matter`). On a knockout, `Knockout trademark review — <ref> (N marks)` |
| `emailBodyHtml` | string | the FULL email body, one self-contained inline-HTML fragment — send **verbatim**, do not re-encode; report + audit links are already inside |
| `whatsappTo` | string \| null | the chat recipient: **the person who requested the run**, when a number is held for them. `null` when none is |
| `whatsappToReason` | string \| null | why `whatsappTo` is null, in the run's own `delivery.json` only. Present only when it is. It names the setting that holds chat numbers, so no outbox packet and no MCP door carries it; for a notice filed before a run, the worker's log does |
| `whatsappCcOperator` | string \| null | the operator's own copy of the same notice, from the agent roster. `null` when the deployment has switched it off. Independent of `whatsappTo`: either, both or neither may be present |
| `whatsappText` | string | ready-to-send completion line (includes every report URL) |
| `url` | string \| null | the run's published report URL — **null for a multi-name knockout**, which has no single report. See below |
| `reports` | `[{mark, url}]` | one entry per published document, one per name. Written by the KNOCKOUT lane only — **absent** on a clearance packet, whose single document is`url` |
| `verdict` | string | `CLEAR` / `CONDITIONAL` / `BLOCKING` |
| `markName` | string \| null | for a batch, the first name plus a count — the same string the pool and the portal show |

**One report per mark.** A knockout accepts up to eight names and now publishes one document per
name; every clearance product accepts exactly one name, so a clearance packet is unchanged in shape and
in bytes. `emailBodyHtml` already carries every link — it is composed from this same list — so **an
integrator that sends the body verbatim needs no change at all.**

`url` is null rather than the first report on purpose. A batch has no document that is "the report", and
any one URL in that field would be one name standing for all of them — the defect the fan-out removed,
re-entering here. An integrator that reads only `url` therefore fails visibly on a batch instead of
mailing one name in eight as though it were the answer. Read `reports` where you need the links.

Retired fields: `clientReady`/`defects` are no longer written — there is one report and one routing.
An older packet may still carry them; ignore them and route as normal
(`skills/clearotron-ops/COURIER.md` says the same). Machine-QC results are telemetry, not delivery
routing — see
"Machine QC is a record, not a gate" below. Surviving machine-check failures are not a routing signal
either: they are enumerated, in the same plain wording, on the audit workbook (the Summary's
machine-check rows on a clearance, the **Machine Checks** sheet on a knockout) and in
`_driver/predelivery-lint.json`. The cover note carries no machine-check block at all — a failing
internal check is not a coverage gap, and the reader of `emailBodyHtml` cannot act on it.

Note: by the time `.delivered` exists the run dir has already **moved to the archive**
(`<archiveRoot>/<YYYY-MM>/<slug>/<date>-<codename>/`); `delivery.json` and `status.json`
travel with it. `status.json` carries `{ state: "delivered", sendPending: true }` until your
layer sends.

### `run-failed` — `_driver/failure.json` + `<runId>.failed.pending`

The outbox file holds, and `list_outbox_events` and `get_delivery_packet` hand on, `{ kind: "run-failed", file, runId,
agent, failed, refused, forwarder, forwarderEmail, msgId, conversationId, whatsappTo, whatsappChannel,
whatsappCcOperator, markName, failureId, product, noticeMark, capWait, subject, emailBodyHtml, whatsappText, text }`
(`file` on the MCP answer only, `ts` in the file only). `product`, `noticeMark` and `capWait` are what the notice is
composed from: what was ordered, the name or names it was for, and the cap wait the run stopped for, or null. `text` and `whatsappText` are the same ready-to-send notice,
and `emailBodyHtml` carries it as HTML: "The <what was ordered> for <mark> stopped before it finished, and nothing was
delivered." followed by one recovery action. That action is "Please tell whoever administers this installation.", or,
when the run waited out a provider's usage cap and stopped for it, the cap sentence, which ends "Re-trigger once the cap
has reset." Every person is told the same words, whoever placed the order. Written from the pipeline's failure path; a
rate-limit **postpone is not a failure** (the run parks resumable and no failure event fires).

`_driver/failure.json` keeps the run's own record for whoever diagnoses it: `failedStage`, `reason`, `reasonVerbatim`,
`terminalKind`, `repairs`, the payload fields and `diagnostic`, the copy that names the stage and quotes the reason.
Neither the outbox file nor a door carries any of it: each composes the notice again from the packet's fields, so a
packet an earlier version wrote is told in the same words.

`refused: true` means this run was **declined by the product**, not broken by the engine —
`terminalKind: "designed-refusal"`, raised when a preflight finds that this deployment cannot serve
the search that was ordered. The packet still routes as a no-delivery notice (`kind` and `failed` are
unchanged, so no relay needs teaching); only its notice differs, saying the search was not started. The
field is written `true` or `false` on every packet — an absent key means a packet older than the
field, never "this was not a refusal".

### `intake-rejected` — `intake-<base>.failed.pending`

`{ ts, kind: "intake-rejected", classify: "clarify"|"reject", reasonKind, base, agent, account, organisation,
jobId, msgId, forwarder, forwarderEmail, markName, errors[], text }` — `classify: "clarify"` means the fix
is a question back to the requester (see [INTAKE.md](INTAKE.md)); `"reject"` means the job was
malformed. `reasonKind` names the check that refused it: `run-cap`, `details`, `policy`, `setup`,
`duplicate` or `other`. `text` is ready to send, and it is the not-started sentence `pre-run-failed` also
uses, for every order however it was placed. `errors` is empty. Nobody is sent the check's own words,
which can name the installation's setup, a queue or a flag: they stay in the queue's `<base>.failed.reason`.

### `duplicate-skipped` — `intake-<base>.duplicate.pending`

`{ ts, kind: "duplicate-skipped", base, agent, account, organisation, jobId, msgId, forwarder,
forwarderEmail, markName, priorMsgId, priorJobId, priorRecordedAt, text }` — the matter-dedup gate parked
the request instead of running a second paid search. `text` is "This order was flagged as a duplicate.
Order reference: <base>". The `prior…` fields name the earlier order only to a requester whose company
holds it, and are null otherwise. The queue-side `.duplicate.reason` keeps the match; the `dupOverride`
force-run is in [INTAKE.md](INTAKE.md).

### `pre-run-failed` — `intake-<base>.prerun-failed.pending`

`{ ts, kind: "pre-run-failed", base, agent, account, organisation, jobId, msgId, forwarder,
forwarderEmail, markName, text }` plus the chat routing fields — the request failed before its run
could start, for example on the engine's sign-in check, so nothing was searched or delivered. `text` is
ready to send, for every order: the not-started sentence of the failure email ("The <search ordered> for
<mark> was not started, and nothing was delivered. Please tell whoever administers this installation.").
The reason stays in the queue's `<base>.failed.result`.

### Whose notice it is, when there is no run

The three kinds above are filed before any run exists, so there is no run to read a company from.
Each carries `account`, the company key its order named (`profileKey`), and `organisation`, the
organisation of a Generic order. A token scoped to named companies lists and acknowledges the notices
of those companies, as it does their runs. An order that named no company carries `account: null`,
which only a full grant sees: the runner may still resolve such an order to a company from the
sender's email domain.

### `late-bind-ack` — `<runId>.bindack.pending`

`{ ts, kind: "late-bind-ack", runId, agent, forwarder, forwarderEmail, msgId, customer,
action, whatsappTo, text }` — confirmation that a mid-run applicant binding (`feed_context` /
`customer-bind.json`) was received and what was done with it (`action`:
`warm-redigest` variants or `front-matter-note`).

## The PURE-MCP integrator loop (no filesystem access needed)

Assign each clearance `agent` to exactly one courier. Match the event's `agent` to that assignment
before sending or acknowledging. A `start_run` reply names the queue used. Without an explicit agent,
the installation uses `CLEAROTRON_DEFAULT_AGENT` (default `localagent`). Leave other agents' events pending.

For Watch the agent routes a wake. Portal watches and tests use the default. An operations connection can
supply an agent when it starts a watch. Only a courier authorised for the intended address and company
may compete to send. A test without a company requires installation-wide access. Operator alerts
(`audience: "operator"`) stay pending. Never send or claim them.

**Check the connected server before sending any Watch message.** Use the installation's `clearotron mcp`
or its operations HTTP connector. The plugin runs a pinned stable version which may lack Watch delivery.
Check `tools/list` on the intended connection for `claim_delivery` and for `mark_sent` accepting `deliveryId`,
`courier`, `claimToken`, `outcome` and `via` without a required `runId`. If these are missing, send nothing.
For intake and delivery over HTTP, issue a separate key per service with
`--verbs start_run,feed_context,claim_delivery,mark_sent,ack_event`. A Watch-only courier needs
`--verbs claim_delivery,mark_sent`. Both permissions are required to win a claim.
Replace an older restricted key when enabling these actions. Check the companies it can serve and
reconnect with the new key. Keep the same key through confirmation.

1. **`list_outbox_events`** — every pending event, parsed (legacy delivered markers normalized to
   `{kind:"delivered", runId}`; the other kinds return their full self-contained packet).
2. For `delivered`: **`get_delivery_packet(runId)`** → send `emailBodyHtml` verbatim (+ optional
   chat line) → **`mark_sent(runId, messageId | attestation)`** (writes `.sent`, flips
   `sendPending`, clears the marker — idempotent). **A settle is a receipt, not an intention:** with
   neither `messageId` nor an `attestation` it REFUSES, and if the send was blocked or
   failed you do not call it at all — the marker stays and the send stays owed.
3. For `run-failed`: the requester is **owed** this notice exactly as they are owed a report. Route the
   packet's ready-made `text`, then settle it with **`mark_sent`**, not `ack_event`. A failed run carries
   `sendPending` until a send is confirmed, whichever lane wrote the packet, and `mark_sent` is the only
   thing that clears it. Acknowledging the event instead removes the marker and leaves the run owed, so
   the backstop scan re-arms it and the requester is told again on the next sweep.
4. For the remaining kinds — `intake-rejected`, `duplicate-skipped`, `pre-run-failed`, `late-bind-ack` — route the
   packet's `text` → **`ack_event(file)`** (idempotent; validated as a bare `*.pending` name). These
   describe something that did not become a run, so there is no run to settle.
5. Leave `engine-check-failed` pending. It is for this install's operator, who sees the failure in
   `clearotron status`, and it has no requester: do not route, mark or acknowledge it. The next passing
   engine check takes it back.
6. For `watch-status-changed`, `watch-checks-interrupted`, `watch-checks-resumed` and `watch-delivery-test`,
   check the address and your send record, then call **`claim_delivery { deliveryId, courier }`**. Give each
   courier a configured name of 1–100 characters. Only `ok: true`, `claimed: true`, the matching ID,
   a private `claimToken` and an unexpired `expiresAt` permit one submission. A missing, lost, expired or
   negative reply means no send. Keep the token private to this attempt and out of logs.
7. Immediately before submitting, recheck that the same packet is still pending. Follow
   [the courier guide](../skills/clearotron-ops/COURIER.md) for the exact fields to email to
   `recipient.email` or, for a test, `to`. Confirm with
   **`mark_sent { deliveryId, courier, claimToken, outcome, via: "email", messageId | attestation }`**.
   A send made on more than one channel is confirmed in one call:
   **`mark_sent { deliveryId, courier, claimToken, outcomes: [{ via, outcome, messageId | attestation }] }`**, one entry
   per channel, in place of `outcome` and `via`; never pass both. The notice reads sent once any channel was sent,
   uncertain once any was uncertain and none was sent, and failed, open to a fresh claim, only when every channel
   failed. A failure reported alone, before the other channels, opens the notice to a fresh claim at once.
   A confirmed `sent` needs evidence. Retry lost confirmations with identical evidence and token.
   A definite rejection (`failed`) allows a fresh claim. Unknown acceptance (`uncertain`) and an
   unsettled claim after 65 minutes forbid another submission. Never use `ack_event` for Watch.
   After an uncertain test the administrator may choose **Repeat test**. Only a confirmed test starts
   notices. A later test preserves the start recorded in `<CLEAROTRON_WORK_DIR>/watching/delivery.json`.

**Poll at any hour.** Owed work does not keep office hours: a run that fails at 03:00 owes its requester
a notice at 03:00. Ask the door directly with **`list_runs({ sendPending: true })`** — the no-filesystem
equivalent of the backstop scan below, returning every run still owed a send, live or archived, with no
cap. An integrator that only runs during the day leaves a failure unreported until it next wakes, and
nothing in the product can compensate for that: the product composes the notice and records that it is
owed, and sending is yours.

**Two things that make that list incomplete, both silent.** A token scoped to named companies sees only
those companies' runs, so a run for a company the token does not carry is invisible rather than absent —
mint the integrator's token to cover every company it delivers for, and re-mint it when one is added.
And a `limit` you pass yourself is obeyed as given: for this query, do not pass one.

Use the filesystem loop below for clearances only. Watch always requires the operations claim and confirmation above.

## The integrator's loop

1. **Discover**: wake on `*.pending` in the outbox (instant), and/or scan run `status.json`
   for `state: "delivered", sendPending: true` (backstop).
2. **Send**: for `delivered`, email `emailBodyHtml` verbatim to the requester behind
   `forwarder`/`forwarderEmail`, `Subject:` = `subject`, `In-Reply-To:` = `msgId`; optionally
   chat `whatsappText` to `whatsappTo` and, separately, to `whatsappCcOperator` when present. A null
   `whatsappTo` means no chat number is held for that requester: send the email, and do not redirect the
   notice to the operator instead. For every other kind, `text` is ready to route as-is,
   except `engine-check-failed`, which stays pending for the operator (step 5 of the pure-MCP loop above).
3. **Write back**: create a `.sent` marker in the (archived) run dir after a successful send —
   the idempotency guard that prevents double-sends if markers fire twice. Then clear the
   consumed `.pending` files. The MCP verb writes it as JSON
   (`{ts, messageId, via, attestation?, settled: "delivery"|"failure"}`), and `settled` is worth
   copying: a `.sent` beside a failure packet means the requester was told the run failed, not that
   they got their report. Integrators without filesystem access (e.g. an agent whose write
   sandbox cannot reach the run dirs) use the ops-MCP **`mark_sent`** verb instead — it writes
   `.sent`, flips `status.json sendPending`, and clears every outbox marker form that delivery could
   have been minted under, in one idempotent call (`{ runId, messageId?, attestation? }` — one of
   the two evidence fields is REQUIRED, and the attestation is recorded verbatim; a retry returns
   `ok + alreadySent`, never an error).

The markers are edge-triggers; `status.json.sendPending` + `.sent` are the source of truth.
A lost marker never loses a delivery (the backstop scan finds it); a duplicate marker never
double-sends (`.sent` guards it).

## A route of the install's own

An install with no courier, or a courier that cannot see every notice, can name a receiver on the
same machine, and the worker sends it each owed failure notice itself. With nothing configured the
install behaves exactly as described above.

| Setting | Meaning |
|---|---|
| `CLEAROTRON_NOTICE_URL` | The receiver: `http://` or `https://` on a loopback address (`127.0.0.1`, `::1`, `localhost`). Any other address is refused, and nothing is sent. |
| `CLEAROTRON_NOTICE_AUDIENCES` | `submitter`, `operator`, or both. An audience left out stays with the courier: its packets are left in the outbox, untouched. |
| `CLEAROTRON_NOTICE_DEDUPE` | `1` when the receiver drops a repeated `Idempotency-Key`. |

**What is owed, and to whom.** The worker reads order receipts, engine and Watch check records, and the
outbox's record of deliveries set aside.

| What happened | The person who placed the order | The operator |
|---|---|---|
| Refused at the claim (allowance, the order's content, a demo company) | yes | no |
| Refused at dispatch (the checks before a run starts, the engine's sign-in) | yes | yes |
| A run stopped before delivering | yes | yes |
| The engine check failed | | yes |
| Watch checks were interrupted | no | yes |
| Watch checks resumed | no | only after the receiver accepted the interruption |
| A Watch packet was set aside | no | yes, unless the service has since confirmed the send |
| A finished report's send is stuck: the courier's wakes delivered nothing, and the outbox set its marker aside (`quarantine/STUCK-ALERTS.jsonl`) | no | yes |

The route carries failures and Watch recoveries. A finished report reaches its submitter through the courier, as before, and the
receipt shows it ready. A send that is merely still owed raises nothing; only the outbox's own record of a stuck
send does. That alert settles nothing: the report stays owed to its submitter, and the courier's delivery settles it,
with no second search.

Each time a run stops is its own notice, named by the `failureId` its failure packet carries: a run that is
resumed and stops again owes a new notice under a new delivery id, and the earlier one is not sent again. A
run that recovered and owes its report no longer stands stopped, so nobody is told it stopped, although its
order still reads failed in the queue.

A cancelled order and a parked one are owed nothing. An audience is owed nothing from before the
route began to serve it: naming a route does not send the install's history, and an audience moved
from a courier to the route is not told again what the courier told it. The time is kept per audience
in `<outbox>/deliveries/route-since.json`, and an audience the route stops serving loses it.

**The request.** One `POST` per notice, `Content-Type: application/json`, header `Idempotency-Key:
<deliveryId>`. The body carries `deliveryId`, `kind` (`order-refused`, `run-stopped`,
`engine-check-failed`, `delivery-stuck`, `watch-checks-interrupted`, `watch-checks-resumed`), `audience`, `recipient` and `at`, and then:

- for the person who placed the order, `order`: the receipt as `order_status` gives it to a company
  (`reference`, `state`, `terminal`, `runId`, `reason`, which is always empty, and for an order refused
  before it ran `reasonKind`, the kind of check that refused it),
  with `recipient` naming the company, its organisation for Generic, and the `forwarder`,
  `forwarderEmail` and `msgId` the order carried;
- for the operator, `fault`: the kind, the order or run it concerns, and `nextAction`, a code
  (`check-engine`, `read-the-run`, and for a stuck send `release-the-delivery`). The recorded reason, the
  stage, the engine check's own lines and the outbox's marker and recovery step are kept in the install's
  own delivery record (`diagnostic`), never in a notice.

For Watch, the operator's `fault` contains `kind`, `office`, `source`, `reason`, `since`, the count of distinct
filings (`filings`), and `nextAction` (`check-watch-source`). Recovery adds `resumedAt` and sets `nextAction` to
`null`. The two notices share an episode and have distinct delivery ids. With or without a route,
`clearotron status` shows interruptions and recoveries. The courier handles only the separate personal notices.
For a Watch packet set aside, `delivery-stuck` names the packet's `deliveryId` and kind (`notice`) in `fault`,
with `runId` set to `null`. The alert's own delivery id stays separate.

Neither carries a sentence for the recipient: the words are the receiver's to choose. Nothing sent for
one company names another company or its orders.

**The answer.** A `2xx` takes the notice: the receiver accepted it, and it is not handed over again. It does
not say the recipient was told. A receiver that has sent the notice on to its recipient says so in the same
answer's body, `{"sent":{"messageId":"<that message's id>"}}`: a downstream send receipt. Anything else, or no
connection, leaves the notice `failed`, and it is sent again after a wait: one minute, doubling, at most fifteen.
Only the notice is sent again, never the search.

**The record.** Each notice has one file in `<outbox>/deliveries/`, named by its delivery id, a hash of
the event, the audience and the recipient, so restarts and retries keep it. Its `state` is `pending`,
`attempted` (written before the request goes out), `confirmed`, `failed` or `ambiguous`. A notice is
ambiguous when its request went out and no answer came back, or when the worker stopped between sending
it and recording the answer. An ambiguous notice is sent again only where `CLEAROTRON_NOTICE_DEDUPE=1`;
otherwise it waits for the operator to settle it with the receiver.

**Settling an uncertain notice.** The operator checks the receiver for the notice's delivery id, then says what it
found:

    clearotron notices list               # what waits: notices awaiting an automatic retry, and each to check
    clearotron notices received <id>      # the receiver holds it: that notice alone is confirmed, nothing settled
    clearotron notices absent <id>        # it does not: that notice alone is sent again, under the same id

Where the answer stays unknown, nothing is given and the notice stays ambiguous. Every command prints the lines
`clearotron status` prints for what still waits, and nothing of the record: no recorded reason, delivery detail or
code. An answer the record does not take (an unknown id, a notice already confirmed, a superseded one) exits 4.

A stopped run's notice that a later event has taken over keeps its own outcome in the install's record, marked
`superseded`: `later-failure` when the run stopped again, or `report` when it recovered and owes its report.
Such a notice is sent again by nothing, so it is not among the lines that wait, and `absent` on it is not taken. Only
the current event's notice asks anything of the operator. A notice whose
failure carries no `failureId` is never taken for superseded.

**Settling the send.** A stopped run's owed send is settled only by a downstream send receipt for the person
who placed it. The settle is made exactly as `mark_sent` makes it: `.sent` is written with `via: "notice-route"`
and the receipt's `messageId`, `sendPending` is cleared, and the run's markers are removed. A bare `2xx` settles
nothing, and neither does the delivery id, which is minted before the send. The settle is bound to the failure and
the person the notice was about, as recorded when the notice was first seen, and the failure is read again as the
settle is written. Where the run has since recovered and owes its report, or has stopped again, or its failure
packet carries no `failureId` (one written before packets carried it), the run stays owed. Otherwise it is
settled by the courier's `mark_sent`, or an operator's attestation of the send. A run already settled is not sent
at all.

## Legacy notes

- The `delivered` outbox marker's plain-text body (agent id) predates the JSON packets and is
  kept for compatibility with `driver/deliver-trigger.sh`, **one deployment's reference wake**. Its units no
  longer ship, and the packaged install runs no outbox watcher: the integrator wakes itself. The script is not
  part of the headless product contract; the full packet is always in `_driver/delivery.json`.

## One report per run

A run publishes ONE report document per mark, on every lane. There is no internal variant and no second
one for outside readers, and nothing writes `report.client.html` — internal working material (staff notes, the
model's register estimate) is not stripped from the report, it is not in the report: it lives in the
audit workbook. Two renderings of one run is how the wrong link gets sent.

Beside it the run publishes `report-data.json`: the run as data — level identity, bands, per-mark
points, evidence links, register counts. That is the input a bespoke, forwardable email is drafted
from. A clearance and a Knockout write different shapes, and the `schema` field names which:
`report-data/clearance-1` or `report-data/knockout-1`, each described by a JSON Schema in
[report-data/](report-data/). Runs published before the shapes were named carry `report-data/1` for
both, and keep it: a published file is never rewritten. The engine composes exactly one email shape, a cover note
pointing at the report; per-company formatting is not a config knob.

The second document was a real hazard while it existed: any surface that opened a report **by file
path** bypassed the serve-time preparation, so a non-staff path pointed at the wrong file served
the internal report. Two properties close that, and both are load-bearing for anyone building a
surface for non-staff readers on this engine:

- **Publish writes one file.** No lane produces `report.client.html`, and the per-company index
  (`customer/<key>/index.html`) links `report.html` (`publish/index.mjs`) with no split language.
- **One preparation chokepoint.** What a non-staff reader receives is prepared by the portal's
  `readReport()` (`driver/portal-report.mjs`, `staff:false`), which removes the reader-visible
  deltas — `[internal]` review tails, the internal band/reviewer shorthand, the staff Ask AI
  connector — in one place, rather than at render time into a second document.

**A surface for non-staff readers must read through `readReport()`, never open a report by path.** That is
the whole guarantee: the preparation is on the read, so a surface that skips it serves unprepared
bytes. Pool directories from before the change may still hold a `report.client.html`; nothing reads
those files, and `publish/pool-admin.mjs` deliberately leaves them alone rather than retrofitting
them.

## Machine QC is a record, not a gate

A finished report ALWAYS reaches the reviewing lawyer, the run always ends `delivered`, and a run you
have access to is always listed and always served. The machine checks
(`evaluateClientGate`: stale corrections, a failed escalation, registry arithmetic, record-match
fidelity, correction consistency, a blocked-tool explanation for missing coverage, unreadable
findings, a quarantined finding, and an absent required publish input) run at publish, and their
result decides nothing about who may read.
There is no preflight that fails a run before anything touches the pool, and no readiness state.

- **Telemetry.** On failure the pipeline logs a **`machine-qc-failed`** event to
  `_driver/run.jsonl`: the plain-language `reasons[]` always, plus stable `reasonCodes[]`
  whenever the evaluation produced them — so a classifier reading the spine never hashes prose.
  Nothing emits a `client-gate-closed` event; a watcher looking for one sees nothing on a run whose
  QC failed.
- **The record.** `meta.json` keeps the historical stamp name — `clientGate: { released, reasons }`
  — so old and new metas read uniformly, and the `.published` sentinel carries the same object as
  the publish-time observability copy. The staff archive index derives its `⚠ QC` pill from it (a
  staff surface only, pointing the reviewer at the workbook), and the audit workbook's Summary
  carries a plain `⚠ Machine QC` row. The `⛔ Not released to the client` row is retired with the
  release decision it announced.
- **Nothing is suppressed.** No held-run state; no `clientReady`/`defects` on `status.json`, the
  outbox packet or the sentinel; one completion message for every delivered run. The portal run
  list, the report route and the workbook route answer for anyone with access to the run.
- **The report says nothing about itself.** ZERO banners or QC flags at any level. A defect that
  changes the LEGAL ANSWER is the verdict clamp's job and rides the report as a fact about the mark
  (a CONDITIONAL/BLOCKING verdict) — never as a warning about the document.
- **The defects are enumerated, in the reader's language.** A record nobody reads
  is not a record: the surviving failures are enumerated on the audit workbook the reviewing lawyer
  keeps — the Summary's machine-check rows, beside the report link, as a warning that never delays or
  withholds the artifact. That enumeration is the code-owned projection (`predelivery-lint.mjs`
  `deliveryFlagLines`): one plain sentence per failing check, with a count. The checks' own `detail`
  never leaves the internal lane — it quotes fetch causes, register URIs, model field names and
  instructions to whoever re-runs the job. **The cover note carries no machine-check block**, on
  either lane: `emailBodyHtml` is sent verbatim to `forwarderEmail`, which on a run started by someone outside
  the operator's staff is that person's own address, and a failing internal check does not change what
  was searched, so that reader cannot act on it. One enumeration surface, and it is the one the reviewer
  already opens.

### The knockout lane runs a SUBSET of the predelivery lint

`publishKnockout` runs the applicable subset over the merged findings, writes
`_driver/predelivery-lint.json`, and projects the report-surface failures (`deliveryFlagLines` — one
projection, never a second composed at the mail) onto the one delivery surface that carries them: a
conditional **Machine Checks** sheet on the audit workbook. No flags ⇒ no block and no sheet, a
byte-identical workbook — and the cover note is byte-identical either way, because it renders none of
them. `qcFlags` still reaches `composeKnockoutEmail`; that seam simply does not print it.

**Why a subset.** The clearance lint exists because clearance surfaces are model-authored prose
whose numbers and cross-references can drift from the stores. The knockout deliverable is already
the store-rendered end-state: `publishKnockout` renders from validated `knockout-findings.json`, and
`validateMergedFindings` plus the per-chunk validators are its own lint — schema, ladder vocabulary,
plan-parity, degraded-parity, tone, quantitative claims, URL receipts. Most clearance checks then
read surfaces this lane does not produce: no register record store (it counts hits, it does not
retrieve records), no actions register, no verdict sidecar, no `clientSummary`, no card assembly, no
reviewer correction cycle, no intake-ask register.

So the checks that run are exactly those whose whole input is model-authored text —
**permission-prose**, **scope-numbers-in-prose**, **counting-consistency**,
**wipo-designation-language**, **prescription-prose**. Every other clearance check is listed in the
receipt under `notApplicable` with the reason its input does not exist here
(`KNOCKOUT_ABSENT_BY_DESIGN` in `driver/predelivery-lint.mjs`). That is a third state,
and it is the point: a check that cannot apply is recorded as absent, never as a silent pass, and
never as a `pass:false` that would project to the lawyer as a defect.

**Why the lane cannot simply skip the lint.** The lint receipt IS the workbook's QC record,
so a lane that writes no`_driver/predelivery-lint.json` produces an *empty* QC record
rather than a deliberately-absent one — and an empty record reads as "not evaluated", never
"passed". And since recorded defects reach the reviewing lawyer only through the projected
machine-check sheet on the audit workbook, a lane with nothing to project is a lane whose
defects reach nobody.

Two properties are load-bearing:

- **Flags, not fails.** Nothing added can refuse, delay or re-order a knockout delivery. The hard
  gate on this lane is unchanged and still lives in `verify-knockout.mjs` (the chunk validator's
  permission-prose re-ask + the merged-file backstop), which refuses the run long before publish is
  called. The publish-path lint decides nothing, and a lint that throws costs a receipt, not a
  delivery. The knockout lane never reaches `evaluateClientGate`, so its receipt is read by no gate.
- **Only report-surface failures are projected.** Every projected sentence says "the report …", and
  the lane's internal working prose (staff notes, the model's register estimate) is workbook
  material, not the reader's document. It is scanned, and its failures stay in the receipt.

One thing the subset closes rather than re-records: the hard gate's merged span is the executive
summary plus each mark's `contextFraming`/`basis`/`factors`/`counterFactors`/`mitigation`/`bullets`/
`purpleNotes`/`registerEstimate` (`mergedProse` in `verify-knockout.mjs`) — it does not
cover `findings[].name`/`.description`, which the report renders onto the page. A fabricated
tool-blocked excuse there used to ship; it is now flagged to the lawyer holding the report.

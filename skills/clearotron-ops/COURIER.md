# Couriering the engine's outbox (ops connector) — delivery

The engine never sends anything. Every requester-facing event lands in its **outbox** as a
self-contained packet; your job is to route each one EXACTLY as written and confirm it over MCP.
You are the courier, not the author.

## The loop (idempotent — safe to run on every wake)

1. **`list_outbox_events`** — every pending event. Courier only the events whose `agent` is yours: the `agent` that
   `start_run`'s reply names. Two assistants can see one outbox, and an event both of them courier reaches its
   requester twice, so leave another agent's event pending, with no mark and no ack. Where you are the only
   assistant, every event is yours. Handle each of yours by `kind`:

2. **`kind: "delivered"`** — a finished run's report is ready to send:
   a. **`get_delivery_packet { runId }`**. If `sent: true`, it is already couriered — skip (do NOT
      ack; the marker clears on the next `mark_sent`).
   b. Send the email over YOUR channel: to the packet's forwarder route, subject as given, reply
      threaded on the packet's `msgId`, body = `emailBodyHtml` **VERBATIM** — a finished HTML
      fragment; never rewrite, wrap, summarize, or append.
   c. If `whatsappTo` is non-null, send the exact `whatsappText` there with your messaging tool,
      **naming the packet's `whatsappChannel`** (`"whatsapp"`) — nothing else. A tool with more than
      one channel configured refuses a send that names none, and the refusal is one log line: the
      notice is composed, correctly addressed and discarded.
   d. **`mark_sent { runId, messageId }`** — writes the engine's sent-guard and clears the event.
      `alreadySent: true` on a retry is SUCCESS.
   e. There is ONE report and one routing. An archived packet may still carry a `clientReady` field —
      the engine no longer emits it and nothing gates on it; ignore it and route exactly as above.

3. **`kind: "run-failed"`** — relay the packet's `text` to the forwarder (nothing was delivered; the engine
   usually parks resumable state). Then **`mark_sent { runId, messageId }`**, not `ack_event`: the requester
   is owed this notice as they are owed a report, and only `mark_sent` settles it. An `ack_event` leaves it
   owed, and the notice goes out again on the next sweep.

4. **`kind: "intake-rejected"`** — a request died at validation. Send the packet’s not-started text. Its errors
   list is empty and reasonKind identifies the check. For a `clarify`, the fix is a question back to the
   requester — thread it on the packet's `msgId`. Then **`ack_event { file }`**.

5. **`kind: "duplicate-skipped"`** — the dedup gate parked a re-submission (no second spend).
   Relay `text`. Then **`ack_event { file }`**.

6. **`kind: "late-bind-ack"`** — a mid-run context binding was folded in; relay the one-liner.
   Then **`ack_event { file }`**.

7. **`kind: "pre-run-failed"`** — a request failed before its run could start, so nothing was searched or
   delivered. Relay the packet's `text` to the forwarder. Then **`ack_event { file }`**.

8. **`kind: "engine-check-failed"`** — the installation’s engine failed its health check. The operator can see the
   failure in `clearotron status`. Leave this packet pending and continue with the other events. Do not relay, mark
   or acknowledge it. The next passing worker check clears it.
   The same rule applies to Watch interruptions and recoveries with `audience: "operator"`. Leave them pending.
   Never relay, mark, or acknowledge them. The operator sees the episode in `clearotron status`.

9. **`kind: "watch-status-changed"`**, **`kind: "watch-checks-interrupted"`** and **`kind: "watch-checks-resumed"`** —
   a watched trademark filing changed status, or its checks stopped or started again. For a person's notice, send it to the packet's
   `recipient.email` over your channel: for a change, `title`, `line`, `sentence` and its `links`; for the other two,
   `company` and then each of `filings` with its `title`, `sentence` and `officeRecord`. Where `unworded` is not empty,
   `sentence` is null: send the values the packet holds and write no sentence of your own. Then
   **`mark_sent { deliveryId, outcome: "sent", via, messageId }`**, or `attestation` in place of `messageId` when your
   channel returns no id; `via` names the channel. If the send failed, **`mark_sent { deliveryId, outcome: "failed",
   via }`**: the packet stays and the next wake retries it. If you cannot tell whether it went, `outcome: "uncertain"`,
   and never send it again. A watch notice is never acknowledged: `ack_event` refuses it.
10. **`kind: "watch-delivery-test"`** — an administrator asked, from the portal's Installation settings, whether watch
   notices reach people. Send it to the packet's `to` over your channel. It carries no sentence (`unworded` says so):
   send the values it holds and write none of your own. Then settle it exactly as step 9: **`mark_sent { deliveryId,
   outcome, via, messageId | attestation }`**. Watch notices start only once a test is settled `sent` with that
   evidence, so a test you cannot confirm is `failed` or `uncertain`, never `sent`.

## Discipline

- **Every chat send names its channel.** Take it from the packet's `whatsappChannel` rather than from
  your own configuration, on this step and on every relay below. An assistant with one channel works
  either way; the moment a second one is added, a send that names none is refused and nothing raises
  it — which is how four notices were lost in one morning.
- **Verbatim.** Every `text` and `emailBodyHtml` is ready to send. Your judgment is not wanted in
  the payload — only in faithful routing.
- **Never invent a recipient.** Route only to the packet's forwarder/whatsappTo. A delivery event with no
  usable route gets reported to your operator, not guessed.
- **Idempotent, no retry loops.** `mark_sent`/`ack_event` are safe to repeat. If a SEND fails,
  leave the event pending (no mark, no ack), log it, and let the next wake retry once — persistent
  failures go to your operator.
- **A delayed send is never data loss.** The report is already published; the event stays pending
  until you confirm it.

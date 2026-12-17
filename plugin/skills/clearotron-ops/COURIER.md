# Couriering the engine's outbox (ops connector) — delivery

The engine never sends anything. Every requester-facing event lands in its **outbox** as a
self-contained packet; your job is to route each one EXACTLY as written and confirm it over MCP.
You are the courier, not the author.

## Before sending

The operator assigns each clearance agent to one courier. Ask for that assignment before handling
a run. The `agent` in a `start_run` reply identifies the queue used for that order. A courier can
receive orders it never started. Orders without a named agent use `CLEAROTRON_DEFAULT_AGENT`
(`localagent` by default).

For personal Watch notices and tests, work only for recipients and companies the operator has
authorised you to serve. The packet's `agent` routes a wake. Several couriers may serve the same
recipient. Only the winner of **`claim_delivery`** may send.

**Every Watch email, including a test, requires two outbox reads.**

`list_outbox_events` → `claim_delivery` → **`list_outbox_events` again** → one email → `mark_sent`.

The second read must be the last call before the email. Never send directly from a claim or the first list.
Copy the top-level `title` exactly as the subject and as the first line of the body.
Only for the three notice kinds in step 9, if the title is absent, leave the subject blank and omit the missing line.
Leave `watch-activity` pending unless explicitly configured to deliver activity. Never claim, send, mark or acknowledge
an activity notice without its own valid title. A title inside a filing cannot supply the subject.
Read `displayLinks` in order. On a separate line for each link, copy its `label`, one space and its `href`.
The supplied labels are **Open watch**, **Office record** and **Board record**. Add no punctuation. Send each link once.
For an older packet without `displayLinks`, use the supplied label verbatim or the plain URL alone.
`openWatch` and `officeRecord` are field names, never labels.
Never invent a label or add a greeting, a signature or any other words.

**Check the actual operations connection before handling Watch.** Use the installation's
`clearotron mcp` or its operations HTTP connector. The plugin starts a pinned stable version,
which may lack Watch delivery. Inspect `tools/list` on the connection you will use. Require
`claim_delivery` and `mark_sent` with `deliveryId`, `courier`, `claimToken`, `outcome` and `via`
and no required `runId`. Require both permissions on the same key. If anything is missing or
unverified, **send nothing**, leave the Watch event pending and tell the operator.

## The loop (idempotent — safe to run on every wake)

1. **`list_outbox_events`** — every pending event. For clearances, match the event's `agent` to
   your operator's assignment. Leave another agent's event pending, with no mark and no ack.
   For Watch follow steps 8–10. Handle each event by `kind`.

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

9. **`kind: "watch-status-changed"`**, **`kind: "watch-checks-interrupted"`**, and **`kind: "watch-checks-resumed"`** —
   for a person's notice, first follow the claim procedure below. Send one email only to `recipient.email`.
   Keep the supplied wording and order. Omit null fields. For the links below use `displayLinks`
   on the notice or on each filing when present. Do not repeat the original URL fields.

   - For a change, send `title`, `line`, `sentence`, and `links`. If `sentence` is null and `unworded` names the
     reason, use the supplied `values` in its place and write no sentence of your own.
     A status-only courier ignores the optional `activity` section. Omit `activityDeliveryId` from
     `claim_delivery` and send the status alone. The activity stays saved.
   - Only a receiver configured to include the entire matching section in the same email may add
     `activity.deliveryId` as `activityDeliveryId` to the claim below. Keep the top-level `deliveryId`.
     Require the winning claim to echo the same `activityDeliveryId` and the second read to include the
     unchanged section. Otherwise send nothing. Send the status first, then the entries and the links
     once. Call `mark_sent` only for the top-level `deliveryId` with that claim's token. Never claim or
     confirm the section separately.
   - For a standalone **`watch-activity`** notice, a receiver configured for activity must pass the
     top-level ID as both `deliveryId` and `activityDeliveryId`. Require the grant to echo both and the
     second read to match. Use the supplied title, never a blank subject. In each filing, give the
     mark when the heading covers several filings, then `line`. For both standalone and mixed activity,
     copy `lines[].text` in order with each supplied document `href`, then `coverage` and `displayLinks`.
     Use each link once. Never restate a status or infer a missing day, result or deadline.
     Confirm only the top-level delivery with its own token.
   - For an interruption or recovery, send the top-level `title`, then `company`, then each entry in `filings`
     in order with its `title`, `sentence`, and `officeRecord`. For one filing, omit the repeated title if it
     matches the heading. If an older packet has no group title, omit it and keep every filing's details.

   **For both steps 9 and 10**, check `deliveryId` against your send record before sending.
   Leave operator alerts alone as in step 8. Verify the intended recipient and your authority to deliver.
   If no route is available, leave the event for a service that can deliver it. Never substitute a recipient.

   - Before submitting, call **`claim_delivery { deliveryId, courier }`** with your configured service name
     (1–100 characters). Send only on `ok: true`, `claimed: true`, a matching ID, a private `claimToken`
     and an unexpired `expiresAt`. Keep the token out of logs, chat, messages and the outbox.
     If a response is missing, negative, expired or unclear, **send nothing**. A repeat with the same
     name is a second claim.
   - **After each successful claim, call `list_outbox_events` again immediately before sending.**
     Find exactly one matching `deliveryId`. Verify that the kind, company, recipient, wording and links
     match the first packet, the route is still authorised and the claim has not expired. If the read
     fails or the packet is missing, ambiguous or changed, send nothing. Use only the second read
     to address and write the email. Copy `title` exactly as the subject and first body line.
     Follow the `displayLinks` rule above. A successful claim permits one submission. Use the same key,
     courier name and token for every confirmation. Set `via` to `"email"`. Never acknowledge a Watch
     message. `ack_event` refuses it.
   - After a confirmed send, call **`mark_sent { deliveryId, courier, claimToken, outcome: "sent", via, messageId }`**.
     If the channel returns no ID, supply written proof in `attestation` instead. On a lost reply,
     retry only `mark_sent` with the same proof and token. Treat `alreadySent: true` as success.
   - Only for a definite rejection or a known failure before submission, call
     **`mark_sent { deliveryId, courier, claimToken, outcome: "failed", via }`**. A retry requires a fresh claim.
   - If acceptance is unknown, record `outcome: "uncertain"` with the same claim and never resend.
     A claim left open for 65 minutes also becomes uncertain. Nobody can claim that message again.

10. **`kind: "watch-delivery-test"`** — first call `claim_delivery` as in step 9. After winning,
    **call `list_outbox_events` again** and apply all the checks in step 9 immediately before sending.
    Email the administrator only at the address in `to` on that second read. Copy `title` exactly as
    the subject without adding the organisation name. Repeat it on the first body line. Use only the supplied
    words and write none of your own. With an organisation name, send `title`, `line`, and `sentence` verbatim, in that order.
    When `line` is absent, send `title` and `sentence` on two consecutive lines only if they match these words exactly.
    Both lines belong in the body.

    ```text
    Test notification
    Watch notifications will arrive like this.
    ```

    If `unworded` contains `delivery-test`, a supplied wording field is blank, or the packet matches neither format, send nothing.
    If you hold the claim, record `failed` and report the problem to the operator so the administrator can request a new test.

    Settle as in step 9 with **`mark_sent { deliveryId, courier, claimToken, outcome, via, messageId | attestation }`**. Only a confirmed
    test starts Watch notices. A test you cannot confirm is `failed` or `uncertain`, never `sent`.
    After an uncertain test the administrator can choose **Repeat test** to request a new message.

## Discipline

- **Every chat send names its channel.** Take it from the packet's `whatsappChannel` rather than from
  your own configuration, on this step and on every relay below. An assistant with one channel works
  either way; the moment a second one is added, a send that names none is refused and nothing raises
  it — which is how four notices were lost in one morning.
- **Verbatim.** Every `text` and `emailBodyHtml` is ready to send. Your judgment is not wanted in
  the payload — only in faithful routing.
- **Never invent a recipient.** Use steps 9 and 10 for Watch. Otherwise route only to the packet's
  forwarder/whatsappTo. A delivery event with no usable route gets reported to your operator, not guessed.
- **Idempotent, no retry loops.** `mark_sent`/`ack_event` are safe to repeat. Record Watch failures as in
  step 9. If any other send fails, leave the event pending (no mark, no ack), log it, and let the next
  wake retry once. Report persistent failures to your operator.
- **A delayed send is never data loss.** The report is already published; the event stays pending
  until you confirm it.

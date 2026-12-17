// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE COURIER ROUTES EVERY EVENT THE OUTBOX CARRIES, TAKES ONLY ITS OWN, AND SETTLES A FAILURE NOTICE.
//
// The courier contract an assistant reads had no route for a request that failed before its run could start. It told
// the courier to acknowledge a failed run's notice, which leaves the notice owed, so the backstop sweep sends it again;
// only mark_sent settles one. And it did not scope a courier to its own agent's events, so two assistants that see one
// outbox could each send the same packet. This holds a route for every kind the delivery catalog lists, the failure
// notice settled with mark_sent, the scope to the courier's own agent, and the same in the delivery document's loop and
// in the reference wake's message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const flat = (rel) => read(rel).replace(/\s+/g, " ");
const COURIER = flat("skills/clearotron-ops/COURIER.md");
const CATALOG = [...read("docs/DELIVERY.md").matchAll(/^\| \*\*([a-z-]+)\*\* \|/gm)].map((m) => m[1]);
/** One numbered step of the loop, from its kind to the next kind's step. */
const step = (kind) => {
  const i = COURIER.indexOf(`**\`kind: "${kind}"\`**`);
  if (i < 0) return "";
  const j = COURIER.slice(i + 1).search(/ \d+\. \*\*`kind: | ## /);
  return COURIER.slice(i, j < 0 ? undefined : i + 1 + j);
};

test("the courier contract routes every event the delivery catalog lists, and a packet writer names each", () => {
  assert.ok(CATALOG.length >= 6, `guard: the delivery catalog was read (${CATALOG.join(", ")})`);
  // The Watch writer and the route both take their names from packet-names.mjs.
  const writers = ["driver/pipeline.mjs", "driver/pipeline-knockout.mjs", "driver/run-failed.mjs", "driver/runner.mjs", "mcp-server/lib/ops.mjs", "driver/engine/health.mjs", "driver/watch/packet-names.mjs"].map(read).join("\n");
  for (const kind of CATALOG) {
    assert.ok(writers.includes(`kind: "${kind}"`), `the catalog lists ${kind}, which no packet writer names`);
    assert.ok(step(kind), `the courier contract has no route for ${kind}`);
  }
});

test("the engine check's alert is left pending for the operator, and the no-route fallback is for delivery events alone", () => {
  // The alert names no order and no recipient: a courier with the full grant meets it, and must neither relay nor
  // settle it. The next passing check takes it back. A courier that took it for a packet with no usable route would
  // report it on every wake.
  assert.match(step("engine-check-failed"), /Leave this packet pending and continue with the other events\. Do not relay, mark or acknowledge it\. The next passing worker check clears it\./);
  assert.match(step("engine-check-failed"), /Watch interruptions and recoveries with `audience: "operator"`\. Leave them pending\. Never relay, mark, or acknowledge them\./);
  assert.ok(COURIER.includes("A delivery event with no usable route gets reported to your operator, not guessed."), "the fallback still covers every packet, the alert included");
});

test("a failed run's notice settles with mark_sent, and a request that became no run with ack_event", () => {
  const failed = step("run-failed");
  assert.match(failed, /mark_sent \{ runId, messageId \}/);
  assert.ok(!/Then \*\*`ack_event/.test(failed), "the courier is still told to acknowledge a failed run's notice, which leaves it owed");
  assert.match(step("pre-run-failed"), /Then \*\*`ack_event \{ file \}`\*\*/);
});

test("clearances use the operator's assignment and Watch requires a compatible connection before sending", () => {
  assert.ok(COURIER.includes("The operator assigns each clearance agent to one courier."));
  assert.ok(COURIER.includes("match the event's `agent` to your operator's assignment"));
  assert.ok(COURIER.includes("Leave another agent's event pending, with no mark and no ack"));
  assert.ok(!COURIER.includes("every event is yours"));
  for (const guide of [COURIER, flat("docs/DELIVERY.md")]) {
    assert.match(guide, /CLEAROTRON_DEFAULT_AGENT.*localagent/);
    assert.match(guide, /pinned stable.*tools\/list.*claim_delivery.*mark_sent.*claimToken.*runId.*send nothing/i);
    assert.match(guide, /65 minutes/);
    assert.match(guide, /fresh claim/);
    assert.match(guide, /Repeat test/);
  }
  assert.match(read("plugin/README.md"), /Without a successful claim, send nothing/);
});

test("the delivery loop and the reference wake say the same", () => {
  assert.ok(flat("docs/DELIVERY.md").includes("4. For the remaining kinds — `intake-rejected`, `duplicate-skipped`, `pre-run-failed`, "
    + "`late-bind-ack` — route the"));
  const wake = read("driver/deliver-trigger.sh");
  assert.ok(wake.includes("run-failed → relay its text + mark_sent"), "the reference wake still has a failed run's notice acknowledged");
  assert.ok(wake.includes("for assigned clearance events only"), "the reference wake does not keep the courier to its own events");
});

test("a watch notice settles with mark_sent by its deliveryId and its evidence, never with ack_event", () => {
  for (const kind of ["watch-status-changed", "watch-checks-interrupted", "watch-checks-resumed"]) {
    const s = step(kind);
    assert.match(s, /claim_delivery \{ deliveryId, courier \}.*claimed: true.*claimToken.*expiresAt/);
    assert.match(s, /mark_sent \{ deliveryId, courier, claimToken, outcome: "sent", via, messageId \}/, `${kind}: settled by its deliveryId with evidence`);
    assert.match(s, /`ack_event` refuses it/, `${kind}: never acknowledged`);
    assert.match(s, /write no sentence of your own/, `${kind}: never compose missing wording`);
  }
  assert.ok(read("driver/deliver-trigger.sh").includes("watch-delivery-test, require claim_delivery first. Send only once on claimed=true"),
    "the reference wake still tells a courier to acknowledge a watch notice or the delivery test");
  // The administrator's test settles the same way, and a test the courier cannot confirm is never reported sent: a
  // confirmed test is what starts watch notices for the installation.
  const t = step("watch-delivery-test");
  assert.match(t, /first call `claim_delivery`/);
  assert.match(t, /mark_sent \{ deliveryId, courier, claimToken,\s+outcome, via, messageId \| attestation \}/, "the test is settled by its deliveryId with evidence");
  assert.match(t, /write none of your own/, "the courier adds no wording");
  assert.match(t, /never `sent`/, "a test the courier cannot confirm is failed or uncertain");
});

test("both Watch routes require another outbox read after a claim and use only the supplied words", () => {
  assert.equal(flat("plugin/skills/clearotron-ops/COURIER.md"), COURIER);
  assert.ok(COURIER.includes("`list_outbox_events` → `claim_delivery` → **`list_outbox_events` again** → one email → `mark_sent`"));
  assert.match(COURIER, /Copy the top-level `title` exactly as the subject and as the first line of the body/);
  assert.match(COURIER, /supplied label verbatim or the plain URL alone/);
  assert.match(COURIER, /`displayLinks`.*`label`.*`href`.*Open watch.*Office record/);
  assert.match(COURIER, /field names, never labels/);
  assert.match(COURIER, /Only for the three notice kinds in step 9.*leave the subject blank/);
  assert.match(COURIER, /Leave `watch-activity` pending.*Never claim, send, mark or acknowledge an activity notice without its own valid title/);
  assert.doesNotMatch(COURIER, /(?:openWatch|officeRecord)\s*:/);
  assert.match(step("watch-status-changed"), /After each successful claim, call `list_outbox_events` again.*company, recipient, wording and links.*send nothing/);
  assert.match(step("watch-delivery-test"), /After winning, .*call `list_outbox_events` again.*Repeat it on the first body line/);
});

test("the courier keeps the group heading and the supplied details of each filing in one email", () => {
  const notice = step("watch-status-changed");
  assert.match(notice, /only to `recipient\.email`/);
  assert.match(notice, /`title`, `line`, `sentence`, and `links`/);
  assert.match(notice, /top-level `title`, then `company`, then each entry in `filings`/);
  assert.match(notice, /`title`, `sentence`, and `officeRecord`/);
  assert.match(notice, /omit the repeated title/);
  assert.match(notice, /older packet has no group title, omit it/);
  assert.match(notice, /check `deliveryId` against your send record before sending/);
  assert.match(notice, /retry only `mark_sent`/);
});

test("the courier uses the test's own address and wording and never assembles a message from an older packet", () => {
  const t = step("watch-delivery-test");
  assert.match(t, /only at the address in `to`/);
  assert.match(t, /`title`, `line`, and `sentence` verbatim, in that order/);
  assert.match(t, /When `line` is absent, send `title` and `sentence` on two consecutive lines only if they match these words exactly/);
  assert.match(read("skills/clearotron-ops/COURIER.md"), /\n    Test notification\n    Watch notifications will arrive like this\.\n/);
  assert.match(t, /a supplied wording field is blank, or the packet matches neither format, send nothing/);
  assert.match(t, /`unworded` contains `delivery-test`.*send nothing.*`failed`/);
  assert.doesNotMatch(t, /send the values|carries no sentence/i);
});

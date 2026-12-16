// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — comparing a read with the last good one, and when a filing's checks are interrupted; invented reads
//
// A WATCH REPORTS EACH STATUS CHANGE, AND NOTHING ELSE.
//
// Unchanged, changed, repeated and out-of-order replies; A → B → A; two transitions on one date; an unchanged status
// in new words; a missing date; a delayed source replaced by a current one; a source change that cannot be compared.
// Then the interruption rule: a rejected key at once, a full day with a missed attempt, and a daily check coming due.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareReads } from "../watch/compare.mjs";
import { interruptionOf, HOUR_MS, DAY_MS } from "../watch/health.mjs";

const read = (key, date, readAt, over = {}) => ({
  office: "EU", applicationNumber: "099999952", source: "euipo", statusKey: key,
  status: { text: key[0] + key.slice(1).toLowerCase().replace(/_/g, " "), code: key, date }, readAt, history: null, ...over,
});
const A = read("APPLICATION_PUBLISHED", "2026-11-02", "2026-12-01T09:00:00Z");

test("the first read is the starting point and announces nothing", () => {
  assert.deepEqual(compareReads(null, A), { kind: "first" });
});

test("the same status again is unchanged, and the same status in new words is wording only", () => {
  assert.equal(compareReads(A, read("APPLICATION_PUBLISHED", "2026-11-02", "2026-12-01T10:00:00Z")).kind, "unchanged");
  const reworded = read("APPLICATION_PUBLISHED", "2026-11-02", "2026-12-01T10:00:00Z", { status: { text: "Application published.", code: "APPLICATION_PUBLISHED", date: "2026-11-02" } });
  assert.equal(compareReads(A, reworded).kind, "wording-only");
});

test("a new status is one transition from the kept status to the new one", () => {
  const B = read("OPPOSITION_PENDING", "2026-12-03", "2026-12-03T09:00:00Z");
  const v = compareReads(A, B);
  assert.equal(v.kind, "changed");
  assert.deepEqual(v.transitions.map((t) => [t.from.key, t.to.key, t.to.date, t.detectedAt]), [["APPLICATION_PUBLISHED", "OPPOSITION_PENDING", "2026-12-03", "2026-12-03T09:00:00Z"]]);
});

test("A → B → A is two transitions, and two changes on one date are two", () => {
  const B = read("OPPOSITION_PENDING", "2026-12-03", "2026-12-03T09:00:00Z");
  const backToA = read("APPLICATION_PUBLISHED", "2026-12-03", "2026-12-03T10:00:00Z");
  assert.equal(compareReads(A, B).transitions.length, 1);
  assert.deepEqual(compareReads(B, backToA).transitions.map((t) => t.to.key), ["APPLICATION_PUBLISHED"], "the same date, a different status: a change");
  const withHistory = read("APPLICATION_PUBLISHED", "2026-12-03", "2026-12-03T11:00:00Z", { history: [{ key: "OPPOSITION_PENDING", date: "2026-12-03" }] });
  assert.deepEqual(compareReads(A, withHistory).transitions.map((t) => [t.from.key, t.to.key]),
    [["APPLICATION_PUBLISHED", "OPPOSITION_PENDING"], ["OPPOSITION_PENDING", "APPLICATION_PUBLISHED"]], "the source's history shows the round trip");
  assert.equal(compareReads(A, read("APPLICATION_PUBLISHED", "2026-12-03", "2026-12-03T11:00:00Z")).kind, "unchanged", "without history a round trip between checks is not seen, and is not invented");
});

test("an older reply never rolls the status back: an earlier office date, or a read made before the kept one", () => {
  const B = read("REGISTERED", "2026-12-10", "2026-12-10T09:00:00Z");
  assert.deepEqual(compareReads(B, read("APPLICATION_PUBLISHED", "2026-11-02", "2026-12-10T10:00:00Z")), { kind: "stale", reason: "earlier-office-date" });
  assert.deepEqual(compareReads(B, read("OPPOSITION_PENDING", "2026-12-10", "2026-12-10T08:00:00Z")), { kind: "stale", reason: "earlier-read" });
});

test("an undated status still changes on its code", () => {
  const undated = read("REGISTERED", null, "2026-12-10T09:00:00Z");
  assert.equal(compareReads(A, undated).kind, "changed");
  assert.equal(compareReads(undated, read("REGISTERED", null, "2026-12-10T10:00:00Z")).kind, "unchanged");
});

test("a source whose codes are not the office's own cannot be compared, and announces nothing", () => {
  assert.equal(compareReads(A, read("REGISTERED", "2026-12-10", "2026-12-10T09:00:00Z", { source: "another-source" })).kind, "source-changed");
});

test("a refused or missing key interrupts at once, each named for what it was; another failure only after a full day", () => {
  const lastValidAt = "2026-12-10T09:00:00Z";
  const at = (h) => new Date(Date.parse(lastValidAt) + h * HOUR_MS);
  assert.deepEqual(interruptionOf({ lastValidAt, lastAttempt: { at: at(1).toISOString(), kind: "denied", cause: null }, now: at(1), intervalMs: HOUR_MS }),
    { interrupted: true, reason: "key-refused", since: at(1).toISOString() }, "the office refused the key it was sent");
  assert.deepEqual(interruptionOf({ lastValidAt, lastAttempt: { at: at(1).toISOString(), kind: "denied", cause: "no-credential" }, now: at(1), intervalMs: HOUR_MS }),
    { interrupted: true, reason: "key-missing", since: at(1).toISOString() }, "no key was there to send, so no request was made");
  assert.equal(interruptionOf({ lastValidAt, lastAttempt: { at: at(23).toISOString(), kind: "temporary" }, now: at(23), intervalMs: HOUR_MS }).interrupted, false);
  assert.deepEqual(interruptionOf({ lastValidAt, lastAttempt: { at: at(24).toISOString(), kind: "temporary" }, now: at(24), intervalMs: HOUR_MS }),
    { interrupted: true, reason: "no-valid-read", since: new Date(Date.parse(lastValidAt) + DAY_MS).toISOString() });
});

test("a healthy daily check coming due is not an interruption; a missed one is", () => {
  const lastValidAt = "2026-12-10T09:00:00Z";
  const at = (h) => new Date(Date.parse(lastValidAt) + h * HOUR_MS);
  assert.equal(interruptionOf({ lastValidAt, now: at(24), intervalMs: DAY_MS }).interrupted, false, "due now, not yet missed");
  assert.equal(interruptionOf({ lastValidAt, now: at(24.5), intervalMs: DAY_MS }).interrupted, false, "inside its grace");
  assert.equal(interruptionOf({ lastValidAt, now: at(25), intervalMs: DAY_MS }).interrupted, true, "its grace has run out without a valid read");
  assert.equal(interruptionOf({ lastValidAt: "not a time", now: at(48), intervalMs: DAY_MS }).interrupted, false);
});

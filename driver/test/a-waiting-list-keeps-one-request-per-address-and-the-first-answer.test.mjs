// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// — A WAITING LIST KEEPS ONE REQUEST PER ADDRESS, AND THE FIRST ANSWER SETTLES IT.
//
// Requests for access wait in a list until one of the people who admit newcomers answers. The list is the record:
// a second request from the same address joins the first, the first answer is final and names who gave it, and
// each notice about a request goes out once to each person it is owed to. Every name and address here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addRequest, listRequests, answerRequest, claimNotice, markNotice, claimSummary, markSummary, summariseRequests,
  validateRequest, requestIdOf, requestsDir, dayOf, RequestRefused, CLAIM_HOLD_MS,
} from "../access-requests.mjs";

const fresh = () => mkdtempSync(join(tmpdir(), "waiting-list-"));
const ASK = Object.freeze({
  name: "Ana Field", email: "Ana.Field@Ridgeline.example", firm: "Ridgeline Partners", role: "Trade mark counsel",
  country: "CH", wantsToSearch: "A name for a new coffee brand", termsAccepted: true,
});
const T0 = new Date("2026-12-18T08:12:44Z");
const later = (ms) => new Date(T0.getTime() + ms);

test("a request is kept with its fields cleaned, its address in lower case and the terms version it accepted", () => {
  const root = fresh();
  const { id, joined } = addRequest(root, { ...ASK, name: "  Ana \t Field ", extra: "dropped" }, { termsVersion: "trial-terms-1", now: T0 });
  assert.equal(joined, false);
  assert.equal(id, requestIdOf("ana.field@ridgeline.example"));
  const [r] = listRequests(root, { by: "assistant-north", now: T0 }).requests;
  assert.equal(r.name, "Ana Field");
  assert.equal(r.email, "ana.field@ridgeline.example");
  assert.deepEqual(r.terms, { version: "trial-terms-1", acceptedAt: T0.toISOString() });
  assert.equal(r.answer, null);
  assert.ok(!Object.hasOwn(r, "extra"), "a field the list does not know is not kept");
});

test("every field is required, the address must be one address, and the terms must be accepted", () => {
  for (const field of ["name", "email", "firm", "role", "country", "wantsToSearch"]) {
    assert.throws(() => validateRequest({ ...ASK, [field]: "  " }), (e) => e instanceof RequestRefused && e.problem === field);
  }
  for (const bad of ["no-at-sign.example", "two@@ridgeline.example", "a@b", "a b@ridgeline.example", "a@ridgeline.example,b@x.example"])
    assert.throws(() => validateRequest({ ...ASK, email: bad }), (e) => e.problem === "email", bad);
  assert.throws(() => validateRequest({ ...ASK, termsAccepted: "true" }), (e) => e.problem === "terms");
  assert.throws(() => validateRequest({ ...ASK, wantsToSearch: "x".repeat(1001) }), (e) => e.problem === "wantsToSearch");
});

test("a second request from the same address joins the first and changes neither its fields nor its answer", () => {
  const root = fresh();
  addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  answerRequest(root, { id: requestIdOf(ASK.email), decision: "no", by: "assistant-south", now: later(1000) });
  const again = addRequest(root, { ...ASK, email: "ana.field@ridgeline.example", firm: "Ridgeline Partners LLP" }, { termsVersion: "trial-terms-1", now: later(2000) });
  assert.equal(again.joined, true);
  const [r] = listRequests(root, { state: "all", by: "assistant-north", now: later(3000) }).requests;
  assert.equal(r.firm, "Ridgeline Partners");
  assert.equal(r.laterCount, 1);
  assert.equal(r.laterRequests[0].firm, "Ridgeline Partners LLP");
  assert.equal(r.answer.decision, "no", "a later request never reopens the answer");
  assert.equal(readdirSync(requestsDir(root)).filter((n) => n.endsWith(".json")).length, 1);
});

test("the first answer settles a request; a second, from anyone, is told the first and changes nothing", () => {
  const root = fresh();
  const { id } = addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  const first = answerRequest(root, { id, decision: "yes", by: "assistant-south", now: later(1000) });
  assert.deepEqual([first.settled, first.decision, first.by], [true, "yes", "assistant-south"]);
  assert.deepEqual(first.enrolment, { state: "waiting" });
  const second = answerRequest(root, { id, decision: "no", by: "assistant-north", now: later(2000) });
  assert.equal(second.settled, false);
  assert.deepEqual(second.alreadyAnswered, { decision: "yes", by: "assistant-south", at: later(1000).toISOString() });
  const [r] = listRequests(root, { state: "answered", by: "assistant-north" }).requests;
  assert.equal(r.answer.by, "assistant-south");
  assert.throws(() => answerRequest(root, { id: "ar-0000000000000000", decision: "yes", by: "assistant-south" }), /no access request/);
  assert.throws(() => answerRequest(root, { id, decision: "maybe", by: "assistant-south" }), /yes or no/);
});

test("a no leaves nothing to enrol and no welcome to send", () => {
  const root = fresh();
  const { id } = addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  const no = answerRequest(root, { id, decision: "no", by: "assistant-north", now: later(1000) });
  assert.equal(no.enrolment, null);
  const [r] = listRequests(root, { state: "answered", by: "assistant-north" }).requests;
  assert.ok(!r.owedToYou.includes("welcome"));
  assert.equal(claimNotice(root, { id, notice: "welcome", by: "assistant-north" }).claimed, false);
});

test("a new request is owed once to each key, and a claim taken is not offered again", () => {
  const root = fresh();
  const { id } = addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  for (const by of ["assistant-north", "assistant-south"])
    assert.deepEqual(listRequests(root, { by, now: T0 }).requests[0].owedToYou, ["request"]);
  const claim = claimNotice(root, { id, notice: "request", by: "assistant-north", now: later(1000) });
  assert.equal(claim.claimed, true);
  assert.equal(claim.request.email, "ana.field@ridgeline.example");
  assert.deepEqual(claimNotice(root, { id, notice: "request", by: "assistant-north", now: later(2000) }).state, "claimed");
  assert.equal(claimNotice(root, { id, notice: "request", by: "assistant-south", now: later(2000) }).claimed, true, "the other key's notice is its own");
  assert.equal(markNotice(root, { id, notice: "request", outcome: "sent", via: "whatsapp", by: "assistant-north", now: later(3000) }).state, "sent");
  assert.deepEqual(listRequests(root, { by: "assistant-north", now: later(4000) }).requests[0].owedToYou, []);
  assert.equal(claimNotice(root, { id, notice: "request", by: "assistant-north", now: later(5000) }).state, "sent");
});

test("a failed send gives the claim back; an unconfirmed claim is never offered again", () => {
  const root = fresh();
  const { id } = addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  claimNotice(root, { id, notice: "request", by: "assistant-north", now: T0 });
  assert.equal(markNotice(root, { id, notice: "request", outcome: "failed", via: "email", by: "assistant-north", now: later(1000) }).state, "reopened");
  assert.equal(claimNotice(root, { id, notice: "request", by: "assistant-north", now: later(2000) }).claimed, true, "the next pass tries again");
  const stale = later(2000 + CLAIM_HOLD_MS + 1);
  assert.deepEqual(listRequests(root, { by: "assistant-north", now: stale }).requests[0].owedToYou, []);
  assert.equal(claimNotice(root, { id, notice: "request", by: "assistant-north", now: stale }).state, "uncertain");
  assert.throws(() => markNotice(root, { id, notice: "request", outcome: "sent", via: "email", by: "assistant-south" }), /no claim/);
  assert.throws(() => markNotice(root, { id, notice: "request", outcome: "sent", via: " ", by: "assistant-north" }), /via/);
});

test("once answered, the request notice is no longer owed and the answered notice is owed to the other key only", () => {
  const root = fresh();
  const { id } = addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  answerRequest(root, { id, decision: "yes", by: "assistant-south", now: later(1000) });
  const view = (by) => listRequests(root, { state: "answered", by, now: later(2000) }).requests[0].owedToYou;
  assert.deepEqual(view("assistant-north"), ["answered"]);
  assert.deepEqual(view("assistant-south"), []);
  assert.equal(claimNotice(root, { id, notice: "request", by: "assistant-north", now: later(2000) }).claimed, false);
  assert.equal(claimNotice(root, { id, notice: "answered", by: "assistant-south", now: later(2000) }).reason, "you gave the answer");
  assert.equal(claimNotice(root, { id, notice: "answered", by: "assistant-north", now: later(2000) }).claimed, true);
});

test("a record that cannot be read is named, never listed as if absent", () => {
  const root = fresh();
  addRequest(root, ASK, { termsVersion: "trial-terms-1", now: T0 });
  writeFileSync(join(requestsDir(root), `${requestIdOf("someone@else.example")}.json`), "{ not json");
  const listed = listRequests(root, { state: "all", by: "assistant-north" });
  assert.equal(listed.requests.length, 1);
  assert.deepEqual(listed.unreadable, [`${requestIdOf("someone@else.example")}.json`]);
});

test("the daily summary counts one Zurich day, is empty when nothing happened, and goes out once", () => {
  const root = fresh();
  // 23:30 UTC on 17 December is 00:30 on 18 December in Zurich.
  addRequest(root, ASK, { termsVersion: "trial-terms-1", now: new Date("2026-12-17T23:30:00Z") });
  const other = addRequest(root, { ...ASK, email: "ben.stone@quarry.example", name: "Ben Stone", firm: "Quarry & Co" }, { termsVersion: "trial-terms-1", now: new Date("2026-12-18T10:00:00Z") });
  answerRequest(root, { id: other.id, decision: "yes", by: "assistant-north", now: new Date("2026-12-18T11:00:00Z") });
  assert.equal(dayOf(new Date("2026-12-17T23:30:00Z")), "2026-12-18");
  const day = summariseRequests(root, { day: "2026-12-18" });
  assert.deepEqual(day.requests, { new: 2, yes: 1, no: 0, waiting: 1 });
  assert.equal(day.empty, false);
  assert.equal(summariseRequests(root, { day: "2026-12-19" }).empty, true);
  assert.equal(claimSummary(root, { day: "2026-12-19", by: "assistant-north" }).claimed, false, "nothing to report, nothing to send");
  const claim = claimSummary(root, { day: "2026-12-18", by: "assistant-north", now: new Date("2026-12-19T07:00:00Z") });
  assert.equal(claim.claimed, true);
  assert.deepEqual(claim.summary.requests, day.requests);
  assert.equal(claimSummary(root, { day: "2026-12-18", by: "assistant-south", now: new Date("2026-12-19T07:01:00Z") }).claimed, false, "once in all");
  assert.equal(markSummary(root, { day: "2026-12-18", outcome: "failed", via: "whatsapp", by: "assistant-north" }).state, "reopened");
  assert.equal(claimSummary(root, { day: "2026-12-18", by: "assistant-north", now: new Date("2026-12-19T07:05:00Z") }).claimed, true);
  assert.equal(markSummary(root, { day: "2026-12-18", outcome: "sent", via: "whatsapp", by: "assistant-north" }).state, "sent");
  assert.throws(() => summariseRequests(root, { day: "18.12.2026" }), /YYYY-MM-DD/);
});

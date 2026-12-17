// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the EU watch source against invented replies in the shape EUIPO's Trademark search 1.1.0 specifies
//
// THE EU WATCH SOURCE READS THE OFFICE'S OWN RECORD, IN PRODUCTION ONLY, AND NAMES EVERY OTHER ANSWER.
//
// Each arm hands the source a stand-in transport that answers the token request and the record request with an
// invented reply, records what was asked, and never reaches the network. The record shape is the specification's:
// `applicationNumber`, `status` (a named status), `statusDate`, `wordMarkSpecification`, `applicants`,
// `goodsAndServices`. A 404 carries the specification's problem object.
import { test } from "node:test";
import assert from "node:assert/strict";
import { euipoWatchSource, mapEuipoRecord } from "../watch/sources/euipo.mjs";
import { readFiling } from "../watch/office-read.mjs";

const PROD = { environment: "production", clientId: "invented-client", clientSecret: "invented-secret" };
const RECORD = {
  applicationNumber: "099999952", applicationLanguage: "en", status: "APPLICATION_PUBLISHED", statusDate: "2026-11-02",
  wordMarkSpecification: { verbalElement: "Vellunox" }, applicants: [{ office: "EM", name: "Example Studio" }],
  goodsAndServices: [{ classNumber: 9, description: [{ language: "en", terms: ["invented terms"] }] }],
};
const answer = (status, body, headers = {}) => ({ status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), headers: { get: (h) => headers[h.toLowerCase()] ?? null } });

/** A transport answering in order from `script`, keeping every request it saw. */
function transport(...script) {
  const seen = [];
  const send = async (url, init = {}) => {
    seen.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {} });
    const next = script.shift();
    if (!next) throw new Error("the stand-in transport ran out of answers");
    if (next instanceof Error) throw next;
    return next;
  };
  return { send, seen };
}
const TOKEN = answer(200, { access_token: "invented-token", expires_in: 7200 });
const read = (cfg, t, number = "99999952") => readFiling({ office: "EU", number }, { source: euipoWatchSource(cfg, { send: t.send }), now: () => new Date("2026-12-15T09:00:00Z") });

test("a published application is read from the production record, with its leading zero", async () => {
  const t = transport(TOKEN, answer(200, RECORD));
  const r = await read(PROD, t);
  assert.equal(r.ok, true);
  assert.deepEqual(r.status, { text: "Application published", code: "APPLICATION_PUBLISHED", date: "2026-11-02" });
  assert.deepEqual([r.mark, r.owners, r.classes], ["Vellunox", ["Example Studio"], [9]]);
  assert.equal(t.seen[0].url, "https://euipo.europa.eu/cas-server-webapp/oidc/accessToken");
  assert.equal(t.seen[1].url, "https://api.euipo.europa.eu/trademark-search/trademarks/099999952");
  assert.equal(t.seen[1].headers.Authorization, "Bearer invented-token");
  assert.equal(t.seen[1].headers["X-IBM-Client-Id"], "invented-client");
});

test("the sandbox, or no environment at all, is refused before any request", async () => {
  for (const [environment, reason] of [["sandbox", "test-environment"], ["", "environment-unset"], [undefined, "environment-unset"]]) {
    const t = transport();
    const r = await read({ ...PROD, environment }, t);
    assert.deepEqual([r.kind, r.reason], ["unavailable-source", reason]);
    assert.equal(t.seen.length, 0);
  }
});

test("a missing credential is denied before any request; a refused one is denied by its answer", async () => {
  const none = transport();
  assert.deepEqual([(await read({ environment: "production" }, none)).kind, none.seen.length], ["denied", 0]);
  assert.equal((await read(PROD, transport(answer(401, { type: "/problems/unauthorized", detail: "Invalid client id or secret." })))).kind, "denied");
  assert.equal((await read(PROD, transport(answer(400, { error: "invalid_client" })))).kind, "denied");
  assert.equal((await read(PROD, transport(TOKEN, answer(403, { detail: "Not registered to plan." })))).kind, "denied");
});

test("an expired token is replaced once, and a second refusal is denied", async () => {
  const t = transport(TOKEN, answer(401, {}), answer(200, { access_token: "second-token" }), answer(200, RECORD));
  assert.equal((await read(PROD, t)).ok, true);
  assert.equal(t.seen[3].headers.Authorization, "Bearer second-token");
  assert.equal((await read(PROD, transport(TOKEN, answer(401, {}), TOKEN, answer(401, {})))).kind, "denied");
});

test("a filing the office does not hold is absent", async () => {
  const problem = { type: "https://dev.euipo.europa.eu/problems-registry/not-found", title: "Not found", status: 404, detail: "The requested resource was not found", code: "not-found" };
  assert.equal((await read(PROD, transport(TOKEN, answer(404, problem)))).kind, "absent");
});

test("a throttle, a server error and a timeout are temporary, and a throttle keeps its wait", async () => {
  const r = await read(PROD, transport(TOKEN, answer(429, { title: "Too Many Requests" }, { "retry-after": "60" })));
  assert.deepEqual([r.kind, r.retryAfter], ["temporary", "60"]);
  assert.equal((await read(PROD, transport(TOKEN, answer(502, "bad gateway")))).kind, "temporary");
  const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  assert.equal((await read(PROD, transport(TOKEN, timeout))).cause, "timeout");
  assert.equal((await read(PROD, transport(timeout))).kind, "temporary", "a token request that times out is temporary too");
});

test("a reply that is not the filing's record is never a read", async () => {
  assert.equal((await read(PROD, transport(TOKEN, answer(200, { ...RECORD, applicationNumber: "099999971" })))).kind, "mismatch");
  assert.equal((await read(PROD, transport(TOKEN, answer(200, { ...RECORD, status: undefined })))).kind, "incomplete");
  assert.equal((await read(PROD, transport(TOKEN, answer(200, "<html>maintenance</html>")))).kind, "incomplete");
  assert.equal((await read(PROD, transport(TOKEN, answer(200, { title: "a problem served as a success" })))).kind, "incomplete");
});

test("an international registration's record is never taken for an application", () => {
  assert.equal(mapEuipoRecord({ ...RECORD, applicationNumber: "W09999990" }).kind, "international-registration");
  assert.equal(mapEuipoRecord({ ...RECORD, statusDate: undefined }).statusDate, null);
  assert.deepEqual(mapEuipoRecord({ ...RECORD, applicants: undefined }).owners, [], "owners hidden until the fee is paid are no identity failure");
});

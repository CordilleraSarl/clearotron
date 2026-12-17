// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WAITING LIST IS ANSWERED ONCE, AND NAMES THE KEY THAT ANSWERED.
//
// The people who admit newcomers reach the waiting list through their assistants, each with its own key on the
// operations door. The list holds the names and addresses of people asking for access, so a key reads or answers it
// only when it names each tool among its verbs; a client's session never sees it. Who answered is the calling key's
// name, whatever the call says. Driven through the HTTP door with the SDK's own client. Every name is invented.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "waiting-list-door-ws-"));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
process.env.TRADEMARK_MCP_AUDIT_LOG = join(ROOT, "audit.jsonl");
process.env.TRADEMARK_MCP_TOKEN_SECRET ||= "waiting-list-door-test-secret";
const GRANTS_DIR = mkdtempSync(join(tmpdir(), "waiting-list-door-grants-"));
writeFileSync(join(GRANTS_DIR, "grants.json"), JSON.stringify({
  tenants: { acme: { accounts: ["demo-brand-owner"], users: { "lawyer@acme.example": "*" } } },
  people: { "lawyer@acme.example": { run: true, manage: true } },
}));
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", join(GRANTS_DIR, "grants.json"));
process.env.CLIENT_MCP_ACCOUNT_ACCESS = "1";

const { test, before, after } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
const { makeHttpHandler } = await import("../lib/http-handler.mjs");
const { makeServer } = await import("../server.mjs");
const { mcpServe } = await import("../lib/mcp-serve.mjs");
const { RateLimiter } = await import("../lib/ratelimit.mjs");
const { mintToken } = await import("../../shared/scope.mjs");
const { addRequest, requestIdOf } = await import("../../driver/access-requests.mjs");
const { ACCESS_TOOLS } = await import("../lib/access-requests.mjs");

const serve = mcpServe((scope) => makeServer({ scope, local: false }));
const servers = [];
const clients = [];
let opsUrl, clientUrl;

async function door({ clientSurface }) {
  const srv = createServer(makeHttpHandler({ verify: null, devMode: true, clientSurface, tokenOnly: false,
    limiter: new RateLimiter({ perMinute: 1000 }), serve, ns: "waiting-list-door-test" }));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  servers.push(srv);
  return `http://127.0.0.1:${srv.address().port}/mcp`;
}
before(async () => {
  opsUrl = await door({ clientSurface: false });
  clientUrl = await door({ clientSurface: true });
});
after(async () => {
  for (const c of clients) { try { await c.close(); } catch { /* best-effort */ } }
  for (const s of servers) { try { s.closeAllConnections?.(); s.close(); } catch { /* best-effort */ } }
});

async function as(token, url = opsUrl) {
  const c = new Client({ name: "waiting-list-door-test", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { "x-trademark-token": token } } }));
  clients.push(c);
  return c;
}
const answererKey = (sub) => mintToken({ scope: "ops", sub, ttlSec: 3600, verbs: [...ACCESS_TOOLS], accounts: ["demo-brand-owner"] });
const courierOnlyKey = () => mintToken({ scope: "ops", sub: "assistant-third", ttlSec: 3600,
  verbs: ["start_run", "stop_run", "feed_context", "mark_sent", "ack_event"], accounts: ["demo-brand-owner"] });
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { error: r.isError === true, text: r.content?.[0]?.text ?? "", json: r.isError ? null : JSON.parse(r.content[0].text) };
};

const ASK = { name: "Ana Field", email: "ana.field@ridgeline.example", firm: "Ridgeline Partners", role: "Trade mark counsel",
  country: "CH", wantsToSearch: "A name for a new coffee brand", termsAccepted: true };

test("two answerers: the first answer settles it, the second is told who answered, and neither can say who they are", async () => {
  addRequest(ROOT, ASK, { termsVersion: "trial-terms-1" });
  const id = requestIdOf(ASK.email);
  const north = await as(answererKey("assistant-north"));
  const south = await as(answererKey("assistant-south"));

  const listed = await call(south, "list_access_requests");
  assert.equal(listed.error, false, listed.text);
  assert.deepEqual(listed.json.requests.map((r) => [r.id, r.owedToYou]), [[id, ["request"]]]);

  const first = await call(south, "answer_access_request", { requestId: id, decision: "yes", by: "assistant-north" });
  assert.equal(first.json.settled, true);
  assert.equal(first.json.by, "assistant-south", "who answered is the key's name, never a field the call sent");
  // A yes enrols in the same call. This installation names no sign-in door, so nothing is made, and the answer says why.
  assert.equal(first.json.enrolment.state, "enrolling");
  assert.match(first.json.enrolment.lastError, /no sign-in door is configured/);
  const second = await call(north, "answer_access_request", { requestId: id, decision: "no" });
  assert.deepEqual([second.json.settled, second.json.alreadyAnswered.decision, second.json.alreadyAnswered.by], [false, "yes", "assistant-south"]);

  const told = await call(north, "claim_access_notice", { requestId: id, notice: "answered" });
  assert.equal(told.json.claimed, true);
  assert.equal(told.json.request.answer.by, "assistant-south");
  const settled = await call(north, "mark_access_notice", { requestId: id, notice: "answered", outcome: "sent", via: "whatsapp" });
  assert.equal(settled.json.state, "sent");
  assert.deepEqual((await call(north, "list_access_requests", { state: "answered" })).json.requests[0].owedToYou, []);
});

test("a key that does not name the waiting list's tools can neither read it nor answer it", async () => {
  const third = await as(courierOnlyKey());
  for (const [name, args] of [["list_access_requests", {}], ["answer_access_request", { requestId: requestIdOf(ASK.email), decision: "no" }],
    ["claim_access_notice", { requestId: requestIdOf(ASK.email), notice: "request" }], ["trial_daily_summary", {}]]) {
    const r = await call(third, name, args);
    assert.equal(r.error, true, `${name} answered a key without the verb: ${r.text}`);
    assert.match(r.text, /verb-scoped/);
  }
});

test("a key with no name cannot answer, because the answer could not be attributed", async () => {
  addRequest(ROOT, { ...ASK, email: "ben.stone@quarry.example" }, { termsVersion: "trial-terms-1" });
  const anonymous = await as(mintToken({ scope: "ops", ttlSec: 3600 }));
  const r = await call(anonymous, "answer_access_request", { requestId: requestIdOf("ben.stone@quarry.example"), decision: "yes" });
  assert.equal(r.error, true);
  assert.match(r.text, /carries no name/);
});

test("a client's session is not shown the waiting list and cannot call it by name", async () => {
  const client = await as(mintToken({ scope: "account", sub: "lawyer@acme.example", accounts: ["demo-brand-owner"], ttlSec: 3600 }), clientUrl);
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const name of ACCESS_TOOLS) {
    assert.ok(!names.includes(name), `${name} is listed to a client`);
    assert.equal((await call(client, name, {})).error, true, `${name} answered a client`);
  }
});

test("the two reads are offered as reads; the three that change something are not", async () => {
  const north = await as(answererKey("assistant-north"));
  const tools = Object.fromEntries((await north.listTools()).tools.map((t) => [t.name, t]));
  for (const name of ACCESS_TOOLS) assert.ok(tools[name], `${name} is not offered on the operations door`);
  assert.equal(tools.list_access_requests.annotations?.readOnlyHint, true);
  assert.equal(tools.trial_daily_summary.annotations?.readOnlyHint, true);
  assert.equal(tools.answer_access_request.annotations?.readOnlyHint, false);
});

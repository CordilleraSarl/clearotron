// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — local account connector, invented guest list, stand-in office and no outbound connections
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { pinEnv } from "../../shared/env-aliases.mjs";

const root = mkdtempSync(join(tmpdir(), "watch-account-"));
const guestList = join(root, "access.json");
pinEnv(process.env, "CLEAROTRON_WORK_DIR", root);
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", guestList);
Object.assign(process.env, { CLIENT_MCP_ACCOUNT_ACCESS: "1", CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_EU_SOURCE: "euipo",
  TRADEMARK_MCP_TOKEN_SECRET: "invented-account-test-only", TRADEMARK_MCP_AUDIT_LOG: join(root, "audit.jsonl"),
  EUIPO_ENVIRONMENT: "production", EUIPO_CLIENT_ID: "invented", EUIPO_CLIENT_SECRET: "invented" });

const { makeHttpHandler, ACCESS_WITHDRAWN } = await import("../lib/http-handler.mjs");
const { mcpServe } = await import("../lib/mcp-serve.mjs");
const { makeServer, presentForPrincipal } = await import("../server.mjs");
const { RateLimiter } = await import("../lib/ratelimit.mjs");
const { mintToken } = await import("../../shared/scope.mjs");

test("the personal connector presents the signed-in person's own watches and asks for a later confirmation", async (t) => {
  const account = "example-studio";
  const a = "one@example.invalid", b = "two@example.invalid";
  const enrol = (...emails) => writeFileSync(guestList, JSON.stringify({
    tenants: { example: { accounts: [account], users: Object.fromEntries(emails.map((email) => [email, "*"])) } },
    people: Object.fromEntries(emails.map((email) => [email, { run: true }])),
  }));
  enrol(a, b);
  const clients = [];
  const server = createServer(makeHttpHandler({ verify: null, tokenOnly: true, clientSurface: true,
    limiter: new RateLimiter({ perMinute: 100 }), serve: mcpServe((scope) => makeServer({ scope, local: false })) }));
  t.after(async () => {
    for (const client of clients) await client.close();
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const url = new URL(`http://127.0.0.1:${server.address().port}/mcp`);
  let reads = 0;
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (request, init) => {
    const target = String(request.url ?? request);
    if (target === url.href) return localFetch(request, init);
    if (target.endsWith("/accessToken")) return Response.json({ access_token: "invented-token", expires_in: 7200 });
    assert.ok(target.endsWith("/trademarks/099999974"), "unexpected request");
    reads++;
    return Response.json({ applicationNumber: "099999974", status: "APPLICATION_PUBLISHED", statusDate: "2026-10-25",
      wordMarkSpecification: { verbalElement: "Zuflome" }, applicants: [{ name: "Invented Holder" }] });
  });
  const connect = async (sub) => {
    const key = mintToken({ scope: "account", sub });
    const client = new Client({ name: "personal-watch-test", version: "1" });
    clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    return client;
  };
  const first = await connect(a), second = await connect(b);
  const guide = first.getInstructions().replace(/\s+/g, " ");
  assert.match(guide, /Never call `watch_start` in the same turn as `watch_find`/);
  assert.match(guide, /Only in a later turn.*explicitly confirms/);
  assert.ok(guide.includes(ACCESS_WITHDRAWN));
  const listed = (await first.listTools()).tools;
  const watch = listed.filter((tool) => tool.name.startsWith("watch_"));
  assert.equal(watch.length, 7);
  for (const tool of watch) {
    assert.equal(tool.annotations.readOnlyHint, ["watch_find", "watch_list", "watch_get"].includes(tool.name));
    for (const key of ["person", "agent"]) assert.ok(!Object.hasOwn(tool.inputSchema.properties, key));
  }
  assert.match(watch.find((tool) => tool.name === "watch_start").description, /later turn/);
  assert.ok(!listed.some((tool) => tool.name === "claim_delivery"));
  const ask = async (client, name, args = {}) => {
    const result = await client.callTool({ name, arguments: { account, ...args } });
    assert.ok(!result.isError, result.content[0].text);
    const answer = JSON.parse(result.content[0].text);
    assert.equal(answer.watchOwner, "you");
    return answer;
  };
  const filing = { office: "EU", number: "099999974" };
  const preview = await ask(first, "watch_find", filing);
  assert.equal(preview.read.ok, true);
  assert.equal(preview.notifications.address, a);
  assert.equal((await ask(first, "watch_list")).counts.all, 0);
  assert.equal(reads, 1);
  // A separate request carries the evidence the person saw. The client's conversation and any native
  // permission prompt are outside this protocol test.
  const started = await ask(first, "watch_start", { ...filing, evidence: preview.read });
  assert.equal(reads, 2);
  const watchId = started.started.id;
  assert.equal((await ask(first, "watch_get", { watchId })).watch.state, "active");
  assert.equal((await ask(second, "watch_list", { person: a })).counts.all, 0);
  const foreign = await second.callTool({ name: "watch_get", arguments: { account, watchId } });
  assert.equal(foreign.isError, true);
  assert.ok(!foreign.content[0].text.includes(a));
  assert.equal((await ask(first, "watch_stop", { watchId })).stopped.state, "stopped");
  assert.equal((await ask(first, "watch_resume", { watchId })).resumed.state, "active");
  enrol(b);
  await assert.rejects(ask(first, "watch_list"), (e) => e.message.includes(ACCESS_WITHDRAWN));
  assert.equal((await ask(second, "watch_list")).counts.all, 0);
  assert.deepEqual(presentForPrincipal({ kind: "ops" }, "watch_list", { watching: true }), { watching: true });
});

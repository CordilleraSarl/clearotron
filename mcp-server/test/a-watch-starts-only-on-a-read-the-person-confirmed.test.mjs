// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the real server's own dispatch, in process, over an invented guest list and a stand-in office transport
//
// A WATCH STARTS ONLY ON A READ THE PERSON CONFIRMED.
//
// watch_start's schema requires `evidence`, the read watch_find returned, but a call without it started a watch: the
// handler passed no preview, and with no preview the office's fresh answer was compared with nothing and saved. So an
// assistant could start following a filing no one was shown. Now evidence that is absent, null, empty, not an object,
// or missing what a successful read carries is refused before the office is asked and before anything is written,
// for a person's own assistant and for an operations connection acting for them alike. A read watch_find returned
// still starts the watch; the same filing again returns the existing watch; an office answer that has moved since,
// or evidence for another filing, still comes back to confirm with nothing saved.
//
// Every call goes through the server's real tools/call, and the EU source is the real one: only `fetch` is stood in
// for, and it counts. Every person, company, credential and filing here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pinEnv } from "../../shared/env-aliases.mjs";

const home = mkdtempSync(join(tmpdir(), "watch-start-evidence-"));
after(() => rmSync(home, { recursive: true, force: true }));
const grantsFile = join(home, "grants.json");
writeFileSync(grantsFile, JSON.stringify({
  tenants: { example: { name: "Example", accounts: ["example-studio"], users: { "anna@example.invalid": ["example-studio"] } } },
  people: { "anna@example.invalid": { run: true } },
}));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", join(home, "work"));
for (const [k, v] of Object.entries({ CLEAROTRON_ACCESS_FILE: grantsFile, CLEAROTRON_WATCHING: "on", EUIPO_ENVIRONMENT: "production",
  EUIPO_CLIENT_ID: "invented-client", EUIPO_CLIENT_SECRET: "invented-secret" })) pinEnv(process.env, k, v);

// The office, behind the real EU source: a token, then the record. Each request is counted.
const office = { status: "APPLICATION_PUBLISHED", date: "2026-11-02", requests: 0 };
globalThis.fetch = async (url) => {
  office.requests += 1;
  const json = (body) => ({ status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) });
  if (/token|oauth|auth/i.test(String(url)) && !/trademarks\//.test(String(url))) return json({ access_token: "invented-token", expires_in: 3600 });
  const number = decodeURIComponent(String(url).split("/trademarks/")[1] ?? "");
  return json({ applicationNumber: number, status: office.status, statusDate: office.date, wordMarkSpecification: { verbalElement: "Kivolune" } });
};

const { makeServer } = await import("../server.mjs");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");

const PERSONAL = { kind: "account", sub: "anna@example.invalid", accounts: ["example-studio"], permissions: { run: true } };
const OPERATIONS = { kind: "ops", sub: "invented-service", verbs: null, accounts: "*" };
async function clientFor(scope) {
  const server = makeServer({ scope, local: false });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "watch-start-evidence-test", version: "1" });
  await client.connect(b);
  return client;
}
const callers = { "a person's own assistant": { scope: PERSONAL, extra: {} },
  "an operations connection acting for them": { scope: OPERATIONS, extra: { person: "anna@example.invalid" } } };
const textOf = (r) => r.content?.[0]?.text ?? "";
const resultOf = (r) => r.structuredContent ?? JSON.parse(textOf(r));

let n = 0;
for (const [who, { scope, extra }] of Object.entries(callers)) {
  const call = async (client, name, args) => client.callTool({ name, arguments: { account: "example-studio", ...extra, ...args } });
  const count = async (client) => resultOf(await call(client, "watch_list", {})).counts.all;

  test(`${who}: missing, null, empty, malformed or incomplete evidence starts nothing and asks no office`, async () => {
    const client = await clientFor(scope);
    const number = `00000${String(++n).padStart(4, "0")}`;
    const before = await count(client), asked = office.requests;
    const bad = { missing: undefined, null: null, empty: {}, array: [], text: "the read", number: 7,
      "not a successful read": { ok: false, office: "EU", applicationNumber: number, statusKey: "APPLICATION_PUBLISHED", status: {} },
      "no status key": { ok: true, office: "EU", applicationNumber: number, status: { text: "Application published" } },
      "blank application number": { ok: true, office: "EU", applicationNumber: " ", statusKey: "APPLICATION_PUBLISHED", status: {} },
      "no status": { ok: true, office: "EU", applicationNumber: number, statusKey: "APPLICATION_PUBLISHED" } };
    for (const [what, evidence] of Object.entries(bad)) {
      const r = await call(client, "watch_start", { office: "EU", number, ...(what === "missing" ? {} : { evidence }) });
      assert.equal(r.isError, true, `${what}: a watch_start was not refused: ${textOf(r).slice(0, 160)}`);
    }
    assert.equal(office.requests, asked, "the office was asked before the evidence was checked");
    assert.equal(await count(client), before, "a watch was saved without a confirmed read");
  });

  test(`${who}: a confirmed read starts the watch, the same filing again returns it, and a moved answer or another filing saves nothing`, async () => {
    const client = await clientFor(scope);
    const number = `00000${String(++n).padStart(4, "0")}`, other = `00000${String(++n).padStart(4, "0")}`;
    const found = resultOf(await call(client, "watch_find", { office: "EU", number }));
    assert.equal(found.read.ok, true);
    const before = await count(client);

    // Evidence for another filing comes back to confirm, with nothing saved.
    const otherSelection = resultOf(await call(client, "watch_start", { office: "EU", number: other, evidence: found.read }));
    assert.ok(otherSelection.changed && !otherSelection.started, "evidence for another filing started a watch");
    // The office's answer moves after the person saw it: back to confirm, nothing saved.
    office.status = "REGISTERED"; office.date = "2026-12-01";
    const moved = resultOf(await call(client, "watch_start", { office: "EU", number, evidence: found.read }));
    assert.ok(moved.changed && !moved.started, "a moved office answer started a watch");
    assert.equal(await count(client), before, "a watch was saved without the person confirming the current answer");
    // The new answer, confirmed, starts it; the same filing again returns the same watch.
    const started = resultOf(await call(client, "watch_start", { office: "EU", number, evidence: moved.changed }));
    assert.ok(started.started?.id, `a confirmed read did not start the watch: ${JSON.stringify(started).slice(0, 160)}`);
    const again = resultOf(await call(client, "watch_start", { office: "EU", number, evidence: moved.changed }));
    assert.equal(again.existing?.id, started.started.id, "the same filing again did not return the existing watch");
    assert.equal(await count(client), before + 1);
    office.status = "APPLICATION_PUBLISHED"; office.date = "2026-11-02";
  });
}

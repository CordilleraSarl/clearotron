// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — publishes invented runs into a temporary pool; no network
//
// A REPORT KEEPS THE US AND EU FILINGS IT CITES, BESIDE IT, FOR WATCHING (`watch-filings.json`).
//
// Publish writes the list from the saved records it draws the page from: one row per cited US or EU filing, in the
// report's order, copied from the record, with the address the report cites it by. The page and its data file are the
// same bytes whether or not the list could be written, and a re-publish that finds no saved records removes the list.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "watch-filings-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", envFrom(process.env, "CLEAROTRON_WORK_DIR") || join(ROOT, "ws"));
pinEnv(process.env, "CLEAROTRON_REPORTS_DIR", join(ROOT, "pool-default"));
pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
delete process.env.CLEAROTRON_MCP_URL;

const { publishReport } = await import("../publish/index.mjs");
const { knockoutWatchFilings, WATCH_FILINGS_FILE } = await import("../publish/watch-filings.mjs");

const US = "/mark/us/00000045", EU = "/mark/em/099999952", JP = "/mark/jp/2026000001";
const RECORDS = {
  "us-00000045.json": { _uri: US, office: "us", applicationNumber: "00000045", registrationNumber: "7000001", markText: "KIVOLUNE", owner: "Example Studio", statusText: "Registered" },
  "em-099999952.json": { _uri: EU, office: "em", applicationNumber: "099999952", registrationNumber: null, markText: "KIVOLUNA", owner: "Example Holdings", statusText: "Application published" },
  "jp-2026000001.json": { _uri: JP, office: "jp", applicationNumber: "2026-000001", markText: "KIVOLUNE", owner: "Example KK", statusText: "Registered" },
};
const REPORT_MD = `---
type: clearance-clearance
matter: TMPWATCH
title: KIVOLUNE
client: House default
classes: 9
run: 2026-12-16 · register
overall_label: Manageable
overall_badge: l2
overall_caption: Invented fixture.
---

# Summary
Invented fixture.
`;
const meters = { mark_similarity: { token: "high", basis: "verified-from-record" }, goods_proximity: { token: "medium", basis: "verified-from-record" },
  use: { token: "confirmed", basis: "verified-from-record" }, enforcer: { token: "high", basis: "inferred-from-signal" } };
const JURISDICTION = { us: "US", em: "EU", jp: "JP" };
const finding = (ordinal, mark, owner, uris) => ({ ordinal, mark, composite: 4, level: "B", dispute_type: "register-only", meters, quadrant: { x: 0.5, y: 0.5 },
  owner: { name: owner, country: "CH", registrations: uris.map((uri) => ({ uri, classes: ["9"], status: "Registered", jurisdiction: JURISDICTION[uri.split("/")[2]] })) },
  source: { source_type: "register-vendor" }, use_check: { source: "https://storefront.invalid/listing/1" } });
const FINDINGS = JSON.stringify({ schema_version: 1, findings: [
  finding(1, "KIVOLUNA", "Example Holdings", [EU, JP]),
  finding(2, "KIVOLUNE", "Example Studio", [US, EU]),
] });

async function publish(tag, { records = RECORDS, pool = join(ROOT, `pool-${tag}`), runDir = join(ROOT, `run-${tag}`), before = () => {} } = {}) {
  mkdirSync(driverDir(runDir), { recursive: true });
  rmSync(join(runDir, "_records"), { recursive: true, force: true });
  if (records) {
    mkdirSync(join(runDir, "_records"), { recursive: true });
    for (const [file, body] of Object.entries(records)) writeFileSync(join(runDir, "_records", file), JSON.stringify(body));
  }
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ runId: `fixture-${tag}`, markName: "KIVOLUNE" }));
  writeFileSync(join(runDir, "report.md"), REPORT_MD);
  writeFileSync(join(runDir, "findings.json"), FINDINGS);
  mkdirSync(pool, { recursive: true });
  const runId = "tmpwatch-2026-12-16-a";
  before(join(pool, runId));
  await publishReport({ runId, codename: "watch-filings", reportMd: join(runDir, "report.md"), findingsJson: join(runDir, "findings.json"),
    poolRoot: pool, poolUrl: "https://trademark.test", customerKey: "generic", runDir, skipRegen: true });
  return join(pool, runId);
}

test("the list holds each cited US and EU filing once, in the report's order, copied from its saved record; another office gets no row", async () => {
  const dir = await publish("rows");
  const list = JSON.parse(readFileSync(join(dir, WATCH_FILINGS_FILE), "utf8"));
  assert.deepEqual(list.rows.map((r) => [r.office, r.uri, r.applicationNumber]), [["EU", EU, "099999952"], ["US", US, "00000045"]]);
  assert.deepEqual(list.rows[1], { uri: US, office: "US", applicationNumber: "00000045", registrationNumber: "7000001", mark: "KIVOLUNE",
    owner: "Example Studio", status: "Registered", document: null });
  assert.equal(list.version, 1);
  assert.ok(list.issued, "the report's issue date, once, for Statuses at");
});

test("the report and its data file are the same bytes whether or not the list could be written", async () => {
  const withList = await publish("bytes-a");
  // A folder where the list would go makes its write fail, as a full disk or a permission would.
  const without = await publish("bytes-b", { before: (dir) => mkdirSync(join(dir, WATCH_FILINGS_FILE), { recursive: true }) });
  assert.ok(existsSync(join(withList, WATCH_FILINGS_FILE)));
  for (const file of ["report-data.json"]) {
    assert.equal(readFileSync(join(withList, file), "utf8"), readFileSync(join(without, file), "utf8"), `${file} does not depend on the list`);
  }
  const strip = (html) => html.replace(/\d{4}-\d{2}-\d{2}[T ·]+\d{2}:\d{2}(:\d{2}(\.\d+)?Z?)?( GMT[+-]\d+)?/g, "<time>");
  assert.equal(strip(readFileSync(join(withList, "report.html"), "utf8")), strip(readFileSync(join(without, "report.html"), "utf8")), "the page does not depend on the list");
  const meta = (dir) => JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
  assert.equal(meta(withList).reportSchema, meta(without).reportSchema);
});

test("a re-publish that finds no saved records removes the earlier list", async () => {
  const pool = join(ROOT, "pool-again"), runDir = join(ROOT, "run-again");
  const dir = await publish("again", { pool, runDir });
  assert.ok(existsSync(join(dir, WATCH_FILINGS_FILE)));
  await publish("again", { pool, runDir, records: null });
  assert.equal(existsSync(join(dir, WATCH_FILINGS_FILE)), false, "no list under a page that was not drawn from it");
  assert.ok(existsSync(join(dir, "report.html")), "the report itself is published as before");
});

test("a Knockout batch names, on each row, the document whose table shows it", () => {
  const rec = (id, office, n) => [id, { _uri: id, office, applicationNumber: n, markText: "KIVOLUNE", owner: "Example Studio", statusText: "Registered" }];
  const filingRecords = new Map([rec("/mark/us/00000045", "us", "00000045"), rec("/mark/em/099999952", "em", "099999952"), rec("/mark/jp/2026000001", "jp", "2026-000001")]);
  const registerRecords = { marks: [
    { name: "KIVOLUNE", records: [{ recordId: "/mark/us/00000045", markText: "KIVOLUNE" }, { recordId: "/mark/jp/2026000001", markText: "KIVOLUNE" }] },
    { name: "KIVOLUNA", records: [{ recordId: "/mark/em/099999952", markText: "KIVOLUNA" }] },
  ] };
  const list = knockoutWatchFilings({ names: [{ mark: { name: "KIVOLUNE" }, slug: "kivolune" }, { mark: { name: "KIVOLUNA" }, slug: "kivoluna" }], registerRecords, filingRecords });
  assert.deepEqual(list.rows.map((r) => [r.office, r.applicationNumber, r.document]), [["US", "00000045", "kivolune"], ["EU", "099999952", "kivoluna"]]);
  assert.equal(knockoutWatchFilings({ names: [], registerRecords, filingRecords: new Map() }), null, "no saved records, no list");
});

test("the Knockout demo, published through the ordinary publisher, keeps the US and EU filings its table shows", async () => {
  const { cpSync } = await import("node:fs");
  const { republishRun } = await import("../publish/report-registry.mjs");
  const copy = join(ROOT, "knockout-demo");
  cpSync(new URL("../../demo/knockout-search", import.meta.url), copy, { recursive: true });
  const meta = JSON.parse(readFileSync(join(copy, "meta.json"), "utf8"));
  const pool = join(ROOT, "pool-knockout");
  await republishRun({ runId: meta.runId, meta, pool, poolUrl: "", runDir: join(copy, "run") });
  const list = JSON.parse(readFileSync(join(pool, meta.runId, WATCH_FILINGS_FILE), "utf8"));
  assert.deepEqual(list.rows.map((r) => r.office).sort(), ["EU", "US"]);
  assert.ok(list.rows.every((r) => r.uri && r.applicationNumber && r.document === null), "one document, so no row names one");
});

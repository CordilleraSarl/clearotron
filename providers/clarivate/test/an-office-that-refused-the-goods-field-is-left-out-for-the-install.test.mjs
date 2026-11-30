// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN OFFICE THAT REFUSED THE GOODS FIELD IS LEFT OUT FOR THE INSTALL, AND ASKED AGAIN AFTER 30 DAYS (owner, 2026-11-30).
//
// The run kept the offices that refused the goods field, so a later request in the same run left them out; but every
// new run started empty and paid the same refusals again, 15 a worldwide goods-narrowed search on the test instance.
// The offices are now also kept for the install, each with the day it last refused, and a new run's first request
// leaves out those that refused within the last 30 days. Past that, an office is asked again. Nothing a question asks
// changes: the offices left out are named on the result, and the answer is the one the narrowed request always got.
//
// Driven through the real enumerate arm with the network stubbed, so the requests asserted are the requests a run
// sends. Every mark is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as core from "../src/core.js";
import { RUN_RECORD_LOG_FILE } from "../../_shared/ledger-path.mjs";

const { doEnumerate, GOODS_FIELD, GOODS_REFUSALS_INSTALL_ENV, installGoodsRefusalsPath, installGoodsRefusalsOf, GOODS_REFUSAL_RELEARN_DAYS } = core;
const refusal = (office) => ({ errorMessage: `searchFields[2] - Search field ${GOODS_FIELD} is not supported for registrationOfficeCode ${office}.` });

// A register where the named offices take no goods field. Every other request counts 0.
async function withRegister(noGoods, fn) {
  const real = globalThis.fetch;
  const counts = [];
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    const offices = body.registrationOfficeCodes ?? [];
    const goods = (body.searchFields ?? []).some((f) => f?.name === GOODS_FIELD);
    if (String(url).endsWith("/count")) counts.push({ offices, goods });
    const refuses = goods ? offices.find((o) => noGoods.includes(o)) : null;
    const answer = refuses ? refusal(refuses) : { counts: Object.fromEntries(offices.map((o) => [o, 0])), ids: {}, totalResults: 0 };
    return new Response(JSON.stringify(answer), { status: refuses ? 400 : 200, headers: { "content-type": "application/json" } });
  };
  try { return { out: await fn(), counts }; } finally { globalThis.fetch = real; }
}

const question = (extra = {}) => ({ names: ["LANTERNWICK"], regions: ["US", "GB", "MC", "DO"], match_mode: "exact", goods_text: ["computer game software"], ...extra });
/** A new run's folder, and an install whose refusals file is named for this test alone. */
function setUp(t) {
  const root = mkdtempSync(join(tmpdir(), "goods-refusals-install-"));
  const installFile = join(root, "telemetry", "clarivate-offices-without-goods-field.json");
  const before = process.env[GOODS_REFUSALS_INSTALL_ENV];
  process.env[GOODS_REFUSALS_INSTALL_ENV] = installFile;
  t.after(() => { if (before === undefined) delete process.env[GOODS_REFUSALS_INSTALL_ENV]; else process.env[GOODS_REFUSALS_INSTALL_ENV] = before; rmSync(root, { recursive: true, force: true }); });
  let n = 0;
  const newRun = () => {
    const driverDir = join(root, `run-${++n}`, "_driver");
    mkdirSync(driverDir, { recursive: true });
    return { recordLog: join(driverDir, RUN_RECORD_LOG_FILE) };
  };
  return { installFile, newRun };
}
const asked = (r) => r.counts.map((c) => c.offices);

test("a new run's first goods-narrowed request leaves out the offices the install has seen refuse, and the answer is the same", async (t) => {
  const { installFile, newRun } = setUp(t);
  const first = await withRegister(["MC", "DO"], () => doEnumerate("k", "https://x", question(), newRun()));
  assert.deepEqual(asked(first), [["US", "GB", "MC", "DO"], ["US", "GB", "DO"], ["US", "GB"]], "premise: a first run learns each refusing office in turn");
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(installFile, "utf8"))).sort(), ["DO", "MC"], "the install did not keep the offices that refused");
  // Another run, which has seen nothing: it pays no refusal.
  const next = await withRegister(["MC", "DO"], () => doEnumerate("k", "https://x", question(), newRun()));
  assert.deepEqual(asked(next), [["US", "GB"]], "a new run learned the install's refusals again");
  const [a, b] = [JSON.parse(first.out.text), JSON.parse(next.out.text)];
  assert.equal(b.state, "enumerated", `the new run's question was not answered: ${b.reason}`);
  assert.deepEqual(b.offices_without_goods_field, ["MC", "DO"], "the offices left out are not named on the result");
  // The same request reached the register both times, so the same answer came back.
  for (const k of ["state", "counts", "total", "offices_without_goods_field"]) assert.deepEqual(b[k], a[k], `the answer's ${k} differs`);
});

test("an office that refused more than 30 days ago is asked again, and its day is renewed when it refuses", async (t) => {
  const { installFile, newRun } = setUp(t);
  const old = new Date(Date.now() - (GOODS_REFUSAL_RELEARN_DAYS + 1) * 86_400_000).toISOString();
  const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
  mkdirSync(join(installFile, ".."), { recursive: true });
  writeFileSync(installFile, JSON.stringify({ MC: old, DO: recent }));
  assert.deepEqual(installGoodsRefusalsOf(installFile), ["DO"]);
  const r = await withRegister(["MC", "DO"], () => doEnumerate("k", "https://x", question(), newRun()));
  assert.deepEqual(asked(r), [["US", "GB", "MC"], ["US", "GB"]], "the office past 30 days was not asked again, or the recent one was");
  const held = JSON.parse(readFileSync(installFile, "utf8"));
  assert.ok(Date.parse(held.MC) > Date.parse(old), "the office that refused again did not have its day renewed");
  assert.equal(held.DO, recent, "an office not asked had its day changed");
  // An office that has gained the field is asked once past 30 days, answers, and is not written back.
  writeFileSync(installFile, JSON.stringify({ MC: old }));
  const gained = await withRegister(["DO"], () => doEnumerate("k", "https://x", question({ regions: ["US", "MC"] }), newRun()));
  assert.deepEqual(asked(gained), [["US", "MC"]]);
  assert.equal(JSON.parse(readFileSync(installFile, "utf8")).MC, old, "an office that answered was marked as refusing");
});

test("a process with no run neither reads nor writes the install's offices", async (t) => {
  const { installFile } = setUp(t);
  mkdirSync(join(installFile, ".."), { recursive: true });
  writeFileSync(installFile, JSON.stringify({ MC: new Date().toISOString() }));
  const r = await withRegister(["MC"], () => doEnumerate("k", "https://x", question(), null));
  assert.deepEqual(asked(r), [["US", "GB", "MC", "DO"], ["US", "GB", "DO"]], "a request with no run was narrowed by the install's refusals");
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(installFile, "utf8"))), ["MC"], "a request with no run wrote to the install");
});

test("the install's file sits beside its register call log, and a test suite keeps none unless a test names one", () => {
  const callLog = join(tmpdir(), "an-install", "telemetry", "register-calls.jsonl");
  assert.equal(installGoodsRefusalsPath({ CLEAROTRON_REGISTER_CALL_LOG: callLog }),
    join(tmpdir(), "an-install", "telemetry", "clarivate-offices-without-goods-field.json"));
  assert.equal(installGoodsRefusalsPath({ CLEAROTRON_SUITE_TELEMETRY_DIR: tmpdir(), CLEAROTRON_REGISTER_CALL_LOG: callLog }), null);
  assert.equal(installGoodsRefusalsPath({ CLEAROTRON_SUITE_TELEMETRY_DIR: tmpdir(), [GOODS_REFUSALS_INSTALL_ENV]: "/x/named.json" }), "/x/named.json");
  assert.equal(existsSync(join(tmpdir(), "an-install")), false, "resolving the path wrote something");
});

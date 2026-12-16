// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A MISSING WATCH KEY IS SAID TO BE MISSING, AND A REFUSED ONE REFUSED.
//
// Each office's source refuses a missing key before it sends anything, and the check recorded that as a denial like any
// other, so status told the operator "The office refused this installation's key." about a key the office never saw.
// The check now keeps the two apart: a key the office refused is `key-refused` and keeps that sentence; no key at all
// is `key-missing` and gets the approved "A key is needed". Both interrupt at once and both keep the approved action.
// A record from an earlier build, `key-rejected`, cannot say which it was, so status gives it the action alone.
//
// Each case runs the office's real source with a stand-in `send` that counts requests: nothing leaves the machine.
// Every filing, company and key here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { noticePass } from "../watch/deliver.mjs";
import { watchSourceFor } from "../watch/sources.mjs";
import { settingsFromEnv } from "../watch/source-catalogue.mjs";
import { watchStatusLines } from "../notice-delivery.mjs";

const HOUR = 3_600_000;
const at = (h) => new Date(Date.UTC(2026, 0, 3, 0, 0) + h * HOUR).toISOString();
const ACTION = "Change sources and keys in terminal setup.";
const OFFICES = {
  US: { label: "USPTO", source: "uspto-tsdr", number: "00000071", withKey: { CLEAROTRON_WATCH_TSDR_KEY: "invented-tsdr-key" } },
  EU: { label: "EUIPO", source: "euipo", number: "099999971", withKey: { EUIPO_CLIENT_ID: "invented-client", EUIPO_CLIENT_SECRET: "invented-secret" } },
};

/** One office, one invented watch with a good first read, then one check an hour later on the settings given. */
async function checkedOnce(t, office, env, reply) {
  const root = mkdtempSync(join(tmpdir(), "watch-key-reason-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const o = OFFICES[office];
  const who = { account: "example-a", email: "anna@example.invalid", emailVerified: true, agent: "invented" };
  const good = { ok: true, office, source: o.source, applicationNumber: o.number, statusKey: "PENDING", readAt: at(0) };
  assert.ok((await startWatch(root, who, { read: good, now: at(0), intervalMs: HOUR })).started);
  let requests = 0;
  const send = async () => { requests += 1; return reply(); };
  const settings = settingsFromEnv({ CLEAROTRON_WATCHING: "on", EUIPO_ENVIRONMENT: "production", ...env });
  const sourceFor = (asked) => watchSourceFor(asked, { settings, transport: { send } });
  await checkPass(root, { sourceFor, intervalFor: () => HOUR, mayFollow: () => true, now: () => new Date(at(1)) });
  noticePass(root, { now: at(1.1), since: null, handOff: () => null });
  return { lines: watchStatusLines(root), requests };
}
const refusedReply = () => ({ status: 401, headers: { get: () => null }, text: async () => "", json: async () => ({}) });

for (const office of Object.keys(OFFICES)) {
  const { label, withKey } = OFFICES[office];

  test(`${office}: with no key, nothing is sent, checks stop at once, and status says a key is needed`, async (t) => {
    const { lines, requests } = await checkedOnce(t, office, {}, refusedReply);
    assert.equal(requests, 0, "a request was sent without a key");
    assert.deepEqual(lines, [`Watch · ${label}: Checks interrupted 3 Jan 01:00 UTC · 1 filing · A key is needed · ${ACTION}`]);
  });

  test(`${office}: a key the office refuses is sent once, and status says the office refused it`, async (t) => {
    const { lines, requests } = await checkedOnce(t, office, withKey, refusedReply);
    assert.equal(requests, 1, "the refused key was not sent exactly once");
    assert.deepEqual(lines, [`Watch · ${label}: Checks interrupted 3 Jan 01:00 UTC · 1 filing · The office refused this installation's key. ${ACTION}`]);
  });
}

test("an interruption recorded as key-rejected by an earlier build is shown with the action alone", (t) => {
  const root = mkdtempSync(join(tmpdir(), "watch-key-reason-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "operator-checks.json"), JSON.stringify({ episodes: [
    { key: "k1", at: at(1), office: "EU", source: "euipo", reason: "key-rejected", since: at(1), resumedAt: null, members: ["a"] },
    { key: "k2", at: at(2), office: "US", source: "uspto-tsdr", reason: "constructor", since: at(2), resumedAt: null, members: ["b"] }] }));
  assert.deepEqual(watchStatusLines(root), [
    `Watch · EUIPO: Checks interrupted 3 Jan 01:00 UTC · 1 filing · ${ACTION}`,
    `Watch · USPTO: Checks interrupted 3 Jan 02:00 UTC · 1 filing · ${ACTION}`,
  ]);
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// THE PERSON FINISHING SETUP IS TOLD WHERE FAILURE NOTICES GO. Doctor said which route the worker reads, and setup's
// closing summary said nothing about notices at all, so on a machine with no courier the person setting it up could
// not see how a submitter or the operator would learn of an order that never started (measured on a fresh install,
// 2026-11-29). The summary now carries one line in doctor's words, and with no route it says where naming one is
// described. Setup asks nothing about a route, so a local install that keeps only its receipts finishes as before.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { noticeRoute, noticeRouteLine, noticeRouteSummary, NOTICE_ROUTE_HOW } from "../notice-route.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const summary = (env) => noticeRouteSummary(noticeRoute(env));
const url = "http://127.0.0.1:8787/notices?token=never-shown";

test("with no route, setup says notices use the courier and where naming a receiver is described", () => {
  assert.deepEqual(summary({}), { set: false, text: `Failure notices use the courier, if configured. ${NOTICE_ROUTE_HOW}` });
});

test("with a route, setup's line is doctor's line, and a refused route is not set because nothing is sent", () => {
  for (const env of [
    { CLEAROTRON_NOTICE_URL: url, CLEAROTRON_NOTICE_AUDIENCES: "submitter,operator" },
    { CLEAROTRON_NOTICE_URL: url, CLEAROTRON_NOTICE_AUDIENCES: "operator" },
    { CLEAROTRON_NOTICE_URL: url, CLEAROTRON_NOTICE_AUDIENCES: "submitter" },
  ]) {
    const s = summary(env);
    assert.deepEqual(s, { set: true, text: noticeRouteLine(noticeRoute(env)).text }, env.CLEAROTRON_NOTICE_AUDIENCES);
    assert.doesNotMatch(s.text, /notices\?|token/, "the receiver is named by its origin only");
  }
  assert.deepEqual(summary({ CLEAROTRON_NOTICE_URL: "http://receiver.example.invalid/notices", CLEAROTRON_NOTICE_AUDIENCES: "operator" }),
    { set: false, text: "Failure notice receiver must be on this machine." });
  assert.deepEqual(summary({ CLEAROTRON_NOTICE_URL: url }),
    { set: false, text: "Choose who gets failure notices. Set CLEAROTRON_NOTICE_AUDIENCES to submitter, operator, or submitter,operator." });
});

test("the page the line names exists, carries the heading it quotes, and ships in the package", () => {
  const [, page, heading] = NOTICE_ROUTE_HOW.match(/: (\S+), "([^"]+)"\.$/);
  assert.match(readFileSync(join(REPO, page), "utf8"), new RegExp(`^## ${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  const files = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).files ?? [];
  assert.ok(files.some((f) => page === f || page.startsWith(`${f.replace(/\/$/, "")}/`) || f === "docs/*.md"),
    `${page} is not in package.json's files, so a packaged install would be sent to a page it does not have`);
});

test("setup's summary reads the route from what it has just written, and asks nothing about one", () => {
  const src = readFileSync(join(REPO, "bin", "onboard.mjs"), "utf8");
  const write = src.indexOf("writeSecretFile(ENV_PATH, body)");
  const read = src.indexOf("const written = readEnvFile(ENV_PATH)");
  const listed = src.indexOf("— failure notices: ${notices.text}");
  const opens = src.indexOf('say("  What this install has now:")');
  assert.ok(write > 0 && read > write, "the route is read from the settings file after setup writes it");
  assert.ok(listed > opens && opens > read, "and it is a line of the closing summary");
  assert.doesNotMatch(src, /askValue\([^)]*NOTICE/, "setup asks no question about a route");
});

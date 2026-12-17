// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the whole mock clearance pipeline once, with the process's network replaced by a recorder
//
// A MOCK RUN NEVER REACHES A REAL REGISTER.
//
// The driver fetches the register records a report cites in code, in the test's own process, through the active provider's
// adapter. Every mock run did so with the harness's placeholder key, and the real register refused it. The harness now
// refuses every request to a host other than this machine before it leaves (pipeline-mock-harness.mjs).
//
// THE NETWORK UNDER THE HARNESS IS A RECORDER THAT ANSWERS NOTHING: installed before the harness loads, so whatever the
// harness lets through reaches it, is recorded, and fails. The run must leave it empty, while the harness's own list shows
// that the record fetch did run and was refused, so the test is not passing on a run that never fetched.
import { test } from "node:test";
import assert from "node:assert/strict";

const reachedTheNetwork = [];
globalThis.fetch = async (input) => {
  reachedTheNetwork.push(String(input?.url ?? input));
  throw new TypeError("fetch failed", { cause: new Error("this test's network answers nothing") });
};
const { runPipeline, mockRunRefusedRequests } = await import("./pipeline-mock-harness.mjs");

test("a mock clearance's register record fetch is refused before it leaves the machine, and the run still delivers", async () => {
  // A plain mock run, as most pipeline files start one: its report cites a register record, and the driver fetches it.
  const { res } = await runPipeline({ MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced" });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(reachedTheNetwork, [], "a mock run sent a request past the harness");
  const refused = mockRunRefusedRequests();
  assert.ok(refused.length > 0, "the run made no request to refuse, so this test proves nothing: the fixture no longer cites a record");
  assert.deepEqual([...new Set(refused.map((r) => `${r.host}${r.path}`))], ["tm.corsearch.com/api/meta/v1/trademark-details"], "a refused request was not the record fetch");
});

test("a request to this machine still goes through, so a local server a test starts is reached", async () => {
  const { createServer } = await import("node:http");
  const server = createServer((_, r) => r.end("local")).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  try {
    await globalThis.fetch(`http://127.0.0.1:${server.address().port}/`).catch(() => {});
    assert.deepEqual(reachedTheNetwork, [`http://127.0.0.1:${server.address().port}/`], "the harness refused a request to this machine");
  } finally { server.close(); }
});

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A WAITING SEARCH SAYS HOW MANY SEARCHES ARE AHEAD OF IT IN THE INSTALLATION'S LINE, EVERY ORGANISATION'S COUNTED.
//
// Two invented organisations order into one installation. Each reader is told, under each of its own waiting searches,
// how many searches are ahead of it, whoever's they are, and nothing else of the searches counted. The count falls as
// searches start, and a stopped search leaves it. The runs list, the order's own receipt and the assistant connector's
// listing all give the same count.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lineOrder, reorderQueue, waitingForSlotLine } from "../queue-order.mjs";
import { scanAccountRuns } from "../portal-service.mjs";
import { queuedStep } from "../portal-runs.mjs";
import { orderAnswer, orderReceipt } from "../order-receipt.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });

function line() {
  const root = mkdtempSync(join(tmpdir(), "clearotron-line-"));
  TEMP.push(root);
  const poolRoot = join(root, "pool"), workspaceRoot = join(root, "work");
  const q = join(workspaceRoot, "workspace-test", "studio", "clearance-search", "queue");
  mkdirSync(q, { recursive: true });
  mkdirSync(poolRoot, { recursive: true });
  let t = Date.parse("2026-12-18T09:00:00Z");
  const order = (id, job) => {
    const at = new Date(t += 60_000);
    writeFileSync(join(q, `${id}.json`), JSON.stringify({ id, enqueuedAt: at.toISOString(), product: "knockout-search", ...job }));
    utimesSync(join(q, `${id}.json`), at, at);
  };
  // Oldest first: an Amberley search, two Birchfield searches, then Amberley's second.
  order("amb-1", { profileKey: "generic", tenant: "amberley", markName: "AMBER ONE" });
  order("bir-1", { profileKey: "generic", tenant: "birchfield", markName: "BIRCH ONE" });
  order("bir-2", { profileKey: "generic", tenant: "birchfield", markName: "BIRCH TWO" });
  order("amb-2", { profileKey: "generic", tenant: "amberley", markName: "AMBER TWO" });
  // A reader in one organisation sees that organisation's Generic searches, as the portal scopes them.
  const read = (organisation) => scanAccountRuns({ poolRoot, workspaceRoot, queueDirs: [q], account: "generic", generic: { orgs: [organisation] } })
    .filter((r) => r.state === "queued");
  return { q, poolRoot, workspaceRoot, read };
}

test("the line's three forms, word for word", () => {
  assert.equal(waitingForSlotLine(3), "Waiting for a free slot. 3 searches are ahead of yours.");
  assert.equal(waitingForSlotLine(1), "Waiting for a free slot. 1 search is ahead of yours.");
  assert.equal(waitingForSlotLine(0), "Waiting for a free slot.");
  assert.equal(waitingForSlotLine(null), null);
  assert.equal(queuedStep(false, 3), "Waiting for a worker", "a worker known not to be draining says so: no slot will free");
  assert.equal(queuedStep(null, null), "Waiting to start", "with no count, the words it had");
});

test("each organisation sees its own waiting searches, counted against everyone's, and nothing of the other's", () => {
  const { read } = line();
  const amb = read("amberley");
  assert.deepEqual(amb.map((r) => [r.runId, r.step]).sort(), [
    ["amb-1", "Waiting for a free slot."],
    ["amb-2", "Waiting for a free slot. 3 searches are ahead of yours."],
  ]);
  const bir = read("birchfield");
  assert.deepEqual(bir.map((r) => [r.runId, r.step]).sort(), [
    ["bir-1", "Waiting for a free slot. 1 search is ahead of yours."],
    ["bir-2", "Waiting for a free slot. 2 searches are ahead of yours."],
  ]);
  const shown = JSON.stringify(amb);
  for (const other of ["bir-1", "bir-2", "BIRCH", "birchfield"]) assert.equal(shown.includes(other), false, `Amberley's rows carry ${other}`);
});

test("the count falls as searches start, and a stopped search leaves it", () => {
  const { q, read } = line();
  renameSync(join(q, "amb-1.json"), join(q, "amb-1.processing"));   // a worker took it
  renameSync(join(q, "bir-1.json"), join(q, "bir-1.cancelled"));   // stopped before it started
  assert.equal(read("amberley").find((r) => r.runId === "amb-2").step, "Waiting for a free slot. 1 search is ahead of yours.");
  assert.equal(read("birchfield").find((r) => r.runId === "bir-2").step, "Waiting for a free slot.");
});

test("an organisation reorders only its own searches, among the places they hold, and never moves ahead of another's", () => {
  const { workspaceRoot, read } = line();
  // Amberley asks for its newest first, as the Home queue's drag sends it.
  reorderQueue({ workspaceRoot, order: ["amb-2", "amb-1"], allowed: new Set(["amb-1", "amb-2"]) });
  assert.equal(read("amberley").find((r) => r.runId === "amb-2").step, "Waiting for a free slot.", "it took its own first place");
  assert.equal(read("amberley").find((r) => r.runId === "amb-1").step, "Waiting for a free slot. 3 searches are ahead of yours.", "and its own last place");
  assert.deepEqual(read("birchfield").map((r) => [r.runId, r.step]).sort(), [
    ["bir-1", "Waiting for a free slot. 1 search is ahead of yours."],
    ["bir-2", "Waiting for a free slot. 2 searches are ahead of yours."],
  ], "Birchfield's places did not move");
});

test("each lane keeps its own order, and across lanes the oldest head goes first", () => {
  // Lane A was reordered so its newer order goes first; lane B holds one order, older than A's first.
  const a = { lane: "/q/a", laneIdx: 0, at: 100 }, b = { lane: "/q/a", laneIdx: 1, at: 50 }, c = { lane: "/q/b", laneIdx: 0, at: 75 };
  assert.deepEqual(lineOrder([b, a, c]), [c, a, b]);
  assert.deepEqual(lineOrder([]), []);
});

test("the order's own receipt carries the same count and line, and nothing of the searches counted", () => {
  const { q } = line();
  const answer = orderReceipt({ queueDirs: [q], reference: "amb-2", scope: { account: "generic", organisation: "amberley" } });
  assert.equal(answer.found, true);
  const told = orderAnswer(answer.receipt);
  assert.equal(told.state, "waiting");
  assert.equal(told.searchesAhead, 3);
  assert.equal(told.step, "Waiting for a free slot. 3 searches are ahead of yours.");
  assert.equal(JSON.stringify(told).includes("birch"), false);
  // An order that is not waiting carries neither.
  renameSync(join(q, "amb-2.json"), join(q, "amb-2.cancelled"));
  const stopped = orderAnswer(orderReceipt({ queueDirs: [q], reference: "amb-2", scope: { account: "generic", organisation: "amberley" } }).receipt);
  assert.equal("searchesAhead" in stopped || "step" in stopped, false);
});

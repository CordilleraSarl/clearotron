// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the knockout stop path end to end: records an engine child, reads it back, and
// pins where the stop path finds its target (the sentinel-before-signal ordering is driven in
// mcp-server/test/stop-now-ends-the-step.test.mjs)
// — a stop is a stop.
//
// The owner pressed Stop on his own run and nothing happened: the cooperative stop closes admission and
// waits for the stage in flight, and that stage was 28 minutes into a turn with no bound on it. The
// cooperative stop is not SLOW, it is UNBOUNDED, and presenting it as the only Stop is what made the
// control feel dead.
//
// The objection to a hard stop was that it leaves a half-written artifact. Measured on his own run:
// sentinel first, then SIGTERM to the engine child, terminal in three seconds, record clean.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  recordEngineChild, clearEngineChild, readEngineChild, engineChildIsLive, engineChildPath,
} from "../engine/child-record.mjs";

const runDirFixture = () => {
  const d = mkdtempSync(join(tmpdir(), "stop-2076-"));
  mkdirSync(join(d, "_driver"), { recursive: true });
  return d;
};

test("the engine child is written down, read back, and cleared when its turn ends", () => {
  const dir = runDirFixture();
  assert.equal(readEngineChild(dir), null, "a run with no turn in flight has nothing to target");

  assert.equal(recordEngineChild(dir, 4242, { starttimeOf: () => "111" }), true);
  assert.deepEqual(readEngineChild(dir), { pid: 4242, starttime: "111" });
  // ONE FORMAT, the claim sidecar's. A second spelling of "which process is this" is a second thing to
  // keep in step, and parseClaimSidecar is what reads it back.
  assert.match(readFileSync(engineChildPath(dir), "utf8"), /^4242:111\n$/);

  assert.equal(clearEngineChild(dir, 4242), true);
  assert.equal(readEngineChild(dir), null, "the record must not outlive the turn");
});

test("a slow-exiting child cannot erase the record of the one that replaced it", () => {
  // Narrow race, and "narrow" is how the next reader inherits a stop that signals a process which
  // finished ten minutes ago. The clear is conditional on the record still naming this pid.
  const dir = runDirFixture();
  recordEngineChild(dir, 100, { starttimeOf: () => "aaa" });
  recordEngineChild(dir, 200, { starttimeOf: () => "bbb" });          // the turn that replaced it
  assert.equal(clearEngineChild(dir, 100), false, "the older child must not clear the newer record");
  assert.deepEqual(readEngineChild(dir), { pid: 200, starttime: "bbb" }, "…and the newer one survives");
  assert.equal(clearEngineChild(dir, 200), true, "its own child still clears it");
});

test("liveness is pid AND starttime, because the thing done with the answer is a signal", () => {
  // pid reuse is the whole reason the starttime is recorded. On a box up for days a bare pid can name
  // something else entirely by the time anyone reads it — and this decides who gets SIGTERM.
  const live = { pid: 7, starttime: "s1" };
  assert.equal(engineChildIsLive(live, { starttimeOf: () => "s1" }), true, "same process");
  assert.equal(engineChildIsLive(live, { starttimeOf: () => "s2" }), false,
    "SAME PID, DIFFERENT PROCESS — this is the case that would signal a stranger");
  assert.equal(engineChildIsLive(live, { starttimeOf: () => null }), false, "gone is not live");
  // A record with no starttime is NOT VERIFIABLE, and unverifiable fails toward doing nothing.
  assert.equal(engineChildIsLive({ pid: 7, starttime: null }, { starttimeOf: () => "s1" }), false);
  assert.equal(engineChildIsLive(null), false);
  assert.equal(engineChildIsLive({ pid: 0, starttime: "s" }), false);
});

test("recording is best effort and never fatal — a dispatch that cannot write it must still run", async () => {
  // Failing here costs a stop that falls back to the boundary, which is the behaviour that shipped for
  // a year. Throwing here costs the run. The asymmetry decides the failure direction.
  // Awaited because on Windows the record is written once the child's start stamp arrives, so the answer
  // comes as a promise there; elsewhere awaiting a boolean returns it unchanged.
  const dir = runDirFixture();
  assert.equal(await recordEngineChild(dir, 5, { write: () => { throw new Error("EROFS"); } }), false);
  assert.equal(recordEngineChild(null, 5), false, "no run dir is not an error either");
  assert.equal(recordEngineChild(dir, 0), false, "and a nonsense pid is refused rather than written");
  assert.equal(recordEngineChild(dir, -1), false);
});

test("THE ORDERING is driven where stop_run runs; here, the target is by record and no signal is sent outside it", () => {
  // ACCEPTANCE 3, the load-bearing one, is that the sentinel is written before the signal. It is DRIVEN
  // now, in mcp-server/test/stop-now-ends-the-step.test.mjs: the process being stopped looks for the
  // cancel marker at the moment its SIGTERM arrives. This arm used to find the two calls by their
  // spelling in the source, so it went red when the signal moved into endEngineChild whether or not the
  // order had broken, and spelling the new call here would have kept it green over a reversal.
  //
  // What stays here is what the source can answer. The target comes from this run's own record; ops.mjs
  // sends no signal of its own, so every signal goes through the code the driven arms exercise; and no
  // process-name search appears anywhere in the stop path.
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const ops = readFileSync(join(root, "mcp-server", "lib", "ops.mjs"), "utf8");
  const rec = readFileSync(join(root, "driver", "engine", "child-record.mjs"), "utf8");
  assert.match(ops, /readEngineChild\(run\.runDir\)/,
    "the target must come from this run's own record");
  assert.doesNotMatch(ops, /process\.kill\(/,
    "stop_run signals a process itself, outside endEngineChild, where no driven arm reaches that signal");
  // The box carries several deployments under different users; a `claude` process here can belong to
  // another agent's work.
  for (const [name, src] of [["ops.mjs", ops], ["child-record.mjs", rec]])
    assert.doesNotMatch(src, /pgrep|ps -u|comm==?"claude"|\bpkill\b/,
      `a process-name search appears in the stop path (${name})`);
});

test("an immediate stop with nothing to end falls back to the boundary AND SAYS SO", () => {
  // Acceptance 5. Silence here would be the second silent thing on the same control: the presser asked
  // for an immediate stop, did not get one, and must not be told they did.
  const src = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "..", "mcp-server", "lib", "ops.mjs"), "utf8");
  assert.match(src, /no engine turn is recorded for this run/, "the between-turns case is named");
  assert.match(src, /the recorded engine turn has already exited/, "the already-exited case is named");
  assert.match(src, /An immediate stop was asked for and could not be made/,
    "and the ANSWER carries it back to the presser, rather than reporting the boundary stop as if it "
    + "were what they asked for");
});

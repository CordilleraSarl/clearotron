// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the real runner through a pre-try{} failure end to end
// B3 — guaranteed failure-notice backstop for pre-try{} throws. A failure thrown BEFORE pipelineInner's
// try{} (corrupt profile sidecar, dropped register credential, resume-refused, …) used to produce a
// silent .failed with no requester notice — a dropped credential would silently fail every queued run at
// once. The runner's finalize now writes the SAME packet + outbox marker the pipeline catch writes (or a
// a QUEUE-level packet when no run dir exists), and NEVER double-notifies a failure the pipeline already
// noticed. All cross-process against the real runner mainline (mock gateway, tmp workspaces).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, chmodSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";   //
import { fileURLToPath } from "node:url";
import { todayISO } from "../phase0.mjs";
import { deadClaimToken } from "./claim-fixtures.mjs";   // — pid+starttime, never a bare pid
import { startedOnThisBuild } from "./started-on-this-build.mjs";   // the row a run writes when it starts
// code-side saturation-probe (2026-07-14): OFF in this legacy harness — its scenarios script the AGENT
// member; the dedicated satprobe-codeside tests exercise the code-side path with an injected executor.
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";
// band-truth gate (2026-07-14): OFF in hermetic harnesses — mock runs never dial the provider, so the
// production call ledger can never evidence their bands; the dedicated band-truth-gate tests turn it ON.
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, "..", "runner.mjs");
const CLAUDE = join(HERE, "mock-claude.mjs");
chmodSync(CLAUDE, 0o755);

const job = (ref, mark) => ({
  id: `bs-${ref}`, msgId: `<bs-${ref}@x>`, forwarder: "requester", forwarderDomain: "example.com",
  ref, markName: mark, classes: [9], provider: "corsearch",
});
const studioFor = (root) => join(root, "workspace-intake-agent", "studio", "clearance-search");
const queueFor = (root) => join(studioFor(root), "queue");
function envFor(root, extra = {}) {
  return {
    ...process.env,
    CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: CLAUDE, CLEAROTRON_WORK_DIR: root,
    CLEAROTRON_REPORTS_DIR: join(root, "pool"), CLEAROTRON_OUTBOX_DIR: join(root, "outbox"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_VERDICT: "CLEAR", MOCK_SKEPTIC: "no flags surfaced",
    CLEAROTRON_QUEUE_SCAN_MS: "100", CORSEARCH_SESSION_KEY: "test-offline", PERPLEXITY_API_KEY: "placeholder-not-a-key",
    ...extra,
  };
}
const runToExit = (env) => {
  const c = spawn(process.execPath, [RUNNER], { env, stdio: ["ignore", "pipe", "pipe"] });
  c.log = "";
  c.stdout.setEncoding("utf8");
  c.stdout.on("data", (d) => { c.log += d; });
  c.stderr.setEncoding("utf8");
  c.stderr.on("data", (d) => { c.log += d; });
  return new Promise((r) => c.on("exit", (code) => r({ code, log: c.log })));
};
const outboxFiles = (root) => { try { return readdirSync(join(root, "outbox")); } catch { return []; } };

// On Windows the runner's claim token is `<pid>:<birth stamp>` and it claims a job by renaming it to
// `<base>.processing.claimed-<token>`. A Windows file name cannot hold a colon, so the rename fails, the
// runner reads that as a lost race, and no job here is ever claimed. That is the runner's to fix.

test("pre-try throw with a run dir (corrupt _driver/profile.json) → failure packet + outbox marker exactly once", async () => {
  const root = mkdtempSync(join(tmpdir(), "backstop-profile-"));
  const Q = queueFor(root);
  mkdirSync(Q, { recursive: true });
  const J = job("TMP9301", "CORRUPT PROFILE");
  const slug = "tmp9301-corrupt-profile";
  const date = todayISO();
  // a crashed run whose DRIVER-written profile sidecar is corrupt: the resume re-dispatch throws in
  // attachProfile — before pipelineInner's try{} — the exact silent-.failed class the backstop closes
  const runDir = join(studioFor(root), slug, `${date}-copper-anvil`);
  mkdirSync(driverDir(runDir), { recursive: true });
  startedOnThisBuild(runDir);
  writeFileSync(driverDir(runDir, "profile.json"), "{corrupt");
  writeFileSync(join(Q, "job-p.processing"), JSON.stringify(J));
  writeFileSync(join(Q, "job-p.processing.pid"), await deadClaimToken());
  writeFileSync(join(Q, "job-p.processing.meta"), JSON.stringify({ codename: "copper-anvil", dateISO: date, agentId: "intake-agent" }));

  const { code, log } = await runToExit(envFor(root));
  assert.equal(code, 0, log);
  assert.ok(existsSync(join(Q, "job-p.failed")), `run marked .failed\n${log}`);
  const packetPath = driverDir(runDir, "failure.json");
  assert.ok(existsSync(packetPath), `backstop wrote the failure packet\n${log}`);
  const packet = JSON.parse(readFileSync(packetPath, "utf8"));
  assert.equal(packet.failedStage, "pre-run");
  // charter P1 §3 — ONE canonical runId form: the backstop packet (and the marker it names) carries the
  // dated `<slug>-<date>-<codename>`, matching status.runId and the outbox rescan (was dateless pre-fix).
  assert.equal(packet.runId, `${slug}-${date}-copper-anvil`);
  assert.match(packet.reasonVerbatim, /profile\.json is corrupt/);
  assert.deepEqual(outboxFiles(root), [`${slug}-${date}-copper-anvil.pending`], "exactly one outbox wake marker");

  // idempotence: a second drain of the SAME leftover state must not re-notify. Re-stage the .failed as a
  // dead .processing again (the crash-repeat shape) — the packet-exists guard has to hold.
  const { renameSync } = await import("node:fs");
  renameSync(join(Q, "job-p.failed"), join(Q, "job-p.processing"));
  writeFileSync(join(Q, "job-p.processing.pid"), await deadClaimToken());
  writeFileSync(join(Q, "job-p.processing.meta"), JSON.stringify({ codename: "copper-anvil", dateISO: date, agentId: "intake-agent" }));
  const second = await runToExit(envFor(root));
  assert.equal(second.code, 0, second.log);
  assert.deepEqual(outboxFiles(root), [`${slug}-${date}-copper-anvil.pending`], "STILL exactly one marker — no double-notify");
});

test("normal pipeline failure (inside the try{}) is NOT double-noticed by the backstop", async () => {
  const root = mkdtempSync(join(tmpdir(), "backstop-normal-"));
  const Q = queueFor(root);
  mkdirSync(Q, { recursive: true });
  writeFileSync(join(Q, "job-n.json"), JSON.stringify(job("TMP9302", "STAGE FAIL")));

  // the pipeline's own catch writes the packet + marker — the only shape there is since. The backstop must see failedStage set and stay out of the way.
  // CONVERSION 2 — the knob is a SUBSTRING of the dispatch, and the dispatch no longer names a path: the
  // frame is handed back through `record_matter_frame` and the driver renders the file. Keyed on the tool
  // the converted dispatch orders, which is the thing that is actually in the message now. Left as
  // "matter-context.md" this silently stopped matching and the test measured clearance-variants failing
  // instead — the assertion still passed a stage name, just not the one the test is about.
  const { code, log } = await runToExit(envFor(root, { MOCK_FAIL_STAGE: "record_matter_frame", CLEAROTRON_DELIVERY: "handoff" }));
  assert.equal(code, 0, log);
  assert.ok(existsSync(join(Q, "job-n.failed")), `run marked .failed\n${log}`);
  const res = JSON.parse(readFileSync(join(Q, "job-n.failed.result"), "utf8"));
  assert.equal(res.failedStage, "matter-frame", "the pipeline's own catch owned the failure");
  const pending = outboxFiles(root);
  assert.equal(pending.length, 1, `exactly one outbox marker (pipeline-written, not doubled): ${pending.join(", ")}`);
  const packet = JSON.parse(readFileSync(driverDir(res.runDir, "failure.json"), "utf8"));
  assert.equal(packet.failedStage, "matter-frame", "packet is the pipeline's, not a backstop 'pre-run' overwrite");

  // THE NOTICE IS OWED ON THIS LANE TOO, and this is the assertion whose absence let a failure notice be
  // lost. The packet write SUCCEEDING used to mean the owed flag was never set, so the scan that looks for
  // owed runs could not see a failed run at all, and a notice sat unread for more than a day. Asserting
  // that the packet exists is not the same claim — it existed then too, and nobody was told.
  // status.json is the run dir's OWN file, not a _driver/ sidecar (progress.mjs statusPath) — the
  // packet beside it is, which is an easy pair to mix up and reads as a missing status rather than a
  // wrong path.
  const status = JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8"));
  assert.equal(status.sendPending, true,
    `a failed run must read sendPending until a send is confirmed, whichever lane wrote the packet\n${log}`);
  // AND THE ONE MARKER IS THE PACKET'S OWN NAME, which is why no second one is written. writeOutboxPacket
  // appends ".pending", so the primary lane's packet IS the wake marker. A `<runId>.pending` armed beside
  // it would outlive every settle — mark_sent clears `<id>.pending` per known id, not this suffixed form —
  // and the sweep re-arms from whatever is on disk. Pinning the NAME, not just the count, is what stops a
  // later "arm the marker on both lanes" tidy-up from reintroducing a permanently owed run.
  assert.match(pending[0], /\.failed\.pending$/,
    `the single marker is the packet written through the outbox, not a second bare marker: ${pending[0]}`);
});

test("an UNWRITABLE outbox still leaves the run recorded as owing a notice", {
  skip: process.platform === "win32" && "mode bits: chmod 0555 does not make a Windows folder unwritable, so the outbox never refuses the write",
}, async () => {
  // THE CONDITION EVERY OTHER ARM HERE IS BLIND TO, and the reason this one exists. Each of them drives a
  // writable outbox, so "the flag is armed on both paths" was true in the only state ever tested — and a
  // revision of this code set the flag AFTER the marker write, where an unwritable outbox threw and took
  // the record of the obligation with it. The run then ended failed and NOT owed: silent in exactly the
  // case where the flag is the only thing that could still say somebody is waiting.
  //
  // The packet writer swallows its own failure and returns null rather than throwing, which is why this
  // reaches the raw marker write at all, and why the throw lands where it does.
  const root = mkdtempSync(join(tmpdir(), "backstop-rofs-"));
  const Q = queueFor(root);
  mkdirSync(Q, { recursive: true });
  const outbox = join(root, "outbox");
  mkdirSync(outbox, { recursive: true });
  chmodSync(outbox, 0o555);   // readable and traversable, not writable
  try {
    // The guard on the guard: if this process CAN still write there, the arm proves nothing and must say
    // so rather than pass. Running as a user who bypasses the mode is exactly how this would rot.
    let writable = false;
    try { writeFileSync(join(outbox, ".probe"), "x"); writable = true; } catch { /* expected */ }
    assert.equal(writable, false,
      "this process can write to a 0555 directory, so the condition under test never happened — the pass "
      + "below would be about nothing");

    writeFileSync(join(Q, "job-ro.json"), JSON.stringify(job("TMP9303", "STAGE FAIL")));
    // AWAITED INSIDE THE try, WHICH IS THE WHOLE ARM. `return promise` inside a try/finally runs the
    // finally when the RETURN EXPRESSION is evaluated, not when the promise settles — so the chmod back
    // to 0755 fired microseconds after the child was spawned and the directory was writable for the
    // entire run under test. The probe above still passed, because at the instant it ran the mode really
    // was 0555: a correct floor over a state that is undone before the thing being tested happens. The
    // arm then passed with the fix present AND with it reverted, which is the only outcome that matters.
    const { code, log } = await runToExit(envFor(root, { MOCK_FAIL_STAGE: "record_matter_frame", CLEAROTRON_DELIVERY: "handoff" }));
    assert.equal(code, 0, log);
    const res = JSON.parse(readFileSync(join(Q, "job-ro.failed.result"), "utf8"));
    const status = JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8"));
    assert.equal(status.sendPending, true,
      `the outbox was unwritable and the run recorded no obligation, so nothing can discover that this `
      + `requester is owed a notice\n${log}`);
    assert.equal(status.state, "failed", "and it is still recorded as failed");
  } finally {
    chmodSync(outbox, 0o755);   // so the temp tree can be cleaned up
  }
});

// — THE NO-RUN-DIR ARM CHANGED LANE, AND THAT IS THE WHOLE POINT OF THE ARM. It used to assert
// the opposite of what it asserts now: zero outbox markers, and a direct gateway ping carrying the
// sentence. That ping was the ONE un-gated spawn left in the product — its three siblings each took the
// outbox in the headless default and this one did not, so on a deployment without that platform
// installed (which is every deployment of this product) the notice was simply LOST. The failure it
// reports is the one nothing else reports: a throw before the run owns a directory.
// ── THIS CAUSE MOVED TO AN EARLIER GATE, and the arm follows it ─────────────────────────────────────
//
// A dropped register credential used to reach `preflightCredentials` and throw there, before the run dir
// existed. The owner ruled on 2026-09-06 that an install comes up unconfigured and every run is refused
// AT ORDER TIME, so this cause is now caught at `claimAndPrep`'s intake wall — earlier, before the claim
// does any work, and with a refusal written for a person rather than a stack trace.
//
// THE PROPERTY THIS ARM PROTECTS IS UNCHANGED and is why it was re-pointed rather than deleted: a
// failure that happens BEFORE the run owns a directory must still reach the QUEUE-level outbox lane,
// because the run-level lane is a file inside a directory that does not exist. That is the one failure
// nothing else reports. What changed is which marker carries it — `.failed` from the intake wall rather
// than `.prerun-failed` from the backstop — and the assertions below say so explicitly rather than
// matching a prefix loosely enough to accept either.
//
// THE BACKSTOP ITSELF IS STILL ARMED for the throws that remain pre-run: the sibling arm above drives
// one with a run dir, and `preRunFailNotify` is unchanged. If a future change leaves NO reachable
// no-run-dir throw at all, that is worth knowing — and it would show up as this arm having no trigger,
// which is the state I found it in.
test("a dropped register credential is refused AT ORDER TIME → a QUEUE-level outbox packet, before any spend", async () => {
  const root = mkdtempSync(join(tmpdir(), "backstop-nodir-"));
  const Q = queueFor(root);
  mkdirSync(Q, { recursive: true });
  writeFileSync(join(Q, "job-c.json"), JSON.stringify(job("TMP9303", "NO CREDENTIAL")));
  const callLog = join(root, "calls.jsonl");

  // empty credential ⇒ the order-time wall refuses at intake, before the run dir is created
  const { code, log } = await runToExit(envFor(root, { CORSEARCH_SESSION_KEY: "", MOCK_CALL_LOG: callLog }));
  assert.equal(code, 0, log);
  assert.ok(existsSync(join(Q, "job-c.failed")), `run marked .failed\n${log}`);
  // No RUN-level lane, because there is no run dir — the packet is keyed to the QUEUE BASE instead,
  // under the `intake-<base>.` prefix scripts/e2e.mjs matches. A third naming scheme here
  // would be a notice the harness reports as never sent.
  const pending = outboxFiles(root);
  assert.deepEqual(pending, ["intake-job-c.failed.pending"],
    `exactly one outbox packet, keyed to the queue base rather than to a runId that does not exist\n${log}`);
  const packet = JSON.parse(readFileSync(join(root, "outbox", pending[0]), "utf8"));
  assert.equal(packet.base, "job-c");
  // THE OPERATOR'S REASON NAMES THE VARIABLE. It is written into `<base>.failed.reason`, which is read
  // by somebody with a shell on the box, so it may and must name what to set.
  const reason = readFileSync(join(Q, "job-c.failed.reason"), "utf8");
  assert.match(reason, /CORSEARCH_SESSION_KEY/, "the operator's reason does not name the value to set");
  assert.match(reason, /installed but not configured/, "the operator's reason does not say what is wrong");
  // AND THE REQUESTER'S DOES NOT, which is the half that change turns on: this text reaches a
  // person who cannot act on an environment variable, and the portal refuses variable-shaped names in
  // anything a browser renders.
  const said = JSON.stringify(packet);
  assert.doesNotMatch(said, /CORSEARCH_SESSION_KEY|CLEAROTRON_[A-Z_]+/,
    `a switch name reached the requester's packet: ${said}`);
  // NEVER THE F41 SENTENCE. The whole incident behind this family was a client told "Clearotron has been
  // notified and will follow up" by a box with no outbox.
  assert.doesNotMatch(said, /has been notified|will follow up/i,
    `the packet promises a notice nobody sent: ${said}`);

  // NOTHING WAS SPAWNED. The old arm's evidence was a call log with a ping in it; this one's is a call
  // log with nothing in it, which is the stronger claim and the one the deletion is about.
  const calls = existsSync(callLog) ? readFileSync(callLog, "utf8").trim().split("\n").filter(Boolean) : [];
  assert.deepEqual(calls, [], `no binary is spawned on the pre-run failure path\n${log}`);
});

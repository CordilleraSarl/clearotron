// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// scripts/freeze-example-run.mjs — the capture tool for the frozen demo sample.
//
// These tests stand on a SYNTHETIC run workspace, not on a real one. The real sample capture is blocked
// on production register credentials, and the thing under test is structural anyway: does the allowlist
// carry what publish reads, does the prune actually drop the payloads, does the scrub battery FIRE, and
// does the republish proof notice when the allowlist loses an input. A tool whose failure path is never
// exercised is a tool that reports success it did not earn.
import { test } from "node:test";
import { pinEnvAll } from "../../shared/env-aliases.mjs";   // — a spread carries EVERY spelling, so an override must clear every spelling
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";   //
import { fileURLToPath, pathToFileURL } from "node:url";
import { digestOf } from "../../shared/reference-guard-classes.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "..", "scripts", "freeze-example-run.mjs");

const REPORT_MD = `---
type: clearance-clearance
matter: TMP8439
title: PROJECT AQUAPLUS
client: Zephyr Beverages
use: codename
classes: 9, 41
run: 2026-01-01 · euipo + common-law
overall_label: Low
overall_badge: l2
overall_caption: synthetic fixture
coverage_line: Classes 9 and 41: searched · registers: EU
rated_under: House default · house default framework
---

# Actions
### Checks we ran — what we found
- Synthetic use-check: none found ([src](https://x.example)).

# Coverage
Synthetic coverage panel.

# Methodology
Synthetic methodology paragraph.

# Marks

## Example Holdings BV — PROJECT AQUAPLUS, EU
- ord: 1
- open: false
- net: Synthetic net line for the fixture.
- tier: 1
- label: Level A · Composite 1 · Clear
- group: off-field
- source: Register
### Full detail
- Synthetic filing detail.
- Source: [Provider · card1](#)

# Reasoned negatives

None.
`;

// One real finding, not an empty array: an empty contract renders almost the same with or without the
// file, so a holed allowlist would slip past the proof on the very fixture meant to catch it.
const FINDINGS = {
  schema_version: 7,
  rated_under_framework: "house-default",
  findings: [{
    ordinal: 1,
    mark: "PROJECT AQUAPLUS",
    owner: { name: "Example Holdings BV", country: "NL", registrations: [{ uri: "/mark/eu/000123456", classes: ["9"], status: "Registered", filed: "2020-01-01", expiry: "2030-01-01", jurisdiction: "EU" }] },
    band: "Low",
    disposition: "adversarial",
    legal_position: "Synthetic legal position for the fixture.",
    practical_position: "Synthetic practical position for the fixture.",
    net: "Synthetic net line for the fixture.",
    meters: {
      mark_similarity: { token: "low", basis: "inferred-from-signal" },
      goods_proximity: { token: "low", basis: "inferred-from-signal" },
      use: { token: "not-confirmed", basis: "inferred-from-signal" },
      enforcer: { token: "low", basis: "inferred-from-signal" },
    },
    quadrant: { x: 0.2, y: 0.2 },
    source: { source_type: "register-vendor", resolved_link: "https://tm.example/mark/eu/000123456" },
  }],
  coverage: [{ area: "register / EU", state: "confirmed-clean", note: "" }],
  actions: [],
};

/** A run workspace laid out the way the archive lays one out: …/<matter>/<date>-<codename>. */
function makeRun({ payloads = true, records = 0, plant = null, served = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "freeze-src-"));
  const runDir = join(root, "archive", "2026-01", "tmp8439-aquaplus", "2026-01-01-synthetic-fixture");
  mkdirSync(driverDir(runDir, "stage-inputs"), { recursive: true });
  writeFileSync(join(runDir, "report.md"), REPORT_MD);
  writeFileSync(join(runDir, "findings.json"), JSON.stringify(FINDINGS, null, 2));
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ markName: "AQUAPLUS" }, null, 2));
  writeFileSync(join(runDir, "audit.md"), "---\n---\n\n# Findings\n\n# Negative Results\n\n# Audit Trail\n");
  writeFileSync(join(runDir, ".delivered"), "ok\n");
  writeFileSync(driverDir(runDir, "profile.json"), JSON.stringify({ profileKey: "generic" }, null, 2));
  writeFileSync(driverDir(runDir, "verdict.json"), JSON.stringify({ tier: "l2", verdict: "CLEAR" }, null, 2));
  if (payloads) {
    // The things the freeze exists to leave behind.
    writeFileSync(driverDir(runDir, "run.jsonl"), '{"event":"stage"}\n');
    // By default a turn ran and named no served model. `served` gives each turn the id the engine
    // reported, which is what a real run's rows carry and what the report's scope line is built from.
    writeFileSync(driverDir(runDir, "synthesis.jsonl"), served
      ? served.map((id, i) => JSON.stringify({ ts: `2026-01-01T10:0${i}:00.000Z`, model: "anthropic/claude-opus-5", modelActual: id, usage: { input: 10, output: 20 } })).join("\n") + "\n"
      : '{"model":"anthropic/claude-opus-5","usage":{"input":10,"output":20}}\n');
    writeFileSync(driverDir(runDir, "synthesis.attempt1.dispatch.txt"), "the prompt sent to the model\n");
    writeFileSync(driverDir(runDir, "stage-inputs", "synthesis.json"), "{}\n");
  }
  for (let i = 0; i < records; i++) {
    mkdirSync(join(runDir, "_records"), { recursive: true });
    writeFileSync(join(runDir, "_records", `eu-0000000${i}.json`), JSON.stringify({ uri: `/mark/EM50000000${i}`, mark: "AQUAPLUS" }, null, 2));
  }
  if (plant) writeFileSync(join(runDir, plant.file), plant.text);
  return { root, runDir };
}

function runFreeze(runDir, out, extra = [], script = SCRIPT) {
  try {
    const stdout = execFileSync(process.execPath, [script, "--run-dir", runDir, "--out", out, "--force", ...extra], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      env: pinEnvAll({ ...process.env }, { CLEAROTRON_DATABASE: process.env.CLEAROTRON_DATABASE || "corsearch" }),
    });
    return { code: 0, out: stdout };
  } catch (e) {
    return { code: e.status ?? -1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}

test("a finished run freezes clean: allowlist carried, payloads dropped, report re-renders identically", () => {
  const { root, runDir } = makeRun({ records: 2 });
  const out = join(root, "frozen");
  const r = runFreeze(runDir, out);
  assert.equal(r.code, 0, r.out);

  const frozen = join(out, "run");
  // What publish reads is there…
  for (const f of ["report.md", "findings.json", "status.json", "audit.md", "_driver/profile.json", "_driver/verdict.json"])
    assert.ok(existsSync(join(frozen, f)), `${f} carried: ${r.out}`);
  // …and _records/ came across whole, since it is read by readdir and cannot be enumerated in advance.
  assert.deepEqual(readdirSync(join(frozen, "_records")).sort(), ["eu-00000000.json", "eu-00000001.json"]);
  // The payloads did not.
  assert.ok(!existsSync(driverDir(frozen, "run.jsonl")), "run event log dropped");
  assert.ok(!existsSync(driverDir(frozen, "synthesis.jsonl")), "telemetry dropped");
  assert.ok(!existsSync(driverDir(frozen, "synthesis.attempt1.dispatch.txt")), "dispatch payload dropped");
  assert.ok(!existsSync(driverDir(frozen, "stage-inputs")), "stage inputs dropped");
  // The proof ran and found the rendered report identical outright: not merely present, and not identical
  // apart from a named difference.
  assert.match(r.out, /report\.html identical \(\d+ bytes\)/, r.out);
  // The manifest carries only what republishRun reads as an input — no issuedAt, no engineCommit, no tokens.
  const meta = JSON.parse(readFileSync(join(out, "meta.json"), "utf8"));
  assert.deepEqual(Object.keys(meta).sort(), ["codename", "customerKey", "runId", "template"]);
  assert.equal(meta.runId, "tmp8439-aquaplus-2026-01-01-synthetic-fixture");
  assert.equal(meta.codename, "synthetic-fixture");
  assert.ok(existsSync(join(out, "PROVENANCE.md")), "provenance written");
  rmSync(root, { recursive: true, force: true });
});

test("every input the publisher declares travels with a frozen run, the register band and the local-language lane included", () => {
  // A frozen republish drew no register section: register-named-band.json is a declared publish input and
  // the hand-kept allowlist had left it, and three more, behind.
  const { root, runDir } = makeRun();
  writeFileSync(join(runDir, "register-named-band.json"), JSON.stringify({ records: [] }, null, 2));
  writeFileSync(driverDir(runDir, "jx-lanes.json"), JSON.stringify({ lanes: {} }, null, 2));
  mkdirSync(driverDir(runDir, "jx"), { recursive: true });
  writeFileSync(driverDir(runDir, "jx", "units.json"), JSON.stringify([], null, 2));
  writeFileSync(driverDir(runDir, "register-recall.json"), JSON.stringify({ overflow: [] }, null, 2));
  const out = join(root, "frozen");
  const r = runFreeze(runDir, out);
  assert.equal(r.code, 0, r.out);
  const frozen = join(out, "run");
  for (const f of ["register-named-band.json", "_driver/jx-lanes.json", "_driver/jx/units.json", "_driver/register-recall.json"])
    assert.ok(existsSync(join(frozen, f)), `${f} is a declared publish input and did not travel: ${r.out}`);
  rmSync(root, { recursive: true, force: true });
});

// A one-pixel PNG: the bytes a saved logo holds, which no text pass may rewrite.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** A run whose one finding cites a registration whose record and logo the run saved, named for its vendor key. */
function logoRun(KEY, image) {
  const uri = `/mark/em/${KEY.toUpperCase()}`;
  const made = makeRun();
  const findings = structuredClone(FINDINGS);
  findings.findings[0].owner.registrations[0].uri = uri;
  writeFileSync(join(made.runDir, "findings.json"), JSON.stringify(findings, null, 2));
  mkdirSync(join(made.runDir, "_records"), { recursive: true });
  writeFileSync(join(made.runDir, "_records", `em-${KEY}.json`), JSON.stringify({ mark: "AQUAPLUS" }, null, 2));
  mkdirSync(driverDir(made.runDir, "logos"), { recursive: true });
  writeFileSync(driverDir(made.runDir, "logos", `em-${KEY}.png`), image);
  writeFileSync(driverDir(made.runDir, "logos.json"), JSON.stringify({ schema: 1, rows: [{ ref: uri.toLowerCase(), state: "fetched", file: `_driver/logos/em-${KEY}.png`, contentType: "image/png", bytes: image.length }] }, null, 2));
  return made;
}
const LOGO_KEY = `ctmsi${"0123456789abcdef".repeat(2)}`;

test("a run's saved logos travel with it, renamed with their record's key, bytes untouched, and both sides of the proof show them", () => {
  // The logo is named for its record's vendor key, as a run names it. Before, the freeze left logos.json and the
  // images behind, and the proof's staged source renamed nothing, so both pages lacked the logo and matched.
  const { root, runDir } = logoRun(LOGO_KEY, PNG);
  const r = runFreeze(runDir, join(root, "frozen"), ["--keep-scratch"]);
  assert.equal(r.code, 0, r.out);
  const frozen = join(root, "frozen", "run");
  const saved = readdirSync(driverDir(frozen, "logos"));
  assert.equal(saved.length, 1, r.out);
  assert.ok(!saved[0].includes(LOGO_KEY), `the logo kept the vendor key in its name: ${saved[0]}`);
  assert.ok(readFileSync(driverDir(frozen, "logos", saved[0])).equals(PNG), "the image's bytes were rewritten");
  assert.ok(readFileSync(driverDir(frozen, "logos.json"), "utf8").includes(`_driver/logos/${saved[0]}`), "logos.json does not name the renamed image");
  const scratch = r.out.match(/scratch pools kept at (\S+)/)?.[1];
  assert.ok(scratch, r.out);
  const img = `data:image/png;base64,${PNG.toString("base64")}`;
  for (const side of ["full", "frozen"]) {
    const page = readFileSync(join(scratch, side, "tmp8439-aquaplus-2026-01-01-synthetic-fixture", "report.html"), "utf8");
    assert.ok(page.includes(img), `the ${side} side of the proof shows no logo`);
  }
  rmSync(scratch, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test("a vendor key inside an image's bytes is a finding, and the image is not rewritten to hide it", () => {
  // The rewrite may not touch an image, so what it cannot remove the re-read must report: a key in the bytes ships.
  const image = Buffer.concat([PNG, Buffer.from(LOGO_KEY)]);
  const { root, runDir } = logoRun(LOGO_KEY, image);
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 1, `a key inside an image passed: ${r.out}`);
  assert.match(r.out, /FINDING: 1 file\(s\) still carry a vendor record key after substitution: _driver\/logos\/em-[0-9a-f-]+\.png/, r.out);
  const frozen = join(root, "frozen", "run");
  const [saved] = readdirSync(driverDir(frozen, "logos"));
  assert.ok(readFileSync(driverDir(frozen, "logos", saved)).equals(image), "the image's bytes were rewritten");
  rmSync(root, { recursive: true, force: true });
});

test("a Knockout's record log travels reduced to the last body of each listed record, and the rest of it stays behind", () => {
  // A listed filing's register record is read from the run's record log. Each line also names the session that
  // fetched it; only the target and the body of a record the run lists travel. A record it fetched and did not list
  // stays behind, with its owner.
  const root = mkdtempSync(join(tmpdir(), "freeze-ko-"));
  const runDir = join(root, "archive", "2026-01", "tmp8439-aquaplus", "2026-01-01-synthetic-fixture");
  cpSync(join(HERE, "fixtures", "delivered-knockout", "run"), runDir, { recursive: true });
  const records = JSON.parse(readFileSync(driverDir(runDir, "register-records.json"), "utf8"));
  records.marks[0].records = [{ recordId: "/mark/EU/000000001" }];
  writeFileSync(driverDir(runDir, "register-records.json"), JSON.stringify(records, null, 2));
  const line = (target, body, extra = {}) => JSON.stringify({ ts: "2026-01-01T10:00:00.000Z", provider: "fixture", agentId: "a", sessionKey: "s", sessionId: "x", target, body, ...extra });
  writeFileSync(driverDir(runDir, "register-record-bodies.jsonl"), [
    line("/mark/eu/000000001", { uri: "/mark/eu/000000001", markText: "FIRST" }),
    line("/mark/eu/000000002", null),
    line("/mark/eu/000000003", { uri: "/mark/eu/000000003", markText: "UNLISTED", owner: "Fetched Not Listed Ltd" }),
    line("/mark/eu/000000001", { uri: "/mark/eu/000000001", markText: "LATER" }),
  ].join("\n") + "\n");
  writeFileSync(driverDir(runDir, "knockout-assess#0.jsonl"), '{"model":"fixture"}\n');
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 0, r.out);
  const frozen = join(root, "frozen", "run");
  const kept = readFileSync(driverDir(frozen, "register-record-bodies.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(kept, [{ target: "/mark/eu/000000001", body: { uri: "/mark/eu/000000001", markText: "LATER" } }]);
  assert.ok(!existsSync(driverDir(frozen, "knockout-assess#0.jsonl")), "a Knockout stage's telemetry travelled");
  assert.match(r.out, /no per-stage telemetry/, r.out);
  rmSync(root, { recursive: true, force: true });
});

test("the pruned telemetry's two records, the token rollup and the served models, are the expected differences, each named rather than normalised away", () => {
  const { root, runDir } = makeRun();
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /meta\.tokens differs as expected/, r.out);
  // A turn ran and named no model: [] on the source, absent on the frozen copy, which has no rows to read.
  assert.match(r.out, /meta\.servedModels differs as expected/, r.out);
  rmSync(root, { recursive: true, force: true });
});

test("a run whose turns named their models: the frozen copy carries none, and each surface that showed them says so by name", () => {
  const { root, runDir } = makeRun({ served: ["claude-opus-5", "claude-haiku-4-5-20251001"] });
  const r = runFreeze(runDir, join(root, "frozen"), ["--keep-scratch"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /meta\.servedModels differs as expected/, r.out);
  assert.match(r.out, /report-data\.json identical apart from servedModels, which differs as expected/, r.out);
  assert.match(r.out, /report\.html identical apart from the footer's served-models line, which differs as expected/, r.out);
  // Not a vacuous note: the source really rendered the line, and the frozen copy really did not.
  const scratch = /scratch pools kept at (\S+)/.exec(r.out)?.[1];
  assert.ok(scratch, `the scratch pools must be kept to be read: ${r.out}`);
  const page = (pool) => readFileSync(join(scratch, pool, "tmp8439-aquaplus-2026-01-01-synthetic-fixture", "report.html"), "utf8");
  assert.match(page("full"), /Prepared with Claude: claude-opus-5, claude-haiku-4-5-20251001\./);
  assert.doesNotMatch(page("frozen"), /Prepared with/);
  rmSync(scratch, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test("scrub: an operator home path in a frozen file is a finding, and the finding never prints the match", () => {
  // The rule holds the operator account by its digest, as the public guard does, so the account here is invented and
  // held only in a copy of the freezer made for this test: the rule under test reads the copy's held list the same way.
  const INVENTED_ACCOUNT = "qzorvakop";
  const { root, runDir } = makeRun({ plant: { file: "status.json", text: JSON.stringify({ markName: "AQUAPLUS", src: "/home/qzorvakop/agentplatform/x" }) } });
  const held = heldFreezeCopy(root, { home: [digestOf(INVENTED_ACCOUNT)] });
  const r = runFreeze(runDir, join(root, "frozen"), [], held);
  assert.equal(r.code, 1, `scrub must fail the run: ${r.out}`);
  assert.match(r.out, /status\.json: 1× an operator home path \[operator-home\]/, r.out);
  assert.doesNotMatch(r.out, /qzorvakop/i, "the finding printed the match");
  // Not vacuous: the shipped freezer, which does not hold the invented account, finds no operator home in the same run.
  const shipped = runFreeze(runDir, join(root, "frozen-shipped"));
  assert.doesNotMatch(shipped.out, /an operator home path \[operator-home\]/, shipped.out);
  rmSync(root, { recursive: true, force: true });
});

test("scrub: a credential with a value beside it is a finding, and the value is not echoed", () => {
  // Assembled, and made of words. A single high-entropy literal here reads as a real leaked credential
  // to the repo's own gitleaks gate — a test fixture that fails the secret scan is a test fixture that
  // stops the build. What the scrub rule needs is a value-shaped run of characters after the `=`, and
  // this is one.
  const secret = ["not", "a", "real", "secret", "value"].join("-");
  const { root, runDir } = makeRun({ plant: { file: "audit.md", text: `---\n---\n\n# Audit Trail\n\n- note: EUIPO_CLIENT_SECRET=${secret}\n` } });
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 1, `credential must fail the run: ${r.out}`);
  assert.match(r.out, /credential-assignment/, r.out);
  assert.ok(!r.out.includes(secret), "the tool must never print the secret it found");
  rmSync(root, { recursive: true, force: true });
});

test("--codename renames the whole identity: the runId, the pool dir and the manifest follow", () => {
  // Not a cosmetic field. Every run codename is an <adj>-<noun> pair from the generator vocabulary, and
  // check 2 of no-client-identifiers.test.mjs refuses one anywhere in the tracked tree — content AND
  // paths. A --codename that left the runId alone would leave the sample uncommittable, which is the
  // whole reason this flag exists.
  const { root, runDir } = makeRun();
  const out = join(root, "frozen");
  const r = runFreeze(runDir, out, ["--codename", "renamed-sample"]);
  assert.equal(r.code, 0, r.out);
  const meta = JSON.parse(readFileSync(join(out, "meta.json"), "utf8"));
  assert.equal(meta.codename, "renamed-sample");
  assert.equal(meta.runId, "tmp8439-aquaplus-2026-01-01-renamed-sample", "the runId carries the new codename");
  rmSync(root, { recursive: true, force: true });
});

test("the birth codename is REWRITTEN out of the artifacts, not reported and left there", () => {
  // WHAT THIS ARM USED TO SAY, AND WHY IT CHANGED. It required exit 1 and a
  // list of every file still carrying the codename — correct about the old tool and useless in practice:
  // the rename moved the identity, the artifacts kept the pair, and the list ran to 1,460 files on a
  // real run. No clearance run could be frozen into a committable example at all, whatever codename was
  // passed. So the tool rewrites now, and the arm follows the behaviour rather than pinning the report.
  const { root, runDir } = makeRun();
  // status.json is where a real run carries it; put it there so the check is over the real shape.
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ markName: "AQUAPLUS", codename: "synthetic-fixture" }));
  const out = join(root, "frozen");
  const r = runFreeze(runDir, out, ["--codename", "renamed-sample"]);
  assert.equal(r.code, 0, `the rewrite makes this freeze committable, so it must succeed:\n${r.out}`);

  const frozen = readFileSync(join(out, "run", "status.json"), "utf8");
  assert.doesNotMatch(frozen, /synthetic-fixture/, `the birth codename survived in status.json:\n${frozen}`);
  assert.match(frozen, /renamed-sample/, "and the new one must be there — deletion is not a rename");

  // COUNTED AND THEN RE-READ. The count alone would print the same reassuring line over a tree that was
  // already clean, so the tool re-reads the frozen copy and a survivor is a finding.
  assert.match(r.out, /codename: \d+ occurrence\(s\) in \d+ file\(s\) rewritten "synthetic-fixture" -> "renamed-sample"/, r.out);
  assert.match(r.out, /no codename, no vendor record key and no host survived/, r.out);
  rmSync(root, { recursive: true, force: true });
});

// A RUN DELIVERED ON A DEPLOYMENT WITH A PUBLIC ADDRESS writes its report link with that address in front,
// and a frozen sample must carry the route only: it is replayed in whatever portal serves it, and a
// deployment's host is a name the package may not ship. Measured on the first harvest from a test
// deployment — five files. The fixture host is a reserved test name, never a real deployment's.
const ORIGIN = "https://portal.trademark.test";
test("a run's own public origin is rewritten to the route, counted, and proven gone", () => {
  const { root, runDir } = makeRun();
  const link = `${ORIGIN}/portal/report/tmp8439-aquaplus-2026-01-01-synthetic-fixture/`;
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ markName: "AQUAPLUS", codename: "synthetic-fixture", url: link }));
  const out = join(root, "frozen");
  const r = runFreeze(runDir, out, ["--codename", "renamed-sample"]);
  assert.equal(r.code, 0, r.out);
  const status = JSON.parse(readFileSync(join(out, "run", "status.json"), "utf8"));
  assert.equal(status.url, "/portal/report/tmp8439-aquaplus-2026-01-01-renamed-sample/",
    "the link is the route alone, under the renamed identity");
  assert.match(r.out, /public origin: https:\/\/portal\.trademark\.test — every link under it is rewritten to its route/, r.out);
  assert.match(r.out, /public origin: 1 link\(s\) in 1 file\(s\) rewritten to their route/, r.out);
  assert.match(r.out, /no codename, no vendor record key and no host survived/, r.out);
  rmSync(root, { recursive: true, force: true });
});

test("a host the rewrite does not understand is a finding, never passed through as clean", () => {
  // Only a link — the origin in front of a path — is rewritten. The host named anywhere else is left, and
  // the re-read must report it: a rewrite that matched less than was there is exactly the silent zero.
  const { root, runDir } = makeRun();
  writeFileSync(join(runDir, "status.json"), JSON.stringify({
    markName: "AQUAPLUS", codename: "synthetic-fixture",
    url: `${ORIGIN}/portal/report/tmp8439-aquaplus-2026-01-01-synthetic-fixture/`,
    note: "served from portal.trademark.test",
  }));
  const r = runFreeze(runDir, join(root, "frozen"), ["--codename", "renamed-sample"]);
  assert.equal(r.code, 1, `a surviving host must fail the freeze:\n${r.out}`);
  assert.match(r.out, /1 file\(s\) still name the run's host after the rewrite: status\.json/, r.out);
  rmSync(root, { recursive: true, force: true });
});

test("a run whose link is already a route has no origin, and nothing is rewritten", () => {
  const { root, runDir } = makeRun();
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ markName: "AQUAPLUS", codename: "synthetic-fixture",
    url: "/portal/report/tmp8439-aquaplus-2026-01-01-synthetic-fixture/" }));
  const r = runFreeze(runDir, join(root, "frozen"), ["--codename", "renamed-sample"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /public origin: none recorded — links are already routes/, r.out);
  rmSync(root, { recursive: true, force: true });
});

test("an absent report.md is refused as 'could not look' (exit 2), and the refusal names the RUN not the tool", () => {
  // — the exit code is unchanged and the message is not. It used to read "not a
  // finished clearance run workspace" for every run without a report.md, which is true of the tool and
  // false about a knockout capture: that lane never writes one, because for it the markdown is an output
  // of publishing rather than an input to it. Two good captures read as broken runs on that sentence.
  const { root, runDir } = makeRun();
  rmSync(join(runDir, "report.md"));
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /report\.md/, "the missing file is still named");
  assert.match(r.out, /looks like a clearance run/, `the refusal must say which lane it judged this to be:\n${r.out}`);
  rmSync(root, { recursive: true, force: true });
});

/** The freeze script with findings.json cut from its allowlist, run over `runDir`. */
/** A copy of the freezer, written outside the repository, with its relative imports and REPO pinned to this checkout. */
function pinnedFreezeSource(holedAllowlist) {
  // The copy lives outside the repo, so its own REPO derivation (relative to import.meta.url) would
  // point at the temp dir. Pin it to the real checkout — the allowlist is what is under test here.
  const patched = holedAllowlist.replace(
    /^const REPO = .*$/m,
    `const REPO = ${JSON.stringify(join(HERE, "..", ".."))};`,
  );
  assert.notEqual(patched, holedAllowlist, "the REPO derivation must exist to be pinned");
  // — the same problem one level down. The copy's RELATIVE imports also resolve against the temp
  // dir, so `../shared/driver-dir.mjs` is not there. Pin it to the real checkout for the same reason
  // REPO is pinned above: what is under test is the allowlist, not module resolution. Pinned as a file
  // URL, because an import of a bare drive-letter path is refused on Windows.
  const pinned = patched.replace(
    /^(import \{[^}]*\} from )["'][^"']*shared\/driver-dir\.mjs["'](.*)$/m,
    (_m, head, tail) => `${head}${JSON.stringify(pathToFileURL(join(HERE, "..", "..", "shared", "driver-dir.mjs")).href)}${tail}`,
  );
  assert.notEqual(pinned, patched, "the shared/driver-dir.mjs import must exist to be pinned");
  // And the publisher's declared inputs, which the allowlist now takes whole — pinned the same way.
  const pinnedInputs = pinned.replace(
    /^(import \{[^}]*\} from )["'][^"']*driver\/publish\/publish-inputs\.mjs["'](.*)$/m,
    (_m, head, tail) => `${head}${JSON.stringify(pathToFileURL(join(HERE, "..", "publish", "publish-inputs.mjs")).href)}${tail}`,
  );
  assert.notEqual(pinnedInputs, pinned, "the publish-inputs import must exist to be pinned");
  // And the public guard's classes, whose held values the scrub reads — pinned the same way.
  const pinnedGuard = pinnedInputs.replace(
    /^(import \{[^}]*\} from )["'][^"']*shared\/reference-guard-classes\.mjs["'](.*)$/m,
    (_m, head, tail) => `${head}${JSON.stringify(pathToFileURL(join(HERE, "..", "..", "shared", "reference-guard-classes.mjs")).href)}${tail}`,
  );
  assert.notEqual(pinnedGuard, pinnedInputs, "the reference-guard-classes import must exist to be pinned");
  return pinnedGuard;
}

function runHoledFreeze(root, runDir, hole = /^\s*\{ path: "findings\.json".*$/m) {
  const holed = join(root, "holed-freeze.mjs");
  const src = readFileSync(SCRIPT, "utf8");
  // Drop findings.json from the allowlist by default. publishReport falls back to dirname(reportMd)/findings.json,
  // which in the FROZEN tree does not exist — so the frozen report renders without the machine contract.
  const holedAllowlist = src.replace(hole, "");
  assert.notEqual(holedAllowlist, src, "the allowlist line must exist to be holed");
  const pinnedGuard = pinnedFreezeSource(holedAllowlist);
  // THE DERIVATION WOULD REFILL THE HOLE, since findings.json is a declared input — which is the point of
  // it, and why this copy switches it off: what is under test here is the republish proof, and the proof
  // has to be shown catching an input that went missing by whatever route.
  const unfilled = pinnedGuard.replace(/^for \(const path of Object\.keys\(PUBLISH_INPUTS\)\) \{$/m, "for (const path of []) {");
  assert.notEqual(unfilled, pinnedGuard, "the declared-input derivation must exist to be switched off");
  writeFileSync(holed, unfilled);
  let code = 0, out = "";
  try {
    out = execFileSync(process.execPath, [holed, "--run-dir", runDir, "--out", join(root, "frozen"), "--force"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      env: pinEnvAll({ ...process.env }, { CLEAROTRON_DATABASE: process.env.CLEAROTRON_DATABASE || "corsearch" }),
    });
  } catch (e) { code = e.status ?? -1; out = `${e.stdout ?? ""}${e.stderr ?? ""}`; }
  return { code, out };
}

/**
 * A copy of the freezer whose operator-home rule holds `held` in place of the public guard's held values: how a test
 * plants an invented account without spelling a real one. Returns the copy's path.
 */
function heldFreezeCopy(root, held) {
  const src = readFileSync(SCRIPT, "utf8");
  const swapped = src.replace('held: CLASSES.find((c) => c.id === "home-path").held,', `held: ${JSON.stringify(held)},`);
  assert.notEqual(swapped, src, "the operator-home rule must read the guard's held values to be given a test's");
  const copy = join(root, "held-freeze.mjs");
  writeFileSync(copy, pinnedFreezeSource(swapped));
  return copy;
}

test("the republish proof CATCHES an allowlist that lost an input the renderer reads", () => {
  // The whole point of step 5. Drive the tool with a deliberately holed allowlist and prove it notices —
  // otherwise "the two reports matched" only ever means "the tool did not look".
  const { root, runDir } = makeRun();
  const { code, out } = runHoledFreeze(root, runDir);
  assert.equal(code, 1, `a holed allowlist must be a finding: ${out}`);
  assert.match(out, /FINDING: .*(?:differs|publishes fewer artifacts)/, out);
  // and specifically over the delivered surface, not only over a sidecar
  assert.match(out, /report\.html differs between the source run and the frozen copy/, out);
  rmSync(root, { recursive: true, force: true });
});

// A page the reviewer set aside: it shows on the workbook's Coverage & gaps sheet and in the report document, and
// nowhere on the page, so only those two comparisons can see it go missing.
const DECLINED = { declinations: [{ page: "shop.example", url: "https://shop.example/", reason: "unrelated-goods", grounds: "An invented page set aside." }] };

test("the republish proof compares the workbook cell by cell and the run's report document, and catches an input only they read", () => {
  const { root, runDir } = makeRun();
  writeFileSync(driverDir(runDir, "declinations.json"), JSON.stringify(DECLINED, null, 2));
  const whole = runFreeze(runDir, join(root, "whole"));
  assert.equal(whole.code, 0, whole.out);
  assert.match(whole.out, /-audit\.xlsx identical, cell for cell \(\d+ sheets, \d+ rows\)/, whole.out);
  assert.match(whole.out, /the run's report document identical apart from the served-model record/, whole.out);
  const { code, out } = runHoledFreeze(root, runDir, /^\s*\{ path: "_driver\/declinations\.json".*$/m);
  assert.equal(code, 1, `a workbook input left behind passed: ${out}`);
  assert.match(out, /-audit\.xlsx differs between the source run and the frozen copy on Coverage & gaps/, out);
  assert.match(out, /the run's report document differs between the source run and the frozen copy/, out);
  assert.doesNotMatch(out, /report\.html differs/, "the page saw it, so this case does not test the workbook");
  rmSync(root, { recursive: true, force: true });
});

test("the common-law grid travels without the paths the run wrote to on its own machine", () => {
  const { root, runDir } = makeRun();
  const grid = { terms: ["AQUAPLUS"], platforms: ["web"], output_path: "/srv/run-host/ws/run/common-law-grid.json", connotation: { dispositions_path: "/srv/run-host/ws/run/d.json", kept: true } };
  writeFileSync(driverDir(runDir, "grid-spec.json"), JSON.stringify(grid, null, 2));
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 0, r.out);
  const frozen = JSON.parse(readFileSync(driverDir(join(root, "frozen", "run"), "grid-spec.json"), "utf8"));
  assert.deepEqual(frozen, { terms: ["AQUAPLUS"], platforms: ["web"], connotation: { kept: true } });
  rmSync(root, { recursive: true, force: true });
});

test("a sample records the agent an install runs as by default, and the source run is only read", () => {
  // A run captured on a deployment records that deployment's agent, which `npx clearotron demo` would seed under.
  const { root, runDir } = makeRun();
  writeFileSync(join(runDir, "status.json"), JSON.stringify({ markName: "AQUAPLUS", agent: "deployment-agent" }, null, 2));
  // Every file of the source run, by path and bytes: the proof may read it and nothing else.
  const snapshot = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => { const p = join(e.parentPath ?? e.path, e.name); return `${p.slice(dir.length + 1)} ${createHash("sha256").update(readFileSync(p)).digest("hex")}`; }).sort();
  const before = snapshot(runDir);
  const r = runFreeze(runDir, join(root, "frozen"));
  assert.equal(r.code, 0, r.out);
  const status = JSON.parse(readFileSync(join(root, "frozen", "run", "status.json"), "utf8"));
  const env = { ...process.env }; delete env.CLEAROTRON_DEFAULT_AGENT;
  const fallback = execFileSync(process.execPath, ["--input-type=module", "-e",
    `const { config } = await import(${JSON.stringify(pathToFileURL(join(HERE, "..", "driver.config.mjs")).href)}); process.stdout.write(config.defaultAgent);`],
    { encoding: "utf8", env: pinEnvAll(env, { CLEAROTRON_DATABASE: process.env.CLEAROTRON_DATABASE || "corsearch" }) });
  assert.equal(status.agent, fallback, "the sample does not record the agent an install runs as when it sets none");
  assert.deepEqual(snapshot(runDir), before, "the freeze changed, added or removed a file of the source run");
  rmSync(root, { recursive: true, force: true });
});

test("the CONTROL: setting the served models aside hides no other difference, on the page or in its data", () => {
  // The key and the line are set aside by name. Were either pattern wider than its own key or paragraph,
  // this run's real difference, the missing machine contract, would be set aside with it.
  const { root, runDir } = makeRun({ served: ["claude-opus-5"] });
  const { code, out } = runHoledFreeze(root, runDir);
  assert.equal(code, 1, `a holed allowlist must be a finding: ${out}`);
  assert.match(out, /report\.html differs between the source run and the frozen copy/, out);
  assert.match(out, /report-data\.json differs between the source run and the frozen copy/, out);
  rmSync(root, { recursive: true, force: true });
});

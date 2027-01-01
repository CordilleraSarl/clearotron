// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// An installation can replace either rating manual with its own copy (CLEAROTRON_INSTRUCTIONS_DIR), and a rule it writes
// anywhere in that copy still governs the overview. So a section stands in for its manual only where the copy the engine
// resolves reads as the shipped manual everywhere outside that section; otherwise the overview reads the copy whole, as it
// did before the sections existed, in its opening message, its follow-up and its retry. A copy that cannot be read is named
// for the engine to read, as before, and never replaced by the shipped section. An unchanged default keeps the saving. Every
// manual text, company and order here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BASE_MANUAL, LANGUAGE_HEADING, RECORD_LINK_HEADING, WRITER_MANUAL, overviewSectionsMissing } from "../overview-sections.mjs";
import { STAGES, composeFollowup } from "../stages.mjs";
import { followupCtxFor, messageCtxFor } from "../stage-dispatch.mjs";
import { inlineManuals } from "../manuals-inline.mjs";
import { correctiveMessage } from "../ladder/repair-messages.mjs";
import { config } from "../driver.config.mjs";
import { paths } from "../run-record.mjs";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DRIVER = join(HERE, "..");
const SHIP = (rel) => readFileSync(join(DRIVER, rel), "utf8");
const REPAIR = "An invented repair: correct the one named fault in the checks and nothing else.";
const TEMP = [];
after(() => { for (const d of TEMP) { try { chmodSync(d, 0o700); } catch { /* gone */ } rmSync(d, { recursive: true, force: true }); } });
const temp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); TEMP.push(d); return d; };
const rule = (m) => `Invented store rule ${m}: when this applies, say so in one plain sentence.`;
const above = (text, heading, add) => text.replace(`\n${heading}\n`, `\n${add}\n\n${heading}\n`);
const inside = (text, heading, add) => text.replace(`${heading}\n`, `${heading}\n\n${add}\n`);
const sectionEnd = (L, a) => { const b = L.findIndex((l, i) => i > a && /^#{1,3} /.test(l)); return b < 0 ? L.length : b; };
const after_ = (text, heading, add) => { const L = text.split("\n"); const b = sectionEnd(L, L.findIndex((l) => l.trimEnd() === heading));
  return [...L.slice(0, b), add, "", ...L.slice(b)].join("\n"); };
const HEADS = { [WRITER_MANUAL]: RECORD_LINK_HEADING, [BASE_MANUAL]: LANGUAGE_HEADING };
const OFFLINE_RECORDS = async () => ({ ok: false, cause: "offline test: no register is asked" });

function dispatchCtx(profile = null) {
  const runDir = temp("own-manual-run-");
  mkdirSync(join(runDir, "_driver"), { recursive: true });
  return { paths: paths(runDir), job: { mark: "QUORVELLE", marks: [{ mark: "QUORVELLE", classes: ["9"] }], classes: ["9"] }, profile,
    run: { slug: "s", codename: "c" }, customerUnknown: false, intakeAsks: [], displayVerdict: { tier: "Medium" }, registerOnly: false, searchPolicy: null };
}
const resolve = (ref) => config.resolveSkillPath(ref);
const opening = (ctx) => STAGES["report-overview"].message(messageCtxFor("report-overview", ctx));
const followup = (ctx) => composeFollowup("report-overview", followupCtxFor("report-overview", ctx), { followup: REPAIR });
// What the engine is sent: the manuals inlined as the dispatch inlines them, from the copies the engine resolves.
const sent = (m) => inlineManuals(m, { resolve });
const readsOf = (m) => m.split("\n").find((l) => l.startsWith("First, read and follow exactly: ")) ?? "";
const heldTo = (m) => m.split("\n").find((l) => l.startsWith("METHODOLOGY (reference")) ?? "";

/** An invented installation's instructions folder: `files` maps a manual to its text; the rest resolve to the shipped files. */
async function withStore(files, fn, { unreadable = [], folder = null } = {}) {
  const root = folder ?? temp("own-manual-store-");
  if (!folder) {
    for (const rel of Object.keys(files)) mkdirSync(dirname(join(root, rel)), { recursive: true });
    mkdirSync(join(root, "skills", "clearance-search"), { recursive: true });
    for (const [rel, text] of Object.entries(files)) writeFileSync(join(root, rel), text);
    for (const rel of unreadable) chmodSync(join(root, rel), 0o000);
  }
  const before = process.env.CLEAROTRON_INSTRUCTIONS_DIR;
  process.env.CLEAROTRON_INSTRUCTIONS_DIR = join(root, "skills");
  try { return await fn(root); }
  finally { if (before === undefined) delete process.env.CLEAROTRON_INSTRUCTIONS_DIR; else process.env.CLEAROTRON_INSTRUCTIONS_DIR = before; }
}

// Each case: the store's copies, the rules that must reach the overview, and the manuals it must then read whole.
const CASES = {
  "a rule outside each section": { files: { [WRITER_MANUAL]: above(SHIP(WRITER_MANUAL), RECORD_LINK_HEADING, rule("ZQOUTW")), [BASE_MANUAL]: above(SHIP(BASE_MANUAL), LANGUAGE_HEADING, rule("ZQOUTB")) },
    rules: ["ZQOUTW", "ZQOUTB"], whole: [WRITER_MANUAL, BASE_MANUAL] },
  "a heading of the store's own straight after each section": { files: { [WRITER_MANUAL]: after_(SHIP(WRITER_MANUAL), RECORD_LINK_HEADING, `### An invented house rule\n\n${rule("ZQAFTW")}`),
    [BASE_MANUAL]: after_(SHIP(BASE_MANUAL), LANGUAGE_HEADING, `### An invented house rule\n\n${rule("ZQAFTB")}`) }, rules: ["ZQAFTW", "ZQAFTB"], whole: [WRITER_MANUAL, BASE_MANUAL] },
  "the language heading renamed": { files: { [BASE_MANUAL]: SHIP(BASE_MANUAL).replace(`\n${LANGUAGE_HEADING}\n`, `\n### Language\n\n${rule("ZQRENB")}\n`) },
    rules: ["ZQRENB"], whole: [BASE_MANUAL] },
  "the language heading twice": { files: { [BASE_MANUAL]: `${SHIP(BASE_MANUAL).replace(/\s+$/, "")}\n\n${LANGUAGE_HEADING}\n\n${rule("ZQDUPB")}\n` },
    rules: ["ZQDUPB"], whole: [BASE_MANUAL] },
  "both manuals replaced by the store's own": { files: { [WRITER_MANUAL]: `# An invented writer's manual\n\n${rule("ZQREPW")}\n`, [BASE_MANUAL]: `# An invented reasoning manual\n\n${rule("ZQREPB")}\n` },
    rules: ["ZQREPW", "ZQREPB"], whole: [WRITER_MANUAL, BASE_MANUAL] },
};

for (const [name, c] of Object.entries(CASES)) {
  test(`${name}: the overview reads that copy whole, opening, follow-up and retry, and never the shipped section in its place`, async () => {
    await withStore(c.files, async (root) => {
      const ctx = dispatchCtx();
      const m = opening(ctx);
      for (const rel of [WRITER_MANUAL, BASE_MANUAL]) {
        const whole = c.whole.includes(rel);
        assert.equal(readsOf(m).includes(rel), whole, `${rel} is ${whole ? "" : "not "}read whole`);
        assert.equal(m.includes(`=== MANUAL EXCERPT: ${rel.split("/").pop()}`), !whole, `${rel} ${whole ? "has no section beside it" : "gives its section"}`);
      }
      const s = sent(m);
      for (const r of c.rules) assert.ok(s.text.includes(r), `the store's rule ${r} reaches the overview`);
      for (const rel of c.whole) assert.equal(resolve(rel), join(root, rel), `${rel} is inlined from the store's copy`);
      assert.deepEqual(s.missing, []);
      // The retry composes the same opening message, with or without a correction after it.
      for (const retry of [correctiveMessage(m, 2, "nonzero_exit_1", null), correctiveMessage(m, 2, "invalid_file: an invented fault", ctx.paths.reportOverview)])
        assert.ok(retry.startsWith(m), "the retry is the opening message again");
      const f = followup(ctx);
      for (const rel of c.whole) assert.ok(heldTo(f).includes(rel), `the follow-up is held to ${rel}, which the engine resolves to the store's copy`);
      for (const rel of [WRITER_MANUAL, BASE_MANUAL].filter((r) => !c.whole.includes(r))) assert.ok(f.includes(HEADS[rel]), "the unchanged manual still gives its section");
      const logged = overviewSectionsMissing(resolve).map((x) => x.manual).sort();
      assert.deepEqual(logged, c.whole.map((r) => r.split("/").pop()).sort(), "the dispatch logs each manual read whole");
    });
  });
}

test("a store whose edits are inside the sections, a nested heading included, keeps the saving: the sections carry them", async () => {
  const files = { [WRITER_MANUAL]: inside(SHIP(WRITER_MANUAL), RECORD_LINK_HEADING, rule("ZQINW")),
    [BASE_MANUAL]: inside(SHIP(BASE_MANUAL), LANGUAGE_HEADING, `${rule("ZQINB")}\n\n#### An invented nested rule\n\n${rule("ZQNESTB")}`) };
  await withStore(files, async () => {
    for (const m of [opening(dispatchCtx()), followup(dispatchCtx())]) {
      for (const r of ["ZQINW", "ZQINB", "ZQNESTB"]) assert.ok(m.includes(r), `${r} reaches the overview in its section`);
      assert.ok(!m.includes(WRITER_MANUAL) && !m.includes(BASE_MANUAL), "neither manual is read whole");
    }
    assert.deepEqual(overviewSectionsMissing(resolve), []);
  });
});

test("a store that holds neither manual keeps the saving: both resolve to the shipped files", async () => {
  await withStore({ "skills/clearance-search/risk-framework-invented-a.md": `# Invented company A's framework\n\n${rule("ZQFWA")}\n` }, async () => {
    const m = opening(dispatchCtx());
    assert.ok(!readsOf(m).includes(WRITER_MANUAL) && !readsOf(m).includes(BASE_MANUAL));
    assert.ok(m.includes(RECORD_LINK_HEADING) && m.includes(LANGUAGE_HEADING));
    assert.deepEqual(overviewSectionsMissing(resolve), []);
  });
});

test("an unreadable store copy is named for the engine to read, as before, never replaced by the shipped section, and logged as unreadable", { skip: process.platform === "win32" || process.getuid?.() === 0 ? "file modes do not bar this reader" : false }, async () => {
  await withStore({ [BASE_MANUAL]: above(SHIP(BASE_MANUAL), LANGUAGE_HEADING, rule("ZQUNRB")) }, async (root) => {
    assert.throws(() => readFileSync(join(root, BASE_MANUAL)), "the copy really cannot be read");
    const ctx = dispatchCtx();
    const m = opening(ctx);
    assert.ok(readsOf(m).includes(BASE_MANUAL), "the manual is named whole");
    assert.ok(!m.includes(LANGUAGE_HEADING), "the shipped section is not handed in its place");
    const s = sent(m);
    assert.deepEqual(s.missing, [BASE_MANUAL], "the inliner records it as not inlined");
    assert.ok(s.text.includes(`${BASE_MANUAL}.`), "and its read line stays for the engine");
    assert.ok(heldTo(followup(ctx)).includes(BASE_MANUAL), "the follow-up is held to it too");
    assert.deepEqual(overviewSectionsMissing(resolve), [{ section: "Language discipline", manual: "ruled-text.md", instead: "the whole manual", reason: "cannot be read" }]);
  }, { unreadable: [BASE_MANUAL] });
});

test("unreadable is told apart from absent: a readable copy without the section is sent whole, its own text, and logged as having no such section", async () => {
  await withStore({ [BASE_MANUAL]: `# An invented reasoning manual\n\n## Its rules\n\n${rule("ZQABSB")}\n` }, async () => {
    const s = sent(opening(dispatchCtx()));
    assert.ok(s.text.includes("ZQABSB") && !s.text.includes(LANGUAGE_HEADING), "the store's own text, and not the shipped section");
    assert.deepEqual(s.missing, []);
    assert.deepEqual(overviewSectionsMissing(resolve).map((x) => x.reason), ["no such section"]);
  });
});

test("an instructions folder that does not exist leaves both manuals named for the engine, as before, and logs both as unreadable", async () => {
  await withStore({}, async () => {
    const m = opening(dispatchCtx());
    assert.ok(readsOf(m).includes(WRITER_MANUAL) && readsOf(m).includes(BASE_MANUAL));
    assert.ok(!m.includes(RECORD_LINK_HEADING) && !m.includes(LANGUAGE_HEADING), "no shipped section stands in for a store nobody can read");
    assert.deepEqual(overviewSectionsMissing(resolve).map((x) => x.reason), ["cannot be read", "cannot be read"]);
  }, { folder: join(tmpdir(), "own-manual-no-such-store-for-this-test") });
});

test("two installations in one process, and two companies in one store: each overview carries only its own rules", async () => {
  const one = { [BASE_MANUAL]: above(SHIP(BASE_MANUAL), LANGUAGE_HEADING, rule("ZQONEB")) };
  const two = { [BASE_MANUAL]: above(SHIP(BASE_MANUAL), LANGUAGE_HEADING, rule("ZQTWOB")) };
  const first = await withStore(one, async () => sent(opening(dispatchCtx())).text);
  const second = await withStore(two, async () => sent(opening(dispatchCtx())).text);
  assert.ok(first.includes("ZQONEB") && !first.includes("ZQTWOB"));
  assert.ok(second.includes("ZQTWOB") && !second.includes("ZQONEB"));
  const frameworks = { "skills/clearance-search/risk-framework-invented-a.md": `# Invented company A's framework\n\n${rule("ZQFWA")}\n`,
    "skills/clearance-search/risk-framework-invented-b.md": `# Invented company B's framework\n\n${rule("ZQFWB")}\n` };
  await withStore(frameworks, async () => {
    const a = sent(opening(dispatchCtx({ frameworkPath: "skills/clearance-search/risk-framework-invented-a.md" }))).text;
    const b = sent(opening(dispatchCtx({ frameworkPath: "skills/clearance-search/risk-framework-invented-b.md" }))).text;
    assert.ok(a.includes("ZQFWA") && !a.includes("ZQFWB"), "company A's overview has A's framework only");
    assert.ok(b.includes("ZQFWB") && !b.includes("ZQFWA"), "company B's overview has B's framework only");
  });
});

for (const engine of ["claude", "codex"]) {
  test(`end to end on the ${engine} mock: a store's own rules outside both sections reach the overview, and the run logs why`, async () => {
    chmodSync(join(HERE, "mock-claude.mjs"), 0o755); chmodSync(join(HERE, "mock-codex.mjs"), 0o755);
    const files = { [WRITER_MANUAL]: above(SHIP(WRITER_MANUAL), RECORD_LINK_HEADING, rule("ZQOUTW")), [BASE_MANUAL]: above(SHIP(BASE_MANUAL), LANGUAGE_HEADING, rule("ZQOUTB")) };
    await withStore(files, async () => {
      const root = temp("own-manual-pipeline-");
      const callLog = join(root, "calls.jsonl");
      const ENG = engine === "claude" ? { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: join(HERE, "mock-claude.mjs") }
        : { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" };
      pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
      for (const [k, v] of Object.entries({ CORSEARCH_SESSION_KEY: "test-offline", CLEAROTRON_PLAN_DISPATCH: "off", CLEAROTRON_BAND_TRUTH_GATE: "0",
        CLEAROTRON_REGISTER_GAP_CLAMP: "0", CLEAROTRON_SATPROBE_CODESIDE: "0", ...ENG, CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
        CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_VERDICT: "CONDITIONAL", MOCK_SKEPTIC: "no flags surfaced",
        MOCK_CLAUDE_CALL_LOG: callLog, MOCK_CODEX_CALL_LOG: callLog })) pinEnv(process.env, k, v);
      const { pipeline } = await import(`../pipeline.mjs?engine=${engine}`);
      // No record is fetched from a register: the delivery's record closure is handed an offline fetcher.
      const res = await pipeline({ id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
        ref: "TMP8441", markName: "QUORVELLE", classes: [9, 41], provider: "corsearch" }, { recordFetcher: OFFLINE_RECORDS });
      assert.equal(res.ok, true, JSON.stringify(res));
      const wires = readFileSync(callLog, "utf8").trim().split("\n").map((l) => JSON.parse(l).wire ?? "").filter((w) => w.includes("record_report_overview"));
      assert.ok(wires.length >= 1, "the overview was dispatched");
      for (const w of wires) for (const r of ["ZQOUTW", "ZQOUTB"]) assert.ok(w.includes(r), `${r} reached the overview as sent`);
      const logged = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "overview-section-missing");
      assert.deepEqual([...new Set(logged.map((e) => `${e.manual} ${e.instead} ${e.reason}`))].sort(),
        ["ruled-text.md the whole manual differs outside the section", "synthesis-rules.md the whole manual differs outside the section"]);
    });
  });
}

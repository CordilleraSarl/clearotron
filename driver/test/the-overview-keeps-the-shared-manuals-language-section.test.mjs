// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// The overview reads neither rating manual whole, and nothing else it reads states two rules of the shared manual's language
// section: no volume figure from web research, and the internal note that asks the staff lawyer to check the firm's own
// history. So it is handed that section whole, in its opening message and in a follow-up, from the copy the engine resolves.
// A copy that is an installation's own outside the section, or holds no such section, is read whole instead: its own text,
// never the shipped section, and the dispatch logs why. Every order, company and manual text here is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BASE_MANUAL, LANGUAGE_HEADING, RECORD_LINK_HEADING, WRITER_MANUAL, languageExcerptFor, languageExcerptOf,
  overviewSectionsMissing } from "../overview-sections.mjs";
import { STAGES, composeFollowup } from "../stages.mjs";
import { inlineManuals } from "../manuals-inline.mjs";
import { config } from "../driver.config.mjs";
import { followupCtxFor, messageCtxFor } from "../stage-dispatch.mjs";
import { paths } from "../run-record.mjs";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { RULED_TEXT_SENTENCES } from "./ruled-sentences-ruled-text.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHIPPED = readFileSync(join(DRIVER, BASE_MANUAL), "utf8");
const SECTION = languageExcerptOf(SHIPPED);
const REPAIR = "An invented repair: correct the one named fault in the checks and nothing else.";
const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const temp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); TEMP.push(d); return d; };
const count = (m, s) => m.split(s).length - 1;

function dispatchCtx() {
  const runDir = temp("overview-language-");
  mkdirSync(join(runDir, "_driver"), { recursive: true });
  return { paths: paths(runDir), job: { mark: "QUORVELLE", marks: [{ mark: "QUORVELLE", classes: ["9"] }], classes: ["9"] }, profile: null,
    run: { slug: "s", codename: "c" }, customerUnknown: false, intakeAsks: [], displayVerdict: { tier: "Medium" }, registerOnly: false, searchPolicy: null };
}
const opening = (ctx) => STAGES["report-overview"].message(messageCtxFor("report-overview", ctx));
const followup = (ctx) => composeFollowup("report-overview", followupCtxFor("report-overview", ctx), { followup: REPAIR });

// An invented company's instructions folder holding its own copy of the shared manual.
async function withCompanyCopy(text, fn) {
  const { config } = await import("../driver.config.mjs");
  const root = temp("overview-language-overlay-");
  mkdirSync(join(root, "skills", "clearance-search"), { recursive: true });
  mkdirSync(join(root, "skills", "clearance-decision"), { recursive: true });
  const own = join(root, "skills", "clearance-decision", "ruled-text.md");
  writeFileSync(own, text);
  const before = process.env.CLEAROTRON_INSTRUCTIONS_DIR;
  process.env.CLEAROTRON_INSTRUCTIONS_DIR = join(root, "skills");
  try {
    assert.equal(config.resolveSkillPath(BASE_MANUAL), own, "the inliner's resolver reads the company's copy");
    return await fn(own);
  } finally {
    if (before === undefined) delete process.env.CLEAROTRON_INSTRUCTIONS_DIR; else process.env.CLEAROTRON_INSTRUCTIONS_DIR = before;
  }
}

test("the excerpt is the shared manual's language section, whole and alone, and it holds the two rules no other input states", () => {
  assert.ok(SECTION, "the shared manual holds the section");
  const start = SHIPPED.indexOf(LANGUAGE_HEADING);
  const next = SHIPPED.slice(start + LANGUAGE_HEADING.length).search(/\n#{1,3} /);
  // The section may close the file, as it does in the ruled text: then it runs to the end.
  const body = SHIPPED.slice(start, next < 0 ? SHIPPED.length : start + LANGUAGE_HEADING.length + next).replace(/\s+$/, "");
  assert.equal(SECTION, `=== MANUAL EXCERPT: ruled-text.md, the section "Language discipline" ===\n${body}\n=== END MANUAL EXCERPT ===`);
  assert.ok(!/skills\/[A-Za-z0-9._/-]+\.md/.test(SECTION), "the frame names no path an engine would turn into a pointer at the whole manual");
  assert.ok(SECTION.includes(RULED_TEXT_SENTENCES.noQuantitativeClaimsFromWebResearch) && SECTION.includes(RULED_TEXT_SENTENCES.staffLawyerFirmHistoryNote),
    "the web-figure rule and the staff-lawyer note, as released");
  assert.ok(!SECTION.includes("Common-law strength"), "and nothing of the section after it");
});

test("the opening message carries both sections once, the language section after the record-link one, and names neither manual", () => {
  const m = opening(dispatchCtx());
  assert.equal(count(m, LANGUAGE_HEADING), 1, "the language section is in the message once");
  assert.equal(count(m, RECORD_LINK_HEADING), 1, "the record-link section is in the message once");
  assert.ok(m.includes(SECTION), "the shipped section, whole");
  assert.ok(m.indexOf(RECORD_LINK_HEADING) < m.indexOf(LANGUAGE_HEADING));
  const reads = m.split("\n").find((l) => l.startsWith("First, read and follow exactly: ")) ?? "";
  assert.ok(reads && !reads.includes(WRITER_MANUAL) && !reads.includes(BASE_MANUAL), "the read sentence names neither rating manual");
  assert.deepEqual(overviewSectionsMissing(), [], "nothing for the dispatch to log");
});

test("a follow-up of the overview carries both sections once and names neither manual", () => {
  const m = followup(dispatchCtx());
  assert.equal(count(m, LANGUAGE_HEADING), 1);
  assert.equal(count(m, RECORD_LINK_HEADING), 1);
  assert.ok(m.includes(SECTION));
  assert.ok(!m.includes(BASE_MANUAL) && !m.includes(WRITER_MANUAL), "the follow-up names neither rating manual");
});

test("a company's copy that differs only inside the section gives the overview that copy's section, opening and follow-up", async () => {
  await withCompanyCopy(SHIPPED.replace(`${LANGUAGE_HEADING}\n`, `${LANGUAGE_HEADING}\n\n- This company states its own invented rule on figures.\n`), async (own) => {
    const theirs = languageExcerptOf(readFileSync(own, "utf8"));
    for (const m of [opening(dispatchCtx()), followup(dispatchCtx())]) {
      assert.ok(m.includes(theirs) && m.includes("its own invented rule on figures"), "the company's section reaches the overview");
      assert.ok(!m.includes(SECTION) && !m.includes(BASE_MANUAL), "that section, not the shipped one, and not the whole manual");
    }
  });
});

test("a company's copy that is its own outside the section is read whole, as before the sections, and never the shipped section", async () => {
  await withCompanyCopy(`# An invented company's shared manual\n\n## Its rules\n\nOther text.\n\n${LANGUAGE_HEADING}\n\n- This company states its own invented rule on figures.\n\n### A later section\n\nNot this.\n`, async (own) => {
    for (const m of [opening(dispatchCtx()), followup(dispatchCtx())]) {
      assert.ok(m.includes(BASE_MANUAL), "the manual is named whole, so the engine reads the company's copy");
      assert.ok(!m.includes(SECTION) && !m.includes("=== MANUAL EXCERPT: ruled-text.md"), "no section stands in for it");
    }
    const sent = inlineManuals(opening(dispatchCtx()), { resolve: (r) => config.resolveSkillPath(r) }).text;
    assert.ok(sent.includes("Other text.") && sent.includes("Not this.") && sent.includes("its own invented rule"), "the company's whole copy is what is sent");
    assert.equal(config.resolveSkillPath(BASE_MANUAL), own);
  });
});

test("a company's copy without the section is read whole, its own text and never the shipped section, and the log says why", async () => {
  await withCompanyCopy("# An invented company's shared manual\n\n## Its rules\n\nThis company left the language section out.\n", async () => {
    for (const m of [opening(dispatchCtx()), followup(dispatchCtx())]) {
      assert.ok(!m.includes(LANGUAGE_HEADING), "no shipped section in its place");
      assert.ok(m.includes(BASE_MANUAL), "the company's copy is named whole");
      assert.equal(count(m, RECORD_LINK_HEADING), 1, "the record-link section is still handed");
    }
    const resolve = (r) => config.resolveSkillPath(r);
    assert.ok(inlineManuals(opening(dispatchCtx()), { resolve }).text.includes("left the language section out"), "the company's own text is sent");
    assert.deepEqual(overviewSectionsMissing(resolve), [{ section: "Language discipline", manual: "ruled-text.md", instead: "the whole manual", reason: "no such section" }]);
  });
  assert.equal(languageExcerptFor(() => join(tmpdir(), "no-such-folder-for-this-test", "manual.md")), null, "a manual that cannot be read gives no section");
});

test("each manual the overview reads whole is named for the log with why: unreadable, or no such section", () => {
  const unreadable = () => join(tmpdir(), "no-such-folder-for-this-test", "manual.md");
  assert.deepEqual(overviewSectionsMissing(unreadable), [
    { section: RECORD_LINK_HEADING.replace(/^#+ /, ""), manual: "synthesis-rules.md", instead: "the whole manual", reason: "cannot be read" },
    { section: "Language discipline", manual: "ruled-text.md", instead: "the whole manual", reason: "cannot be read" }]);
  const m = STAGES["report-overview"].message({ ...messageCtxFor("report-overview", dispatchCtx()), recordLinkExcerpt: null, languageExcerpt: null });
  const reads = m.split("\n").find((l) => l.startsWith("First, read and follow exactly: ")) ?? "";
  assert.ok(reads.startsWith(`First, read and follow exactly: ${WRITER_MANUAL}, ${BASE_MANUAL}, `), "both read whole come first, where they stood before the sections");
});

test("no other stage is handed the language section", () => {
  const ctx = dispatchCtx();
  for (const name of Object.keys(STAGES).filter((n) => n !== "report-overview")) {
    assert.equal(messageCtxFor(name, ctx)?.languageExcerpt, undefined, `${name} is handed the section`);
    assert.equal(followupCtxFor(name, ctx), ctx, `${name}'s follow-up context changed`);
  }
});

test("end to end on the mock engine: a company copy without the section sends the overview that copy, never the shipped section, and the run logs why", async () => {
  const HERE = dirname(fileURLToPath(import.meta.url));
  chmodSync(join(HERE, "mock-claude.mjs"), 0o755);
  await withCompanyCopy("# An invented company's shared manual\n\n## Its rules\n\nThis company left the language section out.\n", async () => {
    const root = temp("overview-language-run-");
    const callLog = join(root, "calls.jsonl");
    pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
    for (const [k, v] of Object.entries({ CORSEARCH_SESSION_KEY: "test-offline", CLEAROTRON_PLAN_DISPATCH: "off", CLEAROTRON_BAND_TRUTH_GATE: "0",
      CLEAROTRON_REGISTER_GAP_CLAMP: "0", CLEAROTRON_SATPROBE_CODESIDE: "0", CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: join(HERE, "mock-claude.mjs"),
      CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"), CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0",
      MOCK_VERDICT: "CONDITIONAL", MOCK_SKEPTIC: "no flags surfaced", MOCK_CLAUDE_CALL_LOG: callLog })) pinEnv(process.env, k, v);
    const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
    // No record is fetched from a register: the delivery's record closure is handed an offline fetcher.
    const res = await pipeline({ id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
      ref: "TMP8441", markName: "QUORVELLE", classes: [9, 41], provider: "corsearch" }, { recordFetcher: async () => ({ ok: false, cause: "offline test: no register is asked" }) });
    assert.equal(res.ok, true, JSON.stringify(res));
    const wires = readFileSync(callLog, "utf8").trim().split("\n").map((l) => JSON.parse(l).wire ?? "").filter((w) => w.includes("record_report_overview"));
    assert.ok(wires.length >= 1, "the overview was dispatched");
    for (const w of wires) {
      assert.ok(!w.includes(LANGUAGE_HEADING) && w.includes("This company left the language section out."),
        "the overview got the company's copy, and no shipped section in its place");
      assert.equal(count(w, RECORD_LINK_HEADING), 1, "and still the record-link section");
    }
    const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const logged = events.filter((e) => e.event === "overview-section-missing");
    assert.ok(logged.length >= 1 && logged.every((e) => e.section === "Language discipline" && e.instead === "the whole manual" && e.reason === "no such section" && e.stage === "report-overview"),
      JSON.stringify(logged));
  });
});

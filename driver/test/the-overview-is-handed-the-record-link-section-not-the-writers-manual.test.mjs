// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// The overview never rates and never writes the narrative, so it reads neither rating manual whole. The one section of the
// writer's manual that governs what it writes, the record-link section, reaches it as an excerpt; without that section's
// heading, or without a readable manual, it reads the whole manual. Every order here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RECORD_LINK_HEADING, WRITER_MANUAL, recordLinkExcerptFor, recordLinkExcerptOf } from "../overview-sections.mjs";
import { STAGES, resolveSkillReads } from "../stages.mjs";
import { messageCtxFor } from "../stage-dispatch.mjs";
import { paths } from "../run-record.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANUAL = readFileSync(join(DRIVER, WRITER_MANUAL), "utf8");
const BASE = "skills/clearance-search/firm-wide-reasoning.md";
const readSentence = (m) => m.split("\n").find((l) => l.startsWith("First, read and follow exactly: ")) ?? "";

const overviewMessage = (runDir, extra = {}) => STAGES["report-overview"].message({ paths: paths(runDir), profile: null,
  job: { mark: "VELMORA", marks: [{ mark: "VELMORA", classes: ["9"] }], classes: ["9"] }, customerUnknown: false, intakeAsks: [],
  displayVerdict: { tier: "Medium" }, registerOnly: false, searchPolicy: null, orderedTitles: ["VELMORA"], ...extra });

test("the excerpt is the writer manual's record-link section, whole and unchanged, framed as an excerpt", () => {
  const ex = recordLinkExcerptOf(MANUAL);
  assert.ok(ex, "the writer's manual holds the record-link section");
  const start = MANUAL.indexOf(RECORD_LINK_HEADING);
  const next = MANUAL.slice(start + RECORD_LINK_HEADING.length).search(/\n#{1,3} /);
  const section = (next < 0 ? MANUAL.slice(start) : MANUAL.slice(start, start + RECORD_LINK_HEADING.length + next)).replace(/\s+$/, "");
  assert.equal(ex, `=== MANUAL EXCERPT: synthesis-rules.md, the section "${RECORD_LINK_HEADING.replace(/^#+ /, "")}" ===\n${section}\n=== END MANUAL EXCERPT ===`);
  assert.ok(!/skills\/[A-Za-z0-9._/-]+\.md/.test(ex), "the frame names no path an engine would turn into a pointer at the whole manual");
  assert.ok(!ex.includes("## Synthesis output") && !ex.includes("### Prose"), "the excerpt carries that section and no other");
});

test("the section runs to the next heading, wherever it sits in the manual", () => {
  const text = `# An invented manual\n\n${RECORD_LINK_HEADING}\n\nOne record, one link.\n\n### A later section\n\nNot this.\n`;
  const ex = recordLinkExcerptOf(text, "skills/x.md");
  assert.ok(ex.includes("One record, one link.") && !ex.includes("Not this.") && !ex.includes("A later section"));
});

test("a manual without the heading gives no excerpt, and one that cannot be read gives none", () => {
  assert.equal(recordLinkExcerptOf("# A manual\n\n## Another section\n\ntext\n"), null);
  assert.equal(recordLinkExcerptOf(""), null);
  assert.equal(recordLinkExcerptFor(() => join(tmpdir(), "no-such-folder-for-this-test", "manual.md")), null);
  assert.equal(recordLinkExcerptFor((ref) => join(DRIVER, ref)), recordLinkExcerptOf(MANUAL));
});

test("with the excerpt, the overview reads neither rating manual and carries the section once", () => {
  const runDir = mkdtempSync(join(tmpdir(), "overview-excerpt-"));
  try {
    const m = overviewMessage(runDir, { recordLinkExcerpt: recordLinkExcerptOf(MANUAL) });
    const reads = readSentence(m);
    assert.ok(reads && !reads.includes(WRITER_MANUAL) && !reads.includes(BASE), "the read sentence names neither rating manual");
    assert.equal(m.split(RECORD_LINK_HEADING).length - 1, 1, "the record-link section is in the message once");
    assert.ok(m.indexOf(reads) < m.indexOf(RECORD_LINK_HEADING), "the excerpt follows the manuals, as the correction's does");
    for (const ref of resolveSkillReads("report-overview", { profile: null, job: {} })) assert.ok(reads.includes(ref), `${ref} is still read`);
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("a message composed with no excerpt handed to it carries the section from the manual this engine ships", () => {
  const runDir = mkdtempSync(join(tmpdir(), "overview-excerpt-"));
  try {
    const m = overviewMessage(runDir);
    assert.ok(m.includes(recordLinkExcerptOf(MANUAL)), "the shipped manual's section is in the message");
    assert.ok(!readSentence(m).includes(WRITER_MANUAL), "and the whole manual is not named");
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("where the dispatch finds no section, the overview reads the whole writer's manual, so the section is never dropped", () => {
  const runDir = mkdtempSync(join(tmpdir(), "overview-excerpt-"));
  try {
    const m = overviewMessage(runDir, { recordLinkExcerpt: null });
    assert.ok(readSentence(m).includes(WRITER_MANUAL), "the whole manual is named");
    assert.ok(!readSentence(m).includes(BASE), "the base reasoning manual is still not");
    assert.ok(!m.includes(RECORD_LINK_HEADING), "and no record-link excerpt is framed");
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

test("a company's copy of the writer's manual that differs only inside the section gives the overview that copy's section, read as the inliner reads it", async () => {
  const { config } = await import("../driver.config.mjs");
  const root = mkdtempSync(join(tmpdir(), "overview-overlay-"));
  const runDir = mkdtempSync(join(tmpdir(), "overview-excerpt-"));
  const before = process.env.CLEAROTRON_INSTRUCTIONS_DIR;
  try {
    mkdirSync(join(root, "skills", "clearance-search"), { recursive: true });
    mkdirSync(join(runDir, "_driver"), { recursive: true });
    const own = join(root, "skills", "clearance-search", "synthesis-rules.md");
    writeFileSync(own, MANUAL.replace(`${RECORD_LINK_HEADING}\n`, `${RECORD_LINK_HEADING}\n\nThis company links every record through its own invented register viewer.\n`));
    process.env.CLEAROTRON_INSTRUCTIONS_DIR = join(root, "skills");
    assert.equal(config.resolveSkillPath(WRITER_MANUAL), own, "the inliner's resolver reads the company's copy");
    const ctx = { paths: paths(runDir), job: { mark: "VELMORA", classes: ["9"] }, profile: null, run: { slug: "s", codename: "c" } };
    const ex = messageCtxFor("report-overview", ctx).recordLinkExcerpt;
    assert.equal(ex, recordLinkExcerptOf(readFileSync(own, "utf8")), "the overview gets the company's section");
    assert.ok(ex.includes("its own invented register viewer") && !ex.includes(MANUAL.split("\n")[0]), "that section, and only it");
    assert.notEqual(ex, recordLinkExcerptOf(MANUAL), "not the shipped manual's");
    // The company's copy without the section: the dispatch finds none, and the overview reads the whole manual, the company's.
    writeFileSync(own, "# An invented company's writer manual\n\n## Its rules\n\nOther text.\n");
    assert.equal(messageCtxFor("report-overview", ctx).recordLinkExcerpt, null);
    assert.ok(readSentence(overviewMessage(runDir, { recordLinkExcerpt: null })).includes(WRITER_MANUAL));
  } finally {
    if (before === undefined) delete process.env.CLEAROTRON_INSTRUCTIONS_DIR; else process.env.CLEAROTRON_INSTRUCTIONS_DIR = before;
    rmSync(root, { recursive: true, force: true }); rmSync(runDir, { recursive: true, force: true });
  }
});

test("the dispatch hands the overview the excerpt, and no other stage", () => {
  const runDir = mkdtempSync(join(tmpdir(), "overview-excerpt-"));
  try {
    mkdirSync(join(runDir, "_driver"), { recursive: true });
    const ctx = { paths: paths(runDir), job: { mark: "VELMORA", classes: ["9"] }, profile: null, run: { slug: "s", codename: "c" } };
    assert.equal(messageCtxFor("report-overview", ctx).recordLinkExcerpt, recordLinkExcerptOf(MANUAL));
    for (const name of ["report-card", "synthesis", "narrative-refutation"])
      assert.equal(messageCtxFor(name, ctx).recordLinkExcerpt, undefined, `${name} is not handed the excerpt`);
  } finally { rmSync(runDir, { recursive: true, force: true }); }
});

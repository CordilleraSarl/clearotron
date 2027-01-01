// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A follow-up of the overview, the delivery check's repair or a carried draft, is a fresh session composed without the
// opening message, and it rewrites the checks, which may link a record. So it is handed the writer's record-link section
// as the opening message is, and with no section found it is held to the whole writer's manual. It is held to neither
// rating manual otherwise, and no other stage's follow-up changes. Every order here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RECORD_LINK_HEADING, WRITER_MANUAL, recordLinkExcerptOf } from "../overview-sections.mjs";
import { STAGES, composeFollowup } from "../stages.mjs";
import { followupCtxFor } from "../stage-dispatch.mjs";
import { paths } from "../run-record.mjs";

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECTION = recordLinkExcerptOf(readFileSync(join(DRIVER, WRITER_MANUAL), "utf8"));
const BASE = "skills/clearance-decision/ruled-text.md";
const REPAIR = "An invented repair: correct the one named fault in the checks and nothing else.";
const heldTo = (m) => m.split("\n").find((l) => l.startsWith("METHODOLOGY (reference")) ?? "";

function withRun(fn) {
  const runDir = mkdtempSync(join(tmpdir(), "overview-followup-"));
  try {
    mkdirSync(join(runDir, "_driver"), { recursive: true });
    return fn({ paths: paths(runDir), job: { mark: "QUORVELLE", classes: ["9"] }, profile: null, run: { slug: "s", codename: "c" } });
  } finally { rmSync(runDir, { recursive: true, force: true }); }
}
const followupOf = (name, ctx) => composeFollowup(name, followupCtxFor(name, ctx), { followup: REPAIR });

test("a follow-up of the overview carries the record-link section once and is held to neither rating manual", () => withRun((ctx) => {
  const m = followupOf("report-overview", ctx);
  assert.equal(m.split(RECORD_LINK_HEADING).length - 1, 1, "the section is in the follow-up once");
  assert.ok(m.includes(SECTION), "and it is the writer manual's section, whole");
  assert.ok(heldTo(m) && !heldTo(m).includes(WRITER_MANUAL) && !heldTo(m).includes(BASE), "the follow-up names neither rating manual");
  assert.ok(m.indexOf(heldTo(m)) < m.indexOf(REPAIR) && m.indexOf(REPAIR) < m.indexOf(RECORD_LINK_HEADING),
    "the manuals it is held to, then the repair, then the section, as the stage's standing rules follow it");
}));

test("with no section found, a follow-up of the overview is held to the whole writer's manual, so the duty is never dropped", () => withRun((ctx) => {
  const m = composeFollowup("report-overview", { ...followupCtxFor("report-overview", ctx), recordLinkExcerpt: null }, { followup: REPAIR });
  assert.ok(heldTo(m).includes(WRITER_MANUAL), "the whole manual is named");
  assert.ok(!heldTo(m).includes(BASE), "the base reasoning manual is still not");
  assert.ok(!m.includes(RECORD_LINK_HEADING), "and no record-link excerpt is framed");
}));

test("a follow-up composed with no section handed to it carries the section from the manual this engine ships", () => withRun((ctx) => {
  const m = composeFollowup("report-overview", ctx, { followup: REPAIR });
  assert.ok(m.includes(SECTION) && !heldTo(m).includes(WRITER_MANUAL));
}));

test("a company's copy of the writer's manual that differs only inside the section gives a follow-up of the overview that copy's section", async () => {
  const { config } = await import("../driver.config.mjs");
  const root = mkdtempSync(join(tmpdir(), "overview-followup-overlay-"));
  const before = process.env.CLEAROTRON_INSTRUCTIONS_DIR;
  try {
    mkdirSync(join(root, "skills", "clearance-search"), { recursive: true });
    const own = join(root, "skills", "clearance-search", "synthesis-rules.md");
    const shipped = readFileSync(new URL("../skills/clearance-search/synthesis-rules.md", import.meta.url), "utf8");
    writeFileSync(own, shipped.replace(`${RECORD_LINK_HEADING}\n`, `${RECORD_LINK_HEADING}\n\nThis company links every record through its own invented viewer.\n`));
    process.env.CLEAROTRON_INSTRUCTIONS_DIR = join(root, "skills");
    assert.equal(config.resolveSkillPath(WRITER_MANUAL), own, "the inliner's resolver reads the company's copy");
    withRun((ctx) => {
      const m = followupOf("report-overview", ctx);
      assert.ok(m.includes(recordLinkExcerptOf(readFileSync(own, "utf8"))), "the follow-up gets the company's section");
      assert.ok(!heldTo(m).includes(WRITER_MANUAL) && !m.includes(SECTION), "that section, not the whole manual and not the shipped section");
      writeFileSync(own, "# An invented company's writer manual\n\n## Its rules\n\nOther text.\n");
      assert.ok(heldTo(followupOf("report-overview", ctx)).includes(WRITER_MANUAL), "without it, the company's whole manual is named");
    });
  } finally {
    if (before === undefined) delete process.env.CLEAROTRON_INSTRUCTIONS_DIR; else process.env.CLEAROTRON_INSTRUCTIONS_DIR = before;
    rmSync(root, { recursive: true, force: true });
  }
});

test("no other stage's follow-up is handed the section or a different context", () => withRun((ctx) => {
  for (const name of Object.keys(STAGES).filter((n) => n !== "report-overview")) {
    assert.equal(followupCtxFor(name, ctx), ctx, `${name}'s follow-up context changed`);
    let m;
    try { m = followupOf(name, ctx); } catch { continue; }   // a stage whose follow-up needs a context this invented run lacks
    assert.ok(!m.includes(RECORD_LINK_HEADING), `${name}'s follow-up carries the section`);
  }
  // The writer reads its manuals whole: it has no excerpt hook at all.
  assert.equal(STAGES.synthesis.followupExcerpt, undefined, "the writer is handed a manual excerpt");
}));

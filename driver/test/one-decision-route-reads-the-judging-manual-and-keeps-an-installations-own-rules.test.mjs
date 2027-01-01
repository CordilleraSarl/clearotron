// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// One decision per concern holds the judging, and every step reads its manuals whole. An installation's own copy of
// placement's, the writer's, the review's or the shared reasoning manual (CLEAROTRON_INSTRUCTIONS_DIR) reaches the decision
// step (installation-copies.mjs), as do its framework, its worked examples and its own judging manual: inlined into the
// decision's opening message as the gateway inlines manuals for both engines, and through the path rewrite both engine
// adapters share. Every rule, mark and name here is invented.
import { SYNTHESIS_SENTENCES } from "./ruled-sentences-synthesis-rules.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { INSTALLATION_COPY_MANUALS, installationCopiesFor } from "../installation-copies.mjs";
import { concernDecisionSkillReads } from "../stages.mjs";
import { inlineManuals } from "../manuals-inline.mjs";
import { absolutizeSkillRefs } from "../engine/common.mjs";
import { config } from "../driver.config.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DRIVER = join(HERE, "..");
const SHIP = (rel) => readFileSync(join(DRIVER, rel), "utf8");
const WRITER_RULES = "skills/clearance-search/synthesis-rules.md";
const PLACEMENT_MANUAL = "skills/placement-inquiry/SKILL.md";
const DECISION_MANUAL = "skills/clearance-decision/SKILL.md";
const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });
const temp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); TEMP.push(d); return d; };
const rule = (m) => `Invented store rule ${m}: when this applies, say so in one plain sentence.`;
const inside = (text, heading, add) => { assert.ok(text.includes(`${heading}\n`), heading); return text.replace(`${heading}\n`, `${heading}\n\n${add}\n`); };
const resolve = (ref) => config.resolveSkillPath(ref);
const readSentence = (refs) => `First, read and follow exactly: ${refs.join(", ")}.\n\nDecide each concern in the record.`;
// What each engine is sent: the manuals inlined by the gateway, then the skill paths rewritten by the adapter's shared step.
const sentToEngine = (refs) => absolutizeSkillRefs(inlineManuals(readSentence(refs), { resolve }).text, config.skillsDir, resolve);

/** An invented installation's instructions folder: `files` maps a manual to its text; the rest resolve to the shipped files. */
async function withStore(files, fn) {
  const root = temp("installation-copies-store-");
  for (const [rel, text] of Object.entries(files)) { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); }
  const before = process.env.CLEAROTRON_INSTRUCTIONS_DIR;
  process.env.CLEAROTRON_INSTRUCTIONS_DIR = join(root, "skills");
  try { return await fn(root); }
  finally { if (before === undefined) delete process.env.CLEAROTRON_INSTRUCTIONS_DIR; else process.env.CLEAROTRON_INSTRUCTIONS_DIR = before; }
}

test("the shipped manuals are no installation's copies, and the decision reads its three files whole", () => {
  assert.deepEqual(installationCopiesFor(), { overrides: [], generated: [] });
  const reads = concernDecisionSkillReads({ profile: null, installationCopies: [] });
  for (const r of ["skills/clearance-decision/SKILL.md", "skills/clearance-decision/weighing.md", "skills/clearance-decision/ruled-text.md"]) assert.ok(reads.includes(r), r);
  for (const r of INSTALLATION_COPY_MANUALS) assert.ok(!reads.includes(r), r);
});

test("an installation's own copy of the writer's manual and of placement's reaches the decision step, on both engines", async () => {
  await withStore({
    [WRITER_RULES]: inside(SHIP(WRITER_RULES), SYNTHESIS_SENTENCES.writingFromTheDecisions, rule("ZJWRITER")),
    [PLACEMENT_MANUAL]: `# An invented store's placement rules\n\n${rule("ZJPLACE")}\n`,
  }, () => {
    const { overrides, generated } = installationCopiesFor(resolve);
    assert.deepEqual(overrides.sort(), [WRITER_RULES, PLACEMENT_MANUAL].sort());
    assert.deepEqual(generated, []);
    const reads = concernDecisionSkillReads({ profile: null, installationCopies: overrides });
    for (const r of overrides) assert.ok(reads.includes(r), r);
    const sent = sentToEngine(reads);
    assert.ok(sent.includes(rule("ZJWRITER")) && sent.includes(rule("ZJPLACE")), "the installation's rules reach the decision");
    assert.ok(sent.includes("# Judging: one decision per concern"));
  });
});

test("an installation's framework, worked examples and own judging manual reach the decision step on both engines", async () => {
  const framework = "skills/clearance-search/risk-framework-invented-store.md";
  const examples = "skills/clearance-search/worked-examples-invented-store.md";
  await withStore({
    [framework]: `# An invented store's framework\n\n${rule("ZJFRAME")}\n`,
    [examples]: `# An invented store's worked examples\n\n${rule("ZJEXAMPLE")}\n`,
    [DECISION_MANUAL]: inside(SHIP(DECISION_MANUAL), "## The decision, per concern", rule("ZJDECIDE")),
  }, () => {
    const reads = concernDecisionSkillReads({ profile: { frameworkPath: framework, workedExamplesPath: examples }, installationCopies: [] });
    assert.ok(reads.includes(framework) && reads.includes(examples));
    const sent = sentToEngine(reads);
    for (const m of ["ZJFRAME", "ZJEXAMPLE", "ZJDECIDE"]) assert.ok(sent.includes(rule(m)), m);
  });
});

test("both engine adapters send the inlined text through the same path rewrite", () => {
  for (const f of ["engine/anthropic-agent.mjs", "engine/openai-agent.mjs"]) {
    const src = readFileSync(join(DRIVER, f), "utf8");
    assert.match(src, /absolutizeSkillRefs\(/, f);
  }
});

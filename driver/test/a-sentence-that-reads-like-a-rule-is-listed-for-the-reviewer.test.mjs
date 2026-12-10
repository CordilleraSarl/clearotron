// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// scripts/rule-candidates.mjs lists, for the reviewer, the sentences a change adds to the model's instructions that
// read like rules, and the ones it adds in a second place; it prints the same counts per file beside the last stable
// release; and it never fails. Every manual, message and sentence here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isCandidateRule, manualUnits, sentences, sourceStrings } from "../../scripts/rule-candidates.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "rule-candidates.mjs");

const RATING_BEFORE = `---
name: demo-rating
description: Rate an invented conflict between two marks.
---
# Demo rating

Weigh the two marks as a whole, the way a buyer meets them. Read the goods side by side, e.g. a drink beside a drink.

| Factor | Reading |
|---|---|
| Sound | read aloud |

\`\`\`
never rated below the top band, in a code block
\`\`\`
`;

const RATING_AFTER = `---
name: demo-rating
description: Rate an invented conflict between two marks.
---
# Demo rating

Weigh the two marks as a whole,
the way a buyer meets them. Read the goods side by side, e.g. a drink beside a drink.

A conflict in the same class is never rated below the middle band. Read the owner's own pages before you weigh the goods.

Missing proof alone does not lower an input.

| Factor | Reading |
|---|---|
| Sound | read aloud |
| Field | the input is at least High where the goods meet |

\`\`\`
never rated below the top band, in a code block
\`\`\`
`;

const REVIEW_BEFORE = "# Demo review\n\nCheck each finding against its record.\n";
const REVIEW_AFTER = "# Demo review\n\nCheck each finding against its record.\n\n- Missing proof alone does not lower an input.\n";

const STAGES_BEFORE = `export const OPEN = "Weigh every conflict on its own record and say why.";\n`;
const STAGES_AFTER = `export const OPEN = "Weigh every conflict on its own record and say why.";
// a comment is never read, nor a string in it: "the input stays at the top band in a comment"
const CLOSE = "Where the owner trades in the field, the input " +
  "holds at the top band.";
const SHAPE = /never|only/g;
export const LIST = \`Rate each finding on \${CLOSE.length} records.\`;
`;

const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], {
  encoding: "utf8",
  env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid", GIT_CONFIG_NOSYSTEM: "1" },
});
function write(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}
/** An invented repository: a base commit tagged as a stable release, and a head that adds to the instructions. */
function inventRepo() {
  const dir = mkdtempSync(join(tmpdir(), "rule-candidates-"));
  git(dir, "init", "-q", "-b", "main");
  write(dir, {
    "driver/skills/demo-rating/SKILL.md": RATING_BEFORE,
    "driver/skills/demo-review/SKILL.md": REVIEW_BEFORE,
    "driver/skills/README.md": "# The folder\n",
    "driver/stages.mjs": STAGES_BEFORE,
  });
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "tag", "v1.0.0");
  git(dir, "branch", "base");
  write(dir, {
    "driver/skills/demo-rating/SKILL.md": RATING_AFTER,
    "driver/skills/demo-review/SKILL.md": REVIEW_AFTER,
    "driver/skills/README.md": "# The folder\n\nA conflict is never rated below the middle band.\n",
    "driver/stages.mjs": STAGES_AFTER,
  });
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "head");
  return dir;
}
// Where the script says a unit sits, written as path and line apart, so this file holds no citation of its own.
const RATING = "driver/skills/demo-rating/SKILL.md";
const REVIEW = "driver/skills/demo-review/SKILL.md";
const STAGES = "driver/stages.mjs";
const at = (path, line) => [path, line].join(":");
const run = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, "--repo", dir, ...args], { encoding: "utf8" });
const section = (out, heading) => {
  const lines = out.split("\n");
  const at = lines.findIndex((l) => l.startsWith(heading));
  const body = [];
  for (const l of lines.slice(at + 1)) { if (!l.startsWith("  ") && body.length) break; if (l.startsWith("  ")) body.push(l.trim()); }
  return { head: lines[at], body };
};

test("a sentence is split as a reader meets it: abbreviations and decimals end nothing", () => {
  assert.deepEqual(sentences("Read the goods, e.g. a drink. Weigh 2.5 points. Then decide.").map(([, s]) => s),
    ["Read the goods, e.g. a drink.", "Weigh 2.5 points.", "Then decide."]);
});

test("a long run of closing marks after a stop is read in linear time", () => {
  // In a child with a hard limit: a pattern that backtracks blocks the event loop, so no timer here could stop it.
  const r = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { sentences } from ${JSON.stringify(pathToFileURL(SCRIPT).href)}; process.stdout.write(String(sentences("A." + "*".repeat(50000) + " x").length));`],
  { encoding: "utf8", timeout: 10_000 });
  assert.equal(r.signal, null, "a pattern that can match a run of asterisks in many ways backtracks exponentially");
  assert.equal(r.stdout, "1");
});

test("a manual's units: the description, every sentence and body row, and no heading, header row or code", () => {
  const units = manualUnits(RATING_AFTER).map((u) => u.text);
  assert.ok(units.includes("Rate an invented conflict between two marks."));
  assert.ok(units.includes("A conflict in the same class is never rated below the middle band."));
  assert.ok(units.includes("| Field | the input is at least High where the goods meet |"));
  assert.ok(!units.some((u) => /Demo rating|Factor|code block/.test(u)));
  // A paragraph spread over two lines is the same sentence, with the line it starts on.
  const weigh = manualUnits(RATING_AFTER).find((u) => u.text.startsWith("Weigh the two marks"));
  assert.equal(weigh.text, "Weigh the two marks as a whole, the way a buyer meets them.");
  assert.equal(weigh.line, 7);
});

test("a stage file's strings: comments and patterns skipped, a chain read as one, an interpolation as a mark", () => {
  const strings = sourceStrings(STAGES_AFTER).map((s) => [s.line, s.text]);
  assert.deepEqual(strings, [
    [1, "Weigh every conflict on its own record and say why."],
    [3, "Where the owner trades in the field, the input holds at the top band."],
    [6, "Rate each finding on … records."],
  ]);
});

test("the pattern needs both an outcome and a forcing word", () => {
  assert.equal(isCandidateRule("A conflict is never rated below the middle band."), true);
  assert.equal(isCandidateRule("Read the owner's own pages before you weigh the goods."), false);
  assert.equal(isCandidateRule("Rate each finding on its record."), false, "an outcome word alone");
  assert.equal(isCandidateRule("Never open a second session."), false, "a forcing word alone");
});

test("the range's candidate rules and copies are listed with where they sit, and nothing else is", () => {
  const dir = inventRepo();
  try {
    const r = run(dir, "--base", "base", "--head", "HEAD");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^rule-candidates: 3 served file\(s\) changed between base and HEAD; \d+ new unit\(s\) read\./);
    const candidates = section(r.stdout, "Candidate rules:");
    assert.match(candidates.head, /^Candidate rules: 5 new unit/);
    assert.deepEqual(candidates.body.sort(), [
      `${at(RATING, 10)}  A conflict in the same class is never rated below the middle band.`,
      `${at(RATING, 12)}  Missing proof alone does not lower an input.`,
      `${at(RATING, 17)}  | Field | the input is at least High where the goods meet |`,
      `${at(REVIEW, 5)}  Missing proof alone does not lower an input.`,
      `${at(STAGES, 3)}  Where the owner trades in the field, the input holds at the top band.`,
    ]);
    const copies = section(r.stdout, "Copies:");
    assert.match(copies.head, /^Copies: 2 new unit/);
    assert.deepEqual(copies.body.sort(), [
      `${at(RATING, 12)}  also at ${at(REVIEW, 5)}  Missing proof alone does not lower an input.`,
      `${at(REVIEW, 5)}  also at ${at(RATING, 12)}  Missing proof alone does not lower an input.`,
    ]);
    // Not listed: the reflowed paragraph, the comment, the pattern, the code block, and the folder's README.
    assert.doesNotMatch(r.stdout, /Weigh the two marks|in a comment|code block|README/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the lists go to the run's summary as well, and a range that touches no instruction says so", () => {
  const dir = inventRepo();
  try {
    const summary = join(dir, "summary.md");
    assert.equal(run(dir, "--base", "base", "--summary", summary).status, 0);
    assert.match(readFileSync(summary, "utf8"), /^### Sentences that read like rules\n\n```\nrule-candidates: 3 served file\(s\)/);
    write(dir, { "notes.txt": "an unrelated change\n" });
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "unrelated");
    const quiet = run(dir, "--base", "HEAD~1");
    assert.equal(quiet.status, 0);
    assert.match(quiet.stdout, /no served manual or stage message changes between HEAD~1 and HEAD; nothing to list\./);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("it never fails: an unreadable range is said in words and exits 0; only a usage error exits 2", () => {
  const dir = inventRepo();
  try {
    const r = run(dir, "--base", "no-such-ref");
    assert.equal(r.status, 0);
    assert.match(r.stdout, /could not read the range no-such-ref\.\.\.HEAD: .*Nothing was compared, so no list follows; this is not a clean result\./);
    assert.doesNotMatch(r.stdout, /Candidate rules:/);
    const census = run(join(dir, "not-a-repository"), "--census");
    assert.equal(census.status, 0);
    assert.match(census.stdout, /could not read the served files: .*Nothing is counted\./);
    assert.equal(run(dir, "--base").status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the census: per served file, the units the pattern matches and the words, beside the last stable tag", () => {
  const dir = inventRepo();
  try {
    const r = run(dir, "--census");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^rule-candidates census: .* at HEAD and at v1\.0\.0\. Information only\./);
    const words = (t) => t.split(/\s+/).filter(Boolean).length;
    assert.ok(r.stdout.includes(`  ${RATING}: candidates 3 (was 0), words ${words(RATING_AFTER)} (was ${words(RATING_BEFORE)})`), r.stdout);
    assert.ok(r.stdout.includes(`  ${REVIEW}: candidates 1 (was 0), words ${words(REVIEW_AFTER)} (was ${words(REVIEW_BEFORE)})`), r.stdout);
    // A stage file's words are its strings' words: 10, then 14 and 6 more (the interpolation's mark is one).
    assert.ok(r.stdout.includes(`  ${STAGES}: candidates 1 (was 0), words 30 (was 10)`), r.stdout);
    assert.doesNotMatch(r.stdout, /README/);
    // A pre-release tag is not the last stable one.
    git(dir, "tag", "v1.1.0-beta.0");
    assert.match(run(dir, "--census").stdout, /at HEAD and at v1\.0\.0\./);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

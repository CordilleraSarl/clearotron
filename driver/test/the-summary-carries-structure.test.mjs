// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// THE SUMMARY IS STRUCTURED AT THE WRITER AND STAYS STRUCTURED AT EVERY READER.
//
// Ruling 2026-08-31: "keep the length, add the structure, so long as
// length is consistent more or less."
//
// The measurement that opened those issues found the render byte-faithful and the seat emitting zero
// structure, and concluded the fix was at the writer alone. That conclusion was taken on UNSTRUCTURED
// input, which cannot see what a reader does with structure — and every reader in this product flattened
// it. So these arms cover BOTH halves, and the ones that would have caught the original defect are the
// ones that drive a structured string through a reader rather than reading the writer's instructions.
//
// Each arm PLANTS the shape it is named for. An arm that only asserts today's output passes equally on
// the defect and on the fix.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASSESS_SENTENCES } from "./ruled-sentences-knockout-assess.mjs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseSummaryBlocks, SUMMARY_BLOCK_LINE } from "../../shared/summary-blocks.mjs";
import { batchSummaryOf } from "../portal-report.mjs";
import { knockoutDocumentRoutes } from "../publish/knockout.mjs";
import { validators, isUnbrokenWall, SUMMARY_SECTION_BREAK_RE, UNBROKEN_PROSE_CHARS } from "../verify-knockout.mjs";
import { NOT_WEIGHED_LINE, mdParagraphs } from "../publish/render-knockout.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const STRUCTURED = [
  "Two names screened; neither is knocked out at this depth.",
  "",
  "## CORAL FREEZE — Medium",
  "",
  "- Crowded field of small sellers",
  "- No dominant enforcer identified",
  "",
  "## CINDER LANTERN — Low",
  "",
  "Clean sweep across the screened marketplaces.",
].join("\n");

// An assessment as the seat wrote them BEFORE the ruling: one run of characters, no break anywhere.
const WALL = "CORAL FREEZE screens at Medium on this sweep. ".repeat(30);

// ── The writer: the dictation and the doctrine order structure, and no longer order its opposite ──────

test("the manual orders structure on both summaries, and the superseded wording is gone", () => {
  const d = read("driver/stages-knockout.mjs") + read("driver/skills/knockout-assess/SKILL.md");
  assert.match(d, /Structure it so it can be scanned/,
    "the per-mark assessment is no longer ordered as an unstructured paragraph");
  assert.match(d, /open with a line for\s+each name and its band, then one `## <MARK NAME>` sub-header per name/,
    "the group summary is no longer ordered as an unstructured paragraph");
  // THE PLANT. This is the exact clause that produced the 2,875-character block, and an arm that cannot
  // fail on it is measuring that a sentence exists rather than that the instruction changed.
  assert.doesNotMatch(d, /2–5 measured sentences covering THIS chunk's marks/,
    "the superseded 'measured sentences' order still stands — the seat gets two answers and picks one");
  assert.doesNotMatch(d, /a single-mark client's opening read is the standard to match, not a ceiling/,
    "the superseded 'not a ceiling' clause still stands beside the ruling that amended it");
});

test("the doctrine file agrees with the dispatch instead of contradicting it", () => {
  const s = read("driver/skills/knockout-assess/SKILL.md");
  assert.doesNotMatch(s, /`chunkSummary`, narrative, not bullets/,
    "SKILL.md still forbids the bullets the dispatch now asks for");
  assert.match(s, /## The per-mark opening read/, "the assessment field has no doctrine section");
  // A divided name read Medium over fourteen classes while eleven were Manageable: its opening gave no band, because the
  // manual ordered the name, the landscape, then the rating. The opening now leads with the band and the goods it covers.
  const flat = (t) => t.replace(/\s+/g, " ");
  const opening = flat(s.slice(s.indexOf(ASSESS_SENTENCES.thePerMarkOpeningRead), s.indexOf(ASSESS_SENTENCES.noRecommendationAndNoNextStep)));
  assert.ok(opening.includes(flat(ASSESS_SENTENCES.theOpeningGivesTheBandAndItsGoods)),
    "the opening read no longer leads with the band and the goods that carry it");
  assert.doesNotMatch(opening, /what the name is, what the landscape around it looks like, what drives the rating/,
    "the old order, which put the rating last, is back");
  assert.doesNotMatch(flat(s), /the provenance, the long `assessment`/, "the manual again calls the whole assessment folded");
  assert.match(s, /Never `# `/, "the depth rule that stops a summary truncating itself is not stated");
});

test("the doctrine asks for no conclusion about the name, and still forbids the one word", () => {
  // RULED 2026-09-18, twice: the screen presents what it found, and what that means for the name is the
  // reading lawyer's to draw. TWO instructions had the model write one — a prescribed survivor sentence,
  // and the opening read's closing clause — and the publisher hoists a trailing outcome block out of the
  // assessment into a section of its own, so either instruction alone puts a conclusion on the client's
  // page. Pinned as ABSENT because nothing downstream refuses such a sentence: the renderer draws
  // whatever block it is handed, and a re-added clause would reach a client with nothing going red.
  const s = read("driver/skills/knockout-assess/SKILL.md");
  assert.doesNotMatch(s, /proceeds to clearance/,
    "the prescribed survivor conclusion is back in the doctrine");
  assert.doesNotMatch(s, /what to do with (?:that|it)/i,
    "the per-mark opening read asks again for what to do about the name");
  // AND THE PROHIBITION IN THE SAME ITEM STAYS. It is not a conclusion instruction, and on a knockout run
  // nothing else refuses these words: the delivery check that does refuses them on a CONDITIONAL
  // clearance verdict, and this lane's own prose gate refuses tone and invented quantities.
  assert.match(s, /Never "clear", "clean", "no conflicts found", "clear to proceed"/,
    "the words this screen must never say are no longer forbidden to the writer");
  // RULED AGAIN 2026-09-18, after a re-run with both instructions cut wrote a conclusion anyway, under a
  // heading of its own: cutting an instruction stops the engine asking for a sentence, and does not stop
  // the writer offering one. The words are the owner's, pinned as he approved them.
  assert.match(s, /\*\*No recommendation, and no next step\.\*\*/,
    "the doctrine no longer forbids the conclusion in terms");
});

test("no copy of the opening-read instruction the model is handed asks what to do with the name", () => {
  // The clause was cut from the skill file and lived on in two more texts the model reads on the same
  // turn: the stage's own message, and the description on the field the read is sent back in. Measured on
  // a delivered knockout (2026-09-19): the model's four sub-headers matched that field description clause
  // for clause, and the fourth was "What to do with it". Cutting one copy of an instruction leaves it asked.
  for (const f of ["driver/skills/knockout-assess/SKILL.md", "driver/stages-knockout.mjs", "driver/engine/mcp/recording-server.mjs"]) {
    const s = read(f);
    assert.doesNotMatch(s, /what (?:a reader should |to )?do with (?:that|it)\b/i, `${f} asks again for what to do with the name`);
    if (f.includes("stages-knockout")) continue;   // the opening read's instruction is the manual's now, and the message points there
    const firstSentence = ASSESS_SENTENCES.theOpeningGivesTheBandAndItsGoods.split(". ")[0] + ".";
    assert.ok(s.replace(/\s+/g, " ").includes(firstSentence),
      `${f} no longer carries the opening-read instruction this arm reads — find where it moved`);
    assert.doesNotMatch(s, /what drives the rating\./, `${f} still orders the opening with the rating last`);
  }
});

test("SKILL.md's closed-key block names every key the validator actually requires", () => {
  // The gap this closes was recorded in the code itself: "required by the validator, absent from the
  // doctrine's own shape block". A seat reading the doctrine as authoritative omitted five keys.
  const s = read("driver/skills/knockout-assess/SKILL.md");
  const block = s.slice(s.indexOf('"marks": [ {'), s.indexOf('"degraded": null'));
  for (const k of ["basis", "factors", "counterFactors", "mitigation", "assessment"]) {
    assert.match(block, new RegExp(`"${k}"`), `the doctrine's "closed keys" block omits ${k}, which the validator requires`);
  }
});

// ── The validator: the two rules, each planted ───────────────────────────────────────────────────────

const chunkOf = (over) => ({
  schema_version: 1, chunkSummary: "Two names screened.", marks: [], ...over,
});

test("an H1 in a summary is refused — it would end the client's report at that line", () => {
  const v = validators.knockoutAssessChunk;
  assert.equal(SUMMARY_SECTION_BREAK_RE.test("# CORAL FREEZE"), true);
  assert.equal(SUMMARY_SECTION_BREAK_RE.test("## CORAL FREEZE"), false, "a legal sub-header must not be refused");
  // and the rule discriminates on the thing that matters — the hash count, not the word after it
  assert.equal(SUMMARY_SECTION_BREAK_RE.test("### Register"), false);
});

test("an unbroken wall is refused, and length alone never is", () => {
  assert.equal(isUnbrokenWall(WALL), true, "the shape the owner reported is not caught");
  assert.equal(isUnbrokenWall(`${WALL}\n\n## A sub-header\n\n- a point`), false,
    "a LONGER string with structure is refused — this rule has become the length cap it must not be");
  assert.equal(isUnbrokenWall("A short single-paragraph read."), false,
    "a genuinely short read is blocked, which would cost a client a report over formatting");
  assert.ok(UNBROKEN_PROSE_CHARS > 800, "the floor has drifted down into honest-paragraph territory");
});

// ── The readers: structure survives to every surface ─────────────────────────────────────────────────

test("the grouped page keeps every block — before the fix it kept the first sentence", () => {
  const dir = mkdtempSync(join(tmpdir(), "ko-structure-"));
  writeFileSync(join(dir, "report.md"), `---\ntitle: "x"\n---\n\n# Summary\n\n${STRUCTURED}\n\n# Documents\n\n- **CORAL FREEZE**: \`report-coral-freeze.html\`\n`);
  const blocks = batchSummaryOf(dir);
  const whole = blocks.join("\n");
  assert.ok(blocks.length > 1, "the summary collapsed to a single block — the truncation is back");
  assert.match(whole, /CINDER LANTERN/, "the mark after the first sub-header was dropped from the entry point");
  assert.match(whole, /- Crowded field of small sellers\n- No dominant enforcer/,
    "the bullet list was collapsed into one line, which is what the whitespace collapse used to do");
  assert.doesNotMatch(whole, /report-coral-freeze\.html/, "the pool filenames leaked to the client");
});

test("an ARCHIVED run, whose documents heading is the old '## Documents', still stops in the right place", () => {
  // The regression this arm exists for was introduced by the fix: promoting the heading to an H1 and
  // terminating on H1 alone sails straight past every already-delivered run's `## Documents`.
  const dir = mkdtempSync(join(tmpdir(), "ko-archived-"));
  writeFileSync(join(dir, "report.md"), `---\ntitle: "x"\n---\n\n# Summary\n\nBRIMSTONE rates Low across the board.\n\n## Documents\n\n- **BRIMSTONE**: \`report-brimstone.html\`\n`);
  const blocks = batchSummaryOf(dir);
  assert.deepEqual(blocks, ["BRIMSTONE rates Low across the board."]);
  assert.doesNotMatch(blocks.join("\n"), /report-brimstone\.html/, "an archived run now leaks its pool filenames");
});

test("the documents list is a SECTION of report.md, not part of the summary", () => {
  const routes = knockoutDocumentRoutes([{ mark: "CORAL FREEZE", band: "Medium", file: "report-coral-freeze.html" }]);
  assert.ok(routes.includes("# Documents"),
    "as '## Documents' this heading sits inside the Summary section, which is what forced the reader to guess the boundary by depth");
});

test("the promoted register card no longer denies a weighing it cannot see (tracker 2058)", () => {
  // The card printed "the rating did not turn on this filing" on EVERY promoted filing, unconditionally.
  // On a delivered run the assessment weighed three live senior filings into a Very High and the
  // three cards under it denied that three times — the report contradicting itself, and the fixed half
  // was ours. Nothing in the render path records what the rater weighed (a finding's closed keys are
  // ordinal/name/owner/band/net/type/evidence/basis), so the honest line describes the CARD.
  assert.doesNotMatch(NOT_WEIGHED_LINE, /the rating did not turn on|not raised as a conflict/,
    "the card is asserting the rater's read again, which no data reaching this renderer supports");
  assert.match(NOT_WEIGHED_LINE, /carries no rating of its own/,
    "the card must still stop a reader taking a listed filing for a rated conflict");
});

test("the block grammar is read the same way by every reader", () => {
  const blocks = parseSummaryBlocks("## CORAL FREEZE — Medium\n- crowded field\ntrailing prose");
  assert.deepEqual(blocks.map((b) => b.kind), ["heading", "bullets", "para"]);
  assert.equal(SUMMARY_BLOCK_LINE.test("ordinary prose with no marker"), false);
});

test("NO HEADING DEPTH RENDERS AS A LITERAL HASH — the renderer never prints punctuation as content", () => {
  // The gap this closes was mine. The grammar refused to parse `#{1}` because an H1 is forbidden in a
  // summary, so an H1 fell through every branch to the prose one and rendered as the characters
  // `# Documents` on a client page. Refusing to PARSE a shape does not stop it arriving.
  //
  // Where the forbidding actually happens is asserted right below, so this arm cannot be read as
  // permission to write one.
  for (const depth of [1, 2, 3, 4, 5, 6]) {
    const html = mdParagraphs(`${"#".repeat(depth)} A heading`);
    assert.match(html, /^<h[2-6] class="ko-sumh">A heading<\/h[2-6]>$/,
      `depth ${depth} did not render as a heading: ${html}`);
    assert.doesNotMatch(html, /#/, `depth ${depth} leaked a literal hash to the page: ${html}`);
    // One level at a time under the page's <h1> (design, 1384 L-17), and never an <h1> of its own.
    assert.equal(Number(html.match(/^<h(\d)/)[1]), Math.min(6, Math.max(2, depth)), `depth ${depth} skipped a level: ${html}`);
  }
  // …and a bullet list, for the same reason: hyphens must not reach a reader as hyphens.
  assert.match(mdParagraphs("- one\n- two"), /^<ul[^>]*><li>one<\/li><li>two<\/li><\/ul>$/);
});

test("the H1 BAN lives where it can act — the validator and the section boundary, not the parser", () => {
  assert.equal(SUMMARY_SECTION_BREAK_RE.test("# Documents"), true, "the validator no longer refuses an H1");
  assert.equal(SUMMARY_SECTION_BREAK_RE.test("## MARK"), false, "the validator refuses a legal sub-header");
});

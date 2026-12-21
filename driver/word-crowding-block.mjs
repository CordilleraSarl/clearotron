// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// word-crowding-block.mjs — HOW OFTEN EACH WORD OF THE NAME APPEARS ON THE REGISTERS SEARCHED, as a block in the messages
// of the stages that weigh it: the writer and the reviewer of a clearance, the rating and the review of a Knockout
// (design, 2026-12-09).
//
// The fact is computed once (word-crowding.mjs) and written to the run; this module only words it. Each line is data, one
// line per question as the run asked it: the question, the classes it covered, whether it is exact or a lower bound, the
// count per office or for the offices together, and the filings among them that are the word alone. A column with no
// count says `not counted` and why, so no absence reads as zero. The heading is design's wording, character for character.
import { readFileSync, rmSync } from "node:fs";
import { NOT_COMPUTED, NOT_COUNTED, COLUMNS, wordCrowdingFromRun } from "./word-crowding.mjs";
import { titleNamesOf } from "./title-position.mjs";
import { atomicWrite, paths } from "./run-record.mjs";
import { note, runLog } from "./log.mjs";

export const WORD_CROWDING_HEADING = "How often each word of the name appears on the registers searched, from this run's own counts. A count shows how strong a word is for these goods, not who would win.";

const COLUMN_LABEL = {
  inClasses: (classes) => `in the classes the order searched (${classes.length ? classes.join(", ") : "none"})`,
  anyClass: () => "in any class",
  alone: () => "the word alone",
  marketplace: () => "marketplace titles",
};
const quoted = (s) => `"${String(s ?? "").replace(/\s+/g, " ").trim()}"`;
const n = (v) => Number(v).toLocaleString("en-US");
const classesOf = (c) => (c == null ? "any class" : `classes ${c.join(", ")}`);
const MAX_REASONS = 3;

function officeList(offices) {
  return offices.map((o) => {
    if (o.live == null) return `${o.office} ${n(o.n)}`;
    const unknown = o.n - (o.statusKnown ?? o.n);
    return `${o.office} ${n(o.n)} (${n(o.live)} live${unknown ? `, ${n(unknown)} of unrecorded status` : ""})`;
  }).join(", ");
}

/** What one count found: its offices or its total, with what bounds it. PURE. */
function found(c) {
  if (c.what === "records") {
    if (!c.offices.length) return `none${c.exact ? "" : " among them"}`;
    return `${officeList(c.offices)}${c.exact ? "; none in any other office the question covered" : ""}`;
  }
  return c.offices ? officeList(c.offices) : n(c.total);
}
/** How one count was made, and whether it is exact. PURE. */
function how(c) {
  if (c.what === "records") return c.exact ? "every filing fetched, exact" : `${n(c.fetched)}${c.total != null ? ` of ${n(c.total)}` : ""} filings fetched, a lower bound`;
  if (c.offices) return "the register's count of any status per office, exact";
  return `the register's count of any status, the offices it covered together, ${c.exact ? "exact" : "a lower bound: the register answered at least that many"}`;
}

/**
 * A word's register counts, ONE LINE PER QUESTION AS THE RUN ASKED IT. A question that lists the word's filings counts the
 * filings that contain it and, among the same filings, the ones that are the word alone: both are on its one line, where each
 * column had its own and the same questions were printed again under it. Questions whose lines would say the same are named
 * together on one. No count is dropped, and a column no question filled still says so, with its reason. PURE.
 */
export function questionLines(w, classes) {
  const asked = new Map();
  const put = (part, cell) => { for (const c of cell?.counts ?? []) {
    // Two answers to one question are two counts: the key holds what the question counted over, not its name alone.
    const key = JSON.stringify([c.from, c.classes, c.what, c.fetched ?? null]);
    asked.set(key, { ...(asked.get(key) ?? { c }), [part]: c });
  } };
  put("holding", w.inClasses); put("holding", w.anyClass); put("alone", w.alone);
  const said = new Map();
  for (const { c, holding, alone } of asked.values()) {
    const parts = [holding ? found(holding) : null, alone ? `the word alone: ${found(alone)}` : null].filter(Boolean);
    const line = `${classesOf(c.classes)}, ${how(c)}: ${parts.join(". Of these, ")}`;
    said.set(line, [...(said.get(line) ?? []), `\`${c.from}\``]);
  }
  const lines = [...said].map(([line, from]) => `  - from ${from.join(", ")}, ${line}`);
  for (const [label, cell] of [[COLUMN_LABEL.inClasses(classes), w.inClasses], [COLUMN_LABEL.anyClass(), w.anyClass], [COLUMN_LABEL.alone(), w.alone]]) if (!cell?.counts?.length) lines.push(notCountedLine(label, cell));
  return lines;
}

/** A column with no count: `not counted`, and the reasons the run recorded. PURE. */
function notCountedLine(label, cell) {
  const why = cell?.notCounted ?? [];
  const shown = why.slice(0, MAX_REASONS).join("; ");
  return `  - ${label}: ${NOT_COUNTED}${shown ? ` (${shown}${why.length > MAX_REASONS ? `; and ${why.length - MAX_REASONS} more` : ""})` : ""}`;
}

/** The marketplace line. It counts titles, and only those that hold the word as a word of its own, which it says. PURE. */
function marketplaceLine(cell) {
  if (!cell?.counts?.length) return notCountedLine(COLUMN_LABEL.marketplace(), cell);
  return `  - ${COLUMN_LABEL.marketplace()}, a lower bound, titles holding it as a separate word among the results read: ${cell.counts.map((m) => `${m.platform} ${n(m.titles)} of ${n(m.read)}`).join(", ")}`;
}

/** The block's text from the fact document, or from its absence. PURE. */
export function wordCrowdingBlock(doc, { why = null } = {}) {
  if (!doc || doc.state !== "computed") {
    return [WORD_CROWDING_HEADING, `- ${NOT_COMPUTED}: ${why ?? doc?.why ?? "the run holds no computed counts per word"}`].join("\n");
  }
  const lines = [WORD_CROWDING_HEADING];
  for (const name of doc.names) {
    for (const w of name.words) {
      const inForms = w.forms.length === 1 && w.forms[0] === name.name ? "" : ` (in ${w.forms.map(quoted).join(", ")})`;
      lines.push(`- ${quoted(w.word)}${inForms}:`);
      lines.push(...questionLines(w, name.classes), marketplaceLine(w.marketplace));
    }
  }
  return lines.join("\n");
}

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** The block for a clearance stage's message, read from the fact the run wrote before the writer's dispatch. */
export function wordCrowdingExtra(ctx) {
  const doc = readJsonOr(ctx.paths.wordCrowding);
  return wordCrowdingBlock(doc, { why: doc ? null : "the run holds no word-crowding file" });
}

/** The clearance's names, each with the classes the plan searched. */
export function clearanceNames(job, plan) {
  const classes = Array.isArray(plan?.nice_classes) && plan.nice_classes.length ? plan.nice_classes : (Array.isArray(job?.classes) ? job.classes : []);
  return titleNamesOf(job).map((name) => ({ name, classes }));
}

/**
 * Write `_driver/word-crowding.json` for a clearance, from every count the run holds by the writer's dispatch: the plan's
 * questions, the follow-ups and the common-law grid. Best-effort like the position fact: a failure removes the file, and a
 * missing file reads `not computed`, never zero.
 */
export function deriveWordCrowding(ctx) {
  const P = ctx.paths;
  try {
    const doc = wordCrowdingFromRun(P.runDir, clearanceNames(ctx.job, readJsonOr(P.registerPlan)));
    atomicWrite(P.wordCrowding, `${JSON.stringify(doc, null, 2)}\n`);
    // counts only — never a word, a mark or a client identity (telemetry contract)
    const tally = Object.fromEntries(COLUMNS.map((c) => [c, 0]));
    let words = 0;
    for (const n of doc.names) for (const w of n.words) { words += 1; for (const c of COLUMNS) if (w[c]?.counts?.length) tally[c] += 1; }
    runLog(P.runDir, { event: "word-crowding-derived", state: doc.state, words, counted: tally });
    return doc;
  } catch (e) {
    try { rmSync(P.wordCrowding, { force: true }); } catch { /* the reader takes an absent file as not computed */ }
    runLog(P.runDir, { event: "word-crowding-failed", fail: String(e?.message ?? e).slice(0, 160) });
    note(`word-crowding derivation failed (non-fatal — the block reads not computed): ${String(e?.message ?? e).slice(0, 100)}`);
    return null;
  }
}

const nameKey = (s) => String(s ?? "").trim().toLowerCase();

/**
 * Write `_driver/word-crowding.json` for a Knockout, every name of the order at once, before the first rating: each name
 * is its own title, searched in the classes it was counted in. Best-effort: a failure removes the file and the blocks read
 * `not computed`.
 */
export function deriveKnockoutWordCrowding(runDir, counts, names) {
  const file = paths(runDir).wordCrowding;
  try {
    const byName = new Map((counts?.marks ?? []).map((m) => [nameKey(m?.name), m]));
    const list = (Array.isArray(names) ? names : []).map((name) => ({ name, classes: byName.get(nameKey(name))?.classes ?? counts?.scope?.classes ?? [] }));
    const doc = wordCrowdingFromRun(runDir, list);
    atomicWrite(file, `${JSON.stringify(doc, null, 2)}\n`);
    runLog(runDir, { event: "word-crowding-derived", state: doc.state, names: doc.names.length, words: doc.names.reduce((s, n) => s + n.words.length, 0) });
    return doc;
  } catch (e) {
    try { rmSync(file, { force: true }); } catch { /* the reader takes an absent file as not computed */ }
    runLog(runDir, { event: "word-crowding-failed", fail: String(e?.message ?? e).slice(0, 160) });
    return null;
  }
}

/** The block for some of a document's names: a Knockout rating group, or the names its review reads. "" for no names. PURE. */
export function wordCrowdingBlockFor(doc, names) {
  const want = new Set((Array.isArray(names) ? names : []).map(nameKey).filter(Boolean));
  if (!want.size) return "";
  if (!doc || doc.state !== "computed") return wordCrowdingBlock(doc, { why: doc ? null : "the run holds no word-crowding file" });
  const kept = doc.names.filter((n) => want.has(nameKey(n.name)));
  return kept.length ? wordCrowdingBlock({ ...doc, names: kept }) : wordCrowdingBlock(null, { why: "the run computed no counts for these names" });
}


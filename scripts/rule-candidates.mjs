#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// rule-candidates.mjs — list, for the person reviewing a change, every sentence it adds to the model's instructions
// that reads like a rule.
//
//   node scripts/rule-candidates.mjs [--base <ref>] [--head <ref>] [--summary <file>] [--repo <dir>]
//   node scripts/rule-candidates.mjs --census [--since <tag>] [--repo <dir>]
//
// WHY. The rating instructions teach the model how to weigh a conflict. A sentence that instead dictates where it
// lands ("never above the middle band", "the input is at least High") reads like any other sentence in a diff, and
// between two releases the instructions gained 44 such sentences without one being questioned at review. Nothing
// else reads the instructions this way: the rule-shape detector in driver/ reads the model's report, not what it
// was told.
//
// WHAT IT READS, at the base and at the head of the range:
//   · the served manuals, every `.md` under driver/skills/ except the folder's own README;
//   · the stage message text: every string in driver/stages*.mjs of at least 4 words, comments skipped. A string the
//     file never puts in a message is read too, so the lists can be longer than the messages' share, never shorter.
// Each is split into units: a sentence, or a table row, as a reader meets them. Headings and code blocks are not
// units. A unit is NEW when its text, with markdown emphasis removed and white space and case folded, is at the head
// and not at the base: a reflowed paragraph adds nothing, and a reworded sentence is new.
//
// TWO LISTS of new units:
//   1. Candidate rules: the unit names a band, a likelihood or a rating input, AND carries a forcing word ("never",
//      "only", "at least", "caps", "typically", an arrow, ...). The pattern is CANDIDATE_RULE below.
//   2. Copies: the unit's text is also in another served file at the head. A copy is a second place the same
//      instruction has to be kept, and the two drift.
//
// IT NEVER FAILS A BUILD. Most of what the pattern lists is not a rule: in a reading of every unit of the rating
// and review instructions at 0.8.2, about seven in ten units it matched taught weighing or procedure. A gate on it
// would teach people to word around it. So it prints, the reviewer reads, and it exits 0, also when it cannot read
// the range, which it says in so many words rather than printing an empty list. Exit 2 is a usage error only.
//
// --census prints, per served file, the units the pattern matches and the words (for a stage file, the words of the
// strings it reads), at the head and at the last stable tag (or --since). Information for the release, never a threshold: a count can be met by moving a rule into an
// example.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ── the pattern ──────────────────────────────────────────────────────────────────────────────────────────
// A band, a likelihood or a rating input …
const OUTCOME = /\b(lowest|middle|top|highest)\s+bands?\b|\bband\b|\bbands\b|\bVery High\b|\bHigh\b|\bModerate\b|\bManageable\b|\bLevel [A-E]\b|better[- ]than[- ]even|likely to (win|lose)|more likely than not|\brat(e|ed|ing)\b|\blegal read\b|\blikelihood\b|\bdown-?rate|\bdowngrade|\bheadline|\brated set\b|\blegal finding\b|\bBLOCKING\b|\bFLAG\b|\binput\b|\bdispute type\b|\btype\b/i;
// … beside a word that forces it.
const FORCING = /\bnever\b|\bonly\b|\bat least\b|\bno (higher|lower)\b|\bcannot\b|\bmay not\b|\bnone of\b|\bcaps?\b|\bceiling\b|\bfloor\b|\btypically\b|→|\bdoes not by itself\b|\bnot a rated\b|\bnot a legal finding\b|\brequires?\b|\bgovern|\bdoes not lower\b|\bnever lower|\bstarts? at\b|\bdrop(s|ped)?\b|\blift|\braise|\bis a (genuine|real)\b|\bstays?\b|\bholds? (it|at)\b|\bchoose\b|\btreat\b|\bis enough\b|\bapply only\b|\bexcluded\b|\bnot below\b/i;
/** Whether a unit reads like a rule: an outcome word and a forcing word. PURE. */
export const isCandidateRule = (text) => OUTCOME.test(text) && FORCING.test(text);
export const CANDIDATE_RULE = Object.freeze({ outcome: OUTCOME, forcing: FORCING });

// ── units of a manual ────────────────────────────────────────────────────────────────────────────────────
const ABBR = "(?:e\\.g|i\\.e|cf|etc|vs|v|No|Art|U\\.S|U\\.K|E\\.U|Inc|Ltd|Co|St|Mr|Ms|Dr|approx|incl|esp|viz|al|Nos|para|pp|p|ch|sec|s|ss|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)";
const HOLD = "․";   // stands in for a full stop that ends no sentence, while splitting
// The closing marks after a stop are one character class. Written as `**` beside `*`, a run of asterisks could be
// matched in many ways, and a long one backtracked exponentially.
const SENTENCE_END = /(?<=[.!?])[*_"”’')\]]*\s+(?=["“‘(\[*_`]*[A-Z0-9À-ɏ(“"])/g;

/** A paragraph's sentences, each with its offset in the paragraph. PURE. */
export function sentences(text) {
  const held = text.replace(new RegExp(`\\b(${ABBR})\\.`, "g"), `$1${HOLD}`).replace(/(\d)\.(\d)/g, `$1${HOLD}$2`);
  const out = [];
  let last = 0;
  for (const m of held.matchAll(SENTENCE_END)) {
    out.push([last, held.slice(last, m.index).trimEnd()]);
    last = m.index + m[0].length;
  }
  out.push([last, held.slice(last).trimEnd()]);
  return out.filter(([, s]) => s.trim()).map(([off, s]) => [off, s.replaceAll(HOLD, ".")]);
}

const RULE_LINE = /^(-{3,}|\*{3,})$/;
const TABLE_SEPARATOR = /^\|[\s:|-]+\|?$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+/;

/**
 * A markdown text's units, each with the line it starts on: the front matter's description, every sentence of a
 * paragraph, list item or quote, and every table body row. Headings, header rows and code blocks are not units.
 * PURE.
 * @returns {{line: number, text: string}[]}
 */
export function manualUnits(markdown, firstLine = 1) {
  const lines = String(markdown).split("\n");
  const out = [];
  let para = null;   // {text, offsets: [[offset, line]]}
  const flush = () => {
    if (!para) return;
    for (const [off, s] of sentences(para.text)) {
      let line = para.offsets[0][1];
      for (const [o, l] of para.offsets) if (o <= off) line = l;
      out.push({ line, text: s });
    }
    para = null;
  };
  let i = 0;
  if (lines[0]?.trim() === "---") {
    let j = 1;
    while (j < lines.length && lines[j].trim() !== "---") j++;
    for (let k = 1; k < j; k++) {
      const m = lines[k].match(/^description:\s*(.*)$/);
      if (m && m[1].trim()) out.push({ line: firstLine + k, text: m[1].trim() });
    }
    i = j + 1;
  }
  for (; i < lines.length; i++) {
    const raw = lines[i];
    const s = raw.trim();
    const at = firstLine + i;
    if (s.startsWith("```")) {
      flush();
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) i++;
      continue;
    }
    if (!s || RULE_LINE.test(s)) { flush(); continue; }
    if (s.startsWith("#")) { flush(); continue; }
    if (s.startsWith("|")) {
      flush();
      if (TABLE_SEPARATOR.test(s)) continue;
      if (i + 1 < lines.length && TABLE_SEPARATOR.test(lines[i + 1].trim())) continue;   // a header row
      out.push({ line: at, text: s });
      continue;
    }
    if (ITEM.test(raw) || s.startsWith(">")) {
      flush();
      para = { text: raw.replace(/^\s*([-*+]|\d+[.)]|>)\s*/, ""), offsets: [[0, at]] };
      continue;
    }
    if (!para) para = { text: s, offsets: [[0, at]] };
    else { para.offsets.push([para.text.length + 1, at]); para.text += ` ${s}`; }
  }
  flush();
  return out;
}

// ── units of a stage file's strings ──────────────────────────────────────────────────────────────────────
const ESCAPES = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };
const unescape = (body) => body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\n|.)/g, (_, e) =>
  e === "\n" ? "" : /^u\{/.test(e) ? String.fromCodePoint(parseInt(e.slice(2, -1), 16)) : /^[ux]./.test(e) ? String.fromCharCode(parseInt(e.slice(1), 16)) : ESCAPES[e] ?? e);
const REGEX_MAY_FOLLOW = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);

/**
 * The strings of a JavaScript source, comments and regular expressions skipped, each with the line it starts on.
 * A template's `${…}` reads as "…". Strings joined by `+` are read as one. PURE.
 * @returns {{line: number, text: string}[]}
 */
export function sourceStrings(source) {
  const src = String(source);
  const out = [];
  let line = 1;
  let prev = "";        // the last significant character outside a string, a comment or a regex
  let prevWord = "";    // the last word, for `return /re/`
  let chainOpen = false; // the last string was followed by `+`, so the next one joins it
  const pushString = (text, at) => {
    if (chainOpen && out.length) out[out.length - 1].text += text;
    else out.push({ line: at, text });
    chainOpen = false;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\n") { line++; continue; }
    if (/\s/.test(c)) continue;
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; i--; continue; }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (let k = i; k < stop; k++) if (src[k] === "\n") line++;
      i = stop - 1;
      continue;
    }
    if (c === "/" && (REGEX_MAY_FOLLOW.has(prev) || /^(return|typeof|case|in|of|delete|void|throw|new)$/.test(prevWord))) {
      let k = i + 1, inClass = false;
      for (; k < src.length && src[k] !== "\n"; k++) {
        if (src[k] === "\\") { k++; continue; }
        if (src[k] === "[") inClass = true;
        else if (src[k] === "]") inClass = false;
        else if (src[k] === "/" && !inClass) break;
      }
      i = k;
      while (/[a-z]/i.test(src[i + 1] ?? "")) i++;
      prev = "/"; prevWord = "";
      chainOpen = false;
      continue;
    }
    if (c === '"' || c === "'") {
      const at = line;
      let k = i + 1, body = "";
      for (; k < src.length && src[k] !== c && src[k] !== "\n"; k++) {
        if (src[k] === "\\") { body += src[k] + (src[k + 1] ?? ""); if (src[k + 1] === "\n") line++; k++; continue; }
        body += src[k];
      }
      i = k;
      pushString(unescape(body), at);
      prev = c; prevWord = "";
      continue;
    }
    if (c === "`") {
      const at = line;
      let k = i + 1, body = "";
      for (; k < src.length && src[k] !== "`"; k++) {
        if (src[k] === "\\") { body += src[k] + (src[k + 1] ?? ""); k++; continue; }
        if (src[k] === "\n") line++;
        if (src[k] === "$" && src[k + 1] === "{") {
          // An interpolation: skipped to its closing brace, strings and nesting inside it counted.
          let depth = 1;
          k += 2;
          for (; k < src.length && depth; k++) {
            const d = src[k];
            if (d === "\n") line++;
            if (d === "{") depth++;
            else if (d === "}") depth--;
            else if (d === '"' || d === "'" || d === "`") {
              for (k++; k < src.length && src[k] !== d; k++) { if (src[k] === "\\") k++; else if (src[k] === "\n") line++; }
            }
          }
          k--;
          body += "…";
          continue;
        }
        body += src[k];
      }
      i = k;
      pushString(unescape(body), at);
      prev = "`"; prevWord = "";
      continue;
    }
    if (c === "+" && (prev === '"' || prev === "'" || prev === "`")) { chainOpen = true; prev = "+"; prevWord = ""; continue; }
    if (/[A-Za-z_$]/.test(c)) {
      let k = i;
      while (k < src.length && /[\w$]/.test(src[k])) k++;
      prevWord = src.slice(i, k);
      prev = "a";
      i = k - 1;
      chainOpen = false;
      continue;
    }
    if (/[0-9]/.test(c)) { prev = "0"; prevWord = ""; chainOpen = false; continue; }
    prev = c; prevWord = "";
    if (c !== ")" && c !== "]") chainOpen = false;
  }
  return out;
}

/** A stage file's units: the sentences of each string of at least 4 words, as a manual's are split. PURE. */
export function messageUnits(source) {
  return sourceStrings(source)
    .filter((s) => s.text.trim().split(/\s+/).length >= 4)
    .flatMap((s) => manualUnits(s.text, s.line).map((u) => ({ line: u.line, text: u.text })));
}

// ── comparing ────────────────────────────────────────────────────────────────────────────────────────────
/** A unit's text as two readings are compared: markdown emphasis removed, white space and case folded. PURE. */
export const fold = (text) => String(text).replace(/[*_`]+/g, "").replace(/\s+/g, " ").trim().toLowerCase();

export const isManual = (path) => /^driver\/skills\/.+\.md$/.test(path) && path !== "driver/skills/README.md";
export const isStageFile = (path) => /^driver\/stages[^/]*\.mjs$/.test(path);
export const isServed = (path) => isManual(path) || isStageFile(path);
/** A served file's units, by its kind. PURE. */
export const unitsOf = (path, text) => (text == null ? [] : isStageFile(path) ? messageUnits(text) : manualUnits(text));

/**
 * The two lists for a range, from the served files' texts at its two ends. PURE.
 * @param {{changed: string[], before: Map<string, string|null>, after: Map<string, string|null>}} args
 *   `changed` the served files the range touches; `before`/`after` each served file's text at the base and the
 *   head (null where absent). `after` must hold every served file at the head, for the copies.
 */
export function listNew({ changed, before, after }) {
  const fresh = [];
  for (const path of changed) {
    const was = new Set(unitsOf(path, before.get(path)).map((u) => fold(u.text)));
    const seen = new Set();
    for (const u of unitsOf(path, after.get(path))) {
      const key = fold(u.text);
      if (!key || was.has(key) || seen.has(key)) continue;
      seen.add(key);
      fresh.push({ path, line: u.line, text: u.text, key });
    }
  }
  // Where each folded unit sits at the head, for the copies.
  const where = new Map();
  for (const [path, text] of after) {
    for (const u of unitsOf(path, text)) {
      const key = fold(u.text);
      if (!where.has(key)) where.set(key, []);
      const list = where.get(key);
      if (!list.some((p) => p.path === path)) list.push({ path, line: u.line });
    }
  }
  const candidates = fresh.filter((u) => isCandidateRule(u.text));
  const copies = fresh
    .map((u) => ({ ...u, elsewhere: (where.get(u.key) ?? []).filter((p) => p.path !== u.path) }))
    .filter((u) => u.elsewhere.length);
  return { fresh, candidates, copies };
}

/** The census of one set of served files: per file, the units the pattern matches, and the words. PURE. */
export function census(files) {
  const rows = new Map();
  for (const [path, text] of files) {
    if (text == null) continue;
    const units = unitsOf(path, text);
    const words = isStageFile(path)
      ? units.reduce((n, u) => n + u.text.split(/\s+/).filter(Boolean).length, 0)
      : String(text).split(/\s+/).filter(Boolean).length;
    rows.set(path, { candidates: units.filter((u) => isCandidateRule(u.text)).length, words });
  }
  return rows;
}

// ── git ──────────────────────────────────────────────────────────────────────────────────────────────────
const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
const servedAt = (repo, ref) => git(repo, ["ls-tree", "-r", "--name-only", ref, "--", "driver"]).split("\n").filter(isServed);
const textAt = (repo, ref, path) => { try { return git(repo, ["show", `${ref}:${path}`]); } catch { return null; } };
const filesAt = (repo, ref) => new Map(servedAt(repo, ref).map((p) => [p, textAt(repo, ref, p)]));

/** The newest stable tag (vX.Y.Z, no pre-release part) the ref contains, or null. */
export function lastStableTag(repo, ref = "HEAD") {
  const tags = git(repo, ["tag", "--merged", ref, "--sort=-v:refname"]).split("\n").filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
  return tags[0] ?? null;
}

function format({ base, head, changed, lists }) {
  const out = [];
  if (!changed.length) {
    out.push(`rule-candidates: no served manual or stage message changes between ${base} and ${head}; nothing to list.`);
    return out;
  }
  out.push(`rule-candidates: ${changed.length} served file(s) changed between ${base} and ${head}; ${lists.fresh.length} new unit(s) read.`);
  out.push("");
  out.push(`Candidate rules: ${lists.candidates.length} new unit(s) name a band, a likelihood or a rating input beside a forcing word.`);
  out.push("Most are not rules. Read each, and ask whether it teaches the weighing or dictates the outcome.");
  for (const u of lists.candidates) out.push(`  ${u.path}:${u.line}  ${u.text}`);
  out.push("");
  out.push(`Copies: ${lists.copies.length} new unit(s) are also in another served file.`);
  for (const u of lists.copies) out.push(`  ${u.path}:${u.line}  also at ${u.elsewhere.map((p) => `${p.path}:${p.line}`).join(", ")}  ${u.text}`);
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (flag) => { const i = argv.indexOf(flag); return i > -1 ? argv[i + 1] : null; };
  for (const flag of ["--base", "--head", "--summary", "--repo", "--since"]) {
    if (argv.includes(flag) && !arg(flag)) { console.error(`rule-candidates: ${flag} needs a value`); process.exit(2); }
  }
  const repo = arg("--repo") ?? ROOT;

  if (argv.includes("--census")) {
    try {
      const since = arg("--since") ?? lastStableTag(repo);
      const now = census(filesAt(repo, "HEAD"));
      const then = since ? census(filesAt(repo, since)) : new Map();
      console.log(`rule-candidates census: units the pattern matches, and words, per served file, at HEAD and at ${since ?? "(no stable tag found)"}. Information only.`);
      const paths = [...new Set([...now.keys(), ...then.keys()])].sort();
      const cell = (row, k) => (row ? String(row[k]) : "-");
      for (const p of paths) {
        const a = now.get(p), b = then.get(p);
        console.log(`  ${p}: candidates ${cell(a, "candidates")} (was ${cell(b, "candidates")}), words ${cell(a, "words")} (was ${cell(b, "words")})`);
      }
    } catch (e) {
      console.log(`rule-candidates census: could not read the served files: ${String(e.message).split("\n")[0]}. Nothing is counted.`);
    }
    process.exit(0);
  }

  const head = arg("--head") ?? "HEAD";
  const baseRef = arg("--base") || "origin/main";
  let lines;
  try {
    const base = git(repo, ["merge-base", baseRef, head]).trim();
    const changed = git(repo, ["diff", "--name-only", "--diff-filter=AMR", `${base}...${head}`, "--", "driver"]).split("\n").filter(isServed);
    const after = filesAt(repo, head);
    const before = new Map(changed.map((p) => [p, textAt(repo, base, p)]));
    lines = format({ base: baseRef, head, changed, lists: listNew({ changed, before, after }) });
  } catch (e) {
    lines = [`rule-candidates: could not read the range ${baseRef}...${head}: ${String(e.message).split("\n")[0]}. Nothing was compared, so no list follows; this is not a clean result.`];
  }
  console.log(lines.join("\n"));
  const summary = arg("--summary");
  if (summary) {
    try { appendFileSync(summary, `### Sentences that read like rules\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`); } catch (e) { console.log(`rule-candidates: could not write the summary: ${e.message}`); }
  }
  process.exit(0);
}

if (isEntrypoint(import.meta.url)) main();

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// research-answers.mjs — each research answer a stage got, kept in the run beside its question, so a later attempt of
// the stage can be handed what an earlier one already learned.
//
// A stage attempt that times out takes its research answers with it: the text the model read lived only in its turn.
// On a test run of a crowded matter, the writer's first attempt timed out after 112 research questions, and about 97 of
// its retry's 179 questions re-checked an owner the first attempt had already answered. The research server now keeps
// each answer's text, in the run folder and nowhere else, as it keeps the raw results under `_driver/web-results/`: it
// is the matter's own content. The call log (`reading-log.jsonl`) still records only what was asked and the answer's
// shape.
//
// ONLY ANSWERS ARE KEPT. A call that failed is no answer, and neither is the error text the formatter returns for a
// response it could not read: both are asked again. An honest "no result" is an answer, and is kept.
//
// A STAGE'S OWN ANSWERS ARE ITS SESSION'S. The research server records the session it serves: the stage's key, or the
// key of a retry of it (`<key>-rerun<n>`). Another stage's answers, or another session that merely shares a suffix, are
// never a stage's own.
//
// A LATER ATTEMPT IS HANDED THEM AS A FILE, never in its message. On that test run the first attempt's answers came to
// about 280 KB with their questions, beside a 268 KB message, and a resumed pass after two failed attempts would carry
// both. So they are written to `research-answers.md` in the run folder, one question and its answer per line, and the
// message says how many there are and how to find one: by the owner's name, with the artifact search the stage holds.
// A first attempt has none, and its message is unchanged.
//
// A pure leaf: node:fs, node:path, node:crypto, run-record.mjs and research-records.mjs only, so the research server can
// import it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { driverDir, paths, readJson } from "./run-record.mjs";
import { researchCall } from "./research-records.mjs";   // one reading of a research call's record, for every reader

export const RESEARCH_ANSWERS_FILE = "research-answers.jsonl";

// ── A SEARCH THAT DID NOT ANSWER SUPPLIES NO RESULT ───────────────────────────────────────────────────────────────────
//
// On a test run, a writer whose every research question was refused recorded "no result" on eleven findings and a low
// enforcement likelihood on fourteen, because its instruction for an outage was to write the no-result line and proceed. The
// ruled replacement (design, 2026-10-28) is this sentence, word for word. It is model-facing: the writer's message
// carries it where the outage instruction stood, the manual's Step 3.5 carries the same words, and the writer's
// correction and its record's refusal hand it back unchanged. It changes only as model-facing wording does.
export const NO_SEARCH_RESULT = "A search that failed, was refused, was not asked, or has no available saved answer supplies no search result. "
  + "Use relevant evidence already held, and leave any remaining use or enforcement question unknown. "
  + "Never describe the unanswered question as a search that found no result, no use, or no enforcement, and do not infer a low "
  + "enforcement likelihood from that failure. Record no-result only when a completed search actually returned no result. "
  + "Preserve unaffected findings and complete the report from the evidence available.";

/** True for a reply that is an answer: text the formatter did not turn into its own error. PURE. */
export const isResearchAnswer = (text) => typeof text === "string" && text.trim() !== "" && !text.trimStart().startsWith("ERROR");

/**
 * Keep one research answer beside its question, under the run's `_driver/`. Nothing is kept for a reply that is not an
 * answer, or outside a run. `request` is the fingerprint of the request that got it (`researchRequestKey`). Best-effort:
 * a failed write never fails a lookup. IMPURE.
 */
export function keepResearchAnswer(runDir, { session = null, agent = null, task, preset = null, request = null, text }) {
  if (!runDir || !isResearchAnswer(text) || typeof task !== "string" || !task.trim()) return;
  try {
    const p = driverDir(runDir, RESEARCH_ANSWERS_FILE);
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify({ ts: new Date().toISOString(), ...(session ? { session } : {}), ...(agent ? { agent } : {}),
      task, ...(preset ? { preset } : {}), ...(request ? { request } : {}), text }) + "\n");
  } catch { /* best-effort — a failed write must never break a lookup */ }
}

// ── A STAGE RUN AGAIN IS ANSWERED WHAT IT ALREADY ASKED ───────────────────────────────────────────────────────────────
//
// A stage runs again after a retry, a park, a correction or a stale input, and each time it sent its research questions
// again: the run kept their answers but answered from them only in a replay. A research answer is paid for, so a
// question the stage already got an answer to is answered from that answer and not sent again.
//
// ONLY THE SAME REQUEST. The fingerprint is the whole request the service would be sent: the question's words, the tier
// it resolved to, its tools and filters, the model, a response schema and the instructions. A question worded
// differently, asked at another depth or with another option, is a new question; so is one the product now asks with
// different instructions. ONLY THE SAME STAGE: its session and its retries (`sameStageSession`), never another stage's
// answer. ONLY AN ANSWER: a failed call or an unreadable reply was never kept, so it is asked again. An answer kept
// before the fingerprint existed carries none, and is asked again.

/**
 * THE LEVEL UNDER ITS OLD FIELD NAME, for the fingerprint alone: Perplexity renamed `preset` to `effort` as "a naming change
 * only" (providers/perplexity/src/core.js, levelField), so a request sent with `effort` is the same question it was as
 * `preset`, and an answer a stage holds from before the rename still answers it. The field keeps its place in the body,
 * so the fingerprint is the one it had. PURE.
 */
const levelAsPreset = (body) => (body && typeof body === "object" && Object.hasOwn(body, "effort") && !Object.hasOwn(body, "preset")
  ? Object.fromEntries(Object.entries(body).map(([k, v]) => (k === "effort" ? ["preset", v] : [k, v]))) : body);

/** The fingerprint of one research request: the body the service would be sent, its level named as before the rename. PURE. */
export const researchRequestKey = (body) => createHash("sha256").update(JSON.stringify(levelAsPreset(body) ?? null)).digest("hex").slice(0, 24);

/**
 * The latest answer this stage already holds to exactly this request, or null. `sessionKey` is the asking session; every
 * session of its stage counts. IMPURE (reads the record).
 * @returns {{ text: string, ts: string, session: string }|null}
 */
export function heldAnswerToRequest(runDir, sessionKey, request) {
  if (!runDir || !sessionKey || typeof request !== "string" || !request) return null;
  let found = null;
  for (const row of rows(driverDir(runDir, RESEARCH_ANSWERS_FILE))) {
    if (row?.request !== request || !sameStageSession(row.session, sessionKey) || !isResearchAnswer(row.text)) continue;
    if (!found || String(row.ts ?? "") >= found.ts) found = { text: row.text, ts: String(row.ts ?? ""), session: row.session };
  }
  return found;
}

/**
 * The research answers the session `sessionKey` and its retries got, oldest first, one per question: the latest answer
 * to each exact question. [] when there are none, or no record. A torn line is skipped. IMPURE (reads the record).
 *
 * `ofRun` widens it to every stage of this run: the writer is told to use an answer this run already holds, from an
 * earlier stage as from an earlier attempt, and it cannot open `_driver/` itself. The record is the run's own file, so
 * nothing another run asked can be in it.
 * @returns {{ task: string, text: string, ts: string }[]}
 */
export function researchAnswersFor(runDir, sessionKey, { ofRun = false } = {}) {
  if (!runDir || !sessionKey) return [];
  let raw = "";
  try { raw = readFileSync(driverDir(runDir, RESEARCH_ANSWERS_FILE), "utf8"); } catch { return []; }
  const own = (s) => s === sessionKey || (typeof s === "string" && s.startsWith(`${sessionKey}-rerun`) && /^\d+$/.test(s.slice(`${sessionKey}-rerun`.length)));
  const byTask = new Map();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if ((!ofRun && !own(row?.session)) || typeof row.task !== "string" || !row.task.trim() || !isResearchAnswer(row.text)) continue;
    byTask.delete(row.task);   // the latest answer to a question takes the place of an earlier one
    byTask.set(row.task, { task: row.task, text: row.text, ts: String(row.ts ?? "") });
  }
  return [...byTask.values()].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

/** The file a later attempt is handed, in the run folder, where the artifact search reaches and `_driver/` is not. */
export const RESEARCH_ANSWERS_MD = "research-answers.md";

// ── A LATER REVIEW IS HANDED THE RESEARCH THE RUN OBTAINED AFTER THE FULL REVIEW ──────────────────────────────────────
//
// Research answers count as an exclusion's evidence where its ground depends on them (ruled 2026-10-30), and no record
// links an answer to an exclusion: an answer names a question, never a record. So the later review is handed every
// answer the run did not hold when the full review's list was built, and judges the connection itself. On the test
// machine, 3 of 19 reviewed runs obtained research after the review began: 1, 2 and 36 answers, the largest about 60,000
// characters. So they go to a file in the run folder, as a later attempt's do, and the message says how many.
export const RESEARCH_AFTER_REVIEW_MD = "research-after-review.md";

/**
 * Every research answer the run holds, one per exact question (the latest), oldest first, leaving out the sessions
 * `except` names before the latest is chosen. [] when there are none, or no record. IMPURE (reads the record).
 * @returns {{ task: string, text: string, ts: string, session: string|null }[]}
 */
export function runResearchAnswers(runDir, { except = () => false } = {}) {
  if (!runDir) return [];
  const byTask = new Map();
  for (const row of rows(driverDir(runDir, RESEARCH_ANSWERS_FILE))) {
    if (except(row?.session) || typeof row?.task !== "string" || !row.task.trim() || !isResearchAnswer(row.text)) continue;
    byTask.delete(row.task);
    byTask.set(row.task, { task: row.task, text: row.text, ts: String(row.ts ?? ""), session: row.session ?? null });
  }
  return [...byTask.values()].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

/**
 * WHAT THE RUN'S FULL REVIEW WAS ACTUALLY SENT, read from the run's own record of its dispatch. The review's attempt rows
 * (`_driver/narrative-refutation.jsonl`) name each message file and its sha; a message is kept under that name, or as
 * `<name>.prev-<sha>` once a later dispatch replaced it. The attempt read is the one whose output the run kept: the last
 * full-review attempt that did not fail (never a later review's follow-up), or, when that was a resumed turn, which
 * composes no list, the full-review dispatch it resumed.
 *
 * Returns `{ state, count, why }`: `handed` with the count its research line named; `handed none` when its message named
 * no research file (a review composed before the hand-off); `not reconstructable` when there is no kept attempt, or its
 * message is not kept, so what it was sent cannot be shown. Read only from the record: never inferred by time. PURE but
 * for reads.
 */
export function fullReviewHandOffOnRecord(runDir) {
  const composing = new Set(["fresh", "corrective", "fresh-escalation", "fresh-total-defect"]);
  const own = rows(driverDir(runDir, "narrative-refutation.jsonl")).filter((r) => r?.dispatch?.kind && r.dispatch.kind !== "followup");
  const keptAt = own.findLastIndex((r) => !r.fail);
  if (keptAt < 0) return { state: "not reconstructable", count: null, why: "the run keeps no full-review attempt whose output it kept" };
  const row = own.slice(0, keptAt + 1).findLast((r) => composing.has(r.dispatch.kind) && r.dispatch.sha && r.dispatch.file);
  if (!row) return { state: "not reconstructable", count: null, why: "the run keeps no record of the dispatch that composed the kept full review" };
  const kept = join(runDir, row.dispatch.file);
  const sha = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 12);
  let text = null;
  for (const f of [kept, `${kept}.prev-${row.dispatch.sha}`]) {
    try { const buf = readFileSync(f); if (sha(buf) === row.dispatch.sha) { text = buf.toString("utf8"); break; } } catch { /* not kept under this name */ }
  }
  if (text == null) return { state: "not reconstructable", count: null, why: `the full review's message (${row.dispatch.file}, sha ${row.dispatch.sha}) is not kept` };
  const m = text.match(/THE WRITER'S RESEARCH: this run holds the answers? to (\d+) research questions? asked before this review/);
  // The keys this dispatch recorded at the hand-off, on a run from the build that records them (handedResearchOnRecord).
  const recorded = row.dispatch.handed?.[RESEARCH_ANSWERS_MD] ?? null;
  if (m) return { state: "handed", count: Number(m[1]), why: `the full review's message named ${m[1]} answer(s)`, recorded };
  // NONE ONLY WHEN THE MESSAGE NAMES NO RESEARCH FILE AT ALL: a message that names the file in a line this does not read
  // (a later wording) is not a message that handed none.
  if (text.includes(RESEARCH_ANSWERS_MD)) return { state: "not reconstructable", count: null, why: `the full review's message names ${RESEARCH_ANSWERS_MD} in a line whose count cannot be read` };
  return { state: "handed none", count: 0, why: "the full review's message named no research file" };
}

/**
 * AN ARM THAT REPRODUCES THE FULL REVIEW IS HANDED WHAT THE FULL REVIEW WAS HANDED, AND ONLY WHAT CAN BE SHOWN. Every review
 * since the writer's research was handed to reviews gets the answers the run held when its message was built
 * (stage-dispatch.mjs writerExclusionBlock); a review composed before that got none, although its record of the full
 * review still lists the answers the run held, for the reviews after it. So the record is never the evidence:
 *   - what the full review was sent is read from its own kept message (fullReviewHandOffOnRecord);
 *   - when it was sent answers, the arm is handed the answers the run's record of that review lists
 *     (`review-exclusions-full.json`, `research`), and only when they are exactly as many as the message named;
 *   - when it was sent none, the arm is handed none;
 *   - when that cannot be shown (no kept message, a record without the list, a count that does not match), the arm is
 *     handed none and the result says the input is not reconstructable, so a comparison never gains research its control
 *     did not have. Nothing is inferred by time.
 * Returns `{ answers, state, why }`; `state` is `handed`, `handed none` or `not reconstructable`. IMPURE: writes the arm's
 * `_driver/research-answers.jsonl` only when it hands answers.
 */
export function keepAnswersTheFullReviewHeld(runDir, armDir, full, { except = () => false } = {}) {
  const sent = fullReviewHandOffOnRecord(runDir);
  if (sent.state !== "handed") return { answers: 0, state: sent.state, why: sent.why };
  // THE KEYS RECORDED AT THE HAND-OFF FIRST, on a run from the build that records them; the record of the full review
  // only where they were not recorded, under the same count gate below.
  const rec = sent.recorded;
  if (rec && (rec.unmatched || !Array.isArray(rec.keys) || rec.keys.length !== sent.count))
    return { answers: 0, state: "not reconstructable", why: `${sent.why}; its dispatch recorded ${Array.isArray(rec.keys) ? rec.keys.length : 0} of them${rec.unmatched ? `, ${rec.unmatched} unmatched` : ""}` };
  if (!rec && !Array.isArray(full?.research)) return { answers: 0, state: "not reconstructable", why: `${sent.why}, and the run's record of the full review lists no answers to say which` };
  const had = new Set(rec ? rec.keys : full.research);
  const kept = rows(driverDir(runDir, RESEARCH_ANSWERS_FILE)).filter((row) => had.has(researchAnswerKey(row)));
  const p = driverDir(armDir, RESEARCH_ANSWERS_FILE);
  if (kept.length) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(`${p}.tmp`, kept.map((row) => JSON.stringify(row)).join("\n") + "\n");
    renameSync(`${p}.tmp`, p);
  }
  const n = kept.length ? runResearchAnswers(armDir, { except }).length : 0;
  if (n !== sent.count) {
    rmSync(p, { force: true });
    return { answers: 0, state: "not reconstructable", why: `${sent.why}; the run's record yields ${n}` };
  }
  return { answers: n, state: "handed", why: sent.why };
}

// ── WHICH ANSWERS A TURN WAS HANDED, RECORDED AT THE HAND-OFF ───────────────────────────────────────────────────────
//
// A turn is handed the run's research as a file in the run folder (`research-answers.md`, and for a later review
// `research-after-review.md`), rewritten by every pass, and its message names only how many. So nothing kept said which
// answers a pass was handed, and an arm reproducing it could only guess, by time. Each dispatch now records, beside its
// kept message, the keys of the answers in each file its message names: read from the file as the turn is about to read
// it, each line matched to the answer it was written from. Recording only: the message and the file are unchanged.

const HANDED_FILES = () => [RESEARCH_ANSWERS_MD, RESEARCH_AFTER_REVIEW_MD];

/**
 * `{ [file]: { count, keys, unmatched } }` for each research file `message` names that is in the run folder, or null when it
 * names none. `keys` are the answers' `researchAnswerKey`s in the file's order; `unmatched` counts lines no kept answer
 * writes (a file the record cannot vouch for). IMPURE (reads).
 */
export function handedResearchOnRecord(runDir, message) {
  const text = String(message ?? "");
  const named = HANDED_FILES().filter((f) => text.includes(f));
  if (!runDir || !named.length) return null;
  const kept = rows(driverDir(runDir, RESEARCH_ANSWERS_FILE)).filter((r) => typeof r?.task === "string" && isResearchAnswer(r.text));
  const out = {};
  for (const f of named) {
    let lines;
    try { lines = readFileSync(join(runDir, f), "utf8").split("\n").filter((l) => l.trim()); } catch { continue; }
    const keys = [];
    let unmatched = 0;
    lines.forEach((line, i) => {
      const hit = kept.findLast((r) => researchAnswerLine(i + 1, r) === line);
      if (hit) keys.push(researchAnswerKey(hit)); else unmatched++;
    });
    out[f] = { count: lines.length, keys, unmatched };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * AN ARM THAT REPRODUCES A LATER WRITER ATTEMPT IS HANDED WHAT THAT PASS WAS HANDED, AND ONLY WHAT CAN BE SHOWN.
 *   - The pass: the run log's last kept stage event for `label` under `trigger`, and its attempt row by the dispatch sha
 *     (or, for a kept resumed turn, the dispatch it resumed). Never the latest file of that name.
 *   - What it was sent: that dispatch's kept message (by its sha, or its `.prev-<sha>` copy). Its research line names
 *     the count; with no line, it was handed none.
 *   - Which answers: only the keys that dispatch recorded at the hand-off (handedResearchOnRecord), and only when they are
 *     exactly as many as the message named and every line matched. Never by time.
 *   - Otherwise none, and `not reconstructable`.
 * Returns `{ answers, state, why }` with the 1679 names (`handed`, `handed none`, `not reconstructable`). IMPURE: writes the
 * arm's `_driver/research-answers.jsonl` only when it hands answers.
 */
export function keepAnswersThePassHeld(runDir, armDir, { label, passTrigger = "fresh" } = {}) {
  const nr = (why) => ({ answers: 0, state: "not reconstructable", why });
  let ev = null;
  try {
    for (const line of readFileSync(paths(runDir).run, "utf8").split("\n")) {
      if (!line.includes('"dispatchSha"')) continue;
      try { const r = JSON.parse(line); if (r?.event === "stage" && r.stage === label && (r.trigger ?? "fresh") === passTrigger && r.ok === true && r.dispatchSha) ev = r; } catch { /* torn */ }
    }
  } catch { /* no run log */ }
  if (!ev) return nr(`the run keeps no ${label} pass under "${passTrigger}" whose output it kept`);
  const attempts = rows(driverDir(runDir, `${label}.jsonl`));
  const at = attempts.findLastIndex((r) => r?.dispatch?.sha === ev.dispatchSha);
  if (at < 0) return nr(`no ${label} attempt row names the kept pass's dispatch (sha ${ev.dispatchSha})`);
  const row = attempts.slice(0, at + 1).findLast((r) => r?.dispatch?.kind && !/^warm/.test(r.dispatch.kind) && r.dispatch.sha && r.dispatch.file);
  if (!row) return nr("the run keeps no record of the dispatch that composed the kept pass");
  const kept = join(runDir, row.dispatch.file);
  const sha = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 12);
  let text = null;
  for (const f of [kept, `${kept}.prev-${row.dispatch.sha}`]) {
    try { const buf = readFileSync(f); if (sha(buf) === row.dispatch.sha) { text = buf.toString("utf8"); break; } } catch { /* not kept under this name */ }
  }
  if (text == null) return nr(`the pass's message (${row.dispatch.file}, sha ${row.dispatch.sha}) is not kept`);
  const m = text.match(/RESEARCH THIS RUN HAS ALREADY ANSWERED: earlier stages or attempts of this run asked (?:(1) question|(\d+) questions)/);
  // None only when the message names no research file at all: one named in a line this does not read is not none.
  if (!m && text.includes(RESEARCH_ANSWERS_MD)) return nr(`the pass's message names ${RESEARCH_ANSWERS_MD} in a line whose count cannot be read`);
  if (!m) return { answers: 0, state: "handed none", why: "the pass's message named no research file" };
  const named = Number(m[1] ?? m[2]);
  const rec = row.dispatch.handed?.[RESEARCH_ANSWERS_MD];
  if (!rec || !Array.isArray(rec.keys)) return nr(`the pass's message named ${named} answer(s), and its dispatch recorded none of their keys`);
  if (rec.unmatched || rec.keys.length !== named) return nr(`the pass's message named ${named} answer(s); its dispatch recorded ${rec.keys.length} of them${rec.unmatched ? `, ${rec.unmatched} unmatched` : ""}`);
  const want = new Set(rec.keys);
  const chosen = rows(driverDir(runDir, RESEARCH_ANSWERS_FILE)).filter((r) => want.has(researchAnswerKey(r)));
  const p = driverDir(armDir, RESEARCH_ANSWERS_FILE);
  if (chosen.length) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(`${p}.tmp`, chosen.map((r) => JSON.stringify(r)).join("\n") + "\n");
    renameSync(`${p}.tmp`, p);
  }
  // The arm hands on what the writer's own selection makes of them: it must be the same answers, as many.
  const handed = researchAnswersFor(armDir, "arm", { ofRun: true }).map(researchAnswerKey);
  if (handed.length !== named || handed.some((k) => !want.has(k))) {
    rmSync(p, { force: true });
    return nr(`the pass's message named ${named} answer(s); the run's record yields ${handed.length}`);
  }
  return { answers: named, state: "handed", why: `the pass's message named ${named} answer(s), each recorded at the hand-off` };
}

/** One answer as two readings of the run compare it: its question and its text, so the same answer asked again is
 *  not a change. PURE. */
export const researchAnswerKey = ({ task, text }) => createHash("sha256").update(`${String(task ?? "").trim()}\u0000${String(text ?? "")}`).digest("hex").slice(0, 16);

/**
 * Write `answers` to `research-after-review.md` in the run folder, one question and its answer per line, and return
 * how many; with none, remove a file an earlier reading wrote. 0 when the file could not be written: a message must
 * never name a file that is not there. IMPURE.
 */
export function handResearchAfterReview(runDir, answers) { return handAnswersFile(runDir, RESEARCH_AFTER_REVIEW_MD, answers); }

/**
 * EVERY REVIEW IS HANDED THE WRITER'S RESEARCH (design, 2026-12-15): the answers the run holds when the review's message is
 * built, but for the review's own, written to `research-answers.md`, the file a later attempt of the writer is handed.
 * On a clearance only the writer and the review ask research questions, so what remains is the writer's. These answers
 * exist before the review starts: nothing obtained later reaches it. Returns how many; with none, removes a file an
 * earlier stage wrote, so the review is never left a file its message does not name. IMPURE.
 */
export function handReviewResearch(runDir, answers) { return handAnswersFile(runDir, RESEARCH_ANSWERS_MD, answers); }

/** The block line that names the review's file, or "" when it was handed none. Model-facing wording. PURE. */
export function reviewResearchHeldLine(n) {
  if (!(n > 0)) return "";
  // What the file holds, answered questions only, rather than what was asked (design, 2026-12-16).
  const holds = n === 1 ? "holds the answer to 1 research question asked before this review" : `holds the answers to ${n} research questions asked before this review`;
  return `THE WRITER'S RESEARCH: this run ${holds}. ${n === 1 ? "It is" : "They are"} in ${RESEARCH_ANSWERS_MD}, one question and its answer per line. `
    + "Where a claim about an owner rests on research, search the file for the owner's name with search_run_artifacts.";
}

function handAnswersFile(runDir, name, answers) {
  const p = join(runDir, name);
  try {
    if (!answers?.length) { rmSync(p, { force: true }); return 0; }
    writeFileSync(`${p}.tmp`, answers.map((a, i) => researchAnswerLine(i + 1, a)).join("\n") + "\n");
    renameSync(`${p}.tmp`, p);
    return answers.length;
  } catch { return 0; }
}

const oneLine = (s) => String(s ?? "").replace(/\s*\n\s*/g, " ").trim();

/** One question and its answer on one line, as the artifact search hands back a line: line breaks become spaces. PURE. */
export const researchAnswerLine = (n, { task, text }) => `Question ${n}: ${oneLine(task)} Answer ${n}: ${oneLine(text)}`;

/**
 * Hand a later attempt of the stage the answers its earlier attempts got: write them to `research-answers.md` in the run
 * folder, one question and its answer per line, and return how many. Nothing is written when there are none, and 0 is
 * returned when the file could not be written: a message must never name a file that is not there. IMPURE.
 */
export function handResearchAnswers(runDir, sessionKey, opts = {}) {
  const answers = researchAnswersFor(runDir, sessionKey, opts);
  if (!answers.length) return 0;
  try {
    const p = join(runDir, RESEARCH_ANSWERS_MD);
    writeFileSync(`${p}.tmp`, answers.map((a, i) => researchAnswerLine(i + 1, a)).join("\n") + "\n");
    renameSync(`${p}.tmp`, p);
  } catch { return 0; }
  return answers.length;
}

/**
 * The block a later attempt's message ends with, or "" when it was handed no answers. The model reads it, so its words
 * change only as model-facing wording does. PURE.
 */
export function researchAnsweredBlock(n) {
  if (!(n > 0)) return "";
  const asked = n === 1 ? "asked 1 question and got its answer" : `asked ${n} questions and got their answers`;
  return `RESEARCH THIS RUN HAS ALREADY ANSWERED: earlier stages or attempts of this run ${asked}. They are in ${RESEARCH_ANSWERS_MD}, `
    + "one question and its answer per line. Before you ask about a finding's owner and mark, search that file for the owner's name "
    + "with search_run_artifacts. Where one of them answers the same owner, mark, goods, territory and material time question, use its answer as "
    + "that finding's check, cite its URL and record it as you would a fresh one; ask only what none of them covers.";
}

// ── A REPLAY ANSWERS FROM THE RUN'S OWN RESEARCH, AND ASKS NOTHING NEW ────────────────────────────────────────────────
//
// A stage replayed offline in the experiment sandbox would send its research questions out again: a cost, and an
// answer that is not the one the run got. With `--research replay` the research server answers a question the run
// already asked from what the run got, and refuses a question it did not ask, sending nothing out. The sandbox says so
// in this marker; only the sandbox writes it, a run never does.
//
// THE ANSWERS IT REPLAYS SIT OUTSIDE THE ARM'S COPY. They were copied into it, under `_driver/`, and a stage's own
// commands may read `_driver/`. On a test replay of a crowded matter, 2026-10-28, a Codex writer read the file through
// its shell and asked 169 of the saved run's own later questions word for word, which the replay then answered: a
// first attempt that holds those answers is not a first attempt. So the run's answers are copied beside the arm, into
// `_experiments/_replay/<arm>/`, which no stage of the arm is granted, and the marker names that copy. It holds only
// while the engine keeps a stage's commands to its own folders: under Codex's sandbox bypass nothing does, and the
// experiment refuses a replay there.
export const RESEARCH_REPLAY_FILE = "research-replay.json";

/** Where an arm's replayed answers are kept: beside the arm's folder, never inside it. PURE. */
export const replayAnswersFile = (armDir) => join(dirname(armDir), "_replay", basename(armDir), RESEARCH_ANSWERS_FILE);

/** True when this run folder is a replay of a run's research. IMPURE (reads the marker). */
export const researchReplayOn = (runDir) => Boolean(runDir) && existsSync(driverDir(runDir, RESEARCH_REPLAY_FILE));

/** The answers file a replay answers from, as its marker names it, or null: then it answers nothing. IMPURE. */
export function replayAnswersFrom(runDir) {
  try {
    const from = readJson(driverDir(runDir, RESEARCH_REPLAY_FILE))?.answersFrom;
    return typeof from === "string" && from.trim() ? from : null;
  } catch { return null; }
}

/**
 * The latest answer in the answers file `file` to exactly this question, whichever stage of the run asked it, or null.
 * The question is matched as written, trimmed at its ends: a question worded differently is a new question. IMPURE.
 */
export function savedResearchAnswer(file, task) {
  const want = typeof task === "string" ? task.trim() : "";
  if (!file || !want) return null;
  let raw = "";
  try { raw = readFileSync(file, "utf8"); } catch { return null; }
  let found = null;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (typeof row?.task !== "string" || row.task.trim() !== want || !isResearchAnswer(row.text)) continue;
    if (!found || String(row.ts ?? "") >= String(found.ts ?? "")) found = { task: row.task, text: row.text, ts: String(row.ts ?? ""), session: row.session ?? null };
  }
  return found;
}

// ── A "NO RESULT" NAMES THE COMPLETED QUESTION IT RESTS ON ─────────────────────────────────────────────────────────────
//
// A no-result is a claim about one question, so it is joined to that question: the writer names the research question
// whose completed answer returned it, and the record looks for a completed answer to that question among the ones this
// writer holds. A successful search about one owner never makes a failed one about another look successful. The code
// checks that the question completed; what its answer supports is the model's to judge.
//
// WHAT THE WRITER HOLDS: the answers it was handed (research-answers.md: earlier stages and attempts), and the questions
// its own stage's sessions completed, as the research log records them, a replayed answer among them. Its sessions are
// one base key and the retries the gateway mints from it, `-rerun<n>`, chained when a correction resumes a retry: the
// correction after the review counts the main pass's answers, and the main pass's a retry's. A bank of saved answers it
// was neither handed nor given by the tool is not held: a replay's copy carries the whole run's answers, its own stage's
// later answers among them, and those are not evidence already held.

/** A question as the join reads it: whitespace folded, enclosing quotes and closing punctuation dropped, case ignored. PURE. */
export const questionKey = (q) => String(q ?? "").replace(/\s+/g, " ").trim()
  .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, "").replace(/[\s.?!]+$/, "").toLowerCase();

const lines = (p) => { try { return readFileSync(p, "utf8").split("\n"); } catch { return []; } };
const rows = (p) => lines(p).flatMap((l) => { if (!l.trim()) return []; try { return [JSON.parse(l)]; } catch { return []; } });

/** Whether two session keys are one stage's: the same key once every `-rerun<n>` the gateway added is taken off. PURE. */
export const sameStageSession = (a, b) => {
  const base = (s) => String(s ?? "").replace(/(-rerun\d+)+$/, "");
  return Boolean(a) && Boolean(b) && typeof a === "string" && typeof b === "string" && base(a) === base(b);
};

/**
 * The research questions this writer holds a completed answer to, keyed by `questionKey`, each with its question as asked,
 * its answer where the run kept it, and `from`: "handed" or "asked". `sessionKey` is the writer's session, and every
 * session of its stage counts (`sameStageSession`). With no session, only what was handed is held. null when there is no
 * run. IMPURE.
 *
 * The map also says, in its `unreadable` property, how many of its stage's research calls had a record that could not be
 * read (research-records.mjs). None of them is held: a call whose record cannot be read is not a completed one, and is
 * never read as a search that found nothing.
 */
export function heldResearchAnswers(runDir, sessionKey = null) {
  if (!runDir) return null;
  const held = new Map();
  const put = (question, answer, from) => { const k = questionKey(question); if (k && !held.has(k)) held.set(k, { question: oneLine(question), answer, from }); };
  for (const l of lines(join(runDir, RESEARCH_ANSWERS_MD))) {
    const m = l.match(/^Question (\d+): (.*?) Answer \1: (.*)$/);
    if (m && isResearchAnswer(m[3])) put(m[2], m[3], "handed");
  }
  const own = (s) => sameStageSession(s, sessionKey);
  const kept = rows(driverDir(runDir, RESEARCH_ANSWERS_FILE));
  for (const r of kept) if (own(r?.session) && typeof r.task === "string" && isResearchAnswer(r.text)) put(r.task, oneLine(r.text), "asked");
  // A replayed answer is the run's own, read from the copy of its answers the replay's marker names, outside the arm.
  const replayFrom = replayAnswersFrom(runDir);
  let unreadable = 0;
  for (const row of rows(paths(runDir).readingLog)) {
    const call = researchCall(row);
    if (!call || !own(call.session)) continue;
    if (!call.known) { unreadable++; continue; }
    if (!call.ok || call.kind !== "question") continue;
    const text = (call.replay && replayFrom ? savedResearchAnswer(replayFrom, call.question)?.text : null)
      ?? kept.filter((x) => typeof x?.task === "string" && x.task.trim() === call.question.trim() && isResearchAnswer(x.text)).pop()?.text ?? null;
    put(call.question, text == null ? null : oneLine(text), "asked");
  }
  Object.defineProperty(held, "unreadable", { value: unreadable, enumerable: false });
  return held;
}

// The correction a writer is sent for a use check, after the ruled sentence for a search that did not answer (design,
// 2026-10-28), word for word. It corrects what depends on the finding as well as the finding, so it never says to leave
// the narrative as it is. Model-facing: it changes only as model-facing wording does.
export const RESEARCH_CORRECTION = "Correct the affected findings and any narrative, answers, actions or conclusions that depend on them. "
  + "If the driver already holds an accepted record, use record_synthesis to send only the corrected findings, affected narrative "
  + "sections and changed registers. Otherwise complete the initial recording with the corrected values. Preserve unaffected work.";

/** How many questions the answers file `file` answers: the experiment refuses a replay with nothing to replay. IMPURE. */
export function savedResearchCount(file) {
  let raw = "";
  try { raw = readFileSync(file, "utf8"); } catch { return 0; }
  const tasks = new Set();
  for (const line of raw.split("\n")) {
    try { const row = JSON.parse(line); if (typeof row?.task === "string" && row.task.trim() && isResearchAnswer(row.text)) tasks.add(row.task.trim()); }
    catch { /* a torn line answers nothing */ }
  }
  return tasks.size;
}

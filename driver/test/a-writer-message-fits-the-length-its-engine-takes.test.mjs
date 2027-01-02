// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A WRITER MESSAGE FITS THE LENGTH ITS ENGINE TAKES.
//
// Codex refuses an opening message longer than a fixed number of characters before any model call, so a writer message
// over it fails every attempt alike. The writer's decisions block is bounded in estimated tokens, and the rest of its
// message, its manuals and the owner checks among them, is not. So where the engine declares a limit and the message would
// reach it longer, less a reserve for a later attempt's corrective text, the block is shortened by the difference, with the
// same tiers and the same searchable record the token bound uses. An engine that declares no limit, and a message within
// one, are sent exactly what was composed. Every owner, mark and record here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { paths, STAGES } from "../stages.mjs";
import { messageCtxFor } from "../pipeline.mjs";
import { composeDispatchExtra } from "../dispatch-extras.mjs";
import { writerDecisions, writerDecisionsPlan, WRITER_REFERENCES_FILE } from "../concern-record-run.mjs";
import { fitWriterMessage, openingMessageLength, WRITER_RETRY_RESERVE_CHARS } from "../stage-dispatch.mjs";
import { openaiAgentEngine, CODEX_INPUT_CHAR_LIMIT } from "../engine/openai-agent.mjs";
import { anthropicAgentEngine } from "../engine/anthropic-agent.mjs";
import { inlineManuals } from "../manuals-inline.mjs";
import { config } from "../driver.config.mjs";
import { pinEnv } from "../../shared/env-aliases.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MOCK = join(HERE, "mock-codex.mjs");

const SYL = ["ka", "lo", "mi", "ren", "tas", "vo", "qui", "zel", "pra", "dun", "sil", "bor", "nev", "quo", "ta", "mar"];
const word = (n) => { let s = "", k = n + 7; for (let i = 0; i < 3; i++) { s += SYL[k % SYL.length]; k = Math.floor(k / 16) + i * 5 + 3; } return s[0].toUpperCase() + s.slice(1); };
const PROSE = [
  "The goods of this filing sit apart from the client's software, the marks differ in their first element, and nothing joins this owner to any use in the market.",
  "It is a live filing in the ordered class, and the owner holds a family of marks on the same root, so a challenge on the earlier date is the risk to weigh.",
  "The owner's own shop sells the goods under the mark in the country ordered, so use is shown and a claim of non-use would not hold.",
  "There is no sign of use, the filing lapsed and the owner did not cure it, so it does not stand in the way.",
];
const prose = (i, words) => { const out = []; let n = 0, k = i; while (n < words) { const s = PROSE[k++ % PROSE.length]; out.push(s); n += s.split(" ").length; } return out.join(" "); };

function concern(i, finding, words) {
  const recs = [{ id: "r1", uri: `/mark/xx/IV${String(i).padStart(7, "0")}`, why: "by-name", status: "Registered", trademark: `${word(i).toUpperCase()} ${word(i * 3).toUpperCase()}` }];
  return { concernKey: `owner:${word(i).toLowerCase()}-${i}`, owner: { name: `${word(i)} ${word(i + 1)} Holdings`, aliases: [], identified: "register" },
    evidence: { pages: [], records: recs, groups: [] }, riskSignal: null, contrary: [], coverage: [], flags: [], writer: null, review: null,
    decision: finding
      ? { outcome: "finding", band: i % 2 ? "High" : "Medium", changesAdvice: { value: i % 3 !== 0, why: prose(i + 1, 30) }, reasons: prose(i, words), against: [] }
      : { outcome: "set-aside", changesAdvice: { value: false, why: prose(i + 1, 12) }, reasons: prose(i, Math.ceil(words / 4)), against: [] } };
}
const recordOf = ({ findings, setAside, words }) => ({ schema: "concern-record/test", scale: ["Low", "Medium", "High"], forms: [],
  run: { nameAssessment: "invented", coverageJudgement: { sufficient: true, reason: "invented" }, overallPosition: { third_party_rights: { read: "invented", token: "moderate" } } },
  concerns: Array.from({ length: findings + setAside }, (_, i) => concern(i, i < findings, words)), history: [] });

/** A run folder holding an invented record and, when asked, invented owner checks with answers; and a composer of its writer message. */
function writerRun(t, shape, { ownerChecks = 0 } = {}) {
  const runDir = mkdtempSync(join(tmpdir(), "writer-fit-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  mkdirSync(join(runDir, "_driver"), { recursive: true });
  const P = paths(runDir);
  const record = recordOf(shape);
  writeFileSync(P.concernRecord, JSON.stringify(record));
  if (ownerChecks) {
    mkdirSync(join(runDir, "research"), { recursive: true });
    const checks = Array.from({ length: ownerChecks }, (_, i) => {
      writeFileSync(join(runDir, "research", `owner-check-${i}.md`), prose(i, 300));
      return { owner: `${word(i)} ${word(i + 1)} Holdings`, filingMarks: [{ mark: word(i).toUpperCase() }], recordIds: [`r${i + 1}`], ok: true,
        query: `Does ${word(i)} ${word(i + 1)} Holdings use its mark for software in the ordered country?`, ts: "2027-01-01T00:00:00Z",
        service: "perplexity", preset: "owner", payloadFile: `owner-check-${i}.md`, source: `https://example.com/${word(i).toLowerCase()}` };
    });
    writeFileSync(P.ownerChecks, JSON.stringify({ checks }));
  }
  const ctx = { run: { slug: "invented-run", codename: "amber-fox" }, paths: P, job: {}, customerUnknown: false, profile: null, intakeAsks: [],
    enforcerSignals: null, framework: null, jxAim: null, registerOnly: false, crowdContext: null, dispatchBlocks: {} };
  ctx.concernDecisions = writerDecisions(P, record);
  // As the dispatch composes it: the stage's message, then the driver's blocks (the owner checks among them) as its extra.
  const extra = composeDispatchExtra("synthesis", ctx).text;
  const compose = () => String(STAGES.synthesis.message(messageCtxFor("synthesis", ctx))) + (extra ? `\n\n${extra}` : "");
  return { runDir, P, record, ctx, compose };
}
const rowsOf = (P, event) => { try { return readFileSync(P.run, "utf8").split("\n").filter((l) => l.includes(`"${event}"`)).map((l) => JSON.parse(l)); } catch { return []; } };
const decisionFiles = (runDir) => readdirSync(runDir).filter((f) => /^concern-decisions(-\d+)?\.md$/.test(f)).sort();
const capped = (limit) => ({ name: "invented-capped-engine", inputCharLimit: limit, usesSkillsDir: true });
const SMALL = { findings: 30, setAside: 20, words: 260 };

test("Codex declares the longest opening message it takes, and the Claude adapter declares none", () => {
  assert.equal(openaiAgentEngine.inputCharLimit, CODEX_INPUT_CHAR_LIMIT);
  assert.equal(CODEX_INPUT_CHAR_LIMIT, 1_048_576);
  assert.equal(anthropicAgentEngine.inputCharLimit, undefined);
});

test("without a character bound the writer's block is exactly what the token budget makes, at every tier", () => {
  const record = recordOf(SMALL);
  const tiers = new Set();
  for (const budget of [60_000, 25_000, 22_000, 15_000, 800]) {
    const plain = writerDecisionsPlan(record, { budget });
    assert.deepEqual(writerDecisionsPlan(record, { budget, maxChars: null }), plain, `budget ${budget}`);
    assert.deepEqual(writerDecisionsPlan(record, { budget, maxChars: plain.text.length }), plain, `budget ${budget}, a bound it already meets`);
    tiers.add(plain.tier);
  }
  assert.equal(tiers.size, 5, `the budgets reach ${tiers.size} tiers`);
});

test("a message within the engine's limit is sent exactly as composed, and nothing is written for it", (t) => {
  const { runDir, P, ctx, compose } = writerRun(t, SMALL);
  const composed = compose();
  const filesBefore = decisionFiles(runDir), block = ctx.concernDecisions;
  const limit = openingMessageLength(composed, capped(0)) + WRITER_RETRY_RESERVE_CHARS;
  assert.equal(fitWriterMessage(composed, { ctx, P, engine: capped(limit), compose }), composed);
  assert.equal(fitWriterMessage(composed, { ctx, P, engine: openaiAgentEngine, compose }), composed);
  assert.equal(ctx.concernDecisions, block);
  assert.deepEqual(decisionFiles(runDir), filesBefore);
  assert.equal(rowsOf(P, "writer-message-fitted").length, 0);
});

test("an engine that declares no limit is sent the message as composed, however long", (t) => {
  const { P, ctx, compose } = writerRun(t, SMALL);
  const composed = compose(), block = ctx.concernDecisions;
  assert.equal(fitWriterMessage(composed, { ctx, P, engine: anthropicAgentEngine, compose }), composed);
  assert.equal(fitWriterMessage(composed, { ctx, P, engine: null, compose }), composed);
  assert.equal(ctx.concernDecisions, block);
  assert.equal(rowsOf(P, "writer-message-fitted").length, 0);
});

test("over the limit, the block is shortened by the difference, and every decision is still found by its reference", (t) => {
  const { runDir, P, record, ctx, compose } = writerRun(t, SMALL);
  const composed = compose(), block = ctx.concernDecisions;
  const before = openingMessageLength(composed, capped(0));
  const engine = capped(before - 20_000 + WRITER_RETRY_RESERVE_CHARS);
  const sent = fitWriterMessage(composed, { ctx, P, engine, compose });
  assert.notEqual(sent, composed);
  assert.ok(openingMessageLength(sent, engine) <= engine.inputCharLimit - WRITER_RETRY_RESERVE_CHARS, "the message still reaches past the limit");
  assert.ok(ctx.concernDecisions.length < block.length && ctx.concernDecisions.length >= block.length - 40_000, "the block was not shortened by about the difference");
  assert.equal(compose(), sent, "a later fresh attempt is not composed from the shortened block");
  const [fit] = rowsOf(P, "writer-message-fitted");
  assert.equal(fit.fits, true); assert.equal(fit.reserveKept, true); assert.equal(fit.composedChars, before);
  assert.ok(rowsOf(P, "writer-decisions-shortened").some((r) => Number.isInteger(r.maxChars) && r.sentChars <= r.maxChars));
  // Every decided concern keeps one reference, and the record's files hold it whole on a line led by that reference.
  const table = JSON.parse(readFileSync(join(runDir, "_driver", WRITER_REFERENCES_FILE), "utf8"));
  const lines = decisionFiles(runDir).flatMap((f) => readFileSync(join(runDir, f), "utf8").split("\n"));
  for (const c of record.concerns) {
    const ref = `[d${table[c.concernKey]}]`;
    assert.ok(Number.isInteger(table[c.concernKey]), `${c.concernKey} has no reference`);
    assert.ok(lines.some((l) => l.startsWith(`${ref} `) && l.includes(`[${c.concernKey}]`)), `${c.concernKey} is not in the record under ${ref}`);
  }
});

test("where even the shortest block leaves the message too long, the run log says so and the message goes as it stands", (t) => {
  const { P, ctx, compose } = writerRun(t, SMALL);
  const composed = compose();
  const engine = capped(WRITER_RETRY_RESERVE_CHARS + 1_000);
  const sent = fitWriterMessage(composed, { ctx, P, engine, compose });
  assert.equal(typeof sent, "string");
  assert.ok(sent.length < composed.length, "the shortest block was not taken");
  const [fit] = rowsOf(P, "writer-message-fitted");
  assert.equal(fit.fits, false); assert.equal(fit.reserveKept, false); assert.equal(fit.engine, "invented-capped-engine");
});

test("a writer message over Codex's own limit reaches it within the limit", (t) => {
  const { P, ctx, compose } = writerRun(t, { findings: 260, setAside: 120, words: 420 }, { ownerChecks: 150 });
  const composed = compose();
  assert.ok(openingMessageLength(composed, openaiAgentEngine) > CODEX_INPUT_CHAR_LIMIT, "the invented order does not reach past the limit");
  const sent = fitWriterMessage(composed, { ctx, P, engine: openaiAgentEngine, compose });
  assert.ok(openingMessageLength(sent, openaiAgentEngine) <= CODEX_INPUT_CHAR_LIMIT - WRITER_RETRY_RESERVE_CHARS);
  assert.equal(fitWriterMessage(composed, { ctx: { ...ctx }, P, engine: anthropicAgentEngine, compose }), composed, "the Claude message changed");
});

test("the length measured is the length of the input the Codex adapter sends", async (t) => {
  const { runDir, compose } = writerRun(t, SMALL);
  const message = compose();
  const log = join(runDir, "calls.jsonl");
  mkdirSync(join(runDir, "_driver"), { recursive: true });
  const env = { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: MOCK, CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-test", MOCK_CODEX_CALL_LOG: log };
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; pinEnv(process.env, k, env[k]); }
  try {
    // As the gateway hands it: the manuals inlined, with the stage's skills folder and resolver.
    const wire = inlineManuals(message, { resolve: (rel) => config.resolveSkillPath(rel), skillsDir: config.skillsDir });
    await openaiAgentEngine.runTurn({ message: wire.text, model: "haiku", thinking: "low", timeoutSec: 30, runDir, skillsDir: config.skillsDir,
      resolveSkill: (rel) => config.resolveSkillPath(rel), streamFile: join(runDir, "_driver", "stream.jsonl") });
  } finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else pinEnv(process.env, k, saved[k]); } }
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((c) => typeof c.wire === "string" && c.wire.length);
  assert.ok(calls.length >= 1, "the stand-in recorded no input");
  assert.equal(calls.at(-1).wire.length, openingMessageLength(message, openaiAgentEngine));
});

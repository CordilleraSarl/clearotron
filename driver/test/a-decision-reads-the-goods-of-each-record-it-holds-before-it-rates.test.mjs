// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A DECISION READS THE GOODS OF EACH RECORD IT HOLDS BEFORE IT RATES.
//
// A decision could rate a concern on one of its records while the others it held went unread, and a record served in parts
// counted as read once its first part was opened, though that part can hold the goods in other languages and none of the
// English. A record's goods are now read when they reached the decision whole: the record's goods view, which serves its
// goods in the order's classes, each statement whole, in English where the record holds English, with what the record says
// beside them, every part of the view; or the whole record, every part of it. A concern owes that reading for each live
// record it holds, as a group owes it for the records its lines do not show. Missing text is said as missing, never read
// as the filing's absence, and a record the run truly lacks is still named under `open` and decided on what is held.
// Every record, mark and owner below is invented, and the reading log is written by the real record tool.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { buildConcernRecord, applyReview } from "../concern-record.mjs";
import { concernRecordForDecision, decisionReading, recordConcernDecisionsCall } from "../concern-record-run.mjs";
import { codexBandAnswerChars, codexToolAnswerBytes } from "../engine/mcp/codex-config.mjs";
import { recordGoodsView } from "../record-goods.mjs";
/** A string made literal inside a regular expression, every special character escaped. */
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "..", "engine", "mcp", "band-server.mjs");
const DIRS = [];
test.after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

async function session(requests, env) {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
    child.stdout.setEncoding("utf8");
    const responses = {}; let buf = "";
    const want = new Set(requests.filter((r) => r.id != null).map((r) => r.id));
    const done = () => { try { child.kill("SIGKILL"); } catch { /* gone */ } resolve(responses); };
    const timer = setTimeout(done, 8000);
    child.stdout.on("data", (d) => {
      buf += d; let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        try { const m = JSON.parse(line); if (m.id != null) { responses[m.id] = m; want.delete(m.id); } } catch { /* not a reply */ }
      }
      if (!want.size) { clearTimeout(timer); done(); }
    });
    child.on("error", reject);
    for (const r of requests) child.stdin.write(JSON.stringify(r) + "\n");
  });
}
const INIT = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } };
const call = (id, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "band_record", arguments: args } });
const textOf = (r, id) => r[id]?.result?.content?.[0]?.text ?? "";
const isErr = (r, id) => r[id]?.result?.isError === true;
const ENV = (dir, extra = {}) => ({ CLEAROTRON_BAND_RUN_DIR: dir, CLEAROTRON_GATHER_SESSION_KEY: "clearotron-x-y-concern-decision",
  CLEAROTRON_GATHER_AGENT: "mailagent", CLEAROTRON_BAND_RESPONSE_CHARS: "4096", ...extra });
const readLog = (dir) => existsSync(driverDir(dir, "reading-log.jsonl"))
  ? readFileSync(driverDir(dir, "reading-log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];

const LANGUAGES = ["bg", "cs", "da", "de", "el", "es", "et", "fi", "fr", "hu", "it", "lt", "lv", "mt", "nl", "pl", "pt", "ro", "sk", "sl", "sv", "hr"];
const statement = (cls, lang, text) => ({ classes: [cls], language: lang, description: text });
const inEveryLanguage = (cls, english) => [statement(cls, "en", english), ...LANGUAGES.map((l) => statement(cls, l, `[${l}] ${english}`))];
const R = {
  // a long record, its goods in 23 languages, an exclusion inside its English goods and a disclaimer beside them
  big: "/mark/eu/2001", translated: "/mark/cn/2002", original: "/mark/jp/2003", otherClasses: "/mark/gb/2004",
  noField: "/mark/us/2005", missing: "/mark/eu/2006", lapsed: "/mark/eu/2007", noClass: "/mark/us/2008", longGoods: "/mark/eu/2009",
  notARecord: "/mark/eu/2010", other: "/mark/eu/2011",
};
const NINE = "Computer software for advertising and marketing, except software for playing games; downloadable publications";
const BODIES = {
  [R.big]: { markText: "QUILLAVEN", statusText: "Registered", owner: "Alder Fen Ltd", markDisclaimers: ["No claim is made to the word QUILL"],
    goodsServices: [...inEveryLanguage(9, NINE), ...inEveryLanguage(35, "Advertising; business management"), ...inEveryLanguage(41, "Training in design, excluding entertainment services")] },
  [R.translated]: { markText: "QUILLAVEN", statusText: "Registered", goodsServices: [{ classes: [9], language: "zh", description: "计算机软件", translation: "Computer software for printers", translation_language: "en" }] },
  [R.original]: { markText: "クィラベン", statusText: "Registered", goodsServices: [{ classes: [9], language: "ja", description: "電子計算機用プログラム" }] },
  [R.otherClasses]: { markText: "QUILLAVEN", statusText: "Registered", goodsServices: [{ classes: [35], language: "en", description: "Advertising" }] },
  [R.noField]: { markText: "QUILLAVEN", statusText: "Registered" },
  [R.lapsed]: { markText: "QUILLAVEN", statusText: "Expired", goodsServices: [{ classes: [9], language: "en", description: "Game controllers" }] },
  [R.noClass]: { markText: "QUILLAVEN", status: "Registered", goodsAndServices: "Computer peripherals, namely joysticks for flight simulators" },
  [R.longGoods]: { markText: "QUILLAVEN", statusText: "Registered", goodsServices: Array.from({ length: 10 }, (_, i) => statement(9, "en", `Invented goods line ${i}: ${"computer hardware for invented purposes ".repeat(15)}`)) },
  [R.other]: { markText: "QUILLAVEN", statusText: "Registered", goodsServices: [{ classes: [9], language: "en", description: "Printers" }] },
};

// One run folder: the band, the shape naming the ordered classes 9 and 41, the held records, and a concern record with an
// owner holding every record above, a group owing the long record's goods, and a second owner a join can take in.
function seed() {
  const dir = mkdtempSync(join(tmpdir(), "goods-before-rating-")); DIRS.push(dir);
  mkdirSync(driverDir(dir), { recursive: true }); mkdirSync(join(dir, "_records"), { recursive: true });
  const ids = Object.values(R);
  writeFileSync(join(dir, "register-named-band.json"), JSON.stringify({ enumerated: ids.map((record_id) => (
    { record_id, mark_text: "QUILLAVEN", classes: [9], status: record_id === R.lapsed ? "Expired" : "Registered", owner_name: record_id === R.other ? "Birch Moor Ltd" : "Alder Fen Ltd" })), crowds: [] }, null, 2));
  writeFileSync(paths(dir).bandShape, JSON.stringify({ in_scope_classes: ["41", "9"], floors: { in_class_identical_or_near: [] }, groups: [] }));
  const file = (uri) => join(dir, "_records", `${uri.split("/")[2]}-${uri.split("/")[3]}.json`);
  for (const [uri, body] of Object.entries(BODIES)) writeFileSync(file(uri), JSON.stringify({ _uri: uri, ...body }, null, 2));
  writeFileSync(file(R.notARecord), "this is not a record");
  const own = ids.filter((u) => u !== R.other);
  const record = buildConcernRecord({ scale: ["Low", "Manageable", "Medium", "High"],
    records: [...own.map((uri) => ({ uri, owner: "Alder Fen Ltd", why: "a", status: uri === R.lapsed ? "Expired" : "Registered" })),
      { uri: R.other, owner: "Birch Moor Ltd", why: "a", status: "Registered" }],
    groups: [{ groupId: "b", group: "b", owners: ["Cedar Holt Ltd"], recordIds: [R.big], lineKeys: ["line:owner:cedar holt ltd|quillaven"], goodsToRead: [R.big], reason: "the same word on other goods" }] });
  writeFileSync(paths(dir).concernRecord, JSON.stringify(record, null, 2) + "\n");
  return dir;
}
const concernOf = (dir, owner) => JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === `owner:${owner}`);
const ALDER = "alder fen ltd", BIRCH = "birch moor ltd";
const idOf = (dir, uri, owner = ALDER) => concernOf(dir, owner).evidence.records.find((r) => r.uri === uri).id;
const decide = (dir, extra = {}, owner = ALDER) => ({ concernKey: `owner:${owner}`, outcome: "finding", band: "Medium", reasons: "the same word on the client's goods, on both sides",
  changesAdvice: { value: true, why: "a registration covering the client's goods" }, for: concernOf(dir, owner).evidence.records.map((r) => r.id), ...extra });
const problemsOf = (dir, decision) => (recordConcernDecisionsCall(paths(dir), { decisions: [decision] }).refused ?? [])
  .filter((x) => x.concernKey === decision.concernKey).flatMap((x) => x.problems).join(" | ");
const owedRecords = (n, m, labels) => `${n} of the ${m} live register records this concern holds have not had their goods in the ordered classes read — read them with band_record {"record_ids": [their uris], "goods": true} before deciding; goods that come in parts are read alone, every part (${labels.join(", ")})`;

test("the goods view serves a long record's goods in the ordered classes, whole and in English, with what bears on them, in one piece", async () => {
  const dir = seed();
  const r = await session([INIT, call(2, { record_id: R.big, goods: true }), call(3, { record_id: R.big })], ENV(dir));
  const view = textOf(r, 2);
  assert.match(textOf(r, 3), /^\[band_record part 1\/\d+/, "guard: the whole record comes in parts at this answer size");
  assert.doesNotMatch(view, /^\[band_record goods part/, "the view came in parts");
  assert.ok(view.startsWith(`[goods of ${R.big} in the ordered classes 9, 41, from the record this run holds. The whole record, every language: band_record {"record_id": "${R.big}"}]`), view.slice(0, 200));
  assert.ok(view.includes(`class 9 — as registered, in English: ${NINE}`), "the class 9 statement is not whole, with its exclusion");
  assert.ok(view.includes("class 41 — as registered, in English: Training in design, excluding entertainment services"));
  assert.ok(!view.includes("Advertising; business management"), "a class outside the order was shown");
  assert.match(view, /Its other classes, not shown here: 35\./);
  assert.match(view, /44 other-language version\(s\) of the statements above are not shown here\./);
  assert.ok(!view.includes("[fr]"), "another language version was shown beside the English");
  assert.match(view, /Beside its goods, markDisclaimers: \["No claim is made to the word QUILL"\]/);
  assert.match(view, /mark: QUILLAVEN · owner: Alder Fen Ltd · status: Registered/);
  assert.ok(view.length < textOf(r, 3).length, "the view is not smaller than one part of the record");
  const row = readLog(dir).find((l) => l.args?.goods === true);
  assert.deepEqual([row.ok, row.goods_view, row.classes], [true, "listed", ["41", "9"]]);
});

test("a translation, goods held only in another language, goods only in other classes, no goods field and no class named are each said as such, and none is an absence", async () => {
  const dir = seed();
  const asked = [R.translated, R.original, R.otherClasses, R.noField, R.noClass];
  const r = await session([INIT, ...asked.map((record_id, i) => call(2 + i, { record_id, goods: true }))], ENV(dir));
  assert.match(textOf(r, 2), /class 9 — the provider's English translation of the statement as registered \(zh\): Computer software for printers/);
  assert.match(textOf(r, 3), /class 9 — as registered, in ja; the record holds no English for it: 電子計算機用プログラム/);
  assert.match(textOf(r, 4), /This record lists no goods in the ordered classes; it lists goods in class 35\./);
  assert.match(textOf(r, 5), /This record carries no goods field, so its goods are not held here\. That does not mean the register lists no goods\./);
  assert.match(textOf(r, 6), /no class named — as registered, in English: Computer peripherals, namely joysticks for flight simulators/);
  for (let i = 2; i <= 6; i++) assert.equal(isErr(r, i), false, textOf(r, i));
  assert.deepEqual(readLog(dir).map((l) => [l.ok, l.goods_view]), [[true, "listed"], [true, "listed"], [true, "none-in-classes"], [true, "no-field"], [true, "listed"]]);
  const reading = decisionReading(paths(dir));
  assert.equal(reading.unavailable, 0, "missing text was read as a record the run lacks");
  assert.equal(reading.goodsRead, 5);
});

test("a record the run lacks is answered exactly as it is alone, and stays a record the run lacks", async () => {
  const one = seed(), view = seed();
  const a = await session([INIT, call(2, { record_id: R.missing })], ENV(one));
  const b = await session([INIT, call(2, { record_id: R.missing, goods: true })], ENV(view));
  assert.equal(isErr(b, 2), true);
  assert.equal(textOf(b, 2), textOf(a, 2), "the goods view answered a missing record differently from the record alone");
  assert.deepEqual(readLog(view).map((l) => [l.ok, l.reason, l.args.goods]), [[false, "not-fetched", undefined]]);
  assert.equal(decisionReading(paths(view)).unavailable, 1);
});

test("a body that is not a record shows no goods, so it is not read until the whole record is", async () => {
  const dir = seed();
  const r = await session([INIT, call(2, { record_id: R.notARecord, goods: true })], ENV(dir));
  assert.match(textOf(r, 2), /could not be read as a record, so its goods are not shown here\. Open it whole/);
  const reading = decisionReading(paths(dir));
  assert.equal(reading.goodsRead, 0, "a view that showed no goods counted as read");
  assert.equal(reading.unavailable, 0, "a held document was called absent");
  await session([INIT, call(3, { record_id: R.notARecord })], ENV(dir));
  assert.equal(decisionReading(paths(dir)).goodsRead, 1);
});

test("a concern is owed the goods of each live record it holds: a first part does not count, a view in parts counts once every part is read, and a lapsed filing owes nothing", async () => {
  const dir = seed();
  const label = (uri, part = "") => `${idOf(dir, uri)} ${uri}${part}`;
  const live = [R.big, R.translated, R.original, R.otherClasses, R.noField, R.missing, R.noClass, R.longGoods, R.notARecord];
  // Nothing read: every live record is owed, by id and uri; the lapsed filing is not.
  let problems = problemsOf(dir, decide(dir));
  assert.ok(problems.includes(owedRecords(9, 9, live.map((u) => label(u)))), problems);
  assert.doesNotMatch(problems, new RegExp(R.lapsed));
  // The first part of the long record is not its goods read, and the refusal says what reached the step.
  const whole = await session([INIT, call(2, { record_id: R.big })], ENV(dir));
  const parts = Number(textOf(whole, 2).match(/^\[band_record part 1\/(\d+)/)?.[1]);
  problems = problemsOf(dir, decide(dir));
  assert.ok(problems.includes(`${label(R.big)} (1 of ${parts} parts of its record read)`), problems);
  // A batch of goods views: each arrives whole, except the one that comes in parts, which is left out to be read alone.
  const batch = [R.big, R.translated, R.original, R.otherClasses, R.noField, R.noClass, R.longGoods];
  const b = await session([INIT, call(3, { record_ids: batch, goods: true })], ENV(dir));
  // It is pointed to its goods view, never to the whole record.
  assert.ok(textOf(b, 3).endsWith(`[not read in this answer: ${R.longGoods}. Read the goods of each with band_record {"record_id": "<uri>", "goods": true}; goods that come in parts are read alone, every part]`), textOf(b, 3).slice(-300));
  problems = problemsOf(dir, decide(dir));
  assert.ok(problems.includes(owedRecords(3, 9, [label(R.missing), label(R.longGoods), label(R.notARecord)])), problems);
  // Read alone, part 1 of its view is not its goods read; part 2 completes it.
  const p1 = await session([INIT, call(4, { record_id: R.longGoods, goods: true })], ENV(dir));
  assert.match(textOf(p1, 4), /^\[band_record goods part 1\/2\./);
  assert.ok(problemsOf(dir, decide(dir)).includes(`${label(R.longGoods)} (1 of 2 parts of its goods read)`));
  await session([INIT, call(5, { record_id: R.longGoods, goods: true, part: 2 }), call(6, { record_id: R.notARecord }), call(7, { record_id: R.missing, goods: true })], ENV(dir));
  // What is left is the record the run lacks: named as such, and once named under `open` the decision stands.
  problems = problemsOf(dir, decide(dir));
  assert.equal(problems, `1 of the live register records this concern holds have no record body in this run, so band_record cannot read their goods — name each under \`open\` by its uri ({"what": "goods not read", "items": [their uris]}) and decide on what is held (${label(R.missing)})`);
  assert.equal(problemsOf(dir, decide(dir, { open: [{ what: "goods not read", items: [idOf(dir, R.missing)] }] })), "");
});

test("a whole record read alone counts as its goods read, and a re-decision keeps the reads made before it", async () => {
  const dir = seed();
  await session([INIT, call(2, { record_id: R.other })], ENV(dir));
  assert.equal(problemsOf(dir, decide(dir, {}, BIRCH)), "", "a whole single-part record read did not count");
  // The review returns the concern; decided again with no new read, its reading stands.
  const P = paths(dir);
  const back = applyReview(JSON.parse(readFileSync(P.concernRecord, "utf8")), [{ concernKey: `owner:${BIRCH}`, verdict: "returned", question: "is the owner's trade shown?" }]);
  writeFileSync(P.concernRecord, JSON.stringify(back.record, null, 2) + "\n");
  assert.equal(problemsOf(dir, decide(dir, {}, BIRCH)), "");
});

test("a group's record read at its first part only still owes its goods; its goods view settles it", async () => {
  const dir = seed();
  const answer = { concernKey: "group:b", outcome: "finding", band: "Low", reasons: "the same word on goods far from the client's", changesAdvice: { value: false, why: "other goods" },
    for: [JSON.parse(readFileSync(paths(dir).concernRecord, "utf8")).concerns.find((c) => c.concernKey === "group:b").evidence.groups[0].id] };
  const whole = await session([INIT, call(2, { record_id: R.big })], ENV(dir));
  const parts = Number(textOf(whole, 2).match(/^\[band_record part 1\/(\d+)/)?.[1]);
  assert.match(problemsOf(dir, answer), new RegExp(`1 of the 1 records whose whole goods its lines do not show have not had their goods in the ordered classes read .*\\(${escapeRe(R.big)} \\(1 of ${parts} parts of its record read\\)\\)`));
  await session([INIT, call(3, { record_id: R.big, goods: true })], ENV(dir));
  assert.equal(problemsOf(dir, answer), "");
});

test("a join that takes a concern in owes the goods of the records it holds", async () => {
  const dir = seed();
  const P = paths(dir);
  await session([INIT, call(2, { record_ids: Object.values(R).filter((u) => u !== R.other && u !== R.missing && u !== R.longGoods), goods: true }),
    call(3, { record_id: R.longGoods, goods: true }), call(4, { record_id: R.longGoods, goods: true, part: 2 }), call(5, { record_id: R.notARecord }), call(6, { record_id: R.missing })], ENV(dir));
  const join = { keys: [`owner:${BIRCH}`], reason: "one owner", shows: [{ key: `owner:${BIRCH}`, item: idOf(dir, R.other, BIRCH), ground: "same-owner-on-register" }],
    weighs: [{ key: `owner:${BIRCH}`, item: idOf(dir, R.other, BIRCH), side: "for" }] };
  const host = decide(dir, { join, open: [{ what: "goods not read", items: [idOf(dir, R.missing)] }] });
  const problems = (recordConcernDecisionsCall(P, { decisions: [host] }).refused ?? []).flatMap((x) => x.problems).join(" | ");
  assert.ok(problems.includes(`join takes in owner:${BIRCH}: ${owedRecords(1, 1, [`${idOf(dir, R.other, BIRCH)} ${R.other}`])}`), problems);
});

test("at codex's answer sizes, a batch of goods views stays inside them and records as read only what arrived whole", async () => {
  const dir = seed();
  const codex = { CLEAROTRON_BAND_RESPONSE_CHARS: String(codexBandAnswerChars({})), CLEAROTRON_TOOL_ANSWER_BYTES: String(codexToolAnswerBytes({})) };
  const batch = [R.big, R.translated, R.original, R.otherClasses, R.noField, R.noClass, R.longGoods];
  const r = await session([INIT, call(2, { record_ids: batch, goods: true })], ENV(dir, codex));
  const text = textOf(r, 2);
  assert.ok(text.length <= codexBandAnswerChars({}), `${text.length} characters`);
  assert.ok(Buffer.byteLength(JSON.stringify(text)) <= codexToolAnswerBytes({}));
  for (const uri of batch) assert.ok(text.includes(`[end of the goods of ${uri}]`), `${uri} did not arrive whole`);
  assert.equal(decisionReading(paths(dir)).goodsRead, batch.length);
});

test("a goods view breaks between statements, and a statement longer than a part says at the break that it continues", async () => {
  const dir = seed();
  const bodyLines = (t) => t.split("\n").slice(1, -1);   // the part between its two banners
  const readAll = async (uri) => {
    const first = await session([INIT, call(2, { record_id: uri, goods: true })], ENV(dir));
    const n = Number(textOf(first, 2).match(/^\[band_record goods part 1\/(\d+)/)?.[1] ?? 1);
    const rest = n > 1 ? await session([INIT, ...Array.from({ length: n - 1 }, (_, i) => call(3 + i, { record_id: uri, goods: true, part: i + 2 }))], ENV(dir)) : {};
    return [textOf(first, 2), ...Array.from({ length: n - 1 }, (_, i) => textOf(rest, 3 + i))];
  };
  // Ten statements, each shorter than a part: every one arrives whole, in exactly one part.
  const parts = await readAll(R.longGoods);
  assert.ok(parts.length > 1, "guard: the view does not come in parts");
  for (let i = 0; i < 10; i++) {
    const whole = `class 9 — as registered, in English: Invented goods line ${i}: ${"computer hardware for invented purposes ".repeat(15).trim()}`;
    assert.equal(parts.filter((p) => bodyLines(p).includes(whole)).length, 1, `statement ${i} was broken or repeated`);
  }
  // One statement longer than a part, its limit at its end: cut between words, each break said, and nothing lost.
  const long = "/mark/eu/2012", limit = "all of the aforesaid, except goods for playing games";
  const text = `${"computer hardware and peripherals ".repeat(300)}${limit}`;
  writeFileSync(join(dir, "_records", "eu-2012.json"), JSON.stringify({ _uri: long, markText: "QUILLAVEN", goodsServices: [statement(9, "en", text), statement(41, "en", "Training in design")] }));
  const pieces = await readAll(long);
  assert.ok(pieces.length >= 3, `${pieces.length} part(s)`);
  // Each part holds to the part size, as a whole record's parts do; its two banners ride outside it.
  for (const p of pieces) assert.ok(bodyLines(p).join("\n").length <= 4096, `a part of ${bodyLines(p).join("\n").length} characters`);
  const lines = pieces.flatMap(bodyLines);
  const cut = lines.filter((l) => l.endsWith(" [this statement continues in the next part]"));
  const continued = lines.filter((l) => l.startsWith("[this statement continues from the previous part] "));
  assert.ok(cut.length >= 2 && continued.length === cut.length, `${cut.length} breaks, ${continued.length} continuations`);
  // Each break ends its part, and the statement picks up at the head of the next one.
  pieces.forEach((p, i) => { if (bodyLines(p).at(-1).endsWith("[this statement continues in the next part]")) assert.ok(bodyLines(pieces[i + 1])[0].startsWith("[this statement continues from the previous part] ")); });
  const rebuilt = lines.filter((l) => l.startsWith("class 9") || continued.includes(l))
    .map((l) => l.replace(/^\[this statement continues from the previous part\] /, "").replace(/ \[this statement continues in the next part\]$/, "")).join("");
  assert.equal(rebuilt, `class 9 — as registered, in English: ${text}`, "the statement did not come back whole");
  assert.ok(lines.some((l) => l.endsWith(limit)), "the limit at the statement's end was cut");
  assert.ok(lines.includes("class 41 — as registered, in English: Training in design"));
});

test("a statement the record held is cut short says so, and that its end is not held", async () => {
  const dir = seed();
  const cut = "/mark/au/2013";
  writeFileSync(join(dir, "_records", "au-2013.json"), JSON.stringify({ _uri: cut, markText: "QUILLAVEN",
    _raw: { classifications: [{ nice_class: 9, goods_services_text: "Computer software for advertising, namely", goods_services_language: "en", goods_services_text_truncated: true }] } }));
  const r = await session([INIT, call(2, { record_id: cut, goods: true })], ENV(dir));
  assert.ok(textOf(r, 2).includes("class 9 — as registered, in English (this statement is cut short in the record this run holds; its end is not held): Computer software for advertising, namely"), textOf(r, 2));
});

test("a statement naming an ordered class with another is shown whole; one naming only other classes is not", () => {
  const view = recordGoodsView({ goodsServices: [
    { classes: [9, 35], language: "en", description: "Software; advertising, all for the printing trade" },
    { classes: [35], language: "en", description: "Business management" },
  ] }, { classes: ["9", "41"] });
  assert.deepEqual(view.shown.map((x) => [x.classes, x.text]), [[["9", "35"], "Software; advertising, all for the printing trade"]]);
  assert.deepEqual(view.unlisted, ["41"]);
  assert.deepEqual(view.otherClasses, ["35"]);
});

test("the record the decision reads names the goods still owed, as the refusal counts them", async () => {
  const dir = seed();
  const view = () => concernRecordForDecision(paths(dir)).text;
  const ids = [R.big, R.translated, R.original, R.otherClasses, R.noField, R.missing, R.noClass, R.longGoods, R.notARecord].map((u) => idOf(dir, u));
  assert.ok(view().includes(`  before deciding, read the goods in the ordered classes of its 9 live register record(s) (band_record, goods: true): ${ids.join(", ")}`), view());
  assert.ok(view().includes(`; before its answer, read the goods in the ordered classes of 1 record(s) (band_record, goods: true): ${R.big}`));
  await session([INIT, call(2, { record_ids: [R.big, R.translated, R.original], goods: true })], ENV(dir));
  assert.ok(view().includes(`of its 6 live register record(s) (band_record, goods: true): ${ids.slice(3).join(", ")}`), "the view asks again for goods already read");
  assert.ok(!view().includes("before its answer, read the goods"), "the group's goods were read and are still asked for");
  // The writer is not handed what the decision owes.
  assert.ok(!readFileSync(paths(dir).concernRecord, "utf8").includes("readOwed"), "what is owed was kept in the record");
});

test("a limit, refusal or disclaimer nested in a list on the record is shown beside its goods", () => {
  const view = recordGoodsView({ goodsServices: [{ classes: [9], language: "en", description: "Computer software" }],
    madridDesignations: [{ country: "XA" }, { country: "XB", partialRefusal: "refused for software for playing games" }] }, { classes: ["9"] });
  assert.deepEqual(view.beside, [{ field: "madridDesignations[1].partialRefusal", value: "refused for software for playing games" }]);
});

test("a join that takes in a concern holding a record the run lacks is told to name it by uri, and naming it so clears it", async () => {
  const dir = seed();
  // The concern taken in holds one record the run lacks, tried and missed; the host's own ids are not that concern's.
  const P = paths(dir);
  const record = JSON.parse(readFileSync(P.concernRecord, "utf8"));
  const birch = record.concerns.find((c) => c.concernKey === `owner:${BIRCH}`);
  birch.evidence.records[0].uri = R.missing;
  writeFileSync(P.concernRecord, JSON.stringify(record, null, 2) + "\n");
  await session([INIT, call(2, { record_ids: Object.values(R).filter((u) => u !== R.other && u !== R.missing && u !== R.longGoods), goods: true }),
    call(3, { record_id: R.longGoods, goods: true }), call(4, { record_id: R.longGoods, goods: true, part: 2 }), call(5, { record_id: R.notARecord }), call(6, { record_id: R.missing })], ENV(dir));
  const rid = birch.evidence.records[0].id;
  const join = { keys: [`owner:${BIRCH}`], reason: "one owner", shows: [{ key: `owner:${BIRCH}`, item: rid, ground: "same-owner-on-register" }],
    weighs: [{ key: `owner:${BIRCH}`, item: rid, side: "for" }] };
  const readingProblems = (open) => (recordConcernDecisionsCall(P, { decisions: [decide(dir, { join, open: [{ what: "goods not read", items: [idOf(dir, R.missing), ...open] }] })] }).refused ?? [])
    .flatMap((x) => x.problems).filter((t) => /goods/.test(t)).join(" | ");
  const told = `join takes in owner:${BIRCH}: 1 of the live register records this concern holds have no record body in this run, so band_record cannot read their goods — name each under \`open\` by its uri ({"what": "goods not read", "items": [their uris]}) and decide on what is held (${rid} ${R.missing})`;
  assert.equal(readingProblems([]), told);
  assert.equal(readingProblems([rid]), told, "the host's own id discharged the record of the concern it takes in");
  assert.equal(readingProblems([R.missing]), "", "naming the uri, as the refusal asks, did not clear it");
});

test("a join that takes in a group whose owed record the run lacks is cleared by naming it under `open`, as the group alone is", async () => {
  const dir = seed();
  const P = paths(dir);
  const record = JSON.parse(readFileSync(P.concernRecord, "utf8"));
  const group = record.concerns.find((c) => c.concernKey === "group:b");
  group.evidence.groups[0].recordIds = [R.missing]; group.evidence.groups[0].goodsToRead = [R.missing];
  writeFileSync(P.concernRecord, JSON.stringify(record, null, 2) + "\n");
  await session([INIT, call(2, { record_ids: Object.values(R).filter((u) => u !== R.missing && u !== R.longGoods), goods: true }),
    call(3, { record_id: R.longGoods, goods: true }), call(4, { record_id: R.longGoods, goods: true, part: 2 }), call(5, { record_id: R.notARecord }), call(6, { record_id: R.missing })], ENV(dir));
  const gid = group.evidence.groups[0].id;
  const join = { keys: ["group:b"], reason: "one owner", shows: [{ key: "group:b", item: gid, ground: "same-owner-on-register" }], weighs: [{ key: "group:b", item: gid, side: "for" }] };
  const readingProblems = (open) => (recordConcernDecisionsCall(P, { decisions: [decide(dir, { join, open: [{ what: "goods not read", items: [idOf(dir, R.missing), ...open] }] })] }).refused ?? [])
    .flatMap((x) => x.problems).filter((t) => /goods/.test(t)).join(" | ");
  assert.match(readingProblems([]), /^join takes in b: 1 record\(s\) whose whole goods are owed have no record body in this run/);
  assert.equal(readingProblems([R.missing]), "", "the joining decision's `open` did not count for the group it takes in");
  // Decided on its own, the group is cleared the same way.
  const alone = { concernKey: "group:b", outcome: "finding", band: "Low", reasons: "the same word on other goods", changesAdvice: { value: false, why: "other goods" }, for: [gid],
    open: [{ what: "goods not read", items: [R.missing] }] };
  assert.equal((recordConcernDecisionsCall(P, { decisions: [alone] }).refused ?? []).filter((x) => x.concernKey === "group:b").flatMap((x) => x.problems).filter((t) => /goods/.test(t)).join(" | "), "");
});

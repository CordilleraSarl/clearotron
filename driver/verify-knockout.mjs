// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// verify-knockout.mjs — validators + gates for the KNOCKOUT (Depth 1) lane.
// Same contract as verify.mjs validators: (file, text) -> {ok, reason?} for per-stage outputs (they ride
// runStage's corrective ladder), plus code-side gates for the merged findings and the pre-publish lint.
// The receipts discipline: every cited URL must trace to a recorded research payload for this batch, a filing
// held for this batch, or a recorded owner check linked to a held filing — the knockout analogue of the band-truth gate (a finding the driver cannot trace to held evidence is treated as
// fabricated). It runs at three doors and has NO off switch: CLEAROTRON_KNOCKOUT_URL_GATE is deleted.
// An env var that disarms a gate makes the gate's absence look exactly like its pass, which is the one
// failure mode this lane's gates exist to refuse.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { kebab, kebabCollisions } from "./search-policy.mjs";
import { validateKnockoutFindings } from "./findings-model.mjs";
import { checkRatingInputs, readFrozenMethod, FROZEN_METHOD_FILE } from "./framework-method.mjs";
import { normalizeBand } from "./framework.mjs";
import { runLog } from "./log.mjs";   // — the empty-ladder observable; validators are already disk-reading, this adds the record
// PR-5 — the permission-prose check (ION/copper-foundry: a false "tool was blocked" claim excusing
// missing coverage) now covers the knockout findings text too. These validators are this lane's HARD
// gate — its findings are store-rendered, and a fabricated permission excuse is surface-independent, so
// the one check that fires on it runs here as well and REFUSES the run.
// 2026-07-31: the lane also writes a predelivery-lint receipt at publish (the applicable subset, in
// publish/knockout.mjs — the DELIVERY.md memo records what changed). That receipt is ADVISORY and rides
// the delivery surfaces as flags; nothing about the gate below moved, and this file is the only place on
// this lane where a check can stop a delivery.
import { permissionProseChecks } from "./predelivery-lint.mjs";
import { SURVIVOR_BOUNDARY_RE, isEngineAppendedCaveat } from "./knockout-caveats.mjs";
import { DRIVER_DIR, driverDir, paths, readJson, readJsonOrNull } from "./run-record.mjs";

const norm = (s) => String(s ?? "").trim();
const nameKey = (s) => norm(s).toLowerCase().replace(/\s+/g, " ");

// ── Tone guards (the skill's rules, mechanical subset) ───────────────────────────────────────────────
export const BANNED_TONE_RE = /\b(extremely difficult|most dangerous|massive|enormous)\b/i;
export const QUANT_CLAIM_RE = /(\b\d[\d,.]*\s*(?:M|million|billion|k|thousand)?\s*(?:streams|downloads|copies sold|units sold)\b)|(\$\s?\d[\d,.]*\s*(?:M|million|billion|k)?\s*(?:in\s+)?(?:annual\s+)?(?:revenue|sales))/i;

// ── URL normalization for the receipts gate ──────────────────────────────────────────────────────────
// Host+path identity: protocol/www./tracking-params/trailing-slash/fragments are presentation, not
// identity. ONLY http(s) URLs have an identity here — a javascript:/data:/vbscript: "URL" normalizes to
// null so it can never pass the receipts gate (and the publisher separately refuses to href it): the
// payload is web-derived text, so scheme-smuggling through a substring match is a live XSS route.
// Schemeless strings fall back to a trimmed lowercase substring check (conservative).
export function normalizeUrl(u) {
  const raw = String(u ?? "").trim();
  const scheme = raw.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/)?.[1]?.toLowerCase() ?? null;
  if (scheme && scheme !== "http" && scheme !== "https") return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!host) return null;
    const path = url.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${path}`;
  } catch { return raw.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[?#]/)[0].replace(/\/+$/, "") || null; }
}
export function urlInPayload(url, payload) {
  const n = normalizeUrl(url);
  if (!n) return false;
  const hay = String(payload ?? "").toLowerCase();
  if (hay.includes(n)) return true;
  // tolerate the payload carrying the host with www./protocol or the path percent-decoded
  const host = n.split("/")[0];
  return Boolean(host && hay.includes(host) && (n === host || hay.includes(decodeURIComponent(n.slice(host.length)))));
}

// ── The receipts gate, as ONE function with three callers ────────────────────────────────────────────
//
// It used to be eleven lines inline in the chunk validator, which meant the merged artifact and the
// publisher — the two doors an ARCHIVED run comes through — had no receipts check at all. Extracted so
// the same join runs at every door: the chunk (per turn, on the corrective ladder), the merged findings
// (the only gate pipeline-knockout.mjs runs on the composed artifact), and publishKnockout (the republish
// path, publish/report-registry.mjs → publishKnockout, which re-renders archived findings).
//
// KNOCKOUT PROSE ARM 2026-08-06 — this reads BOTH shapes, and that is the deliberate half of the
// sequencing. The typed record cites `evidence`; the archived prose row cited one `url`. When
// the typed shape landed, `if (!f?.url) continue` skipped every typed finding and the gate returned ok
// having receipted NOTHING — a fabricated link walking past the one check that exists to catch it,
// silently, because a gate that stops running looks exactly like a gate that passed. Read both until no
// archived prose run republishes; then delete the `url` arm here and the one in findings-model.mjs's
// knockoutFindingView (grep the marker above), and not before.
export function knockoutCitedUrls(f) {
  return [
    ...(Array.isArray(f?.evidence) ? f.evidence : []),
    ...(f?.url ? [f.url] : []),                       // KNOCKOUT PROSE ARM 2026-08-06
  ].map((u) => String(u ?? "").trim()).filter(Boolean);
}

/**
 * Every cited URL traces to what `urlHeldFor` admits.
 *
 * WHAT A ZERO MEANS, because this gate can pass without doing anything: a batch whose findings cite no
 * URLs at all is `ok` with `checked.urls === 0`. That is not the same answer as "every citation was
 * traced" and the counts ride the result so a caller can say which it got — publishKnockout records them
 * in the lint receipt. A mark that cites URLs and has NO payload is a failure, never a skip: the
 * null-results doctrine says a degraded mark cannot cite evidence it never held.
 *
 * @returns {{ok: boolean, failures: string[], checked: {marks: number, citing: number, findings: number, urls: number}}}
 */
/**
 * WHERE A CITED URL MAY COME FROM, for any name in the batch: a recorded research payload for this batch, a filing held for this
 * batch, or a recorded owner check linked to a held filing (design, 2026-11-05). Code checks that the source is held. Whether its
 * content bears on the name is the model's to explain and the check's to read, and a source's presence supports nothing by itself.
 * A URL only in raw web results, or any other file the step was not given as evidence, stays outside.
 */
export const PERMITTED_SOURCES = "a recorded research payload for this order, a filing held for this order, or a recorded owner check linked to a held filing";
export const urlNotHeld = (mark, url) => `knockout_url_unreceipted:${mark}: "${url}" is not traceable to ${PERMITTED_SOURCES}. Cite a source from that held evidence.`;
const OWNER_PAYLOAD = /^owner-.+-[0-9a-f]{10}\.md$/;   // the name `ownerPayloadFile` gives a check's answer
export function urlHeldFor(runDir) {
  let filings = null;
  try {
    const doc = readJson(paths(runDir).registerRecords);
    filings = JSON.stringify((Array.isArray(doc?.marks) ? doc.marks : []).flatMap((x) => [...(Array.isArray(x?.records) ? x.records : []), ...(Array.isArray(x?.setAsideRecords) ? x.setAsideRecords : [])]));
  } catch { filings = null; }
  let checks = [];
  try { checks = readJson(paths(runDir).ownerChecks).checks ?? []; } catch { checks = []; }
  const heldIds = registerRecordIdsHeld(runDir);
  const linked = new Set(checks.filter((c) => (c?.recordIds ?? []).some((id) => heldIds.has(String(id)))).map((c) => c?.payloadFile));
  const researchDir = join(runDir, "research");
  let payload = "";
  try {
    payload = readdirSync(researchDir).filter((f) => f.endsWith(".md") && (OWNER_PAYLOAD.test(f) ? linked.has(f) : true)).map((f) => readFileSync(join(researchDir, f), "utf8")).join("\n");
  } catch { payload = ""; }
  return (url) => (filings != null && urlInPayload(url, filings)) || urlInPayload(url, payload);
}

export function knockoutReceipts(runDir, marks) {
  const failures = [];
  const checked = { marks: (marks ?? []).length, citing: 0, findings: 0, urls: 0 };
  let held = null;
  for (const m of marks ?? []) {
    const list = Array.isArray(m?.findings) ? m.findings : [];
    checked.findings += list.length;
    let citing = false;
    for (const f of list) {
      const cited = knockoutCitedUrls(f);
      if (!cited.length) continue;
      if (!citing) { checked.citing += 1; citing = true; held ??= urlHeldFor(runDir); }
      for (const url of cited) {
        checked.urls += 1;
        // One refusal for both kinds of held evidence, so it never tells the model to drop a filing it may cite.
        if (!held(url)) failures.push(urlNotHeld(m.name, url));
      }
    }
  }
  return { ok: failures.length === 0, failures, checked };
}

// ── ratingQualifier: the closed SECOND axis (ruling, 2026-08-06) ────────────────────────
//
// The band is the rating; the qualifier is the only sub-gradation the doctrine allows, and until now it
// was free text on the mark row — validated by nothing, rendered verbatim on the client page
// (render-knockout.mjs), in the cover note (publish/knockout.mjs) and in the scorer. Free text in a
// rating field is a second vocabulary waiting to happen, which is exactly what rules out.
//
// THE SET IS ONE WORD, and it is one word because ONE is what the doctrine attests. knockout-assess
// SKILL.md exemplifies "Moderate (low)" and calibration rule 4 says enforcer profiling "can cap a middle
// band at its '(low)' qualifier". Nothing in the doctrine, and no artifact in this repo, carries any
// other value. So the qualifier can SOFTEN a band and never sharpen it — minting "high" or "mid" to make
// the set look like a scale would be this build inventing vocabulary in the change that forbids it.
//
// ABSENCE, RECORDED. Calibration rule 3 tells the model to use a customer framework's own dispute-type
// notation (an A–E matrix) "exactly", and the mark row has no field for one: the framework manifest
// carries band words and order ONLY (framework.mjs: never a mapping table), so there is no vocabulary to
// validate such a notation against. It is not admitted here — a notation smuggled into this field would
// be the free text this closes. Raised as a finding rather than routed around.
//
// TOLERANT AT THE CHUNK, CANONICAL IN THE ARTIFACT — the same two-step the band takes (the chunk gate
// accepts the deck's word in any casing, validateKnockoutFindings writes back the manifest's own). The
// step matters because three surfaces print this field VERBATIM: the cover note wraps it in parentheses
// (`publish/knockout.mjs`), so a row that passed carrying "(Low)" would reach a client as "Medium
// ((Low))", and the scorer would double it again. Accepting a form and rendering it wrong is worse than
// refusing it, so the merged gate normalises rather than trusting what the turn typed.
// ──: the TYPED read, and the sentence the model may not write ──────────────────────────────────
//
// THE FIELDS ARE MANDATORY, and they are enforced here rather than patched at render for the reason
// settled: a renderer that repairs a contract is a renderer that hides the contract being broken.
// A chunk without them is invalid_file and the stage re-asks — the same outcome the typed-findings gate
// produces for a pre-contract chunk on a resume, and the correct one: the report renders these
// fields, and a paragraph cannot fill them.
export const READ_FIELDS = Object.freeze(["basis", "factors", "counterFactors", "mitigation"]);

// The register claim the model must never make. It cannot see the count lane — it is deliberately never
// shown the figures — so anything it says about register coverage is invention, and on 2026-08-11 the
// invention ("the register overlay has not been run") shipped directly above the counts the same run had
// taken. The renderer owns the sentence and writes it from the sidecars.
//
// DELIBERATELY NARROW: it fires on an assertion about whether a register WAS or WAS NOT searched,
// counted, run or checked. It does not fire on the standing caveat about register analysis adjusting a
// rating later (which validateMergedFindings separately REQUIRES), and it does not fire on naming a
// register as the source of a filing — both are things the turn legitimately knows.
export const REGISTER_CLAIM_RE =
  /\b(?:register|registry|registers|trademark office)\s+(?:overlay\s+|search(?:es)?\s+|check(?:s)?\s+|count(?:s)?\s+|data\s+)?(?:has|have|was|were|is|are)\s+(?:not\s+|n't\s+|yet\s+)?(?:been\s+)?(?:run|searched|checked|counted|performed|conducted|reviewed|carried out)\b/i;

// ── THE SUMMARY'S SHAPE ──────────────────────────────────────────────────
//
// Ruling 2026-08-31: "keep the length, add the structure, so long as length is consistent more or
// less." Two rules follow, and they are deliberately unlike each other.
//
// 1. AN H1 IS A CORRECTNESS DEFECT, refused outright. `# ` opens a SECTION of the delivered report:
//    publish/parse.mjs splits report.md on /^# /m and portal-report.mjs's batchSummaryOf terminates on
//    it. A single hash inside a summary therefore ENDS that summary at that line and drops the rest from
//    the client's page — silently, with nothing anywhere reporting a loss. The seat is told twice to use
//    `## `, so this is always one character for it to fix.
//
// 2. AN UNBROKEN WALL OF TEXT is refused only once it is long enough that the wall IS the defect.
//    This is not a length cap and cannot become one — no model on this engine gets a length budget, and
//    the same ruling says keep the length. It asks for a break, not a cut: a 4,000-character assessment
//    with sub-headers passes and a 900-character one with no newline at all does not. The floor sits
//    well above any honest single paragraph so that a genuinely short read is never blocked, because a
//    refusal this seat cannot satisfy exhausts the ladder and costs the client the whole report — and a
//    formatting rule must never be able to do that.
export const SUMMARY_SECTION_BREAK_RE = /^[ \t]*#[ \t]+\S/m;
/** Above this, prose with no break at all is the defect the ruling names. NOT a ceiling — see above. */
export const UNBROKEN_PROSE_CHARS = 900;
/** Is this summary field an unreadable wall? PURE. */
export function isUnbrokenWall(s) {
  const t = String(s ?? "").trim();
  return t.length > UNBROKEN_PROSE_CHARS && !/\n/.test(t);
}

// ── THE REGISTER READ, JOINED TO DISK ───────────────────────────────────────────
//
// The rater is handed this run's fetched filings and told to weigh them. Until now nothing it concluded
// about an individual filing could reach the page: a promoted register card had no band and no rater
// text, so it printed one constant for every filing on every run. 1935's own acceptance line asked for
// the opposite — "a filing the rater weighed shows its read; one it did not carries a stated reason,
// never a label that says the product does not do the thing it just did."
//
// WHY THE KEY IS A RECORD ID AND NOT A LABEL. stages.mjs already classifies the clearance lane's
// `source_type` as `mechanical:code-extracted`, on the stated ground that "the lane that produced the
// record is a driver fact". The same rule applies here, so the seat cites the record's OWN id out of the
// file it was given and the driver joins it; nothing downstream trusts a word the seat typed about its
// own sourcing. An id that is not in this mark's record store is refused by name.
//
// ABSENCE IS NEVER REFUSED. A seat that cites nothing produces exactly today's page — the neutral card
// line, which is true — so this can never cost a client a report over a field the run did not need.
/** Every register recordId this run holds for `markName`. Empty set when the lane did not run. PURE-ish (reads disk). */
export function registerRecordIdsFor(runDir, markName) {
  const doc = readJsonOrNull(paths(runDir).registerRecords);
  const want = String(markName ?? "").trim().toLowerCase();
  const entry = (Array.isArray(doc?.marks) ? doc.marks : []).find((e) => String(e?.name ?? "").trim().toLowerCase() === want);
  return new Set([...(Array.isArray(entry?.records) ? entry.records : []), ...(Array.isArray(entry?.setAsideRecords) ? entry.setAsideRecords : [])]
    .map((r) => String(r?.recordId ?? "").trim()).filter(Boolean));
}

/** Every register recordId this run holds, under any name: what a check may rest a defect on. Empty set when the lane did not run. */
export function registerRecordIdsHeld(runDir) {
  const doc = readJsonOrNull(paths(runDir).registerRecords);
  return new Set((Array.isArray(doc?.marks) ? doc.marks : []).flatMap((e) => [...(Array.isArray(e?.records) ? e.records : []), ...(Array.isArray(e?.setAsideRecords) ? e.setAsideRecords : [])])
    .map((r) => String(r?.recordId ?? "").trim()).filter(Boolean));
}

const readNotHeld = (mark, id) => `mark "${mark}": registerReads cites "${id}", which is not a record this run holds. The id must be copied from the filings you were handed — the driver joins it against the store and never takes your word for it`;
const weighedNotHeld = (mark, finding, id) => `mark "${mark}": finding "${finding}" lists weighedFilings "${id}", which is not a record this run holds. The source chip is derived from this list, so an id the driver cannot join would put a Register label on a finding with no register evidence`;

/**
 * THE RULE, WHILE THE MODEL CAN STILL ACT ON IT. The stage's validator reads this join after the turn has ended, so a rating that
 * cited something the run does not hold finished the whole chunk, failed, and on its one retry failed the same way. Refusing the
 * call would not do: a refused call is not kept, and accepted chunks on a saved batch, 2026-11-05, took 554 to 662 s of a 900 s
 * attempt, so there is no room to send one again. So the record tool keeps the call and leaves out only what the rule refuses, and
 * names every row it left out. A filing held for this batch may bear on more than one name, so its id and its source are held
 * whichever name found it (design, 2026-11-05). A finding that loses a source keeps its claim, and leaving the reference out does
 * not support it, so each such loss is returned as a source defect, with the claim as it stood. Returns `{mark, notKept,
 * sourceDefects}`. PURE-ish.
 */
export function heldCitationsOnly(runDir, mark) {
  const held = registerRecordIdsHeld(runDir);
  const notKept = [], sourceDefects = [];
  const urlHeld = urlHeldFor(runDir);
  const lost = (f, kind, cited) => sourceDefects.push({ mark: mark?.name, name: f?.name, owner: f?.owner, kind, cited, was: { net: f?.net ?? null, basis: f?.basis ?? null, evidence: (f?.evidence ?? []).filter((u) => urlHeld(u)), weighed: (f?.weighedFilings ?? []).filter((id) => held.has(String(id ?? "").trim())) } });
  const isHeld = (raw, say) => {
    const id = String(raw ?? "").trim();
    if (!id || held.has(id)) return true;
    notKept.push(say(id));
    return false;
  };
  if (!Array.isArray(mark?.registerReads) && !Array.isArray(mark?.findings)) return { mark, notKept, sourceDefects };
  const out = { ...mark };
  if (Array.isArray(mark.registerReads)) out.registerReads = mark.registerReads.filter((row) => isHeld(row?.recordId, (id) => readNotHeld(mark.name, id)));
  if (Array.isArray(mark.findings)) out.findings = mark.findings.map((f) => {
    const kept = Array.isArray(f?.weighedFilings) ? { ...f, weighedFilings: f.weighedFilings.filter((id) => isHeld(id, (bad) => { lost(f, "weighed", bad); return weighedNotHeld(mark.name, f?.name, bad); })) } : f;
    if (!Array.isArray(f?.evidence)) return kept;
    const evidence = f.evidence.filter((url) => { if (urlHeld(url)) return true; lost(f, "evidence", url); notKept.push(urlNotHeld(mark.name, url)); return false; });
    return evidence.length === f.evidence.length ? kept : { ...kept, evidence };
  });
  return { mark: notKept.length ? out : mark, notKept, sourceDefects };
}

/**
 * What the run's files say of its register, from what ran, never from what is missing. `skipped` only where the run recorded that it
 * has no register component (the file the lane writes when it starts). `held`: a record of questions and filings, an empty one
 * included. `unavailable`: counts were taken and the listing could not run, or its record says why. `unknown`: nothing establishes
 * what ran. An estimate is owed on the first alone.
 */
export const REGISTER_LANE_FILE = "register-lane.json";
export function registerLaneState(runDir) {
  if (readJsonOrNull(driverDir(runDir, REGISTER_LANE_FILE))?.skipped === true) return { state: "skipped" };
  const doc = readJsonOrNull(paths(runDir).registerRecords);
  if (doc?.unavailable) return { state: "unavailable", reason: String(doc.unavailable) };
  if (doc) return { state: "held" };
  return { state: existsSync(paths(runDir).registerCounts) ? "unavailable" : "unknown", reason: null };
}

export const KNOCKOUT_RATING_QUALIFIERS = ["low"];
export function normalizeKnockoutQualifier(v) {
  const word = String(v ?? "").trim().replace(/^\(+|\)+$/g, "").trim().toLowerCase();
  return KNOCKOUT_RATING_QUALIFIERS.find((q) => q === word) ?? null;
}

// ── Ladder helpers over the frozen framework manifest ────────────────────────────────────────────────
const ladderOf = (fw) => (Array.isArray(fw?.bands) ? fw.bands.map((b) => String(b.label)) : []);

// ── THE FRAMEWORK'S METHOD, READ THE WAY THE LADDER IS ──────────────────────────────────────────────
// A run whose framework states a method froze it beside the manifest (framework-method.mjs). Read here,
// against the run's own frozen manifest. `{ method: null }` is a run with no method, judged as always;
// `{ invalid }` is a frozen file that does not parse, which the freeze refuses before any dispatch, so
// it can only be a driver fault.
function frozenMethodOf(runDir, fw) {
  if (!fw || !Array.isArray(fw.bands) || !fw.bands.length) return { method: null };
  return readFrozenMethod(driverDir(runDir, FROZEN_METHOD_FILE), fw);
}

/**
 * A register read's inputs, checked like a finding's. A read that carries a band is a rated conflict, so
 * under a method it records the framework's inputs and its band must be the table's; a read without a band
 * rates nothing and carries none. Returns { reason } for the first defect, else { inputs } (canonical) —
 * the caller writes them back only on the artifact that ships.
 */
export function checkRegisterReadInputs(method, fw, row) {
  const banded = row?.band != null && String(row.band).trim() !== "";
  const band = banded && fw ? normalizeBand(fw, row.band) : null;
  if (banded && !band) return {};             // an unknown band is knockout_band_unknown's to name
  const r = checkRatingInputs(method, { inputs: row?.inputs, band, rated: banded });
  if (r.issue) return { reason: `knockout_finding_${r.issue.code}:${String(row?.recordId ?? "").trim()} (${r.issue.detail})` };
  return { inputs: r.inputs };
}
const bandIdx = (ladder, word) => ladder.findIndex((l) => l.toLowerCase() === String(word ?? "").trim().toLowerCase());
// classesDriving is mandatory ABOVE the two lowest bands ("the material bands" — MEDIUM+ on a 5-tier
// ladder, the interactive skill's rule, generalized by position); registerEstimate above the lowest.
const materialIdxMax = (ladder) => ladder.length - 3;   // inclusive index bound for "material"

/** The frozen ladder of a run, worst first, or none where the run holds no framework. */
export const frozenLadder = (runDir) => ladderOf(readJsonOrNull(paths(runDir).framework));

// ── A NAME'S CONCLUSION BY CLASS GROUP ───────────────────────────────────────────────
//
// `rating` and `classesDriving` say nothing of the other classes searched, and an answer can differ by
// group: on a lawyer's eight-name report two names carried two bands, each with its class list. So a mark
// may send `classGroups`. It is optional and rests on the evidence, not on a framework flag: no framework
// deck states a rule by class group, so a gate there would have nothing to read.
//
// The band column prints these rows as facts in place of the one chip, which is what each check is for: a
// word off the ladder has no colour, a class in two rows gets two answers, a class in none loses the line
// that used to name it, and a top row that disagrees with `rating` or `classesDriving` puts two answers on
// one page. PURE.
const groupKey = (g) => `${String(g?.band ?? "").trim().toLowerCase()}|${normalizeKnockoutQualifier(g?.ratingQualifier) ?? ""}`;
/** The groups as a reader meets them: the highest band first, and within a band the one with no qualifier. PURE. */
const groupsHighestFirst = (groups, ladder) => [...groups].sort((x, y) => bandIdx(ladder, x.band) - bandIdx(ladder, y.band)
  || Number(Boolean(x.ratingQualifier)) - Number(Boolean(y.ratingQualifier)));
export function classGroupsDefect(mark, ladder = []) {
  const groups = mark?.classGroups;
  if (groups == null) return null;
  const say = (what) => `knockout_class_groups:${mark?.name}: ${what}`;
  if (!Array.isArray(groups) || groups.length < 2 || new Set(groups.map(groupKey)).size < 2)
    return say("classGroups needs two or more rows that differ in band or qualifier. Where one conclusion holds, leave it out.");
  if (new Set(groups.map(groupKey)).size < groups.length) return say("Combine groups with the same band and qualifier.");
  const seen = new Set();
  const searched = Array.isArray(mark?.classesSearched) ? new Set(mark.classesSearched) : new Set();
  for (const g of groups) {
    if (ladder.length && bandIdx(ladder, g?.band) < 0) return say(`band ${g?.band} is not in the framework's ladder.`);
    if (g?.ratingQualifier != null && !normalizeKnockoutQualifier(g.ratingQualifier))
      return say(`ratingQualifier ${g.ratingQualifier} is not one of ${KNOCKOUT_RATING_QUALIFIERS.join(" / ")}.`);
    if (!Array.isArray(g?.classes) || !g.classes.length || !g.classes.every((n) => Number.isInteger(n) && n >= 1 && n <= 45))
      return say("each group's classes must be Nice-class integers (1–45).");
    for (const n of g.classes) {
      if (seen.has(n)) return say(`class ${n} sits in two groups.`);
      if (searched.size && !searched.has(n)) return say(`class ${n} is in a group but was not searched.`);
      seen.add(n);
    }
  }
  for (const n of searched) if (!seen.has(n)) return say(`class ${n} was searched and is in no group.`);
  if (ladder.length) {
    const top = groupsHighestFirst(groups, ladder)[0];
    if (groupKey(top) !== groupKey({ band: mark?.rating, ratingQualifier: mark?.ratingQualifier }))
      return say(`rating is ${mark?.rating}${mark?.ratingQualifier ? ` (${mark.ratingQualifier})` : ""}, but the highest group is ${top.band}${top.ratingQualifier ? ` (${top.ratingQualifier})` : ""}. They must agree.`);
    const driving = Array.isArray(mark?.classesDriving) ? mark.classesDriving : [];
    if (driving.length !== top.classes.length || !top.classes.every((n) => driving.includes(n))) return say("classesDriving must contain the highest group's classes.");
  }
  return null;
}

// ── The web search's two lists, checked as the search program will read them ─────────────────────────
//
// The program searches every place verbatim: the literal `web` is the whole web, and any other entry is
// passed to the provider as a site filter exactly as written. So a place is refused unless it is `web` or
// a bare host in lower case, never trimmed or lower-cased here: a place the check repaired would not be
// the place the program searched.

/** The place that is the whole web. Every other place is a site's bare host, which covers its subdomains. */
export const WEB_PLACE = "web";
/**
 * How many of a name's places must be the whole web: the one line that decides it. Ruling 543 — the whole
 * web is always one of the places — so this is 1 and the check below is what holds it per name.
 */
export const WEB_PLACES_REQUIRED = 1;
const BARE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The refusal for the places a name is searched on, or null. PURE. `name` is the mark, or null for the
 * batch-level list an archived plan carries.
 *
 * PER NAME, AND NO UPPER CAP (ruling 570, 2026-09-26): the frame chooses each name's places, and a batch
 * of four names may want four different lists. It was 2 to 4 places for the whole batch, which made one
 * name's storefront the whole batch's, and capped the frame's judgment at a number nobody had ruled.
 *
 * THE FLOOR AND THE WEB STAY. Two is the floor because one place is not a screen, and exactly one of them
 * is the whole web because ruling 543 says the whole web is always one of the places — moving the list
 * per name is what makes that check per name, and a name whose list lacked the web would be 543 reversed
 * with nobody ruling it.
 */
export function placesDefect(name, places) {
  const subject = name ? `mark "${name}": places` : "batch.places";
  const refusal = `${subject} is required: 2 or more places, one of them "${WEB_PLACE}" and each other a bare host`;
  if (!Array.isArray(places) || places.length < 2) return refusal;
  if (!places.every((x) => x === WEB_PLACE || (typeof x === "string" && x.length <= 253 && BARE_HOST.test(x)))) return refusal;
  if (new Set(places).size !== places.length) return refusal;
  if (places.filter((x) => x === WEB_PLACE).length !== WEB_PLACES_REQUIRED) return refusal;
  return null;
}

/** A string's words, one space between each, by plain splitting: no pattern parses a name or a request (owner, 2026-11-24). */
export const spaced = (s) => String(s ?? "").replaceAll("\r", " ").replaceAll("\n", " ").replaceAll("\t", " ").split(" ").filter(Boolean).join(" ");

/**
 * THE SPELLINGS A NAME IS SEARCHED AS ON THE MARKET, built from the name and never chosen (design, 2026-11-24). PURE.
 *
 * Each written form, as written, with its words joined and with its words hyphenated, the repeats dropped whatever their
 * case. The written forms are the name's `alternatives` where the request gives one item more than one way, each kept
 * tied to the name, else the name. Words are split at spaces and hyphens with plain string steps, no pattern. The frame
 * chose the spellings before: a run that dropped the hyphen lost the one page only that spelling found (measured in
 * testing, 2026-11-23), and two runs of one order asked different questions.
 */
export function marketSpellings(name, alternatives = null) {
  const written = (Array.isArray(alternatives) ? alternatives : []).map(spaced).filter(Boolean);
  const forms = [];
  for (const w of written.length ? written : [spaced(name)]) {
    const words = w.split(" ").flatMap((x) => x.split("-")).filter(Boolean);
    forms.push(w, words.join(""), words.join("-"));
  }
  const seen = new Set();
  return forms.filter((f) => f && !seen.has(f.toLowerCase()) && seen.add(f.toLowerCase()));
}

/**
 * The refusal for a mark's spellings in a plan whose frame chose them, or null: a plan written before the spellings were
 * built (marketSpellings), which carries no `batch.useKind`. PURE. Two spellings that differ only in case or spacing
 * are one search, so they are refused as a repeat; the name as instructed must be among them.
 */
export function spellingsDefect(name, spellings) {
  const refusal = `mark "${name}": spellings is required: 2 or 3 ways the name is written, the name among them`;
  if (!Array.isArray(spellings) || spellings.length < 2 || spellings.length > 3) return refusal;
  if (!spellings.every((x) => typeof x === "string" && x.trim())) return refusal;
  const keys = spellings.map(nameKey);
  if (new Set(keys).size !== keys.length || !keys.includes(nameKey(name))) return refusal;
  return null;
}

/**
 * The refusal for a mark's kind of use, or null. PURE. The frame names it per name, in its own judgment,
 * and every search of the name adds it. Nothing here lists the kinds, and NOTHING HERE BOUNDS ITS LENGTH:
 * the manual ASKS for one to three words, and a longer answer is accepted.
 *
 * It was built refusing anything over three words or forty characters, and the owner softened that
 * (ruling 583, 2026-09-26): a longer kind of use is accepted and never costs a retry. The bound was mine,
 * not his, and its cost was the reason — a refusal here sends the frame a repair turn, and a run that
 * repaired anything has failed the round's own bar. The batch's `inUseAs` line invites exactly the shape
 * the bound refused ("a character or a place in a game"), so it would have fired on a frame doing as it
 * was asked. A long answer makes the cells' queries longer, which makes the screen weaker, not wrong.
 */
// ── ONE ITEM'S WRITTEN FORMS ───────────────────────────────────────────────────────────────────────────────────────
//
// `alternatives` says where the request gives one item more than one way: each form is asked of the register on its own and
// stays tied to the row. Which forms the request gives is the frame's reading of the request, so only the shape is checked
// here. Punctuation cannot tell a list from a name that holds a slash, and a word found somewhere in the request does not
// show the client supplied that form. Absent or empty: one form.

/** Why a row's `alternatives` cannot stand as sent, or null. Shape only. PURE. */
export function alternativesDefect(name, alternatives) {
  if (alternatives == null) return null;
  return !Array.isArray(alternatives) || alternatives.some((a) => typeof a !== "string" || !a.trim())
    ? `mark "${name}": alternatives is a list of the written forms of this one item, or leave it out` : null;
}

/**
 * THE USE PHRASE, DEFINED ONCE (owner and design, 2026-11-24). The manual's task 2c, the tool's field note and the refusal all
 * state it in these words. The intake copies it from the request, and the record checks the copy by plain containment.
 */
export const USE_PHRASE = "One to three words copied exactly from the request, saying what the client will use the names for. Every web search adds them after the name. Give a name its own useKind only when the request gives that name a different use, copied the same way; otherwise leave the field out.";

/**
 * A plan or a call whose spellings the driver builds carries the order's use phrase on the batch. A held intake answer from
 * before carries no phrase on the batch, and a use and spellings on every name, and keeps them. PURE.
 */
export const builtTerms = (batch) => batch?.useKind != null;
export const heldTerms = (batch, marks) => batch?.useKind == null && Array.isArray(marks) && marks.length > 0
  && marks.every((m) => m?.useKind != null && m?.spellings !== undefined);
/** The phrase a name is searched with: its own where the request gave it one, else the order's. A null is no phrase. PURE. */
export const useOf = (mark, batch) => (typeof mark?.useKind === "string" && mark.useKind.trim() ? mark.useKind.trim()
  : typeof batch?.useKind === "string" ? batch.useKind.trim() : "");
export function batchUseKindDefect(useKind) {
  return typeof useKind === "string" && useKind.trim() ? null : `batch.useKind is required (task 2c). ${USE_PHRASE}`;
}

/**
 * THE FAMILIES, DEFINED ONCE (design, 2026-11-24). A plan that left the field out was accepted and every name was then rated
 * alone, so a family of variations could be lost with no refusal. A fresh plan now states every name's group, singletons
 * included; a held answer from before keeps what it framed. The grouping line, the tool's field note, the manual and the
 * refusals all state it in these words.
 */
export const FAMILIES_RULE = "Put every submitted name in exactly one group. List unrelated names as groups of one.";
export function familiesMissingDefect(families) {
  return families == null ? `batch.families is required to complete the plan. ${FAMILIES_RULE}` : null;
}

/**
 * THE REPAIR RULE, DEFINED ONCE (design, 2026-11-24). A refused call saves nothing, so a repair that sent only the corrected
 * names after a refused first call lost every other name; after a save, a sent name replaces its whole row. The message,
 * the tool's description and the refusal all state it in these words.
 */
export const FRAME_REPAIR_RULE = "Until the tool confirms it saved the plan, send the complete corrected plan. After confirmation, send only changed batch fields and complete changed name rows.";

export function useKindDefect(name, useKind) {
  const refusal = `mark "${name}": useKind is required: one to three words, the kind of use this name is searched for (task 2c)`;
  return typeof useKind === "string" && useKind.trim() ? null : refusal;
}

// ── Stage validators (runStage corrective-ladder shape) ──────────────────────────────────────────────
export const validators = {
  // knockout-plan.json — strict: closed keys, one row per instructed mark (name parity vs the
  // code-authoritative instructed scope), Nice ints, executionOrder a permutation of the names.
  knockoutPlan(file, text) {
    let p;
    try { p = JSON.parse(text); } catch (e) { return { ok: false, reason: `not valid JSON: ${e.message}` }; }
    if (p?.schema !== 1) return { ok: false, reason: "schema must be 1" };
    if (!p.batch || typeof p.batch.productContext !== "string" || !p.batch.productContext.trim())
      return { ok: false, reason: "batch.productContext (string) is required" };
    // The kinds of use off the register, judged from the client's field. The frame chooses the places the
    // batch is searched on from them, so a plan without them has chosen its places on nothing it stated.
    if (typeof p.batch.inUseAs !== "string" || !p.batch.inUseAs.trim())
      return { ok: false, reason: "batch.inUseAs (string) is required: the kinds of use off the register, for this client's field" };
    if (builtTerms(p.batch) && batchUseKindDefect(p.batch.useKind)) return { ok: false, reason: batchUseKindDefect(p.batch.useKind) };
    // THE BATCH'S LIST IS NO LONGER REQUIRED (ruling 570): the places are per name below. A plan frozen
    // before that carries one here, and it is still checked when present, so an archived plan reads back
    // under the rule it was written to rather than passing unexamined.
    if (p.batch.places !== undefined) {
      const batchPlacesRefused = placesDefect(null, p.batch.places);
      if (batchPlacesRefused) return { ok: false, reason: batchPlacesRefused };
    }
    if (!Array.isArray(p.marks) || !p.marks.length) return { ok: false, reason: "marks[] is required" };
    const MARK_KEYS = ["ref", "name", "classes", "beltAndBraces", "classesPlain", "contextFraming", "useKind", "places", "spellings", "alternatives", "priorKnowledge", "priority", "meaningChecks"];
    for (const m of p.marks) {
      for (const k of Object.keys(m)) if (!MARK_KEYS.includes(k)) return { ok: false, reason: `plan mark key "${k}" is not in the closed contract` };
      if (typeof m.name !== "string" || !m.name.trim()) return { ok: false, reason: "every plan mark needs a verbatim name" };
      if (typeof m.classesPlain !== "string" || !m.classesPlain.trim()) return { ok: false, reason: `mark "${m.name}": classesPlain (the plain-language class line) is required` };
      // BUILT OR CHOSEN. A plan with the order's use phrase carries the spellings the driver built; an archived plan carries the
      // frame's own, and reads back under the rule it was written to.
      if (builtTerms(p.batch)) {
        const built = marketSpellings(m.name, m.alternatives);
        if (!Array.isArray(m.spellings) || m.spellings.length !== built.length || m.spellings.some((x, i) => x !== built[i]))
          return { ok: false, reason: `mark "${m.name}": spellings are the driver's forms of the name, as written, joined and hyphenated (task 2e)` };
      } else {
        const spellingsRefused = spellingsDefect(m.name, m.spellings);
        if (spellingsRefused) return { ok: false, reason: spellingsRefused };
      }
      if (typeof m.contextFraming !== "string" || !m.contextFraming.trim()) return { ok: false, reason: `mark "${m.name}": contextFraming is required (the rating hangs off it)` };
      const useKindRefused = builtTerms(p.batch) ? (m.useKind == null ? null : useKindDefect(m.name, m.useKind)) : useKindDefect(m.name, m.useKind);
      if (useKindRefused) return { ok: false, reason: useKindRefused };
      const alternativesRefused = alternativesDefect(m.name, m.alternatives);
      if (alternativesRefused) return { ok: false, reason: alternativesRefused };
      // WHERE THIS NAME IS SEARCHED (ruling 570). Required per name on a fresh plan; a plan frozen before
      // the field existed carries the batch's list instead and `knockoutGridSpec` falls back to it, so an
      // archived plan still runs — the same shape `useKind` takes.
      if (m.places !== undefined || p.batch.places === undefined) {
        const placesRefused = placesDefect(m.name, m.places);
        if (placesRefused) return { ok: false, reason: placesRefused };
      }
      for (const ck of ["classes", "beltAndBraces"]) {
        if (m[ck] != null && (!Array.isArray(m[ck]) || !m[ck].every((n) => Number.isInteger(n) && n >= 1 && n <= 45)))
          return { ok: false, reason: `mark "${m.name}": ${ck} must be Nice-class integers (1–45)` };
      }
    }
    // research-key collisions: per-mark artifacts are keyed on kebab(name) — two marks sharing a key
    // would silently share ONE research payload (one never swept, assessed against the other's evidence).
    const collisions = kebabCollisions(p.marks.map((m) => m.name));
    if (collisions.length)
      return { ok: false, reason: `marks ${collisions.map(([a, b]) => `"${a}"/"${b}"`).join(", ")} collide to the same research key — a batch cannot carry two marks that differ only in spacing/punctuation/case; drop or reword one` };
    // name parity vs the instructed scope (the paraphrase-drift gate)
    const scope = readJsonOrNull(paths(dirname(file)).instructedScope);
    const instructed = Array.isArray(scope?.marks) ? scope.marks : (scope?.marks ? [scope.marks] : null);
    if (instructed?.length) {
      const want = new Set(instructed.map(nameKey));
      const got = new Set(p.marks.map((m) => nameKey(m.name)));
      for (const w of want) if (!got.has(w)) return { ok: false, reason: `plan is missing instructed mark "${w}" (names must match the instructed scope verbatim)` };
      for (const g of got) if (!want.has(g)) return { ok: false, reason: `plan invents mark "${g}" — not in the instructed scope` };
    }
    if (Array.isArray(p.batch.executionOrder)) {
      const got = new Set(p.marks.map((m) => nameKey(m.name)));
      for (const n of p.batch.executionOrder) if (!got.has(nameKey(n))) return { ok: false, reason: `executionOrder names "${n}" which is not a plan mark` };
    }
    return { ok: true };
  },

  // one assess CHUNK (knockout-assess-<n>.json, at the RUN ROOT since the relocation off the guarded
  // tree — it is a model output, and `_driver/` is for the driver's own measurements) — per-mark contract
  // + tone + the URL-receipts
  // gate against each mark's own research payload (so the corrective ladder fires per chunk).
  // CODE-side joins (never the model's say-so): chunk MEMBERSHIP against _driver/knockout-chunks.json
  // (the assignment sidecar the lane writes before assess) and DEGRADED status against the research
  // payloads on disk — "Rate ONLY these marks" and "never silently clean" are enforced here, not
  // merely prompted, so the corrective ladder fires per chunk and a resume can never skip a stale lie.
  knockoutAssessChunk(file, text) {
    let c;
    try { c = JSON.parse(text); } catch (e) { return { ok: false, reason: `not valid JSON: ${e.message}` }; }
    if (!Array.isArray(c?.marks) || !c.marks.length) return { ok: false, reason: "marks[] is required" };
    // THE RUN DIR IS DERIVED FROM THE CHUNK'S PATH, SO IT MOVED WHEN THE CHUNK DID. This was
    // `dirname(dirname(file))` with the comment "chunk lives in _driver/" — a fixed DEPTH assumption,
    // correct only while the chunk sat one level down. The chunk is a model output and now lands at the
    // run root, so two levels up overshoots and every lookup below it (research payloads, the chunks
    // sidecar, framework.json) resolves against the wrong directory — which surfaces as the honest-looking
    // but false "the driver holds NO research payload for this mark".
    // Both shapes are tolerated because the reader still falls back to the legacy path for runs written
    // before the move.
    const chunkDir = dirname(file);
    const runDir = basename(chunkDir) === DRIVER_DIR ? dirname(chunkDir) : chunkDir;
    const fw = readJsonOrNull(paths(runDir).framework);
    const ladder = ladderOf(fw);
    // The frozen method, when the framework states one. A corrupt copy is a driver fault, as an unreadable
    // ladder is below: recorded, and its checks left to the merged gate, which refuses to publish on it —
    // never a re-ask of a seat that cannot repair it.
    const fm = frozenMethodOf(runDir, fw);
    if (fm.invalid) runLog(runDir, { event: "knockout-method-checks-inert", stage: "knockout-assess", chunk: file, detail: fm.invalid });
    const method = fm.invalid ? undefined : fm.method;
    // Whether this batch has more than one mark — the DRIVER's read off the frozen plan, never counted
    // from this chunk. A chunk is a slice: a two-chunk run has chunks of one mark each, and counting
    // locally would call a real multi-mark batch single and waive the per-mark assessment on exactly the
    // runs that need it. Unreadable plan ⇒ false ⇒ the requirement does not fire, because a driver-side
    // read that failed must not re-ask a seat for something no seat can repair (the same ruling the
    // ladder read below carries).
    const batchIsMultiMark = (() => {
      const plan = readJsonOrNull(join(runDir, "knockout-plan.json"));
      return Array.isArray(plan?.marks) && plan.marks.length > 1;
    })();
    // — AN EMPTY LADDER IS NOW AN OBSERVABLE, NOT A SILENT SKIP. The three band checks below are
    // each guarded on `ladder.length`, so an empty one lets every rating in this chunk through unchecked
    // and says nothing at all — a run the ladder never constrained reads exactly like one it did.
    //
    // Deliberately NOT a validator failure. This validator rides the corrective ladder, so `{ok:false}`
    // re-asks the SEAT, and an unreadable framework sidecar is a DRIVER fault no seat can repair: the
    // re-ask would burn attempts on an instruction no turn can satisfy. The refusal belongs where it
    // costs nothing — `readBackLadder` in pipeline-knockout.mjs, at the freeze, before any dispatch.
    // What belongs HERE is the record that this chunk's ratings were never constrained.
    if (!ladder.length) {
      runLog(runDir, { event: "knockout-band-checks-inert", stage: "knockout-assess", chunk: file,
        framework: paths(runDir).framework,
        detail: "empty band ladder — knockout_band_unknown, classesDriving and registerEstimate all passed without checking anything" });
    }
    const chunkNo = Number(file.match(/knockout-assess-(\d+)\.json$/)?.[1] ?? NaN);
    // membership: the chunk may rate exactly its assigned marks — no invention, no neighbour-chunk
    // overrun (a duplicate row across chunks would double-render in the report), no omission.
    const chunksSidecar = readJsonOrNull(paths(runDir).knockoutChunks);
    const assigned = Number.isInteger(chunkNo) && Array.isArray(chunksSidecar?.chunks) ? chunksSidecar.chunks[chunkNo] : null;
    if (Array.isArray(assigned)) {
      const want = new Set(assigned.map(nameKey));
      const seen = new Set();
      for (const m of c.marks) {
        const k = nameKey(m?.name);
        if (!want.has(k)) return { ok: false, reason: `chunk ${chunkNo} rates "${m?.name}" which is not assigned to it — rate ONLY this chunk's marks` };
        if (seen.has(k)) return { ok: false, reason: `chunk ${chunkNo} rates "${m?.name}" twice — one row per mark` };
        seen.add(k);
      }
      for (const w of want) if (!seen.has(w)) return { ok: false, reason: `chunk ${chunkNo} is missing its assigned mark "${w}"` };
    }
    // per-chunk summary: EVERY chunk narrates its own marks; code composes the whole-batch executive
    // summary by concatenation (without this, marks beyond chunk 0 silently vanish from the summary).
    if (typeof c.chunkSummary !== "string" || !c.chunkSummary.trim())
      return { ok: false, reason: "chunkSummary (the cross-mark read covering THIS chunk's marks) is required — code composes the batch summary from the chunks" };
    if (SUMMARY_SECTION_BREAK_RE.test(c.chunkSummary))
      return { ok: false, reason: `chunkSummary carries an "# " heading. A single hash opens a SECTION of the report, so the client's summary ends at that line and everything after it is dropped from the page with nothing reporting the loss. Sub-headers here are "## " or "### "` };
    if (isUnbrokenWall(c.chunkSummary))
      return { ok: false, reason: `chunkSummary is ${c.chunkSummary.trim().length} characters with no line break in it — the grouped page opens with this and a reader cannot scan a wall. Keep the length; add the structure: a short opening line, then one "## <MARK NAME>" sub-header per mark, bullets where they help` };
    // No group carries the order's duties: the product context comes from the plan (knockoutPlan above requires it).
    for (const m of c.marks) {
      if (typeof m.name !== "string" || !m.name.trim()) return { ok: false, reason: "every mark needs a name" };
      // degraded parity vs the DISK truth (the sweep's payload/.failed sentinels), both directions:
      // a mark without a payload can never be rated as researched, and a mark WITH one can't hide
      // behind a degraded flag (fresh evidence must be assessed, e.g. after a resume re-sweep).
      // `true` exactly, the value the report's left-open list reads (publish/knockout-left-open.mjs): any
      // other value on a mark with no payload would pass a truthiness test here and be missed there.
      const payloadExists = existsSync(join(runDir, "research", `${kebab(m.name)}.md`));
      if (!payloadExists && m.degraded !== true)
        return { ok: false, reason: `mark "${m.name}": the driver holds NO research payload for this mark — the row must carry degraded:true (null-results doctrine; a degraded mark can never be silently clean)` };
      if (payloadExists && m.degraded)
        return { ok: false, reason: `mark "${m.name}": a research payload exists but the row claims degraded — assess the held evidence` };
      const rating = norm(m.rating);
      if (!rating) return { ok: false, reason: `mark "${m.name}": rating is required` };
      if (ladder.length && bandIdx(ladder, rating) < 0)
        return { ok: false, reason: `knockout_band_unknown:${m.name}: rating "${rating}" is not in the frozen ladder (${ladder.join(" / ")}) — rate in the framework's own vocabulary` };
      // the second axis, closed here because this is where the first one is closed ( ruling)
      if (m.ratingQualifier != null && !normalizeKnockoutQualifier(m.ratingQualifier))
        return { ok: false, reason: `knockout_qualifier_unknown:${m.name}: ratingQualifier "${m.ratingQualifier}" is not one of ${KNOCKOUT_RATING_QUALIFIERS.join(" / ")} — the qualifier is a closed sub-gradation that can only cap a band, and anything else belongs in the band word itself` };
      if (!Array.isArray(m.bullets) || m.bullets.length < 1 || m.bullets.length > 5)
        return { ok: false, reason: `mark "${m.name}": 1–5 evidence bullets required` };
      // — the typed read. Each field says what it is for in its own failure message, because the
      // corrective ladder re-asks the turn with this string and "basis is required" teaches nothing.
      if (typeof m.basis !== "string" || !m.basis.trim())
        return { ok: false, reason: `knockout_read_incomplete:${m.name}: "basis" is required — ONE sentence saying why this band, for this name, in these classes. The report renders it as the lead line; a paragraph in "bullets" cannot fill it` };
      if (!Array.isArray(m.factors) || m.factors.length < 2 || m.factors.length > 4
        || !m.factors.every((f) => typeof f === "string" && f.trim()))
        return { ok: false, reason: `knockout_read_incomplete:${m.name}: "factors" must be 2–4 non-empty one-line strings — the load-bearing observations behind the band, one per line, rendered as a bullet list` };
      if (!Array.isArray(m.counterFactors) || m.counterFactors.length < 1 || m.counterFactors.length > 3
        || !m.counterFactors.every((f) => typeof f === "string" && f.trim()))
        return { ok: false, reason: `knockout_read_incomplete:${m.name}: "counterFactors" must be 1–3 non-empty one-line strings — what holds this name at this band rather than the next one, either way` };
      // MITIGATION MAY BE EMPTY, and the empty string is the ANSWER rather than the absence of one:
      // some names have nothing that would move them, and forcing a sentence there invents advice. The
      // key must still be present, so "nothing would move it" is a thing the turn said, not a thing it
      // forgot — an absent key and a considered "none" read identically on the page otherwise.
      if (typeof m.mitigation !== "string")
        return { ok: false, reason: `knockout_read_incomplete:${m.name}: "mitigation" is required (may be "" when nothing would move the band — but the key must be there, so a considered "none" is not confusable with an omission)` };
      // class arrays are Nice-class INTEGERS — they interpolate into report/email HTML, so a free-string
      // here is both a contract break and an injection surface (review 2026-07-17).
      for (const ck of ["classesSearched", "classesDriving"]) {
        if (m[ck] != null && (!Array.isArray(m[ck]) || !m[ck].every((n) => Number.isInteger(n) && n >= 1 && n <= 45)))
          return { ok: false, reason: `mark "${m.name}": ${ck} must be Nice-class integers (1–45)` };
      }
      const idx = ladder.length ? bandIdx(ladder, rating) : -1;
      if (ladder.length && idx <= materialIdxMax(ladder) && !(Array.isArray(m.classesDriving) && m.classesDriving.length))
        return { ok: false, reason: `mark "${m.name}": classesDriving is mandatory at "${rating}" (class-specific ratings — calibration rule 1)` };
      const groupsDefect = classGroupsDefect(m, ladder);
      if (groupsDefect) return { ok: false, reason: groupsDefect };
      // ── CONDITIONAL SINCE RF-15 v3, AND IT HAD TO MOVE WITH THE DOCTRINE ──────
      //
      // This demanded `registerEstimate` on every mark above the lowest band, unconditionally, citing
      // calibration rule 4 — the rule that is now retired. Shipping that retirement without this line
      // would break the lane outright rather than subtly: the seat stops emitting the field because its
      // doctrine no longer orders it, and this arm refuses every chunk. The two are one change.
      //
      // The replacement is the doctrine's own three states: estimation becomes CONFIRMATION once the
      // register actually ran. So the estimate is owed exactly where it is still the honest answer —
      // when this run holds no fetched records — and is not owed where it would be a guess printed
      // beside the filings it is guessing about.
      //
      // THE DRIVER'S READ, NOT THE SEAT'S. Whether the register ran is a fact about the run; a seat that
      // could assert it could waive its own requirement by claiming a lane it cannot see.
      // SKIPPED, NOT EMPTY. An empty carried list, a verified zero, a failed question and a listing that could not run are all
      // something other than a skip. Only a run that recorded the skip owes an estimate.
      const registerRan = registerLaneState(runDir).state !== "skipped";
      if (!registerRan && ladder.length && idx < ladder.length - 1 && !(typeof m.registerEstimate === "string" && m.registerEstimate.trim()))
        return { ok: false, reason: `mark "${m.name}": registerEstimate is required above the lowest band on a run that skipped the register (RF-15)` };
      // ── THE PER-MARK OPENING ASSESSMENT IS OWED ON A MULTI-MARK BATCH ───────
      //
      // ONLY on a multi-mark batch, and that is the whole scope of it. A single-mark run's document
      // keeps the batch paragraph — for one mark that paragraph IS about that mark, publish does not
      // blank it, and the page already opens with a model-authored read. Requiring a second one there
      // would buy a paragraph nobody renders.
      //
      // The blank this replaces only ever appeared on a per-mark document of a MULTI-mark run: the batch
      // paragraph names every mark, so publish blanked it rather than put other clients' marks on this
      // client's page, and nothing owed a replacement.
      //
      // Ruling: every mark's own report opens with a model-authored paragraph about that mark.
      // Required rather than optional, because the failure it replaces was a page that opened with
      // NOTHING and looked deliberate — publish blanked the batch paragraph on a per-mark document (it
      // names other clients' marks) and no one field owed a replacement.
      //
      // NO LENGTH CEILING, DELIBERATELY. The ruling is that this is not rationed. A floor only: a
      // one-line "assessment" is the shape that would satisfy a required field while giving the reader
      // less than the blank did, because a blank at least does not look like the answer.
      //
      // THE SIBLING-NAME RULE IS NOT CHECKED HERE, and that is a scope statement rather than an
      // omission. This validator sees ONE CHUNK, so it knows only the marks in it — a check written
      // here would refuse a sibling from this chunk, pass one from the next, and read like a complete
      // guard. The batch's full mark set is known at publish and in the fan-out arms, which is where
      // the residue rule is asserted.
      if (batchIsMultiMark && !(typeof m.assessment === "string" && m.assessment.trim().length >= 120))
        return { ok: false, reason: `mark "${m.name}": assessment is the opening paragraph this mark's own report leads with — required on a multi-mark batch, and at least a paragraph. A single line here reads as the answer while telling the reader less than the blank it replaced` };
      if (typeof m.assessment === "string" && SUMMARY_SECTION_BREAK_RE.test(m.assessment))
        return { ok: false, reason: `mark "${m.name}": assessment carries an "# " heading. A single hash opens a SECTION of the report, so this mark's summary ends at that line and the rest of it never reaches the client. Sub-headers are "## " or "### "` };
      if (isUnbrokenWall(m.assessment))
        return { ok: false, reason: `mark "${m.name}": assessment is ${String(m.assessment).trim().length} characters with no line break in it. Keep the length — it is not rationed and nothing here is asking you to cut it — but give it structure a reader can scan: sub-headers where the content divides, "- " bullets for the load-bearing points, a blank line between blocks` };
      // — the register reads and the per-finding weighed lists, both joined to the store.
      if (m.registerReads !== undefined && m.registerReads !== null) {
        if (!Array.isArray(m.registerReads))
          return { ok: false, reason: `mark "${m.name}": registerReads must be an ARRAY of { recordId, read, band? } rows, or omitted entirely` };
        const held = registerRecordIdsHeld(runDir);
        for (const row of m.registerReads) {
          const id = String(row?.recordId ?? "").trim();
          const read = String(row?.read ?? "").trim();
          if (!id) return { ok: false, reason: `mark "${m.name}": a registerReads row has no recordId — cite the record's own id, verbatim from the filings you were given` };
          if (!read) return { ok: false, reason: `mark "${m.name}": registerReads row "${id}" has an empty read. Omit the row rather than sending an empty one: a filing with no read keeps the card's neutral line, which is true` };
          if (!held.has(id))
            return { ok: false, reason: readNotHeld(m.name, id) };
          // The band is OPTIONAL and, when present, is the same closed vocabulary the mark's own rating
          // uses — the card prints it as this filing's rating, so a word outside the frozen ladder would
          // put a chip on the page in a dialect the framework does not define. Absence stays free: a read
          // with no band prints the read and no chip, which is what every run before this one produced.
          if (row?.band != null && String(row.band).trim()) {
            if (ladder.length && bandIdx(ladder, row.band) < 0)
              return { ok: false, reason: `knockout_band_unknown:${m.name}: registerReads row "${id}" carries band "${row.band}", which is not in the frozen ladder (${ladder.join(" / ")}) — rate the filing in the framework's own vocabulary, or omit the band and let the read stand alone` };
          }
          if (method !== undefined) {
            const ri = checkRegisterReadInputs(method, fw, row);
            if (ri.reason) return { ok: false, reason: `mark "${m.name}": ${ri.reason}` };
          }
        }
      }
      // — WHAT THE SEARCH RETURNED AND THE RATING DID NOT CARRY, each with its ground (ruled 2026-09-26).
      // Optional, exactly as `registerReads` above is: nothing found leaves the record without a reason,
      // and a row invented to fill the list would be the same defect with the rater's name on it. Unlike
      // `registerReads` the url is NOT joined against the mark's ledger — a refusal here costs a repair
      // turn, and nothing is gained by fabricating a reason for a page nobody will look up.
      if (m.setAside !== undefined && m.setAside !== null) {
        if (!Array.isArray(m.setAside))
          return { ok: false, reason: `mark "${m.name}": setAside must be an ARRAY of { url, ground } rows, or omitted entirely` };
        for (const row of m.setAside) {
          const url = String(row?.url ?? "").trim();
          const ground = String(row?.ground ?? "").trim();
          if (!url) return { ok: false, reason: `mark "${m.name}": a setAside row has no url — name the result you are setting aside by its own address, verbatim from the payload you were given` };
          // THE GROUND IS NOT LENGTH-BOUNDED, and `useKind` in the frame beside it is. The difference is
          // where each one goes: a kind of use is appended to every cell's QUERY, so three extra words are
          // searched in every cell and bury the spelling, while a ground is prose a reader reads, in the
          // same class as `registerReads[].read` and a finding's `basis` — both unbounded, for the same
          // reason. Capping it would buy nothing and would teach the rater to write half a reason.
          if (!ground) return { ok: false, reason: `mark "${m.name}": setAside row "${url}" has an empty ground. Omit the row rather than sending an empty one: a set-aside with no reason is not a decision` };
        }
      }
      for (const f of (Array.isArray(m.findings) ? m.findings : [])) {
        if (f?.weighedFilings === undefined || f?.weighedFilings === null) continue;
        if (!Array.isArray(f.weighedFilings))
          return { ok: false, reason: `mark "${m.name}": findings[].weighedFilings must be an ARRAY of register record ids, or omitted` };
        const held = registerRecordIdsHeld(runDir);
        for (const raw of f.weighedFilings) {
          const id = String(raw ?? "").trim();
          if (!id || !held.has(id))
            return { ok: false, reason: weighedNotHeld(m.name, f?.name, id) };
        }
      }
      if (m.degraded && !(Array.isArray(m.purpleNotes) && m.purpleNotes.some((n) => /manual verification/i.test(n))))
        return { ok: false, reason: `mark "${m.name}": degraded marks must carry the purple "Manual verification recommended" note (null-results doctrine)` };
      // The prose span the tone/quant/permission checks sweep GREW with the typed read: the
      // fields are the sentences a reader now sees FIRST, so a banned tone or a fabricated quantity in
      // `basis` reaches the page ahead of anything in `bullets`. A check whose span stops short of the
      // most prominent prose on the card is a check that stopped working the day the card changed.
      const prose = markProse(m);
      // — the model may not speak for the register lane. Checked over the mark's whole prose and
      // over this chunk's summary: the live defect was in the summary, and the fields are new surface
      // for exactly the same invention.
      const claim = [prose, c.chunkSummary].filter(Boolean).join("\n").match(REGISTER_CLAIM_RE);
      if (claim)
        return { ok: false, reason: `knockout_register_claim:${m.name}: "${claim[0].trim()}" — weigh the filings you hold and do not describe the search. The report states register coverage in code, from the run's own count sidecar; a summary that says the registers were not run, above a table of counts that were, is the contradiction this rule closes. Delete the clause` };
      const toneOrFigure = toneOrFigureRefusal(m, prose);
      if (toneOrFigure) return { ok: false, reason: toneOrFigure };
      // PR-5 — a "tool was blocked / lacked permission" explanation for missing coverage is a false
      // excuse on this lane too (register work is a PENDING framing here, never an outage story). Fires
      // in the chunk validator so the corrective ladder re-asks THIS chunk with the quoted lines.
      const perm = permissionProseChecks({ text: prose, surface: "findings", idSuffix: ":knockout", structural: true, cards: false }).filter((c) => !c.pass);
      if (perm.length) return { ok: false, reason: `mark "${m.name}": ${perm[0].detail}` };
      // THE TYPED RECORD. findings-model.mjs owns the shape; this is where it becomes a GATE.
      // Unconditional — no shape sniffing: this validator only ever reads a chunk THIS run's assess turn
      // just wrote, so a "looks like the old shape, validate it loosely" arm could only ever be a way to
      // skip the check. A resumed run holding a pre-change chunk file fails here and re-asks the turn
      // (pipeline-knockout.mjs koStage logs stage-stale and re-runs), which is the correct outcome: the
      // report renders `net`/`basis`/`evidence[]` and a prose row cannot fill them.
      //
      // The renumber this validator also performs is DELIBERATELY discarded here — `c` is a parse of the
      // chunk file and is thrown away, so the file on disk keeps the numbers the model wrote, which is
      // what an audit of the turn wants to read. The numbering that ships is written once, on the merged
      // artifact (validateMergedFindings below), which is the object every surface renders from.
      try { validateKnockoutFindings(m.findings, method === undefined ? { manifest: fw } : { manifest: fw, method }); }
      catch (e) { return { ok: false, reason: `mark "${m.name}": ${e.message}` }; }
      // A NAME IS NEVER RATED ABOVE THE WORST CARD ON ITS PAGE, refused here as well as on the merged artifact.
      // The merged gate's refusal fails the stage outside the corrective ladder, so the turn that could rate the
      // name again never heard why, and the run went back to the register listing. Refused at the chunk, the
      // same rule's own words reach this chunk's corrective turn. After the findings check, which settles bands.
      const above = markRatedAboveItsCards(fw, m);
      if (above) return { ok: false, reason: above };
      // URL-receipts gate: every cited URL ∈ that mark's raw payload (one function, three doors)
      const rec = knockoutReceipts(runDir, [m]);
      if (!rec.ok) return { ok: false, reason: rec.failures[0] };
    }
    return { ok: true };
  },
};

// ── Merged-findings validation + the pre-publish lint (code-side; structural gate) ───────────────────
/**
 * Did register analysis SURFACE LIVE FILINGS on this run? —.
 *
 * THE ONE DERIVATION, exported so the producer and this verifier ask the same question of the same file.
 * They disagreed: pipeline-knockout injected the standing caveat only when the seat supplied none AND the
 * register surfaced nothing, while the lint below required it UNCONDITIONALLY. Any run where the seat
 * supplied its own caveats — or where the register surfaced filings — failed by construction. R13's first
 * run ever died there with all four marks rated and its reasoning intact.
 *
 * Records present AND non-empty: a file that exists with nothing in it is a register that surfaced no
 * filings, which is exactly the case the caveat is still true for.
 */
export function registerSurfacedFilings(recordsPath, { read = readFileSync } = {}) {
  try {
    const doc = JSON.parse(read(recordsPath, "utf8"));
    const rows = Array.isArray(doc) ? doc : (doc?.records ?? doc?.marks ?? []);
    return Array.isArray(rows) && rows.length > 0;
  } catch { return false; }
}

/**
 * The survivor sentence's signature, and the engine's own caveats.
 *
 * MOVED HERE FROM pipeline-knockout SO THERE IS ONE DERIVATION, for the identical reason an earlier
 * change moved `registerSurfacedFilings`: the producer and the verifier were asking different questions of
 * the same array, and two predicates that must agree forever is how they stop agreeing.
 *
 * `pipeline-knockout.mjs` re-exports `SURVIVOR_BOUNDARY_RE` so its existing importers are untouched; the
 * import direction is producer -> verifier, and it cannot be the other way without a cycle.
 */
export { SURVIVOR_BOUNDARY_RE, isEngineAppendedCaveat };

/**
 * What the RATER actually supplied: non-blank, and none of the engine's own sentences.
 *
 * Blank entries were never caveats. They mattered because the producer counted them (`?.length`) while
 * the verifier did not, so an array of `["", "  "]` meant "the rater supplied two" to one side and
 * "supplied none" to the other — a second disagreement, hidden underneath the first.
 */
export function raterCaveats(list) {
  return (Array.isArray(list) ? list : [])
    .filter((c) => String(c ?? "").trim() && !isEngineAppendedCaveat(c));
}

/** A mark's prose as a reader meets it: every field the tone, figure and permission checks sweep. PURE. */
const markProse = (m) => [m.contextFraming, m.basis, ...(m.factors ?? []), ...(m.counterFactors ?? []), m.mitigation,
  ...(m.bullets ?? []), ...(m.purpleNotes ?? []), m.registerEstimate].filter(Boolean).join("\n");

/** The banned-tone or quantity refusal for a mark's prose, in the chunk gate's own words; null when clean. PURE. */
function toneOrFigureRefusal(m, prose = markProse(m)) {
  const banned = prose.match(BANNED_TONE_RE);
  if (banned) return `mark "${m.name}": banned tone "${banned[0]}" — measured tone only (the band colour carries urgency)`;
  const quant = prose.match(QUANT_CLAIM_RE);
  if (quant) return `mark "${m.name}": quantitative claim "${quant[0].trim()}" — describe nature and reach, never counts/figures`;
  return null;
}

export function validateMergedFindings(runDir, merged, plan) {
  const failures = [];
  if (merged?.schema_version !== 1) failures.push("schema_version must be 1");
  if (!merged?.batch?.executiveSummary || !String(merged.batch.executiveSummary).trim()) failures.push("batch.executiveSummary is required");
  // — THE VERIFIER LEARNS THE DOCTRINE'S OWN CONDITION, which the producer already
  // knew. This required the caveat unconditionally while pipeline-knockout injected it only when the seat
  // supplied none AND the register surfaced no filings. The seat was right and the lint was wrong: a run
  // where the rater writes its own matter-specific caveats failed by construction, and the message named
  // a missing caveat, sending a reader to the rater who had done nothing wrong.
  //
  // RF-10 v3: when register analysis ran AND surfaced live filings, the caveat is FALSE — it describes
  // work that already happened — so requiring it would be requiring an untruth.
  // — THE RATER'S CAVEATS, not the array. This filtered blanks only, so the survivor
  // sentence the engine appends unconditionally a few lines before the one call to this function made
  // `supplied` non-empty on every real document. Measured: the standing caveat entirely absent, the lint
  // silent. Six arms drove a shape the producer never emits.
  const supplied = raterCaveats(merged?.batch?.standardCaveats);
  // Searched across the WHOLE array, not just the rater's: the standing caveat is a specific sentence and
  // it counts wherever it sits. `supplied` answers "does this run owe one"; this answers "is one there".
  const caveats = (merged?.batch?.standardCaveats ?? []).map((c) => String(c ?? "")).join(" ");
  const owed = supplied.length === 0
    && !registerSurfacedFilings(paths(runDir).registerRecords);
  if (owed && !/register analysis may adjust/i.test(caveats)) {
    failures.push('the standing caveat ("Register analysis may adjust ratings in either direction") is '
      + "missing, and this run owes it: the rater supplied no caveats of its own and the register "
      + "surfaced no filings");
  }
  const marks = merged?.marks ?? [];
  // duplicates BEFORE the Map join (a Map would silently collapse a mark rated in two chunks while the
  // report renders both rows — review 2026-07-17)
  const keys = marks.map((m) => nameKey(m.name));
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) failures.push(`mark "${dup}" has more than one rating row — chunks overlapped; one row per mark`);
  const planned = new Set((plan?.marks ?? []).map((m) => nameKey(m.name)));
  const rated = new Map(marks.map((m) => [nameKey(m.name), m]));
  for (const p of planned) if (!rated.has(p)) failures.push(`planned mark "${p}" has no rating row`);
  for (const r of rated.keys()) if (planned.size && !planned.has(r)) failures.push(`rated mark "${r}" was never planned`);
  // degraded parity vs the DISK truth (belt-and-braces over the per-chunk check — resume-proof: the
  // payload/.failed sentinels are the driver's ground truth, never the model's echo)
  for (const m of marks) {
    const payloadExists = existsSync(join(runDir, "research", `${kebab(m.name)}.md`));
    if (!payloadExists && m.degraded !== true) failures.push(`mark "${m.name}" has no research payload but is not flagged degraded — a degraded mark can never be silently clean`);
    if (payloadExists && m.degraded) failures.push(`mark "${m.name}" has a research payload but is flagged degraded — held evidence must be assessed`);
  }
  // PR-5 — permission-prose backstop over the MERGED text (chunk files can predate the per-chunk check
  // on a resume): the batch summary + every mark's prose. Same check the clearance gate closes on: a
  // fabricated tool-blocked excuse never ships from either lane. NOTE the span — executiveSummary plus
  // each mark's contextFraming/bullets/purpleNotes/registerEstimate. It does NOT cover findings[].name /
  // .description, which the report renders onto the page; that span is picked up (as a FLAG, never a
  // refusal) by the publish-path lint added 2026-07-31.
  const mergedProse = [String(merged?.batch?.executiveSummary ?? ""), ...marks.map(markProse)].join("\n");
  for (const c of permissionProseChecks({ text: mergedProse, surface: "findings", idSuffix: ":knockout", structural: true, cards: false }).filter((x) => !x.pass))
    failures.push(c.detail);
  // THE CHUNK GATE'S TONE AND FIGURE CHECKS, AGAIN ON WHAT SHIPS. The review's rewrites reach the record through
  // this gate alone (pipeline-knockout.mjs), so a phrase or a figure the first pass would have refused is
  // refused here too, in the same words, and the rated record stands.
  for (const m of marks) { const toneOrFigure = toneOrFigureRefusal(m); if (toneOrFigure) failures.push(toneOrFigure); }
  // backstop, on the MERGED artifact — the same reason the permission check has one: a resume can
  // compose from chunk files written before this rule existed, and the register sentence is the one the
  // reader meets in the executive summary. The renderer owns register coverage; nothing else states it.
  {
    const claim = mergedProse.match(REGISTER_CLAIM_RE);
    if (claim) failures.push(`knockout_register_claim: "${claim[0].trim()}" — weigh the filings and do not describe the search; the report states coverage in code from the run's own count sidecar`);
  }
  // ── — the typed findings and their receipts, ON THE MERGED ARTIFACT ────────────────────────────
  // This function is the ONLY gate pipeline-knockout.mjs runs on the composed output, and until now it
  // checked the batch's prose and nothing about its findings: the per-chunk arm was the whole of both
  // checks, so a merged file assembled from chunk files that predate a validator change shipped
  // unchecked. Both arms run again here, over what actually gets written and published.
  //
  // validateKnockoutFindings MUTATES what it validates — THREE writes, not two: it normalises each band
  // to the manifest's own casing, trims `net` (both exactly as the clearance's validateBand does), and
  // RANKS AND RENUMBERS the findings 1…N. `merged` is the object pipeline-knockout.mjs then writes to
  // knockout-findings.json. That is the intent: the artifact carries the deck's word, not the model's
  // casing of it, and a drill-through key the machine wrote rather than one the model was asked for.
  //
  // THIS IS THE ONE DOOR THE RENUMBER LANDS AT, and it is why the ranked array is assigned back here
  // while the chunk gate discards it: a chunk file is the audit record of what the model wrote, and
  // nothing publishes from it. Everything a reader sees is rendered from `merged`.
  const manifest = readJsonOrNull(paths(runDir).framework);
  // The frozen method, as the chunk gate reads it. Here a corrupt copy refuses: this is the artifact that
  // ships, and a method nobody could read has checked nothing.
  const fm = frozenMethodOf(runDir, manifest);
  if (fm.invalid) failures.push(`knockout_method_unreadable: _driver/${FROZEN_METHOD_FILE} does not parse against this run's frozen framework (${fm.invalid})`);
  const method = fm.method;
  for (const m of marks) {
    // the second axis, canonicalised into the artifact — see KNOCKOUT_RATING_QUALIFIERS
    if (m.ratingQualifier != null) {
      const q = normalizeKnockoutQualifier(m.ratingQualifier);
      if (!q) failures.push(`knockout_qualifier_unknown:${m.name}: ratingQualifier "${m.ratingQualifier}" is not one of ${KNOCKOUT_RATING_QUALIFIERS.join(" / ")}`);
      else m.ratingQualifier = q;
    }
    // Per mark rather than one try: the batch's OTHER bad findings are worth naming in the same failure
    // list. Within a mark the first bad finding still wins (the validator throws token-first).
    // Assigned back only when the mark HAD an array: writing [] onto a mark that carried no findings key
    // would put a field in the artifact the stage never emitted.
    try { const ranked = validateKnockoutFindings(m.findings, { manifest, method }); if (Array.isArray(m.findings)) m.findings = ranked; }
    catch (e) { failures.push(`mark "${m.name}": ${e.message}`); }
    // The register reads' inputs, canonicalised into the artifact as the findings' are.
    for (const row of (Array.isArray(m.registerReads) ? m.registerReads : [])) {
      const ri = checkRegisterReadInputs(method, manifest, row);
      if (ri.reason) failures.push(`mark "${m.name}": ${ri.reason}`);
      else if (ri.inputs) row.inputs = ri.inputs;
    }
    const above = markRatedAboveItsCards(manifest, m);
    if (above) failures.push(above);
    const groupsDefect = classGroupsDefect(m, ladderOf(manifest));
    if (groupsDefect) failures.push(groupsDefect);
    else if (Array.isArray(m.classGroups)) m.classGroups = groupsHighestFirst(m.classGroups, ladderOf(manifest));
  }
  const receipts = knockoutReceipts(runDir, marks);
  failures.push(...receipts.failures);
  return { ok: failures.length === 0, failures, receipts: receipts.checked };
}

// ── A NAME IS NEVER RATED ABOVE THE WORST CARD ON ITS PAGE ───────────────────────────────────────────
//
// Three names went out rated a band above every conflict card on their own pages. Twelve cards across
// the three, all at the client's bottom band; three names a band above them; nothing on any page
// explaining the gap. The reviewing lawyer read the cards as right and the names as wrong.
//
// Nothing tied the two together. The name's band is the model's own `rating` and no check compared it
// with the bands underneath it — a gap the full clearance does not have, where the headline is computed
// from the worst live finding. The doctrine that produced the lift (the everyday-words floor) is retired
// in this change; this is the floor under it, so the same shape cannot arrive by another route.
//
// IT REFUSES AND ASKS AGAIN. It never lowers the band itself, and that restraint is the point: a page
// whose badge a script moved while its basis line still argues for the old band gives a reader a
// Manageable chip over a Medium argument, which is worse than the defect. The corrective ladder this
// failure list feeds re-dispatches the mark with the reason, and the model reasons the band again.
//
// A CARD IS A RATED ITEM ON THIS NAME'S PAGE — a `findings[]` record, or a `registerReads[]` row that
// carries a band. A register row's band is optional by design (a read with no band prints no chip), so
// a row without one is not a card and does not count; including it would invent a floor out of silence.
// There is no withdrawn state on a knockout finding — that is the clearance lane's concept and it does
// not exist here, so nothing is filtered for it. Whoever brings it over adds the filter with it.
//
// RATING BELOW THE WORST CARD STAYS ALLOWED. It has happened, and the one that was checked was reasoned
// — the worst card's holder touched only the edge of the request. This refuses one direction only.
//
// INDEX 0 IS THE WORST BAND, as `worstBand` below says in its own comment, so "above" is a SMALLER
// index. Written the other way round this check would pass on the exact production run it was written
// for and fire on correct ones; the arms assert the direction against a real four-band ladder rather
// than trusting this sentence.
const cardBands = (m) => [
  ...(Array.isArray(m?.findings) ? m.findings : []).map((f) => f?.band),
  ...(Array.isArray(m?.registerReads) ? m.registerReads : []).map((r) => r?.band),
].filter((b) => b != null && String(b).trim());

export function markRatedAboveItsCards(framework, m) {
  const ladder = ladderOf(framework);
  if (!ladder.length) return null;                       // no frozen ladder — the band checks above own that
  const mine = bandIdx(ladder, m?.rating);
  if (mine < 0) return null;                             // an unknown band is knockout_band_unknown's to name
  const idxs = cardBands(m).map((b) => bandIdx(ladder, b)).filter((i) => i >= 0);
  // NO CARDS, NOTHING TO BE ABOVE — and the code stops here deliberately.
  //
  // The doctrine says a name with nothing found against it takes the bottom band, and that belongs in
  // the reasoning where it is written (calibration rule 6). Enforcing it HERE would be a second rule in
  // code: a floor that forces a band down, which is what the ruling forbids in terms — "do not replace
  // the removed rule with another floor, cap or word list. The two rulings are the whole requirement."
  //
  // The first draft of this function did enforce it, and the e2e batch is what said so: a mark with no
  // cards, correctly rated Manageable on a five-band ladder, was refused because the bottom of that
  // ladder is Low. That is the retired rule's own shape — a band decided by something other than the
  // evidence on the page — arriving from the opposite direction.
  if (!idxs.length) return null;
  const worst = Math.min(...idxs);
  return mine < worst ? `knockout_rating_above_cards:${m?.name}: rated "${m?.rating}", above every card on its page — the worst is "${ladder[worst]}". Rate the name from its cards, or write the risk that lifts it as a finding of its own and rate it there. Rating BELOW the worst card is allowed and wants a sentence saying which card does not carry the name.` : null;
}

// worst band across the batch, in the frozen ladder's own order (index 0 = worst)
export function worstBand(framework, marks) {
  const ladder = ladderOf(framework);
  let worst = null, worstIdx = Infinity;
  for (const m of marks ?? []) {
    const i = bandIdx(ladder, m.rating);
    if (i >= 0 && i < worstIdx) { worstIdx = i; worst = ladder[i]; }
  }
  return worst ?? ladder[ladder.length - 1] ?? null;
}

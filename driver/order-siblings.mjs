// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// order-siblings.mjs — the other titles of the same order, each searched in its own job.
//
// One email ordered two titles, and a product that reads one name per search placed them as two jobs from the same
// message. Each run read the whole request, found the other title in it, and searched that title as an omission of its
// own: on one run, 21 of its 112 plan entries carried the other title's words. The other title had a job of its own,
// and its evidence belonged to that job.
//
// So a run reads its order's other jobs from the queue: the entries placed from the same message (`msgId`), other than
// its own. A sibling is covered only when its job exists, which here means its queue entry is live (queued, claimed,
// parked) or done; a sibling whose job failed, was cancelled or was refused as a duplicate is not covered, and its
// title stays this run's to search, as before.
//
// WHICH DIRECTIVES ARE THE SIBLING'S. Only words, never judgment: a word of the sibling's titles that is not a form of
// one of this run's own title words (one edit apart, or one the start of the other) is the sibling's own word. A
// variant directive whose item and every search term carry such a word is about the sibling, and a covered sibling's
// job answers it. A directive that also searches this run's own words keeps every term: shared evidence that is
// independently relevant stays here. Field and source directives are never the sibling's.
//
// The queue read is IMPURE and best-effort: an unreadable directory or entry is skipped, so a run with no queue to read
// keeps every directive it had.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PROSE_PARTS } from "./queue-markers.mjs";
import { orderedTitles, wordsOf, compactOf, oneEditApart } from "./ordered-titles.mjs";

/** A queue entry's state by its file name, or null when the name is not an entry (a prose sidecar, a result file). */
export function queueEntryState(name) {
  const n = String(name ?? "");
  if (/\.processing\.claimed-\S+$/.test(n)) return "live";
  const m = /\.(json|processing|postponed|done|failed|cancelled|duplicate)$/.exec(n);
  if (!m) return null;
  return m[1] === "done" ? "done" : ["json", "processing", "postponed"].includes(m[1]) ? "live" : "ended";
}
const baseOf = (name) => String(name).replace(/\.processing\.claimed-\S+$/, "").replace(/\.(json|processing|postponed|done|failed|cancelled|duplicate)$/, "");

/**
 * The order's other jobs: `[{ id, titles, state, covered }]`, one per job, read from the queue directories. `job` is this
 * run's own job; a job with no `msgId` has no siblings. IMPURE (reads the queue), never throws.
 */
export function readOrderSiblings(job, queueDirs = []) {
  const msgId = typeof job?.msgId === "string" ? job.msgId.trim() : "";
  if (!msgId) return [];
  const byId = new Map();
  for (const dir of queueDirs ?? []) {
    let names = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const state = queueEntryState(name);
      if (!state) continue;
      let order = null;
      try { order = JSON.parse(readFileSync(join(dir, name), "utf8")); } catch { continue; }
      if (!order || typeof order !== "object" || String(order.msgId ?? "").trim() !== msgId) continue;
      const id = String(order.id ?? baseOf(name));
      if (!id || id === String(job.id ?? "")) continue;
      // A queued entry may carry its name in a prose sidecar beside it, as the runner assembles it.
      const side = join(dir, `${baseOf(name)}${PROSE_PARTS.markName}`);
      if (existsSync(side)) { try { const v = readFileSync(side, "utf8").trim(); if (v) order.markName = v; } catch { /* the manifest's own name stands */ } }
      const titles = orderedTitles({ job: order });
      if (!titles.length) continue;
      const prior = byId.get(id);
      // One job can have more than one marker on a reclaim: a live or done marker covers it whichever is read first.
      const covered = state === "live" || state === "done";
      if (!prior || (!prior.covered && covered)) byId.set(id, { id, titles, state, covered });
    }
  }
  return [...byId.values()];
}

/** A sibling's own words: those that are no form of any of this run's title words. Words of fewer than 3 letters are
 *  never anyone's own. PURE. */
export function siblingOnlyWords(ownTitles, siblingTitles) {
  const own = ownTitles.flatMap((t) => wordsOf(t).map(compactOf));
  const sameWord = (a, b) => a === b || oneEditApart(a, b) || a.startsWith(b) || b.startsWith(a);
  const out = [];
  for (const w of siblingTitles.flatMap((t) => wordsOf(t).map(compactOf))) {
    if (w.length < 3 || own.some((o) => sameWord(w, o)) || out.includes(w)) continue;
    out.push(w);
  }
  return out;
}

/** Whether a text carries one of `words`, or a form of one (one edit apart, or the word extended). PURE. */
export function carriesWord(text, words) {
  return wordsOf(text).map(compactOf).some((w) => words.some((s) => w === s || w.startsWith(s) || (w.length >= 4 && oneEditApart(w, s))));
}

/**
 * Split firing directives into those this run keeps and those a covered sibling's job answers: `{ kept, covered }`,
 * each covered entry `{ directive, sibling: { id, titles } }`. PURE.
 */
export function splitSiblingDirectives(directives, { ownTitles = [], siblings = [] } = {}) {
  const live = (siblings ?? []).filter((s) => s?.covered).map((s) => ({ ...s, words: siblingOnlyWords(ownTitles, s.titles ?? []) }))
    .filter((s) => s.words.length);
  const kept = [], covered = [];
  for (const d of directives ?? []) {
    const terms = Array.isArray(d?.remedy?.terms) ? d.remedy.terms : [];
    const s = d?.layer === "variant" && live.find((x) => carriesWord(d.item, x.words) && terms.every((t) => carriesWord(t, x.words)));
    if (s) covered.push({ directive: d, sibling: { id: s.id, titles: s.titles } });
    else kept.push(d);
  }
  return { kept, covered };
}

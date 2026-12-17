// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FILING'S ACTIVITY: THE OFFICE'S DATED ENTRIES, KEPT EACH ONCE, AND WHICH OF THEM ARE NEW. PURE: NO CLOCK, NO DISK.
//
// A letter, an amendment, a protest entry or a Board action can matter while the filing's status stays where it was,
// so a watch keeps the office's own list of entries beside its status. Every reader hands its list in one shape, one
// part per list (the US prosecution history; the Board's entries):
//
//   { part, complete, through, entries: [entry] }
//
// `complete` is the reader's word that the list is the whole list for this filing as of this read. Coverage has three
// states, and none of them is ever read as another: no part at all is "not read", never "nothing happened"; a complete
// part with no entries is "read, none"; an incomplete part is "partial", so an entry missing from it says nothing.
//
// AN ENTRY IS NEW BY ITS KEY, NEVER BY ITS DATE. An office records entries late and on the same day, and replies come
// repeated and reordered. The key is the office's own entry number where it gives one; otherwise the entry's code and
// date (and, for a list whose entries have no number, the reader's `stamp`), counted, so two such entries on one day
// stay two and a repeated reply adds none. Wording, proceeding and document are kept but are not identity: two readers
// of one list fill them differently. A saved entry is matched by its number where code and date agree too, so a number
// the office reuses is a new entry; else by its content, so a filing read once through one reader and next through
// another is not reported again.
//
// THE TWO US READERS WRITE ONE HISTORY ENTRY'S CODE TWO WAYS. The single ST.96 reply's code has one character more at
// its end than the grouped reply's, and that character varies, so it cannot be added back. An entry read by one of
// them is the other's entry when the date agrees, one code is the other with that one character more, and the wording
// agrees, case and spacing aside, wherever both give it; a differing wording is another entry. Only across the two
// readers, one entry numbered and the other not, and only after every entry has been matched whole: within one reader
// codes are compared whole, so two distinct entries on one day whose codes share all but the last character stay two.
// An entry the store already holds in both forms (`readerTwins`) is never matched this way again, so a new entry is
// never taken for history the store already keeps twice.
//
// THE FIRST COMPLETE READ OF A PART IS ITS BASELINE: its entries are kept and nothing is announced. That holds for a
// new watch and for a watch that began before activity was read: no one is sent the history that came before. After
// the baseline, a check that finds new entries makes one activity event for the part, however many entries it found.
//
// What an entry means is the office's: its code, its category and its wording are kept as the office gives them. A
// prosecution entry is never taken for a status the filing held; a date is the office's, never the time of a read;
// and a date a Board sets is kept as it states it, never computed. An entry that disappears from a later reply is kept,
// and no entry is ever dropped to save room: an event or a person's history may name it.
//
// A CORRECTION (an entry the office marks as deleting or replacing another, which the reader says with `correction`)
// sits beside what it corrects and deletes nothing. Its scope is its proceeding, or for an extension of time, which has
// no proceeding number, the Board's type `EXT` (`scopeOf`).
//
// A list may come with days the source could not supply (`missing`, ranges of days, the Board's daily files): such a
// list is never whole, and the days stay named until a read without them.
//
// A LIST READ FORWARD FROM A DAY. A source that publishes only what changed each day (the Board's daily files) proves
// what those days hold and nothing about the filing's earlier record: no inventory, never "no proceedings". Such a part
// names its span, `from` and `through`. The first span read records where verified coverage starts; every day read
// since is kept, and a day not read stays a named gap however much later evidence arrives. An entry dated before
// coverage started is background, kept and shown, never news: a proceeding that changes brings its whole history, and
// none of it is told as if it happened today. An entry with no date is background too when its proceeding arrives
// with it; in a proceeding already on the record, an undated entry with a new key did not come with that history, and
// is news, its date left unknown. An entry dated within coverage is news, once, whenever its file arrives:
// one arriving after its own date is marked late. The office's date and the day the entry became available
// (`publishedOn`) are kept apart, and no time of day is made up for either.

export const ACTIVITY_PARTS = Object.freeze(["us-prosecution", "us-documents", "us-board"]);
export const BOARD_KINDS = Object.freeze(["extension-request", "extension-decision", "opposition", "other"]);

/** A filing's check times belong to this person only while they follow it. An ongoing failure
 * can overlap their start, but the start itself never counts as a successful check. Board
 * coverage is by office day, not the time at which a file was read. */
export function personalCoverage(a, start) {
  const day = start?.slice(0, 10);
  const since = (time) => (time && time < start ? start : time ?? null);
  const lastCompleteAt = a.lastCompleteAt < start ? null : a.lastCompleteAt ?? null;
  const through = a.through < day ? null : a.through ?? null;
  const missing = (a.missing ?? []).filter((g) => !day || g.to >= day).map((g) => (g.from < day ? { ...g, from: day } : g));
  const from = a.span && (through || missing.length) ? (a.span.from < day ? day : a.span.from) : null;
  const unverifiedSince = a.span && !missing.length && !a.failedSince ? null : since(a.unverifiedSince);
  return { complete: !unverifiedSince && !!lastCompleteAt, lastCompleteAt, unverifiedSince, from, through, missing,
    ...(a.failedSince ? { failedSince: since(a.failedSince) } : {}) };
}

const DAY = /^\d{4}-\d{2}-\d{2}/;
const text = (v) => {
  if (v == null) return null;
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = String(v).replace(/\s+/g, " ").trim();
  return t || null;
};
const day = (v) => (typeof v === "string" && DAY.test(v.trim()) ? v.trim().slice(0, 10) : null);

/**
 * One entry in the shared shape, or null when it is malformed: no code, no wording and no date, or a value of the wrong
 * kind. Numbers the office gives as numbers are kept as strings, so a stored "12" and a read 12 are one entry.
 */
export function activityEntry(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const out = {
    ref: text(e.ref),
    code: text(e.code),
    type: text(e.type),
    text: text(e.text),
    date: day(e.date),
    dates: [],
    proceeding: text(e.proceeding),
    document: text(e.document),
    stamp: text(e.stamp),
    board: BOARD_KINDS.includes(e.board) ? e.board : null,
    ...(e.proceedingCode ? { proceedingCode: text(e.proceedingCode) } : {}),
    correction: e.correction === true,
    scope: text(e.scope),
    publishedOn: day(e.publishedOn),
    publishedLate: e.publishedLate === true,
    link: null,
  };
  if (e.publishedOn != null && !out.publishedOn) return null;
  if (e.publishedLate != null && typeof e.publishedLate !== "boolean") return null;
  if (e.correction != null && typeof e.correction !== "boolean") return null;
  if (e.date != null && !out.date) return null;
  if (e.board != null && !out.board) return null;
  if (!out.code && !out.text && !out.date) return null;
  if (e.dates != null) {
    if (!Array.isArray(e.dates)) return null;
    for (const d of e.dates) {
      // A date the office states is kept with the office's own label, or none: never a field name shown as a word. Its
      // provenance (`field`, such as the Board's `due-date`) is kept, so only a due date is ever called Due.
      const label = text(d?.label), date = day(d?.date), field = text(d?.field);
      if (!date) return null;
      out.dates.push({ label, date, ...(field === "due-date" ? { field } : {}) });
    }
  }
  if (e.link != null) {
    const href = typeof e.link?.href === "string" ? e.link.href.trim() : "";
    if (!/^https:\/\//.test(href)) return null;
    // No label of our own: a link without the office's words is labelled by the screen that shows it.
    out.link = { href, label: text(e.link.label) };
  }
  return out;
}

/**
 * A reader's part in the shared shape, or null when it is no part at all. Malformed entries are dropped and make the
 * part incomplete: the list read is then not the whole list.
 */
export function activityPart(p) {
  if (!p || typeof p !== "object" || !ACTIVITY_PARTS.includes(p.part) || !Array.isArray(p.entries)) return null;
  const entries = p.entries.map(activityEntry);
  const dropped = entries.filter((e) => !e).length;
  const missing = [];
  let malformedGap = false;
  for (const g of Array.isArray(p.missing) ? p.missing : []) {
    const from = day(g?.from), to = day(g?.to ?? g?.from);
    if (!from || !to || to < from) { malformedGap = true; continue; }
    missing.push({ from, to });
  }
  if (p.missing != null && !Array.isArray(p.missing)) malformedGap = true;
  // The Board reader's own account of the days it could not read, one day each with its reason.
  for (const u of Array.isArray(p.days?.unread) ? p.days.unread : []) {
    const d = day(u?.day);
    if (!d) { malformedGap = true; continue; }
    missing.push({ from: d, to: d, ...(text(u.reason) ? { reason: text(u.reason) } : {}) });
  }
  const from = day(p.from), through = day(p.through), to = day(p.to) ?? through;
  // A span that cannot be placed proves no day: it is read as a list with no span, and not whole. Its end is `to`, the
  // last day asked for, read or not; `through` is the last day actually read.
  const span = from && (!to || to >= from) ? { from, ...(to ? { to } : {}) } : {};
  if (p.from != null && !span.from) malformedGap = true;
  return { part: p.part, complete: p.complete === true && dropped === 0 && !missing.length && !malformedGap, through, ...span,
    missing, entries: entries.filter(Boolean), ...(dropped ? { dropped } : {}) };
}

/** Each part a mapped record carries, once per part name; a second copy of a part makes the read ambiguous for it. */
export function activityOf(record) {
  if (!Array.isArray(record?.activity)) return null;
  const parts = new Map();
  for (const raw of record.activity) {
    const p = activityPart(raw);
    if (!p) continue;
    if (parts.has(p.part)) { parts.set(p.part, { part: p.part, complete: false, through: null, entries: [], ambiguous: true }); continue; }
    parts.set(p.part, p);
  }
  return parts.size ? [...parts.values()] : null;
}

// What identifies an entry without its number: fields every reader of a list fills alike.
/**
 * What ties a history row to a Board entry as one event (design's rule): the proceeding number, the date and the code,
 * each exactly as the office gave it. No code is translated into another; without a proceeding number nothing ties.
 */
export const tieOf = (e) => (e?.proceeding && e.date && e.code ? `${e.proceeding}\u0000${e.date}\u0000${e.code}` : null);
export const TIED_PARTS = Object.freeze({ "us-prosecution": "us-board", "us-board": "us-prosecution" });

const shift = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Ranges of days as one sorted list, adjoining and overlapping ranges joined. */
function joined(ranges) {
  const out = [];
  for (const r of [...ranges].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) {
    const last = out[out.length - 1];
    if (last && r.from <= shift(last.to, 1)) { if (r.to > last.to) last.to = r.to; } else out.push({ ...r });
  }
  return out;
}
/** The days of `range` that are not in `gaps`. */
function without(range, gaps) {
  let parts = [{ ...range }];
  for (const g of gaps) {
    parts = parts.flatMap((r) => (g.to < r.from || g.from > r.to ? [r]
      : [...(g.from > r.from ? [{ from: r.from, to: shift(g.from, -1) }] : []), ...(g.to < r.to ? [{ from: shift(g.to, 1), to: r.to }] : [])]));
  }
  return parts;
}
/** The days between coverage's start and the last day any read reached that were never read: a first day included. */
function gapsOf(span) {
  const gaps = [];
  let next = span.from;
  for (const r of span.read) { if (r.from > next) gaps.push({ from: next, to: shift(r.from, -1) }); if (shift(r.to, 1) > next) next = shift(r.to, 1); }
  if (span.to && next <= span.to) gaps.push({ from: next, to: span.to });
  return gaps;
}

/**
 * What a correction may concern: the reader's own `scope`; else the proceeding its reference names (`<scope>:<entry>`,
 * as the Board reader writes it, an extension's being `EXT:<serial>`); else its proceeding; else, for an extension of
 * time, the Board's type `EXT`.
 */
export function scopeOf(e) {
  const raw = e.scope ?? (typeof e.ref === "string" && e.ref.includes(":") ? e.ref.slice(0, e.ref.lastIndexOf(":")) : null)
    ?? e.proceeding ?? (String(e.type ?? "").toUpperCase() === "EXT" ? "EXT" : null);
  // One key both lists share: an opposition's or a cancellation's number as the history names it, `OPP:91000001` and
  // `91000001` alike; an extension keeps `EXT:<serial>`, having no number of its own.
  const typed = typeof raw === "string" ? /^([A-Z?]+):(.+)$/.exec(raw) : null;
  return typed && typed[1] !== "EXT" ? typed[2] : raw;
}

const contentOf = (e) => [e.code ?? e.text?.toUpperCase(), e.date, e.stamp].map((v) => v ?? "").join("|");
/** The list whose two readers write one entry's code with one character more or less (above). */
const TWO_FORMS = "us-prosecution";
/** One code is the other with exactly one character more at its end. Never true of two equal codes. */
export function oneCharacterMore(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return long.length === short.length + 1 && long.toUpperCase().startsWith(short.toUpperCase());
}
const wordingOf = (e) => (typeof e.text === "string" ? e.text.replace(/\s+/g, " ").trim().toLowerCase() : "") || null;
/**
 * The same office entry as the other US reader writes it: one numbered and one not, the date the same, one code the
 * other with one character more, and the wording the same wherever both give it.
 */
export function otherReadersEntry(a, b) {
  if (Boolean(a?.ref) === Boolean(b?.ref) || !a.date || a.date !== b.date || (a.stamp ?? null) !== (b.stamp ?? null)) return false;
  if (!oneCharacterMore(a.code, b.code)) return false;
  const wa = wordingOf(a), wb = wordingOf(b);
  return !wa || !wb || wa === wb;
}
const agrees = (a, b, part) => a.date === b.date && (a.code === b.code || (part === TWO_FORMS && oneCharacterMore(a.code, b.code)));

/**
 * Entries a list holds twice, once as each US reader wrote it: pairs of saved entries that otherReadersEntry joins,
 * with the wording given on both sides and agreeing, each entry in one pair at most. Returns a Set of every entry in a
 * pair. Pure; the entries are not changed.
 */
export function readerTwins(entries) {
  const twins = new Set();
  const list = Array.isArray(entries) ? entries : [];
  for (const a of list) {
    if (twins.has(a) || a.ref) continue;
    const b = list.find((x) => x !== a && !twins.has(x) && otherReadersEntry(a, x) && wordingOf(a) && wordingOf(x));
    if (b) { twins.add(a); twins.add(b); }
  }
  return twins;
}

/**
 * The announced entries of a saved US history that are proven second copies of an entry it already held, as a Map
 * from each one's key to the key of the earlier entry that proves it. Before the two readers' codes were matched, a
 * check could keep an entry a second time, in the other reader's form, and announce it. An announced entry is such a
 * copy only when the list kept, before it, an entry only the other reader wrote, joined to it by `otherReadersEntry`,
 * with wording on both sides. Each earlier entry proves at most one copy, and a copy never proves another. Anything
 * else stays news. Pure: it reads the saved list and changes nothing.
 */
export function provenRepeats(saved, part = TWO_FORMS) {
  const proven = new Map();
  if (part !== TWO_FORMS) return proven;
  const entries = Array.isArray(saved?.entries) ? saved.entries : [];
  const spent = new Set();
  const worded = (e) => Boolean(wordingOf(e));
  const announced = entries.filter((e) => e.firstSeq > 0 && e.firstSeenAt && worded(e))
    .sort((a, b) => (a.firstSeenAt < b.firstSeenAt ? -1 : a.firstSeenAt > b.firstSeenAt ? 1 : 0));
  for (const y of announced) {
    const numbered = Boolean(y.ref);
    const x = entries.find((o) => o !== y && !spent.has(o) && !proven.has(o.key) && o.firstSeenAt && o.firstSeenAt < y.firstSeenAt
      && worded(o) && otherReadersEntry(o, y) && (o.sources ?? []).every((s) => Boolean(s?.ref) !== numbered));
    if (!x) continue;
    spent.add(x);
    proven.set(y.key, x.key);
  }
  return proven;
}

/** The keys of a list's entries, in its order: by number where the office gives one, else by counted content. */
export function keysOf(part, entries) {
  const seen = new Map();
  return entries.map((e) => {
    if (e.ref) return `${part}:n:${e.ref}`;
    const c = contentOf(e);
    const k = (seen.get(c) ?? 0) + 1;
    seen.set(c, k);
    return `${part}:c:${c}~${k}`;
  });
}

/**
 * A part's saved state after one read of it. `saved` is the part's state or undefined; `read` a part from activityOf;
 * `seq` the sequence number an event would take. Returns `{ state, fresh, late }`: `fresh` the keys first seen in this
 * read after the baseline, `late` those of them dated before the newest entry already kept. The input is not changed.
 */
export function mergePart(saved, read, { at, seq, source }) {
  const s = saved ? structuredClone(saved) : { baselineAt: null, lastReadAt: null, lastCompleteAt: null, unverifiedSince: null, entries: [] };
  s.lastReadAt = at;
  s.firstReadAt ??= at;
  // How far the source says its list reaches, and the days it could not supply, as of this read.
  // A list kept by span takes both from its days alone (below): a read that names no span changes neither.
  if (!s.span) {
    if (read.through) s.through = read.through;
    s.missing = read.missing ?? [];
  }
  // A list read forward from a day: coverage starts at the first span read and never moves earlier; each day read is
  // kept, and the gaps are the days since the start that no read has supplied.
  const span = read.from ? { from: read.from, to: read.to ?? read.through ?? read.from } : null;
  if (span) {
    s.span ??= { from: span.from, read: [] };
    // A list with any entry refused as malformed proves none of its days: they stay gaps, its valid entries kept. A
    // reader that names the day an entry came from (`days.unread`) leaves only that day a gap.
    const days = span.to < s.span.from || read.dropped ? [] : without({ from: span.from < s.span.from ? s.span.from : span.from, to: span.to }, read.missing ?? []);
    s.span.read = joined([...s.span.read, ...days]);
    // How far any read reached, its unread days included: a span with no day readable still names its days.
    if (!s.span.to || span.to > s.span.to) s.span.to = span.to;
    delete s.failedSince;
    s.missing = gapsOf(s.span);
    s.through = s.span.read.length ? s.span.read[s.span.read.length - 1].to : s.through ?? null;
  }
  const fresh = [], late = [];
  const newest = s.entries.reduce((m, e) => (e.date && (!m || e.date > m) ? e.date : m), null);
  const byRef = new Map(s.entries.filter((e) => e.ref).map((e) => [e.ref, e]));
  // Content matches are counted, so two identical saved entries take two identical new ones and no more.
  const byContent = new Map();
  for (const e of s.entries) { const c = contentOf(e); if (!byContent.has(c)) byContent.set(c, []); byContent.get(c).push(e); }
  const used = new Set();
  const taken = new Set(s.entries.map((e) => e.key));
  // The proceedings already on the record before this read: an undated entry in one of them is new evidence.
  const knownScopes = new Set(s.entries.map(scopeOf).filter(Boolean));
  const keys = keysOf(read.part, read.entries);
  const take = (match, e) => {
    used.add(match);
    // The key it was first kept under stays: events already name it.
    if (!match.ref && e.ref) { match.ref = e.ref; byRef.set(e.ref, match); }
    if (!match.sources.some((x) => x.source === source && x.part === read.part && x.ref === e.ref)) match.sources.push({ source, part: read.part, ref: e.ref, link: e.link });
  };
  // The US history's entries no saved entry takes whole wait until every one has been tried whole (above).
  const waiting = [];
  read.entries.forEach((e, i) => {
    let match = e.ref ? byRef.get(e.ref) : null;
    // A Board entry whose number comes back with other content may be the Board renumbering, not a new entry: it is
    // kept beside the first and told to nobody.
    const renumbered = Boolean(match && !agrees(match, e, read.part) && read.part === "us-board");
    if (match && !agrees(match, e, read.part)) match = null;
    if (!match) {
      // A saved entry without a number, or a read entry without one, is matched by content: the same entry through
      // another reader. Two entries that both have numbers are never one because their content agrees.
      match = (byContent.get(contentOf(e)) ?? []).find((m) => !used.has(m) && (!m.ref || !e.ref));
    }
    if (match) { take(match, e); return; }
    if (read.part === TWO_FORMS) waiting.push({ e, i, renumbered });
    else keep(e, i, renumbered);
  });
  if (waiting.length) {
    const twins = readerTwins(s.entries);
    const free = (m, e) => !used.has(m) && !twins.has(m) && otherReadersEntry(m, e);
    // Entries whose wording both readers give and agrees are paired first, so an entry with other words on the same day
    // never takes the saved entry its own twin needs; then entries one reader gives no wording for.
    for (const both of [true, false]) {
      for (const w of waiting) {
        if (w.taken) continue;
        const m = s.entries.find((x) => free(x, w.e) && Boolean(wordingOf(x) && wordingOf(w.e)) === both);
        if (m) { w.taken = true; take(m, w.e); }
      }
    }
    for (const w of waiting) if (!w.taken) keep(w.e, w.i, w.renumbered);
  }
  function keep(e, i, renumbered) {
    const ev = { source, part: read.part, ref: e.ref, link: e.link };
    // A key already taken (a number the office reused for another entry) is counted on, so each entry keeps its own.
    let key = keys[i];
    for (let n = 2; taken.has(key); n++) key = `${keys[i]}~${n}`;
    taken.add(key);
    // News after a whole list's baseline; on a list read forward, news when dated within coverage, else background.
    // An entry a forward list cannot date cannot be placed after anyone's start: it is kept and shown, never news.
    const news = !renumbered && (s.span ? (e.date ? e.date >= s.span.from : knownScopes.has(scopeOf(e))) : Boolean(s.baselineAt));
    const kept = { key, ...e, publishedOn: e.publishedOn ?? (span ? span.to : null), firstSeenAt: at, firstSeq: news ? seq : 0,
      ...(s.span && !news ? { background: true } : {}), ...(renumbered ? { renumbered: true } : {}), sources: [ev] };
    s.entries.push(kept);
    if (e.ref) byRef.set(e.ref, kept);
    if (news) {
      fresh.push(kept.key);
      if (e.date && ((newest && e.date < newest) || (span && e.date < span.from))) late.push(kept.key);
    }
  }
  if (read.complete) {
    s.lastCompleteAt = at;
    s.unverifiedSince = null;
    s.baselineAt ??= at;
  } else if (s.span && span) {
    // Never whole, and verified for its days: unverified exactly while a day since coverage started is unread.
    s.unverifiedSince = s.missing.length ? s.unverifiedSince ?? at : null;
  } else {
    s.unverifiedSince ??= at;
  }
  return { state: s, fresh, late };
}

/** A part the read named nothing about: what was saved stays, and the part is unverified from now until a complete read. */
export function unreadPart(saved, { at }) {
  if (!saved) return null;
  const s = structuredClone(saved);
  s.unverifiedSince ??= at;
  // A list read forward whose reader could not run: no day is proved, whatever days earlier reads verified.
  if (s.span) s.failedSince ??= at;
  return s;
}

const FIELDS = ({ key, ref, proceedingCode, code, type, text, date, dates, proceeding, document, stamp, board, correction, publishedOn, publishedLate, background, link, sources }) =>
  ({ key, ref, ...(proceedingCode ? { proceedingCode } : {}), code, type, text, date, dates, proceeding, document, stamp, board, correction, publishedOn: publishedOn ?? null, publishedLate: publishedLate === true, background: background === true,
    link, sources: sources.map((s) => ({ ...s })) });

/**
 * An entry as a person sees it, from the filing's `activity`, for a view and a notice alike. One event seen in the
 * history and in the Board's list is one line, the Board's: its wording, its dates and its link, with the sources of
 * both.
 */
export function activityLine(activity, x) {
  const twin = x.tiedTo ? activity?.[x.tiedTo.part]?.entries.find((t) => t.key === x.tiedTo.key) : null;
  if (!twin) return FIELDS(x);
  const board = x.tiedTo.part === "us-board" ? twin : x, history = board === x ? twin : x;
  return { ...FIELDS(board), sources: [...FIELDS(board).sources, ...FIELDS(history).sources] };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// The identifier matcher and the operator-identity battery, as ONE implementation.
//
// WHY THIS FILE EXISTS. Three callers need to agree on what "this line names a retired identity"
// means: the corpus sweep in driver/test/no-client-identifiers.test.mjs, that file's own construction
// assertions and planted canary, and the publication scan that reads every blob in the history
// (scripts/publication-scan.mjs). They have already drifted once — the test's own comment records that
// when three places each rebuilt the regex, a fix to one was not a fix to the others, and the retired
// publication gate was a fourth copy with its own spelling of the same rules. A matcher with four
// spellings has four answers, and the one that matters is whichever the reader did not run.
//
// So the rules live here and nowhere else. Anything that wants to know whether a line is clean imports
// from this file.
//
// THE TABLE IS NOT HERE. shared/identifier-sentinels.mjs owns the names (sentinels, or sentinels ∪ the
// private roster). This file owns only the matching — it names no identity of its own beyond the
// platform tokens ALLOWED_CONTEXT has to spell out, which is why it declares itself in
// DECLARATION_SOURCES.
import { createHash } from "node:crypto";
import { inflateSync, inflateRawSync } from "node:zlib";

// ── the platform and public-register exemption ────────────────────────────────────────────────────
//
// Two classes of legitimate look-alike must survive, and they are why this cannot be a bare grep:
//   PLATFORMS — "Microsoft Store", apps.microsoft.com, Xbox: the storefronts the common-law lane
//     actually searches. Renaming them breaks real searches.
//   PUBLIC REGISTER OWNERS — Apple/Amazon/Microsoft/Google as third-party trademark holders, and real
//     public products (AMAZON SILK, Iron Galaxy Studios). Public register data is not client data.
// — THE EXEMPTION IS TWO RULES, AND THEY WERE ONE CONSTANT.
//
// It skipped the whole LINE. The reason it exists is token-level — `Microsoft Store` is a storefront the
// common-law lane genuinely searches, so the platform word must survive — but applying it per line made
// every OTHER roster name on that line exempt too. In a marketplace-search doctrine file the rows are
// `| <mark> | <platform> | <result> |`, so the platform column was exempting the mark column on every
// row, and five occurrences of a ruled-real mark were invisible. Not reported, not counted, not listed
// as skipped: the file simply read clean.
//
// Separated because they are genuinely different rules and the constant said nothing about which was
// which:
//
//   TOKEN-SCOPED — a phrase that is a legitimate name in its own right. It exempts ITSELF and nothing
//   else on the line. A roster name elsewhere on the same line is still a hit.
//
//   LINE-SCOPED — a phrase describing what the LINE IS. `owner-bound` and `watchlist owner` mark a line
//   as being about an owner relationship, where a name is the subject matter rather than a leak. Those
//   keep the old whole-line behaviour, which is correct FOR THEM.
//
// The split is itself the improvement the finding asked for: an author adding an alternative now has to
// decide which kind it is, and the two lists say what that decision means.
// — A SEPARATOR IS A BOUNDARY IN THE TEXT, and the matcher only ever knew about escapes.
//
// A space in a multi-word entry rendered as `\s*&?\s*`, so the matcher fired on `Foo Bar`, `FooBar`
// and `Foo&Bar` — and missed `foo-bar`, `foo_bar` and `foo.bar`, which is exactly how a mark is written
// once it becomes a slug, a filename, a run ref or a kebab identifier. 86 occurrences read clean on the
// tracked tree, the heaviest of them a real matter's run slug in captured fixtures.
//
// THIS IS ONE STEP OVER. That fix taught the matcher that an escape is not a letter: `\n` before a
// name is a boundary in the text though it is the letter `n` in the source. A hyphen between the words
// of a multi-word mark is the same fact — a boundary in the text the matcher read as a non-match. The
// lesson landed for the encoding case and never for the punctuation case.
//
// `/` IS INCLUDED, and it closes an inconsistency rather than opening a question: `unescapeBoundaries`
// already turns `%2f` into a space, so the percent-encoded form fired while the literal slash form did
// not. Two spellings of one thing, and the guard disagreed with itself about them.
//
// THE COST IS REAL AND IT WAS MEASURED, not assumed. A hyphen-tolerant match on an entry that is an
// ordinary word pair can pull in prose, so this was run against the whole tracked tree with the live
// roster armed before it landed. See the PR for the counts.
const SEPARATOR_CLASS = "[\\s._/-]*&?[\\s._/-]*";

export const ALLOWED_TOKEN_CONTEXT =
  /apps\.microsoft\.com|microsoft store|store\.steampowered|xbox|itch\.io|amazon\.com\/silk|amazon silk|iron galaxy|ironwhisk|iron-whisk|of (?:Apple|Amazon|Microsoft|Google)'s|\bMicrosoft \d+\/\d+/i;

export const ALLOWED_LINE_CONTEXT = /owner-bound|watchlist owner/i;

// ── THE CLOUD, AS A BILLING ROUTE ──────────────────────────────────────────────────────────────────
//
// Claude can be paid for through a cloud account, and one of the three clouds is Azure. The roster
// retires the same word as a client, so every sentence about paying through that cloud was refused as a
// retired identity: 67 of the 99 hits over the tree on 2026-09-18, and 11 lines of a release's squash
// message.
//
// EXACTLY AS WIDE AS THE EVIDENCE, AND NO WIDER. Only the names the product itself ships for that route
// are exempt: the cloud's name, its Foundry service, and the three clouds named as a list. Case-sensitive,
// because that is how the product spells them. The bare word is never exempt, in any casing, and a
// sentence that used it as shorthand for the cloud was reworded to say Azure instead.
//
// AND NOT IN CAPTURED DATA. A frozen demo run and a captured register fixture hold third parties' own
// text: a course title that happens to name the cloud is not a billing route, so there the rule does not
// apply and the hit is reported as it always was.
export const CLOUD_ROUTE_CONTEXT = /\bMicrosoft Azure\b|\bMicrosoft Foundry\b|\bGoogle(?: Cloud)?,\s+Microsoft(?: Azure)?\s+or\b/;

/** A frozen demo run, anywhere under `demo/<product>/run/`: what the engine read, captured whole. */
const FROZEN_RUN_RE = /(?:^|\/)demo\/[^/]+\/run\//;

/**
 * Kept as the union so nothing that merely ASKS "is this line exempt at all" has to learn the split.
 * Callers deciding whether to REPORT a hit must use the two above — this one cannot tell you which
 * token earned the exemption, which is the whole defect names.
 */
export const ALLOWED_CONTEXT =
  new RegExp(`${ALLOWED_LINE_CONTEXT.source}|${ALLOWED_TOKEN_CONTEXT.source}`, "i");

/**
 * A SOURCE-LEVEL ESCAPE IS NOT A LETTER.
 *
 * A retired real customer sat in the repo verbatim and the guard declined it. The line had the shape
 * the `Lumeris` sentinel now stands in for:
 *
 *   ownNames:'Marlowe Holdings\nLumeris', ...
 *
 * The character before the name is the `n` of an escaped `\n` inside a JavaScript string, so the
 * leading `(?<![A-Za-z0-9])` saw `nLumeris` and refused. The name was sitting in the same string as its
 * own demo twin.
 *
 * Escapes become spaces before matching, which fixes the class rather than that one line: `\n`, `\t`,
 * `\r` and `\\` in any quoted source, HTML numeric and named entities, and `%20`-style percent escapes.
 * A boundary in the SOURCE is a boundary in the TEXT, whatever the encoding.
 *
 * READ AS A LEXER READS THEM, and two misreadings of Windows paths to Node's executable are why
 * (2026-09-22). Both reported a three-letter mark, spelled by the letters after the path's last `\n`,
 * that was not there:
 *
 *   - `\\` is consumed as a pair, in the same left-to-right pass as the others. Replaced in a separate
 *     pass after `\n`, the second backslash of a pair was read as the start of `\n`.
 *   - A Windows path written raw — drive letter, colon, ONE backslash, as in a comment, a doc or a TOML
 *     literal — holds no escapes, so its backslashes are left as separators. A separator is already a
 *     boundary, and reading `\n` there also broke a lowercase name that starts with n, r, t, f or v.
 *     The escaped form (`C:\\`) is not a raw path, so an escape beside a path in a string is still read.
 */
const BACKSLASH_ESCAPE = /\\(?:[\\nrtfv0]|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2})/g;

// A RAW PATH IS NOT ONLY AN ABSOLUTE ONE. The drive-letter form was the only one recognised, so the same
// misreading came back on the relative forms: `.\node_modules\.bin` and `<prefix>\node_modules` were read
// as holding an escaped newline, which ate the `n` and left the three letters after it standing at the
// front of a word. Three occurrences on the public tip, in a CI workflow and a test.
//
// The anchors below are what makes a backslash a separator rather than an escape, and each is a shape a
// path is written in and a string literal is not. A backslash after a LETTER is deliberately not an anchor:
// that is the escape the rule exists for, and the arms pin it.
//
// EACH ANCHOR MATCHES ONLY THE SHAPE ITS COMMENT CLAIMS, and the first version of this did not. `[>%]` alone
// read ANY closing angle or percent before an escape as a path — `rose to 50%\nNorvale`, `cmd >\nNorvale` —
// and `\.{1,2}` read the last two dots of an ellipsis as `..\`. In each of those the escape was left
// unescaped, the `n` stayed glued to the name, and A REAL NAME WENT UNFOUND. That is the worse of this
// rule's two failure directions, and it is the one a widened anchor buys.
//
// THE RESIDUE, said here so it is not a surprise: `a<b>\nNorvale` still reads as a path, because `<b>` is
// indistinguishable by shape from `<root>`. A closing HTML tag immediately before an escape, with a name
// straight after it, is not caught. A minimum length inside the angles would be an arbitrary line through
// real stand-ins, so this is recorded rather than fixed.
const PATH_TAIL = "[^\"'`<>|?*\\r\\n]*";
const RAW_WINDOWS_PATH = new RegExp([
  // C:\… — a drive letter
  "(?<![A-Za-z0-9])[A-Za-z]:\\\\(?!\\\\)",
  // .\… and ..\… — relative. The dot in the lookbehind is what stops an ellipsis reading as `..\`.
  "(?<![A-Za-z0-9.])\\.{1,2}\\\\(?!\\\\)",
  // <prefix>\… — a stand-in for the first segment, as a comment or a doc writes it
  "(?<=<[A-Za-z_][A-Za-z0-9_]*>)\\\\(?!\\\\)",
  // %TEMP%\… — an environment variable, as a script writes it
  "(?<=%[A-Za-z_][A-Za-z0-9_]*%)\\\\(?!\\\\)",
].map((anchor) => anchor + PATH_TAIL).join("|"), "g");

export const unescapeBoundaries = (line) => {
  let out = "", at = 0;
  for (const m of line.matchAll(RAW_WINDOWS_PATH)) {
    out += line.slice(at, m.index).replace(BACKSLASH_ESCAPE, " ") + m[0];
    at = m.index + m[0].length;
  }
  return (out + line.slice(at).replace(BACKSLASH_ESCAPE, " "))
    .replace(/&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, " ")
    .replace(/%[0-9a-fA-F]{2}/g, " ");
};

/**
 * Does this entry fire on this line?
 *
 * The trailing guard is dropped for a name distinctive enough that a longer token containing it is the
 * same name wearing a suffix, so such a name also fires where letters follow it. The LEADING guard always
 * stays, which keeps this a word-boundary family rather than bare containment: the name still cannot fire
 * inside a longer word that only ends with it.
 *
 * @param {string} name       the entry, spelled as the table spells it
 * @param {string} line       a line of source, already through unescapeBoundaries
 * @param {Set<string>} suffixable  entries whose trailing guard is dropped
 */
export function firesOn(name, line, suffixable) {
  return matchSpans(name, line, suffixable).length > 0;
}

/**
 * WHERE the name matched, not merely whether.
 *
 * The exemption used to skip the whole line, so a storefront in one table column exempted a real mark
 * in another. Deciding that per hit needs the hit's position, which `firesOn` threw away — so the regex
 * work lives here and `firesOn` is the boolean view of it. One matcher, two questions, and no second
 * pattern that can disagree with the first.
 *
 * @returns {{start: number, end: number}[]}
 */
export function matchSpans(name, line, suffixable) {
  const body = name.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&").replace(/ /g, SEPARATOR_CLASS);
  const tail = suffixable.has(name) ? "" : "(?![A-Za-z0-9])";
  const re = new RegExp(`(?<![A-Za-z0-9])${body}${tail}`, "gi");
  const out = [];
  for (const m of String(line).matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length });
  return out;
}

/**
 * Does an exempting phrase actually COVER this hit, or merely share its line?
 *
 * A token-scoped exemption earns its keep only where it OVERLAPS the match: `Microsoft Store` exempts
 * the word Microsoft inside itself, and exempts nothing in the next column of the same table row.
 */
/**
 * Is this name REPORTABLE on this raw line — the one question every caller actually has.
 *
 * Exported because the declaration-liveness test asked it a second way and got a different answer: it
 * skipped lines on the union constant, so a storefront token made a declaration look dead when the
 * scanner was reporting the very hit it covers. Two answers to one question, which is the shape that
 * has cost this file three defects. There is now one implementation and both callers use it.
 *
 * Takes the RAW line and does its own unescaping, so no caller can forget that step.
 */
export function reportableOnLine(name, rawLine, suffixable, { cloudRoute = true } = {}) {
  if (ALLOWED_LINE_CONTEXT.test(rawLine)) return false;
  const text = unescapeBoundaries(rawLine);
  return matchSpans(name, text, suffixable).some((sp) => !tokenExemptionCovers(text, sp, { cloudRoute }));
}

function tokenExemptionCovers(line, span, { cloudRoute = true } = {}) {
  const contexts = [new RegExp(ALLOWED_TOKEN_CONTEXT.source, "gi")];
  if (cloudRoute) contexts.push(new RegExp(CLOUD_ROUTE_CONTEXT.source, "g"));
  for (const rx of contexts) {
    for (const m of String(line).matchAll(rx)) {
      const s = m.index, e = m.index + m[0].length;
      if (span.start < e && s < span.end) return true;   // overlap, in either direction
    }
  }
  return false;
}

/** Whether the cloud-route exemption applies in this file: everywhere but captured third-party data. */
export const cloudRouteApplies = (file) => !isCapturedRegisterData(file) && !FROZEN_RUN_RE.test(String(file ?? ""));

// ── CAPTURED PUBLIC-REGISTER DATA ─────────────────────────────────────────────────────────
//
// `providers/*/test/fixtures/` holds vendor responses captured live from public trademark registers.
// They carry real registrants, attorneys and mark texts — third parties, surfaced by a search for
// something else entirely — and the roster retires ordinary English words. So the two collide by
// construction, and the collision arrives ASYNCHRONOUSLY: the private roster gains an entry and `main`
// goes red under a tree that nobody touched. That happened on 2026-08-16.
//
// WHAT IS NOT DONE ABOUT IT, and why. No path here is exempt, and none will be: captured data is the
// ONE place a genuine client identifier could hide in a fixture, so a sweep that stops looking there
// stops being a sweep. The one-line exemption is the tempting fix and it is the wrong one.
//
// What is done is the cheap half — the hit says what kind of file it landed in, so the reader is not
// diagnosing a mystery, and `scripts/check-capture.mjs` lets whoever captures a fixture check it
// against the current roster before writing rather than finding out from CI.
// TWO CORPORA, ONE KIND OF FILE. `demo/<product>/run/_records/` joined this on 2026-09-05: the frozen
// demo runs carry the register records the engine actually retrieved, which is the same thing a
// provider fixture is and arrived by the same route. It was not here because the demo tranche landed
// after this predicate was written, and the omission was found the way says these are found —
// a hit on a tree nobody had touched, reported BY VALUE into a scan report, which is precisely what
// the entry-number format above exists to prevent.
const CAPTURED_REGISTER_RE = /(?:^|\/)(?:providers\/[^/]+\/test\/fixtures|demo\/[^/]+\/run\/_records)\//;

/** Is this path captured vendor data — full of third-party names by construction? */
export const isCapturedRegisterData = (file) => CAPTURED_REGISTER_RE.test(String(file ?? ""));

/**
 * What a reader needs after a hit lands in captured data. Printed ONCE per report rather than per hit,
 * and it names no identity.
 */
export const CAPTURED_DATA_GUIDANCE =
  "One or more hits are in CAPTURED PUBLIC-REGISTER DATA (providers/*/test/fixtures/). Those files hold "
  + "real third-party registrants by construction, and the roster is a PRIVATE file that moves "
  + "independently of this tree — so a red run with no diff means the roster gained an entry, not that "
  + "anything here changed. Two possibilities and no third: (a) an unrelated third party whose name "
  + "contains the entry — RE-CAPTURE the fixture from a different term and check it with "
  + "`node scripts/check-capture.mjs <file>` before writing; or (b) a genuine identifier of ours — remove "
  + "it. Do NOT exempt the path: captured data is the one place a real identifier could hide unseen.";

// ── A PUBLISHED DICTIONARY, PINNED TO ITS BYTES ─────────────────────────────────────────────
//
// The roster retires ordinary English words, and a dictionary is every ordinary English word, so the
// two collide by construction and, like captured register data, the collision arrives on a tree
// nobody touched: the private roster gains an entry and the word list goes red. Unlike captured data,
// nothing of ours can be in it. It is a published third-party list (the file's header names it and its
// licence) that no client, matter or run ever wrote to.
//
// SO THE EXEMPTION IS FOR THESE BYTES, NOT THIS PATH. Each entry pins the file's SHA-256 as it was
// vetted. Change one line, a name slipped in among the words, and the hash no longer matches: the file
// is scanned in full again like any other, and the pin moves only in a commit that says it re-vetted.
// A name hidden in a dictionary is therefore still a finding, and a name anywhere else never was
// exempt.
export const PINNED_DICTIONARIES = Object.freeze({
  "driver/wordlists/en.txt": Object.freeze({
    sha256: "8021ad10f94da2a549f60db93fcf761156458fd682e1095e81f93db6843fb636",
    what: "SCOWL size 50, American: the one-letter neighbourhood filter's ordinary-word list",
  }),
});

/** Is this file a pinned dictionary whose bytes are exactly the ones that were vetted? */
export function isPinnedDictionary(file, text) {
  const pin = PINNED_DICTIONARIES[String(file ?? "")];
  return Boolean(pin) && createHash("sha256").update(String(text)).digest("hex") === pin.sha256;
}

// ── A PICTURE IS SWEPT FOR THE TEXT IT CARRIES, NOT FOR ITS PIXELS ───────────────────────────────
//
// Decoded as utf8, a screenshot's compressed image data is a few hundred kilobytes of random-looking
// characters, and a short entry, matched case-insensitively between two non-letters, turns up in it by
// chance. By arithmetic, a three-letter entry does so in about one picture of 300 KB in twelve. The
// sweep then reports a name nobody wrote, and while the guard is red for that reason a real hit beside
// it goes unseen. A utf8 decode never throws, so a reader that meant to skip binary files by catching
// the decode skipped nothing.
//
// Skipping pictures outright would be the opposite mistake: a picture carries text, and a name can sit
// in its author, caption or title fields. So for the two picture formats the tree carries, the sweep
// reads every part of the file except the compressed bytes:
//   PNG   every chunk but the image data (IDAT, and fdAT for animation frames). Compressed text (zTXt,
//         and iTXt when flagged) is inflated and read. An ICC profile (iCCP) is read for its name; its
//         compressed body is skipped.
//   JPEG  every marker segment, which includes the EXIF, XMP and ICC metadata and any comment. The
//         entropy-coded image data after each start-of-scan marker is skipped.
// Bytes after a picture's end marker are read: a file can carry an appendix.
//
// A ZIP ARCHIVE IS READ ENTRY BY ENTRY: each entry's name, and each entry
// decompressed and read as the file it is, so an archive inside an archive is unpacked the same way and a picture
// inside one is read for its text. An archive's compressed bytes are never read as text: they matched a short
// roster entry by chance the way a picture's did.
//
// A FONT IS PASSED OVER. It carries glyphs and its own name and licence, not this product's text, and its compressed
// tables would only raise chance matches. It is not read, and `readForNames` says so, so a sweep can count it and
// name it as passed over: an absence stays a finding, never a clean read.
//
// A FILE THAT DOES NOT PARSE IS READ WHOLE, as every file was before. A truncated or mislabelled picture or
// archive can then still raise a chance match, which costs a red. Reading less on a parse failure would let a
// name pass unread, and that is the failure this sweep exists to prevent. Another compressed format is read
// whole for the same reason.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IMAGE_DATA = new Set(["IDAT", "fdAT"]);
// A compressed text chunk inflates to at most this, so a crafted chunk cannot exhaust memory; a larger
// one throws, and the file is then read whole.
const INFLATE_LIMIT = 1 << 26;

/**
 * The text of a tracked file, as the sweep reads it.
 *
 * Every reader that feeds `scanCorpus` from bytes on disk goes through this, so the corpus sweeps agree
 * on what a picture and an archive are read for.
 *
 * @param {Uint8Array|string} bytes  the file's bytes; a string is already text and is returned as is
 * @returns {string} the whole file decoded as utf8; for a PNG or JPEG the text it carries ("" if none); for a zip
 *   archive its entries' names and texts; for a font "" (see readForNames, which says it was passed over)
 */
export function scannableText(bytes) {
  return readForNames(bytes).text;
}

/**
 * How a file is read for names: `{ text, kind, inside }`. `kind` is "text", "picture" (its text, not its pixels),
 * "archive" (its entries), "font" (passed over: `text` is ""), or "whole" (a binary read whole, as before). For an
 * archive, `inside` names each entry, at any depth, that was not read as plain text, as `{ entry, kind }` with the
 * same kinds, so a sweep can say what in an archive it did not read; for any other file it is empty.
 */
export function readForNames(bytes, depth = 0) {
  if (typeof bytes === "string") return { text: bytes, kind: "text", inside: [] };
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (isFont(buf)) return { text: "", kind: "font", inside: [] };
  let parts = null;
  try { parts = pictureText(buf); } catch { parts = null; }
  if (parts !== null) return { text: parts.join("\n"), kind: "picture", inside: [] };
  if (depth < ARCHIVE_DEPTH) {
    let entries = null;
    try { entries = zipEntries(buf); } catch { entries = null; }
    if (entries !== null) {
      const texts = [], inside = [];
      for (const e of entries) {
        const r = readForNames(e.data, depth + 1);
        texts.push(`${e.name}\n${r.text}`);
        if (r.kind !== "text" && r.kind !== "archive") inside.push({ entry: e.name, kind: r.kind });
        for (const i of r.inside) inside.push({ entry: `${e.name}/${i.entry}`, kind: i.kind });
      }
      return { text: texts.join("\n"), kind: "archive", inside };
    }
  }
  return { text: buf.toString("utf8"), kind: buf.includes(0) ? "whole" : "text", inside: [] };
}

// WOFF2, WOFF, TrueType and OpenType (and their collections), by their own signatures. Every font header holds a NUL
// byte in its first twelve (a table count or a version), and a text file never does, so a text file that happens to
// begin "true" or "OTTO" is still read as text rather than passed over as a font.
const FONT_SIGNATURES = ["wOF2", "wOFF", "OTTO", "ttcf", "true"].map((s) => Buffer.from(s, "latin1"));
const isFont = (buf) => buf.length >= 12 && buf.subarray(0, 12).includes(0)
  && (FONT_SIGNATURES.some((sig) => buf.subarray(0, 4).equals(sig))
    || (buf.readUInt32BE(0) === 0x00010000 && buf.readUInt16BE(4) > 0 && buf.readUInt16BE(4) < 256));

// An archive is unpacked at most this deep, so a crafted nest cannot recurse without end; deeper, it is read whole.
const ARCHIVE_DEPTH = 4;

/** A zip archive's file entries, `{name, data}`, read through its central directory; null for any other file. */
function zipEntries(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
  // The end-of-central-directory record is in the last 22 bytes plus a comment of up to 65,535.
  let end = -1;
  for (let at = buf.length - 22; at >= Math.max(0, buf.length - 22 - 65535); at--) {
    if (buf.readUInt32LE(at) === 0x06054b50) { end = at; break; }
  }
  if (end < 0) return null;
  let count = buf.readUInt16LE(end + 10);
  let dir = buf.readUInt32LE(end + 16);
  if (dir === 0xffffffff || count === 0xffff) {   // ZIP64: the record before it says where its directory is
    const loc = end - 20;
    if (loc < 0 || buf.readUInt32LE(loc) !== 0x07064b50) return null;
    const z64 = Number(buf.readBigUInt64LE(loc + 8));
    if (buf.readUInt32LE(z64) !== 0x06064b50) return null;
    count = Number(buf.readBigUInt64LE(z64 + 32));
    dir = Number(buf.readBigUInt64LE(z64 + 48));
  }
  const out = [];
  let at = dir;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    let size = buf.readUInt32LE(at + 20), plain = buf.readUInt32LE(at + 24), local = buf.readUInt32LE(at + 42);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    // ZIP64 sizes and offset, in the order the fields that overflowed appear.
    let x = at + 46 + nameLen;
    const xEnd = x + extraLen;
    while (x + 4 <= xEnd) {
      const id = buf.readUInt16LE(x), len = buf.readUInt16LE(x + 2);
      if (id === 0x0001) {
        let f = x + 4;
        if (plain === 0xffffffff) { plain = Number(buf.readBigUInt64LE(f)); f += 8; }
        if (size === 0xffffffff) { size = Number(buf.readBigUInt64LE(f)); f += 8; }
        if (local === 0xffffffff) { local = Number(buf.readBigUInt64LE(f)); }
      }
      x += 4 + len;
    }
    at = xEnd + commentLen;
    if (name.endsWith("/")) continue;   // a directory holds no bytes; its name is read with its files'
    if (buf.readUInt32LE(local) !== 0x04034b50) return null;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    if (raw.length !== size) return null;
    if (method === 0) out.push({ name, data: raw });
    else if (method === 8) out.push({ name, data: inflateRawSync(raw, { maxOutputLength: INFLATE_LIMIT }) });
    else return null;   // another method: the archive is read whole, as before
    if (plain && out[out.length - 1].data.length !== plain) return null;
  }
  return out;
}

/** The text parts of a PNG or JPEG, or null for any other file or a picture that does not parse. */
function pictureText(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) return pngText(buf);
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return jpegText(buf);
  return null;
}

function pngText(buf) {
  const out = [];
  let at = 8;
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || at + 12 + len > buf.length) return null;
    const data = buf.subarray(at + 8, at + 8 + len);
    at += 12 + len;
    if (type === "IEND") {
      if (at < buf.length) out.push(buf.subarray(at).toString("utf8"));
      return out;
    }
    if (!PNG_IMAGE_DATA.has(type)) out.push(pngChunkText(type, data));
  }
  return null;   // no IEND: truncated, so read whole
}

function pngChunkText(type, data) {
  const nul = (from) => {
    const i = data.indexOf(0, from);
    if (i < 0) throw new Error(`${type} chunk has no separator`);
    return i;
  };
  const inflate = (b) => inflateSync(b, { maxOutputLength: INFLATE_LIMIT });
  if (type === "tEXt") return data.toString("latin1").replace(/\0/g, "\n");
  if (type === "zTXt") {
    const k = nul(0);
    if (data[k + 1] !== 0) throw new Error("zTXt uses an unknown compression method");
    return `${data.toString("latin1", 0, k)}\n${inflate(data.subarray(k + 2)).toString("latin1")}`;
  }
  if (type === "iTXt") {
    const k = nul(0);
    const compressed = data[k + 1] === 1;
    if (compressed && data[k + 2] !== 0) throw new Error("iTXt uses an unknown compression method");
    const lang = nul(k + 3);
    const translated = nul(lang + 1);
    const body = data.subarray(translated + 1);
    return [
      data.toString("latin1", 0, k),
      data.toString("latin1", k + 3, lang),
      data.toString("utf8", lang + 1, translated),
      (compressed ? inflate(body) : body).toString("utf8"),
    ].join("\n");
  }
  if (type === "iCCP") return data.toString("latin1", 0, nul(0));
  return data.toString("utf8");
}

function jpegText(buf) {
  const out = [];
  let at = 2;
  while (at + 1 < buf.length) {
    if (buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    if (marker === 0xff) { at += 1; continue; }                        // a fill byte before a marker
    if (marker === 0xd9) {                                             // end of image
      if (at + 2 < buf.length) out.push(buf.subarray(at + 2).toString("utf8"));
      return out;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    if (at + 4 > buf.length) return null;
    const len = buf.readUInt16BE(at + 2);
    if (len < 2 || at + 2 + len > buf.length) return null;
    out.push(buf.subarray(at + 4, at + 2 + len).toString("utf8"));
    at += 2 + len;
    if (marker === 0xda) at = endOfScan(buf, at);
  }
  return null;   // no end-of-image marker: truncated, so read whole
}

/** Where a scan's entropy-coded data ends: the next marker that is not a stuffed byte, fill or restart. */
function endOfScan(buf, at) {
  for (let i = at; i + 1 < buf.length; i++) {
    if (buf[i] !== 0xff) continue;
    const next = buf[i + 1];
    if (next === 0x00 || next === 0xff || (next >= 0xd0 && next <= 0xd7)) continue;
    return i;
  }
  return buf.length;
}

/**
 * Sweep a corpus for retired identities.
 *
 * The file list and the reader are injected so the same code path serves three corpora: the tracked
 * tree (`git ls-files` + `scannableText` over the file's bytes), a planted canary (a Map), and every blob in the history
 * (`git cat-file --batch`). A canary that fires therefore proves THIS sweep fires, not that a
 * freshly-built regex would.
 *
 * @param {string[]} files
 * @param {(f: string) => string|null} readFn  null for a blob that cannot be read as text
 * @param {{retired: [string,string][], suffixable: Set<string>, vetted?: (f: string, name: string) => unknown}} opts
 *   `vetted` returns truthy when a declaration covers this hit — see shared/vetted-identities.mjs.
 * @returns {string[]} `path:line: name → use twin`
 */
export function scanCorpus(files, readFn, { retired, suffixable, vetted = () => null }) {
  const hits = [];
  for (const f of files) {
    const t = readFn(f);
    if (!t) continue;
    if (isPinnedDictionary(f, t)) continue;
    // In captured register data the hit is reported by ENTRY NUMBER, never by value. The
    // ordinary format prints the retired name and its twin, which is right where the fix is "delete
    // this" — but a fixture collision is expected to fire on a tree nobody changed, and printing the
    // entry would write a retired identity into a CI log on a schedule. The number is a pointer, and
    // anyone running the guard armed has the roster to resolve it against.
    const captured = isCapturedRegisterData(f);
    t.split("\n").forEach((line, i) => {
      let entry = 0;
      for (const [name, twin] of retired) {
        entry += 1;
        // A LINE-scoped exemption skips the line; a TOKEN-scoped one must OVERLAP the match it excuses.
        // Both live in reportableOnLine, so the declaration test cannot answer this differently.
        if (!reportableOnLine(name, line, suffixable, { cloudRoute: cloudRouteApplies(f) })) continue;
        if (vetted(f, name)) continue;
        hits.push(captured
          ? `${f}:${i + 1}: match table entry #${entry} of ${retired.length} (sentinels first, then the roster) `
            + "matched inside captured public-register data"
          : `${f}:${i + 1}: ${name} → use ${twin}`);
      }
    });
  }
  return hits;
}

// ── the operator-identity battery ─────────────────────────────────────────────────────────────────
//
// Four fixed patterns, three salvaged from the retired publication gate and one added by. They
// catch identity that is not a customer name: who runs this, on which box, which documents were never
// meant to leave, and who the product addresses as its own.
//
// THE ALLOWLISTS BELOW ARE NOT SOFTENING. Each mirrors a rule this repo already enforces elsewhere; a
// battery that re-litigates them produces a wall of hits nobody reads, and a gate nobody reads is a
// gate nobody runs.

// driver/test/deployment-hostnames.test.mjs states the rule inline: "Comments are fine (they explain
// the rule); only executable fallbacks are the bug." So this looks for the FALLBACK, not the path.
// ANY account's home, not a named few: a fallback to one operator's home is wrong under every other account.
const EXECUTABLE_FALLBACK = /(\|\||\?\?)\s*["'`]\/home\/[a-z]/i;
const COMMENT_LINE = /^\s*(\/\/|#|\*|<!--)/;

// The staff domain is retained deployment identity. What must not ship is a PERSON-shaped local part:
// a dotted forename.surname, or one that is not a role.
//
// TWO DOMAINS, and the second is the product's own. `clearotron.ai` is a deliberately public
// brand asset — the commercial page, and the two mailboxes the launch docs are about to print, the
// `interested` and `security` ones. The rule that matters there is the rule that already matters at
// the staff domain: a role mailbox is what a public document should carry, and a named person's
// address is a leak whichever domain it sits at. Before this, the guard could not see the domain
// this repository is about to start printing addresses at — an allowlist for those mailboxes would
// have been inert, because nothing ever examined them.
//
// WHY THE RULED MAILBOXES JOIN ROLE_LOCALPART RATHER THAN THE DOMAIN GETTING AN EXEMPTION. The
// ruling says `security` joins ROLE_LOCALPART "in the same PR, never a bypass", and that is the
// right shape: exempting the whole domain would also pass a named person's address at it, which is
// exactly the thing nobody should paste into a public README. Measured before widening rather than
// after — the tracked tree held zero addresses at this domain — so the widening reports nothing that
// already ships, and the first thing it can ever report is a new one.
//
// The label says "house domain" rather than "staff": a hit at the brand domain is not a staff
// address, and a reader sent looking for one would be looking in the wrong place.
// `contact` joins on the owner's ruling of 2026-08-24: the launch documents collapsed to ONE public
// mailbox, and counsel's pack (ADDITIONAL-TERMS.md, NOTICES.md, TRADEMARKS.md) prints it. Added here in
// the same PR that introduced it, per the rule above — a ruled mailbox joins this list, it never gets
// a domain exemption. `interested` and `security` stay: they are no longer printed by any shipping
// document, but removing a localpart from an allowlist is how a future document that uses one again
// fails for a reason nobody expects.
const ROLE_LOCALPART = /^(owner|reviewer|staff|lawyer|admin|test|security|interested|contact|p\d+|[a-z])$/;
const ADDRESS = /([A-Za-z0-9._%+-]+)@(?:cordillera\.(?:ch|test)|clearotron\.ai)\b/i;

// A DOCUMENT MARKER, not the English phrase. "internal only — the report states the position reached"
// is a sentence about the product; "INTERNAL ONLY" stamped on a page is a classification that should
// never have reached a public tree. Matching the phrase caught the first and called it a leak, which is
// how a battery trains its reader to skim. Case-SENSITIVE on the stamped form.
const INTERNAL_MARKER = /\bINTERNAL[ -]ONLY\b/;
const INTERNAL_PHRASE = /\bfor internal use only\b/i;

// THE SECOND STAMPED FORM, and is why it exists. `driver/skills/clearance-search/worked-examples.md`
// opened with `INTERNAL — Gold-standard worked examples for clearance-search SYNTHESIS.` and shipped: the
// marker above requires the word ONLY, and a document stamped `INTERNAL —` carries the identical
// classification without it.
//
// Anchored to the START of the line, and to the punctuation a stamp uses, for exactly the reason the
// note above gives. Measured before widening rather than after: 992 lines across 222 files in this tree
// use "internal" as ordinary English, and a pattern matching the bare word would report all of them.
// This one reports none of them — prose does not open a line with `INTERNAL —` or `INTERNAL:`; a
// classification header is the only thing that does.
//
// It carries the same comment exemption as its siblings, so a stamp written as a one-line `<!-- INTERNAL
// — x -->` is still passed over. That is the battery's standing division of labour, not an oversight:
// commentary naming the operator is /'s sweep. The header was caught because the stamp
// sat on its own line INSIDE the block rather than on the `<!--` line — which is how a classification
// header is actually written, and why anchoring to line-start is the right narrowing.
const INTERNAL_STAMP = /^\s*INTERNAL\s*[—–:-]/;

// THE OPERATOR NAMED AS THE AUDIENCE. The class the other three could not see: not who runs
// this and not what is classified, but WHO THE PRODUCT THINKS IT IS TALKING TO. The remote runbook's
// title addressed this company's own colleagues; three READMEs called the HTTP face a staff surface a
// colleague adds to their chat app; the portal's staff role label carried the operator's name as a
// literal. Each reads as product documentation and is a statement about one deployment.
//
// NOTE FOR ANYONE EDITING THIS BLOCK: do not quote the offending strings verbatim. The sweep reads
// this file like any other and this comment would become a hit -- the same trap the assembled plant
// in the canary avoids.
//
// WHY IT IS THE OPERATOR NAME NEXT TO A STAFF NOUN, and not either half alone. "colleague" on its own
// is ordinary product vocabulary here -- a colleague in the CUSTOMER's organisation is a real thing
// the portal models, and thirteen legitimate uses say so. "Cordillera" on its own is the brand seam,
// which is meant to appear. It is the pair that means "the reader of this is one of us", and the pair
// is what shipped wrong every time.
//
// The optional parenthetical carries the form the runbook actually used: "your Cordillera (Entra)
// work email".
//
// NOT COMMENT-EXEMPT, on the same standard as ADDRESS above: an identity that ships inside a comment
// still ships. The systemd unit that survived the runbook rewrite proves it -- its offending line is
// a `#` comment on line 1, and a comment-exempt pattern would have called that file clean.
const OPERATOR_AUDIENCE = /\b(cordillera|our)\s*(\([^)]*\)\s*)?(colleagues?|staff|team|employees?)\b/i;

// The file that PLANTS one line per pattern, so the battery is proven to fire rather than assumed to.
// It therefore carries all three shapes in the clear and exempts itself, on the same standard as
// DECLARATION_SOURCES in shared/vetted-identities.mjs: declared once, here, so every caller agrees and
// nobody adds a fourth sweep that reports the canary as a leak. Callers filter on it — the corpus key
// is a path in one caller and a path-plus-object-id in the other, and only the caller knows which.
export const BATTERY_SOURCES = new Set(["driver/test/publication-scrub.test.mjs"]);

/**
 * Sweep a corpus for operator identity. Same injection shape as scanCorpus, for the same reason.
 *
 * @returns {string[]} `path:line  label`
 */
export function scanOperatorIdentity(files, readFn, { withheld = () => false } = {}) {
  const hits = [];
  for (const f of files) {
    const t = readFn(f);
    if (!t) continue;
    if (isPinnedDictionary(f, t)) continue;
    // A WITHHELD PATH DOES NOT SHIP, and pattern 4 is about what a shipped surface says to its reader.
    // The withheld design tree holds twenty-one hits of exactly this shape and every one is correct in
    // place: working notes, withheld wholesale by the list in shared/withheld-paths.mjs, and rewriting
    // them would be churn against files no installer ever sees. The predicate comes from the CALLER
    // because only the caller knows its key shape — a path here, a path-plus-object-id in the history
    // scan — the same reason BATTERY_SOURCES is filtered caller-side.
    //
    // This is not an escape hatch. The publication route makes the cut prove separately that every
    // withheld path was actually removed, so a file excused here is a file independently verified gone.
    // The first three patterns are deliberately NOT given this exemption — their behaviour is unchanged.
    const isWithheldFile = withheld(f);
    t.split("\n").forEach((line, i) => {
      const at = (label) => hits.push(`${f}:${i + 1}  ${label}`);
      const addr = ADDRESS.exec(line);
      if (addr && !ROLE_LOCALPART.test(addr[1].toLowerCase().split("+")[0])) at("person-shaped address at a house domain");
      if (EXECUTABLE_FALLBACK.test(line) && !COMMENT_LINE.test(line)) at("executable operator-home fallback");
      if ((INTERNAL_MARKER.test(line) || INTERNAL_PHRASE.test(line) || INTERNAL_STAMP.test(line))
        && !COMMENT_LINE.test(line)) {
        at("internal-only classification marker");
      }
      if (!isWithheldFile && OPERATOR_AUDIENCE.test(line)) at("operator named as the audience");
    });
  }
  return hits;
}

// ──: THE RETIRED PLATFORM ───────────────────────────────────────────────────────────────────
//
// The sixth pattern, and the narrowest: one token, matched case-insensitively, anywhere in a tracked
// file. It is here rather than in a one-off script because the last scope line asks for exactly
// this — "extend the battery so this class cannot return" — and because the class it guards is the
// one the other five provably could not see. An integrator platform's name is not a person, not a
// home path, not a classification stamp, not an audience, and not a vendor standing where a category
// belongs. It is a product this repo used to be coupled to, and every one of the 159 files that
// carried its name on 2026-08-19 was green under all five.
//
// THE TOKEN IS ASSEMBLED, NOT WRITTEN. The sweep reads every tracked file, and this file is one of
// them — a literal here would make the guard its own first hit. The operator-identity canary solves
// the same problem the same way, and the note above its BATTERY_SOURCES set says so. The consequence
// worth knowing: `git grep` for the token will not find this module, so the way in is the test that
// calls it (driver/test/retired-platform-leaves-no-trace.test.mjs).
const RETIRED_PLATFORM = new RegExp(["open", "claw"].join(""), "i");

/**
 * Sweep a corpus for the retired platform's name. Same injection shape as the sweeps above.
 *
 * `declared` is a caller-supplied predicate over the corpus key. Unlike the vendor sweep's table this
 * one is expected to hold DIRECTORIES as well as files — a deployment's systemd units are one artifact
 * spread over several — so the caller owns the matching as well as the reasons.
 *
 * @returns {string[]} `path:line  the offending line, trimmed`
 */
export function scanRetiredPlatform(files, readFn, { declared = () => false } = {}) {
  const hits = [];
  for (const f of files) {
    if (declared(f)) continue;
    const t = readFn(f);
    if (!t) continue;
    t.split("\n").forEach((line, i) => {
      if (RETIRED_PLATFORM.test(line)) hits.push(`${f}:${i + 1}  ${line.trim().slice(0, 110)}`);
    });
  }
  return hits;
}

/** Does this text name the retired platform at all? The both-directions half of a declaration. */
export const namesRetiredPlatform = (text) => RETIRED_PLATFORM.test(String(text ?? ""));

// ──: ONE DEPLOYMENT'S TOPOLOGY, WRITTEN AS THE PRODUCT'S ────────────────────────────────────
//
// A different axis from the four above, and the reason it needed its own: those look for identity —
// a person, a home directory, an internal stamp. This looks for a CLAIM. The mechanism here has been
// generic since it was written (the origin re-validates the proxy's JWT whichever proxy is in front,
// and the seam is TRADEMARK_MCP_OIDC_ISSUER / _JWKS_URL / _EMAIL_CLAIM); only the framing said
// otherwise. A stranger installing this reads "Cloudflare edge" in an architecture diagram and
// reasonably concludes they need a Cloudflare account.
//
// WHY A QUALIFIER RATHER THAN A BAN. The vendor name must keep appearing — a runbook worked through
// one real proxy end to end is worth more to an installer than an abstract one, and the rewrite
// deliberately kept it. What must not happen is the name standing where the CATEGORY belongs. So the
// rule is: name the vendor as much as you like, provided the line (or the one either side of it) says
// it is an example, a reference, or what THIS deployment happens to use.
//
// THE WINDOW IS ±1 LINE, and that is a real limitation rather than an oversight: a paragraph that
// qualifies itself in its first sentence and names the vendor in its fifth reads as unqualified here.
// Widening it would let a qualifier three paragraphs up excuse anything below, which is how a scan
// stops asserting. Where the window is genuinely too narrow the answer is a declaration with a reason,
// not a looser regex.
const VENDOR_AS_ARCHITECTURE = /\b(Cloudflare|cloudflared|Caddy|Entra)\b/;
const VENDOR_QUALIFIED =
  /\b(this deployment|worked example|worked through|reference deployment|reference:|reference one|for example|e\.g\.|here,|one such tool|if fronting|adapt|your own|is a choice|any (?:other )?(?:OIDC|JWT))/i;

/**
 * Sweep a corpus for a vendor named where the category belongs. Same injection shape as the sweeps
 * above, for the same reason.
 *
 * `declared` is a caller-supplied predicate over the corpus key: a file that legitimately names one
 * vendor throughout — a runbook worked through it, a deployment note about one box — says so once
 * rather than qualifying every line. The caller owns the table because the caller owns the reasons.
 *
 * @returns {string[]} `path:line  the offending line, trimmed`
 */
export function scanVendorAsArchitecture(files, readFn, { declared = () => false } = {}) {
  const hits = [];
  for (const f of files) {
    if (declared(f)) continue;
    const t = readFn(f);
    if (!t) continue;
    const lines = t.split("\n");
    lines.forEach((line, i) => {
      if (!VENDOR_AS_ARCHITECTURE.test(line)) return;
      const window = `${lines[i - 1] ?? ""} ${line} ${lines[i + 1] ?? ""}`;
      if (VENDOR_QUALIFIED.test(window)) return;
      hits.push(`${f}:${i + 1}  ${line.trim().slice(0, 110)}`);
    });
  }
  return hits;
}

/** Does this file name a vendor at all? The stale-declaration arm needs it; nothing else should. */
export function namesAVendor(text) { return VENDOR_AS_ARCHITECTURE.test(String(text ?? "")); }

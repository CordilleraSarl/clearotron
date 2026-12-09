// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// — THE IDENTIFIER SWEEP RUNS HERE, AND ITS ZERO IS EARNED.
//
// The matcher ships on this tree; the table of real names does not and must not. So the sweep runs with
// synthetic sentinels, and the only interesting question is whether it can still fire at all. A sweep
// that has never been shown finding something reports the same clean zero as a sweep whose table is
// empty, whose glob broke, or whose regex stopped matching.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import { scanCorpus, firesOn, scannableText, readForNames, PINNED_DICTIONARIES, CLOUD_ROUTE_CONTEXT } from "../../shared/identifier-scan.mjs";
import { SENTINELS, SUFFIXABLE, SENTINEL_MODE_MARKER, TABLE_MODE_MARKER } from "../../shared/identifier-sentinels.mjs";
import { trackedFiles, skipReason } from "../../shared/tracked-files.mjs";

const GUARD = "identifier sweep (synthetic sentinels)";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const opts = { retired: SENTINELS, suffixable: SUFFIXABLE };

test("the sweep FIRES on a planted line — this is what makes the zero below mean anything", () => {
  const planted = new Map([
    ["invented/a.mjs", "// a note naming Vantis Orriden in passing"],
    ["invented/b.md", "Thalvic Reach was the counterparty."],
  ]);
  const hits = scanCorpus([...planted.keys()], (f) => planted.get(f) ?? null, opts);
  assert.equal(hits.length, 2, `the sweep missed a planted sentinel: ${JSON.stringify(hits)}`);
  assert.ok(hits.some((h) => /Vantis Orriden/.test(h)), "a hit must NAME what it matched");
  assert.ok(hits.some((h) => /Northwind Partners/.test(h)),
    "…and the twin, because a hit a writer cannot act on is a hit they will route around");
});

test("the suffixable row fires past its trailing boundary, and the ordinary row does not", () => {
  assert.ok(firesOn("Brindlow", "the Brindlows filing", SUFFIXABLE),
    "the suffixable entry stopped matching past its boundary — the option is declared and not working");
  assert.ok(!firesOn("Thalvic Reach", "the ThalvicReachly filing", SUFFIXABLE),
    "a non-suffixable entry matched inside a longer word, which is how a sweep starts crying wolf");
});

test("CONTROL — a line naming none of them is not a hit", () => {
  const clean = new Map([["invented/c.mjs", "// an ordinary comment about nothing in particular"]]);
  assert.deepEqual(scanCorpus([...clean.keys()], (f) => clean.get(f) ?? null, opts), []);
});

// THE TWO FILES THAT ARE MEANT TO NAME THEM. The table declares the sentinels and this file plants
// them, so both contain every string the sweep looks for. They are exempted by literal path and by
// nothing else: a rule like "skip anything that looks like a fixture" would skip the next real one
// too, and a sweep that flagged its own instrument could never be run at all.
const DECLARES_THEM = [
  "shared/identifier-sentinels.mjs",
  "driver/test/the-identifier-sweep-fires-on-its-sentinels.test.mjs",
];

test("the tracked tree names no sentinel", (ctx) => {
  const files = trackedFiles(GUARD, { root: ROOT });
  if (files === null) return ctx.skip(skipReason(GUARD));
  // WHICH TABLE THIS RAN AGAINST, printed only once the corpus is actually in hand. The affirmative
  // `[repo-guard] ok` above says a guard looked; this says which roster it looked WITH, and the two are
  // different claims — a sweep armed with nothing reports the same zero as one armed with everything.
  // The workflow requires this line across the shard logs, so the arm being deleted or quietly skipped
  // reds rather than passing in silence.
  console.log(SENTINEL_MODE_MARKER);
  // A FLOOR ON THE CORPUS. Zero files swept is the shape in which this arm passes over a tree it never
  // opened, and it reports exactly the same green as a clean one.
  assert.ok(files.length > 100, `only ${files.length} tracked file(s) swept — the corpus is broken, not the tree`);
  // AND THE EXEMPTION IS HELD TO THE TREE, not taken on trust. If either file is renamed or dropped,
  // this fails by name — rather than the exemption quietly covering nothing while the arm reports the
  // same green, which is how a stale allow-list outlives the reason it was written.
  for (const f of DECLARES_THEM) {
    assert.ok(files.includes(f), `${f} is not a tracked file — the sentinel exemption names a path that is gone`);
  }
  // WHAT THE SWEEP PASSES OVER IS NAMED, never folded into the clean result: a font is not read, and a picture or a
  // font inside an archive is not read either. Each is listed here, and a new one fails this arm until it is named.
  const passedOver = [];
  const read = (f) => {
    let r;
    try { r = readForNames(readFileSync(join(ROOT, f))); } catch { return null; }
    if (r.kind === "font") passedOver.push(`${f} (a font)`);
    for (const i of r.inside) if (i.kind !== "picture") passedOver.push(`${f}/${i.entry} (${i.kind === "font" ? "a font" : "a binary"})`);
    return r.text;
  };
  const swept = files.filter((f) => !DECLARES_THEM.includes(f));
  // AND A FLOOR ON WHAT SURVIVES THE EXEMPTION, not just on what the tree offered. The floor above is
  // measured before the two paths come out; an exemption that grew to cover the tree would pass it and
  // then sweep nothing.
  assert.ok(swept.length > 100,
    `the exemption leaves only ${swept.length} file(s) to sweep — it has grown to cover the tree`);
  assert.deepEqual(scanCorpus(swept, read, opts), [],
    "a synthetic sentinel appears in the tracked tree — it was invented for the two files above and "
    + "should be nowhere else, so either somebody used it as a fixture name or the table has drifted "
    + "into real use");
  ctx.diagnostic(`passed over, not read: ${passedOver.join(", ") || "nothing"}`);
  assert.deepEqual(passedOver.sort(), PASSED_OVER,
    "the sweep passed over a file it does not name: a font is not read, so each one is listed in PASSED_OVER");
});
// The tracked files the sweep does not read, by name. Fonts carry glyphs and their own name and licence, not this
// product's text; shared/fonts/README.md records where each came from.
const PASSED_OVER = ["shared/fonts/fira-code.woff2 (a font)", "shared/fonts/plus-jakarta-sans.woff2 (a font)"];

// THIS CONTROL DOES NOT SKIP, AND THAT IS THE POINT OF IT. The arm above skips when the tree cannot be
// listed, and a control that skipped on the same condition would be absent from exactly the run where
// the arm went quiet — reporting the same green as one that checked. Everything below reads the two
// paths directly, so it needs no file listing and runs everywhere the suite does.
test("CONTROL — the exemption is two paths, and both of them really do carry sentinels", () => {
  assert.equal(DECLARES_THEM.length, 2,
    "the sentinel exemption has grown past the table and its own test — every path added here is a file "
    + "the sweep no longer reads, and that is the failure this whole file exists to catch");
  // The exempted files must be the ones that ACTUALLY carry sentinels, not a pair of quiet paths: sweep
  // them alone and the sweep has to fire. Otherwise the exemption is covering something else.
  const read = (f) => { try { return scannableText(readFileSync(join(ROOT, f))); } catch { return null; } };
  assert.ok(scanCorpus(DECLARES_THEM, read, opts).length > 0,
    "the exempted files name no sentinel — the exemption is pointed at the wrong files, and the ones "
    + "that do carry them are being swept or are gone");
});

test("the sentinel table is not empty, and every row is a pair", () => {
  assert.ok(SENTINELS.length >= 3, `only ${SENTINELS.length} sentinel(s) — an empty table sweeps clean over anything`);
  for (const row of SENTINELS) {
    assert.equal(row.length, 2, `a sentinel row is [name, twin]; got ${JSON.stringify(row)}`);
    assert.ok(row[0].trim() && row[1].trim(), `a sentinel row carries an empty half: ${JSON.stringify(row)}`);
  }
});

// ── AND THE WORKFLOW REQUIRES THE LINE, or none of the above is load-bearing ─────────────────────────
//
// The arm above prints which roster it swept with. That is worth nothing on its own: a marker nobody
// reads can stop being printed — because the arm was deleted, renamed out of the collection glob, or
// quietly skipped — and every run stays green. It is the same argument the workflow already accepts for
// the two `[repo-guard]` markers it does read, and this one had been stated and never read.
//
// Asserted here rather than only in the private tier's own arm, because that tier runs under the overlay
// and this runs on every push. A demand that is only checked where somebody remembers to check it is the
// shape this whole file exists to argue against.
test("the workflow demands the mode line, so the sweep cannot stop running unnoticed", () => {
  const ci = readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  assert.ok(ci.includes(SENTINEL_MODE_MARKER),
    `.github/workflows/ci.yml does not require "${SENTINEL_MODE_MARKER}". Without that step the arm above `
    + "can stop running and nothing reds — the affirmative marker is only worth what reads it.");
  // AND IT MUST BE REQUIRED, not merely mentioned. A marker named in a comment satisfies a substring
  // test while asserting nothing, which is this defect with an extra step.
  // The quiet flag is bundled with the others (`grep -rqF`), so this matches a q ANYWHERE in the flag
  // cluster rather than a literal `-q`. Written the narrow way first, it failed against a workflow that
  // was correct — a matcher too tight to recognise the thing it guards is a red nobody can act on.
  const demanded = ci.split("\n").some((l) => /grep\s+-[a-zA-Z]*q/.test(l) && l.includes(SENTINEL_MODE_MARKER));
  assert.ok(demanded,
    "the mode line appears in the workflow but nothing requires it — a mention is not an assertion");
});

// THE OTHER DIRECTION. Requiring the sentinel line is satisfied forever by a run that prints it, so the
// workflow must also refuse the table line: on a public runner that line means the private roster was
// loaded into a public log. Driven, not read: the step's own script runs over logs holding each line.
test("the workflow refuses a table-mode line, and passes a sentinel-only run", () => {
  const ci = readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  const at = ci.indexOf(`grep -rqF '${SENTINEL_MODE_MARKER}' logs`);
  assert.ok(at >= 0, "the step reading the mode line was not found — this arm could not look");
  const from = ci.lastIndexOf("run: |", at);
  const body = ci.slice(from + "run: |".length).split("\n").slice(1);
  const lines = [];
  for (const l of body) { if (l.trim() && !l.startsWith("          ")) break; lines.push(l.slice(10)); }
  const script = lines.join("\n");
  assert.ok(script.includes(TABLE_MODE_MARKER), "the step does not name the table-mode line");
  const drive = (logLine) => {
    const dir = mkdtempSync(join(tmpdir(), "mode-step-"));
    try {
      // The layout the artifact download leaves: one directory per shard, each holding its suite.log, and
      // every marker the step also reads, so only the mode line differs between the two drives.
      for (const [i, n] of ["1", "2", "3", "4"].entries()) {
        mkdirSync(join(dir, "logs", `suite-log-${n}`), { recursive: true });
        writeFileSync(join(dir, "logs", `suite-log-${n}`, "suite.log"),
          (i === 0 ? ["[repo-guard] ok", SENTINEL_MODE_MARKER, logLine] : ["[repo-guard] ok"]).join("\n"));
      }
      return spawnSync("bash", ["-c", script], { cwd: dir, encoding: "utf8" }).status;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  assert.equal(drive(""), 0, "a run that swept on sentinels only was refused");
  assert.equal(drive(`${TABLE_MODE_MARKER}: 12 sentinel + 40 roster name(s)`), 1, "a run that read the private roster passed");
});

// ── A PINNED DICTIONARY IS EXEMPT ONLY AS THE BYTES THAT WERE VETTED ──────────────────────────────
//
// The roster retires ordinary words and a dictionary holds every ordinary word, so the published word
// list is exempt, pinned to its hash. The entry here is invented and is a dictionary word by
// construction; the real roster never appears in this repository. Three drives, because the exemption
// that matters is the one that stops applying: a line added to the list, and the same bytes at another
// path, are both swept in full.
test("the pinned word list is exempt as vetted, and swept in full once a line changes or it moves", () => {
  const [path] = Object.keys(PINNED_DICTIONARIES);
  const words = readFileSync(join(ROOT, path), "utf8");
  assert.match(words, /^orchard$/m, "the invented entry must be a word in the list, or this arm proves nothing");
  const invented = { retired: [["orchard", "grove"]], suffixable: new Set() };
  const sweep = (file, text) => scanCorpus([file], () => text, invented);
  assert.deepEqual(sweep(path, words), [], "the vetted list was swept as though it were anything else");
  const edited = `${words}orchard\n`;
  assert.ok(sweep(path, edited).length >= 1, "an edited list stayed exempt, so a name added to it would pass unseen");
  assert.ok(sweep("driver/wordlists/elsewhere.txt", words).length >= 1, "the exemption followed the bytes to a path it does not name");
});

// ── THE CLOUD AS A BILLING ROUTE, AND ONLY THAT ─────────────────────────────────────────────────────
//
// A sentence about paying for Claude through a cloud names the cloud, and a roster entry can collide
// with it. The exemption is for the names the product ships for that route and nothing wider. The
// entries here are invented and chosen to OVERLAP those names, so the arm drives the overlap rule
// without saying what the real roster holds.
test("a billing-route cloud name is exempt as the product spells it, and nowhere wider", () => {
  const sweep = (file, line, name) => scanCorpus([file], () => line, { retired: [[name, "Twin"]], suffixable: new Set() }).length;
  // Exempt: the cloud's name, its Foundry service, and the three clouds as a list.
  assert.equal(sweep("INSTALL.md", "pay through your Microsoft Azure account (Foundry)", "Azure"), 0);
  assert.equal(sweep("x.mjs", "measured on a Microsoft Foundry configuration", "Foundry"), 0);
  assert.equal(sweep("x.mjs", "your own Google, Microsoft or Amazon cloud account", "Google"), 0);
  assert.equal(sweep("x.mjs", "Google Cloud, Microsoft Azure or Amazon Bedrock", "Google"), 0);
  assert.equal(sweep("commit-message", "On Microsoft Azure that alias names no deployment", "Azure"), 0,
    "a commit message about the billing route was refused");
  // Still reported: the bare word, another casing, a second use beside an exempt one, captured data.
  assert.equal(sweep("x.mjs", "the services bill Azure", "Azure"), 1, "the bare word was exempted");
  // Lowered at run time, not written lowered: the literal would itself be a retired word in a casing the
  // exemption does not cover, and the private sweep over this tree reported it as one.
  assert.equal(sweep("x.mjs", "Microsoft Azure".toLowerCase(), "Azure"), 1, "the exemption is case-sensitive, as the product spells it");
  assert.equal(sweep("x.mjs", "Microsoft Azure, and Azure again on its own", "Azure"), 1, "a second, bare use rode on the exempt one");
  assert.equal(sweep("demo/some-search/run/common-law-grid.json", "Introduction to Microsoft Azure Cloud Services", "Azure"), 1,
    "a frozen demo run's captured text was exempted; it is a third party's, not a billing route");
  assert.equal(sweep("providers/x/test/fixtures/r.json", "owner: Microsoft Azure Holdings", "Azure"), 1,
    "captured register data was exempted");
  assert.ok(!CLOUD_ROUTE_CONTEXT.flags.includes("i"), "the cloud context became case-insensitive, which widens it past the product's spelling");
});

// ── A PICTURE IS SWEPT FOR THE TEXT IT CARRIES, NOT FOR ITS PIXELS ───────────────────────────────────
//
// Read as utf8, compressed image data matches a short entry by chance, so the sweep reads a PNG or JPEG
// through `scannableText`, which keeps every part of the file but the compressed image data. The arms
// below plant a sentinel in each place a picture keeps text and in its image data, and drive a damaged
// picture, so both directions are shown: the text still fires, the pixels do not, and a file that does
// not parse is read whole. The pictures are built here, byte by byte, so nothing about them is assumed.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngChunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(data)]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length - 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
// A 1×1 greyscale image, so every picture below is a well-formed PNG apart from the chunk under test.
const png = (...chunks) => Buffer.concat([
  PNG_SIGNATURE,
  pngChunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
  ...chunks,
  pngChunk("IEND", Buffer.alloc(0)),
]);
const jpegSegment = (marker, data) => {
  const len = Buffer.alloc(2);
  len.writeUInt16BE(data.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), len, Buffer.from(data)]);
};
// Start of image, the segments given, a one-component scan with the entropy-coded bytes given, end of image.
const jpeg = (segments, scanData = Buffer.from([0x12, 0x34])) => Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  ...segments,
  jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  Buffer.from(scanData),
  Buffer.from([0xff, 0xd9]),
]);
const PLANTED = SENTINELS[0][0];
const sweepPictures = (pictures, readFn) => scanCorpus([...pictures.keys()], (f) => readFn(pictures.get(f)), opts);
const hitFiles = (hits) => [...new Set(hits.map((h) => h.split(":")[0]))].sort();

test("a name in a picture's text fires the sweep, in every place a PNG or JPEG keeps text", () => {
  const pictures = new Map([
    ["invented/text.png", png(pngChunk("tEXt", `Author\0${PLANTED}`))],
    ["invented/compressed-text.png",
      png(pngChunk("zTXt", Buffer.concat([Buffer.from("Comment\0\0", "latin1"), deflateSync(`drawn by ${PLANTED}`)])))],
    ["invented/international-text.png",
      png(pngChunk("iTXt", Buffer.from(`Title\0\0\0en\0Title\0drawn for ${PLANTED}`, "utf8")))],
    ["invented/international-compressed-text.png",
      png(pngChunk("iTXt", Buffer.concat([Buffer.from("Title\0\x01\0en\0Title\0", "latin1"), deflateSync(`drawn for ${PLANTED}`)])))],
    ["invented/profile-name.png",
      png(pngChunk("iCCP", Buffer.concat([Buffer.from(`${PLANTED}\0\0`, "latin1"), deflateSync("profile")])))],
    ["invented/comment.jpg", jpeg([jpegSegment(0xfe, Buffer.from(`drawn by ${PLANTED}`))])],
    ["invented/metadata.jpg", jpeg([jpegSegment(0xe1, Buffer.from(`Exif\0\0${PLANTED}\0`, "latin1"))])],
    ["invented/appendix.png", Buffer.concat([png(), Buffer.from(`\n${PLANTED}\n`)])],
  ]);
  assert.deepEqual(hitFiles(sweepPictures(pictures, scannableText)), [...pictures.keys()].sort(),
    "a picture's text was not swept, so a name in a caption, a comment or its metadata would pass unread");
});

test("the same name inside a picture's compressed image data does not fire", () => {
  const inPixels = Buffer.from(` ${PLANTED} `);
  const pictures = new Map([
    ["invented/pixels.png", png(pngChunk("IDAT", inPixels))],
    ["invented/animation-frame.png", png(pngChunk("fdAT", Buffer.concat([Buffer.alloc(4), inPixels])))],
    ["invented/pixels.jpg", jpeg([], Buffer.concat([inPixels, Buffer.from([0xff, 0x00, 0xff, 0xd0]), inPixels]))],
  ]);
  // CONTROL: the planted bytes really are in each file, and reading it whole finds them. Without this
  // the arm would pass on a picture whose plant had gone missing.
  assert.deepEqual(hitFiles(sweepPictures(pictures, (b) => b.toString("utf8"))), [...pictures.keys()].sort(),
    "the control did not fire, so the plant is not in the bytes and the arm below proves nothing");
  assert.deepEqual(sweepPictures(pictures, scannableText), [],
    "the sweep read compressed image data as text, where any short entry turns up by chance");
});

test("a picture that does not parse is read whole, so a damaged file cannot hide a name", () => {
  const inPixels = Buffer.from(` ${PLANTED} `);
  const whole = png(pngChunk("IDAT", inPixels));
  const pictures = new Map([
    // Cut inside the end chunk: the image data parses, the end marker never arrives.
    ["invented/truncated.png", whole.subarray(0, whole.length - 6)],
    // A chunk whose length runs past the end of the file.
    ["invented/overlong.png", Buffer.concat([PNG_SIGNATURE, Buffer.from([0, 0, 0x10, 0]), Buffer.from("IDAT"), inPixels])],
    // A compressed text chunk that does not inflate.
    ["invented/bad-compressed-text.png", png(pngChunk("zTXt", Buffer.from("Comment\0\0not deflate")), pngChunk("IDAT", inPixels))],
    // A scan with no end-of-image marker after it.
    ["invented/truncated.jpg", jpeg([], inPixels).subarray(0, -2)],
    // A picture's extension on a text file: the bytes decide, never the name.
    ["invented/not-a-picture.png", Buffer.from(`${PLANTED}\n`)],
  ]);
  assert.deepEqual(hitFiles(sweepPictures(pictures, scannableText)), [...pictures.keys()].sort(),
    "a file that did not parse as a picture was read for less than its whole text");
});

test("every tracked picture parses, so its image data is skipped rather than read as text", (ctx) => {
  const files = trackedFiles(GUARD, { root: ROOT });
  if (files === null) return ctx.skip(skipReason(GUARD));
  const isPicture = (b) => b.subarray(0, 8).equals(PNG_SIGNATURE) || (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff);
  const pictures = files.map((f) => [f, readFileSync(join(ROOT, f))]).filter(([, b]) => isPicture(b));
  // A floor, so an arm that found no picture cannot pass: the tree carries both formats.
  assert.ok(pictures.some(([, b]) => b[0] === 0x89) && pictures.some(([, b]) => b[0] === 0xff),
    `the tracked tree yielded ${pictures.length} picture(s) without both a PNG and a JPEG — the listing is broken, not the tree`);
  // A picture is mostly image data, so the text it carries is a small part of it. Read whole, it is all of it.
  const readWhole = pictures.filter(([, b]) => scannableText(b).length >= b.length / 2).map(([f]) => f);
  assert.deepEqual(readWhole, [],
    "these tracked pictures were read whole, so their image data is swept as text; each either failed to "
    + "parse or carries more text than image");
});

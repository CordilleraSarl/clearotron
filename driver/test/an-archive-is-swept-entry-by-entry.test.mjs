// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the identifier sweep reading zip archives and fonts, on archives built here byte by byte
//
// AN ARCHIVE IS SWEPT ENTRY BY ENTRY, AND A FONT IS PASSED OVER AND SAID TO BE.
//
// The sweep decoded a zip archive's compressed bytes as text, so a short roster entry could match in them by chance,
// as one did in a picture's pixels, while a name inside an entry was read only if it happened to be stored
// uncompressed. Each entry is now read by name and decompressed, as the file it is: an archive inside an archive is
// unpacked the same way, and a picture inside one is read for its text. A font is not read at all, and the reader
// says so, so a sweep can count it as passed over rather than clean. Every archive here is built in this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync, crc32 } from "node:zlib";
import { scanCorpus, scannableText, readForNames } from "../../shared/identifier-scan.mjs";
import { SENTINELS, SUFFIXABLE } from "../../shared/identifier-sentinels.mjs";

const PLANTED = SENTINELS[0][0];
const opts = { retired: SENTINELS, suffixable: SUFFIXABLE };
const sweep = (files) => scanCorpus([...files.keys()], (f) => scannableText(files.get(f)), opts);
const hitFiles = (hits) => [...new Set(hits.map((h) => h.split(":")[0]))].sort();

/** A zip of `entries` ([name, bytes, "stored"|"deflate", tail?]); `tail` is appended to the entry's compressed bytes. */
function zip(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, data, how = "deflate", tail = Buffer.alloc(0)] of entries) {
    const plain = Buffer.from(data);
    const packed = Buffer.concat([how === "stored" ? plain : deflateRawSync(plain), Buffer.from(tail)]);
    const n = Buffer.from(name, "utf8");
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(how === "stored" ? 0 : 8, 8);
    head.writeUInt32LE(crc32(plain) >>> 0, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(plain.length, 22);
    head.writeUInt16LE(n.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(how === "stored" ? 0 : 8, 10);
    cd.writeUInt32LE(crc32(plain) >>> 0, 16); cd.writeUInt32LE(packed.length, 20); cd.writeUInt32LE(plain.length, 24);
    cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(offset, 42);
    locals.push(head, n, packed);
    central.push(cd, n);
    offset += head.length + n.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
const PNG_TEXT = (text) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(data)]);
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length - 4);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])), chunk("tEXt", `Author\0${text}`), chunk("IEND", Buffer.alloc(0))]);
};

test("a name in a zip entry's text fires the sweep, compressed or stored, nested or in a picture, or as the entry's name", () => {
  const files = new Map([
    ["invented/deflated.zip", zip([["notes.txt", `a line naming ${PLANTED}\n`]])],
    ["invented/stored.zip", zip([["notes.txt", `a line naming ${PLANTED}\n`, "stored"]])],
    ["invented/nested.zip", zip([["inner.zip", zip([["deep.txt", `deep inside: ${PLANTED}\n`]])]])],
    ["invented/picture-inside.zip", zip([["drawing.png", PNG_TEXT(`drawn for ${PLANTED}`)]])],
    ["invented/entry-name.zip", zip([[`${PLANTED}/readme.txt`, "an ordinary readme\n"]])],
  ]);
  assert.deepEqual(hitFiles(sweep(files)), [...files.keys()].sort(), "a name in an archive's entry passed unread");
  for (const [f, b] of files) assert.equal(readForNames(b).kind, "archive", `${f} was not read as an archive`);
});

test("an archive names what inside it was not read as plain text: a picture's pixels, a font, at any depth", () => {
  const font = Buffer.concat([Buffer.from("wOF2", "latin1"), Buffer.alloc(40)]);
  const r = readForNames(zip([["notes.txt", "plain\n"], ["drawing.png", PNG_TEXT("a caption")],
    ["inner.zip", zip([["face.woff2", font]])]]));
  assert.deepEqual(r.inside, [{ entry: "drawing.png", kind: "picture" }, { entry: "inner.zip/face.woff2", kind: "font" }]);
  assert.deepEqual(readForNames(zip([["notes.txt", "plain\n"]])).inside, [], "a plain archive named something unread");
});

test("the same name in an archive's compressed bytes alone does not fire", () => {
  const files = new Map([["invented/compressed-only.zip", zip([["notes.txt", "an ordinary entry\n", "deflate", ` ${PLANTED} `]])]]);
  assert.ok(files.get("invented/compressed-only.zip").includes(Buffer.from(PLANTED)), "precondition: the name sits in the compressed bytes");
  assert.deepEqual(sweep(files), [], "the archive's compressed bytes were read as text");
});

test("an archive that does not parse is read whole, so a damaged file cannot hide a name", () => {
  const damaged = zip([["notes.txt", `a line naming ${PLANTED}\n`, "stored"]]).subarray(0, 60);
  const r = readForNames(Buffer.concat([damaged, Buffer.from(` ${PLANTED} `)]));
  assert.equal(r.kind, "whole");
  assert.ok(r.text.includes(PLANTED));
});

test("a font is passed over and said to be, never read and never called clean", () => {
  for (const sig of ["wOF2", "wOFF", "OTTO"]) {
    const font = Buffer.concat([Buffer.from(sig, "latin1"), Buffer.alloc(40), Buffer.from(` ${PLANTED} `)]);
    assert.deepEqual(readForNames(font), { text: "", kind: "font", inside: [] }, `a ${sig} font was read`);
  }
});

test("a text file that begins with a font's signature is read as text, not passed over", () => {
  for (const sig of ["true", "OTTO", "ttcf", "wOFF", "wOF2"]) {
    const text = Buffer.from(`${sig} is how this invented note begins, and it names ${PLANTED}.\n`, "utf8");
    assert.equal(readForNames(text).kind, "text", `a text file beginning "${sig}" was taken for a font`);
    assert.deepEqual(hitFiles(sweep(new Map([[`invented/${sig}.txt`, text]]))), [`invented/${sig}.txt`], `the name in a file beginning "${sig}" passed unread`);
  }
});

test("every tracked archive parses and every tracked font is recognised", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const tracked = ["providers/uspto-local/test/fixtures/commented.zip", "providers/uspto-local/test/fixtures/daily-deflate.zip",
    "providers/uspto-local/test/fixtures/daily-stored.zip", "providers/uspto-local/test/fixtures/no-xml.zip",
    "providers/uspto-local/test/fixtures/two-xml.zip", "providers/uspto-local/test/fixtures/zip64-extra.zip"];
  for (const f of tracked) assert.equal(readForNames(readFileSync(join(root, f))).kind, "archive", `${f} is read whole, its compressed bytes as text`);
  for (const f of ["shared/fonts/fira-code.woff2", "shared/fonts/plus-jakarta-sans.woff2"])
    assert.equal(readForNames(readFileSync(join(root, f))).kind, "font", `${f} is not recognised as a font`);
});

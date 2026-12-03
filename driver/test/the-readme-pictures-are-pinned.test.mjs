// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE README'S PICTURES ARE PINNED. docs/assets/README.md promises a test that asserts each picture exists, carries the
// signature bytes of the type its name claims, is a plausible screenshot size, and is embedded in README.md in the
// markdown image form, so that a renamed or re-encoded file fails here rather than the README quietly showing a hole.
// This is that test.
//
// THE POPULATION IS READ, NOT LISTED. The pictures are every raster image in docs/assets (the two SVG banners are brand
// sources, not screenshots, and the README embeds them in HTML for its light and dark schemes), and every markdown
// image README.md draws from docs/assets. A picture added, renamed or dropped on either side is in the population.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { trackedFiles, skipReason } from "../../shared/tracked-files.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ASSETS = join(ROOT, "docs", "assets");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

/** PURE. A raster picture's type from its first bytes, or null when they are no known picture's. */
export function signatureOf(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return null;
}

/** PURE. A PNG's or a JPEG's width and height in pixels, read from its header; null when the header cannot be read. */
export function sizeOf(bytes) {
  const type = signatureOf(bytes);
  if (type === "png") return bytes.length >= 24 ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null;
  if (type !== "jpeg") return null;
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) { i += 1; continue; }
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {   // a start-of-frame marker
      return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) };
    }
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  return null;
}

/** PURE. Every markdown image a document draws: its alt text and its target. */
export function markdownImages(markdown) {
  return [...String(markdown).matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)].map((m) => ({ alt: m[1], target: m[2] }));
}

const EXPECTED_TYPE = { ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg" };
const pictures = readdirSync(ASSETS).filter((f) => EXPECTED_TYPE[extname(f).toLowerCase()]).sort();
const drawn = markdownImages(README).filter((i) => i.target.startsWith("docs/assets/"));

test("the population is real: docs/assets holds pictures and the README draws some of them", () => {
  // Three today. A floor, so a moved directory or a broken reader cannot pass every arm below by measuring nothing.
  assert.ok(pictures.length >= 3, `docs/assets holds ${pictures.length} raster picture(s)`);
  assert.ok(drawn.length >= 3, `README.md draws ${drawn.length} markdown image(s) from docs/assets`);
});

test("each picture carries the signature bytes of the type its name claims, and is a plausible screenshot size", () => {
  for (const f of pictures) {
    const bytes = readFileSync(join(ASSETS, f));
    const want = EXPECTED_TYPE[extname(f).toLowerCase()];
    assert.equal(signatureOf(bytes), want, `${f} is named as a ${want} and its bytes are not one`);
    const size = sizeOf(bytes);
    assert.ok(size, `${f}: its header gives no width and height`);
    // A screenshot of a portal screen: the retake script draws 1,332 CSS px at device scale 1.5 (1,998 px wide).
    // The bounds catch a thumbnail, an icon, a blank or a picture of the wrong thing, not a retake at another scale.
    assert.ok(size.width >= 1000 && size.width <= 4000 && size.height >= 500 && size.height <= 4000,
      `${f} is ${size.width} × ${size.height} px, which is not a screenshot of a portal screen`);
  }
});

test("each picture is drawn by README.md in the markdown image form, with alt text", () => {
  for (const f of pictures) {
    const uses = drawn.filter((i) => i.target === `docs/assets/${f}`);
    assert.equal(uses.length, 1, `README.md draws docs/assets/${f} ${uses.length} time(s) in the markdown image form, not once`);
    assert.ok(uses[0].alt.trim().length > 0, `README.md draws docs/assets/${f} with no alt text`);
  }
});

const GUARD = "the README's pictures are tracked";
test("each picture the README draws from docs/assets is a file there, tracked, so it travels with the documentation", (ctx) => {
  const listed = trackedFiles(GUARD, { root: ROOT, pathspec: ["docs/assets"] });
  if (listed === null) return ctx.skip(skipReason(GUARD));
  const tracked = new Set(listed);
  for (const { target } of drawn) {
    assert.ok(existsSync(join(ROOT, target)), `README.md draws ${target}, which does not exist`);
    assert.ok(tracked.has(target), `README.md draws ${target}, which git does not track, so a clone or the package lacks it`);
  }
});

test("the readers measure what they claim to", () => {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(1998, 16); png.writeUInt32BE(1167, 20);
  assert.equal(signatureOf(png), "png");
  assert.deepEqual(sizeOf(png), { width: 1998, height: 1167 });
  // A JPEG: start of image, one APP0 segment of 16 bytes, then a baseline start-of-frame of 1167 × 1998.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x04, 0x8f, 0x07, 0xce, 0x03]);
  assert.equal(signatureOf(jpeg), "jpeg");
  assert.deepEqual(sizeOf(jpeg), { width: 1998, height: 1167 });
  assert.equal(signatureOf(Buffer.from("<svg xmlns=")), null);
  assert.deepEqual(markdownImages("x ![A finished report](docs/assets/a.jpg) and ![](b.png)"),
    [{ alt: "A finished report", target: "docs/assets/a.jpg" }, { alt: "", target: "b.png" }]);
});

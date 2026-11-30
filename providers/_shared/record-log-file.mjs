// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// record-log-file.mjs — the run's register record log, in either of its two forms: `register-record-bodies.jsonl`
// while the run is live, or `register-record-bodies.jsonl.gz` once an archived run's log is compressed (design,
// 2026-11-29: a lossless gzip of the same bytes, in the same order, with `.gz` appended to the name).
//
// ONE RULE MAKES THE TWO FORMS SAFE: NOTHING IS APPENDED WHILE THE `.gz` EXISTS. The single write site unpacks a
// compressed log before it appends (`unpackRecordLog`), and the archiver writes its `.gz` beside the plain log and only
// then removes the plain one. So whenever the plain log exists it is the whole log, and the `.gz` is read only when the
// plain log is absent. An archive that was interrupted, repeated, or written to afterwards leaves a log every reader
// can read: both forms present means the plain one, which is complete.
//
// Every caller keeps passing the plain path, as `runRecordLogPath` resolves it; only the point that opens the file asks
// which form is there. A compressed log is decompressed once and served from memory at the same offsets the plain file
// would have, so the line index and the offset reads above it work unchanged.
import {
  closeSync, existsSync, fstatSync, fsyncSync, openSync, readFileSync, readSync, renameSync, statSync, unlinkSync,
  writeFileSync,
} from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

export const GZ_SUFFIX = ".gz";

/** Which forms of the log at `path` (the plain name) are on disk. */
export function recordLogForms(path) {
  return { plain: existsSync(path), gz: existsSync(`${path}${GZ_SUFFIX}`) };
}

// A compressed log's bytes, decompressed once per (file, size, mtime): an archived log does not change, and a reader
// that looks again after the log was unpacked and grown finds the plain file instead.
const UNPACKED = new Map();
function gzBytes(gzPath) {
  const st = statSync(gzPath);
  const key = `${st.size}:${st.mtimeMs}:${st.ino}`;
  const hit = UNPACKED.get(gzPath);
  if (hit && hit.key === key) return hit;
  const bytes = gunzipSync(readFileSync(gzPath));
  const entry = { key, bytes, ino: `gz:${st.ino}` };
  UNPACKED.set(gzPath, entry);
  return entry;
}

/**
 * The log's size and identity, as `statSync` would give them for the plain file. A compressed log reports its
 * decompressed size, and an identity of its own, so an index built from the plain file is rebuilt, never extended.
 * Throws as `statSync` does when neither form exists.
 */
export function statRecordLog(path) {
  if (existsSync(path)) { const st = statSync(path); return { size: st.size, ino: st.ino }; }
  const gz = `${path}${GZ_SUFFIX}`;
  if (existsSync(gz)) { const e = gzBytes(gz); return { size: e.bytes.length, ino: e.ino }; }
  return statSync(path);   // throws ENOENT, as before
}

/**
 * A reader over the log with the offset reads the plain file allows: `{ size, ino, read(buf, off, len, pos), close() }`.
 * Throws as `openSync` does when neither form exists.
 */
export function openRecordLog(path) {
  if (existsSync(path) || !existsSync(`${path}${GZ_SUFFIX}`)) {
    const fd = openSync(path, "r");
    const st = fstatSync(fd);
    return { size: st.size, ino: st.ino, read: (buf, off, len, pos) => readSync(fd, buf, off, len, pos), close: () => closeSync(fd) };
  }
  const e = gzBytes(`${path}${GZ_SUFFIX}`);
  return {
    size: e.bytes.length, ino: e.ino,
    read: (buf, off, len, pos) => (pos >= e.bytes.length ? 0 : e.bytes.copy(buf, off, pos, Math.min(pos + len, e.bytes.length))),
    close: () => {},
  };
}

/** The whole log as text, from whichever form is there. Throws as `readFileSync` does when neither exists. */
export function readRecordLogText(path) {
  if (existsSync(path) || !existsSync(`${path}${GZ_SUFFIX}`)) return readFileSync(path, "utf8");
  return gzBytes(`${path}${GZ_SUFFIX}`).bytes.toString("utf8");
}

const tmpBeside = (p) => `${p}.tmp-${process.pid}-${Date.now()}`;
function writeDurably(path, bytes) {
  const tmp = tmpBeside(path);
  writeFileSync(tmp, bytes);
  const fd = openSync(tmp, "r+");   // writable: Windows refuses to flush a file opened read-only
  try { fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, path);
}

/**
 * Make the log appendable again: a compressed log with no plain form is decompressed back to the plain name, then its
 * `.gz` is removed; with both forms present the plain one is the whole log, and the `.gz` is only removed. Called by
 * the write site before it appends, under its lock. Returns what it did.
 */
export function unpackRecordLog(path) {
  const gz = `${path}${GZ_SUFFIX}`;
  if (!existsSync(gz)) return "plain";
  if (existsSync(path)) { unlinkSync(gz); UNPACKED.delete(gz); return "dropped-stale-gz"; }
  writeDurably(path, gunzipSync(readFileSync(gz)));
  unlinkSync(gz);
  UNPACKED.delete(gz);
  return "unpacked";
}

/**
 * Compress an archived run's log (design, 2026-11-29): gzip the plain log to a temporary file beside it, read that file
 * back and check it decompresses to the same bytes, publish it under the `.gz` name by an atomic rename, and only then
 * remove the plain log. The plain log is left in place, readable, if anything fails, and also if it changed while it was
 * being compressed. A temporary file is never left behind by a failure this function sees. A log already compressed,
 * or absent, is left as it is. Never throws. The caller holds the log's write lock (ledger.mjs `archiveRunRecordLog`),
 * so nothing is appended meanwhile. `gzip` and `write` are injectable so a test can make the round trip fail, in the
 * compressed bytes or on their way to disk.
 * Returns `{ outcome, plainBytes?, gzBytes?, ms? }`.
 */
export function archiveRecordLog(path, { gzip = gzipSync, write = writeFileSync } = {}) {
  const gz = `${path}${GZ_SUFFIX}`;
  const t0 = Date.now();
  let tmp = null;
  try {
    if (!existsSync(path)) return { outcome: existsSync(gz) ? "already-compressed" : "absent" };
    const before = statSync(path);
    const plain = readFileSync(path);
    tmp = `${gz}.tmp-${process.pid}-${Date.now()}`;
    write(tmp, gzip(plain));
    const fd = openSync(tmp, "r+");   // writable: Windows refuses to flush a file opened read-only
    try { fsyncSync(fd); } finally { closeSync(fd); }
    // THE ROUND TRIP IS READ FROM THE FILE WRITTEN, not from the buffer that was meant to be written.
    if (!gunzipSync(readFileSync(tmp)).equals(plain)) { unlinkSync(tmp); return { outcome: "round-trip-failed", plainBytes: plain.length }; }
    const after = statSync(path);
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) { unlinkSync(tmp); return { outcome: "changed-while-compressing", plainBytes: plain.length }; }
    const gzBytes = statSync(tmp).size;
    renameSync(tmp, gz);
    tmp = null;
    unlinkSync(path);
    UNPACKED.delete(gz);
    return { outcome: "compressed", plainBytes: plain.length, gzBytes, ms: Date.now() - t0 };
  } catch (e) {
    if (tmp) { try { unlinkSync(tmp); } catch { /* already gone */ } }
    return { outcome: "failed", reason: String(e?.code ?? e?.message ?? e) };
  }
}

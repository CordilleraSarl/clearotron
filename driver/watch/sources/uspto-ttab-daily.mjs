// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE BOARD'S DAILY FILES, FETCHED FOR THE FILINGS FOLLOWED AND KEPT ONLY AS FAR AS THEY CONCERN THEM.
//
// What is known, said where the code is:
//
//   - THE PRODUCT is `TTABTDXF` on USPTO's Open Data Portal: one `tt<yymmdd>.zip` per data day, listed with
//     `fileName`, `fileDataFromDate`, `fileDataToDate`, `fileTypeText`, `fileSize` and `fileDownloadURI` (the product
//     listing, read 2026-12-17). The listing is asked of `https://api.uspto.gov` with the portal key in `X-API-KEY`, the
//     header the register download already uses. A listed file's address is on the same host and answered with a redirect
//     to `data.uspto.gov` (2026-12-17); the redirect is followed only to those two hosts, over https, and never with the key.
//   - THE PRODUCT SAYS HOW FAR IT REACHES (`productToDate`, the last data day it holds). A day after it is not yet
//     published: unread for that reason, never a missing day and never quiet. A day up to it that the listing lacks is
//     missing.
//   - A DAY IS READ ONLY FROM ITS LISTED FILE. Its archive is bounded by the size the listing gives and by a fixed ceiling,
//     must arrive at exactly that size, and must hold one XML named for the day (uspto-ttab.mjs). A day the listing lacks
//     is a missing day; a file that fails any check is a day not read. Neither is ever a quiet day.
//   - NOTHING ELSE IS KEPT. The archive and its XML are deleted once read. What stays, per day, is a summary of the
//     proceedings that name a followed serial, with only those serials, and the set of serials it was made for: no other
//     proceeding, party, name or address. A summary answers only for serials it was made for; for any other the day is
//     read again. A day not proved for every filing it was read for (an entry that could not be kept, a contradiction, a
//     proceeding that cannot be placed) stays a gap, and is fetched again once the listing shows a changed file or a day
//     has passed, never on every pass. A file that fails whole is never saved and never counts as read.
//   - THE KEY AND THE TRANSPORT ARE GIVEN BY THE CALLER. This file reads no setting. Without a key, or without a
//     transport, the pass reports that the Board check could not run.

import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import {
  ttabFileOf, daysOf, boardReaderFor, boardFailedPart, dailyFilesOf, dailyXmlFromZip, provedDay, TTAB_DAILY_PRODUCT,
} from "./uspto-ttab.mjs";

export const TTAB_DAILY = Object.freeze({
  listingOrigin: "https://api.uspto.gov",
  listingPath: `/api/v1/datasets/products/${TTAB_DAILY_PRODUCT}`,
  keyHeader: "X-API-KEY",
  // The hosts a daily file may be fetched from: the listing's, and the one it redirects to.
  fileHosts: Object.freeze(["api.uspto.gov", "data.uspto.gov"]),
  maxRedirects: 2,
  // The largest archive fetched. The published daily archives are under 1 MB (2026-12-17).
  maxArchiveBytes: 16 * 1024 * 1024,
  maxListingBytes: 4 * 1024 * 1024,
  // The most days one pass downloads. After a long pause older days remain explicit gaps.
  maxCatchUpDays: 14,
  // How long a day that was read but not proved (a gap for some filing) is answered from what was saved of it before
  // the file is fetched again, unless the listing shows the file has changed. A gap is never answered as proved.
  unprovedRetryMs: 24 * 60 * 60 * 1000,
});

const DEFAULT_TIMEOUT_MS = 60_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const onFileHost = (href) => {
  try {
    const u = new URL(href);
    return u.protocol === "https:" && TTAB_DAILY.fileHosts.includes(u.hostname) && !u.username && !u.password;
  } catch { return false; }
};

/** A body, read up to `limit` bytes: the bytes, or null when it runs over. */
async function boundedBody(resp, limit) {
  const chunks = [];
  let n = 0;
  if (resp.body && typeof resp.body[Symbol.asyncIterator] === "function") {
    for await (const c of resp.body) {
      n += c.length;
      if (n > limit) return null;
      chunks.push(Buffer.from(c));
    }
    return Buffer.concat(chunks);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  return buf.length > limit ? null : buf;
}

/**
 * The daily feed. `apiKey` is the portal key; `send` is the transport (fetch's shape); `dir` is a private directory for
 * the per-day summaries. Each request is counted for the pass.
 */
export function ttabDailyFeed({ apiKey, send = globalThis.fetch, dir, timeoutMs = DEFAULT_TIMEOUT_MS, now = () => Date.now() } = {}) {
  let requests = 0;
  const key = String(apiKey ?? "").trim();

  async function get(href, { withKey }) {
    requests += 1;
    return send(href, {
      headers: withKey ? { [TTAB_DAILY.keyHeader]: key, Accept: "application/json" } : {},
      redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
    });
  }

  /** The listed days of a span: `{ ok: true, listed }` (a Map of day to file), or `{ ok: false, reason }`. */
  async function listDays({ from, to }) {
    const q = new URLSearchParams({ fileDataFromDate: from, fileDataToDate: to, includeFiles: "true" });
    const href = `${TTAB_DAILY.listingOrigin}${TTAB_DAILY.listingPath}?${q}`;
    let resp;
    try { resp = await get(href, { withKey: true }); } catch { return { ok: false, reason: "transport" }; }
    if (resp.status !== 200) return { ok: false, reason: resp.status >= 300 && resp.status < 400 ? "redirect" : "http-status" };
    const body = await boundedBody(resp, TTAB_DAILY.maxListingBytes);
    if (!body) return { ok: false, reason: "too-large" };
    let json;
    try { json = JSON.parse(body.toString("utf8")); } catch { return { ok: false, reason: "malformed" }; }
    const product = (json?.bulkDataProductBag ?? []).find((p) => p?.productIdentifier === TTAB_DAILY_PRODUCT);
    if (!product) return { ok: false, reason: "malformed" };
    const bag = product.productFileBag?.fileDataBag;
    if (bag !== undefined && !Array.isArray(bag)) return { ok: false, reason: "malformed" };
    // The last data day the product holds. A day's file is released after the day ends, so a later day is not yet due.
    const through = String(product.productToDate ?? "").slice(0, 10);
    return { ok: true, listed: dailyFilesOf(bag ?? []), productTo: DAY.test(through) ? through : null };
  }

  /** One listed file's archive, to a private path: `{ ok: true, path }` or `{ ok: false, reason }`. */
  async function download(file, into) {
    if (!onFileHost(file.url ?? "") || new URL(file.url).hostname !== "api.uspto.gov") return { ok: false, reason: "address" };
    if (!file.size || file.size > TTAB_DAILY.maxArchiveBytes) return { ok: false, reason: "too-large" };
    let href = file.url;
    let withKey = true;
    for (let hop = 0; ; hop += 1) {
      let resp;
      try { resp = await get(href, { withKey }); } catch { return { ok: false, reason: "transport" }; }
      if (resp.status >= 300 && resp.status < 400) {
        const to = resp.headers?.get?.("location");
        if (!to || hop >= TTAB_DAILY.maxRedirects) return { ok: false, reason: "redirect" };
        const next = new URL(to, href).href;
        if (!onFileHost(next)) return { ok: false, reason: "redirect" };
        href = next;
        withKey = false;   // the key never leaves the listing's host, not even to another USPTO host
        continue;
      }
      if (resp.status !== 200) return { ok: false, reason: "http-status" };
      const body = await boundedBody(resp, file.size);
      if (!body || body.length !== file.size) return { ok: false, reason: "size" };
      const path = join(into, `${file.day}.zip`);
      writeFileSync(path, body, { mode: 0o600 });
      return { ok: true, path };
    }
  }

  const summaryPath = (day) => join(dir, `${day}.json`);

  const fingerprint = (file) => `${file?.name ?? ""}|${file?.size ?? ""}|${file?.released ?? ""}`;

  /**
   * What a saved summary says for these serials, or null when the day must be fetched again: it was not made for all of
   * them; or the day was not proved and either the listing shows a changed file or the retry time has passed.
   */
  function savedSummary(day, serials, listedFile) {
    const path = summaryPath(day);
    if (!existsSync(path)) return null;
    try {
      const s = JSON.parse(readFileSync(path, "utf8"));
      if (s.file?.day !== day || !serials.every((n) => s.serials.includes(n))) return null;
      if (serials.every((n) => provedDay(n, s.file))) return s.file;
      // Saved as proved and no longer proved: the saved copy itself is damaged, so the day is fetched again now.
      if (s.proved !== false) return null;
      const fresh = Number.isFinite(s.savedAt) && now() - s.savedAt < TTAB_DAILY.unprovedRetryMs;
      return fresh && listedFile && s.fingerprint === fingerprint(listedFile) ? s.file : null;
    } catch { return null; }
  }

  /** A read file reduced to the proceedings that name a followed serial, and within them only those serials. */
  function filtered(file, serials) {
    if (!file.ok) return file;
    const keep = new Set(serials);
    const proceedings = [];
    for (const p of file.proceedings) {
      const parties = p.parties.map((x) => ({ role: x.role, serials: x.serials.filter((n) => keep.has(n)) })).filter((x) => x.serials.length);
      const byNumber = p.typeCode === "EXT" && keep.has(p.number);
      if (!parties.length && !byNumber) continue;
      proceedings.push({ ...p, parties });
    }
    // A proceeding that could not be placed travels as a count: it may concern any filing, so the day proves nothing.
    return { ok: true, extract: file.extract, day: file.day, proceedings, ...(file.unplaced ? { unplaced: file.unplaced } : {}) };
  }

  /** One day's file for these serials: a saved summary, or the listed file read now and summarised. */
  async function dayFor(day, listed, serials, scratch) {
    const saved = savedSummary(day, serials, listed.get(day));
    if (saved) return saved;
    const file = listed.get(day);
    if (!file) return { ok: false, day, reason: "missing-day" };
    const got = await download(file, scratch);
    if (!got.ok) return { ok: false, day, reason: got.reason };
    const reply = await dailyXmlFromZip(got.path, day);
    rmSync(got.path, { force: true });
    if (reply.transport) return { ok: false, day, reason: "transport" };
    const read = ttabFileOf(reply.body);
    if (read.ok && read.day !== day) return { ok: false, day, reason: "wrong-day" };
    if (!read.ok) return { ...read, day };
    const summary = filtered(read, serials);
    // A day still a gap for some filing is saved too, with the file it came from and when, so it is fetched again once
    // the listing shows a changed file or the retry time passes, never on every pass; it is never answered as proved.
    const tmp = `${summaryPath(day)}.tmp`;
    let proved = true;
    for (const n of serials) if (!provedDay(n, summary)) proved = false;
    writeFileSync(tmp, JSON.stringify({ serials: [...serials].sort(), file: summary, proved, fingerprint: fingerprint(file), savedAt: now() }), { mode: 0o600 });
    renameSync(tmp, summaryPath(day));
    return summary;
  }

  return {
    id: "uspto-ttab-daily",
    requestCount: () => requests,
    listDays,
    /**
     * One Board pass for the serials followed, over the span `{ from, to }`: a Map of serial to its `us-board` part.
     * Every serial gets the same failed part when the check cannot run at all.
     */
    async pass({ from, to }, serials, starts = new Map()) {
      const wanted = [...new Set(serials)].filter((n) => /^\d{8}$/.test(String(n)));
      if (!wanted.length) return new Map();
      const fail = (reason) => new Map(wanted.map((n) => [n, boardFailedPart(reason)]));
      if (!key) return fail("no-credential");
      if (typeof send !== "function") return fail("no-transport");
      if (!dir) return fail("no-store");
      if (!DAY.test(from ?? "") || !DAY.test(to ?? "") || from > to) return fail("span");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const scratch = join(dir, ".incoming");
      mkdirSync(scratch, { recursive: true, mode: 0o700 });
      try {
        const all = daysOf({ from, to });
        const first = all[Math.max(0, all.length - TTAB_DAILY.maxCatchUpDays)];
        const listing = await listDays({ from: first, to });
        const files = [];
        for (const day of all) {
          if (day < first) { files.push({ ok: false, day, reason: "catch-up-limit" }); continue; }
          // Without a listing nothing is known about any day: each one is a day not read, for the listing's reason.
          if (!listing.ok) { files.push({ ok: false, day, reason: listing.reason }); continue; }
          if (listing.productTo && day > listing.productTo) { files.push({ ok: false, day, reason: "not-yet-published" }); continue; }
          // Each day is read once, keeping only the serials that need that day.
          const due = wanted.filter((n) => (starts.get(n) ?? from) <= day);
          files.push(await dayFor(day, listing.listed, due, scratch));
        }
        const readers = new Map();
        return new Map(wanted.map((n) => {
          const start = starts.get(n) ?? from;
          if (!readers.has(start)) readers.set(start, boardReaderFor(files.filter((file) => file.day >= start)));
          return [n, readers.get(start).partFor(n)];
        }));
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  };
}

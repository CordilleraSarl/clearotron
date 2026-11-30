// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — drives the knockout lane on the mock engine
//
// A KNOCKOUT CARD SHOWS THE WEB PAGE'S OWN PICTURE (2026-11-28). The rating's finding cards cite web pages; once the rating
// is on disk the picture step starts on them, beside the reviewing pass, and publication takes what is ready and waits for
// nothing. These arms hand the lane its fetcher through the same interface a run is given, so no live page is asked: one
// answers with a picture, one with a page that declares none. Invented names and addresses only.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pngjs from "pngjs";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = mkdtempSync(join(tmpdir(), "knockout-web-picture-"));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", envFrom(process.env, "CLEAROTRON_WORK_DIR") || join(ROOT, "ws"));
pinEnv(process.env, "CLEAROTRON_REPORTS_DIR", join(ROOT, "pool"));
pinEnv(process.env, "CLEAROTRON_DATABASE", "signa");
pinEnv(process.env, "CLEAROTRON_REGISTER_CALL_LOG", join(ROOT, "register-calls.jsonl"));
pinEnv(process.env, "CLEAROTRON_REGISTER_RECORD_LOG", undefined);
pinEnv(process.env, "CLEAROTRON_SIGNA_ANSWER_MEMORY", undefined);
pinEnv(process.env, "CLEAROTRON_INSTRUCTIONS_DIR", undefined);
process.env.CLEAROTRON_AI = "anthropic-agent";
pinEnv(process.env, "CLEAROTRON_CLAUDE_PATH", join(HERE, "mock-claude.mjs"));
process.env.CLEAROTRON_MAX_RETRIES = "0";
process.env.CLEAROTRON_RECOVERY_MAX = "0";
process.env.MOCK_VERDICT = "CLEAR";
process.env.MOCK_SKEPTIC = "no flags surfaced";

import { test } from "node:test";
import assert from "node:assert/strict";

const { driverDir } = await import("../../shared/driver-dir.mjs");
const { knockoutInner } = await import("../pipeline-knockout.mjs");
const { answeredGrid } = await import("./knockout-grid-fixture.mjs");

const PICTURE = (() => { const p = new pngjs.PNG({ width: 60, height: 40 }); p.data = Buffer.alloc(60 * 40 * 4, 150); return pngjs.PNG.sync.write(p); })();

/** One knockout through the lane, its web pages answered by `pictureFetcher`; `seen` is handed the lane's context. */
async function knockout(codename, pictureFetcher, seen = () => {}) {
  const id = `ko-${codename}`;
  const studioRoot = join(ROOT, "studio", id);
  const dir = join(studioRoot, "clearance-search", "runs", "fernquill", `2026-11-28-${codename}`);
  mkdirSync(driverDir(dir), { recursive: true });
  const run = { runDir: dir, studioRoot, slug: "fernquill", date: "2026-11-28", codename, archiveDir: join(studioRoot, "archive", `2026-11-28-${codename}`) };
  const job = { id, markName: "FERNQUILL", marks: [{ name: "FERNQUILL" }], classes: [4], jurisdictions: ["EU"],
    forwarder: "jordan", msgId: `<${id}@x>`, ref: `E2E-${codename}` };
  const ctx = { run, job, agent: "mailagent", paths: { runDir: dir }, profile: {},
    searchPolicy: { level: "knockout-register", stageLabel: "Knockout + register", components: { registerProbe: true } } };
  seen(ctx);
  const res = await knockoutInner(ctx, job, {
    recordLister: async () => ({ ok: true, total: null, records: [] }),
    countExecutor: async () => ({ ok: true, total: 0 }),
    gridExecutor: async (spec) => answeredGrid(spec, [{ title: "Fernquill candles", url: "https://shop.example.test/fernquill" }]),
    sweepExecutor: async () => ({ ok: true, text: "A shop sells Fernquill candles. https://shop.example.test/fernquill" }),
    pictureFetcher,
  });
  assert.equal(res?.ok, true, `the knockout did not deliver: ${JSON.stringify(res)}`);
  return res;
}

const row = (runDir) => readFileSync(driverDir(runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((r) => r.event === "web-pictures") ?? null;
const pages = (codename) => readdirSync(join(ROOT, "pool"), { recursive: true }).filter((p) => String(p).includes(codename) && String(p).endsWith(".html"))
  .map((p) => readFileSync(join(ROOT, "pool", String(p)), "utf8"));
const frames = (html) => (html.match(/class="pic-lab">On the web</g) ?? []).length;

test("a picture the cited page declares is drawn on exactly the cards the record counts, and only the fetcher handed in is asked", async (t) => {
  const asked = [];
  const local = async (url) => {
    asked.push(String(url));
    const u = new URL(String(url));
    if (u.pathname.endsWith("/preview.png")) return { ok: true, status: 200, url: u.href, contentType: "image/png", bytes: PICTURE };
    return { ok: true, status: 200, url: u.href, contentType: "text/html", bytes: Buffer.from('<meta property="og:image" content="/preview.png">') };
  };
  // THE PICTURE STEP ENDS BEFORE PUBLICATION, ON ANY MACHINE. It runs beside the reviewing pass, and publication takes
  // what it has finished. On a slow runner the review ended before the picture was shrunk, so this arm drew none. The
  // reviewing turn is held until the step has ended, then let go.
  const barrier = join(ROOT, "review-barrier-with-picture");
  process.env.MOCK_REVIEW_BARRIER_FILE = barrier;
  let ctx = null;
  let res;
  try {
    const running = knockout("with-picture", local, (c) => { ctx = c; });
    const stepOrEnd = await Promise.race([running.then(() => null), (async () => {
      for (const t0 = Date.now(); Date.now() - t0 < 30000; await new Promise((ok) => setTimeout(ok, 50))) if (ctx?.pictureStep) return ctx.pictureStep;
      return null;
    })()]);
    if (stepOrEnd) await stepOrEnd.done;
    writeFileSync(barrier, "");
    res = await running;
  } finally { delete process.env.MOCK_REVIEW_BARRIER_FILE; }
  const r = row(res.runDir);
  assert.equal(r.stepEndedBeforePublication, true, "the picture step had not ended when publication took it, so this arm still races");
  assert.ok(r, "the publication logged no web-pictures row");
  const html = pages("with-picture");
  assert.ok(html.length > 0, "premise: the knockout published a page");
  const drawn = html.reduce((a, h) => a + frames(h), 0);
  t.diagnostic(`eligible cards ${r.eligibleCards}, cards with a picture ${r.cardsWithPicture}, frames ${drawn}, requests ${asked.length}, freeze ${r.freezeMs} ms`);
  assert.ok(r.eligibleCards > 0, "the mock knockout has no finding card that cites a web page, so this proves nothing");
  assert.ok(asked.length > 0 && asked.every((u) => u.startsWith("https://shop.example.test/")), "the step asked something other than the cited page and its picture");
  assert.ok(r.cardsWithPicture > 0, "the local picture was not taken at publication");
  assert.equal(drawn, r.cardsWithPicture, `the pages drew ${drawn} On the web frames for ${r.cardsWithPicture} cards the record counts`);
});

test("a cited page that declares no picture draws none", async () => {
  const asked = [];
  const none = async (url) => { asked.push(String(url)); return { ok: true, status: 200, url: String(url), contentType: "text/html", bytes: Buffer.from("<title>no picture</title>") }; };
  const res = await knockout("no-picture", none);
  const r = row(res.runDir);
  assert.ok(r, "the publication logged no web-pictures row");
  assert.ok(asked.length > 0, "the step asked the fetcher it was handed nothing");
  assert.equal(r.cardsWithPicture, 0);
  assert.equal(pages("no-picture").reduce((a, h) => a + frames(h), 0), 0, "a picture was drawn from a page that declared none");
});

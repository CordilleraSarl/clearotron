#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Does the EXPORTED PDF lay a report out as the screen does, and keep each panel on one page? Ask the PDF itself.
//
//   node scripts/report-print-layout-check.mjs [--keep]
//
// ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────────
//
// Export PDF is the browser's print. An A4 page at the browser's default margins is about 718 CSS px wide, so until
// 2026-12 the report took the narrow layout a phone gets: the overall-risk panel split across two pages, the conflict
// chart sat above its rights-holders key instead of beside it, and goods lists ran in a narrow column. On screen all of
// that was correct, so no check that reads the screen could see it. scripts/report-print-check.mjs asks a browser how
// each disclosure prints; this asks where things land on the pages of a real print.
//
// ── WHAT IT ASKS, ON EVERY DEMO REPORT ──────────────────────────────────────────────────────────────
//
// 1. THE CHART AND ITS KEY SHARE A ROW. Laid out under print media at the page's width, each conflict landscape's chart
//    and key panel start at the same height, side by side.
// 2. A PANEL THAT FITS ON A PAGE IS NOT SPLIT. Every panel, the chart-and-key row, every card and every part of a card
//    whose height is less than a page's starts and ends on the same page.
// 3. NO SECTION HEADING SITS ALONE AT A PAGE FOOT. Each heading row is on the same page as what follows it.
// 4. NO PAGE HOLDS ONLY THE FOOTER. The footer ends on the page where the report above it ends.
//
// ── HOW IT ASKS ─────────────────────────────────────────────────────────────────────────────────────
//
// The page is driven as the portal's Export button drives it: `exportPDF()` with the print call held, so the page's own
// print preparation runs, then the browser's own print to PDF on A4. Heights come from the same page laid out under print
// media at the page's width. WHICH PAGE a box landed on comes from the PDF: a browser writes a named destination, with its
// page, for every element a printed link points at. So each box gets an id at its start and at its last element, and a
// list of links to them is appended after the report, where it moves nothing above it. No PDF library and no text
// extraction: the destinations are plain objects in the file.
//
// IT PROVES IT CAN SEE. Every report is printed a second time with the print sheet's page-break rules switched off, and
// across the reports that print must show at least one split, and at least one heading alone at a page foot. A detector
// that never fires is not a pass. That second print also starts the footer on a page of its own, and question 4 must
// see it on every report.
//
// Needs `google-chrome`, which CI's checks job has. MUST NOT run under a virtual-memory ulimit: Chrome dies under one.
import { spawn } from "node:child_process";
import { readdirSync, existsSync, rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isEntrypoint } from "../shared/is-entrypoint.mjs";
import { browserRun } from "../shared/browser-temp-root.mjs";
import { buildFixturePool } from "./render-check.mjs";

/** printToPDF's margins, stated rather than left to a default: the browser's own default, 0.4 in each side. */
export const MARGIN_IN = 0.4;
/** A4's width less the side margins, in CSS px: the width the print lays the page out at. */
export const PAGE_WIDTH_PX = Math.floor((210 / 25.4 - 2 * MARGIN_IN) * 96);
/** What counts as a panel, and as a part of one. A heading row is `.sec`. */
export const BOXES = ".wrap .panel,.wrap .landwrap,.wrap .card,.wrap .card>*";

/** Run in the page after the export's print preparation, under print media: what to measure, and the probe links. */
export const PROBE = `(function (boxesSel) {
  var shown = function (el) {
    for (var n = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false;
    var r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0;
  };
  var seq = 0, links = [];
  var mark = function (el) { if (!el.id) el.id = 'pl-probe-' + (++seq); links.push(el.id); return el.id; };
  var lastShown = function (el) {
    var all = el.querySelectorAll('*');
    for (var i = all.length - 1; i >= 0; i--) if (shown(all[i])) return all[i];
    return null;
  };
  var label = function (el) {
    var c = (el.className && el.className.baseVal === undefined ? String(el.className) : '').trim().split(/\\s+/).slice(0, 2).join('.');
    return el.tagName.toLowerCase() + (c ? '.' + c : '');
  };
  var boxes = [];
  document.querySelectorAll(boxesSel).forEach(function (el) {
    if (!shown(el)) return;
    var end = lastShown(el);
    if (!end) return;
    boxes.push({ what: label(el), height: el.getBoundingClientRect().height, start: mark(el), end: mark(end) });
  });
  var rows = [];
  document.querySelectorAll('.wrap .landwrap').forEach(function (w) {
    var kids = Array.prototype.filter.call(w.children, shown);
    if (kids.length < 2) { rows.push({ beside: false, why: kids.length + ' part(s) shown' }); return; }
    var a = kids[0].getBoundingClientRect(), b = kids[1].getBoundingClientRect();
    rows.push({ beside: Math.abs(a.top - b.top) < 2 && b.left >= a.right - 1, why: 'chart at ' + Math.round(a.top) + ', key at ' + Math.round(b.top) });
  });
  var heads = [];
  document.querySelectorAll('.wrap .sec').forEach(function (h) {
    if (!shown(h)) return;
    var next = h.nextElementSibling;
    while (next && !shown(next)) next = next.nextElementSibling;
    if (!next) return;
    heads.push({ what: h.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40), head: mark(h), next: mark(next) });
  });
  // The footer, and the last element shown before it in the page's order: the end of the report above it.
  var foot = null, f = document.querySelector('.wrap > footer');
  if (f && shown(f)) {
    var before = null, all = document.querySelectorAll('.wrap *');
    for (var i = 0; i < all.length && all[i] !== f; i++) if (shown(all[i])) before = all[i];
    if (before) foot = { before: mark(before), end: mark(lastShown(f) || f) };
  }
  var list = document.createElement('div');
  list.id = 'pl-probe-links';
  list.style.cssText = 'display:block;break-before:page;font-size:8px';
  links.forEach(function (id) { var a = document.createElement('a'); a.href = '#' + id; a.textContent = id + ' '; list.appendChild(a); });
  document.body.appendChild(list);
  return JSON.stringify({ boxes: boxes, rows: rows, heads: heads, foot: foot, links: links.length });
})`;

/**
 * PURE. The page each named destination sits on, read from a PDF a browser wrote: the page tree's order, and the
 * `/Dests` dictionary that maps each name to its page object. A file this cannot read answers null, never an empty map.
 */
export function destinationPages(pdf) {
  const text = Buffer.isBuffer(pdf) ? pdf.toString("latin1") : String(pdf);
  const objects = new Map();
  for (const m of text.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) objects.set(Number(m[1]), m[2]);
  const catalog = [...objects.values()].find((o) => /\/Type\s*\/Catalog/.test(o));
  if (!catalog) return null;
  const order = [];
  const walk = (n) => {
    const o = objects.get(n) ?? "";
    if (/\/Type\s*\/Pages/.test(o)) for (const k of (o.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/(\d+) 0 R/g)) walk(Number(k[1]));
    else if (/\/Type\s*\/Page\b/.test(o)) order.push(n);
  };
  const root = catalog.match(/\/Pages\s+(\d+) 0 R/);
  if (!root) return null;
  walk(Number(root[1]));
  const destsRef = catalog.match(/\/Dests\s+(\d+) 0 R/);
  const dests = destsRef ? objects.get(Number(destsRef[1])) : catalog.match(/\/Dests\s*(<<[\s\S]*?>>)/)?.[1];
  const pages = new Map();
  if (!dests) return { pages, count: order.length };
  for (const m of dests.matchAll(/\/([^\s/[\]<>()]+)\s*\[\s*(\d+) 0 R/g)) {
    const name = m[1].replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    const at = order.indexOf(Number(m[2]));
    if (at >= 0) pages.set(name, at + 1);
  }
  return { pages, count: order.length };
}

/** A4's height less the top and bottom margins, in CSS px, read from the PDF's own first page. */
export function pageHeightPx(pdf) {
  const box = (Buffer.isBuffer(pdf) ? pdf.toString("latin1") : String(pdf)).match(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/);
  return box ? (Number(box[2]) / 72 - 2 * MARGIN_IN) * 96 : null;
}

/**
 * PURE. What the measurements and the PDF say together: the rows not side by side, the splits, the stranded headings,
 * and a footer that ends on a later page than the report above it, which leaves a page holding only the footer.
 */
export function verdict(measured, located, pageHeight) {
  const at = (id) => located.pages.get(id);
  const missing = [];
  const splits = [];
  for (const b of measured.boxes) {
    const s = at(b.start), e = at(b.end);
    if (s === undefined || e === undefined) { missing.push(b.what); continue; }
    if (s !== e && b.height < pageHeight) splits.push(`${b.what} (${Math.round(b.height)} px high, a page holds ${Math.round(pageHeight)}) runs from page ${s} to ${e}`);
  }
  const stranded = [];
  for (const h of measured.heads) {
    const s = at(h.head), n = at(h.next);
    if (s === undefined || n === undefined) { missing.push(`heading "${h.what}"`); continue; }
    if (s !== n) stranded.push(`heading "${h.what}" ends page ${s}; what follows it starts page ${n}`);
  }
  const rows = measured.rows.filter((r) => !r.beside).map((r) => `the conflict chart and its key are not side by side (${r.why})`);
  let footerAlone = null;
  if (!measured.foot) missing.push("the footer");
  else {
    const b = at(measured.foot.before), e = at(measured.foot.end);
    if (b === undefined || e === undefined) missing.push("the footer");
    else if (e > b) footerAlone = `page ${e} holds only the footer; the report above it ends on page ${b}`;
  }
  return { rows, splits, stranded, footerAlone, missing, measuredBoxes: measured.boxes.length };
}

async function browser(chromeEnv, profile) {
  const chrome = spawn("google-chrome", [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank",
  ], { stdio: ["ignore", "pipe", "pipe"], env: chromeEnv });
  let stderr = "";
  const wsUrl = await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`chrome reported no devtools endpoint in 60s: ${stderr.slice(-400) || "(nothing)"}`)), 60000);
    chrome.stderr.setEncoding("utf8");
    chrome.stderr.on("data", (c) => { stderr += c; const m = stderr.match(/ws:\/\/[^\s]+/); if (m) { clearTimeout(t); res(m[0]); } });
    chrome.on("exit", (code) => { clearTimeout(t); rej(new Error(`chrome exited ${code} before it was ready`)); });
  });
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) events.push(m);
  });
  await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
  const send = (method, params = {}, sessionId) => new Promise((r) => {
    const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  // CLOSED MEANS EXITED. The profile is removed straight after, and a browser still writing into it makes that fail.
  const exited = new Promise((r) => { if (chrome.exitCode !== null) r(); else chrome.once("exit", r); });
  return { send, events, close: async () => { try { ws.close(); } catch { /* gone */ } chrome.kill(); await exited; } };
}

/** One report, printed once as the Export button prints it: its measurements under print media and the PDF's bytes. */
async function printReport(b, file, { breaksOff = false } = {}) {
  const { result: created } = await b.send("Target.createTarget", { url: "about:blank" });
  const { result: att } = await b.send("Target.attachToTarget", { targetId: created.targetId, flatten: true });
  const S = att.sessionId;
  const cmd = (m, p) => b.send(m, p, S);
  const ev = async (expression) => {
    const r = await cmd("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r?.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "a page script threw");
    return r?.result?.result?.value;
  };
  try {
    await cmd("Page.enable");
    await cmd("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    const before = b.events.length;
    await cmd("Page.navigate", { url: `file://${file}` });
    for (let i = 0; i < 200 && !b.events.slice(before).some((e) => e.sessionId === S && e.method === "Page.loadEventFired"); i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    if (!(await ev("!!document.querySelector('.wrap header.hero')"))) throw new Error(`${file} opened as something other than a report`);
    await ev("document.fonts.ready.then(function(){return 1})");
    if (breaksOff) {
      // The footer starts a page of its own here, so question 4 has a page that holds only the footer to find.
      await ev(`(function(){var s=document.createElement('style');s.textContent='@media print{*{break-inside:auto!important;break-after:auto!important;break-before:auto!important}.wrap>footer{break-before:page!important}}';document.head.appendChild(s);return 1})()`);
    }
    // THE EXPORT BUTTON'S OWN PATH. exportPDF() hides unticked cards and calls print; print is held so its preparation
    // can be measured, and the page's beforeprint handlers open what print opens. The real print below fires them again.
    const exported = await ev(`(function(){var p=window.print;window.print=function(){};var had=typeof exportPDF==='function';
      if(had)exportPDF();window.print=p;window.dispatchEvent(new Event('beforeprint'));return had;})()`);
    if (!exported) throw new Error("the report has no exportPDF, so its Export button has nothing to call");
    await cmd("Emulation.setEmulatedMedia", { media: "print" });
    await cmd("Emulation.setDeviceMetricsOverride", { width: PAGE_WIDTH_PX, height: 1000, deviceScaleFactor: 1, mobile: false });
    const measured = JSON.parse(await ev(`${PROBE}(${JSON.stringify(BOXES)})`));
    await cmd("Emulation.setEmulatedMedia", { media: "" });
    await cmd("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    const pdf = await cmd("Page.printToPDF", {
      preferCSSPageSize: true, marginTop: MARGIN_IN, marginBottom: MARGIN_IN, marginLeft: MARGIN_IN, marginRight: MARGIN_IN,
    });
    if (!pdf.result?.data) throw new Error(`the browser printed nothing (${JSON.stringify(pdf.error ?? {}).slice(0, 200)})`);
    return { measured, pdf: Buffer.from(pdf.result.data, "base64") };
  } finally {
    await b.send("Target.closeTarget", { targetId: created.targetId });
  }
}

// A CLEAN-UP THAT FAILS AFTER THE CHECK HAS ANSWERED DOES NOT CHANGE THE ANSWER. The browser's main process has exited by
// the time this runs (`close`), but the processes it started can still be writing into the profile for a moment, and
// the delete then meets a directory that is not empty (`ENOTEMPTY`) or busy (`EBUSY`). Each delete retries for about
// three seconds; a directory still there after that is named in one line and left to the exit sweep. The exit code
// stays the layout's.
export function removeLeftovers(dirs, { rm = rmSync, say = (line) => console.error(line) } = {}) {
  for (const dir of dirs) {
    try { rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch (e) { say(`report-print-layout-check: could not remove ${dir} (${e?.code ?? e?.message ?? e}); it is left behind.`); }
  }
}

export async function main() {
  const keep = process.argv.includes("--keep");
  const { root: work, env, profile, keep: keepRoot } = browserRun("report-print-layout-");
  const pool = buildFixturePool(mkdtempSync(join(tmpdir(), "print-layout-pool-")));
  let failures = 0;
  const fail = (m) => { failures += 1; console.error(`  ✕ ${m}`); };
  let b;
  try {
    const reports = readdirSync(pool).map((run) => [run, join(pool, run, "report.html")]).filter(([, f]) => existsSync(f));
    if (!reports.length) { console.error("report-print-layout-check: the fixture pool published no report — nothing was measured."); return 2; }
    b = await browser(env, profile);
    let rowsSeen = 0, boxesSeen = 0, controlSplits = 0, controlStranded = 0, controlFooters = 0;
    for (const [run, file] of reports) {
      const name = run.replace(/^tmpdemo\d+/, "").replace(/-venqori-.*$/, "");
      const real = await printReport(b, file);
      const located = destinationPages(real.pdf);
      const height = pageHeightPx(real.pdf);
      if (!located || !height) { fail(`${name}: the PDF could not be read for its pages and destinations`); continue; }
      if (keep) writeFileSync(join(work, `${name}.pdf`), real.pdf);
      const v = verdict(real.measured, located, height);
      // A DESTINATION THE PDF DOES NOT CARRY IS A COULD-NOT-LOOK FOR THAT BOX, never a box on one page.
      if (v.missing.length) fail(`${name}: ${v.missing.length} measured box(es) have no destination in the PDF (${v.missing.slice(0, 3).join(", ")})`);
      for (const r of v.rows) fail(`${name}: ${r}`);
      for (const s of v.splits) fail(`${name}: ${s}`);
      for (const s of v.stranded) fail(`${name}: ${s}`);
      if (v.footerAlone) fail(`${name}: ${v.footerAlone}`);
      rowsSeen += real.measured.rows.length;
      boxesSeen += v.measuredBoxes;
      console.log(`${name}: ${v.measuredBoxes} box(es) and ${real.measured.heads.length} heading(s) located; `
        + `${real.measured.rows.length} chart-and-key row(s)`);
      const control = await printReport(b, file, { breaksOff: true });
      const cl = destinationPages(control.pdf);
      const cv = cl ? verdict(control.measured, cl, pageHeightPx(control.pdf) ?? height) : null;
      if (cv) controlSplits += cv.splits.length;
      if (cv) controlStranded += cv.stranded.length;
      if (cv?.footerAlone) controlFooters += 1;
    }
    // THE FLOORS. A pool with no conflict landscape asks nothing of question 1, and a detector that sees no split with
    // the page-break rules switched off would also see none with them on.
    if (!rowsSeen) { console.error("report-print-layout-check: no report carried a conflict chart and key — nothing was measured for question 1."); return 2; }
    if (!boxesSeen) { console.error("report-print-layout-check: no panel was measured on any report."); return 2; }
    if (!controlSplits) {
      console.error("report-print-layout-check: with the page-break rules switched off, no report showed a single split. "
        + "The detector cannot see what it exists to catch, so its silence above proves nothing.");
      return 2;
    }
    if (!controlStranded) {
      console.error("report-print-layout-check: with the page-break rules switched off, no report left a heading alone at a page foot. "
        + "Question 3 cannot see what it exists to catch, so its silence above proves nothing.");
      return 2;
    }
    if (controlFooters < reports.length) {
      console.error(`report-print-layout-check: the footer was started on a page of its own in every report's second print, and `
        + `only ${controlFooters} of ${reports.length} showed a page holding only the footer. Question 4 cannot see what it exists to catch.`);
      return 2;
    }
    if (failures) { console.error(`\nreport-print-layout-check: ${failures} problem(s) in the exported PDFs.`); return 1; }
    console.log(`report-print-layout-check: ${boxesSeen} panel(s) and card part(s) across ${reports.length} report(s) each print on one page `
      + `where a page can hold them, ${rowsSeen} chart(s) sit beside their key, no heading ends a page, and no page holds only the footer. `
      + `Control: ${controlSplits} split(s) and ${controlStranded} heading(s) alone at a page foot seen with the page-break rules off, `
      + `and a footer alone seen in ${controlFooters} of ${reports.length} report(s).`);
    return 0;
  } catch (e) {
    console.error(`report-print-layout-check: could not measure — ${e.message}`);
    return 2;
  } finally {
    await b?.close();
    // Out of the exit sweep first, or --keep promises a directory that goes at exit anyway.
    if (keep) keepRoot();
    if (keep) console.log(`  kept: ${work} (and the fixture pool at ${pool})`);
    else removeLeftovers([pool, work]);
  }
}

if (isEntrypoint(import.meta.url)) process.exitCode = await main();

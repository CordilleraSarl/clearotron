// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// THE PRINT-LAYOUT CHECK'S CLEAN-UP NEVER CHANGES ITS ANSWER. The check printed its full pass line and then exited 1,
// because deleting the browser profile met a directory still being written (`ENOTEMPTY`) and the error escaped
// `main`. Each delete now retries, and a directory that still cannot be removed is named in one line and left behind,
// while the exit code stays the layout's: 0 for a pass, 1 for a layout failure.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { removeLeftovers } from "../../scripts/report-print-layout-check.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "report-print-layout-check.mjs");

test("a directory that cannot be removed is named in one line, and the next one is still removed", () => {
  const busy = mkdtempSync(join(tmpdir(), "print-busy-"));
  const free = mkdtempSync(join(tmpdir(), "print-free-"));
  try {
    const lines = [];
    const asked = [];
    const rm = (dir, opts) => {
      asked.push(opts);
      if (dir === busy) throw Object.assign(new Error(`ENOTEMPTY: directory not empty, rmdir '${dir}/Default'`), { code: "ENOTEMPTY" });
      rmSync(dir, opts);
    };
    assert.doesNotThrow(() => removeLeftovers([busy, free], { rm, say: (l) => lines.push(l) }));
    assert.equal(lines.length, 1, `expected one line, saw ${JSON.stringify(lines)}`);
    assert.ok(lines[0].includes(busy) && lines[0].includes("ENOTEMPTY") && /left behind/.test(lines[0]), lines[0]);
    assert.equal(existsSync(free), false, "the directory after the busy one was not removed");
    assert.ok(asked.every((o) => o.recursive && o.force && o.maxRetries > 0 && o.retryDelay > 0), `a delete ran without retries: ${JSON.stringify(asked)}`);
  } finally { rmSync(busy, { recursive: true, force: true }); rmSync(free, { recursive: true, force: true }); }
});

test("main's clean-up deletes only through removeLeftovers, so no delete error can replace the layout's exit code", () => {
  const src = readFileSync(SCRIPT, "utf8");
  const main = src.slice(src.indexOf("export async function main()"));
  const cleanup = main.slice(main.lastIndexOf("} finally {"));
  assert.match(cleanup, /removeLeftovers\(\[pool, work\]\)/, "main's finally does not hand the pool and the browser root to removeLeftovers");
  assert.doesNotMatch(cleanup, /\brmSync\(/, "main's finally deletes with rmSync directly, so a failed delete escapes main and the process exits 1");
  assert.match(main, /if \(failures\) \{.*return 1; \}/, "a layout failure no longer returns 1");
});

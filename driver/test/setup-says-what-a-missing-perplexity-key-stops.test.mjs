// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// SETUP SAYS WHAT A MISSING PERPLEXITY KEY STOPS, AND DOCTOR SAYS THE SAME. Every search is now refused without its web
// research, a Knockout's included (design, 2026-11-29). Setup's credential step still told the reader that without the
// key "a Knockout still runs and discloses the open-web half it skipped", directly under the web-research step's own
// line that no clearance can start without it (read on a fresh install of the release head, 2026-11-30). The step now
// says doctor's own shipped line for a missing key, and doctor reads that line from the same table entry.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RESEARCH_PROVIDERS } from "../driver.config.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LINE = "a search stops before it starts, and names the missing key";

test("the Perplexity key's consequence promises no search that runs without its web research", () => {
  const says = RESEARCH_PROVIDERS.perplexity.absentMeans;
  assert.equal(says, LINE);
  assert.doesNotMatch(says, /still runs|half it skipped|discloses/i, "setup tells the reader a search runs without its web research");
});

test("doctor names a missing Perplexity key in the same words setup uses", () => {
  const home = mkdtempSync(join(tmpdir(), "perplexity-line-"));
  try {
    const env = { HOME: home, PATH: process.env.PATH, CLEAROTRON_WEB_RESEARCH: "perplexity" };
    const r = spawnSync(process.execPath, [join(REPO, "bin", "clearotron.mjs"), "doctor"], { cwd: home, env, encoding: "utf8", timeout: 60_000 });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    assert.ok(out.includes(`PERPLEXITY_API_KEY is not set — ${LINE}`), `doctor did not say the line:\n${out.slice(0, 1500)}`);
  } finally {
    // On Windows a process doctor started can still hold its working directory for a moment after doctor exits, and
    // the delete then fails with EBUSY after the arm has passed. Retry for about three seconds; a temp home still
    // there after that is not this arm's result.
    try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a stray temp home is not a result */ }
  }
});

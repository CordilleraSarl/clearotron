// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// doctor-does-not-tick-an-index-that-was-never-built.test.mjs — the local US index setting holds the PATH of a
// database that `sync` builds. A path that names no file is an unfinished install: `doctor` says so with setup's own
// line, names it in the verdict, and keeps the exit status of an absence. A path that names a file is ticked exactly
// as before, and so is a built index in a folder this login cannot enter: it is there, and "build it" would be wrong.
//
// Driven through the real command with a scratch HOME, so the env file is the one doctor reads and no developer's own
// settings reach the child. No --probe-providers: nothing here goes over the network or spends anything, and the
// EUIPO values are invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { handRunEnv } from "./drive-env.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EUIPO = { EUIPO_CLIENT_ID: "an-invented-client-id", EUIPO_CLIENT_SECRET: "an-invented-client-secret" };
const PRESENT_TICK = "USPTO_LOCAL_DB present (.env) — presence only; add --probe-providers to prove it retrieves";

/** Run `doctor` with `dotenv` as the install's env file. `built` makes the index path name a file; `locked` puts
 *  it in a folder this login cannot enter. */
function doctor({ register, built, locked = false, extra = {} }) {
  const home = mkdtempSync(join(tmpdir(), "doctor-index-"));
  const folder = locked ? join(home, "locked") : home;
  try {
    if (locked) mkdirSync(folder);
    const db = join(folder, "us.db");
    if (built) writeFileSync(db, "");
    if (locked) chmodSync(folder, 0o000);
    mkdirSync(join(home, ".config", "clearotron"), { recursive: true });
    const file = { CLEAROTRON_DATABASE: register, USPTO_LOCAL_DB: db, ...extra };
    writeFileSync(join(home, ".config", "clearotron", ".env"), Object.entries(file).map(([k, v]) => `${k}=${v}\n`).join(""));
    const r = spawnSync(process.execPath, [join(ROOT, "bin", "clearotron.mjs"), "doctor"],
      { cwd: ROOT, encoding: "utf8", timeout: 120000,
        env: handRunEnv({ HOME: home, USERPROFILE: home, CLEAROTRON_DOCTOR_ASSUME_PINNED: "1" }, { PATH: "/usr/bin:/bin" }) });
    if (r.error || r.signal) throw new Error(`the child did not come back (signal=${r.signal} error=${r.error?.message}) — a could-not-look, not a verdict`);
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    const from = out.indexOf("Register provider");
    assert.ok(from >= 0, `doctor printed no register section at all:\n${out.slice(-2000)}`);
    const to = out.indexOf("Will a search run?", from);
    return { section: out.slice(from, to < 0 ? undefined : to), out, status: r.status, db };
  } finally {
    if (locked) chmodSync(folder, 0o700);
    rmSync(home, { recursive: true, force: true });
  }
}

const unbuiltLine = (db) => `${db} does not exist yet — build it with: `;

for (const [register, extra] of [["uspto-local", {}], ["free-tier", EUIPO]]) {
  test(`${register}: an index path that names no file is said with setup's line, not ticked`, () => {
    const r = doctor({ register, built: false, extra });
    assert.ok(r.section.includes(`! ${unbuiltLine(r.db)}`), `doctor did not say the index does not exist:\n${r.section}`);
    assert.match(r.section, /does not exist yet — build it with: .*clearotron sync\n/, `the line does not end in the command that builds it:\n${r.section}`);
    assert.ok(!r.section.includes(PRESENT_TICK), `doctor still ticked a path that names no file:\n${r.section}`);
    // Named in the verdict, so a reader of the last lines is told what a reader of every line was told.
    assert.ok(r.out.includes(`This install cannot do everything yet:`), `the verdict names no blocker:\n${r.out.slice(-1500)}`);
    assert.ok(r.out.includes(`    · ${unbuiltLine(r.db)}`), `the verdict does not name the unbuilt index:\n${r.out.slice(-1500)}`);
    assert.doesNotMatch(r.out, /Nothing wrong with what is configured/);
  });

  test(`${register}: an unbuilt index is an absence, so it adds no problem and leaves the exit status alone`, () => {
    const unbuilt = doctor({ register, built: false, extra });
    const built = doctor({ register, built: true, extra });
    assert.equal(unbuilt.status, built.status, `the exit status moved: unbuilt ${unbuilt.status}, built ${built.status}`);
    const count = (o) => o.match(/(\d+) problem\(s\)/)?.[1] ?? "0";
    assert.equal(count(unbuilt.out), count(built.out), "an unbuilt index was counted as a misconfiguration");
    assert.doesNotMatch(unbuilt.section, /✗/, `the unbuilt index was printed as a problem:\n${unbuilt.section}`);
  });

  // CONTROL: a healthy install is unchanged. The path names a file, so the tick is the one it always was, and
  // nothing names the path as missing.
  test(`${register}: CONTROL — an index path that names a file is ticked as before`, () => {
    const r = doctor({ register, built: true, extra });
    assert.ok(r.section.includes(`✓ ${PRESENT_TICK}`), `the healthy tick changed:\n${r.section}`);
    assert.ok(!r.out.includes("does not exist yet"), `a built index was reported missing:\n${r.section}`);
  });

  // A FOLDER THIS LOGIN CANNOT ENTER answers EACCES, not ENOENT. The index is there, so the tick stays, and nothing
  // tells the reader to build again an index that a sync already built.
  test(`${register}: a built index in a folder doctor cannot enter is ticked, not called unbuilt`,
    { skip: (process.getuid?.() === 0 && "root reads through any file mode")
      || (process.platform === "win32" && "Windows ignores a directory's mode bits — the fault injection is a no-op") }, () => {
    const r = doctor({ register, built: true, locked: true, extra });
    assert.ok(r.section.includes(`✓ ${PRESENT_TICK}`), `a built index behind a locked folder lost its tick:\n${r.section}`);
    assert.ok(!r.out.includes("does not exist yet"), `a built index behind a locked folder was reported missing:\n${r.section}`);
  });
}

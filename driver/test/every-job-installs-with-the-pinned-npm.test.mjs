// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the npm this repository installs with, read from package.json, the workflows and the docs
//
// EVERY JOB INSTALLS WITH THE PINNED NPM, AND THE CHECKOUT UPDATE ASKS FOR IT BEFORE ANYTHING MOVES.
//
// package.json names npm 12 in devEngines, and the npm Node.js 22 ships refuses every npm command in a clone that
// does. A CI job that set up Node and ran npm without installing the pin would fail on that refusal, or, where a step
// tolerates failure, pass over a step it never ran. So every setup-node step is followed by the install of the one pin,
// release.yml's NPM_VERSION, which devEngines' floor names too. The recipes a person follows carry the same step,
// and `clearotron update` on a checkout refuses before the pull when the machine's npm is below the floor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { npmFloorOf, meetsFloor } from "../../bin/update.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const PIN = (read(".github", "workflows", "release.yml").match(/^\s*NPM_VERSION:\s*'([^']+)'/m) ?? [])[1];

test("release.yml pins one npm, and package.json's devEngines floor is that pin", () => {
  assert.match(PIN ?? "", /^\d+\.\d+\.\d+$/, "release.yml declares no NPM_VERSION");
  const pm = JSON.parse(read("package.json")).devEngines?.packageManager;
  assert.deepEqual(pm, { name: "npm", version: `>=${PIN}`, onFail: "error" });
});

test("every job that sets up Node installs the pinned npm as its next step", () => {
  const missing = [];
  let seen = 0;
  for (const f of readdirSync(join(ROOT, ".github", "workflows")).filter((n) => n.endsWith(".yml"))) {
    const lines = read(".github", "workflows", f).split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)- uses: actions\/setup-node@/);
      if (!m) return;
      seen++;
      // the step's own `with:` block, then the next step
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].trim().startsWith("#") || lines[j].search(/\S/) > m[1].length)) {
        if (lines[j].trim().startsWith("- ") && lines[j].search(/\S/) === m[1].length) break;
        j++;
      }
      const next = lines.slice(j, j + 5).join(" ");   // its name, `run: |` and a `set` line may come first
      const ok = next.includes(`npm install -g npm@${PIN}`) || (next.includes('npm install -g "npm@${NPM_VERSION}"') && f === "release.yml");
      if (!ok) missing.push(`${f}:${i + 1}`);
    });
  }
  assert.ok(seen >= 15, `only ${seen} setup-node steps were found: the reader is not reading the workflows`);
  assert.deepEqual(missing, [], "these setup-node steps are not followed by the pinned npm's install");
});

test("the recipes a person follows install npm 12 before the first install", () => {
  const major = PIN.split(".")[0];
  for (const doc of ["README.md", "AGENTS.md", "CONTRIBUTING.md"]) {
    const text = read(doc);
    const npm12 = text.indexOf(`npm install --global npm@${major}`);
    const first = text.search(/^npm install(?!\s+--global)/m);
    assert.ok(npm12 >= 0, `${doc} does not tell a contributor to install npm ${major}`);
    assert.ok(npm12 < first, `${doc} installs the workspace before it installs npm ${major}`);
  }
});

test("the checkout update reads the floor and compares a version to it", () => {
  assert.deepEqual(npmFloorOf(read("package.json")), { spec: `>=${PIN}`, version: PIN.split(".").map(Number) });
  assert.equal(npmFloorOf(JSON.stringify({ name: "x" })), null, "a manifest without devEngines named a floor");
  assert.equal(npmFloorOf("not json"), null);
  assert.equal(npmFloorOf(JSON.stringify({ devEngines: { packageManager: { name: "pnpm", version: ">=9.0.0" } } })), null);
  const floor = [12, 0, 2];
  for (const [v, ok] of [["10.9.9", false], ["12.0.1", false], ["12.0.2", true], ["12.2.3", true], ["13.0.0", true], ["11.99.99", false], ["", false], [null, false]])
    assert.equal(meetsFloor(v, floor), ok, `npm ${v} against 12.0.2`);
});

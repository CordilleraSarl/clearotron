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
import { nonEmpty } from "../../shared/vacuous-pass.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const PIN = (read(".github", "workflows", "release.yml").match(/^\s*NPM_VERSION:\s*'([^']+)'/m) ?? [])[1];

test("release.yml pins one npm, and package.json's devEngines floor is that pin", () => {
  assert.match(PIN ?? "", /^\d+\.\d+\.\d+$/, "release.yml declares no NPM_VERSION");
  const pm = JSON.parse(read("package.json")).devEngines?.packageManager;
  assert.deepEqual(pm, { name: "npm", version: `>=${PIN}`, onFail: "error" });
});

// The jobs of one workflow, each as its name and its lines, read from the file's `jobs:` block.
function jobsOf(text) {
  const lines = text.split("\n");
  const j0 = lines.indexOf("jobs:");
  if (j0 < 0) return [];
  const starts = [];
  for (let i = j0 + 1; i < lines.length; i++) if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[i])) starts.push(i);
  return starts.map((a, k) => ({ name: lines[a].trim().slice(0, -1), start: a, lines: lines.slice(a, starts[k + 1] ?? lines.length) }));
}
const NPM_COMMAND = /(?:^|[\s|;&(`$])(?:npm\s+(?:ci|install|i|run|run-script|test|exec|pack|publish|view|ls|config|audit|version|dist-tag|deprecate|whoami|access|token|cache|prune|rebuild)\b|npx\s+\S)/;
const PIN_STEP = (f) => (l) => l.includes(`npm install -g npm@${PIN}`) || (f === "release.yml" && l.includes('npm install -g "npm@${NPM_VERSION}"'));

test("every job that sets up Node and runs npm installs the pinned npm as its next step", () => {
  const missing = [];
  let checked = 0;
  for (const f of nonEmpty(readdirSync(join(ROOT, ".github", "workflows")).filter((n) => n.endsWith(".yml")), "the workflows")) {
    for (const job of jobsOf(read(".github", "workflows", f))) {
      const code = job.lines.filter((l) => !l.trim().startsWith("#"));
      // An npm COMMAND, not the word: a step named "once npm serves a version" runs none.
      const usesNpm = code.some((l) => NPM_COMMAND.test(l) && !PIN_STEP(f)(l)) || code.some((l) => /cache:\s*npm/.test(l));
      job.lines.forEach((line, i) => {
        const m = line.match(/^(\s*)- uses: actions\/setup-node@/);
        if (!m || !usesNpm) return;
        checked++;
        let j = i + 1;   // past the step's own `with:` and `env:`, to the next step
        while (j < job.lines.length && !(job.lines[j].search(/\S/) === m[1].length && job.lines[j].trim().startsWith("- "))) j++;
        if (!job.lines.slice(j, j + 5).some(PIN_STEP(f))) missing.push(`${f}:${job.start + i + 1} (${job.name})`);
      });
    }
  }
  assert.ok(checked >= 12, `only ${checked} setup-node steps in jobs that run npm were found: the reader is not reading the workflows`);
  assert.deepEqual(missing, [], "these jobs run npm, and their setup-node step is not followed by the pinned npm's install");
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

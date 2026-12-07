// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// The release job rewrites the manifests of bundled packages that the root's overrides give a newer dependency than
// they declare, so the bundle a consumer installs has no invalid edge (scripts/release-bundle-declares-what-it-
// carries.mjs). These arms drive its three parts on a lockfile built here: which names the overrides assign, where
// node would load a dependency from, and which bundled edges are unsatisfied and whether an override explains them.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { overrideTargets, resolveFrom, unsatisfiedEdges } from "../../scripts/release-bundle-declares-what-it-carries.mjs";

const semver = createRequire(import.meta.url)("semver");
const satisfies = (version, spec) => semver.validRange(spec) !== null && semver.satisfies(version, spec, { includePrerelease: true });

test("the override targets are every name assigned a version, at any depth, with '.' naming its parent", () => {
  const targets = overrideTargets({
    buffers: "$buffers",
    uuid: "^11.1.1",
    "archiver-utils": { glob: "^14.0.6" },
    eslint: { minimatch: "11.0.10" },
    lodash: { ".": "4.17.21", "lodash.merge": "4.6.2" },
  });
  assert.deepEqual([...targets].sort(), ["buffers", "glob", "lodash", "lodash.merge", "minimatch", "uuid"]);
  assert.ok(!targets.has("archiver-utils"), "a parent that only scopes an override is not itself overridden");
});

test("a dependency resolves to the nearest copy, nested first, then each parent's node_modules up to the root", () => {
  const present = new Set(["node_modules/glob", "node_modules/zip-stream/node_modules/archiver-utils", "node_modules/zip-stream/node_modules/glob"]);
  const has = (loc) => present.has(loc);
  assert.equal(resolveFrom("node_modules/zip-stream/node_modules/archiver-utils", "glob", has), "node_modules/zip-stream/node_modules/glob");
  assert.equal(resolveFrom("node_modules/rimraf", "glob", has), "node_modules/glob");
  assert.equal(resolveFrom("node_modules/rimraf", "absent", has), null);
});

const LOCK = {
  packages: {
    "": { name: "app" },
    "node_modules/exceljs": { version: "4.4.0", inBundle: true },
    "node_modules/archiver-utils": { version: "2.1.0", inBundle: true },
    "node_modules/glob": { version: "14.0.8", inBundle: true },
    "node_modules/binary": { version: "0.3.0", inBundle: true },
    "node_modules/buffers": { link: true, resolved: "vendor/buffers" },
    "vendor/buffers": { version: "0.1.1" },
    "node_modules/left-pad": { version: "2.0.0", inBundle: true },
    "node_modules/eslint": { version: "9.0.0", dev: true },
  },
};
const MANIFESTS = {
  "node_modules/exceljs": { dependencies: { "archiver-utils": "^2.1.0", "left-pad": "^1.3.0" } },
  "node_modules/archiver-utils": { dependencies: { glob: "^7.1.4" } },
  "node_modules/glob": {},
  "node_modules/binary": { dependencies: { buffers: "~0.1.1" }, optionalDependencies: { fsevents: "^2.0.0" } },
  "node_modules/left-pad": {},
};
const manifestAt = (loc) => MANIFESTS[loc];

test("an unsatisfied bundled edge to an overridden package is explained; one to anything else is not", () => {
  const edges = unsatisfiedEdges({ lock: LOCK, manifestAt, targets: new Set(["glob"]), satisfies });
  assert.deepEqual(edges.map((e) => [e.from, e.dep, e.version, e.overridden]), [
    ["node_modules/exceljs", "left-pad", "2.0.0", false],
    ["node_modules/archiver-utils", "glob", "14.0.8", true],
  ]);
});

test("a linked package is read at its target, and an absent optional dependency is no edge", () => {
  const edges = unsatisfiedEdges({ lock: LOCK, manifestAt, targets: new Set(), satisfies });
  assert.ok(!edges.some((e) => e.dep === "buffers"), "the vendored buffers 0.1.1 satisfies ~0.1.1 through its link");
  assert.ok(!edges.some((e) => e.dep === "fsevents"), "an optional dependency that is not installed is not an unsatisfied edge");
});

test("a package outside the bundle is never read, so a development tool's edges stay its own", () => {
  const read = [];
  unsatisfiedEdges({ lock: LOCK, manifestAt: (loc) => { read.push(loc); return MANIFESTS[loc] ?? {}; }, targets: new Set(), satisfies });
  assert.ok(!read.includes("node_modules/eslint"));
  assert.ok(!read.includes("vendor/buffers"));
});

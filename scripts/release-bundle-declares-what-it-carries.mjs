// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// release-bundle-declares-what-it-carries.mjs — every package the release bundles declares the version it ships with.
//
//   node scripts/release-bundle-declares-what-it-carries.mjs [--check]
//
// WHY. The package bundles the workbook library, and the root `overrides` give some of the bundle's packages a newer
// dependency than they declare: glob 14 where archiver-utils and rimraf ask for glob 7, because every glob through
// 14.0.5 carries an advisory. Overrides are the root project's alone: a consumer installs the bundle as shipped, so
// each such edge arrives invalid ("invalid: ^7.1.4 from node_modules/archiver-utils"). npm 12 refuses to pack a
// bundle an exact override reaches for that reason (EBUNDLEOVERRIDE); 0.8.1-beta.0 got past it only because its
// override is written as a range, which that check does not compare.
//
// WHAT IT DOES. After `npm ci` and before the pack, for each package the lockfile marks `inBundle`, it reads each
// dependency the package's own manifest declares, finds the copy node would load, and asks whether that copy's
// version satisfies the declared range. Where it does not, and the dependency is a package the root overrides, the
// bundled manifest is rewritten to declare the exact version it ships with. Any other unsatisfied edge refuses: an
// override explains the ones it rewrites, and nothing explains another. The root manifest and the lockfile are not
// touched, so `npm ci` resolves exactly as before and the seal still finds the overrides it strips.
//
// `--check` rewrites nothing and exits 1 if any bundled edge is unsatisfied, overridden or not: the state after the
// rewrite, asserted.
//
// It runs in the release job's tree only, after the prune. The repository's own node_modules is never rewritten
// here, so `npm ls` on a working tree still reports the overrides' edges as invalid, which is the truth there.
//
// Exit 0: every bundled edge is satisfied (after any rewrite). Exit 1: an unsatisfied edge no override explains, or
// one remaining under --check. Exit 2: could not look (no lockfile, no installed tree, no semver).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every package name the root's `overrides` assigns a version to, at any depth ("." names its parent). */
export function overrideTargets(overrides, parent = null, out = new Set()) {
  for (const [key, value] of Object.entries(overrides ?? {})) {
    const name = key === "." ? parent : key;
    if (typeof value === "string") { if (name) out.add(name); }
    else if (value && typeof value === "object") overrideTargets(value, key, out);
  }
  return out;
}

/** The location node would load `dep` from, required by the package installed at `from` (a lockfile path). */
export function resolveFrom(from, dep, has) {
  let base = from;
  for (;;) {
    const candidate = base ? `${base}/node_modules/${dep}` : `node_modules/${dep}`;
    if (has(candidate)) return candidate;
    if (!base) return null;
    const i = base.lastIndexOf("/node_modules/");
    base = i === -1 ? "" : base.slice(0, i);
  }
}

/** The bundle's unsatisfied edges: { from, dep, spec, at, version, overridden }. */
export function unsatisfiedEdges({ lock, manifestAt, targets, satisfies }) {
  const packages = lock.packages ?? {};
  // A linked package (the vendored clean-room `buffers`, `file:vendor/buffers`) is installed as a link whose entry
  // names its target; the version is the target's.
  const has = (loc) => Object.hasOwn(packages, loc);
  const versionAt = (loc) => (packages[loc].link ? packages[packages[loc].resolved]?.version : packages[loc].version) ?? null;
  const edges = [];
  for (const [from, entry] of Object.entries(packages)) {
    if (!from || !entry.inBundle) continue;
    const manifest = manifestAt(from);
    const declared = { ...(manifest.optionalDependencies ?? {}), ...(manifest.dependencies ?? {}) };
    for (const [dep, spec] of Object.entries(declared)) {
      const at = resolveFrom(from, dep, has);
      if (!at) {
        if (Object.hasOwn(manifest.optionalDependencies ?? {}, dep)) continue;
        edges.push({ from, dep, spec, at: null, version: null, overridden: false });
        continue;
      }
      const version = versionAt(at);
      if (satisfies(version, spec)) continue;
      edges.push({ from, dep, spec, at, version, overridden: targets.has(dep) });
    }
  }
  return edges;
}

function main() {
  const check = process.argv.includes("--check");
  const lockPath = join(ROOT, "package-lock.json");
  if (!existsSync(lockPath) || !existsSync(join(ROOT, "node_modules"))) {
    console.error("release-bundle: COULD NOT LOOK — no package-lock.json or no installed node_modules; run npm ci first");
    process.exit(2);
  }
  let semver;
  try { semver = createRequire(join(ROOT, "package.json"))("semver"); }
  catch {
    console.error("release-bundle: COULD NOT LOOK — semver is not installed in this tree");
    process.exit(2);
  }
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const targets = overrideTargets(root.overrides);
  const manifestAt = (loc) => JSON.parse(readFileSync(join(ROOT, loc, "package.json"), "utf8"));
  const satisfies = (version, spec) => semver.validRange(spec) !== null
    && semver.satisfies(version, spec, { includePrerelease: true });
  const bundled = Object.entries(lock.packages ?? {}).filter(([loc, e]) => loc && e.inBundle).length;
  if (!bundled) {
    console.error("release-bundle: COULD NOT LOOK — the lockfile marks no package inBundle, so there is no bundle to read");
    process.exit(2);
  }

  const edges = unsatisfiedEdges({ lock, manifestAt, targets, satisfies });
  if (check) {
    for (const e of edges) console.error(`release-bundle: ${e.from} declares ${e.dep} ${e.spec} and ships ${e.version ?? "none"}`);
    console.log(`release-bundle: ${edges.length} unsatisfied edge(s) in a bundle of ${bundled} package(s)`);
    process.exit(edges.length ? 1 : 0);
  }
  const unexplained = edges.filter((e) => !e.overridden || !e.version);
  if (unexplained.length) {
    for (const e of unexplained) console.error(`release-bundle: REFUSED — ${e.from} declares ${e.dep} ${e.spec} and ships ${e.version ?? "none"}, and no override explains it`);
    process.exit(1);
  }
  const byFile = new Map();
  for (const e of edges) {
    const m = byFile.get(e.from) ?? manifestAt(e.from);
    for (const field of ["dependencies", "optionalDependencies"]) if (m[field]?.[e.dep] !== undefined) m[field][e.dep] = e.version;
    byFile.set(e.from, m);
    console.log(`release-bundle: ${e.from} now declares ${e.dep} ${e.version}, the version it ships (was ${e.spec})`);
  }
  for (const [loc, m] of byFile) writeFileSync(join(ROOT, loc, "package.json"), `${JSON.stringify(m, null, 2)}\n`);
  const after = unsatisfiedEdges({ lock, manifestAt, targets, satisfies });
  if (after.length) {
    for (const e of after) console.error(`release-bundle: still unsatisfied after the rewrite — ${e.from} declares ${e.dep} ${e.spec}`);
    process.exit(1);
  }
  console.log(`release-bundle: every edge in a bundle of ${bundled} package(s) is satisfied; ${edges.length} manifest edge(s) rewritten in ${byFile.size} file(s)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();

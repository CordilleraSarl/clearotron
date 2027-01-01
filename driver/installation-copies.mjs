// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// installation-copies.mjs — the installation's own copies of the manuals whose judging the one decision now holds, and
// only those, onto the decision's reading list.
//
// WHY. Every step reads its manuals whole, and the judging is the decision's: placement's manual and the shared reasoning
// manual are gone, and the writer's and the review's manuals no longer rate. An installation can replace any manual
// with its own copy (CLEAROTRON_INSTRUCTIONS_DIR). A copy of placement's, the writer's, the review's or the shared
// reasoning manual may hold that installation's own judging rules, and the decision reads it whole: the judging manual's
// opening says it applies what the copy adds, and governs where the copy restates what it replaces. That is how an
// installation's own placement or rating rules still reach the judgement.
//
// WHICH COPIES ARE THE INSTALLATION'S OWN. A copy the installation wrote, whole or as a substitution over the product's
// file, is; a copy a store rendered from a product release is not, even where it differs from this build, because the
// installation wrote nothing in it. The engine sees only the rendered tree, which carries no mark of which is which, so
// the one proof it has is the bytes: a copy that is, byte for byte, a version the product's main branch carried
// (installation-copies-earlier-manuals.json) is read as rendered, and the run log names it with that version. Every other
// copy that differs from this build is read as the installation's own, so a copy whose origin cannot be proved is never
// dropped. The limit: an owned copy identical to an earlier main version reads as rendered.
// The writer and the review read any installation copy of their own manual whole, as every step reads an overlay's copy.
// Only rendering the installation's manuals from the version it runs replaces an earlier release's text there.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./driver.config.mjs";
import { note, runLog } from "./log.mjs";

const DRIVER = dirname(fileURLToPath(import.meta.url));

/** The manuals an installation's copy of which the decision reads: two the product no longer ships, two it does. */
export const INSTALLATION_COPY_MANUALS = Object.freeze([
  "skills/placement-inquiry/SKILL.md",
  "skills/clearance-search/synthesis-rules.md",
  "skills/narrative-refutation/SKILL.md",
  "skills/clearance-search/firm-wide-reasoning.md",
]);

// Every version of these manuals the product's main branch carried, by the sha256 of its bytes: the commit that first did.
const EARLIER = (() => {
  try { return JSON.parse(readFileSync(join(DRIVER, "installation-copies-earlier-manuals.json"), "utf8")).manuals ?? {}; }
  catch { return {}; }   // no table proves nothing, and every differing copy is read as the installation's own
})();
/** The main commit that carried `bytes` as manual `ref`, byte for byte, or null. PURE. */
export const earlierReleaseOf = (ref, bytes) => EARLIER[ref]?.[createHash("sha256").update(bytes).digest("hex")] ?? null;
const shippedPath = (ref) => join(DRIVER, ref);
const bytesOr = (path) => { try { return readFileSync(path); } catch { return null; } };

/**
 * An installation's copies of the four manuals, as `resolve` finds them. `overrides`: the copies the decision reads whole,
 * as the installation's own: each that differs from this build's manual, or is a manual this build does not ship, and
 * is no version main carried; a copy that cannot be read is one too, so its absence is loud where it is inlined.
 * `generated`: each copy that is, byte for byte, a version main carried, with that commit; the decision does not read it.
 * A copy identical to this build's manual adds nothing and is neither. PURE but for reading.
 * @returns {{ overrides: string[], generated: { ref: string, commit: string }[] }}
 */
export function installationCopiesFor(resolve = (ref) => config.resolveSkillPath(ref)) {
  const overrides = [], generated = [];
  for (const ref of INSTALLATION_COPY_MANUALS) {
    let path = null;
    try { path = resolve(ref); } catch { path = null; }
    // No copy: the overlay holds none and the resolver answered with the base, or with a path that does not exist, as it
    // does for a manual this build no longer ships.
    if (!path || path === shippedPath(ref) || !existsSync(path)) continue;
    const bytes = bytesOr(path);
    const shipped = bytesOr(shippedPath(ref));
    if (bytes == null) { overrides.push(ref); continue; }   // a copy the overlay names and nobody can read stays loud
    if (shipped && bytes.equals(shipped)) continue;
    const commit = earlierReleaseOf(ref, bytes);
    if (commit) generated.push({ ref, commit });
    else overrides.push(ref);
  }
  return { overrides, generated };
}

/**
 * The installation copies for this run, computed with the engine's resolver into `ctx.installationCopies` before the
 * decision, and said in the run log: each copy the decision reads, and each it does not because it is an earlier
 * release's manual. Called before the decision, and again wherever the decision is taken again. IMPURE.
 */
export function prepareInstallationCopies(ctx) {
  const copies = installationCopiesFor();
  ctx.installationCopies = copies.overrides;
  const runDir = ctx?.paths?.runDir;
  if (runDir) runLog(runDir, { event: "installation-copies", read: copies.overrides, generated: copies.generated });
  for (const ref of copies.overrides) note(`installation copies: the installation's ${ref} differs from this build's manual and is no product release's; the decision reads it whole`);
  for (const g of copies.generated) note(`installation copies: the installation's ${g.ref} is this product's manual as at ${g.commit}, not a rule the installation wrote; the decision does not read it, and any step that reads it reads that version until the installation's manuals are rendered from this build`);
  return copies;
}

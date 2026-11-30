// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// unit-drop-ins.mjs — the drop-ins systemd applies to a user unit, read from disk.
//
// A unit's environment is its file AND its drop-ins. `systemctl --user edit <unit>` writes the operator's own lines
// to `<unit>.d/override.conf`, and `start --background` rewrites the unit file itself from its template, so a drop-in
// is the one place an operator's setting survives. A reader that took the unit file alone reported such a setting
// absent, and a writer that added a line to the units' settings file overrode it without a word, because systemd
// applies that file over every `Environment=` line, a drop-in's included (checked against a user systemd manager,
// 2026-11-30).
//
// IMPURE: it lists folders and reads files. unit-environment.mjs stays pure and takes what this returns.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Where systemd looks for a user unit's drop-ins on this machine: the user's own folder, then the machine's. */
export function dropInRoots(home) {
  return [join(home, ".config", "systemd", "user"), "/etc/systemd/user"];
}

/**
 * The `.conf` drop-ins systemd applies to a user unit, in the order it applies them: by file name, across the unit's own
 * folder, its name-prefix folders (`clearotron-.service.d`) and its type's (`service.d`), in each of `roots`. A name
 * found earlier, in the reader's own folder or the more specific one, takes the place of the same name further out.
 * Missing folders are skipped.
 */
export function unitDropIns(unit, roots) {
  const dot = unit.lastIndexOf(".");
  const stem = unit.slice(0, dot);
  const type = unit.slice(dot + 1);
  const dirs = [`${unit}.d`];
  for (let i = stem.indexOf("-"); i > 0; i = stem.indexOf("-", i + 1)) dirs.splice(1, 0, `${stem.slice(0, i + 1)}.${type}.d`);
  dirs.push(`${type}.d`);
  const byName = new Map();
  for (const root of roots) {
    for (const d of dirs) {
      let names;
      try { names = readdirSync(join(root, d)); } catch { continue; }
      for (const n of names) if (n.endsWith(".conf") && !byName.has(n)) byName.set(n, join(root, d, n));
    }
  }
  return [...byName.keys()].sort().map((n) => byName.get(n));
}

/**
 * Each drop-in of `unit` with its text, `{ path, text }`, in systemd's order; `text` is null when the file could not
 * be read, which a reader must count as a hole in what it knows, never as an empty file.
 */
export function readDropIns(unit, { home, roots = dropInRoots(home), read = (f) => readFileSync(f, "utf8") } = {}) {
  return unitDropIns(unit, roots).map((path) => {
    try { return { path, text: read(path) }; } catch { return { path, text: null }; }
  });
}

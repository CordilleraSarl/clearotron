// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// grants-file.mjs — one way to change the grants file: read it, change it, write it whole, under its lock.
//
// More than one process writes this file: the portal's People page and company create; the terminal's `clearotron
// start`, `grant`, `register`, `connect` and `disconnect`; and enrolment after a yes on the waiting list
// (access-enrolment.mjs), which runs in the operations door. Each change is a read-modify-write, so two at once would leave only the later one's. Every
// writer takes the same lock around its read and its write, and the write replaces the file by a rename, so a reader
// never sees half a file.
//
// The edits themselves are the pure functions in shared/grants-edit.mjs, which check the result's shape.
import { existsSync, readFileSync } from "node:fs";
import { envFrom } from "../shared/env-aliases.mjs";
import { assertGrantsShape } from "../shared/scope.mjs";
import { atomicWrite } from "./run-record.mjs";
import { withLockSync } from "./watch/store.mjs";

/** The access file this process uses: `CLEAROTRON_ACCESS_FILE`, or null when none is named. */
export const grantsFilePath = (env = process.env) => envFrom(env, "CLEAROTRON_ACCESS_FILE") || null;

/** The lock stayed taken by another writer; nothing was written. */
export class GrantsFileBusy extends Error {
  constructor() { super("the access file is being changed by another writer; nothing was written, try again"); this.name = "GrantsFileBusy"; }
}

/** The file another writer changed between this one's read and its write; nothing was written. */
export class GrantsFileChanged extends Error {
  constructor() { super("the access file was changed by someone else meanwhile; nothing was written, look again and retry"); this.name = "GrantsFileChanged"; }
}

/** The grants as the file holds them, checked; a file not there yet is an empty one. */
export function readGrantsFile(path) {
  if (!path) throw new Error("no access file is named (CLEAROTRON_ACCESS_FILE)");
  if (!existsSync(path)) return { tenants: {} };
  const g = JSON.parse(readFileSync(path, "utf8"));
  if (!g || typeof g.tenants !== "object" || Array.isArray(g.tenants)) throw new Error(`${path}: malformed — no tenants object`);
  assertGrantsShape(g, path);
  return g;
}

const locked = (path, fn) => {
  const out = withLockSync(path, fn, { waitMs: 5000 });
  if (out && out.busy === true && Object.keys(out).length === 1) throw new GrantsFileBusy();
  return out;
};

/**
 * Change the file under its lock: `edit` gets the grants as they are now and returns the new grants, or the same
 * object for no change. Returns `{ changed, grants }`. Whatever `edit` throws is thrown, with nothing written.
 */
export function editGrantsFile(edit, { path = grantsFilePath() } = {}) {
  return locked(path, () => {
    const current = readGrantsFile(path);
    const next = edit(current);
    if (!next || next === current) return { changed: false, grants: current };
    assertGrantsShape(next, "the grants file after this change");
    atomicWrite(path, `${JSON.stringify(next, null, 2)}\n`);
    return { changed: true, grants: next };
  });
}

/**
 * Write `next`, computed from `base`, only if the file still holds `base`: for a writer that read the file earlier in
 * a request and computed its change from that read. A file changed meanwhile throws GrantsFileChanged, with nothing
 * written, rather than losing the other change.
 */
export function writeGrantsOver(next, base, { path = grantsFilePath() } = {}) {
  return locked(path, () => {
    const current = readGrantsFile(path);
    if (base && JSON.stringify(current) !== JSON.stringify(base)) throw new GrantsFileChanged();
    assertGrantsShape(next, "the grants file after this change");
    atomicWrite(path, `${JSON.stringify(next, null, 2)}\n`);
    return { changed: true, grants: next };
  });
}

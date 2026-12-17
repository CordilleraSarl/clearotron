// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// register-keys.mjs — an organisation's own register key: kept encrypted, used only for that organisation's searches.
//
// WHERE IT LIVES. In this product's per-user directory (`~/.config/clearotron/register-keys/`), never in the grants
// file: that file is plain text an operator edits by hand, and its refusals quote what they found. Three files:
//
//   keys.json     one entry per organisation: the register, the sealed key, who set it and when. Mode 0600.
//   secret        the 32 random bytes the keys are sealed with, written on the first save. Mode 0600. A copy of
//                 keys.json without it opens nothing.
//   changes.jsonl one line per change: when, who, which organisation, which register, added, replaced or removed.
//                 Never the key.
//
// A key is sealed with AES-256-GCM, and the organisation and register are bound into the seal: an entry copied under
// another organisation, or edited to name another register, does not open.
//
// WHO READS A KEY, AND HOW. Nothing hands a key along. A run records whose credential serves it
// (engine/run-choices.mjs `key`), and each reader opens the key itself, at the moment it calls the register, from
// that record: the driver's own register calls (`registerEnvForRecord`, through run-choices.mjs `runRegisterAdapter`),
// and the register's tool server, which reads the run's record before it starts (engine/mcp/register-server.mjs). So
// the key is never in the AI program's environment, on its command line, in a tool server's configuration or in the
// run's folder. A key removed or replaced while a run is in flight is simply not there at the next call: the run
// meets a register that refuses, and discloses it.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { REGISTERS } from "../providers/registers.mjs";
import { CRED_ENV_FORWARD } from "./engine/mcp/codex-config.mjs";
import { OWN_KEY_REGISTERS } from "../shared/organisation-register.mjs";

const KEYS_FILE = "keys.json";
const SECRET_FILE = "secret";
const CHANGES_FILE = "changes.jsonl";
const SEAL_VERSION = "v1";

/** Where the key store lives for this account. */
export function registerKeysDir({ home = homedir() } = {}) {
  return join(home, ".config", "clearotron", "register-keys");
}

const adapterOf = (id) => REGISTERS.find((r) => r.id === id)?.adapter ?? null;

/** The setting a register's key is read from by its server and its adapter (`SIGNA_API_KEY` for Signa). */
export function keySettingOf(register) {
  const name = adapterOf(register)?.credEnv;
  if (!OWN_KEY_REGISTERS.includes(register) || !name) throw new Error(`register-keys: "${register}" takes no key of an organisation's own`);
  return name;
}

/**
 * Every setting through which a paid register's account can be reached: each paid register's own credential names,
 * and every name the tool servers are handed that carries that register's prefix (`CLARIVATE_CLIENT_ID` and the
 * like). Addresses and fixtures are settings, not credentials, and stay. Built from the tables, so a credential a
 * provider adds is covered by construction.
 */
export function paidRegisterCredentials() {
  const settings = new Set(["CLARIVATE_API_BASE", "SIGNA_BASE_URL", "SIGNA_FIXTURES_DIR"]);
  const out = new Set();
  for (const id of OWN_KEY_REGISTERS) {
    const a = adapterOf(id);
    for (const n of [a?.credEnv, ...(Array.isArray(a?.credEnvAlso) ? a.credEnvAlso : [])]) if (n) out.add(n);
    const prefix = `${id.toUpperCase()}_`;
    for (const n of CRED_ENV_FORWARD) if (n.startsWith(prefix) && !settings.has(n)) out.add(n);
  }
  return [...out].sort();
}

/** Every register credential, free and paid: what a server on an organisation's own key starts without. */
export function allRegisterCredentials() {
  const out = new Set(paidRegisterCredentials());
  for (const r of REGISTERS) for (const n of [r.adapter?.credEnv, ...(Array.isArray(r.adapter?.credEnvAlso) ? r.adapter.credEnvAlso : [])]) if (n) out.add(n);
  for (const n of ["EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"]) out.add(n);
  return [...out].sort();
}

// ── reading the store ─────────────────────────────────────────────────────────────────────────────

/**
 * The store as it stands: `{ organisations: { <org>: { register, sealed, setBy, setAt } } }`. A store never written
 * is empty, and that absence is the one read as "no keys": every save creates it. A store that exists and cannot be
 * read throws, naming the file: deciding an organisation holds no key because its entry could not be read would send
 * it to another register without anyone choosing that.
 */
function readStore(dir) {
  const p = join(dir, KEYS_FILE);
  let text;
  try { text = readFileSync(p, "utf8"); }
  catch (e) {
    if (e?.code === "ENOENT") return { schema: 1, organisations: {} };
    throw new Error(`register keys: ${p} cannot be read (${e?.code ?? e?.message}), so no organisation's register can be decided`);
  }
  let o;
  try { o = JSON.parse(text); } catch { throw new Error(`register keys: ${p} does not parse, so no organisation's register can be decided`); }
  if (!o || typeof o.organisations !== "object" || Array.isArray(o.organisations))
    throw new Error(`register keys: ${p} holds no "organisations" object, so no organisation's register can be decided`);
  return o;
}

/** What an organisation holds, without opening the key: `{ register, setBy, setAt }`, or null. */
export function ownKeyOf(organisation, { dir = registerKeysDir() } = {}) {
  if (!organisation) return null;
  const e = readStore(dir).organisations[organisation];
  if (!e || !OWN_KEY_REGISTERS.includes(e.register)) return null;
  return { register: e.register, setBy: e.setBy ?? null, setAt: e.setAt ?? null };
}

/** Every organisation holding a key of its own, by organisation and register: never a key. */
export function organisationsWithOwnKey({ dir = registerKeysDir() } = {}) {
  const orgs = readStore(dir).organisations;
  return Object.entries(orgs)
    .filter(([, e]) => OWN_KEY_REGISTERS.includes(e?.register))
    .map(([organisation, e]) => ({ organisation, register: e.register, setAt: e.setAt ?? null }))
    .sort((a, b) => a.organisation.localeCompare(b.organisation));
}

/** The change log, oldest first: `{ at, by, organisation, register, action }` per line. */
export function keyChanges({ dir = registerKeysDir() } = {}) {
  const p = join(dir, CHANGES_FILE);
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

// ── sealing ───────────────────────────────────────────────────────────────────────────────────────

const aad = (organisation, register) => Buffer.from(`clearotron-register-key:${SEAL_VERSION}:${organisation}:${register}`, "utf8");

function readSecret(dir, { create = false } = {}) {
  const p = join(dir, SECRET_FILE);
  if (existsSync(p)) {
    const b = Buffer.from(readFileSync(p, "utf8").trim(), "base64url");
    if (b.length !== 32) throw new Error(`register keys: ${p} is not a 32-byte secret`);
    return b;
  }
  if (!create) return null;
  const b = randomBytes(32);
  writeFileSync(p, `${b.toString("base64url")}\n`, { mode: 0o600, flag: "wx" });
  return b;
}

function seal(secret, organisation, register, key) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secret, iv);
  c.setAAD(aad(organisation, register));
  const data = Buffer.concat([c.update(String(key), "utf8"), c.final()]);
  return [SEAL_VERSION, iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

function open(secret, organisation, register, sealed) {
  const [v, iv, tag, data] = String(sealed ?? "").split(".");
  if (v !== SEAL_VERSION || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", secret, Buffer.from(iv, "base64url"));
    d.setAAD(aad(organisation, register));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}

/**
 * The organisation's key for `register`, opened, or null: none held, one held for another register, or one that does
 * not open. Read at the moment a register is called, so a key removed or replaced since is never used.
 */
export function openOwnKey(organisation, register, { dir = registerKeysDir() } = {}) {
  if (!organisation || !OWN_KEY_REGISTERS.includes(register)) return null;
  const e = readStore(dir).organisations[organisation];
  if (!e || e.register !== register) return null;
  const secret = readSecret(dir);
  return secret ? open(secret, organisation, register, e.sealed) : null;
}

// ── changing the store ────────────────────────────────────────────────────────────────────────────

function writeStore(dir, store) {
  const p = join(dir, KEYS_FILE);
  writeFileSync(`${p}.tmp`, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${p}.tmp`, p);
  try { chmodSync(p, 0o600); } catch { /* the mode was set at the write */ }
}

function logChange(dir, row) {
  appendFileSync(join(dir, CHANGES_FILE), `${JSON.stringify(row)}\n`, { mode: 0o600 });
}

const cleanKey = (k) => String(k ?? "").trim();

/**
 * Store an organisation's key for `register`, replacing any key it held. The caller has checked the key with the
 * register first (register-key-check.mjs); this only stores it. `by` is who did it, and is recorded with the time
 * and the register, never the key. Returns `{ action: "added" | "replaced", register }`.
 */
export function saveOwnKey({ organisation, register, key, by, now = new Date() }, { dir = registerKeysDir() } = {}) {
  if (!organisation) throw new Error("register keys: a key belongs to an organisation, and none was named");
  keySettingOf(register);
  const k = cleanKey(key);
  if (!k) throw new Error("register keys: the key is empty");
  if (/[\r\n]/.test(k)) throw new Error("register keys: a key is one line");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = readStore(dir);
  const secret = readSecret(dir, { create: true });
  const held = store.organisations[organisation];
  const at = now.toISOString();
  store.organisations[organisation] = { register, sealed: seal(secret, organisation, register, k), setBy: by ?? null, setAt: at };
  writeStore(dir, store);
  const action = held ? "replaced" : "added";
  logChange(dir, { at, by: by ?? null, organisation, register, action, ...(held && held.register !== register ? { was: held.register } : {}) });
  return { action, register };
}

/** Remove an organisation's key. Returns `{ action: "removed", register }`, or `{ action: "none" }` when it held none. */
export function removeOwnKey({ organisation, by, now = new Date() }, { dir = registerKeysDir() } = {}) {
  const store = readStore(dir);
  const held = store.organisations[organisation];
  if (!held) return { action: "none" };
  delete store.organisations[organisation];
  writeStore(dir, store);
  const at = now.toISOString();
  logChange(dir, { at, by: by ?? null, organisation, register: held.register, action: "removed" });
  return { action: "removed", register: held.register };
}

// ── the environment a register is called with ─────────────────────────────────────────────────────

/**
 * The settings a run's register is called with, from the run's record (engine/run-choices.mjs):
 *
 *   key "organisation"  every register credential taken out, then the organisation's own key, opened now, under its
 *                       register's setting. No key to open leaves the setting out, and the register refuses.
 *   key "free"          every paid register's credential taken out; the free registers' own access stays.
 *   anything else       `env` itself: the installation's register, as before.
 *
 * A COPY, never a change to `env`: concurrent runs share the process environment. `opened` says whether an
 * organisation's key was found, for the run's own log; the key itself is only ever in the returned settings.
 */
export function registerEnvForRecord(rec, { env = process.env, dir = registerKeysDir() } = {}) {
  if (rec?.key === "organisation") {
    const out = { ...env };
    for (const n of allRegisterCredentials()) delete out[n];
    let key = null;
    try { key = openOwnKey(rec.organisation, rec.register, { dir }); } catch { key = null; }
    if (key) out[keySettingOf(rec.register)] = key;
    return { env: out, opened: Boolean(key) };
  }
  if (rec?.key === "free") {
    const out = { ...env };
    for (const n of paidRegisterCredentials()) delete out[n];
    return { env: out, opened: false };
  }
  return { env, opened: false };
}

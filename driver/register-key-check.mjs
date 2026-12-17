// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// register-key-check.mjs — asking a register whether it accepts a key, before the key is kept.
//
// One call per register, chosen because the register charges nothing for it, so a key is checked without spending
// anything on the account it opens. A register with no such call has no entry here, and a key for it cannot be checked,
// so it is not kept: an unchecked key would first be tried by a paid search, and fail there.
//
//   signa  the office list (`GET /v1/offices`), the same call bin/signa-sync.mjs makes.
//
// The answer is `{ ok: true }`, `{ ok: false, refused: true }` when the register said no, or `{ ok: false, refused:
// false }` when it could not be asked (no check exists, or the request failed). The key is sent to its register and
// nowhere else, and is never in the answer or in an error.

const SIGNA_DEFAULT_BASE = "https://api.signa.so";
const TIMEOUT_MS = 15_000;

/** The registers whose keys can be checked here. */
export const CHECKABLE_REGISTERS = Object.freeze(["signa"]);

export async function checkRegisterKey(register, key, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const k = String(key ?? "").trim();
  if (!k) return { ok: false, refused: true };
  if (register === "signa") {
    const base = String(env.SIGNA_BASE_URL ?? "").trim() || SIGNA_DEFAULT_BASE;
    let url;
    try { url = new URL("/v1/offices", base); } catch { return { ok: false, refused: false }; }
    url.searchParams.set("limit", "1");
    let res;
    try { res = await fetchImpl(url, { headers: { Authorization: `Bearer ${k}`, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) }); }
    catch { return { ok: false, refused: false }; }
    if (res.status === 401 || res.status === 403) return { ok: false, refused: true };
    if (!res.ok) return { ok: false, refused: false };
    return { ok: true };
  }
  return { ok: false, refused: false, unchecked: true };
}

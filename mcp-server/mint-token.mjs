// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// mint-token.mjs — the ONE issuance path for scoped inner tokens (INSTALL.md §8).
//
//   node mcp-server/mint-token.mjs --scope ops  --sub connector-intake --ttl-days 30 --verbs start_run,feed_context
//   node mcp-server/mint-token.mjs --scope ops  --sub example-receiver --verbs claim_delivery,mark_sent --accounts acme \
//                                  --watch-for lawyer@acme.example --organisation acme-org
//   node mcp-server/mint-token.mjs --scope user --run <runId> [--sub client-acme] [--ttl-days 30]
//   node mcp-server/mint-token.mjs --scope account --sub lawyer@acme.example [--accounts acme] [--ttl-days 90]
//
// Prints the token ONCE to stdout (nothing is stored — possession is the credential); a summary of
// what was minted goes to stderr, INCLUDING the token's `jti` — record it: writing that jti into the
// denylist file (TRADEMARK_MCP_TOKEN_DENYLIST, one per line) revokes the token immediately (item 4).
// Requires TRADEMARK_MCP_TOKEN_SECRET in the env (fail-closed). Secret rotation is a two-secret
// window via TRADEMARK_MCP_TOKEN_SECRET_PREVIOUS (item 5). Conventions: ops tokens for automation
// principals should be SHORT-lived (days) and VERB-SCOPED to the least privilege they need — an
// intake connector never needs stop_run.

import { fileURLToPath } from "node:url";
import { mintToken, verifyToken } from "../shared/scope.mjs";
import { homedir } from "node:os";
import { defaultDenylistPath } from "../shared/client-door.mjs";   // — one owner for the path
import { isEntrypoint } from "../shared/is-entrypoint.mjs";   // — one entry-point test, all spellings

function fail(msg, code = 1) { process.stderr.write(`mint-token: ${msg}\n`); process.exit(code); }

const USAGE = `usage: node mint-token.mjs --scope ops|user|account [options]
  --scope ops        an automation/operator principal (write verbs allowed)
    --sub <name>       REQUIRED for ops: the principal name (rides into the audit log)
    --verbs a,b        REQUIRED for ops: the write tools this token may call
    --accounts a,b     GRANTS cap: the account keys (profileKeys) this token may see/start (omit = all)
    --watch-for <email> --organisation <key>
                       a Watch delivery key for one person: it carries only that person's Watch notices and tests,
                       in that organisation, while the guest list gives them the company. Needs --accounts, which
                       still governs everything that is not a Watch notice. Both or neither.
    --ttl-days <n>     default 30
  --scope user       a run-bound report-link token (read-only client layer)
    --run <runId>      REQUIRED: the one run the token may read
    --sub <name>       optional principal label
    --ttl-days <n>     default 30
  --scope account    an API KEY for a client agent that cannot do the browser sign-in
    --sub <email>      REQUIRED: the identity, as it appears in the grants file — the key's accounts
                       are read from that file on every request, so removing the row revokes the reach
    --accounts a,b     optional CAP (an intersection on top of the grant; never widens it)
    --ttl-days <n>     default 90
`;

/**
 * Mint one token and compose the operator-facing summary — F44.
 *
 * EXTRACTED SO THERE STAYS EXACTLY ONE ISSUANCE PATH. `clearotron key issue` is a first-class verb now,
 * because the only way to issue a key for another person was this script run by hand, and this script
 * does not load the product's configuration: it refused a CONFIGURED install by name and made the
 * operator lift a signing secret out of an env file onto their command line, and into their shell
 * history. That is fixed at the verb, which loads configuration like every other verb — and the verb
 * calls THIS, rather than minting a second time in its own words. Two functions deciding what a valid
 * token is would be two answers, and the one that is wrong would be the one nobody read.
 *
 * PURE of process state apart from the secret the signer reads: it takes options and returns text.
 * Refusals are thrown, so the caller decides how to say them — a CLI verb and a script have different
 * voices and the same rules.
 */
/** The denylist path this install's door actually reads, resolved rather than described.
 *
 * — the note used to name the VARIABLE. An operator who has never set it reads
 *  that as "some file I am supposed to know about"; what they need is the path. */
function denylistFile() {
  const set = String(process.env.TRADEMARK_MCP_TOKEN_DENYLIST ?? "").trim();
  return set || defaultDenylistPath(homedir());
}

export function mintFromOptions({ scope, sub = null, runId = null, ttlDays, verbs = null, accounts = null, watchFor = null } = {}) {
  if (!process.env.TRADEMARK_MCP_TOKEN_SECRET)
    throw new Error("TRADEMARK_MCP_TOKEN_SECRET is unset — refusing (fail-closed)");
  if (scope !== "ops" && scope !== "user" && scope !== "account")
    throw new Error(`--scope must be ops|user|account (got "${scope ?? ""}")`);
  // ── PER-SCOPE REQUIREMENTS, AND THE REASON THEY LIVE HERE NOW ───────────────────────────────────
  //
  // These three were inside the script's entry block, and the extraction that made this function the
  // one issuance path DROPPED THEM — an ops token could be minted with no principal, so the audit log
  // could not say who was acting. Caught by mcp-server/test/ops-token.test.mjs on the first honest run.
  // They belong here rather than at either caller for exactly the reason the extraction existed: a rule
  // enforced by one of two callers is a rule the other one does not have.
  if (scope === "ops" && !sub) throw new Error("--sub is required for an ops token — the audit log must name the principal");
  // AN OPS TOKEN NAMES ITS VERBS. One that named none held every write verb, and over the network that
  // included starting a what-if; it is the most valuable credential the product issues, so it is no longer
  // issued. Tokens already out keep working: the door records their use (the audit line's `namesVerbs`) so
  // they can be found, re-issued with verbs and then refused, in that order.
  if (scope === "ops" && !(Array.isArray(verbs) && verbs.length))
    throw new Error("--verbs is required for an ops token — name the write tools it may call, for example --verbs start_run,stop_run");
  if (scope === "user" && !runId) throw new Error("--run is required for a user token (it is bound to exactly one run)");
  if (scope === "account" && !sub) throw new Error("--sub is required for an account key — it names the grants-file identity the key reads its accounts from");
  if (!Number.isFinite(ttlDays) || ttlDays <= 0) throw new Error("--ttl-days must be a positive number");
  // A WATCH DELIVERY KEY FOR ONE PERSON IS ISSUED ONLY ON PURPOSE, AND WIDENS NOTHING. Without these two options a key is
  // exactly what it was. With them, an ops key keeps its own verbs and company list for everything else, and carries
  // Watch notices for that person alone (shared/scope.mjs `watchFor`); the signer refuses a malformed address or key.
  if (watchFor != null) {
    if (scope !== "ops") throw new Error("--watch-for is only for an ops key — a personal key already follows its person's access");
    if (!(Array.isArray(accounts) && accounts.length))
      throw new Error("--watch-for needs --accounts: the key's own company list for everything that is not a Watch notice");
    if (!watchFor.person || !watchFor.organisation) throw new Error("--watch-for and --organisation go together: one person in one organisation");
  }

  const token = mintToken({ scope, runId, sub, verbs, accounts, watchFor, ttlSec: ttlDays * 24 * 3600 });
  const t = verifyToken(token);   // self-check + canonical echo of what was actually minted
  // The echo is scope-aware because the same empty field means opposite things per scope: no verbs on an
  // OPS token is FULL write authority, while the other scopes do not take verbs at all — and no accounts
  // on an ACCOUNT key means "whatever the grants file says", not "every account". An operator reading
  // "verbs=(full ops)" off a client's API key would reasonably think they had just handed over the estate.
  const verbsEcho = t.verbs ? t.verbs.join(",")
    : scope === "ops" ? "(full ops)"
      : scope === "account" ? "(n/a — the fixed account tool set)"
        : "(n/a — read-only, one run)";
  const acctEcho = t.accounts ? t.accounts.join(",") : scope === "account" ? "(whatever the grants file grants this identity)" : "(all)";
  // THE LEVERS, IN THE ORDER THAT WORKS (found in review).
  //
  // The denylist was named FIRST and named without a path — "the TRADEMARK_MCP_TOKEN_DENYLIST file",
  // a variable an operator never set and a file that, on a default install, did not exist. Since
  // `isRevoked` then treated an unreadable list as "not revoked", following that instruction produced a
  // revocation that changed nothing, with the key still answering 200 and nothing logged.
  //
  // `grant remove` is first now because it is the lever that works on any install, takes effect on the
  // next request with no restart, and is a command rather than a hand-edit. The denylist is still named
  // — it revokes the TOKEN rather than the identity's reach, which is the right tool when a key leaks —
  // but with its path resolved so the reader is told where the file actually is.
  const notes = [
    `minted: scope=${t.scope} sub=${t.sub ?? "-"} run=${t.runId ?? "-"} verbs=${verbsEcho} accounts=${acctEcho} expires=${new Date(t.exp * 1000).toISOString()} jti=${t.jti}`,
  ];
  if (t.watchFor)
    notes.push(`watch-for: ${t.watchFor.person} in organisation ${t.watchFor.organisation} — Watch notices and tests for this person alone, `
      + `while the guest list gives them the company; everything else stays on accounts=${acctEcho}`);
  if (scope === "account" && t.sub)
    notes.push(`revoke (first lever, takes effect on the next request, no restart): clearotron grant remove ${t.sub}`);
  notes.push(`revoke this TOKEN specifically: add "${t.jti}" as a line in ${denylistFile()}`);
  if (scope === "account")
    notes.push(`the grants row IS the reach — an account key reads its accounts from the grants file on every request`);
  return { token, claims: t, notes };
}

if (isEntrypoint(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) { process.stdout.write(USAGE); process.exit(0); }
  const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const scope = flag("--scope");
  const sub = flag("--sub") ?? null;
  const runId = flag("--run") ?? null;
  const ttlDays = Number(flag("--ttl-days") ?? (scope === "account" ? 90 : 30));
  const verbs = flag("--verbs") ? flag("--verbs").split(",").map((s) => s.trim()).filter(Boolean) : null;
  const accounts = flag("--accounts") ? flag("--accounts").split(",").map((s) => s.trim()).filter(Boolean) : null;
  const person = flag("--watch-for"), organisation = flag("--organisation");
  const watchFor = person == null && organisation == null ? null : { person: person ?? "", organisation: organisation ?? "" };

  // ONE ISSUANCE PATH: this script and `clearotron key issue` both call the function above. Its refusals
  // are thrown so each caller says them in its own voice; here that voice is `fail`.
  let minted;
  try { minted = mintFromOptions({ scope, sub, runId, ttlDays, verbs, accounts, watchFor }); }
  catch (e) { if (/--scope must be/.test(e.message)) process.stderr.write(USAGE); fail(e.message); }
  for (const line of minted.notes) process.stderr.write(line + "\n");
  const token = minted.token;
  process.stdout.write(token + "\n");
}

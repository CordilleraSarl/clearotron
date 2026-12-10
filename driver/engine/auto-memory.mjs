// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// auto-memory.mjs — EACH ENGINE'S AUTOMATIC MEMORY IS OFF FOR EVERY SESSION THE PRODUCT STARTS, and each turn records how.
//
// A model session can leave notes for itself that a later session loads when it starts. Every stage of a run starts
// in the same folder, so on Claude Code they share one project memory, and a note an earlier stage chose to write
// reached the later stages as instructions, outside their messages and their sandbox manifests (observed in testing,
// 2026-12-09: one session's note was loaded by every later session of its run). A stage's input is what its contract
// hands it, so automatic memory is off, on both engines, and each turn's gauge says what was sent.
//
// ── CLAUDE CODE, as the vendor documents it ──────────────────────────────────────────────────────────────────────
//   https://code.claude.com/docs/en/memory: "Auto memory is on by default in local sessions." "To disable auto memory
//     via environment variable, set `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`." The folder is
//     `~/.claude/projects/<project>/memory/`, its `<project>` "derived from the git repository".
//   https://code.claude.com/docs/en/settings-reference#automemoryenabled: `autoMemoryEnabled` — "When `false`, Claude
//     doesn't read from or write to the auto memory directory." "`CLAUDE_CODE_DISABLE_AUTO_MEMORY` takes precedence over
//     this key for one session, in either direction".
//   https://code.claude.com/docs/en/env-vars: `CLAUDE_CODE_DISABLE_AUTO_MEMORY` — "Set to `1` to disable auto memory.
//     Set to `0` to force auto memory on even when `autoMemoryEnabled: false` would otherwise disable it. When disabled,
//     Claude does not create or load auto memory files".
//   https://code.claude.com/docs/en/settings: "`--settings`: pass a key as JSON, inline or as a path to a file. Claude
//     Code applies it above your user, project, and local files and below managed settings."
// BOTH ARE SENT. The variable, set to 1 in the program's environment, is the switch that holds: it outranks the key in
// either direction, and a managed settings file outranks the `--settings` value, so neither an operator's `=0` (the
// engine's environment lets the vendor's `CLAUDE_*` names through, engine-env.mjs) nor a managed file can turn memory
// back on. The key, in the turn's one `--settings` value (anthropic-agent.mjs, `stageSettings`), holds it off over
// the user, project and local files as well.
//
// ── CODEX, as the vendor documents it ────────────────────────────────────────────────────────────────────────────
//   https://learn.chatgpt.com/codex/customization/memories: "Local Codex memories are off by default." "Codex stores
//     memories under your Codex home directory."
//   https://learn.chatgpt.com/docs/config-file/config-reference: `features.memories` — "Enable Memories (off by
//     default)."
// Written off in every turn's config.toml all the same (mcp/codex-config.mjs, `featuresToml`), so a later default
// cannot turn it on. And every stage runs in a Codex home of its own, removed after the stage (openai-agent.mjs,
// `makeStageHome`, `releaseCodexHome`), so nothing a session leaves in its home reaches another stage.

/** The vendor's variable for Claude Code's automatic memory. */
export const CLAUDE_AUTO_MEMORY_VAR = "CLAUDE_CODE_DISABLE_AUTO_MEMORY";
/** The vendor's settings key for it. */
export const CLAUDE_AUTO_MEMORY_KEY = "autoMemoryEnabled";
/** The Codex feature that holds its memories. */
export const CODEX_MEMORIES_FEATURE = "memories";

/**
 * Claude Code's automatic memory for one session, from what the program was handed, by the vendor's rule: the
 * variable decides where it is `1` (off) or `0` (on); else the settings key, off where it is `false`; else on, the
 * default. `by` names what was sent. PURE.
 */
export function claudeAutoMemory({ env = {}, settings = {} } = {}) {
  const v = env?.[CLAUDE_AUTO_MEMORY_VAR];
  const key = settings?.[CLAUDE_AUTO_MEMORY_KEY];
  const by = [];
  if (v !== undefined) by.push(`${CLAUDE_AUTO_MEMORY_VAR}=${v}`);
  if (key !== undefined) by.push(`${CLAUDE_AUTO_MEMORY_KEY}: ${key}`);
  const off = v === "1" || (v !== "0" && key === false);
  return { auto: off ? "off" : "on", basis: "sent", by: by.length ? by : ["nothing: the program's default"] };
}

/**
 * Codex's memories for one turn, from the config.toml it was handed: off where its `[features]` table says
 * `memories = false`, or says nothing (the vendor's default); on only where it says `true`. `home` says whose Codex
 * home the turn ran in. PURE.
 */
export function codexAutoMemory({ configToml = "", home = null } = {}) {
  const features = /^\[features\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(String(configToml))?.[1] ?? "";
  const line = new RegExp(`^${CODEX_MEMORIES_FEATURE}\\s*=\\s*(true|false)\\s*$`, "m").exec(features);
  const by = [line ? `features.${CODEX_MEMORIES_FEATURE} = ${line[1]}` : "nothing: the program's default, off"];
  if (home) by.push(home);
  return { auto: line?.[1] === "true" ? "on" : "off", basis: "sent", by };
}

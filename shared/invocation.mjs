// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// How to tell a reader to run one of our own verbs, in the form that will actually work for THEM.
//
// — THE PRODUCT USED TO SEND PEOPLE TO A COMMAND THAT DOES NOT EXIST. `clearotron doctor` prints
// "run: clearotron install" when it finds no .env, and on a repository clone there is no `clearotron` on
// PATH: this repository IS the `clearotron` package, and npm links a package's bin into
// node_modules/.bin only for its DEPENDENCIES, never for itself. So the advice landed the reader
// back in `command not found`, one step after the install document had got them out of it.
//
// AND HARDCODING `npx clearotron` IS THE WRONG FIX, which is why this is a function and not a constant.
// A reader who installed globally — `npm i -g clearotron`, the eventual public route — DOES have the
// bare name, and telling them to type `npx` in front of it is noise that implies their install is
// somehow lesser. The form is a property of how this process was started, so it is derived from that
// rather than decided once at author time.
//
// ── — AND "THE FORM THAT REACHES THIS CODE" WAS THE SMALLER QUESTION ────────
//
// Everything above answers: given how I was started, which spelling of my name reaches me? The owner
// then typed one of these lines from his home directory and got
//
//     npm error could not determine executable to run
//
// because `npx` resolves a local package by walking UP from the current directory to find node_modules.
// Inside the checkout it finds us; from anywhere else it finds nothing and reports a generic npm
// failure that names no product and suggests no fix. Both spellings this file could return were
// unrunnable where he was standing, so answering correctly between them was never going to help.
//
// The question is therefore now: **which line can the reader type FROM WHERE THEY ARE and reach this
// install?** That is a strictly larger question, and it has three answers rather than two — see
// invocationForm(). The old two are still in there, unchanged, as the cases they always covered.
//
// ✕ THE TEST IS STILL NOT `which`. A PATH lookup answers "is some clearotron installed", which is a
// different question from "does the name the reader would type reach THIS code" — on a box with a stale
// global install those two disagree, and the wrong one sends them to somebody else's copy. What is new
// below is not a resolver check: the shim is read and must NAME THIS INSTALL, and a `clearotron` found
// earlier on PATH demotes the bare form rather than confirming it. Identity, not availability. A later
// sweep tempted to simplify this into `command -v` would be reintroducing the defect, not tidying it.
import { existsSync, readFileSync } from "node:fs";
import { basename, delimiter, dirname, join, sep } from "node:path";
import { INSTALL_DIR, inspectShim, pathPosition, shimDir, shimPath } from "./verb-shim.mjs";
import { chdirPrefix } from "./os-advice.mjs";

/**
 * Filesystem reads, injectable so the arms can drive a machine that is not this one.
 *
 * BOTH HALVES ARE INJECTABLE, not just the walk. An arm that pinned HOME and PATH but let the shim
 * read fall through to the real disk would answer differently on a developer's box, where a shim for
 * some other checkout may genuinely be sitting in ~/.local/bin — a suite that passes or fails on what
 * is in the runner's home directory is not a suite.
 */
const FS = Object.freeze({ exists: existsSync, read: undefined });

/**
 * Which of the three forms reaches this install from an arbitrary working directory, and the evidence
 * for it. `prefix` is what goes in front of the bare word `clearotron`.
 *
 *   bare       ""                       the verb is on PATH and it is ours
 *   shim-path  "/home/u/.local/bin/"    ours, but not first on PATH (or not on it at all yet)
 *   in-place   "cd /opt/install && npx" no shim of ours — name the directory, per the issue's own
 *                                       first option: "either states the directory, or is a command
 *                                       that works from anywhere"
 *
 * THE MIDDLE ONE IS THE ORDINARY CASE FOR THE FIRST FEW MINUTES OF AN INSTALL, not an edge. A login
 * profile puts `~/.local/bin` on PATH only if the directory existed when the shell started, so a shim
 * written moments ago is usually absent from the PATH of the very terminal that wrote it, and heals at
 * the next login. Printing an absolute path there is not a degraded answer — it is the only one of the
 * three that is true in that terminal.
 */
/**
 * WHERE A READER SHOULD STAND to run `npx clearotron` —, F7.
 *
 * On a packaged install this module lives in `<project>/node_modules/clearotron`, so `cd`-ing to its own
 * directory sent every piece of advice into node_modules: nine lines of one `doctor` run, the .env line
 * among them. It WORKS, which is why it survived — but it teaches a reader that the product lives in a
 * directory they are otherwise told never to touch, and it contradicts the install document, which says
 * in bold not to go there. A tool and its own documentation disagreeing is a defect in its own right,
 * whichever of them is technically right.
 *
 * npm puts the executable in `<project>/node_modules/.bin`, and npx resolves it from the PROJECT ROOT —
 * measured on a real packaged install, `npx clearotron doctor` from the root exits 0. So the honest
 * place to stand is the project, and it is the ancestor above node_modules.
 *
 * In a git checkout there is no node_modules segment in this path and the answer is unchanged.
 *
 * PURE, and separated out so both cases are drivable without building a packaged tree per assertion.
 */
export function standFrom(dir) {
  const s = String(dir ?? "");
  // The LAST occurrence: a project may itself sit under someone's node_modules, and the root we want is
  // the nearest one above this copy, not the outermost in the string.
  const at = s.lastIndexOf(`${sep}node_modules${sep}`);
  return at === -1 ? s : s.slice(0, at);
}

/**
 * WHICH ROUTE THIS INSTALL ARRIVED BY — a package, or a source checkout.
 *
 * The setup wizard has two spellings and only one of them works for any given reader. Someone who ran
 * `npm i clearotron` has no package scripts, so `npm run setup` is a command they cannot type; someone
 * working in a clone of the source has the scripts but no `clearotron` binary linked for them, because
 * npm links a package's bin for its dependencies and never for itself. Naming one of the two on a
 * screen is a coin flip, and the screen that names it is read by people who have just installed and
 * have nothing else to go on.
 *
 * The answer is a property of where this file sits on disk, so it is derived from that. A package —
 * local or global — is unpacked inside a `node_modules` directory; a checkout is not. `standFrom`
 * already draws that line for the sibling question of where to stand, and reusing it is deliberate:
 * two predicates for "am I a package" would be two chances to disagree.
 *
 * NO PATH IS RETURNED, and that is the point of splitting it out from `invocationForm`. That function's
 * `prefix` can be `cd /srv/whatever && npx `, which is the server's own layout, its account name and
 * its directory structure. This answers the same question with a word, so the answer can travel to a
 * browser without carrying the machine with it.
 *
 * @param {string} dir  where this module is installed
 * @returns {'packaged'|'checkout'}
 */
export function installRoute(dir = INSTALL_DIR) {
  const s = String(dir ?? "");
  return standFrom(s) === s ? "checkout" : "packaged";
}

/**
 * WHERE npm PUT THE EXECUTABLE for a GLOBAL install of this package —.
 *
 * ✕ AND THIS IS STILL NOT `which`, FOR THE SAME REASON THE HEADER GIVES. Read the prohibition above
 * before touching this: a PATH lookup answers "is some clearotron installed", and on a box with a
 * stale global install beside this one it answers YES about somebody else's copy. Nothing here looks
 * up a name. This derives, from THIS module's own location, the single path npm would have written
 * for THIS install and no other — and the caller then asks only whether that exact path is on PATH.
 * Identity, not availability, arrived at by a second route.
 *
 * THE SECOND ROUTE IS NECESSARY BECAUSE inspectShim CANNOT ANSWER HERE. Everywhere else in this file
 * identity comes from reading the shim and finding our marker in it. A global install's executable is
 * npm's own wrapper, not a file this product ever wrote, so `inspectShim` correctly reports it
 * `foreign` — and a global install, which is the eventual public route, was therefore told it had no
 * `clearotron` on its PATH while the bare name worked perfectly. The identity has to come from the
 * path instead, so it comes from the layout, which npm fixes:
 *
 *     <prefix>/lib/node_modules/clearotron      ← this module's install directory
 *     <prefix>/bin/clearotron                   ← the executable npm links for it
 *
 * Measured on a reader's machine: `/home/<you>/.npm-global/lib/node_modules/clearotron` and
 * `/home/<you>/.npm-global/bin/clearotron`. A LOCAL install — `<project>/node_modules/clearotron`,
 * no `lib` segment — is deliberately NOT matched: npm links those into `<project>/node_modules/.bin`,
 * which is not on anybody's PATH, and `standFrom` already gives that case its correct answer.
 *
 * POSIX ONLY. npm's global layout on Windows is `<prefix>/node_modules/<pkg>` with a `.cmd` beside it,
 * a different shape; `installShim` already refuses that platform by name and this returns null there
 * rather than deriving a path that does not exist.
 *
 * PURE, like `standFrom` above it, so both the matching and the non-matching layouts are drivable
 * without building a global install per assertion.
 *
 * @returns {string|null} the directory npm put the executable in, or null when this is not that layout
 */
export function globalBinDirFrom(dir, platform = process.platform) {
  if (platform === "win32") return null;
  const s = String(dir ?? "");
  const tail = `${sep}lib${sep}node_modules${sep}clearotron`;
  // The basename must be OUR package name: this is the identity half of the derivation, and without it
  // the function would happily name a bin directory for any package that happens to sit in a global root.
  if (!s.endsWith(tail)) return null;
  return `${s.slice(0, -tail.length)}${sep}bin`;
}

/**
 * The environment with npx's own folders taken off its PATH, for asking what the reader's shell finds.
 *
 * npx puts the bin folder of the copy it fetched, `<npm's cache>/_npx/<id>/node_modules/.bin`, first on the
 * PATH of the process it starts, and that folder holds a `clearotron`. The install moved out of the cache
 * runs as that process's child and inherits the same PATH, so the copy npx fetched read as "a different
 * `clearotron` earlier on your PATH" on every install run through npx. No shell the reader types in has
 * that folder on its PATH, so it shadows nothing they will type. Every other folder is kept: a
 * `clearotron` the reader's own PATH finds first is still reported.
 */
function readerEnv(env) {
  const path = String(env?.PATH ?? "");
  return { ...env, PATH: path.split(delimiter).filter((d) => !/[\\/]_npx[\\/]/.test(d)).join(delimiter) };
}

/**
 * Does the `clearotron` at `path` lead to THIS install? A link npm made to its executable, or our shim naming
 * it. Run from a project that installed the package, as INSTALL §2 has a tarball installed, npm puts that
 * project's `node_modules/.bin` first on the PATH of what it runs, and the `clearotron` there is a link to
 * this very install. It was reported as "a different `clearotron` earlier on your PATH" (measured in a
 * stranger walk of a beta, 2026-11-10), and the commands after it named a full path where the bare name works.
 */
const leadsHere = (installDir, io) => (path) => {
  const { kind } = inspectShim(path, io.read ? { installDir, read: io.read } : { installDir });
  return kind === "ours" || kind === "npm-link";
};

export function invocationForm(env = process.env, io = FS, installDir = INSTALL_DIR) {
  const dir = shimDir(env);
  const path = shimPath(env);
  const shim = path
    // installDir travels WITH the read. `inspectShim` decides "ours" by comparing the install the shim
    // names against this one, and leaving it to default while the caller has injected a different
    // installDir would judge a fixture's shim against the real checkout — the two halves of one
    // identity question answered about two different installs.
    ? inspectShim(path, io.read ? { installDir, read: io.read } : { installDir })
    : { kind: "absent-or-unreadable", installDir: null };
  if (shim.kind === "ours" && shim.interpreterMissing !== true) {
    const { onPath, shadowedBy } = pathPosition(dir, readerEnv(env), { exists: io.exists, same: leadsHere(installDir, io) });
    if (onPath && !shadowedBy) {
      return { form: "bare", prefix: "", shim: path, dir, onPath: true, shadowedBy: null, staleInterpreter: null };
    }
    return { form: "shim-path", prefix: `${dir}${sep}`, shim: path, dir, onPath, shadowedBy, staleInterpreter: null };
  }
  // A GLOBAL INSTALL IS ASKED SECOND, AND ONLY SECOND. `~/.local/bin` is where this product writes its
  // own shim, so a shim of ours there is the stronger evidence and keeps its precedence; this branch is
  // for the install that never wrote one because npm had already put the name on PATH itself. It is
  // below the broken-shim note deliberately: a shim of ours that is BROKEN must still not be handed
  // back as the form, and a global executable is a genuine way around it.
  const globalDir = globalBinDirFrom(installDir);
  const globalExe = globalDir ? `${globalDir}${sep}clearotron` : null;
  // io.exists, not a bare existsSync: an arm that pinned PATH but let this read fall through to the real
  // disk would answer differently on a box that really has a global install — the reason the FS note at
  // the top of this file gives for injecting both halves.
  if (globalExe && shim.kind !== "ours" && io.exists(globalExe)) {
    const { onPath, shadowedBy } = pathPosition(globalDir, readerEnv(env), { exists: io.exists, same: leadsHere(installDir, io) });
    if (onPath && !shadowedBy) {
      return { form: "bare", prefix: "", shim: globalExe, dir: globalDir, onPath: true, shadowedBy: null, staleInterpreter: null, via: "global" };
    }
    // NOT ON PATH IS ALSO ANSWERED HERE, AND THIS IS THE HALF THAT WAS ACTIVELY WRONG. Falling through
    // to `in-place` hands back `cd ${standFrom(INSTALL_DIR)} && npx clearotron` — and for this layout
    // `standFrom` names `<prefix>/lib`, a directory with no package.json in it, so npx there reports
    // "could not determine executable to run": the exact failure the tracker-1916 block above this
    // file's imports was written to end, reached by the one layout it did not cover. The executable is
    // right there and naming it in full is true from any directory.
    return { form: "shim-path", prefix: `${globalDir}${sep}`, shim: globalExe, dir: globalDir, onPath, shadowedBy, staleInterpreter: null, via: "global" };
  }
  // ── FROM NPX'S CACHE, THE PUBLISHED VERSION, NOT THE CACHE ──────────────────────────────────────────
  //
  // `in-place` below names the directory this install runs from, and under npx that is npm's cache:
  // `cd <npm's cache> && npx clearotron …`. npm deletes that directory when it cleans its cache, so every
  // command a verb printed there stopped working before its reader typed it (a packaged-install drive of
  // `doctor`, 2026-09-11, found thirteen). `npx -p clearotron@<version>` fetches this same version from any
  // directory. It is the decision `browserCommand` makes for a page, `npx clearotron@<version> <verb>`,
  // spelled for a PREFIX, which the word `clearotron` follows. Asked after a shim of ours and a global
  // install, which are stronger evidence than the cache path; a version that cannot be read falls through
  // to `in-place` rather than naming a guess.
  const npxVersion = npxVersionOf(installDir, io.read ?? readFileSync);
  if (npxVersion) {
    return {
      form: "npx-pinned", prefix: `npx -p clearotron@${npxVersion} `, shim: path, dir,
      onPath: false, shadowedBy: null, shimKind: shim.kind, otherInstall: shim.installDir,
      staleInterpreter: shim.interpreterMissing === true ? shim.interpreter : null,
    };
  }
  // ✕ A BROKEN SHIM MUST NOT BE THE FORM WE HAND BACK, however well it identifies itself. Driven and
  // caught: doctor reported the stale interpreter and then told the reader to run `clearotron install`
  // to fix it — through the very shim it had just called broken. The advice for repairing a route
  // cannot travel that route. Both remaining forms go around it.
  return {
    // THE SEPARATOR IS THE PART THAT FAILS OFF POSIX, not the path. `chdirPrefix` answers for the
    // shell the reader is actually in; on Windows PowerShell 5.1 there is no `&&` at all, so this
    // line was a parse error there before its backslashes mattered. Reported from a real run.
    form: "in-place", prefix: `${chdirPrefix(standFrom(installDir))}npx `, shim: path, dir,
    onPath: false, shadowedBy: null, shimKind: shim.kind, otherInstall: shim.installDir,
    staleInterpreter: shim.interpreterMissing === true ? shim.interpreter : null,
  };
}

/**
 * The prefix a reader should type to reach this program.
 *
 * @param argv1  process.argv[1] — the script node was asked to run
 */
export function invocationPrefix(argv1 = process.argv[1] ?? "", env = process.env, io = FS, installDir = INSTALL_DIR) {
  // THE DISPATCHER SPAWNS ITS VERBS AS SEPARATE PROCESSES, so a child's argv[1] is `bin/onboard.mjs`
  // however the reader started it — and reading argv[1] alone would tell every spawned verb to print
  // `npx` even for somebody who typed a bare `clearotron`. bin/clearotron.mjs therefore hands its OWN
  // argv[1] down in CLEAROTRON_INVOKED_AS, and that wins when present. Without this the helper is
  // right in the dispatcher and wrong in all nine verbs, which is the shape that would have shipped.
  const s = String(env?.CLEAROTRON_INVOKED_AS || argv1);
  // ── ✕ npx IS TESTED FIRST, BECAUSE ITS SHIM IS ALSO NAMED `clearotron` ──────────────────────────
  //
  // The comment below used to claim "an npx cache path" fell through to the `npx ` branch. It does not:
  // npx materialises the package and runs its bin through a shim of the package's OWN name, so
  // `basename(argv[1])` is `clearotron` there exactly as it is for a global install. The reader who
  // followed INSTALL.md §2 — which makes the npx form mandatory — was told to type `clearotron install`
  // and got rc 127, one step after the document had got them out of `command not found`. That is the
  // defect this whole file was written to prevent, arriving through the one route it did not test.
  //
  // `npm_command` is what npm sets for the process it spawns, and `npx` IS `npm exec`. Measured on this
  // box: `npm exec -- node -e …` carries `npm_command=exec` and `npm_lifecycle_event=npx`; a bare global
  // run carries neither. It is checked before the basename because that is the case the basename cannot
  // see. `npm run <script>` sets `npm_command=run-script`, so a bare install driven from a package
  // script does not falsely gain the prefix.
  //
  // What these two return is no longer the literal string `npx `: arriving BY npx tells us the bare name
  // did not get the reader here, which is a fact about the spelling and says nothing about where they
  // will be standing when they type the next one. That is invocationForm()'s question now.
  if (String(env?.npm_command ?? "") === "exec") return invocationForm(env, io, installDir).prefix;
  // AND THE PATH, INDEPENDENTLY OF THE ENVIRONMENT. npx keeps its materialised trees under `_npx/` in
  // the npm cache. This catches a recorded or replayed argv that arrives without npm's env — which is
  // how the case above was driven when it was found, and a discriminator that only worked when the
  // environment cooperated would go quiet exactly where a test could reach it.
  if (/[\\/]_npx[\\/]/.test(s)) return invocationForm(env, io, installDir).prefix;
  // ── THE ONE CASE THAT NEEDS NO FILESYSTEM AT ALL ────────────────────────────────────────────────
  //
  // Started through a bin shim named `clearotron`: a global install, or our own shim. This used to read
  // that as proof the reader typed the bare name and it worked. It is not: node's argv[1] is the same
  // absolute path whether the shell found the shim on PATH or the reader typed that path. INSTALL.md §2's
  // answer to `EACCES` is exactly that: `npm install -g --prefix ~/.local`, then `~/.local/bin/clearotron
  // install`, in a shell whose PATH does not hold `~/.local/bin` yet. Every command printed after it said
  // a bare `clearotron` the shell could not find (measured in a stranger walk of a beta, 2026-12-05).
  //
  // So the bare name is given only when the shim's own directory is on this environment's PATH. Otherwise
  // the answer is that directory, the path the reader ran. Both read the PATH string and nothing on disk,
  // so a missing HOME or an unreadable shim still cannot weaken this branch. A full path where the bare
  // name would have worked still runs; a bare name that does not resolve is the failure.
  if (basename(s) === "clearotron") {
    const dir = dirname(s);
    if (dir === "." || pathPosition(dir, readerEnv(env)).onPath) return "";
    return `${dir}${sep}`;
  }
  // `node bin/clearotron.mjs`, a direct file run, a spawned verb with no handed-down argv. The bare name
  // is not what got them here, so ask what would.
  return invocationForm(env, io, installDir).prefix;
}

/** `clearotron doctor` or whatever the reader can actually type from where they are. */
export const invoke = (verb, argv1 = process.argv[1] ?? "", env = process.env, io = FS, installDir = INSTALL_DIR) =>
  `${invocationPrefix(argv1, env, io, installDir)}clearotron ${verb}`;

/** This install's version when it runs from npx's cache, read off its own manifest; `null` anywhere else. */
export function npxVersionOf(installDir = INSTALL_DIR, read = readFileSync) {
  if (!/[\\/]_npx[\\/]/.test(String(installDir ?? ""))) return null;
  try { return JSON.parse(read(join(installDir, "package.json"), "utf8")).version ?? null; } catch { return null; }
}

/**
 * A command the reader can type from any directory that still runs after npm cleans its cache.
 *
 * `invoke` answers how this install is reached NOW. From npx's cache that is `cd <the cache> && npx
 * clearotron …`, which stops working once npm cleans the cache, and a remedy is typed later, often after
 * that. So from npx's cache this names the published version, `npx clearotron@<version> …`, which npm
 * fetches again wherever it is typed. Everywhere else it is `invoke`'s answer.
 */
export function reachableCommand(verb, { argv1 = process.argv[1] ?? "", env = process.env, io = FS, installDir = INSTALL_DIR, read = readFileSync } = {}) {
  const version = npxVersionOf(installDir, read);
  return version ? `npx clearotron@${version} ${verb}` : invoke(verb, argv1, env, io, installDir);
}

/**
 * The verb by NAME ONLY — no prefix, no path, no `npx`.
 *
 * ✕ A DELIBERATE EXCEPTION TO "ONE TREATMENT", AND THE ONE SURFACE THAT NEEDS IT. The
 * second requirement is that the choice is made once rather than per site, so an exception has to be
 * named rather than quietly spelled differently somewhere.
 *
 * The portal's SIGN-IN page is read by somebody who is not authenticated and may not be on the machine
 * at all. invoke() there resolves to whatever reaches THIS install — which, with no shim, is
 * `cd /srv/whatever && npx clearotron …`, putting the server's absolute filesystem path, its home
 * directory and its account name on a page a stranger can load. Caught by portal-local-login's arm,
 * which forbids the refusal describing the credential it checked: the install path contained the word
 * "user" and the assertion fired. The word was a coincidence; the disclosure was not.
 *
 * So that page names the verb and says which machine to run it on. Anyone with shell access there can
 * resolve a name; nobody without it should be handed the layout. `doctor`, which runs ON the machine
 * and for somebody who already has it, names the exact runnable form.
 */
export const bareInvocation = (verb) => `clearotron ${verb}`;

/**
 * A command for a page rendered in a browser: `bareInvocation`'s rule, never a path on this machine, with
 * one exception. Run from npx's cache the bare name is one the reader does not have, so the published
 * version is named instead, `npx clearotron@<version> …`, which runs anywhere and names no path.
 */
export const browserCommand = (verb, installDir = INSTALL_DIR, read = readFileSync) => {
  const version = npxVersionOf(installDir, read);
  return version ? `npx clearotron@${version} ${verb}` : bareInvocation(verb);
};

/**
 * Refuse a prompt when there is nobody to answer it.
 *
 * — found in review. `install` has said this since it was written; `connect`
 * and `disconnect` prompt through readline and did not, so piped or redirected they read EOF and took
 * it as an answer. `install`'s exit code and wording are the model, and this is that model shared
 * rather than copied a third time.
 *
 * Called at the PROMPT, never at entry: both commands have `--list` and `--dry-run`, which are
 * legitimately scriptable, and a guard at the top would break them.
 */
export function requireInteractive({ verb, stdin = process.stdin, exit = (c) => process.exit(c), err = console.error }) {
  if (stdin.isTTY) return;
  err(`\n${verb}: this step asks a question and stdin is not a terminal.\n`
    + "Run it in a terminal. `--list` and `--dry-run` need no answer and work either way.\n");
  exit(2);
}

/**
 * WHAT TO DO WHEN THE PAGE THAT OPENS IS NOT OURS. Printed under every "Open" line.
 *
 * A port can be free where this runs and taken where the browser runs: on WSL, a Windows-side listener
 * (VS Code's Remote-SSH forwarding is the one measured, 2026-09-11) answers 127.0.0.1 before WSL does. The
 * doors bind cleanly, the in-use detection has nothing to see, and the browser shows somebody else's page
 * with nothing on this screen saying so. `--port` already moves all three doors; the reader has to be told
 * about it at the moment the address is handed over, which is here.
 */
export function foreignPageHint(verb, port = null) {
  // THE SUGGESTED NUMBER IS NEVER THE ONE IN USE. It was a fixed 28802, and a reader who had already
  // moved the doors with `--port 28802` — which is how the owner met this — was told to escape the
  // collision by running the command they had just run. The number is a suggestion, so it only has to
  // be free-looking and different; where this cannot be sure, it names none and keeps "any free number",
  // which is the half that always holds.
  const n = Number(port);
  const suggestion = Number.isInteger(n) && n >= 1 && n <= 65533 ? (n >= 28802 ? 38802 : 28802) : null;
  return [
    "If the page that opens is not this install's sign-in, another program on this machine holds that",
    suggestion
      ? `port from outside this environment. Run \`${invoke(verb)} --port ${suggestion}\` (or any free number) instead.`
      : `port from outside this environment. Run \`${invoke(verb)} --port <a free number>\` instead.`,
  ];
}

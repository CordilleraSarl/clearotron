# Quickstart

A first clearance in three commands, sized in minutes. [INSTALL.md](INSTALL.md) is the reference for
everything this page leaves out.

## Before you start

Three self-serve accounts. Each is yours, signed in on your own machine — this product holds no keys
of its own and calls nothing on your behalf.

| What | Why | Where |
|---|---|---|
| A reasoning program | Every stage runs as a headless turn of it | [Claude Code](https://claude.com/claude-code) (`claude`) or the Codex CLI (`codex`). Setup installs it if the machine has none. Sign in with the program setup installed (doctor prints its path), or with `claude` or `codex login` if the machine has its own |
| A register | Sets what the search reaches, and what it costs | [Signa](https://signa.so) — one key, self-serve, US + EU + WIPO and twelve more offices |
| Web research | Covers the open web and the marketplaces. Every search needs it, unless the AI program's own web search runs the research (`CLEAROTRON_WEB_RESEARCH=own`) | [Perplexity](https://www.perplexity.ai) |

Only the native-language investigation of China, Hong Kong, Taiwan or Macau uses a fourth,
[SerpAPI](https://serpapi.com): it searches the Chinese marketplaces through Baidu. Without its key,
`SERPAPI_API_KEY`, those marketplaces come back as a disclosed gap.

The register is the one with a real choice in it. EUIPO and a local USPTO index cost nothing and
reach one office each; Signa is the recommended paid route and the fastest to a real clearance.
[The six, and what each reaches](providers/README.md).

**macOS, Linux or Windows.** On Windows everything runs natively in PowerShell, with no WSL2, no Git and no
administrator rights: `npm install --global clearotron`, then `clearotron install`, which installs the AI
program you choose into your own user folder. On Windows and macOS Clearotron runs in the window you start
it from, and closing the window stops it.

[INSTALL.md](INSTALL.md) §1 has the exact version floor and why it is one.

## Trying the demo

The demo needs Node.js 22.13 or newer and npm. You can check your Node version with `node --version`. If
you need Node, [download it here](https://nodejs.org/en/download). Then run `npx clearotron demo`.

## Install

```bash
npx clearotron install  # in a terminal: it asks one question at a time, offers to install the reasoning program if the machine has none, and shows you how to sign it in
clearotron doctor  # makes one real engine call when an engine is configured; changes no setting
```

`install` puts the program under `~/.local` and needs no root, and every command after it here uses the
`clearotron` it installed. If `~/.local/bin` is not on your `PATH` yet, type `~/.local/bin/clearotron`. Installing with npm's own global form
instead is covered in [INSTALL.md](INSTALL.md) §2.

That installs the stable release. For the newest beta, run `npx clearotron@beta install` instead;
[docs/RELEASES.md](docs/RELEASES.md) says what each one promises.

`doctor` is the one to read. It checks that the reasoning program is there, on `PATH` or as the copy
setup installed, and that your register credential resolves. `clearotron doctor` also makes one
real engine call when an engine is configured, because an executable that is signed out passes every other
check and fails at the first stage.

## Run one

Write `job.json`:

```json
{
  "id": "job-2026-0001",
  "ref": "TM-0001",
  "forwarder": "alex",
  "forwarderEmail": "alex@example.com",
  "marks": [{ "ref": "TM-0001", "name": "IRONWHISK", "classes": [9, 42] }],
  "goods": "cloud software for weather analytics",
  "jurisdictions": ["US"],
  "product": "knockout-search"
}
```

```bash
clearotron run --job job.json
```

**Name `product`.** It orders a knockout search: the cheapest of the four and the fastest way to
prove the install works. Delete that line and the territories decide instead — and one country gives
you a full country search, the deepest of the four, with case law on. Narrowing the scope orders
**more** work, not less.

**Clearotron quotes about 20 minutes for a Knockout search, and about an hour for the other three.** Every finished
stage stays on disk, so a run survives interruption and a resume re-runs only what is missing.

## Then

- See it before you buy anything: `npx clearotron demo` replays a finished clearance with no account, no
  key and, once the package is downloaded, no network. `npx clearotron@beta demo` replays the beta's.
- What the four searches are, and what each promises:
  [docs/architecture/01-product-overview.md](docs/architecture/01-product-overview.md#what-it-does).
- Everything else — configuration, the config store, the portal, access control:
  [INSTALL.md](INSTALL.md).

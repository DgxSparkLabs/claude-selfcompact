# AGENTS.md

This file is for a new contributor or coding agent. It is enough to start work without other context.

## What the mod is

selfcompact is a Claude Code mod (a plugin with a hooks module that runs inside the session). The agent watches its own context size, gets hints at set levels, and decides when to compact. It calls the `self_compact` tool with a note to itself. The mod compacts after the turn ends, then wakes the agent with the note. At a hard line the mod queues a compaction itself. User docs are in `README.md`.

## File layout

| Path | What it is |
|---|---|
| `.claude-plugin/plugin.json` | Manifest: name, version, `userConfig` fields (`levels`, `hard`, `hints`). |
| `.claude-plugin/marketplace.json` | Marketplace entry. Keep its version equal to `plugin.json`. |
| `.claude-plugin/types/` | Written by Claude Code on first load. Git ignores it. Do not edit. |
| `hooks/hooks.json` | Names the one hooks module: `./register.ts`. |
| `hooks/register.ts` | The module: hooks, tools, the `/selfcompact` command, state, the JSON config reader. |
| `hooks/config.ts` | Pure config logic: parse a JSON file, caps, unknown keys, globs, merge scopes, model and effort blocks. |
| `hooks/levels.ts` | Pure logic with no imports: level parsing, bands, hint text, the README table. |
| `hooks/render.tsx` | The meter cell above the prompt. |
| `hooks/levels.test.ts` | Unit tests of the pure logic. |
| `hooks/hooks.test.ts` | Hook-level tests: the mod runs for real, the engine below it is stubbed. |
| `hooks/levels-table.test.ts` | Keeps the shape of the README hint table. |
| `.github/workflows/sanity.yml` | Daily health check and alert (see below). |
| `tools/check-readme-table.sh` | Fails when the README hint table differs from the code. |
| `tools/levels-table.ts` | Prints the README table of default levels and hint text (`bun tools/levels-table.ts`). |
| `selfcompact.example.json` | Example of the JSON config (user file `selfcompact.json` in the Claude config folder, or `.claude/selfcompact.json` in a project). |
| `tests/` | Hand-test procedures for an agent with a shell, one folder each. Start at `tests/README.md`. |
| `media/` | Recordings, before/after stills and test GIFs used in the README. |
| `types/index.d.ts` | Types for the stored job, meta and hint state. |

## Develop and hot-reload

1. You need only the `claude` CLI. The mod is TypeScript that Claude Code runs itself; there is no build step.
2. Start a session with the working copy: `claude --plugin-dir <path to this clone>`. Do this in a scratch folder, not in a session that does real work.
3. Edit `hooks/register.ts` or the other hook files. Reload the plugin in the running session (`/reload-plugins`; if your version lacks it, restart the session) to load the change. A reload while a compaction is queued is handled: the job lives in session state.
4. Use `/selfcompact levels 1% 2% hard off` to get hints early. `/selfcompact` shows context use; `/selfcompact status all` shows everything.

Design rules that matter when you change code:

- No hook on `prompt.submit`. A message from the person is never held.
- A compaction starts from one of three triggers only: `asap` (2 s after the main agent's turn ends), `idle`, `after_agents`. One try per event, no polling loop.
- A job's phase lives in `$.state`, so a reload loses nothing. One wake per cycle. At most 3 cycles per hour.
- The log is one small file per event and never holds the note text.
- A bad user setting is never silent: report it in one line and fall back.
- Any meter or status number comes from `$.session.usage()` or from a compaction's own `tokensAfter`. Right after a compaction the usage call can still be stale.

## Tests

Run all automated tests: `claude plugin test .` They run in under a few seconds and need no model.

- `hooks/levels.test.ts` tests pure functions imported from `hooks/register.ts`.
- `hooks/hooks.test.ts` uses the testing kit (`claude-code/testing`). `on('event', ...)` stands for the engine below the mod, `mock.clock(on)` holds timers until `clock.advance(ms)`, and the meter is read by mounting the `BesidePrompt` component. Copy a test there when you add a hook test.
- A fix adds a test that fails on the old code. Prove it: run the new test against the old `register.ts` in a temporary copy of the folder.

Hand tests (real session, real model, `tmux`): see `tests/README.md`. Run `tests/test_setup_isolated` first. It builds a renamed copy of the mod so a test never touches real sessions. These tests cost a little and can be flaky. Run a failing one twice.

## The pictures and clips in media/

- `media/*/recording.svg`, `before.svg`, `after.svg` are terminal captures of a real Claude Code session (a small model, low levels so a hint comes early). They were made with `console2svg`, a command-line tool that turns a terminal session or an asciicast into an animated SVG. To redo one: run the session in `tmux` or record an asciicast, then use `console2svg tmux`, `console2svg cast` or `console2svg capture` (see `console2svg --help`), and save the SVG to `media/<topic>/`. Keep the frame size near 940 px wide so the README layout holds.
- `media/tests/*.gif` are screen recordings of passing hand tests, made from the scripted test bench (a `tmux` session driven by shell scripts). To redo one: run the test in `tests/`, record the terminal, speed it up (2x to 3x) and add a caption line at the bottom that says what happens.
- Redo media only when the behaviour on screen changed. Recordings of older versions are labelled as such in the README.

## Writing and style

- Plain, short sentences. One idea per sentence. Common words, active voice. No metaphors.
- In the README, use tables for lists of facts and short bullet lists for steps. Link a feature to its official reference where there is one.
- Say what you checked. If you did not check something, say "not checked".
- Hint text sent to the agent is also plain and honest: a hint is not a rule. Do not write text that orders the agent around.
- Public repository: no personal paths, emails, names or internal ticket numbers in any file, comment, test or commit message.

## Verify before a release

Run all of these from the repo root and fix anything they report.

1. `claude plugin validate .` checks both manifests and type-checks the hooks module and tests. Four type warnings in `hooks/register.ts` are known and old (`Hints | null`, `Meta | null`, `setTimeout`, `registerMeter(on)` argument count). Do not add new ones. The "no author" warning is known.
2. `tsc -p .` if you have TypeScript installed (the root `tsconfig.json` extends the one Claude Code writes under `.claude-plugin/types/`).
3. `claude plugin test .` must show 0 fail.
4. Privacy scrub: search every tracked file for home-folder paths, email addresses, personal names and internal ids, for example `git grep -nE '/home/|/Users/|@[a-z0-9.-]+\.[a-z]{2,}'`. A match must be a public address you mean to show.
5. Secrets: `gitleaks detect --no-banner`.
6. Version: `plugin.json`, `marketplace.json`, the README "Recorded on / Version" line and the changelog comment at the top of `hooks/register.ts` all name the same version.
7. If the default levels or hint text changed, print the table again (`bun tools/levels-table.ts`) and paste it into the README. `bash tools/check-readme-table.sh` (also run in CI) fails when they differ.

## Daily health check (GitHub Actions)

`.github/workflows/sanity.yml` runs daily, on push to `master` and by hand. It installs the newest Claude Code with the official installer (`curl -fsSL https://claude.ai/install.sh | bash`), prints `claude --version`, runs `claude plugin validate .`, `claude plugin test .` and `bash tools/check-readme-table.sh`. It needs no secrets. On a failed scheduled run, a second job opens or updates an issue titled "Sanity check failed" (Claude Code version, failing step, run link) with the built-in `GITHUB_TOKEN`, and closes it when a run passes. When the issue appears, reproduce locally with the same commands on the newest Claude Code, then fix the mod or the test. Keep the workflow free of secrets and of API calls to a model.

Status output is short by default (see `README.md`). Hand tests that need the full text use `/sctest status all` or the status tool with `detail true`.

## Config precedence

Strongest first: `/selfcompact levels` (this session) > `.claude/selfcompact.local.json` > `.claude/selfcompact.json` > user file `selfcompact.json` (Claude config folder) > plugin `userConfig` fields > built-in defaults. Files are merged key by key, then the first matching `models` glob and the `effort` key apply (`resolveFiles` in `hooks/config.ts`, pure). Files are re-read when their modification time changes (`readOne` in `hooks/register.ts`); a bad edit keeps the file's last good copy. Project files may carry text and a hard line on purpose; the README has a Security section and the mod toasts once at session start. The plugin fields (`levels`, `hard`, `hints`) are rows in the `/config` menu (`selfcompact.<field>`), read with `$.config.list()` and applied live through the `config.set` hook; they sit below the files. Full rules: `docs/DESIGN-config.md`. The row above the prompt is one text, built by `meterView` and stored in the meter atom wherever it is written. `$.ui.status` is not used.

## Commits

Small commits. Add files by path (`git commit -m "..." -- <paths>`), never `git add -A`. Do not push unless asked.

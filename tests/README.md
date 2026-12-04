# Tests by hand

These are test procedures for the selfcompact mod, written for an AI agent with a shell (and for a person). Each test is a folder. The folder has a `TEST.md` with a name and a description that says when to run it, then exact commands, pass and fail rules, how to collect evidence, and cleanup. Some folders hold a small helper script.

An agent can read a `TEST.md`, run the commands, and report a result. The tests drive a real Claude Code session in `tmux`, so you need `claude`, `tmux`, `python3` and `bash`. The tests were written on Claude Code 2.1.336 with the `haiku` model.

## Rules

1. Run `test_setup_isolated` first. It makes a copy of the mod under other names. The mod keeps a session's levels in that session's own state, so a `/selfcompact levels` in a test session does not change another session. The copy keeps tool names and the log apart, and keeps the tests away from a session that does real work.
2. Use a scratch folder, a cheap model, and a fresh session for each test (`tc_stop; tc_fresh; tc_start`).
3. Check the real plugin files before and after (`check_store.sh`). They must be unchanged.
4. A test that sets its own levels leaves them in the copy's store. Run `tc_reset_levels` before the next test, or a leftover low forced-compaction line forces compactions in it.
5. Do not type test commands into a session that does real work.

## Automatic checks

`bash tests/real_session_check.sh` runs a real Claude Code session in `tmux` and checks the row above the prompt, `/config`, the model and effort. It needs no person, saves a picture of each step and a recording, and exits 0 or 1. `bash tests/release_script_check.sh` checks `tools/release.sh`. The folders below are procedures for an agent or a person to follow.

## Unit and hook tests

Before the hand tests, `claude plugin test .` runs the unit and hook tests (no model needed). The same command runs every day in GitHub Actions (`.github/workflows/sanity.yml`) against the newest Claude Code, together with `claude plugin validate .` and a check that the README hint table matches the code. See "Health check" in the main README.

## The short status output

The status is short by default. A bare `/sctest` (the test copy of `/selfcompact`) answers one line. The `selfcompact_status` tool answers two short lines, and a third only when a compaction is queued. The hand tests that read the full text (levels, hints fired, forced-compaction line) ask for it: `/sctest status all`, or the tool with `detail true`.

## The tests, in the order to run them

| Folder | What it proves | Time |
|---|---|---|
| `test_setup_isolated/` | The isolated copy works and the real plugin files are untouched. Mandatory first step. | 3 min |
| `test_hint_fires_once_per_level/` | One hint per level, in order, no repeat. | 3 min |
| `test_compact_waits_for_turn_end_and_wakes_with_note/` | The compaction starts after the turn ends. One wake repeats the note. | 2 min |
| `test_messages_during_compaction_kept/` | Two messages typed during a compaction are not lost or merged. | 1.5 min |
| `test_fourth_compaction_in_hour_refused/` | The cap: three compactions per hour, the fourth is refused. | 3 min |
| `test_compact_while_subagent_runs/` | `asap` compacts while a background subagent runs. The subagent result still arrives. | 3 min |
| `test_status_and_levels/` | The status tool, `/selfcompact levels` in percent, tokens and mixed. | 3 min |
| `test_forced_compaction/` | Past the forced-compaction line the mod queues a compaction itself. | 3 min |
| `test_reload_and_resume/` | A reload gives one compaction and one wake. Lists the known gaps. | 3 to 8 min |

Each test names the helper functions it uses. They come from `test_setup_isolated/env.sh`: `tc_start`, `tc_type`, `tc_screen`, `tc_wait_idle`, `tc_events`, `tc_event`, `tc_check`, `tc_fresh`, `tc_reset_levels`, `tc_stop`.

## What counts as evidence

- The event log of the mod: one small JSON file per event in the test copy's log folder (`tc_events`, `tc_event KIND`). It never holds the note text.
- The session transcript, a JSONL file written by Claude Code (`tc_check summary|users|wakes|boundaries|results|hints|assistant`).
- The terminal: `tc_screen`, or a screenshot.
- The status tool text of `selfcompact_status`.

## Known gaps, stated plainly

- The tests need a real model, so a run costs a little and can be slow or flaky. A start failure (the trust question) is handled by `tc_start`. Run a failing test a second time before you call it a fail.
- Text typed while a turn runs merges into that turn. The helpers wait for idle before typing, except where a test needs the opposite.
- `test_reload_and_resume` lists open checks (hints while only subagents work, Esc with a queued compaction). They were not all run; a result there is new information.
- The forced compaction at the forced-compaction line is the least tested part. See its test.
- Not covered: Pi, `claude -p` (headless), other models, other versions.

## Evidence table

Copy this table into your report and fill one row per test.

| Test | Date | Claude Code version | Model | Result (pass / fail / not run) | Evidence link or file |
|---|---|---|---|---|---|
| test_setup_isolated | | | | | |
| test_hint_fires_once_per_level | | | | | |
| test_compact_waits_for_turn_end_and_wakes_with_note | | | | | |
| test_messages_during_compaction_kept | | | | | |
| test_fourth_compaction_in_hour_refused | | | | | |
| test_compact_while_subagent_runs | | | | | |
| test_status_and_levels | | | | | |
| test_forced_compaction | | | | | |
| test_reload_and_resume | | | | | |

---
name: test_setup_isolated
description: Run this FIRST, before any other test in tests/. It builds an isolated copy of the mod and a scratch repo, so test commands never change the levels or state of your real sessions. Run it again whenever you start a new round of tests.
---

# test_setup_isolated

## Why this is mandatory

The mod keeps a session's levels in that session's own state, so a `/selfcompact levels 1% 2%` in a test session does not change your other sessions. Per-session testing is safe. A test still runs a COPY of the mod with other names, so its tools, state owner and log stay apart from a real session.

The copy needs four renames. All four are written inside `hooks/register.ts`, so the plugin name in `plugin.json` is not enough. Without the rename, Claude Code reports "registered the tool but no hook answered this call", or the state write is refused ("selfcompact owns that value").

| What | Real mod | Test copy |
|---|---|---|
| Plugin name (`plugin.json`) | `selfcompact` | `selfcompact-test` |
| Tool names | `mcp__selfcompact__self_compact`, `mcp__selfcompact__selfcompact_status` | `mcp__selfcompact-test__...` |
| State owner (`JOB`, `META`, `HINTS`) | `plugin: 'selfcompact'` | `plugin: 'selfcompact-test'` |
| Slash command | `/selfcompact` | `/sctest` |
| Log folder | `<session scratchpad>/selfcompact-log` | the same, found by session id (`tc_logdir`) |

In every other test file, read `/sctest` as the test copy's `/selfcompact`.

## Needs

- `claude` (tested with 2.1.336, check with `claude --version`), `tmux`, `python3`, `bash`.
- A cheap model. The scripts use `haiku`. Set `TC_MODEL` to change it.
- A little disk: the copy is about 1.5 MB.

## Steps

1. Save the hashes of the real plugin files, before anything runs:
   ```
   bash tests/test_setup_isolated/check_store.sh before
   ```
   It lists the files in `~/.claude/plugins/store/` and saves a sha256 of every `selfcompact_*` file.
2. Make the copy. `<clone>` is the path of this repository:
   ```
   bash tests/test_setup_isolated/setup.sh <clone>
   ```
   It prints `TC_ROOT=<folder>`. The folder holds `mod/` (the copy), `repo/` (the scratch repo), `log/` (unused: the log goes to the session scratchpad). It stops with a message if one of the renames did not take effect.
3. In every new shell, load the helpers:
   ```
   export TC_ROOT=<folder from step 2>
   . tests/test_setup_isolated/env.sh
   ```
   Helpers: `tc_start`, `tc_type "text"`, `tc_screen`, `tc_wait_idle`, `tc_events`, `tc_event KIND`, `tc_check COMMAND`, `tc_fresh`, `tc_reset_levels`, `tc_stop`. `tc_reset_levels` puts the copy's levels back to the defaults (the copy keeps its levels between tests). The session id and the tmux session name are kept in `$TC_ROOT`, so a new shell finds the same session.
4. Start the session in tmux:
   ```
   tc_start
   ```
   It runs `claude --plugin-dir <copy> --setting-sources project,local --model haiku --session-id <id>` in a detached tmux session and answers the folder trust question (the cursor starts on "No, exit", so it presses Down first). `--setting-sources project,local` keeps a really installed selfcompact plugin out of the test session. Check the screen with `tc_screen`: you should see an empty prompt line starting with `❯`.
5. Check that the copy answers. Type:
   ```
   tc_type "Call the selfcompact_status tool and reply with its text, nothing else."
   tc_wait_idle
   tc_check results
   ```
   Pass: a result starting `Context: <number> of <window> tokens`, and `tc_events` shows `session.start`.
6. Check that the real plugin files are untouched:
   ```
   bash tests/test_setup_isolated/check_store.sh after
   ```
   Pass: `selfcompact store files unchanged`. A new file named `selfcompact-test_inline-<hash>.json` may appear. That is the copy's own store, and it is expected. Files of other plugins can change by themselves, so only `selfcompact_*` is compared.
7. Stop: `tc_stop`. The scratch folder stays on disk until you remove it by hand.

## Pass / fail

- Pass: step 5 and step 6 as written.
- Fail: the tool call returns "no hook answered", so the rename did not take effect. Or `selfcompact_inline-*` changed in step 6, so a command reached the real mod. Stop all tests and find out why before you go on.

## Evidence

Paste into the table in `tests/README.md`: the output of `claude --version`, the model name from `tc_screen` (the header line), the output of step 5 and step 6.

## Cleanup

`tc_stop`. Then remove the folder `$TC_ROOT` and the transcript folder printed by `dirname "$TC_TRANSCRIPT"` with your usual tools. The transcript folder is under `~/.claude/projects/`.

## Helper files in this folder

- `setup.sh`: makes the copy and the scratch repo.
- `env.sh`: the shell helpers listed above.
- `transcript.py`: reads the session transcript. `tc_check summary|users|wakes|boundaries|results|hints|assistant` calls it.
- `check_store.sh`: the before and after hash check.

## Based on

`hooks/register.ts`: the state owner constants, the command and tool names, and the command matcher. The mod writes the log into the session's own scratchpad (`<scratchpad>/selfcompact-log`). The harness finds it by session id, so no constant is rewritten. The rename of the tool names and the state owner was found by trying the copy: with only `plugin.json` changed, the status tool failed.

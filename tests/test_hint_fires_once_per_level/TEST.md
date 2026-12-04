---
name: test_hint_fires_once_per_level
description: Run this to check that the agent gets exactly one hint per level, in order, and no repeat on later tool calls. Run it after any change to the level or hint code, and after upgrading Claude Code.
---

# test_hint_fires_once_per_level

Time: about 3 minutes. Cost: a few small haiku turns.

## Needs

- `test_setup_isolated` done: `TC_ROOT` exported, `env.sh` sourced, session started with `tc_start`. The context is about 34k tokens at the start.
- Seed files in the scratch repo: `bash tests/test_hint_fires_once_per_level/make_seed_files.sh "$TC_REPO"` (three files, about 2k tokens each).

## Steps

1. Read the current context size:
   ```
   tc_type "Call the selfcompact_status tool with detail true and reply with its text, nothing else."
   tc_wait_idle
   N0=$(tc_check results | grep -o 'Context: [0-9]*' | tail -1 | grep -o '[0-9]*$'); echo $N0
   ```
2. Set two levels just above the context, and no hard line (tokens, not percent, so a small step crosses them):
   ```
   tc_type "/sctest levels $((N0+2000)) $((N0+6500)) hard off"
   ```
   The screen shows a line `levels: level 1 ..., level 2 ...; hard off`.
3. Grow the context with real tool calls, one per message, waiting between them:
   ```
   tc_type "Read the file f1.txt with the Read tool, then say done."; tc_wait_idle
   tc_type "Read the file f2.txt with the Read tool, then say done."; tc_wait_idle
   tc_type "Read the file f3.txt with the Read tool, then say done."; tc_wait_idle
   tc_type "Run the shell command: echo again. Then say done."; tc_wait_idle
   ```
4. Look at the evidence:
   ```
   tc_check hints
   tc_events | grep hint
   tc_event hint.fired
   tc_type "Call the selfcompact_status tool with detail true and reply with its text, nothing else."; tc_wait_idle
   tc_check results | tail -1
   ```

## Pass / fail

Pass, all of:
- `tc_check hints` prints exactly two lines: `level 1`, then `level 2`.
- `tc_events` has exactly two `hint.fired` lines.
- The `hint.fired` JSON of each level shows `tokens` at or above that level's size.
- No hint line repeats on the later tool calls (the `echo` call and the status call add none).
- The last status result says `Hints fired: level 1 at ..., level 2 at ...` and `Next level: none (past all levels).`
- Optional: read the agent's replies with `tc_check assistant`. After a hint the agent may mention what a compaction would lose. It need not call `self_compact`. A hint is not a rule. The author did not check the wording of the replies.

Fail: a level never fires, fires twice, or fires out of order.

## What was seen when this was written

In a try on Claude Code 2.1.336 with haiku, the first Read crossed level 1 and fired it. The second Read took the context past level 2, but level 2 fired one tool call later (on the third Read). The mod reads the context size at the tool result, which can lag one model request. So a level can arrive one tool call after the context crossed it. This is not a fail. A level that never arrives after two more tool calls is.

A hint is only added to the result of a tool call by the main agent. The `selfcompact_status` call itself is answered by the mod and adds no hint. A turn without any tool call adds none (see `test_reload_and_resume`, section "Known gaps").

## Evidence to keep

`tc_events` output, `tc_check hints` output, the final status text, a screenshot of the terminal (`tc_screen` into a file, or your terminal's screenshot).

## Cleanup

Levels live in the copy's store, so no cleanup of the real mod is needed. But the copy keeps these low levels for the next test. Put them back: `tc_reset_levels`. To start the next test clean: `tc_stop; tc_fresh`.

## Based on

`hooks/register.ts`: `evalHints` and the `tool.run` hook (crossing check, one hint per level, `hint.fired` event, `hint.pending` when no hint can be delivered), `statusReport` (status text). Automated scenarios V5-FIRE and V5-LEVELS of the bench.

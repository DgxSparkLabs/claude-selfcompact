---
name: test_reload_and_resume
description: Run this to check that a hot reload of the mod during a compaction gives exactly one compaction and one wake, and that a reload does not repeat a hint. Also lists what is known broken today, with a check for each that is expected to fail until the next version.
---

# test_reload_and_resume

Time: about 3 minutes for part A, about 5 minutes for part B. Cost: a few small haiku turns.

## Needs

`test_setup_isolated` done. A fresh session: `tc_stop; tc_fresh; tc_start` (run `tc_stop` only if a session is running).

## Part A: reload during a compaction (must pass)

1. Run the helper. It asks for a compaction. When `compact.call` appears it appends a comment line to the copy's `hooks/register.ts`. Claude Code reloads the mod when that file changes:
   ```
   bash tests/test_reload_and_resume/touch_after_compact_call.sh
   ```
2. Wait about 60 seconds, then collect: `sleep 60; tc_wait_idle 90`, then
   ```
   tc_events
   tc_check summary
   tc_check wakes
   ```

Pass, all of:
- `tc_check summary` says `compactions=1 wakes=1`. A reload neither repeats the compaction nor sends a second wake.
- `tc_events` has at least two `session.start` lines (the mod started again after the touch).
- After the second `session.start`, one of these happens and not both: `recover.check` followed by `wake.submit`, or `compact.ok` followed by `wake.submit`. A `wake.dedupe` line is also fine: the second path found the wake already delivered.

In the try, the reload came 1.3 seconds after `compact.call`: events `session.start`, `recover.check`, `wake.submit` (no `compact.ok`: the first instance lost its call), one boundary, one wake, the agent said `WOKE-OK`.

Fail: two wakes, two compactions, or no wake at all.

## Part A2: a reload does not repeat a hint (must pass)

1. Fresh session. Set levels as in `test_hint_fires_once_per_level` steps 1 to 3 and let level 1 fire (`tc_check hints` shows `level 1`).
2. Touch the file: `echo "// reload $(date +%s)" >> "$TC_MOD/hooks/register.ts"`. Wait 10 seconds. `tc_events` shows a new `session.start`.
3. Run one more tool call: `tc_type "Run the shell command: echo after-reload. Then say done."; tc_wait_idle`.
4. Pass: `tc_check hints` still shows `level 1` once. The crossed levels are kept in the session state, so the reload loses nothing. The author did not run A2 by hand.

## Part B: resume (record what you see, no fixed result)

`$.state` belongs to a session. Whether a queued job or the crossed levels survive `claude --resume` depends on Claude Code. The documents of the project do not say it was tested.

1. Run `test_compact_waits_for_turn_end_and_wakes_with_note` up to the compaction, then stop the session at once: `tc_stop`. Or stop it while `when` is `idle` and a job is queued.
2. Resume in the same scratch repo: `tmux new-session -d -s sc-test-resume -x 200 -y 50 -c "$TC_REPO" "claude --plugin-dir '$TC_MOD' --setting-sources project,local --model haiku --resume $TC_SID"`.
3. Look at `tc_screen`, `tc_events`, `tc_check summary`.
4. Write down in the evidence table: was the job gone, run again, or woken. A second wake for the same cycle is a bug. Stop with `tmux kill-session -t =sc-test-resume`.

## Known gaps today

Each check below is expected to FAIL (the ideal result does not happen) until the next version. If one passes, update this file.

- K1, shared store. The levels are stored once per plugin, not once per session. A level command in one session changes every other session that runs the same plugin. Check: start a second session with the same copy, in another tmux session: `tmux new-session -d -s sc-test-b -x 200 -y 50 -c "$TC_REPO" "claude --plugin-dir '$TC_MOD' --setting-sources project,local --model haiku"`. In the first session type `/sctest levels 5k 6k hard off`. In `sc-test-b` type `/sctest` and read `tmux capture-pane -t =sc-test-b: -p`. Ideal: session b keeps the 14 defaults. Today: session b shows `5k` and `6k`. Remove the second session with `tmux kill-session -t =sc-test-b`. This is why the setup test copies the mod.
- K2, hints wait while only subagents work. A hint is added only to the result of a tool call by the main agent. A tool call inside a subagent gets none; the mod logs `hint.pending` with `why: "subagent tool"` and waits for the next main-agent tool result. Check: set levels just above the context, ask the main agent to start a background subagent that reads the three seed files, and to run no tool itself. Ideal: the main agent is told. Today: `tc_events` shows `hint.pending` and `tc_check hints` stays empty until the main agent runs a tool. `hint.pending` lines were seen by accident in a run of `test_compact_while_subagent_runs`; the full check was not run by the author.
- K3, no hint without a tool call. A turn that only writes text crosses a level and no hint comes until the next tool result. Same code path as K2.
- K4, Esc starts a queued compaction. Reported in live use: when a compaction is queued and you press Esc to stop the running turn, the interrupt can raise the idle event, and the compaction starts at once. Check: ask for a long text (`Write a story of 1200 words, no tools`), type `/sctest now test` while it writes, press Esc (`tc_keys Escape`), and read `tc_events`. Ideal: the job waits for the end of a normal turn. Today: `compact.call` may follow the Esc. Not reproduced by the author.
- K5, the forced compaction at the hard line has a unit test only in the published notes. See `test_forced_compaction_at_hard_level` for a hand check.

## Evidence to keep

`tc_events` and `tc_check summary` for A and A2, the notes of B, the screen text of each K check.

## Cleanup

`tc_stop`, and kill any extra tmux session by its exact name. If you edited `$TC_MOD/hooks/register.ts` by the touch, the copy is still valid, you can keep using it.

## Based on

`hooks/register.ts` lines 4-9 and 96 (job phase and crossed levels live in `$.state`), 177-185 (`recover`), 136-143 (`wake`: `meta.delivered` makes one wake per cycle), 269-286 (session start: restores the job, rearms the deadline), 317-332 (`hint.pending`), 346-351 (idle event). Bench scenario V3-B4 (touch the file after `compact.call`: one wake, one compaction, two `session.start`). K4 comes from a live session report, not from the bench.

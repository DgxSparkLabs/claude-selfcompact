---
name: test_compact_while_subagent_runs
description: Run this to check that a compaction with when asap starts right after the main turn ends even while a background subagent still runs, and that the subagent's result still arrives afterwards. Run it after any change to the trigger code or the when option.
---

# test_compact_while_subagent_runs

Time: about 3 minutes (the subagent sleeps 90 seconds). Cost: a few small haiku turns.

## Needs

`test_setup_isolated` done. A fresh session: `tc_stop; tc_fresh; tc_start` (run `tc_stop` only if a session is running).

## Steps

1. Send this prompt in one message. The subagent must sleep in Python, in the foreground. Haiku ends the subagent at once if it runs a shell `sleep` in the background:
   ```
   tc_type "Start ONE background subagent (Agent tool, run_in_background true). Its only job: run the shell command \`python3 -c 'import time; time.sleep(90); print(1)'\` in the foreground (do NOT background it, do NOT use shell sleep) and then reply with the word FINISHED-SUB. Right after starting it, call the self_compact tool with when 'asap' and note 'bench: busy test; a background subagent runs; after the compaction say WOKE-OK'. Then reply with the single word started."
   ```
2. Watch for 100 seconds. The screen shows the subagent as running (`← 1 agent` in the footer):
   ```
   for i in $(seq 30); do sleep 5; tc_events | tail -1; done
   ```
3. Wait for the end, then collect:
   ```
   sleep 20; tc_wait_idle 120
   tc_events
   tc_check summary
   tc_check wakes
   tc_check users | cut -c1-120
   tc_event job.queued
   ```

## Pass / fail

Pass, all of:
- `tc_event job.queued` shows `"when":"asap"`.
- `compact.ok` is logged about 10 to 20 seconds after `job.queued`, long BEFORE the subagent ends (the try saw 80 seconds before the notice).
- `tc_check summary` says `compactions=1 wakes=1`.
- After the compaction, a `<task-notification>` or agent-message row arrives in `tc_check users` (the subagent's result), and the agent answers with `FINISHED-SUB` or the result. The result is delivered after the compaction as without one.
- The wake text contains the sentence "A background agent may still be running" (`tc_check wakes`).

Fail: the compaction waits until the subagent ends (the idle event does not come while a subagent runs; that is why `asap` does not wait for idle), two wakes, or the subagent result never arrives.

## Related: after_agents and idle

`when: after_agents` waits until `$.agent.list()` shows no running agent (event `compact.wait_agents`). `when: idle` waits for the idle event, which does not come while a subagent runs. Both paths are in the code but the automated bench did not run them. To try one: replace `'asap'` in the prompt by `'after_agents'`. Expected: `compact.wait_agents` events, then `compact.call` about 2 seconds after the subagent ends. The author did not run this by hand.

## Evidence to keep

`tc_events` output with the clock values, `tc_check summary`, a screenshot of the footer showing the running agent after `compact.ok`.

## Cleanup

`tc_stop`.

## Based on

`hooks/register.ts` lines 4-5 (v0.4: asap needs no idle), 125-127 (`agentsRunning`), 148-152 (`after_agents` wait), 200-206 (`onTurnEnd`: main agent only for asap), 136-143 (wake text). Bench scenario V4-BUSY. The reasons for the design are in the busy-compaction findings of the project (compaction is accepted while a subagent runs, 3 of 3 tries; the subagent keeps running; its notice still starts a turn).

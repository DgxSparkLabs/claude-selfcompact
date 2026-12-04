---
name: test_fourth_compaction_in_hour_refused
description: Run this to check the cap of 3 self-compactions per hour. The first three go through, the fourth call of self_compact is refused with a message. Run it after any change to the job queue or the cap.
---

# test_fourth_compaction_in_hour_refused

Time: about 3 minutes. Cost: four small haiku turns and three compactions.

## Needs

`test_setup_isolated` done. A FRESH session so the count starts at zero: `tc_stop; tc_fresh; tc_start` (run `tc_stop` only if a session is running). The count lives in the session state, so a new session starts again at zero. That is a known limit (see `test_reload_and_resume`).

## Steps

1. Run the helper. It asks for a self-compaction four times, one by one. Before each ask it waits for the session to be idle. After asks 1 to 3 it waits for the wake:
   ```
   bash tests/test_fourth_compaction_in_hour_refused/four_cycles.sh
   ```
   It prints `cycle N: wakes=N` after each cycle. Total run time is 2 to 3 minutes.
2. Evidence:
   ```
   tc_check summary
   tc_check results | grep Refused
   tc_events | grep -c compact.ok
   tc_event job.refused.cap
   ```

## Pass / fail

Pass, all of:
- `tc_check summary` says `compactions=3 wakes=3` and `refused tool results: 1`.
- The refused tool result reads `Refused: 3 self-compactions in the last hour already. Work on, and compact later.`
- `tc_events | grep -c compact.ok` prints `3`. `tc_event job.refused.cap` prints one event with `"n":3`.
- After the fourth ask the agent reports the refusal in its own words. No compaction starts for it.

Fail: a fourth compaction runs, the refusal text is missing, or fewer than three compactions finish (look for `job.dropped` in `tc_events`).

## What was seen when this was written

Bench scenario V4-B12 on Claude Code 2.1.336 with haiku: 3 wakes, 3 compactions, 1 refusal, cap event logged.

## Evidence to keep

The four outputs of step 2.

## Cleanup

`tc_stop`. To test the cap again you need a fresh session (`tc_fresh`). Waiting an hour does not reset anything you can see in a short test.

## Based on

`hooks/register.ts` line 18 (`MAX_PER_HOUR = 3`), lines 250-265 (`queueJob`: refusal text and the `job.refused.cap` event; timestamps kept in the session state key `META`). Automated bench scenarios V4-B12 and V3-B12.

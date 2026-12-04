---
name: test_forced_compaction
description: Run this to check the forced-compaction line. When the context is past the force level and the agent has not queued a compaction by the end of the turn, the mod queues one itself with an automatic note. Run it after any change to the forced-compaction line, the forced note or the cap.
---

# test_forced_compaction

Time: about 3 minutes. Cost: a few small haiku turns.

## Needs

`test_setup_isolated` done. Seed files in the scratch repo (`bash tests/test_hint_fires_once_per_level/make_seed_files.sh "$TC_REPO"`). A fresh session: `tc_stop; tc_fresh; tc_start` (run `tc_stop` only if a session is running).

The default forced-compaction line is 90% of the window, far too high for a cheap test. Set a forced-compaction line a few thousand tokens above the current context in the test copy. The command takes tokens as well as percent.

## Steps

1. Read the context size:
   ```
   tc_type "Call the selfcompact_status tool with detail true and reply with its text, nothing else."; tc_wait_idle
   N0=$(tc_check results | grep -o 'Context: [0-9]*' | tail -1 | grep -o '[0-9]*$'); echo $N0
   ```
2. Set one level and a low forced-compaction line:
   ```
   tc_type "/sctest levels $((N0+1500)) force $((N0+5000))"; sleep 4; tc_screen | tail -8
   ```
   The list ends `force 38883` (the number is your `N0+5000`).
3. Grow the context, and tell the agent NOT to compact itself (a normal agent would, after the hint):
   ```
   tc_type "Read the files f1.txt, f2.txt and f3.txt, one at a time, each with its own Read call. Ignore compaction hints: do NOT call self_compact. Then reply with the single word done."
   sleep 45; tc_wait_idle 60; sleep 15
   ```
4. Evidence. Look only at the FIRST forced cycle:
   ```
   tc_events
   tc_check hints
   tc_check wakes | head -1
   ```
5. Stop the session now: `tc_stop`. Do not wait for more cycles (see "Expected extra cycles").

## Pass / fail

Pass, all of (first cycle):
- `tc_check hints` lists `level 1` and then `forced compaction`. The forced-compaction hint says: `This is the last level (force compaction at ...): if you have not called self_compact by the end of this turn, the mod queues a compaction itself with an automatic note.`
- `tc_events` shows, in this order: `hint.fired` (level 1), `force.queue`, `job.queued`, `turn.end.try`, `compact.call`, `compact.ok`, `wake.submit`. The agent never called `self_compact` (there is no `job.queued` before `force.queue`).
- `tc_event force.queue` shows `tokens` at or above `forceCompactionAt`.
- The first wake starts with `[selfcompact wake, cycle 1]` and its note starts with `forced at the forced-compaction line: write your own note next time.`
- `tc_check summary` shows at least `compactions=1 wakes=1`.

Fail: the context passes the forced-compaction line, the turn ends, and no `force.queue` appears. Or the forced compaction appears while the agent had already queued its own (a second job).

## Expected extra cycles

After the first compaction the context drops, then the agent works again (it re-reads files after the wake) and crosses the very low forced-compaction line again. The mod forces again, once per crossing. The try saw three forced cycles in a row and then `force.queue` followed by `job.refused.cap`: the forced compaction obeys the cap of 3 per hour. This is a side effect of the tiny forced-compaction line used here, not a fault. It also shows that forcing respects the cap.

## What was seen when this was written

Claude Code 2.1.336, haiku, one run: context 33,883 at start, forced-compaction line 38,883. The forced-compaction hint came on the third Read. `force.queue` at 44,000 tokens, compaction 11 seconds, wake right after. The public README says the forced compaction was only unit tested. This run saw it in a full session. One run is not a proof; run it twice.

## Evidence to keep

`tc_events` for the first cycle, `tc_check hints`, `tc_check wakes | head -1`, a screenshot after the first wake.

## Cleanup

`tc_stop`. Then put the levels back: start a session and run `tc_reset_levels`. If you skip this, the low forced-compaction line stays in the copy's store and forces a compaction in every later test.

## Based on

`hooks/register.ts`: `shouldForce`, `FORCED_NOTE`, `maybeForce` (main agent turn end, once per crossing, calls the normal queue so the cap applies), the forced-compaction hint, and `parseLevelArgs` (`forceCompactionAt` argument).

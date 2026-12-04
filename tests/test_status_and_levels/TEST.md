---
name: test_status_and_levels
description: Run this to check the status tool, the /selfcompact command, and the level settings in percent, in tokens, and mixed. Run it after any change to level parsing, the status text or the command.
---

# test_status_and_levels

Time: about 3 minutes. Cost: one small haiku turn. The level parser also has a unit test that needs no session (see the last section).

In the test copy the command is `/sctest` (see `test_setup_isolated`).

## Needs

`test_setup_isolated` done and the session started. The level changes touch the copy's own store only.

## Steps

0. Reset the levels of the test copy to the defaults. The copy keeps its levels between sessions and between tests, so an earlier test may have left others. In a brand-new setup this step changes nothing:
   ```
   tc_type "/sctest levels 27% 34% 42% 50% 55% 60% 65% 70% 78% 80% 82% 84% 86% 90% force 90%"; sleep 4
   ```
1. Show the state: `tc_type "/sctest"; sleep 4; tc_screen`.
2. Set a mix of percent and tokens, with a name:
   ```
   tc_type "/sctest levels early=40% 180k 80%"; sleep 4; tc_screen
   ```
3. Set the forced-compaction line, then turn it off:
   ```
   tc_type "/sctest levels 40% 80% force 95%"; sleep 4; tc_screen
   tc_type "/sctest levels force off"; sleep 4; tc_screen
   ```
4. Give a bad value:
   ```
   tc_type "/sctest levels 40x"; sleep 4; tc_screen
   ```
5. Ask the agent for the status tool answer:
   ```
   tc_type "Call the selfcompact_status tool with detail true and reply with its text, nothing else."
   tc_wait_idle
   tc_check results | tail -1
   ```

## Pass / fail

Pass, all of:
- Step 1 (after step 0): `/sctest levels ...` answers a line like `ctx 34k/1000k (3%) · next: level 1 at 27% (270k) · forced compact at 900k`, then `Levels: level 1 27% = 270k, ... level 14 90% = 900k`. A bare `/sctest` answers only the first line (one short line, no level list). `/sctest status all` adds every level, the hints fired and the job.
- Step 2: `Levels: level 1 180k = 18%, early 40% = 400k, level 3 80% = 800k`. Percent levels show their tokens, token levels show their percent. Levels are sorted by size and numbered by rank. The named level keeps its name `early`. The forced-compaction line is unchanged by this command. The status line before it reads `next: level 1 at 180k`.
- Step 3: after `force 95%` the status line shows `· forced compact at 950k`; the levels are now `level 1 40% = 400k, level 2 80% = 800k`. After `force off` the levels stay, and the status line no longer shows `· forced compact at ...`.
- Step 4: the first line of the answer is `Could not read that. Use e.g. /selfcompact levels 40% 180k 80% [force 90%|off]; a level is a number with k, m or %.` The old levels stay.
- Step 5: with `detail true` the status tool text has these lines in this order: `Context: ... of ... tokens (N%).`, `Levels: ...`, `Hints fired: ...`, `Next level: ...`, `Force compaction at: ...`, `Queued job: ...`. With the forced-compaction line off, the line reads `Force compaction at: off.` Without `detail true` the tool answers two short lines (context and next level; forced-compaction line), plus a queued-job line only when a job is queued.

Fail: a missing line, a wrong token or percent conversion, levels not sorted, or a bad value changing the levels.

## Detail to check by hand

Levels are kept across sessions in the store. To see it: `tc_stop; tc_fresh; tc_start`, then `tc_type "/sctest"; sleep 4; tc_screen`. The list is the one from step 3 (`level 1 40% = 400k, level 2 80% = 800k; force off`), not the 14 defaults. This was seen when writing: an earlier test's levels showed up in the next session. The test copy holds it in its own store file, so the real mod keeps its levels. (`tc_fresh` makes a new session id; the store is not tied to the id.)

## Unit test without a session

```
claude plugin test <clone>
```
It runs `hooks/levels.test.ts` (level parsing, resolving, crossing, status text). Pass: no failure. This command was not run by the author for this document.

## Evidence to keep

The screen text of steps 1 to 5 (`tc_screen` into a file) and the status tool text.

## Cleanup

`tc_stop`.

## Based on

`hooks/register.ts`: `parseAt`, `atTokens`, `parseLevelArgs` (`name=40%`, `force`), `statusReport`, the meter text, the `/selfcompact levels` command (error text, list text).

Steps 1 to 4 were run by hand on Claude Code 2.1.336 while writing this file; the outputs above are what the screen showed.

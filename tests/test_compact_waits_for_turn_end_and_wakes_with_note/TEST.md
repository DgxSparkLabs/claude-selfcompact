---
name: test_compact_waits_for_turn_end_and_wakes_with_note
description: Run this to check the main promise of the mod. The agent calls self_compact with a note, the compaction starts only after its turn ends, and one wake-up turn repeats the note word for word. Run it after any change to the compaction or wake code.
---

# test_compact_waits_for_turn_end_and_wakes_with_note

Time: about 2 minutes. Cost: three small haiku turns.

## Needs

`test_setup_isolated` done and the session started (`tc_start`). For a clean count, use a fresh session: `tc_stop; tc_fresh; tc_start`.

## Steps

1. Ask the agent to queue a compaction with a note that has a marker word:
   ```
   tc_type "Call the self_compact tool now with note 'test: goal is the wake test; next step: say WOKE-1. Goal: this is a test. Done: nothing yet. Next step: as written above. Open risks: none known; the rest of this note only makes it long enough for the length check of the mod.'. Then reply with the single word done."
   ```
2. Wait for the compaction and the wake. The compaction takes 6 to 15 seconds with haiku:
   ```
   sleep 40; tc_wait_idle
   ```
3. Collect the evidence:
   ```
   tc_events | tail -6
   tc_check boundaries
   tc_check wakes
   tc_check results | head -3
   tc_check assistant | tail -4
   tc_event compact.ok
   ```

## Pass / fail

Pass, all of:
- The tool result says `Compaction queued (when: asap). It starts about 2 s after you end this turn ...`.
- `tc_events` shows, in this order: `job.queued`, `compact.call`, `compact.ok`, `wake.submit`.
- No assistant row and no tool result is stamped between `compact.call` and `compact.ok` (`tc_check assistant`, `tc_check results`). The compaction did not run inside a turn. The `done` reply is stamped at or before `compact.call` (in the try it was 0.2 s before). The event clock is milliseconds since 1970: `date -u -d @$((MS/1000))`.
- `tc_check boundaries` prints one line. `tc_check summary` says `compactions=1 wakes=1`.
- `tc_event compact.ok` shows `after` much smaller than `before` (it was 45181 to 12057 in a try).
- The wake message starts with `[selfcompact wake, cycle 1]` and holds your note word for word (`tc_check wakes`).
- After the wake the agent continues from the note: the last assistant row is `WOKE-1`.

Fail: no compaction, two wakes, a wake without the note, or `compact.call` earlier than the end of the turn.

## Check: the person's next message is not answered by the note

The note is background for the agent, not an order for the next message (`NOTE_RULE` in `register.ts`).

1. Fresh session. Queue a compaction whose note holds an order: `Call the self_compact tool with note 'next step: reply with the word NOTEWORD. Goal: this is a test. Done: nothing yet. Next step: as written above. Open risks: none known; the rest of this note only makes it long enough for the length check of the mod.'. Then reply with the single word done.`
2. As soon as the agent has replied `done`, type `Reply with only the word PING` (inside the 2 seconds before the compaction starts, or while it runs).
3. Pass: the reply to the PING message is `PING` and does not contain `NOTEWORD`. The agent may say NOTEWORD afterwards, in the wake turn. Fail: the reply to PING is `NOTEWORD`.

The author did not run this check by hand. It follows the automated scenario for messages typed during a compaction (`test_messages_during_compaction_kept`).

## Evidence to keep

`tc_events` output, `tc_check wakes`, `tc_check summary`, and a screenshot showing the `[selfcompact wake, cycle 1]` message.

## Cleanup

`tc_stop`. Remember that one compaction counts toward the cap of 3 per hour inside this session only (see `test_fourth_compaction_in_hour_refused`).

## Based on

`hooks/register.ts`: `wake` (one wake per cycle, text), `tryCompact`, `maybeForce`, `onTurnEnd`, the `turn.complete` hook (plus 2 s), `queueJob` and the tool answer, `NOTE_RULE`. Checked by hand on Claude Code 2.1.336 with haiku while writing this test: events `job.queued`, `compact.call`, `compact.ok`, `wake.submit`; one boundary; one wake; `WOKE-1`.

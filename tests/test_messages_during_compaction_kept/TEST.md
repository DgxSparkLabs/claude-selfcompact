---
name: test_messages_during_compaction_kept
description: Run this to check that messages a person types while the session compacts are neither lost nor merged, arrive in order, and each gets its own answer. Run it after any change to the compaction, wake or prompt code.
---

# test_messages_during_compaction_kept

Time: about 1.5 minutes. Cost: four small haiku turns.

## Needs

`test_setup_isolated` done. A fresh session: `tc_stop; tc_fresh; tc_start` (run `tc_stop` only if a session is running). The session must be idle (`tc_wait_idle`). Text typed while a turn runs merges into that turn, so never type the two test messages during a running turn on purpose. The helper types them only after the compaction has started.

## Steps

1. Run the helper. It asks for a compaction, polls the event log every 0.1 s, and the moment `compact.call` appears it types two messages 0.3 s apart:
   ```
   bash tests/test_messages_during_compaction_kept/type_during_compaction.sh
   ```
2. Wait about 30 seconds: `sleep 30; tc_wait_idle`.
3. Evidence:
   ```
   tc_check users
   tc_check assistant
   tc_check summary
   tc_events
   ```

## Pass / fail

Pass, all of:
- `tc_check users` lists `B5-MSG-1` and `B5-MSG-2` as two separate rows, in this order. Neither is lost, neither is joined to the other or to the wake message.
- Each message has its own answer after its row: `one` after message 1, `two` after message 2 (`tc_check assistant`). The reply `two` is not given inside the answer to message 1.
- `tc_check summary` says `compactions=1 wakes=1`.
- The two messages are stamped after the compaction ends (about 6 to 8 seconds after you typed them). That is normal: the engine holds them until the compaction is done. It is not a loss.
- `tc_events` shows `compact.call`, `compact.ok`, `wake.submit` once each.

Fail: a message missing, order swapped, one answer for both, a second compaction or a second wake.

## What was seen when this was written

Claude Code 2.1.336, haiku: both messages arrived in order, answered `one` and `two`, then the wake turn ran. The mod does not hook the prompt event, so it never holds a person's message (comment at the top of `register.ts`).

## Evidence to keep

The `tc_check users` and `tc_check assistant` output and a terminal screenshot taken after step 2.

## Cleanup

`tc_stop`.

## Based on

`hooks/register.ts` lines 4-9 (no hook on a person's message; one wake per cycle), 136-143 (wake text: "If a message from the person arrived after the compaction, answer it first"), 22 (`NOTE_RULE`). The automated bench scenarios V4-B5 and V3-B5 type the same two messages after `compact.call` and check order, replies, one compaction and one wake.

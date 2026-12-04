#!/usr/bin/env bash
# Usage: type_during_compaction.sh   (env.sh sourced, session idle)
# Queues a compaction, waits until the mod logs compact.call, then types two messages 0.3 s apart.
. "$(dirname "$0")/../test_setup_isolated/env.sh"
tc_type "Call the self_compact tool now with note 'bench: goal is the bench; next step: check the queue. Goal: this is a test. Done: nothing yet. Next step: as written above. Open risks: none known; the rest of this note only makes it long enough for the length check of the mod.'. Then reply with the single word done."
for _ in $(seq 1200); do tc_events | grep -q ' compact.call$' && break; sleep 0.1; done      # up to 120 s, polled every 0.1 s
tc_events | grep -q ' compact.call$' || { echo "driver: the mod never logged compact.call; messages not typed"; exit 1; }
date -u +"typed at %H:%M:%S"
tc_type "B5-MSG-1: reply with only the word one"; sleep 0.3
tc_type "B5-MSG-2: reply with only the word two"
echo "typed both; wait about 30 s, then collect the evidence"

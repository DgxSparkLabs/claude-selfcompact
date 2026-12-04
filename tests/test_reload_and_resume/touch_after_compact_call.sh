#!/usr/bin/env bash
# Usage: touch_after_compact_call.sh   (env.sh sourced, fresh idle session)
# Asks for a compaction. The moment the mod logs compact.call, it appends a comment to the copy's register.ts.
# Claude Code reloads the mod when that file changes. The reload happens while the compaction runs.
. "$(dirname "$0")/../test_setup_isolated/env.sh"
tc_type "Call the self_compact tool now with note 'bench: reload test; next step: say WOKE-OK. Goal: this is a test. Done: nothing yet. Next step: as written above. Open risks: none known; the rest of this note only makes it long enough for the length check of the mod.'. Then reply with the single word done."
for _ in $(seq 1200); do tc_events | grep -q ' compact.call$' && break; sleep 0.1; done
tc_events | grep -q ' compact.call$' || { echo "driver: the mod never logged compact.call; nothing touched"; exit 1; }
echo "// reload $(date +%s)" >> "$TC_MOD/hooks/register.ts"
echo "touched register.ts at $(date -u +%H:%M:%S); wait about 60 s, then collect the evidence"

#!/usr/bin/env bash
# Usage: four_cycles.sh   (env.sh sourced, FRESH session so the count starts at 0)
# Asks for four self-compactions, one after the other. Waits for each wake before the next ask.
. "$(dirname "$0")/../test_setup_isolated/env.sh"
for i in 1 2 3 4; do
  [ "$i" -eq 1 ] || tc_wait_idle 120 || { echo "driver: session never idle before cycle $i"; exit 1; }
  tc_type "Call the self_compact tool now with note 'bench cycle $i: say WOKE-$i after. Goal: this is a test. Done: nothing yet. Next step: as written above. Open risks: none known; the rest of this note only makes it long enough for the length check of the mod.'. Then reply with the single word done."
  for _ in $(seq 70); do
    if [ "$i" -lt 4 ] && [ "$(tc_check wakes 2>/dev/null | wc -l)" -ge "$i" ]; then break; fi
    if [ "$i" -eq 4 ] && tc_check results 2>/dev/null | grep -q 'Refused'; then break; fi
    sleep 2
  done
  echo "cycle $i: wakes=$(tc_check wakes 2>/dev/null | wc -l)"
  sleep 8
done

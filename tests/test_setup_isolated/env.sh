# Source this in every new shell: `export TC_ROOT=<path printed by setup.sh>; . <this file>`. Gives the helper functions used by every test.
: "${TC_ROOT:?set TC_ROOT first}"
TC_MOD="$TC_ROOT/mod"; TC_REPO="$TC_ROOT/repo"; TC_LOGDIR="$TC_ROOT/log"
TC_HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$TC_ROOT/sid" ] || cat /proc/sys/kernel/random/uuid > "$TC_ROOT/sid"   # kept in a file: every new shell sees the same ids
TC_SID="$(cat "$TC_ROOT/sid")"
TC_NAME="sc-test-$(basename "$TC_ROOT" | sed 's/[^A-Za-z0-9]/-/g')"
TC_SLUG="$(printf '%s' "$TC_REPO" | sed 's/[^A-Za-z0-9]/-/g')"
TC_TRANSCRIPT="$HOME/.claude/projects/$TC_SLUG/$TC_SID.jsonl"
TC_MODEL="${TC_MODEL:-haiku}"
tc_screen() { tmux capture-pane -t "=$TC_NAME:" -p; }
tc_keys()   { tmux send-keys -t "=$TC_NAME:" "$@"; }
tc_type()   {                                                       # type one message and send it; sends Enter again if the text is still in the input line
  tc_keys -l "$1"; sleep 0.4; tc_keys Enter
  for _ in 1 2 3; do sleep 1.5; tc_screen | grep '^❯' | tail -1 | grep -qF "${1:0:25}" || return 0; tc_keys Enter; done; return 0
}
tc_start()  {                                                       # start the session and answer the trust question
  tmux new-session -d -s "$TC_NAME" -x 200 -y 50 -c "$TC_REPO" \
    "DISABLE_AUTOUPDATER=1 claude --plugin-dir '$TC_MOD' --setting-sources project,local --model $TC_MODEL --session-id $TC_SID $*"
  for _ in $(seq 60); do
    s="$(tc_screen)"
    if printf '%s' "$s" | grep -qi 'trust this folder'; then
      for _ in 1 2 3 4 5 6; do tc_screen | grep -q '^ *❯ *Yes, I trust' && break; tc_keys Down; sleep 0.7; done
      tc_keys Enter; sleep 2; continue
    fi
    printf '%s' "$s" | grep -q '❯' && return 0
    sleep 1
  done
  echo "claude did not reach the prompt"; tc_screen; return 1
}
tc_idle() {                                                         # idle = no "esc to interrupt" and transcript quiet for 4 s
  tc_screen | grep -q 'esc to interrupt' && return 1
  [ -f "$TC_TRANSCRIPT" ] || return 0
  [ $(( $(date +%s) - $(stat -c %Y "$TC_TRANSCRIPT") )) -gt 4 ]
}
tc_wait_idle() { sleep 3; for _ in $(seq "${1:-120}"); do [ -f "$TC_TRANSCRIPT" ] && tc_idle && { sleep 2; tc_idle && return 0; }; sleep 1; done; return 1; }   # call it right after tc_type
tc_logdir() {                                                       # 0.6 logs into the session scratchpad: find the folder of THIS session by its id
  local d
  for d in /tmp/claude-*/*/*/scratchpad/selfcompact-log; do
    [ -d "$d" ] || continue
    if grep -lq "$TC_SID" "$d"/*session.start.json 2>/dev/null; then echo "$d"; return 0; fi
  done
  return 1
}
tc_events() { local d; d=$(tc_logdir) || return 0; ls "$d" | sed -E 's/^([0-9]+)-[0-9]+-[a-z0-9]+-(.*)\.json$/\1 \2/'; }   # "<ms clock> <event kind>" in time order
tc_event()  { local d f; d=$(tc_logdir) || return 0; for f in "$d"/*-"$1".json; do [ -f "$f" ] && cat "$f" && echo; done; return 0; }   # full JSON of one kind
tc_check()  { python3 -I "$TC_HERE/../test_setup_isolated/transcript.py" "$TC_TRANSCRIPT" "$@"; }
tc_fresh()  { cat /proc/sys/kernel/random/uuid > "$TC_ROOT/sid"; TC_SID="$(cat "$TC_ROOT/sid")"; TC_TRANSCRIPT="$HOME/.claude/projects/$TC_SLUG/$TC_SID.jsonl"; return 0; }   # new session id; a new session gets its own scratchpad, so its event log starts empty
tc_reset_levels() { tc_type "/sctest levels 27% 34% 42% 50% 55% 60% 65% 70% 78% 80% 82% 84% 86% 90% force 90%"; sleep 4; }   # put the copy's levels back to the defaults; run it after any test that set its own
tc_stop()   { tmux kill-session -t "=$TC_NAME"; }                    # exact name only

#!/usr/bin/env bash
# Real-session check. One command, no person needed:  bash tests/real_session_check.sh [output folder]
# It starts Claude Code in tmux with an isolated copy of the mod and a scratch project, sends the keys,
# reads the screen, asserts the expected text, saves a picture of every checked step and one recording of
# the run, cleans up, prints the output folder, and exits 0 (all steps passed) or 1.
# Needs: tmux, python3, claude, and ANTHROPIC_API_KEY (or CLAUDE_CONFIG_DIR set to a scratch folder). It refuses to run on your own ~/.claude.
# config folder (nothing of yours is read or written). Without it the run uses your own Claude config and removes its one
# settings entry at the end (the /config edit is saved in your user settings). console2svg makes the pictures; without it only
# the text and asciicast files are written (the pictures can be rendered later from the .cast files).
# Cost: about ten small model turns. Model: CHECK_MODEL (default haiku), switched to CHECK_MODEL2 (default sonnet).
# Model id patterns used in the scratch project file: CHECK_GLOB (default claude-haiku*), CHECK_GLOB2 (claude-sonnet*).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(cd "$HERE/.." && pwd)"
CHECK_MODEL="${CHECK_MODEL:-haiku}"; CHECK_MODEL2="${CHECK_MODEL2:-sonnet}"
CHECK_GLOB="${CHECK_GLOB:-claude-haiku*}"; CHECK_GLOB2="${CHECK_GLOB2:-claude-sonnet*}"

for need in claude tmux python3; do command -v "$need" >/dev/null || { echo "skipped: $need not found"; exit 0; }; done
if [ -z "${ANTHROPIC_API_KEY:-}" ] && [ ! -f "$HOME/.claude/.credentials.json" ]; then echo "skipped: no ANTHROPIC_API_KEY and no Claude login"; exit 0; fi

if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
  CLAUDE_CONFIG_DIR="$(mktemp -d "${TMPDIR:-/tmp}/sc-check-config.XXXXXX")"; export CLAUDE_CONFIG_DIR
  python3 - "$CLAUDE_CONFIG_DIR" <<'PY'
import json, os, sys
d = sys.argv[1]
key = os.environ.get("ANTHROPIC_API_KEY", "")
json.dump({"hasCompletedOnboarding": True, "theme": "dark", "customApiKeyResponses": {"approved": [key[-20:]], "rejected": []}}, open(os.path.join(d, ".claude.json"), "w"))
PY
  SCRATCH_CONFIG="$CLAUDE_CONFIG_DIR"
else
  SCRATCH_CONFIG=""
fi
OUT="${1:-$(mktemp -d "${TMPDIR:-/tmp}/sc-check-out.XXXXXX")}"; mkdir -p "$OUT/steps" "$OUT/frames"
LOG="$OUT/run.log"; : > "$LOG"
SETUP="$(bash "$HERE/test_setup_isolated/setup.sh" "$SRC" 2>&1)" || { echo "$SETUP"; echo "FAIL: setup"; exit 1; }
export TC_ROOT="$(printf '%s\n' "$SETUP" | sed -n 's/^TC_ROOT=//p')"
[ -d "$TC_ROOT" ] || { echo "$SETUP"; echo "FAIL: setup printed no TC_ROOT"; exit 1; }
SOCK="sc-check-$$"
tmux() { command tmux -L "$SOCK" "$@"; }
# shellcheck disable=SC1091
. "$HERE/test_setup_isolated/env.sh"
mkdir -p "$TC_REPO/.claude"

# the copy has other names; the pictures show the real ones. Scratch paths become ~/demo. Account and usage lines are dropped.
shot() { tmux capture-pane -t "=$TC_NAME:" -e -p | sed -e 's|/tmp/sc-test\.[A-Za-z0-9]*/repo|~/demo|g; s|/sctest|/selfcompact|g; s|selfcompact-test|selfcompact|g; s|mcp__selfcompact-test__|mcp__selfcompact__|g' | grep -v 'weekly limit\|/usage-credits\|Claude Ultra'; }
plain() { shot | sed 's/\x1b\[[0-9;]*m//g'; }

start() {
  tmux new-session -d -s "$TC_NAME" -x 112 -y 30 -c "$TC_REPO" "DISABLE_AUTOUPDATER=1 claude --plugin-dir '$TC_MOD' --model $CHECK_MODEL --session-id $TC_SID" \; set -g focus-events on || return 1
  local s
  for _ in $(seq 90); do
    s="$(tc_screen)"
    if printf '%s' "$s" | grep -qi 'trust this folder'; then
      for _ in 1 2 3 4 5 6; do tc_screen | grep -q '^ *❯ *Yes, I trust' && break; tc_keys Down; sleep 0.7; done
      tc_keys Enter; sleep 2; continue
    fi
    if printf '%s' "$s" | grep -qi 'use this API key'; then tc_keys Up; sleep 0.5; tc_keys Enter; sleep 2; continue; fi
    printf '%s' "$s" | grep -q '❯' && return 0
    sleep 1
  done
  return 1
}

# recording: one frame every 0.5 s until the stop file appears
sampler() { local i=0 t0; t0=$(date +%s.%N); while [ ! -f "$OUT/frames/stop" ]; do shot > "$OUT/frames/f_$(printf %05d $i).ans" 2>/dev/null; date +%s.%N | awk -v t0="$t0" '{printf "%.2f", $1-t0}' > "$OUT/frames/f_$(printf %05d $i).t"; i=$((i+1)); sleep 0.5; done; }

N=0; FAILS=0; : > "$OUT/summary.txt"
# step NAME TEXT...  : wait up to STEP_WAIT seconds (default 20) for every TEXT (fixed text) to appear on the screen,
# then save the screen as step NN-NAME and report PASS or FAIL with the missing texts
step() {
  local name="$1"; shift; N=$((N+1)); local id; id="$(printf %02d "$N")-$name"
  local miss want t=0
  while :; do
    shot > "$OUT/steps/$id.ans"; sed 's/\x1b\[[0-9;]*m//g' "$OUT/steps/$id.ans" > "$OUT/steps/$id.txt"
    miss=""; for want in "$@"; do grep -qF -- "$want" "$OUT/steps/$id.txt" || miss="$miss [$want]"; done
    [ -z "$miss" ] && break; t=$((t+1)); [ "$t" -ge "${STEP_WAIT:-20}" ] && break; sleep 1
  done
  if [ -z "$miss" ]; then echo "PASS $id" | tee -a "$OUT/summary.txt"; else echo "FAIL $id: missing$miss" | tee -a "$OUT/summary.txt"; FAILS=$((FAILS+1)); fi
}
ask()  { tc_type "$1"; tc_wait_idle 120 || echo "note: session did not go idle after: $1" >> "$LOG"; sleep 1; }
cmd()  { tc_type "$1"; sleep "${2:-4}"; }

# /config, /effort and /model save their choice in the user settings file (pluginConfigs, effortLevel, model). When the run uses your
# own Claude config, those three keys are put back as they were at the start, so a run leaves no trace there.
# (With ANTHROPIC_API_KEY set the run uses a scratch config folder and your settings are never touched.)
case "${CLAUDE_CONFIG_DIR:-}" in
  ""|"$HOME/.claude"|"$HOME/.claude/") echo "refused: this check changes Claude Code settings (/config, /effort, /model). It runs only with a scratch config folder: set ANTHROPIC_API_KEY (the script then makes one) or CLAUDE_CONFIG_DIR to a scratch folder. Your own ~/.claude is never used."; exit 2;;
esac
SETTINGS="$CLAUDE_CONFIG_DIR/settings.json"
SNAP="$OUT/.settings-snapshot.json"
settings_keys() { python3 - "$SETTINGS" "$SNAP" "$1" <<'PY'
import json, os, sys
path, snap, mode = sys.argv[1:4]
KEYS = ["pluginConfigs", "effortLevel", "model"]
try:
    cur = json.load(open(path))
except Exception:
    sys.exit(0)
if mode == "save":
    json.dump({k: cur[k] for k in KEYS if k in cur}, open(snap, "w"))
elif os.path.exists(snap):
    old = json.load(open(snap))
    changed = False
    for k in KEYS:
        if cur.get(k) != old.get(k):
            changed = True
            if k in old:
                cur[k] = old[k]
            else:
                cur.pop(k, None)
    if changed:
        json.dump(cur, open(path, "w"), indent=2)
        open(path, "a").write("\n")
PY
}
scrub_settings() { [ -f "$SETTINGS" ] && settings_keys restore; return 0; }

cleanup() {
  touch "$OUT/frames/stop"; sleep 1
  tmux kill-server >/dev/null 2>&1
  scrub_settings
  [ -n "$SCRATCH_CONFIG" ] && python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$SCRATCH_CONFIG"
  python3 - "$TC_ROOT" <<'PY'
import shutil, sys
shutil.rmtree(sys.argv[1], ignore_errors=True)
PY
}
trap cleanup EXIT

[ -f "$SETTINGS" ] && settings_keys save
if ! start; then echo "FAIL: claude did not reach the prompt"; tc_screen >> "$LOG"; FAILS=1; exit 1; fi
( sampler & ) ; sleep 2

# 1. the row above the prompt, before any request, with the built-in settings
step start "selfcompact · context" "next hint: level 1 at 25%" "forced compact at 600k"

# 2. /config lists the plugin settings; changing the levels there reaches the row and the status at once, no restart
tc_type "/config"; sleep 3; tc_keys -l "levels"; sleep 2
step config-rows "hint levels" "force compaction at" "hints on"
tc_keys Enter; sleep 1; tc_keys Enter; sleep 2; tc_keys -l "15% 90%"; sleep 1; tc_keys Enter; sleep 2
step config-edit "15% 90%"
tc_keys Escape; sleep 1; tc_keys Escape; sleep 1; tc_keys Escape; sleep 3
step config-row "next hint: level 1 at 15%" "Changed hint levels"
cmd "/sctest status all" 5
step config-status "levels from plugin settings (/config)" "Levels: level 1 15%"

# 3. a project file with a models block (two effort entries) applies live; the model and effort come from the engine
cat > "$TC_REPO/.claude/selfcompact.json" <<EOF
{
  "levels": ["30%", "50%"],
  "models": {
    "$CHECK_GLOB": {
      "levels": ["20%", "40%"],
      "effort": {
        "low": { "levels": ["11%", "22%"] },
        "high": { "levels": ["33%", "44%"], "forceCompactionAt": "55%" }
      }
    }
  }
}
EOF
cmd "/effort medium" 3
ask "Say ok."
cmd "/sctest status all" 5
step model-default "session says claude-" "last request says claude-" "effort: medium" "in project file" "is overridden by a more specific source" "next hint: level 1 at 20%"

# 4. change the effort mid-session: the matching effort entry applies after the next request
cmd "/effort high" 3
ask "Say ok again."
cmd "/sctest status all" 5
step effort-high "effort: high; matched entry \"high\"" "next hint: level 1 at 33%" "forced compact at 550k"
cmd "/effort low" 3
ask "Say ok once more."
cmd "/sctest status all" 5
step effort-low "effort: low; matched entry \"low\"" "next hint: level 1 at 11%"

# 5. change the model mid-session: the project file's default applies when no pattern matches
cat > "$TC_REPO/.claude/selfcompact.json" <<EOF
{
  "levels": ["30%", "50%"],
  "models": {
    "$CHECK_GLOB": { "levels": ["20%", "40%"], "effort": { "low": { "levels": ["11%", "22%"] } } }
  }
}
EOF
tc_type "/model $CHECK_MODEL2"; sleep 3
tc_screen | grep -q 'Yes, switch' && { tc_keys Enter; sleep 3; }
ask "Say ok."
cmd "/sctest status all" 5
step model-switch "session says claude-" "no pattern matched" "next hint: level 1 at 30%"

# recording of the whole run
touch "$OUT/frames/stop"; sleep 1
python3 "$HERE/render_frames.py" "$OUT" >> "$LOG" 2>&1 || echo "note: render_frames.py failed; see run.log"

TOTAL=$N
echo "----"; echo "steps: $TOTAL, failed: $FAILS"; echo "output folder: $OUT"
[ "$FAILS" -eq 0 ]

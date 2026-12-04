#!/usr/bin/env bash
# Make an isolated test copy of the mod and a scratch repo. Usage: setup.sh <path to the clone of the repo>
# Prints one line per variable; source env.sh afterwards (it reads $TC_ROOT).
set -eu
SRC="${1:?usage: setup.sh <path to the claude-selfcompact clone>}"
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/sc-test.XXXXXX")"
MOD="$ROOT/mod"; REPO="$ROOT/repo"; LOGDIR="$ROOT/log"
mkdir -p "$MOD" "$REPO/.claude" "$LOGDIR"
cp -r "$SRC/.claude-plugin" "$SRC/hooks" "$SRC/types" "$MOD/"
# 1. a different plugin name: the mod's own store entry and tool names change, your real sessions are not touched
sed -i 's/"name": "selfcompact"/"name": "selfcompact-test"/' "$MOD/.claude-plugin/plugin.json"
# 2. the tool names and the slash command are written inside register.ts: rename them too, or the renamed copy registers tools nobody answers
sed -i "s/mcp__selfcompact__/mcp__selfcompact-test__/g; s/plugin: 'selfcompact', key/plugin: 'selfcompact-test', key/g; s/name: 'selfcompact', description/name: 'sctest', description/; s/command: 'selfcompact' }/command: 'sctest' }/" "$MOD/hooks/register.ts"
# the meter row (render.tsx) reads the same state atom as register.ts: rename it there too, or the row stays empty in the copy
sed -i "s/plugin: 'selfcompact', key/plugin: 'selfcompact-test', key/g" "$MOD/hooks/render.tsx"
grep -q "plugin: 'selfcompact-test', key: 'meter'" "$MOD/hooks/render.tsx" || { echo "meter atom rename failed"; exit 1; }
# the named transcript rows must start with the plugin name too
sed -i "s/name: 'selfcompact\.hint'/name: 'selfcompact-test.hint'/; s/name: 'selfcompact\.note'/name: 'selfcompact-test.note'/" "$MOD/hooks/register.ts"
grep -q "selfcompact-test.hint" "$MOD/hooks/register.ts" || { echo "hint row rename failed"; exit 1; }
grep -q "mcp__selfcompact-test__self_compact" "$MOD/hooks/register.ts" || { echo "tool rename failed"; exit 1; }
grep -q "command: 'sctest'" "$MOD/hooks/register.ts" || { echo "command rename failed"; exit 1; }
grep -q "plugin: 'selfcompact-test', key: 'job'" "$MOD/hooks/register.ts" || { echo "state owner rename failed"; exit 1; }
# 3. no log folder to rewrite: the mod logs into the session scratchpad; env.sh finds it by session id (tc_logdir)
grep -q "\"name\": \"selfcompact-test\"" "$MOD/.claude-plugin/plugin.json" || { echo "name edit failed"; exit 1; }
# 4. let the agent call the test copy's tools without a permission prompt
cat > "$REPO/.claude/settings.json" <<JSON
{"permissions":{"allow":["mcp__selfcompact-test__self_compact","mcp__selfcompact-test__selfcompact_status"]}}
JSON
git init -q "$REPO"
echo "TC_ROOT=$ROOT"

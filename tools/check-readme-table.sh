#!/usr/bin/env bash
# Fails when the hint table in README.md differs from the table the code prints.
# Usage: bash tools/check-readme-table.sh [file-with-generated-table]   (default: run `bun tools/levels-table.ts`)
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
if [ "${1:-}" ]; then cp "$1" "$tmp/gen.md"; else bun tools/levels-table.ts > "$tmp/gen.md"; fi
# the table in the README: from its header row through the last consecutive row starting with "|"
awk '/^\| Level \| At \| Band \|/ {on=1} on && /^\|/ {print; next} on {exit}' README.md > "$tmp/readme.md"
if [ ! -s "$tmp/readme.md" ]; then echo "README.md has no hint table (header row '| Level | At | Band |')"; exit 1; fi
if ! diff -u "$tmp/readme.md" "$tmp/gen.md"; then
  echo "README table differs from the code. Run: bun tools/levels-table.ts, and paste the output into README.md."; exit 1
fi
echo "README hint table matches the code."

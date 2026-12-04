#!/usr/bin/env bash
# Automatic check of tools/release.sh in a throwaway git repo: notes list only the commits since the last tag,
# a version mismatch and a dirty tree are refused, and nothing is tagged or pushed. Exit 0 = pass.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/sc-release-check.XXXXXX")"
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$T"' EXIT
mkdir -p "$T/.claude-plugin" "$T/tools"; cp "$HERE/../tools/release.sh" "$T/tools/"
printf '{"version": "1.2.0"}\n' > "$T/.claude-plugin/plugin.json"
printf '{"plugins": [{"version": "1.2.0"}]}\n' > "$T/.claude-plugin/marketplace.json"
cd "$T"; git init -q; git config user.email t@example.com; git config user.name t
git add -A; git commit -q -m "first change"; git tag -a v1.1.0 -m v1.1.0
echo a > a.txt; git add a.txt; git commit -q -m "second change"
echo b > b.txt; git add b.txt; git commit -q -m "third change"
fail=0; ok() { if "$@"; then :; else echo "FAIL: $*"; fail=1; fi; }
OUTP="$(RELEASE_ROOT="$T" RELEASE_SKIP_CHECKS=1 bash tools/release.sh)"
ok grep -q '^## v1.2.0' <<<"$OUTP"
ok grep -q 'Changes since v1.1.0' <<<"$OUTP"
ok grep -q '^- second change (' <<<"$OUTP"
ok grep -q '^- third change (' <<<"$OUTP"
ok bash -c "! grep -q 'first change' <<<\"\$1\"" _ "$OUTP"        # before the last tag
ok bash -c "[ -z \"\$(git tag -l v1.2.0)\" ]"                      # nothing was tagged
printf '{"plugins": [{"version": "1.3.0"}]}\n' > .claude-plugin/marketplace.json; git add -A; git commit -q -m "mismatch"
ok bash -c "RELEASE_ROOT='$T' RELEASE_SKIP_CHECKS=1 bash tools/release.sh 2>&1 | grep -q 'version mismatch'"
echo x > dirty.txt
printf '{"plugins": [{"version": "1.2.0"}]}\n' > .claude-plugin/marketplace.json
ok bash -c "RELEASE_ROOT='$T' RELEASE_SKIP_CHECKS=1 bash tools/release.sh 2>&1 | grep -q 'not clean'"
[ "$fail" -eq 0 ] && echo "PASS release script" || { echo "FAIL release script"; exit 1; }

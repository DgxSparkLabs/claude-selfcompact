#!/usr/bin/env bash
# Release helper. Usage:
#   bash tools/release.sh            check the repo, write the release notes, print the commands to run (creates nothing)
#   bash tools/release.sh --publish  also create the tag, push it, and create the GitHub release (needs git push rights and gh)
# The version comes from .claude-plugin/plugin.json and must equal marketplace.json. The notes list the commits since the last tag.
# RELEASE_ROOT overrides the repo folder (used by the script's own check).
set -eu
ROOT="${RELEASE_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$ROOT"
PUBLISH=0; [ "${1:-}" = "--publish" ] && PUBLISH=1

ver() { python3 -c "import json,sys; print(json.load(open(sys.argv[1]))$2)" "$1"; }
V="$(ver .claude-plugin/plugin.json "['version']")"
VM="$(ver .claude-plugin/marketplace.json "['plugins'][0]['version']")"
[ "$V" = "$VM" ] || { echo "version mismatch: plugin.json $V, marketplace.json $VM"; exit 1; }
TAG="v$V"
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then echo "tag $TAG already exists"; exit 1; fi
if [ -n "$(git status --porcelain)" ]; then echo "the working tree is not clean; commit or stash first"; exit 1; fi

if [ -z "${RELEASE_SKIP_CHECKS:-}" ]; then
  claude plugin validate . >/dev/null || { echo "claude plugin validate failed"; exit 1; }
  claude plugin test . >/dev/null || { echo "claude plugin test failed"; exit 1; }
  python3 tools/sync_config_files.py --check >/dev/null || { echo "hooks/schema.ts is out of date: python3 tools/sync_config_files.py --write"; exit 1; }
  gitleaks detect --no-banner >/dev/null 2>&1 || { echo "gitleaks found something"; exit 1; }
fi

LAST="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)"
RANGE="${LAST:+$LAST..}HEAD"
NOTES="$(mktemp "${TMPDIR:-/tmp}/selfcompact-release-notes.XXXXXX")"
{
  echo "## $TAG"
  echo
  if [ -n "$LAST" ]; then echo "Changes since $LAST:"; else echo "First release."; fi
  echo
  git log --no-merges --reverse --format='- %s (%h)' "$RANGE"
} > "$NOTES"

cat "$NOTES"
echo
echo "notes file: $NOTES"
if [ "$PUBLISH" -eq 1 ]; then
  git tag -a "$TAG" -m "$TAG"
  git push origin "$TAG"
  gh release create "$TAG" --title "$TAG" --notes-file "$NOTES"
else
  echo "to publish:"
  echo "  git tag -a $TAG -m $TAG && git push origin $TAG"
  echo "  gh release create $TAG --title $TAG --notes-file $NOTES"
fi

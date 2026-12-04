#!/usr/bin/env bash
# Usage: check_store.sh before|after. Compares sha256 of the real selfcompact store files (other plugins' files change on their own). Run "before" first, "after" last.
set -eu
STORE="$HOME/.claude/plugins/store"; SNAP="${TMPDIR:-/tmp}/sc-store-before.sha"
case "${1:-}" in
  before) (cd "$STORE" && sha256sum selfcompact_* > "$SNAP"; ls) ; echo "saved $SNAP" ;;
  after)  (cd "$STORE" && sha256sum -c "$SNAP" && echo "selfcompact store files unchanged"; ls) ;;
  *) echo "usage: check_store.sh before|after"; exit 2 ;;
esac

#!/usr/bin/env bash
set -euo pipefail
umask 077
if ! command -v python3 >/dev/null; then
  echo "Missing required tool: python3" >&2
  exit 2
fi
exec python3 "$(dirname "$0")/e2e.py" "$@"

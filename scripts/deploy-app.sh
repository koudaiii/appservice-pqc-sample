#!/usr/bin/env bash
set -euo pipefail
RG=""
APP=""
SUBSCRIPTION=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --resource-group) [[ $# -ge 2 ]] || exit 2; RG="$2"; shift 2 ;;
    --app-name) [[ $# -ge 2 ]] || exit 2; APP="$2"; shift 2 ;;
    --subscription) [[ $# -ge 2 && -n "$2" ]] || exit 2; SUBSCRIPTION="$2"; shift 2 ;;
    *) echo "Usage: bash scripts/deploy-app.sh --resource-group <rg> --app-name <name> [--subscription <id-or-name>]" >&2; exit 2 ;;
  esac
done
if [[ -z "$RG" || -z "$APP" ]]; then
  echo "Provide an authorized existing resource group and app name." >&2
  exit 2
fi
AZ="${AZ:-az}"
command -v "$AZ" >/dev/null && command -v python3 >/dev/null || { echo "Azure CLI and python3 are required." >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
cleanup() { rm -f -- "$work/app.zip"; rmdir -- "$work"; }
trap cleanup EXIT
python3 - "$ROOT" "$work/app.zip" <<'PY'
from pathlib import Path
import sys, zipfile
with zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED) as archive:
    for name in ("backend/app.mjs", "backend/server.mjs"):
        archive.write(Path(sys.argv[1]) / name, name)
PY
args=(webapp deploy --resource-group "$RG" --name "$APP" --src-path "$work/app.zip"
  --type zip --only-show-errors --output none)
if [[ -n "$SUBSCRIPTION" ]]; then args+=(--subscription "$SUBSCRIPTION"); fi
"$AZ" "${args[@]}"
echo "Deployed the backend-only sample package."

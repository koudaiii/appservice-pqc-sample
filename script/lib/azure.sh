usage() {
  if [[ "$ACTION" == deploy ]]; then
    echo "Usage: ./scripts/deploy --subscription <id-or-name> --resource-group <dedicated-rg> --location <region> [--allowed-origin <origin>] [--sku B1|S1|P0v3|P1v3] [--name-prefix <prefix>]"
    echo "Requires az login. Creates billable resources; existing unmarked groups are refused."
  else
    echo "Usage: ./scripts/cleanup --subscription <id-or-name> --resource-group <dedicated-rg>"
    echo "Requires az login. Lists resources and requires the exact group name before deletion."
  fi
}

bad_args() {
  echo "$*" >&2
  usage >&2
  exit 2
}

parse_args() {
  SUBSCRIPTION=""
  RG=""
  LOCATION=""
  ALLOWED_ORIGIN=""
  SKU="B1"
  PREFIX="pqclab"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --help|-h) usage; exit 0 ;;
      --subscription|--resource-group|--location|--allowed-origin|--sku|--name-prefix)
        [[ $# -ge 2 && -n "$2" && "$2" != --* ]] || bad_args "Missing value for $1."
        if [[ "$ACTION" == cleanup && "$1" != --subscription && "$1" != --resource-group ]]; then
          bad_args "Unsupported cleanup option: $1"
        fi
        case "$1" in
          --subscription) SUBSCRIPTION="$2" ;;
          --resource-group) RG="$2" ;;
          --location) LOCATION="$2" ;;
          --allowed-origin) ALLOWED_ORIGIN="$2" ;;
          --sku) SKU="$2" ;;
          --name-prefix) PREFIX="$2" ;;
        esac
        shift 2 ;;
      *) bad_args "Unknown argument: $1" ;;
    esac
  done
  [[ -n "$SUBSCRIPTION" && -n "$RG" ]] || bad_args "Explicit subscription and resource group are required."
  [[ "$RG" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,89}$ && "$RG" != *. ]] || bad_args "Use a simple resource group name (letters, digits, dot, underscore, hyphen; no trailing dot)."
  if [[ "$ACTION" == deploy ]]; then
    [[ "$LOCATION" =~ ^[a-z0-9]+$ ]] || bad_args "An explicit Azure location name is required."
    [[ "$SKU" == B1 || "$SKU" == S1 || "$SKU" == P0v3 || "$SKU" == P1v3 ]] || bad_args "Unsupported SKU."
    [[ "$PREFIX" =~ ^[a-z][a-z0-9-]{0,19}$ ]] || bad_args "Use a lowercase name prefix of 1-20 characters starting with a letter."
    python3 -c '
import sys, urllib.parse
origin = sys.argv[1]
try:
    u = urllib.parse.urlsplit(origin)
    valid = not origin or (
        u.scheme in ("http", "https") and u.hostname and
        not u.username and not u.password and not u.path and
        not u.query and not u.fragment and u.port != 0 and
        not any(c.isspace() or ord(c) < 32 for c in origin) and
        "?" not in origin and "#" not in origin
    )
except ValueError:
    valid = False
sys.exit(0 if valid else 2)
' "$ALLOWED_ORIGIN" || bad_args "allowed-origin must be an HTTP(S) origin without a path, credentials, query, or fragment."
  fi
}

resolve_subscription() {
  AZ="${AZ:-az}"
  command -v "$AZ" >/dev/null && command -v python3 >/dev/null || {
    echo "Azure CLI and python3 are required. Run az login first." >&2
    exit 2
  }
  SUBSCRIPTION="$("$AZ" account show --subscription "$SUBSCRIPTION" --query id --output tsv --only-show-errors)"
  SUBSCRIPTION="$(python3 -c '
import sys, uuid
try:
    print(uuid.UUID(sys.argv[1].strip()))
except ValueError:
    sys.exit("Azure did not return a valid subscription ID.")
' "$SUBSCRIPTION")"
}

require_owned_group() {
  "$AZ" group show --subscription "$SUBSCRIPTION" --name "$RG" --output json --only-show-errors |
    python3 -c '
import json, sys
try:
    group = json.load(sys.stdin)
    expected = f"/subscriptions/{sys.argv[1]}/resourceGroups/{sys.argv[2]}"
    valid = (group["id"].lower() == expected.lower() and
             group.get("tags", {}).get("managed-by") == "appservice-pqc-sample")
except (ValueError, KeyError, TypeError, AttributeError):
    valid = False
if not valid:
    sys.exit("Refusing target: expected the explicitly selected dedicated group tagged managed-by=appservice-pqc-sample.")
print(json.dumps(group, indent=2))
' "$SUBSCRIPTION" "$RG"
}

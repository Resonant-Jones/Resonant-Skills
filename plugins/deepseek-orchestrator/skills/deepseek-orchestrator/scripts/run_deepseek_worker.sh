#!/usr/bin/env bash
set -euo pipefail

MODEL="deepseek-v4-pro"
PROVIDER="deepseek"
CHECK_ONLY=0
ARGS=()

usage() {
  cat <<'USAGE'
Usage:
  run_deepseek_worker.sh --check
  run_deepseek_worker.sh [pi_deepseek_delegate.sh arguments]

This guard requires Pi's exact deepseek/deepseek-v4-pro registry entry, then invokes the installed
pi-deepseek-delegation wrapper with explicit provider and model arguments.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check)
      CHECK_ONLY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --provider|--model)
      printf 'ERROR: provider and model are fixed by this plugin\n' >&2
      exit 2
      ;;
    *)
      ARGS+=("$1")
      shift
      ;;
  esac
done

command -v pi >/dev/null 2>&1 || {
  printf 'ERROR: pi is not installed or not on PATH\n' >&2
  exit 3
}

MODEL_LIST="$(pi --list-models "$PROVIDER" 2>&1 || true)"
if ! printf '%s\n' "$MODEL_LIST" |
  awk -v provider="$PROVIDER" -v model="$MODEL" '
    {
      provider_seen = 0
      model_seen = 0
      for (i = 1; i <= NF; i++) {
        if ($i == provider) provider_seen = 1
        if ($i == model) model_seen = 1
      }
      if (provider_seen && model_seen) found = 1
    }
    END { exit(found ? 0 : 1) }
  '; then
  printf 'ERROR: Pi does not expose the exact %s/%s model\n' "$PROVIDER" "$MODEL" >&2
  printf '%s\n' "$MODEL_LIST" >&2
  exit 4
fi

if [[ $CHECK_ONLY -eq 1 ]]; then
  printf 'pi=%s\n' "$(command -v pi)"
  printf 'provider=%s\n' "$PROVIDER"
  printf 'model=%s\n' "$MODEL"
  printf 'strict_preflight=passed\n'
  exit 0
fi

if ((${#ARGS[@]} == 0)); then
  printf 'ERROR: worker arguments are required\n' >&2
  usage >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WRAPPER="${PI_DEEPSEEK_WRAPPER:-$SCRIPT_DIR/pi_deepseek_delegate.sh}"
[[ -f "$WRAPPER" ]] || {
  printf 'ERROR: delegation wrapper not found: %s\n' "$WRAPPER" >&2
  exit 5
}

bash "$WRAPPER" \
  --provider "$PROVIDER" \
  --model "$MODEL" \
  "${ARGS[@]}"

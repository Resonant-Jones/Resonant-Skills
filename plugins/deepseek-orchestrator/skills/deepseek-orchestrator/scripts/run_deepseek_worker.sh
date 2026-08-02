#!/usr/bin/env bash
set -euo pipefail

MODEL="deepseek-v4-pro"
PROVIDER="deepseek"
CHECK_ONLY=0
ARGS=()
PREFLIGHT_TIMEOUT_SECONDS="${PI_DEEPSEEK_PREFLIGHT_TIMEOUT:-30}"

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

if ! [[ "$PREFLIGHT_TIMEOUT_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
  printf 'ERROR: preflight timeout must be a positive integer: %s\n' "$PREFLIGHT_TIMEOUT_SECONDS" >&2
  exit 2
fi

run_with_timeout() {
  local seconds="$1"
  shift

  if command -v timeout >/dev/null 2>&1; then
    timeout "$seconds" "$@"
    return
  fi

  if [[ "$(uname -s)" == "Darwin" ]] && command -v perl >/dev/null 2>&1; then
    perl -e '
      use strict;
      my $timeout = shift @ARGV;
      my $pid = fork();
      die "fork failed: $!" unless defined $pid;
      if ($pid == 0) {
        exec @ARGV;
        exit 127;
      }
      my $timed_out = 0;
      local $SIG{ALRM} = sub {
        $timed_out = 1;
        kill "TERM", $pid;
      };
      alarm $timeout;
      waitpid $pid, 0;
      alarm 0;
      if ($timed_out) {
        kill "KILL", $pid;
        waitpid $pid, 0;
        exit 124;
      }
      exit(($? & 127) ? 128 + ($? & 127) : ($? >> 8));
    ' -- "$seconds" "$@"
    return
  fi

  printf 'ERROR: no supported timeout implementation is available\n' >&2
  return 125
}

MODEL_LIST_STATUS=0
MODEL_LIST="$(run_with_timeout "$PREFLIGHT_TIMEOUT_SECONDS" pi --list-models "$PROVIDER" 2>&1)" || MODEL_LIST_STATUS=$?
if [[ "$MODEL_LIST_STATUS" -eq 124 ]]; then
  printf 'ERROR: Pi model discovery timed out after %ss\n' "$PREFLIGHT_TIMEOUT_SECONDS" >&2
  exit 4
elif [[ "$MODEL_LIST_STATUS" -ne 0 ]]; then
  printf 'ERROR: Pi model discovery failed with exit code %s\n' "$MODEL_LIST_STATUS" >&2
  printf '%s\n' "$MODEL_LIST" >&2
  exit 4
fi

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

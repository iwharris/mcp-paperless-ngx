#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ROOT="${PLUGIN_ROOT:-$(cd "${SCRIPT_DIR}/.." && pwd)}"

UV_BIN=""
for candidate in "$(command -v uv 2>/dev/null || true)" /opt/homebrew/bin/uv /usr/local/bin/uv "${HOME}/.local/bin/uv"; do
  if [ -n "${candidate}" ] && [ -x "${candidate}" ]; then
    UV_BIN="${candidate}"
    break
  fi
done

if [ -z "${UV_BIN}" ]; then
  echo "paperless-ngx plugin error: 'uv' not found on PATH or standard install locations." >&2
  exit 1
fi

exec "${UV_BIN}" run --directory "${PLUGIN_ROOT}/server" paperless-mcp "$@"

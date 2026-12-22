#!/usr/bin/env bash
set -euo pipefail

# Install or update the paperless-ngx Antigravity plugin as a real directory
# under ~/.gemini/config/plugins/paperless-ngx (avoiding symlinks so Antigravity
# allows reading SKILL.md across all workspaces).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DEST="${1:-${HOME}/.gemini/config/plugins/paperless-ngx}"

if [ -L "${DEST}" ]; then
  echo "Removing existing symlink at ${DEST}..."
  rm "${DEST}"
fi

mkdir -p "${DEST}"

rsync -a --delete \
  --exclude='.git/' \
  --exclude='.venv/' \
  --exclude='ui/node_modules/' \
  --exclude='__pycache__/' \
  --exclude='.pytest_cache/' \
  --exclude='.DS_Store' \
  --filter='P server/.venv/' \
  "${REPO_ROOT}/" "${DEST}/"

chmod +x "${DEST}/scripts/run-server.sh" "${DEST}/scripts/enforce-readonly.mjs"

UV_BIN=""
for candidate in "$(command -v uv 2>/dev/null || true)" /opt/homebrew/bin/uv /usr/local/bin/uv "${HOME}/.local/bin/uv"; do
  if [ -n "${candidate}" ] && [ -x "${candidate}" ]; then
    UV_BIN="${candidate}"
    break
  fi
done

if [ -n "${UV_BIN}" ] && [ -d "${DEST}/server/.venv" ]; then
  "${UV_BIN}" sync --offline --reinstall-package paperless-ngx-mcp --directory "${DEST}/server"
fi

echo "Installed plugin bundle to ${DEST}"

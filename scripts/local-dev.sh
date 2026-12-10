#!/usr/bin/env bash
# Prefer this checkout's optional local toolchain; keep caches inside the repo.
set -euo pipefail

VIVA_REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# Select each uv project's own environment, even from another activated venv.
unset VIRTUAL_ENV
export PATH="$VIVA_REPO_ROOT/.cache/local-dev/bin:$PATH"
export UV_CACHE_DIR="${UV_CACHE_DIR:-$VIVA_REPO_ROOT/.cache/uv}"
export UV_PYTHON_INSTALL_DIR="${UV_PYTHON_INSTALL_DIR:-$VIVA_REPO_ROOT/.cache/local-dev/python}"
export npm_config_cache="${npm_config_cache:-$VIVA_REPO_ROOT/.cache/npm}"

# With arguments, run a development command using the same tools and caches.
if [[ $# -gt 0 ]]; then
    exec "$@"
fi

cd "$VIVA_REPO_ROOT/frontend"
exec npm run dev -- --host localhost --port 5173 --strictPort

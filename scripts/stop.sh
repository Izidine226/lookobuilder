#!/usr/bin/env bash
# Arrête les conteneurs Supabase.

set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  export PATH="/Applications/OrbStack.app/Contents/MacOS/xbin:$PATH"
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "→ Arrêt Supabase…"
pnpm --filter database stop

echo "✓ Supabase arrêté."

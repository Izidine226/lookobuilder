#!/usr/bin/env bash
# Arrête les daemons Docker (Supabase + Gateway LiteLLM).
#
# Inngest + Next.js sont déjà arrêtés par le Ctrl+C dans le terminal qui
# tournait `./scripts/dev.sh`.

set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  export PATH="/Applications/OrbStack.app/Contents/MacOS/xbin:$PATH"
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "→ Arrêt Gateway LiteLLM…"
docker compose -f infra/gateway/docker-compose.yml down || true

echo "→ Arrêt Supabase…"
pnpm --filter database stop || true

echo "✓ Stack arrêtée."

#!/usr/bin/env bash
# Démarre Supabase (OrbStack) puis l'app web Next.js.
# Ctrl+C arrête Next.js ; Supabase reste up (utilise ./scripts/stop.sh pour l'arrêter).

set -euo pipefail

# S'assurer qu'OrbStack CLI est dans le PATH si le shell ne l'a pas déjà
if ! command -v docker >/dev/null 2>&1; then
  export PATH="/Applications/OrbStack.app/Contents/MacOS/xbin:$PATH"
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "→ Vérification Docker (OrbStack)…"
if ! docker info >/dev/null 2>&1; then
  echo "✗ Docker ne répond pas. Lance OrbStack puis réessaye." >&2
  exit 1
fi

echo "→ Démarrage Supabase…"
pnpm --filter database start

echo "→ Démarrage de l'app web (Next.js)…"
pnpm dev

#!/usr/bin/env bash
# Démarre toute la stack de dev en une commande :
#   1. Supabase (daemon Docker)
#   2. Gateway LiteLLM (daemon Docker)
#   3. Inngest dev server (foreground)
#   4. App Next.js (foreground)
#
# Inngest + Next.js tournent en parallèle dans CE terminal. Ctrl+C arrête
# les deux d'un coup mais laisse Supabase + Gateway up (utilise ./scripts/
# stop.sh pour tout arrêter proprement).

set -euo pipefail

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

# ----- Daemons --------------------------------------------------------------

echo "→ Démarrage Supabase (daemon)…"
pnpm --filter database start

if [ ! -f "infra/gateway/.env" ]; then
  if [ -f "infra/gateway/.env.example" ]; then
    echo "→ infra/gateway/.env absent — copie depuis .env.example (à éditer)."
    cp infra/gateway/.env.example infra/gateway/.env
  else
    echo "✗ infra/gateway/.env absent et pas d'exemple. Configure-le avant de relancer." >&2
    exit 1
  fi
fi

echo "→ Démarrage Gateway LiteLLM (daemon)…"
docker compose -f infra/gateway/docker-compose.yml up -d

# ----- Foreground (parallel) ------------------------------------------------

cleanup() {
  # Désarme le trap pour éviter une cascade d'appels.
  trap - INT TERM
  echo
  echo "→ Arrêt Inngest + Next…"
  # Tue tous les enfants encore vivants (ignore les déjà-morts).
  kill "$INNGEST_PID" "$NEXT_PID" 2>/dev/null || true
  wait 2>/dev/null || true
  exit 0
}
trap cleanup INT TERM

echo "→ Démarrage Inngest dev server (port 8288)…"
pnpm dlx inngest-cli@latest dev &
INNGEST_PID=$!

# Petit délai pour que les logs ne s'entremêlent pas à l'écran.
sleep 1

echo "→ Démarrage app Next.js (port 3000)…"
pnpm --filter=web dev &
NEXT_PID=$!

echo
echo "──────────────────────────────────────────────────────────────"
echo "  App      : http://localhost:3000"
echo "  Inngest  : http://localhost:8288"
echo "  Supabase : http://localhost:54323 (Studio)"
echo "  Gateway  : http://localhost:4000"
echo "──────────────────────────────────────────────────────────────"
echo "  Ctrl+C  → arrête Inngest + Next"
echo "  ./scripts/stop.sh → arrête aussi Supabase + Gateway"
echo "──────────────────────────────────────────────────────────────"
echo

# Attend que les deux process foreground se terminent (Ctrl+C → trap →
# kill → wait sort). `wait` sans option est portable bash 3.2 (macOS).
wait

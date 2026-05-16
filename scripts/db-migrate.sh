#!/usr/bin/env bash
# Applique les migrations Supabase en attente sur la DB locale, sans
# perte de données.
#
# Idempotent : ne ré-applique pas une migration déjà enregistrée dans
# `supabase_migrations.schema_migrations`. Chaque migration tourne dans
# une transaction — si une échoue, la DB reste cohérente et le script
# s'arrête.
#
# Usage : pnpm db:migrate

set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  export PATH="/Applications/OrbStack.app/Contents/MacOS/xbin:$PATH"
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Trouve le conteneur Postgres Supabase. Préfixe `supabase_db_` géré
# par le CLI Supabase — robuste au nom du projet.
DB_CONTAINER="$(docker ps --filter "name=^supabase_db_" --format '{{.Names}}' | head -n 1)"
if [ -z "$DB_CONTAINER" ]; then
  echo "✗ Conteneur Supabase Postgres introuvable. Démarre la stack d'abord :"
  echo "    pnpm stack:up      (ou pnpm --filter database start)"
  exit 1
fi
echo "→ DB cible : $DB_CONTAINER"

MIGRATIONS_DIR="apps/database/supabase/migrations"
if [ ! -d "$MIGRATIONS_DIR" ]; then
  echo "✗ Dossier $MIGRATIONS_DIR introuvable."
  exit 1
fi

# Liste des versions appliquées (1 par ligne, triées).
APPLIED_FILE="$(mktemp -t migrate-applied.XXXXXX)"
ALL_FILE="$(mktemp -t migrate-all.XXXXXX)"
trap 'rm -f "$APPLIED_FILE" "$ALL_FILE"' EXIT

docker exec "$DB_CONTAINER" psql -U postgres -d postgres -tA \
  -c "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version" \
  2>/dev/null | sort -u > "$APPLIED_FILE"

# Versions présentes en local (les 14 premiers chars du nom de fichier).
ls "$MIGRATIONS_DIR" \
  | grep -E '^[0-9]{14}_.*\.sql$' \
  | sed 's/_.*//' \
  | sort -u > "$ALL_FILE"

# En attente = fichiers - déjà appliquées.
PENDING="$(comm -23 "$ALL_FILE" "$APPLIED_FILE")"

if [ -z "$PENDING" ]; then
  APPLIED_COUNT=$(wc -l < "$APPLIED_FILE" | tr -d ' ')
  echo "✓ Aucune migration en attente. ($APPLIED_COUNT déjà appliquées)"
  exit 0
fi

echo "→ Migrations en attente :"
echo "$PENDING" | sed 's/^/    /'
echo

for ver in $PENDING; do
  file="$(ls "$MIGRATIONS_DIR"/${ver}_*.sql 2>/dev/null | head -n 1)"
  if [ -z "$file" ] || [ ! -f "$file" ]; then
    echo "✗ Fichier introuvable pour version $ver"
    exit 1
  fi

  echo "→ $(basename "$file")"

  # Joue le SQL dans une transaction explicite, puis enregistre la version
  # dans la même transaction. Si le SQL casse → rollback → schema_migrations
  # reste intact, on peut retenter.
  {
    echo "BEGIN;"
    cat "$file"
    echo
    echo "INSERT INTO supabase_migrations.schema_migrations (version)"
    echo "  VALUES ('$ver') ON CONFLICT DO NOTHING;"
    echo "COMMIT;"
  } | docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q

  echo "  ✓ appliquée"
done

echo
echo "✓ Toutes les migrations en attente ont été appliquées."

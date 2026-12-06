#!/usr/bin/env bash
# Sauvegarde PostgreSQL chiffrée avec la clé publique de l'exploitant.
# Le fichier final est créé seulement après succès de pg_dump et de GnuPG.
set -euo pipefail
umask 077
: "${PG_CONTAINER:?Conteneur PostgreSQL manquant}"
: "${PGDATABASE:?Base PostgreSQL manquante}"
: "${PGUSER:?Utilisateur PostgreSQL manquant}"
: "${BACKUP_RECIPIENT:?Empreinte de la clé publique de sauvegarde manquante}"
: "${BACKUP_DIR:?Dossier de sauvegarde manquant}"
mkdir -p "$BACKUP_DIR"
tmp=$(mktemp "$BACKUP_DIR/.peps-dump.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
docker exec "$PG_CONTAINER" pg_dump -U "$PGUSER" -Fc "$PGDATABASE" |
  gpg --batch --yes --recipient "$BACKUP_RECIPIENT" --encrypt --output "$tmp"
dest="$BACKUP_DIR/db-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}.dump.gpg"
mv -- "$tmp" "$dest"
echo "$dest"

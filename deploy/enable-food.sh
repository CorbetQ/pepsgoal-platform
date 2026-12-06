#!/bin/sh
# Active PepsFood sur une API de production déjà mise à jour.
set -eu
cd "$(dirname "$0")"
test -f .env || { echo "Configuration deploy/.env introuvable." >&2; exit 1; }
# Préserver les autres réglages et les permissions du fichier de secrets.
# sed -i effectue le remplacement par renommage sur le VPS Linux.
if grep -Eq '^[[:space:]]*(export[[:space:]]+)?FOOD_ENABLED[[:space:]]*=' .env; then
  sed -Ei 's/^[[:space:]]*(export[[:space:]]+)?FOOD_ENABLED[[:space:]]*=.*/FOOD_ENABLED=true/' .env
else
  printf '\nFOOD_ENABLED=true\n' >> .env
fi
export FOOD_ENABLED=true
docker compose up -d --no-deps server
# Caddy peut répondre 502 pendant le démarrage du conteneur.
attempt=0
while [ "$attempt" -lt 20 ]; do
  status=$(curl -fsS --max-time 5 https://api.pepsgoal.fr/v1/food/status 2>/dev/null || true)
  if printf '%s' "$status" | grep -Eq '"enabled"[[:space:]]*:[[:space:]]*true([[:space:]]*[,}])'; then
    code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' https://api.pepsgoal.fr/v1/food/households || true)
    if [ "$code" = 401 ]; then
      echo "PepsFood actif. L’accès aux foyers exige une session (HTTP 401)."
      exit 0
    fi
  fi
  attempt=$((attempt + 1))
  sleep 3
done
echo "Activation publique non confirmée. Vérifier docker compose logs --tail 60 server." >&2
exit 1

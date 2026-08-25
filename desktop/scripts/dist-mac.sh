#!/usr/bin/env bash
# Compila la app de macOS firmada y notarizada: `npm run dist:mac`.
# Lee APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID del .env local
# (no versionado); ver .env.example.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

for var in APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID; do
  if [ -z "${!var:-}" ]; then
    echo "Falta $var en desktop/.env (necesario para notarizar; ver .env.example)" >&2
    exit 1
  fi
done

npm run export
npx electron-builder --mac

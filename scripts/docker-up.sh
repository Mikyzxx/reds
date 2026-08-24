#!/bin/sh
# Levanta el stack de Docker y deja el backend anunciado por mDNS para la app
# de escritorio, todo en un solo comando. Ctrl+C detiene el anuncio; los
# contenedores siguen corriendo (páralos con `docker compose down`).
#
# Uso: scripts/docker-up.sh [--build]
set -e
cd "$(dirname "$0")/.."

docker compose up -d "$@"

echo
echo "Stack arriba: http://localhost:3000 (web) · http://localhost:8000 (API/escritorio)"
echo "Anunciando por mDNS para 'Buscar en mi red'…"
exec scripts/anunciar-mdns.sh

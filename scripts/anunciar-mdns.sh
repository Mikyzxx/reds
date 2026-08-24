#!/bin/sh
# Anuncia el backend dockerizado por mDNS/Bonjour para que la app de
# escritorio lo encuentre con "Buscar en mi red" (_nexa._tcp, ver
# backend/app/discovery.py y desktop/main.js).
#
# Necesario solo con Docker: el anuncio no puede salir del contenedor (la red
# bridge no propaga multicast), así que se emite desde el host con el dns-sd
# nativo de macOS. Ejecutar sin argumentos mientras el compose esté arriba;
# Ctrl+C para dejar de anunciar. Uso: scripts/anunciar-mdns.sh [puerto]
PORT="${1:-8000}"

if ! command -v dns-sd >/dev/null 2>&1; then
  echo "dns-sd no disponible (este script es para macOS)." >&2
  echo "En Linux: avahi-publish -s \"NEXA ($(hostname))\" _nexa._tcp $PORT service=nexa-api" >&2
  exit 1
fi

echo "Anunciando NEXA ($(hostname -s)) en el puerto $PORT — Ctrl+C para parar."
exec dns-sd -R "NEXA ($(hostname -s))" _nexa._tcp . "$PORT" service=nexa-api

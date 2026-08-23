#!/usr/bin/env bash
# Build de Windows desde macOS/Linux con la imagen oficial de electron-builder
# (trae Wine). Uso:
#
#   bash scripts/dist-win-docker.sh          # instalador NSIS
#   bash scripts/dist-win-docker.sh zip      # zip portable (no necesita Wine)
#
# El export del frontend se hace fuera del contenedor (necesita el node_modules
# del frontend, ya instalado en el host). Dentro solo corre electron-builder.
#
# node_modules va en un volumen Docker con nombre, no en el del host: dentro del
# contenedor hace falta la versión Linux, y montar el del host dejaría el
# `npm start` de macOS con binarios equivocados.
set -euo pipefail

cd "$(dirname "$0")/.."

TARGET="${1:-nsis}"
IMAGE=electronuserland/builder:wine
VOLUME=nexa-desktop-win-node-modules

echo "==> Exportando el frontend (host)"
npm run export

# La imagen solo existe para amd64; en Apple Silicon va emulada.
PLATFORM=()
ARM=false
case "$(uname -m)" in
  arm64 | aarch64)
    PLATFORM=(--platform linux/amd64)
    ARM=true
    ;;
esac

mkdir -p "$HOME/.cache/electron" "$HOME/.cache/electron-builder"

echo "==> Empaquetando para Windows ($TARGET) en Docker"
set +e
docker run --rm \
  "${PLATFORM[@]}" \
  -v "$PWD":/project \
  -v "$VOLUME":/project/node_modules \
  -v "$HOME/.cache/electron":/root/.cache/electron \
  -v "$HOME/.cache/electron-builder":/root/.cache/electron-builder \
  -w /project \
  "$IMAGE" \
  bash -c "
    set -e
    # --ignore-scripts evita bajar el binario de Electron para Linux: solo hace
    # falta la versión declarada en node_modules/electron/package.json.
    npm install --no-audit --no-fund --ignore-scripts
    npx electron-builder --win $TARGET --publish never
  "
status=$?
set -e

if [ $status -ne 0 ]; then
  echo
  echo "El build falló." >&2
  if [ "$TARGET" = "nsis" ] && [ "$ARM" = true ]; then
    cat >&2 <<'MSG'

NSIS necesita ejecutar el instalador bajo Wine para generar el desinstalador, y
Wine sobre QEMU aborta en Apple Silicon (páginas de 16 KB):

    wine: anon_mmap_fixed: Assertion `!((UINT_PTR)start & host_page_mask)'

Alternativas:
  1. Docker Desktop → Settings → General → "Use Rosetta for x86_64/amd64
     emulation", reiniciar Docker y repetir.
  2. bash scripts/dist-win-docker.sh zip   (zip portable, sin Wine)
  3. Compilar en Windows o en CI (runner windows-latest), la opción fiable
     para publicar un instalador firmado.
MSG
  fi
  exit $status
fi

echo "==> Listo:"
ls -lh release/ | grep -Ei '\.(exe|zip)$' || ls -lh release/

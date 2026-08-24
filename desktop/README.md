# NEXA — app de escritorio

Empaqueta el **frontend** con Electron. El backend **no** se incluye: la app
habla con un FastAPI ya desplegado.

## Cómo funciona

1. `scripts/export-frontend.mjs` construye el frontend con `DESKTOP=1`, lo que
   activa `output: "export"` en `frontend/next.config.ts` (sitio estático, sin
   servidor Next y por tanto sin el proxy `/api` · `/ws`).
2. La URL del backend **no** necesita embeberse: el login pide el "servidor de
   tu equipo" y `lib/api.ts` lo guarda en localStorage (`nexa_server`),
   resolviendo la baseURL en cada petición (`apiBase()`). Si se define
   `NEXA_API_URL` al exportar, se embebe como `NEXT_PUBLIC_API_URL` y actúa de
   valor por defecto.
3. **Buscar en mi red**: el backend se anuncia por mDNS como `_nexa._tcp`
   (`backend/app/discovery.py`, apagable con `MDNS_ENABLED=0`); `main.js` lo
   descubre con `bonjour-service` (IPC `discovery:scan`, expuesto como
   `window.nexaDiscovery` en el preload) y el login lista los servidores
   encontrados para rellenar el campo con un click.
3. `main.js` sirve ese export desde el protocolo propio **`app://nexa`**, no
   desde `file://`: registrado como `standard` + `secure` mantiene un origen
   real, imprescindible para `localStorage` (`nexa_token`) y para el contexto
   seguro que exige WebRTC.

## Configuración

```bash
npm install
```

No hace falta configurar nada: la app pide el servidor en el login. Para
fijarlo de antemano, `cp .env.example .env` y rellena `NEXA_API_URL` (se
embebe en el build: si cambia, hay que reexportar).

## Comandos

```bash
npm start        # exporta el frontend y abre la app sin empaquetar
npm run pack     # empaqueta sin instalador (release/), para probar
npm run dist     # instalador de la plataforma actual
```

`dist:mac` / `dist:win` / `dist:linux` fuerzan una plataforma concreta. Los
artefactos van a `release/`.

### Windows desde macOS/Linux (Docker)

`scripts/dist-win-docker.sh` usa la imagen oficial `electronuserland/builder:wine`.
El export del frontend se hace en el host; dentro del contenedor solo corre
electron-builder, con su propio `node_modules` en un volumen Docker con nombre
(el del host tiene binarios de macOS).

```bash
npm run dist:win:docker       # instalador NSIS
npm run dist:win:docker:zip   # zip portable
```

**En Apple Silicon el instalador NSIS no compila.** La imagen solo existe para
amd64 y, bajo QEMU, Wine aborta al ejecutar el instalador para generar el
desinstalador (`anon_mmap_fixed: Assertion !((UINT_PTR)start & host_page_mask)`,
por las páginas de 16 KB de macOS ARM). Opciones:

1. Docker Desktop → Settings → General → *Use Rosetta for x86_64/amd64
   emulation*, reiniciar Docker y reintentar.
2. `npm run dist:win:docker:zip` — el zip sí se genera (Wine solo se usa para
   firmar el `.exe`, y ese paso sí funciona). El usuario descomprime y ejecuta
   `NEXA.exe`; sin instalador, sin accesos directos ni desinstalador.
3. Compilar en Windows o en CI (`windows-latest`), que es lo fiable para
   publicar un instalador.

### CI: instaladores de las tres plataformas

`.github/workflows/desktop-release.yml` compila en runners nativos
(`windows-latest` → NSIS `.exe`, `macos-latest` → `.dmg`/`.zip` universal,
`ubuntu-latest` → `.AppImage`). Las repository variables `NEXA_API_URL` y
`NEXA_WEB_URL` (Settings → Secrets and variables → Actions → Variables) son
opcionales: sin ellas la app pide el servidor en el login.

```bash
git tag v0.1.0 && git push origin v0.1.0   # compila y crea un GitHub Release
```

También puede lanzarse a mano desde la pestaña Actions (*Run workflow*); en ese
caso los instaladores quedan como artifacts del run, sin release.

## Permisos y llamadas

- `setPermissionRequestHandler` concede micrófono/cámara/captura solo al origen
  `app://nexa`.
- `setDisplayMediaRequestHandler` es obligatorio en Electron: sin él
  `getDisplayMedia` no devuelve nada. En macOS se usa el selector del sistema;
  en Windows/Linux, la ventana `picker.html` con `desktopCapturer`.
- macOS pide además el permiso de **Grabación de pantalla** del sistema la
  primera vez que se comparte pantalla.

## OAuth de GitHub (IDE)

El callback vuelve por el navegador del sistema, que no sabe abrir `app://`. La
app registra el scheme `nexa://`: el frontend manda `origin=nexa://auth`
(`frontend/lib/github.ts`), el backend lo acepta (`DESKTOP_ORIGIN` en
`backend/app/routers/github.py`) y `handleDeepLink()` lo traduce a
`app://nexa/app/ide`.

## Pendiente

- **Icono**: no hay logo en el repo, así que se usa el de Electron por defecto.
  Poner `build/icon.icns` (macOS, ≥512×512), `build/icon.ico` (Windows) y
  `build/icon.png` (Linux).
- **Firma / notarización**: sin firmar, macOS avisará de desarrollador no
  identificado y Windows mostrará SmartScreen.

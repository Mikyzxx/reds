// Proceso principal de NEXA escritorio.
//
// La app es el export estático del frontend (desktop/out) servido por un
// protocolo propio `app://nexa`. No se usa file:// a propósito: un scheme
// registrado como `standard` + `secure` mantiene un origen real, que es lo que
// necesitan localStorage (nexa_token/nexa_user) y el contexto seguro que exige
// WebRTC. El backend es remoto (NEXT_PUBLIC_API_URL embebido en el build).
const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const APP_ORIGIN = "app://nexa";
const ROOT = path.join(__dirname, "out");
const isMac = process.platform === "darwin";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

/** Resuelve una ruta de la URL a un archivo dentro de out/, sin permitir
 * salirse del directorio. Devuelve null si el destino no existe. */
function resolveFile(pathname) {
  const decoded = decodeURIComponent(pathname).split("?")[0];
  const target = path.normalize(path.join(ROOT, decoded));
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) return null;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    const index = path.join(target, "index.html");
    return fs.existsSync(index) ? index : null;
  }
  return fs.existsSync(target) ? target : null;
}

function registerAppProtocol() {
  protocol.handle("app", async (request) => {
    const { pathname } = new URL(request.url);
    // `trailingSlash: true` exporta cada ruta como <ruta>/index.html; el
    // fallback cubre navegaciones sin barra final y rutas desconocidas.
    const file =
      resolveFile(pathname) ?? resolveFile(pathname.replace(/\/?$/, "/"));
    if (!file) {
      const res = await net.fetch(
        pathToFileURL(path.join(ROOT, "404.html")).toString(),
      );
      return new Response(res.body, { status: 404, headers: res.headers });
    }
    return net.fetch(pathToFileURL(file).toString());
  });
}

/** Permisos de medios: solo para nuestro propio origen. */
function configurePermissions(ses) {
  const ALLOWED = new Set(["media", "display-capture", "clipboard-sanitized-write"]);
  // Ojo: no usar new URL(url).origin aquí — en Node los esquemas no especiales
  // (app://) devuelven "null" como origen y se denegaría todo.
  const fromApp = (url) =>
    url === APP_ORIGIN || url.startsWith(APP_ORIGIN + "/");

  ses.setPermissionRequestHandler((contents, permission, callback) => {
    callback(ALLOWED.has(permission) && fromApp(contents.getURL()));
  });
  // Electron serializa el origen como URL completa ("app://nexa/", con barra
  // final); sin normalizarla el check falla y enumerateDevices() devuelve los
  // dispositivos sin label/deviceId (la lista de micros/cámaras sale vacía).
  ses.setPermissionCheckHandler((_contents, permission, origin) =>
    ALLOWED.has(permission) && origin.replace(/\/$/, "") === APP_ORIGIN,
  );

  // Sin este handler getDisplayMedia falla en Electron. En macOS delegamos en
  // el selector del sistema; en Windows/Linux se elige con una ventana propia.
  ses.setDisplayMediaRequestHandler(
    async (request, callback) => {
      if (isMac) return callback({ useSystemPicker: true });
      try {
        const sources = await desktopCapturer.getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 320, height: 200 },
        });
        const chosen = await pickSource(sources);
        // audio: "loopback" comparte el audio del sistema en Windows
        callback(
          chosen
            ? { video: chosen, audio: process.platform === "win32" ? "loopback" : undefined }
            : { video: undefined },
        );
      } catch {
        callback({ video: undefined });
      }
    },
    { useSystemPicker: isMac },
  );
}

/** Ventana modal con las miniaturas de pantallas/ventanas disponibles. */
function pickSource(sources) {
  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      width: 720,
      height: 520,
      resizable: false,
      title: "Compartir pantalla",
      webPreferences: { preload: path.join(__dirname, "preload.js") },
    });

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      ipcMain.removeHandler("picker:sources");
      ipcMain.removeListener("picker:choose", onChoose);
      resolve(value);
      if (!picker.isDestroyed()) picker.close();
    };

    const onChoose = (_event, id) =>
      finish(sources.find((s) => s.id === id) ?? null);

    ipcMain.handle("picker:sources", () =>
      sources.map((s) => ({
        id: s.id,
        name: s.name,
        thumbnail: s.thumbnail.toDataURL(),
      })),
    );
    ipcMain.on("picker:choose", onChoose);
    picker.on("closed", () => finish(null));
    picker.loadFile(path.join(__dirname, "picker.html"));
  });
}

/** Escaneo mDNS de backends NEXA en la red local (el backend se anuncia como
 * `_nexa._tcp`, ver backend/app/discovery.py). El renderer lo invoca desde el
 * login ("Buscar en mi red") vía preload. Un solo escaneo a la vez: pulsar de
 * nuevo mientras corre reutiliza la promesa en curso. */
let scanInFlight = null;

/** Un backend en Docker en esta misma máquina no puede anunciarse por mDNS
 * (la red bridge no saca multicast a la LAN), pero sí publica su puerto en
 * localhost: se sondea /api/health directamente y se valida el campo
 * `service` para no confundirlo con cualquier otra cosa en el 8000. */
async function probeLocalServer() {
  try {
    const res = await fetch("http://127.0.0.1:8000/api/health", {
      signal: AbortSignal.timeout(1500),
    });
    const body = await res.json();
    if (body?.service !== "nexa-api") return null;
    return { name: "NEXA (este equipo)", url: "http://localhost:8000" };
  } catch {
    return null;
  }
}

function scanLanServers() {
  if (scanInFlight) return scanInFlight;
  const mdnsScan = new Promise((resolve) => {
    let bonjour;
    try {
      const { Bonjour } = require("bonjour-service");
      bonjour = new Bonjour();
    } catch {
      return resolve([]);
    }
    const found = new Map(); // url -> {name, url}
    const browser = bonjour.find({ type: "nexa" }, (service) => {
      const ip = (service.addresses ?? []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a));
      if (!ip) return;
      const url = `http://${ip}:${service.port}`;
      found.set(url, { name: service.name, url });
    });
    setTimeout(() => {
      browser.stop();
      bonjour.destroy();
      resolve([...found.values()]);
    }, 2500);
  });
  scanInFlight = Promise.all([probeLocalServer(), mdnsScan])
    .then(([local, lan]) => (local ? [local, ...lan] : lan))
    .finally(() => {
      scanInFlight = null;
    });
  return scanInFlight;
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0b0b0d",
    titleBarStyle: isMac ? "hiddenInset" : "default",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  // enlaces externos (GitHub, adjuntos…) al navegador del sistema
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(APP_ORIGIN)) {
      event.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.loadURL(`${APP_ORIGIN}/`);
  return mainWindow;
}

/** Deep link `nexa://auth/app/ide?...`: el OAuth de GitHub vuelve por el
 * navegador del sistema, que no sabe abrir app://. Traducimos la ruta y la
 * query a la ventana principal. */
function handleDeepLink(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return;
  }
  if (parsed.protocol !== "nexa:") return;
  const target = `${APP_ORIGIN}${parsed.pathname || "/"}${parsed.search}`;
  const win = mainWindow ?? createWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
  win.loadURL(target);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const link = argv.find((a) => a.startsWith("nexa://"));
    if (link) handleDeepLink(link);
    else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.setAsDefaultProtocolClient("nexa");

  app.whenReady().then(() => {
    registerAppProtocol();
    configurePermissions(session.defaultSession);
    ipcMain.handle("discovery:scan", () => scanLanServers());
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (!isMac) app.quit();
  });
}

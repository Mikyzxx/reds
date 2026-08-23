import axios, { type AxiosProgressEvent } from "axios";

// Vacío = mismo origen: el frontend proxea /api y /ws al backend (ver
// next.config.ts), así funciona igual en localhost que compartido por ngrok.
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

export function wsBase(): string {
  if (API_URL) return API_URL.replace(/^http/, "ws");
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}`;
}

/** Convierte rutas de archivos servidos por el backend (/api/avatars/…,
 * /api/files/…) en URL absoluta cuando el frontend NO proxea /api (producción
 * con NEXT_PUBLIC_API_URL): una src relativa moriría en el host del frontend. */
export function assetUrl(path: string | null | undefined): string {
  if (!path) return "";
  return path.startsWith("/") ? `${API_URL}${path}` : path;
}

/** Origen público de la app, para enlaces pensados para compartir. En la web
 * es el propio origen; en escritorio `window.location.origin` sería `app://…`
 * (inservible fuera de la app), así que ahí se fija NEXT_PUBLIC_WEB_URL. */
export const WEB_URL = process.env.NEXT_PUBLIC_WEB_URL ?? "";

export function shareUrl(pathAndQuery: string): string {
  const base = WEB_URL || window.location.origin;
  return `${base.replace(/\/$/, "")}${pathAndQuery}`;
}

const TOKEN_KEY = "nexa_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Instancia compartida de axios: baseURL vacía en dev (proxy mismo origen)
// o NEXT_PUBLIC_API_URL en producción.
const client = axios.create({ baseURL: API_URL });

// Adjunta el Bearer token en cada petición; se lee al momento del envío (no
// al crear la instancia) para reflejar login/logout sin recargar.
client.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Traduce cualquier error de axios a ApiError, extrayendo `detail` del
 * cuerpo JSON de FastAPI. Sin `response` = fallo de red / petición abortada. */
function toApiError(e: unknown, networkMsg = "Error de red"): ApiError {
  if (axios.isAxiosError(e)) {
    if (e.response) {
      const { status, data } = e.response;
      const detail =
        data && typeof (data as { detail?: unknown }).detail === "string"
          ? (data as { detail: string }).detail
          : `Error ${status}`;
      return new ApiError(status, detail);
    }
    return new ApiError(0, networkMsg);
  }
  return new ApiError(0, e instanceof Error ? e.message : "Error desconocido");
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  try {
    const res = await client.request<T>({
      url: path,
      method: options.method ?? "GET",
      // Los callers pasan body ya serializado con JSON.stringify; axios envía
      // los strings tal cual, sin re-serializar.
      data: options.body ?? undefined,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers as Record<string, string>),
      },
    });
    if (res.status === 204) return undefined as T;
    return res.data;
  } catch (e) {
    throw toApiError(e);
  }
}

/** Servidores ICE (STUN + TURN con credenciales efímeras) servidos por el
 * backend. Se cachean hasta que caduca el `ttl` para no pedirlos en cada join. */
let iceCache: { servers: RTCIceServer[]; expiresAt: number } | null = null;

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  if (iceCache && Date.now() < iceCache.expiresAt) return iceCache.servers;
  const res = await api<{ iceServers: RTCIceServer[]; ttl: number }>(
    "/api/ice-servers",
  );
  // margen de 60s para no usar una credencial que caduca a mitad de la llamada
  const ttlMs = Math.max(0, (res.ttl ?? 3600) - 60) * 1000;
  iceCache = { servers: res.iceServers, expiresAt: Date.now() + ttlMs };
  return res.iceServers;
}

/** Sube un archivo con multipart/form-data; no pasa por api() porque esta
 * fuerza Content-Type: application/json (el boundary lo pone el navegador).
 * `onProgress` recibe el porcentaje de subida (0–100). */
export async function apiUpload<T>(
  path: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<T> {
  const body = new FormData();
  body.append("file", file);
  try {
    const res = await client.post<T>(path, body, {
      onUploadProgress: (e: AxiosProgressEvent) => {
        // e.total es undefined cuando el tamaño no es computable
        if (onProgress && e.total)
          onProgress(Math.round((e.loaded / e.total) * 100));
      },
    });
    return res.data;
  } catch (e) {
    throw toApiError(e, "Error de red al subir");
  }
}

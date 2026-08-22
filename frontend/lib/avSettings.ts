// Preferencias de dispositivos de audio/video (estilo Discord): se guardan en
// localStorage y se aplican en caliente a la llamada activa vía CustomEvent
// (mismo patrón que "nexa:user-updated" en lib/auth.ts).

export type AvKind = "audioInput" | "audioOutput" | "videoInput";

const KEYS: Record<AvKind, string> = {
  audioInput: "nexa_audio_input",
  audioOutput: "nexa_audio_output",
  videoInput: "nexa_video_input",
};

export const AV_SETTINGS_EVENT = "nexa:av-settings";

export interface AvSettings {
  /** deviceId preferido; "" = dispositivo por defecto del sistema */
  audioInput: string;
  audioOutput: string;
  videoInput: string;
}

export function getAvSettings(): AvSettings {
  if (typeof window === "undefined") {
    return { audioInput: "", audioOutput: "", videoInput: "" };
  }
  return {
    audioInput: localStorage.getItem(KEYS.audioInput) ?? "",
    audioOutput: localStorage.getItem(KEYS.audioOutput) ?? "",
    videoInput: localStorage.getItem(KEYS.videoInput) ?? "",
  };
}

export function setAvSetting(kind: AvKind, deviceId: string) {
  if (deviceId) localStorage.setItem(KEYS[kind], deviceId);
  else localStorage.removeItem(KEYS[kind]);
  // avisa a los hooks montados (useVoiceCall) para aplicar el cambio en vivo
  window.dispatchEvent(
    new CustomEvent(AV_SETTINGS_EVENT, { detail: { kind, deviceId } }),
  );
}

// --- Mute persistente (estilo Discord): si sales silenciado, vuelves a
// entrar silenciado en la siguiente llamada -------------------------------

const JOIN_MUTED_KEY = "nexa_join_muted";

export function getJoinMuted(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(JOIN_MUTED_KEY) === "1";
}

export function setJoinMuted(muted: boolean) {
  if (muted) localStorage.setItem(JOIN_MUTED_KEY, "1");
  else localStorage.removeItem(JOIN_MUTED_KEY);
}

/** Constraints de micrófono respetando el dispositivo preferido. */
export function micConstraints(): MediaTrackConstraints {
  const { audioInput } = getAvSettings();
  return {
    ...(audioInput ? { deviceId: { exact: audioInput } } : {}),
    echoCancellation: true,
    noiseSuppression: true,
  };
}

/** Constraints de cámara respetando el dispositivo preferido. */
export function camConstraints(): MediaTrackConstraints {
  const { videoInput } = getAvSettings();
  return {
    ...(videoInput ? { deviceId: { exact: videoInput } } : {}),
    width: { ideal: 1280 },
    height: { ideal: 720 },
  };
}

/** ¿El navegador permite elegir dispositivo de salida? (Safari viejo: no). */
export function sinkSelectionSupported(): boolean {
  return (
    typeof HTMLAudioElement !== "undefined" &&
    "setSinkId" in HTMLAudioElement.prototype
  );
}

/** Aplica la salida preferida a un elemento de audio (best-effort). */
export function applySink(audio: HTMLAudioElement, deviceId?: string) {
  if (!sinkSelectionSupported()) return;
  const id = deviceId ?? getAvSettings().audioOutput;
  // "" restaura la salida por defecto del sistema
  (audio as HTMLAudioElement & { setSinkId(id: string): Promise<void> })
    .setSinkId(id)
    .catch(() => {
      /* dispositivo desconectado o sin permiso: se queda en el default */
    });
}

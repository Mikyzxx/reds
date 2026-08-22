"use client";

import { useCallback, useEffect, useState } from "react";

export interface MediaDeviceLists {
  audioInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
}

const EMPTY: MediaDeviceLists = {
  audioInputs: [],
  audioOutputs: [],
  videoInputs: [],
};

/**
 * Enumera los dispositivos de audio/video y se mantiene al día con
 * `devicechange` (conectar/desconectar hardware). Si los labels vienen vacíos
 * (aún sin permiso de mic), abre un getUserMedia efímero para desbloquearlos.
 */
export function useMediaDevices() {
  const [devices, setDevices] = useState<MediaDeviceLists>(EMPTY);

  const refresh = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      let list = await navigator.mediaDevices.enumerateDevices();
      const needsPermission = list
        .filter((d) => d.kind === "audioinput")
        .every((d) => !d.label);
      if (needsPermission) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
          });
          stream.getTracks().forEach((t) => t.stop());
          list = await navigator.mediaDevices.enumerateDevices();
        } catch {
          /* permiso denegado: se listan sin nombre */
        }
      }
      // sin permiso el navegador devuelve entradas con deviceId vacío, que
      // duplicarían la opción "Por defecto": fuera
      const usable = list.filter((d) => d.deviceId);
      setDevices({
        audioInputs: usable.filter((d) => d.kind === "audioinput"),
        audioOutputs: usable.filter((d) => d.kind === "audiooutput"),
        videoInputs: usable.filter((d) => d.kind === "videoinput"),
      });
    } catch {
      /* enumerateDevices no disponible */
    }
  }, []);

  useEffect(() => {
    // diferido: evita setState síncrono dentro del efecto
    queueMicrotask(() => void refresh());
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onChange = () => void refresh();
    md.addEventListener("devicechange", onChange);
    return () => md.removeEventListener("devicechange", onChange);
  }, [refresh]);

  return { ...devices, refresh };
}

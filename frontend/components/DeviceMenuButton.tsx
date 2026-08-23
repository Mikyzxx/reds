"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp } from "lucide-react";
import { useMediaDevices } from "@/hooks/useMediaDevices";
import {
  getAvSettings,
  setAvSetting,
  sinkSelectionSupported,
  type AvKind,
} from "@/lib/avSettings";

const TITLES: Record<AvKind, string> = {
  audioInput: "ENTRADA",
  audioOutput: "SALIDA",
  videoInput: "CÁMARA",
};

const FALLBACK: Record<AvKind, string> = {
  audioInput: "Micrófono",
  audioOutput: "Salida",
  videoInput: "Cámara",
};

/**
 * Caret (˅) estilo Discord adosado a un botón de la llamada: abre un menú
 * hacia arriba para cambiar de dispositivo sin salir de la sala. El cambio
 * se aplica en caliente vía setAvSetting → evento "nexa:av-settings"
 * (useVoiceCall lo escucha y hace replaceTrack / setSinkId).
 */
export default function DeviceMenuButton({
  kinds,
  className = "",
}: {
  /** secciones a mostrar, en orden (p. ej. mic: entrada + salida) */
  kinds: AvKind[];
  /** clases extra para el botón caret (para calzar con el botón vecino) */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { audioInputs, audioOutputs, videoInputs, refresh } = useMediaDevices();
  const [settings, setSettings] = useState(getAvSettings());

  // cerrar con clic fuera o Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const lists: Record<AvKind, MediaDeviceInfo[]> = {
    audioInput: audioInputs,
    audioOutput: audioOutputs,
    videoInput: videoInputs,
  };
  // sin setSinkId (Safari viejo) la sección de salida no tiene sentido
  const visible = kinds.filter(
    (k) => k !== "audioOutput" || sinkSelectionSupported(),
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        title="Elegir dispositivo"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void refresh();
        }}
        className={`flex h-full cursor-pointer items-center rounded-r-lg border bg-panel px-1.5 hover:border-cyan ${
          open ? "border-cyan/40 bg-cyan/10 text-cyan" : className
        }`}
      >
        <ChevronUp
          size={12}
          strokeWidth={2}
          className={`transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="fixed inset-x-2 bottom-20 z-50 rounded-lg border border-line2 bg-panel2 py-1 shadow-[0_8px_24px_rgba(16,24,40,.12)] sm:absolute sm:inset-x-auto sm:right-0 sm:bottom-full sm:mb-2 sm:w-64">
          {visible.map((kind) => (
            <div key={kind}>
              <div className="px-3 pt-2.5 pb-1 text-[10px] font-semibold text-fg3">
                {TITLES[kind]}
              </div>
              {[
                { deviceId: "", label: "Por defecto" },
                ...lists[kind].map((d, i) => ({
                  deviceId: d.deviceId,
                  label: d.label || `${FALLBACK[kind]} ${i + 1}`,
                })),
              ].map((d) => {
                const selected = settings[kind] === d.deviceId;
                return (
                  <button
                    key={d.deviceId || "__default"}
                    type="button"
                    onClick={() => {
                      setAvSetting(kind, d.deviceId);
                      setSettings(getAvSettings());
                    }}
                    className={`flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-cyan/10 ${
                      selected ? "text-cyan" : "text-fg2 hover:text-fg"
                    }`}
                  >
                    <span className="w-3 flex-none">
                      {selected && <Check size={11} strokeWidth={2.5} />}
                    </span>
                    <span className="truncate">{d.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

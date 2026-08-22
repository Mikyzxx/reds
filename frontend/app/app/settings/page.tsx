"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Mic, Volume2 } from "lucide-react";
import { useMediaDevices } from "@/hooks/useMediaDevices";
import {
  applySink,
  camConstraints,
  getAvSettings,
  micConstraints,
  setAvSetting,
  sinkSelectionSupported,
  type AvKind,
} from "@/lib/avSettings";

const SELECT_CLS =
  "w-full cursor-pointer border border-line2 bg-field px-2.5 py-2 font-mono text-[12px] text-fg outline-none focus:border-cyan/50";

/** Nombre presentable de un dispositivo (sin permiso el label viene vacío). */
function deviceLabel(d: MediaDeviceInfo, index: number, kind: string) {
  return d.label || `${kind} ${index + 1}`;
}

export default function SettingsPage() {
  const { audioInputs, audioOutputs, videoInputs } = useMediaDevices();
  const [settings, setSettings] = useState(getAvSettings());
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState(false);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);

  const onSelect = useCallback((kind: AvKind, deviceId: string) => {
    setAvSetting(kind, deviceId);
    setSettings(getAvSettings());
  }, []);

  // --- Medidor de nivel del micrófono elegido -----------------------------
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    (async () => {
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: micConstraints(),
          });
        } catch {
          // dispositivo guardado ya no existe: reintenta con el default
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        setMicError(false);
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(256);
        timer = setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          // rms 0..~0.5 → escala perceptible 0..100
          setMicLevel(Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 300)));
        }, 80);
      } catch {
        if (!cancelled) setMicError(true);
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
      setMicLevel(0);
    };
  }, [settings.audioInput]);

  // --- Beep de prueba por el dispositivo de salida elegido ----------------
  const playTestSound = useCallback(() => {
    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain).connect(dest);

    // el AudioContext no permite elegir salida en todos los navegadores;
    // un <audio> con setSinkId sí
    const audio = new Audio();
    audio.srcObject = dest.stream;
    applySink(audio);
    void audio.play().catch(() => {});
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
    osc.onended = () => {
      audio.srcObject = null;
      ctx.close().catch(() => {});
    };
  }, []);

  // --- Vista previa de cámara (solo bajo demanda) -------------------------
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const togglePreview = useCallback(async () => {
    if (previewStream) {
      previewStream.getTracks().forEach((t) => t.stop());
      setPreviewStream(null);
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: camConstraints(),
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      setPreviewStream(stream);
    } catch {
      /* sin cámara o permiso denegado */
    }
  }, [previewStream]);

  // si cambia la cámara elegida con la vista previa abierta, reabrirla
  useEffect(() => {
    if (!previewStream) return;
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: camConstraints(),
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        previewStream.getTracks().forEach((t) => t.stop());
        setPreviewStream(stream);
      } catch {
        /* mantiene la vista previa anterior */
      }
    })();
    return () => {
      cancelled = true;
    };
    // solo debe reaccionar al cambio de dispositivo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.videoInput]);

  // apagar la cámara al salir de la página
  useEffect(() => {
    return () => {
      setPreviewStream((s) => {
        s?.getTracks().forEach((t) => t.stop());
        return null;
      });
    };
  }, []);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = previewStream;
    }
  }, [previewStream]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center gap-4 border-b border-line px-4 py-4 sm:px-7 sm:py-5">
        <div>
          <div className="text-xl font-bold">Ajustes</div>
          <div className="mt-0.5 font-mono text-[11px] text-fg2">
            voz y video · entrada / salida
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-4 sm:p-7">
        <div className="flex max-w-md flex-col gap-7 border border-line2 bg-panel2 p-6">
          {/* ENTRADA — micrófono */}
          <section className="flex flex-col gap-2.5">
            <label className="flex items-center gap-1.5 font-mono text-[10px] tracking-[2px] text-fg2">
              <Mic size={11} strokeWidth={2} className="text-cyan/60" />
              ENTRADA — MICRÓFONO
            </label>
            <select
              value={settings.audioInput}
              onChange={(e) => onSelect("audioInput", e.target.value)}
              className={SELECT_CLS}
            >
              <option value="">Por defecto</option>
              {audioInputs.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {deviceLabel(d, i, "Micrófono")}
                </option>
              ))}
            </select>
            {micError ? (
              <div className="border border-red/40 bg-red/10 px-3 py-2 font-mono text-[11px] text-red-hi">
                ✕ No se pudo acceder al micrófono. Revisa permisos.
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[9px] tracking-[2px] text-fg3">
                  NIVEL
                </span>
                <div className="h-[6px] flex-1 border border-line2 bg-field">
                  <div
                    className="h-full bg-cyan transition-[width] duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* SALIDA — altavoces */}
          <section className="flex flex-col gap-2.5">
            <label className="flex items-center gap-1.5 font-mono text-[10px] tracking-[2px] text-fg2">
              <Volume2 size={11} strokeWidth={2} className="text-cyan/60" />
              SALIDA — ALTAVOCES
            </label>
            {sinkSelectionSupported() ? (
              <div className="flex gap-2">
                <select
                  value={settings.audioOutput}
                  onChange={(e) => onSelect("audioOutput", e.target.value)}
                  className={SELECT_CLS}
                >
                  <option value="">Por defecto</option>
                  {audioOutputs.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {deviceLabel(d, i, "Salida")}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={playTestSound}
                  className="flex-none cursor-pointer border border-line2 px-4 font-mono text-[11px] tracking-wide text-fg2 hover:border-cyan/50 hover:text-cyan"
                >
                  PROBAR
                </button>
              </div>
            ) : (
              <div className="border border-line2 bg-field px-3 py-2 font-mono text-[11px] text-fg3">
                Tu navegador no permite elegir el dispositivo de salida.
              </div>
            )}
          </section>

          {/* CÁMARA */}
          <section className="flex flex-col gap-2.5">
            <label className="flex items-center gap-1.5 font-mono text-[10px] tracking-[2px] text-fg2">
              <Camera size={11} strokeWidth={2} className="text-cyan/60" />
              CÁMARA
            </label>
            <div className="flex gap-2">
              <select
                value={settings.videoInput}
                onChange={(e) => onSelect("videoInput", e.target.value)}
                className={SELECT_CLS}
              >
                <option value="">Por defecto</option>
                {videoInputs.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {deviceLabel(d, i, "Cámara")}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={togglePreview}
                className={`flex-none cursor-pointer border px-4 font-mono text-[11px] tracking-wide ${
                  previewStream
                    ? "border-cyan/50 bg-cyan/10 text-cyan"
                    : "border-line2 text-fg2 hover:border-cyan/50 hover:text-cyan"
                }`}
              >
                {previewStream ? "CERRAR" : "VISTA PREVIA"}
              </button>
            </div>
            {previewStream && (
              <video
                ref={previewVideoRef}
                autoPlay
                playsInline
                muted
                className="aspect-video w-full border border-line2 bg-field object-cover"
              />
            )}
          </section>

          <p className="font-mono text-[10px] leading-relaxed text-fg3">
            Los cambios se guardan al instante y se aplican también a la
            llamada activa.
          </p>
        </div>
      </div>
    </div>
  );
}

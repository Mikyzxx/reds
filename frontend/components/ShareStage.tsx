"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  Maximize,
  Minimize,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { ShareStatsSnapshot } from "@/hooks/useVoiceCall";
import StatsOverlay from "./StatsOverlay";
import VideoSurface from "./VideoSurface";

/**
 * Layout de "compartiendo pantalla" estilo Google Meet: la captura grande a
 * la izquierda y una columna vertical de participantes a la derecha (16:9,
 * con scroll si son muchos). Clic derecho sobre la captura → estadísticas
 * de conexión; doble clic o botón → pantalla completa.
 */
export default function ShareStage({
  stream,
  ownerLabel,
  sampleStats,
  volume = null,
  onVolumeChange,
  children,
}: {
  /** stream de la pantalla; null mientras llega el track (placeholder) */
  stream: MediaStream | null;
  ownerLabel: string;
  /** muestreo de getStats() para el overlay; null = sin datos disponibles */
  sampleStats: (() => Promise<ShareStatsSnapshot | null>) | null;
  /** volumen local 0..1 del audio del share; null oculta el control */
  volume?: number | null;
  onVolumeChange?: (v: number) => void;
  children: ReactNode;
}) {
  const [showStats, setShowStats] = useState(false);
  // último volumen distinto de cero, para restaurar al des-silenciar
  const lastVolRef = useRef(1);
  if (volume != null && volume > 0) lastVolRef.current = volume;
  const VolIcon = volume === 0 ? VolumeX : volume != null && volume < 0.5 ? Volume1 : Volume2;
  const [fullscreen, setFullscreen] = useState(false);
  // fallback CSS ("modo teatro") si la API de fullscreen está bloqueada
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const isFull = fullscreen || cssFullscreen;

  // si cambia quién comparte (o se corta), cerrar el overlay
  useEffect(() => {
    if (!sampleStats) setShowStats(false);
  }, [sampleStats]);

  useEffect(() => {
    const onChange = () =>
      setFullscreen(document.fullscreenElement === panelRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!cssFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCssFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cssFullscreen]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    if (cssFullscreen) {
      setCssFullscreen(false);
      return;
    }
    const el = panelRef.current;
    if (!el) return;
    el.requestFullscreen().catch(() => setCssFullscreen(true));
  }, [cssFullscreen]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 sm:flex-row">
      <div
        ref={panelRef}
        onDoubleClick={toggleFullscreen}
        onContextMenu={(e) => {
          e.preventDefault();
          if (sampleStats) setShowStats((v) => !v);
        }}
        className={`flex items-center justify-center overflow-hidden rounded-xl border-2 border-(--color-cyan-vivid) bg-[#171c2b] ${
          cssFullscreen ? "fixed inset-0 z-50" : "relative min-w-0 flex-1"
        }`}
      >
        {stream ? (
          <VideoSurface stream={stream} contain />
        ) : (
          <div className="text-center">
            <div className="animate-nexapulse text-xs font-medium text-white/70">
              [ CONECTANDO PANTALLA ]
            </div>
          </div>
        )}
        <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-md bg-(--color-cyan-vivid) px-2 py-[3px] text-[11px] font-semibold text-white">
          {ownerLabel} · PANTALLA
          {stream != null && stream.getAudioTracks().length > 0 && (
            <Volume2 size={11} strokeWidth={2.5} />
          )}
        </span>
        {volume != null && onVolumeChange && (
          <div
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute bottom-2.5 left-2.5 z-10 flex items-center gap-2 rounded-md bg-[#0a0e18]/70 px-2.5 py-1.5 backdrop-blur-sm"
          >
            <button
              onClick={() =>
                onVolumeChange(volume === 0 ? lastVolRef.current : 0)
              }
              title={volume === 0 ? "Quitar silencio" : "Silenciar"}
              className={`cursor-pointer ${
                volume === 0 ? "text-red-hi" : "text-(--color-cyan-vivid)"
              }`}
            >
              <VolIcon size={13} strokeWidth={2} />
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volume * 100)}
              onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
              title="Volumen del audio compartido (solo para ti)"
              className="h-1 w-[90px] cursor-pointer accent-(--color-cyan-vivid)"
            />
            <span className="w-7 text-right text-[10px] text-white/70">
              {Math.round(volume * 100)}%
            </span>
          </div>
        )}
        <button
          onClick={toggleFullscreen}
          title={
            isFull ? "Salir de pantalla completa (Esc)" : "Pantalla completa"
          }
          className="absolute right-2.5 bottom-2.5 z-10 flex cursor-pointer items-center gap-1.5 rounded-md bg-[#0a0e18]/70 px-2.5 py-1.5 text-[11px] font-medium text-white/80 backdrop-blur-sm hover:text-(--color-cyan-vivid)"
        >
          {isFull ? (
            <Minimize size={12} strokeWidth={2} />
          ) : (
            <Maximize size={12} strokeWidth={2} />
          )}
          <span className="hidden sm:inline">
            {isFull ? "SALIR" : "COMPLETA"}
          </span>
        </button>
        {/* en táctil no hay clic derecho: botón visible para las estadísticas */}
        {sampleStats && (
          <button
            onClick={() => setShowStats((v) => !v)}
            title="Estadísticas de conexión"
            className="absolute top-2.5 right-2.5 z-10 cursor-pointer rounded-md bg-[#0a0e18]/70 p-1.5 text-white/80 backdrop-blur-sm hover:text-(--color-cyan-vivid) sm:hidden"
          >
            <Activity size={12} strokeWidth={2} />
          </button>
        )}
        {showStats && sampleStats && (
          <StatsOverlay sample={sampleStats} onClose={() => setShowStats(false)} />
        )}
      </div>
      {/* Móvil: fila horizontal scrollable bajo la captura; desktop: columna */}
      <div className="flex h-24 w-full flex-none flex-row gap-3 overflow-x-auto sm:h-auto sm:w-[240px] sm:flex-col sm:overflow-x-visible sm:overflow-y-auto [&>*]:aspect-video [&>*]:flex-none">
        {children}
      </div>
    </div>
  );
}

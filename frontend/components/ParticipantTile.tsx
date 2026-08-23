"use client";

import { useRef, useState } from "react";
import { Activity, MicOff, Volume1, Volume2, VolumeX } from "lucide-react";
import type { CallQuality, PeerStatsSnapshot } from "@/hooks/useVoiceCall";
import StatsOverlay from "./StatsOverlay";
import VideoSurface from "./VideoSurface";
import { assetUrl } from "@/lib/api";

export default function ParticipantTile({
  initials,
  name,
  label,
  speaking,
  muted,
  stream = null,
  avatarUrl = null,
  mirror = false,
  compact = false,
  volume = null,
  onVolumeChange,
  sampleStats = null,
  quality = null,
}: {
  initials: string;
  name: string;
  label?: string;
  speaking: boolean;
  muted: boolean;
  /** stream de cámara; si es null se muestra el avatar (foto o iniciales) */
  stream?: MediaStream | null;
  /** foto de perfil; si es null (o falla al cargar) se muestran las iniciales */
  avatarUrl?: string | null;
  mirror?: boolean;
  compact?: boolean;
  /** volumen local 0..1 de la voz de este peer; null oculta el control */
  volume?: number | null;
  onVolumeChange?: (v: number) => void;
  /** muestreo de getStats() de esta conexión (clic derecho → overlay);
   *  null desactiva el gesto */
  sampleStats?: (() => Promise<PeerStatsSnapshot | null>) | null;
  /** semáforo de red; null lo oculta (tile propio, o sin datos todavía) */
  quality?: CallQuality | null;
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [showStats, setShowStats] = useState(false);
  // en modo compacto (fila de tiles junto al share) el overlay no cabe;
  // el render del overlay ya depende de esto, así que no hace falta
  // resetear showStats cuando cambia
  const statsEnabled = sampleStats != null && !compact;
  // último volumen distinto de cero, para restaurar al des-silenciar
  const lastVolRef = useRef(1);
  if (volume != null && volume > 0) lastVolRef.current = volume;
  const VolIcon =
    volume === 0 ? VolumeX : volume != null && volume < 0.5 ? Volume1 : Volume2;

  return (
    <div
      onContextMenu={(e) => {
        if (!statsEnabled) return;
        e.preventDefault();
        setShowStats((v) => !v);
      }}
      className={`group relative flex items-center justify-center overflow-hidden rounded-xl border-2 bg-[#171c2b] ${
        speaking ? "border-(--color-cyan-vivid)" : "border-transparent"
      }`}
      style={{
        backgroundImage:
          "linear-gradient(160deg,#232c42 0%,#171c2b 100%)",
      }}
    >
      {stream ? (
        <VideoSurface stream={stream} mirror={mirror} />
      ) : avatarUrl && !avatarFailed ? (
        <img
          src={assetUrl(avatarUrl)}
          alt={name}
          onError={() => setAvatarFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div
          className={`flex items-center justify-center rounded-full bg-white/10 font-semibold text-white ${
            compact ? "h-10 w-10 text-xs" : "h-16 w-16 text-lg"
          }`}
        >
          {initials}
        </div>
      )}

      <span
        className={`absolute bottom-2.5 left-3 flex items-center gap-1.5 rounded-md bg-[#0a0e18]/65 px-2 py-1 text-[11px] font-medium ${
          speaking ? "text-(--color-cyan-vivid)" : "text-white"
        }`}
      >
        {/* semáforo de red; con buena conexión no se dibuja nada */}
        {quality && quality !== "good" && (
          <SignalBars quality={quality} />
        )}
        <span>
          {name}
          {speaking ? " · hablando" : ""}
          {muted ? " · mic off" : ""}
          {label ? ` ${label}` : ""}
        </span>
      </span>

      {muted && (
        <span className="absolute top-2.5 right-3 flex items-center gap-1 rounded-md bg-[#b4325a]/85 px-2 py-1 text-[10px] font-semibold text-white">
          <MicOff size={10} strokeWidth={2} />
          Silenciado
        </span>
      )}

      {speaking && !muted && (
        <span className="absolute top-2.5 right-3 flex h-3.5 items-end gap-[3px]">
          <span className="animate-nexapulse h-1.5 w-[3px] bg-(--color-cyan-vivid) [animation-duration:1s]" />
          <span className="animate-nexapulse h-3 w-[3px] bg-(--color-cyan-vivid) [animation-duration:.7s]" />
          <span className="animate-nexapulse h-[9px] w-[3px] bg-(--color-cyan-vivid) [animation-duration:1.3s]" />
        </span>
      )}

      {/* en táctil no hay clic derecho: botón visible para las estadísticas */}
      {statsEnabled && (
        <button
          onClick={() => setShowStats((v) => !v)}
          title="Estadísticas de conexión"
          className="absolute top-2.5 left-3 z-10 cursor-pointer rounded-md bg-[#0a0e18]/65 p-1.5 text-white/80 backdrop-blur-sm hover:text-(--color-cyan-vivid) sm:hidden"
        >
          <Activity size={11} strokeWidth={2} />
        </button>
      )}
      {showStats && statsEnabled && sampleStats && (
        <StatsOverlay sample={sampleStats} onClose={() => setShowStats(false)} />
      )}

      {volume != null && onVolumeChange && (
        <div
          className={`absolute right-2 bottom-2 z-10 flex items-center gap-1.5 rounded-md bg-[#0a0e18]/70 px-1.5 py-1 backdrop-blur-sm transition-opacity ${
            volume === 0 ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <button
            onClick={() => onVolumeChange(volume === 0 ? lastVolRef.current : 0)}
            title={
              volume === 0
                ? "Quitar silencio (solo para ti)"
                : "Silenciar (solo para ti)"
            }
            className={`cursor-pointer ${
              volume === 0 ? "text-red-hi" : "text-(--color-cyan-vivid)"
            }`}
          >
            <VolIcon size={12} strokeWidth={2} />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
            title="Volumen de esta persona (solo para ti)"
            className="h-1 w-14 cursor-pointer accent-(--color-cyan-vivid)"
          />
        </div>
      )}
    </div>
  );
}

/** Tres barras tipo cobertura móvil: 2 encendidas en "fair", 1 en "poor". */
function SignalBars({ quality }: { quality: CallQuality }) {
  const lit = quality === "fair" ? 2 : 1;
  const color = quality === "fair" ? "bg-(--color-amber)" : "bg-red-hi";
  const heights = ["h-[5px]", "h-[8px]", "h-[11px]"];
  return (
    <span
      title={quality === "poor" ? "Conexión inestable" : "Conexión con retardo"}
      className="flex h-3 items-end gap-[2px]"
    >
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[3px] ${h} ${i < lit ? color : "bg-white/25"}`}
        />
      ))}
    </span>
  );
}

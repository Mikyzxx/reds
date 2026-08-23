"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, X } from "lucide-react";
import type { PeerStatsSnapshot, ShareStatsSnapshot } from "@/hooks/useVoiceCall";

function fmtBitrate(kbps: number): string {
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(2)} Mbps` : `${kbps} kbps`;
}

/** forma interna común a los snapshots del share (solo video) y de peer */
interface NormalStats {
  timestamp: number;
  direction: "inbound" | "outbound";
  audioBytes: number;
  videoBytes: number;
  audioCodec: string | null;
  videoCodec: string | null;
  frameWidth: number | null;
  frameHeight: number | null;
  fps: number | null;
  packetsLost: number | null;
  jitterMs: number | null;
  rttMs: number | null;
}

function normalize(s: ShareStatsSnapshot | PeerStatsSnapshot): NormalStats {
  if ("bytes" in s) {
    // ShareStatsSnapshot: un solo contador de bytes, siempre de video
    return {
      ...s,
      audioBytes: 0,
      videoBytes: s.bytes,
      audioCodec: null,
      videoCodec: s.codec,
    };
  }
  return s;
}

/** kbps por delta de bytes entre dos muestras; null mientras no hay dos */
function bitrate(
  prev: NormalStats | null,
  cur: NormalStats,
  pick: (s: NormalStats) => number,
): number | null {
  if (!prev || cur.timestamp <= prev.timestamp || pick(cur) < pick(prev))
    return null;
  return Math.round(((pick(cur) - pick(prev)) * 8) / (cur.timestamp - prev.timestamp));
}

/** Panel "estadísticas para nerds" sobre la pantalla compartida o un tile. */
export default function StatsOverlay({
  sample,
  onClose,
}: {
  sample: () => Promise<ShareStatsSnapshot | PeerStatsSnapshot | null>;
  onClose: () => void;
}) {
  const [stats, setStats] = useState<NormalStats | null>(null);
  const [audioKbps, setAudioKbps] = useState<number | null>(null);
  const [videoKbps, setVideoKbps] = useState<number | null>(null);
  const prevRef = useRef<NormalStats | null>(null);

  // ref con el último sample: los tiles pasan arrows inline que cambian de
  // identidad en cada re-render del padre (flags de "hablando"); sin el ref
  // el intervalo de muestreo se reiniciaría constantemente
  const sampleRef = useRef(sample);
  useEffect(() => {
    sampleRef.current = sample;
  }, [sample]);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const raw = await sampleRef.current();
      if (!alive) return;
      const s = raw ? normalize(raw) : null;
      if (s) {
        const prev = prevRef.current;
        const a = bitrate(prev, s, (x) => x.audioBytes);
        const v = bitrate(prev, s, (x) => x.videoBytes);
        if (a != null) setAudioKbps(a);
        if (v != null) setVideoKbps(v);
        prevRef.current = s;
      }
      setStats(s);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const hasAudio = stats != null && (stats.audioBytes > 0 || stats.audioCodec != null);
  const hasVideo = stats != null && (stats.videoBytes > 0 || stats.videoCodec != null);

  const rows: [string, string][] = [];
  if (stats) {
    rows.push([
      "DIRECCIÓN",
      stats.direction === "inbound" ? "↓ bajada" : "↑ subida",
    ]);
    if (hasAudio) {
      rows.push(
        ["AUDIO", audioKbps != null ? fmtBitrate(audioKbps) : "midiendo…"],
        ["CÓDEC AUDIO", stats.audioCodec?.replace("audio/", "") ?? "—"],
      );
    }
    if (hasVideo) {
      rows.push(
        ["VIDEO", videoKbps != null ? fmtBitrate(videoKbps) : "midiendo…"],
        [
          "RESOLUCIÓN",
          stats.frameWidth && stats.frameHeight
            ? `${stats.frameWidth}×${stats.frameHeight}${
                stats.fps ? ` @ ${Math.round(stats.fps)}fps` : ""
              }`
            : "—",
        ],
        ["CÓDEC VIDEO", stats.videoCodec?.replace("video/", "") ?? "—"],
      );
    }
    rows.push(
      ["PERDIDOS", stats.packetsLost != null ? String(stats.packetsLost) : "—"],
      ["JITTER", stats.jitterMs != null ? `${stats.jitterMs} ms` : "—"],
      ["RTT", stats.rttMs != null ? `${stats.rttMs} ms` : "—"],
    );
  }

  return (
    <div
      className="absolute top-2.5 right-2.5 z-10 w-[230px] max-w-[calc(100%-1.25rem)] rounded-lg border border-line bg-panel/95 px-3 py-2.5 font-mono text-[10px] leading-relaxed shadow-[0_8px_24px_rgba(16,24,40,.12)] backdrop-blur-sm"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="mb-1.5 flex items-center gap-1.5 border-b border-line pb-1.5 font-sans text-[11px] font-semibold text-cyan">
        <Activity size={11} strokeWidth={2} />
        ESTADÍSTICAS
        <button
          onClick={onClose}
          className="ml-auto cursor-pointer text-fg3 hover:text-red"
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      </div>
      {stats ? (
        <dl>
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-fg3">{k}</dt>
              <dd className="text-fg">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="animate-nexapulse py-1 text-fg3">esperando datos…</div>
      )}
    </div>
  );
}

"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";
import { useRouter } from "next/navigation";
import ChatPanel from "@/components/ChatPanel";
import DeviceMenuButton from "@/components/DeviceMenuButton";
import ParticipantTile from "@/components/ParticipantTile";
import ShareStage from "@/components/ShareStage";
import { useCallSession } from "@/contexts/CallContext";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { api } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { uploadAttachment } from "@/lib/chat";
import type { Group } from "@/lib/types";

export default function CallRoomPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = use(params);
  const router = useRouter();
  const id = Number(groupId);

  const [group, setGroup] = useState<Group | null>(null);
  const [copied, setCopied] = useState(false);
  const me = getStoredUser();

  const {
    status,
    error,
    peers,
    micOn,
    camOn,
    sharing,
    selfSpeaking,
    localCamStream,
    localScreenStream,
    toggleMic,
    toggleCam,
    toggleShare,
    sampleShareStats,
    samplePeerStats,
    shareVolume,
    setShareVolume,
    peerVolumes,
    setPeerVolume,
    joinCall,
    leaveCall,
    chatMessages,
    chatUnread,
    sendChatMessage,
    setChatOpen,
  } = useCallSession();

  const [chatOpen, setChatOpenLocal] = useState(false);
  const isMobile = useIsMobile();

  // al entrar a la sala el chat se abre por defecto; en móvil no (el panel
  // cubre la llamada). En efecto y no en el useState para no romper la
  // hidratación (el servidor no conoce el ancho de pantalla).
  useEffect(() => {
    if (window.matchMedia("(min-width: 640px)").matches) {
      setChatOpenLocal(true);
    }
  }, []);

  // getDisplayMedia no existe en iOS Safari: el botón COMPARTIR se decide en
  // cliente (en SSR navigator no existe y provocaría un hydration mismatch)
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(
      typeof navigator.mediaDevices?.getDisplayMedia === "function",
    );
  }, []);

  // avisar al hook cuándo el panel está visible (gobierna los no-leídos);
  // al salir de la página el panel queda cerrado para que cuente de nuevo
  useEffect(() => {
    setChatOpen(chatOpen);
    return () => setChatOpen(false);
  }, [chatOpen, setChatOpen]);

  // conecta al entrar a la sala; si ya estábamos conectados a este mismo
  // grupo (volviendo de otra sección) es un no-op, no reconecta
  useEffect(() => {
    joinCall(id);
  }, [id, joinCall]);

  useEffect(() => {
    api<Group[]>("/api/groups")
      .then((gs) => setGroup(gs.find((g) => g.id === id) ?? null))
      .catch(() => {});
  }, [id]);

  const total = peers.length + 1;
  // En móvil los tiles van en 1–2 columnas; en desktop hasta 3
  const cols = isMobile
    ? total <= 2
      ? 1
      : 2
    : total <= 1
      ? 1
      : total <= 4
        ? 2
        : 3;

  // pantalla activa: la mía o la de un peer (una a la vez)
  const sharingPeer = peers.find((p) => p.shareStreamId != null) ?? null;
  const peerScreenStream =
    sharingPeer?.videoStreams.find((s) => s.id === sharingPeer.shareStreamId) ??
    null;
  const shareActive = sharing || sharingPeer != null;

  const shareStream = sharing ? localScreenStream : peerScreenStream;
  const shareTrack = shareStream?.getVideoTracks()[0] ?? null;
  const sharingPeerId = sharing ? null : (sharingPeer?.userId ?? null);

  // ref con la última sampleShareStats: viene del contexto de la llamada, y
  // el compiler no puede probar que es estable aunque en runtime lo es
  // (useCallback con deps [] en useVoiceCall) — así evitamos que "cambie" en
  // el arreglo de dependencias de abajo.
  const sampleShareStatsRef = useRef(sampleShareStats);
  useEffect(() => {
    sampleShareStatsRef.current = sampleShareStats;
  }, [sampleShareStats]);

  // mismo motivo para las estadísticas por participante (clic derecho en tile)
  const samplePeerStatsRef = useRef(samplePeerStats);
  useEffect(() => {
    samplePeerStatsRef.current = samplePeerStats;
  }, [samplePeerStats]);

  // sharingPeerId se deriva de `peers` (viene del contexto de la llamada);
  // el React Compiler no puede probar que ese origen es estable y por eso
  // se niega a preservar esta memoización manual — es un falso positivo
  // conocido con valores derivados de contexto, no aplica acá.
  /* eslint-disable react-hooks/preserve-manual-memoization */
  const sampleStats = useCallback(
    () =>
      shareTrack
        ? sampleShareStatsRef.current(shareTrack, sharingPeerId)
        : Promise.resolve(null),
    [shareTrack, sharingPeerId],
  );
  /* eslint-enable react-hooks/preserve-manual-memoization */

  function copyLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  const tiles = (
    <>
      <ParticipantTile
        initials={me?.initials ?? "?"}
        name={`Tú${me ? ` · ${me.display_name}` : ""}`}
        speaking={selfSpeaking}
        muted={!micOn}
        stream={localCamStream}
        avatarUrl={me?.avatar_url ?? null}
        mirror
        compact={shareActive}
        sampleStats={() => samplePeerStatsRef.current(null)}
      />
      {peers.map((p) => {
        const cameraStream =
          p.videoStreams.find((s) => s.id !== p.shareStreamId) ?? null;
        return (
          <ParticipantTile
            key={p.userId}
            initials={p.initials}
            name={p.displayName}
            label={
              p.connectionState !== "connected" &&
              p.connectionState !== "signaling"
                ? `· ${p.connectionState}`
                : p.connectionState === "signaling"
                  ? "· conectando"
                  : undefined
            }
            speaking={p.speaking}
            muted={p.muted}
            stream={p.camOn ? cameraStream : null}
            avatarUrl={p.avatarUrl}
            compact={shareActive}
            volume={peerVolumes[p.userId] ?? 1}
            onVolumeChange={(v) => setPeerVolume(p.userId, v)}
            sampleStats={() => samplePeerStatsRef.current(p.userId)}
          />
        );
      })}
    </>
  );

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col px-3 py-3 sm:px-6 sm:py-5">
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4 sm:gap-3">
        <span
          className={`h-2 w-2 rounded-full ${
            status === "connected"
              ? "animate-nexapulse bg-red [animation-duration:1.6s]"
              : "bg-fg3"
          }`}
        />
        <span className="text-base font-bold">
          Sala · {group?.name ?? `#${groupId}`}
        </span>
        <span className="text-xs font-medium text-fg2">
          {status === "connecting" && "Conectando…"}
          {status === "connected" &&
            `En vivo · ${total} participante${total === 1 ? "" : "s"}`}
          {status === "error" && "Desconectado"}
        </span>
        <button
          onClick={copyLink}
          className="ml-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-line2 bg-panel px-3.5 py-[7px] text-xs font-medium text-fg2 hover:border-cyan hover:text-cyan"
        >
          {copied ? (
            <Check size={12} strokeWidth={2.5} className="text-green" />
          ) : (
            <Link2 size={12} strokeWidth={2} />
          )}
          <span className="hidden sm:inline">
            {copied ? "Copiado" : "Copiar enlace"}
          </span>
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-red/30 bg-red/10 px-3.5 py-2.5 text-xs font-medium text-red-hi">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          {shareActive ? (
            <ShareStage
              stream={shareStream}
              ownerLabel={sharing ? "Tú" : (sharingPeer?.displayName ?? "")}
              sampleStats={shareTrack ? sampleStats : null}
              volume={
                !sharing && (shareStream?.getAudioTracks().length ?? 0) > 0
                  ? shareVolume
                  : null
              }
              onVolumeChange={setShareVolume}
            >
              {tiles}
            </ShareStage>
          ) : (
            <div
              className="grid min-h-0 flex-1 gap-3"
              style={{
                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                gridAutoRows: "1fr",
              }}
            >
              {tiles}
              {peers.length === 0 && status === "connected" && (
                <div className="flex items-center justify-center rounded-xl border border-dashed border-line2 text-xs text-fg3">
                  Esperando a que alguien más entre…
                </div>
              )}
            </div>
          )}
        </div>
        {chatOpen && (
          <ChatPanel
            myUserId={me?.id ?? 0}
            messages={chatMessages}
            onSend={sendChatMessage}
            onClose={() => setChatOpenLocal(false)}
            onUpload={(file, onProgress) =>
              uploadAttachment(id, file, onProgress)
            }
          />
        )}
      </div>

      <div className="flex flex-wrap justify-center gap-2 pt-3 pb-1 sm:gap-3 sm:pt-[18px]">
        <div className="flex items-stretch">
          <button
            onClick={toggleMic}
            title="Micrófono"
            className={`flex w-12 cursor-pointer items-center justify-center gap-1.5 rounded-l-lg border py-3 text-xs font-semibold hover:border-cyan sm:w-24 ${
              micOn
                ? "border-line2 bg-panel text-fg"
                : "border-red/40 bg-red/10 text-red-hi"
            }`}
          >
            {micOn ? (
              <Mic size={13} strokeWidth={2} />
            ) : (
              <MicOff size={13} strokeWidth={2} />
            )}
            <span className="hidden sm:inline">Mic</span>
          </button>
          <DeviceMenuButton
            kinds={["audioInput", "audioOutput"]}
            className="-ml-px border-line2 text-fg2"
          />
        </div>
        <div className="flex items-stretch">
          <button
            onClick={toggleCam}
            title="Cámara"
            className={`flex w-12 cursor-pointer items-center justify-center gap-1.5 rounded-l-lg border py-3 text-xs font-semibold hover:border-cyan sm:w-24 ${
              camOn
                ? "border-line2 bg-panel text-fg"
                : "border-red/40 bg-red/10 text-red-hi"
            }`}
          >
            {camOn ? (
              <Video size={13} strokeWidth={2} />
            ) : (
              <VideoOff size={13} strokeWidth={2} />
            )}
            <span className="hidden sm:inline">Cámara</span>
          </button>
          <DeviceMenuButton
            kinds={["videoInput"]}
            className="-ml-px border-line2 text-fg2"
          />
        </div>
        {canShare && (
          <button
            onClick={toggleShare}
            disabled={sharingPeer != null}
            title={
              sharingPeer != null
                ? `${sharingPeer.displayName} está compartiendo`
                : "Compartir pantalla"
            }
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
              sharing
                ? "w-12 border-cyan/30 bg-cyan/10 text-cyan hover:bg-cyan/20 sm:w-[190px]"
                : "w-12 border-line2 bg-panel text-fg hover:border-cyan sm:w-[130px]"
            }`}
          >
            <MonitorUp size={13} strokeWidth={2} />
            <span className="hidden sm:inline">
              {sharing ? "Dejar de compartir" : "Compartir"}
            </span>
          </button>
        )}
        <button
          onClick={() => setChatOpenLocal((v) => !v)}
          title="Chat de la sala"
          className={`relative flex w-12 cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-3 text-xs font-semibold hover:border-cyan sm:w-24 ${
            chatOpen
              ? "border-cyan/30 bg-cyan/10 text-cyan"
              : "border-line2 bg-panel text-fg"
          }`}
        >
          <MessageSquare size={13} strokeWidth={2} />
          <span className="hidden sm:inline">Chat</span>
          {chatUnread > 0 && !chatOpen && (
            <span className="absolute -top-1.5 -right-1.5 rounded-full bg-cyan px-1.5 py-px text-[9px] font-bold text-white">
              {chatUnread}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            leaveCall();
            router.push("/app/calls");
          }}
          title="Salir de la llamada"
          className="flex w-12 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-red py-3 text-xs font-semibold text-white shadow-[0_1px_3px_rgba(192,51,79,.3)] hover:bg-red-hi sm:w-24"
        >
          <PhoneOff size={13} strokeWidth={2} />
          <span className="hidden sm:inline">Salir</span>
        </button>
      </div>
    </div>
  );
}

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
  const cols = total <= 1 ? 1 : total <= 4 ? 2 : 3;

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
          />
        );
      })}
    </>
  );

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col px-6 py-5">
      <div className="mb-4 flex items-center gap-3">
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
        <span className="font-mono text-[11px] text-fg2">
          {status === "connecting" && "CONECTANDO…"}
          {status === "connected" &&
            `EN VIVO · ${total} participante${total === 1 ? "" : "s"}`}
          {status === "error" && "DESCONECTADO"}
        </span>
        <button
          onClick={copyLink}
          className="ml-auto flex cursor-pointer items-center gap-1.5 border border-line2 px-3.5 py-[7px] font-mono text-[10px] tracking-wide text-fg2 hover:border-cyan hover:text-cyan"
        >
          {copied ? (
            <Check size={12} strokeWidth={2.5} className="text-green" />
          ) : (
            <Link2 size={12} strokeWidth={2} />
          )}
          {copied ? "COPIADO" : "COPIAR ENLACE"}
        </button>
      </div>

      {error && (
        <div className="mb-3 border border-red/40 bg-red/10 px-3 py-2 font-mono text-[11px] text-red-hi">
          ✕ {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          {shareActive ? (
            <ShareStage
              stream={shareStream}
              ownerLabel={sharing ? "TÚ" : (sharingPeer?.displayName ?? "").toUpperCase()}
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
                <div className="flex items-center justify-center border border-dashed border-line2 font-mono text-[11px] text-fg3">
                  esperando a que alguien más entre…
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

      <div className="flex justify-center gap-3 pt-[18px] pb-1">
        <div className="flex items-stretch">
          <button
            onClick={toggleMic}
            className={`flex w-24 cursor-pointer items-center justify-center gap-1.5 border py-3 font-mono text-[11px] tracking-wide hover:border-cyan ${
              micOn
                ? "border-line2 bg-transparent text-[#b9c6d2]"
                : "border-red/50 bg-red/10 text-red-hi"
            }`}
          >
            {micOn ? (
              <Mic size={13} strokeWidth={2} />
            ) : (
              <MicOff size={13} strokeWidth={2} />
            )}
            MIC
          </button>
          <DeviceMenuButton
            kinds={["audioInput", "audioOutput"]}
            className="-ml-px border-line2 text-fg2"
          />
        </div>
        <div className="flex items-stretch">
          <button
            onClick={toggleCam}
            className={`flex w-24 cursor-pointer items-center justify-center gap-1.5 border py-3 font-mono text-[11px] tracking-wide hover:border-cyan ${
              camOn
                ? "border-line2 bg-transparent text-[#b9c6d2]"
                : "border-red/50 bg-red/10 text-red-hi"
            }`}
          >
            {camOn ? (
              <Video size={13} strokeWidth={2} />
            ) : (
              <VideoOff size={13} strokeWidth={2} />
            )}
            CÁM
          </button>
          <DeviceMenuButton
            kinds={["videoInput"]}
            className="-ml-px border-line2 text-fg2"
          />
        </div>
        <button
          onClick={toggleShare}
          disabled={sharingPeer != null}
          title={
            sharingPeer != null
              ? `${sharingPeer.displayName} está compartiendo`
              : undefined
          }
          className={`flex cursor-pointer items-center justify-center gap-1.5 border py-3 font-mono text-[11px] tracking-wide disabled:cursor-not-allowed disabled:opacity-50 ${
            sharing
              ? "w-[190px] border-cyan bg-cyan/15 text-cyan hover:bg-cyan/25"
              : "w-[130px] border-line2 text-[#b9c6d2] hover:border-cyan"
          }`}
        >
          <MonitorUp size={13} strokeWidth={2} />
          {sharing ? "DEJAR DE COMPARTIR" : "COMPARTIR"}
        </button>
        <button
          onClick={() => setChatOpenLocal((v) => !v)}
          className={`relative flex w-24 cursor-pointer items-center justify-center gap-1.5 border py-3 font-mono text-[11px] tracking-wide hover:border-cyan ${
            chatOpen
              ? "border-cyan bg-cyan/15 text-cyan"
              : "border-line2 bg-transparent text-[#b9c6d2]"
          }`}
        >
          <MessageSquare size={13} strokeWidth={2} />
          CHAT
          {chatUnread > 0 && !chatOpen && (
            <span className="absolute -top-1.5 -right-1.5 bg-cyan px-1.5 py-px font-mono text-[9px] font-semibold text-[#04121a]">
              {chatUnread}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            leaveCall();
            router.push("/app/calls");
          }}
          className="flex w-24 cursor-pointer items-center justify-center gap-1.5 border border-red bg-red py-3 font-mono text-[11px] tracking-wide text-white hover:bg-red-hi"
        >
          <PhoneOff size={13} strokeWidth={2} />
          SALIR
        </button>
      </div>
    </div>
  );
}

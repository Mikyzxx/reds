"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Check,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import ChatPanel from "@/components/ChatPanel";
import DeviceMenuButton from "@/components/DeviceMenuButton";
import ParticipantTile from "@/components/ParticipantTile";
import RosterPanel from "@/components/RosterPanel";
import ShareStage from "@/components/ShareStage";
import { useCallSession } from "@/contexts/CallContext";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { api, shareUrl } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import { uploadAttachment } from "@/lib/chat";
import { removeMember, setMemberRole } from "@/lib/groups";
import { canModerate } from "@/lib/groups";
import type { Group } from "@/lib/types";

/** Duración en h:mm:ss (o m:ss si no llega a la hora). */
function formatElapsed(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** La sala se identifica con `?g=<id>` y no con un segmento dinámico: el build
 * de escritorio exporta el sitio estático (`output: "export"`) y los ids viven
 * en la BD, así que no hay forma de prerenderizar `[groupId]`. */
function CallRoom() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = Number(searchParams.get("g"));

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
    peerQuality,
    forceMute,
    forceCamOff,
    forceShareStop,
    kickFromCall,
    moderationNotice,
    dismissModerationNotice,
    callStartedAt,
    joinCall,
    leaveCall,
    openRoom,
    messages,
    unread,
    unreadMention,
    typing,
    hasMore,
    loadingMore,
    loadOlder,
    setPanelOpen,
    notifyTyping,
    sendChatMessage,
    editChatMessage,
    deleteChatMessage,
  } = useCallSession();

  const [chatOpen, setChatOpenLocal] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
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
    setPanelOpen(chatOpen);
    return () => setPanelOpen(false);
  }, [chatOpen, setPanelOpen]);

  // conecta al entrar a la sala; si ya estábamos conectados a este mismo
  // grupo (volviendo de otra sección) es un no-op, no reconecta
  useEffect(() => {
    joinCall(id);
  }, [id, joinCall]);

  // el canal de sala sigue a la página; si además hay llamada activa, el
  // contexto lo ancla a ella y esto es un no-op
  useEffect(() => {
    openRoom(id);
    return () => openRoom(null);
  }, [id, openRoom]);

  useEffect(() => {
    api<Group[]>("/api/groups")
      .then((gs) => setGroup(gs.find((g) => g.id === id) ?? null))
      .catch(() => {});
  }, [id]);

  // sin `?g=` válido no hay sala que abrir (enlace roto o entrada directa)
  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) router.replace("/app/calls");
  }, [id, router]);

  // Cronómetro de la llamada. Todo el trabajo ocurre dentro del temporizador:
  // ni se lee el reloj al renderizar ni se toca el estado en el cuerpo del
  // efecto, que es lo que el compilador de React no admite. El precio es que
  // la duración aparece un segundo tarde, y no se ve.
  const [elapsedTick, setElapsedTick] = useState<string | null>(null);
  const running = callStartedAt != null && status === "connected";
  useEffect(() => {
    if (!running || callStartedAt == null) return;
    const timer = setInterval(
      () => setElapsedTick(formatElapsed(Date.now() - callStartedAt)),
      1000,
    );
    return () => clearInterval(timer);
  }, [running, callStartedAt]);

  // al colgar, el último valor calculado deja de mostrarse
  const elapsed = running ? elapsedTick : null;

  const myRole = group?.my_role ?? null;
  const iModerate = canModerate(myRole);

  // Las acciones que cambian la membresía van por REST y devuelven el grupo
  // actualizado; las de la llamada (silenciar, sacar) van por el WebSocket.
  const changeRole = useCallback(
    async (userId: number, role: "admin" | "member") => {
      setGroup(await setMemberRole(id, userId, role));
    },
    [id],
  );

  const expelFromGroup = useCallback(
    async (userId: number) => {
      setGroup(await removeMember(id, userId));
    },
    [id],
  );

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
  // el placeholder de "esperando" ocupa una celda más de la grilla
  const waitingAlone = peers.length === 0 && status === "connected";
  const rows = Math.ceil((total + (waitingAlone ? 1 : 0)) / cols);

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
    navigator.clipboard.writeText(shareUrl(`/app/calls/room?g=${id}`)).then(() => {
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
            quality={peerQuality[p.userId] ?? null}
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
              : status === "reconnecting"
                ? "animate-nexapulse bg-amber [animation-duration:1s]"
                : "bg-fg3"
          }`}
        />
        <span className="text-base font-bold">
          Sala · {group?.name ?? `#${id}`}
        </span>
        <span className="text-xs font-medium text-fg2">
          {status === "connecting" && "Conectando…"}
          {status === "reconnecting" && "Reconectando…"}
          {status === "connected" &&
            `En vivo · ${total} participante${total === 1 ? "" : "s"}${
              elapsed ? ` · ${elapsed}` : ""
            }`}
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

      {moderationNotice && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-(--color-amber)/30 bg-(--color-amber)/10 px-3.5 py-2.5 text-xs font-medium text-(--color-amber)">
          {moderationNotice}
          <button
            onClick={dismissModerationNotice}
            className="ml-auto cursor-pointer opacity-70 hover:opacity-100"
            title="Descartar"
          >
            ✕
          </button>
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
            <div className="flex min-h-0 flex-1 items-center justify-center [container-type:size]">
              {/* la grilla mantiene tiles 16:9: su ancho es el mayor que cabe
                  sin que la altura (derivada del aspect-ratio) desborde */}
              <div
                className="grid max-h-full w-full gap-3"
                style={{
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gridAutoRows: "1fr",
                  aspectRatio: `${16 * cols} / ${9 * rows}`,
                  width: `min(100cqw, calc(100cqh * ${(16 * cols) / (9 * rows)}))`,
                }}
              >
                {tiles}
                {waitingAlone && (
                  <div className="flex items-center justify-center rounded-xl border border-dashed border-line2 text-xs text-fg3">
                    Esperando a que alguien más entre…
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        {rosterOpen && (
          <RosterPanel
            peers={peers}
            members={group?.members ?? []}
            self={{
              userId: me?.id ?? 0,
              displayName: me ? `${me.display_name} (tú)` : "Tú",
              initials: me?.initials ?? "",
              avatarUrl: me?.avatar_url ?? null,
              muted: !micOn,
              camOn,
              sharing,
              speaking: selfSpeaking,
            }}
            myRole={myRole}
            peerVolumes={peerVolumes}
            onVolumeChange={setPeerVolume}
            onForceMute={forceMute}
            onForceCamOff={forceCamOff}
            onForceShareStop={forceShareStop}
            onKick={kickFromCall}
            onSetRole={changeRole}
            onRemoveFromGroup={expelFromGroup}
            onClose={() => setRosterOpen(false)}
          />
        )}
        {chatOpen && (
          <ChatPanel
            myUserId={me?.id ?? 0}
            messages={messages}
            members={group?.members ?? []}
            typing={typing}
            canModerate={iModerate}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadOlder={loadOlder}
            onTyping={notifyTyping}
            onSend={sendChatMessage}
            onEdit={editChatMessage}
            onDelete={deleteChatMessage}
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
          onClick={() => setRosterOpen((v) => !v)}
          title="Participantes"
          className={`relative flex w-12 cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-3 text-xs font-semibold hover:border-cyan sm:w-24 ${
            rosterOpen
              ? "border-cyan/30 bg-cyan/10 text-cyan"
              : "border-line2 bg-panel text-fg"
          }`}
        >
          <Users size={13} strokeWidth={2} />
          <span className="hidden sm:inline">Gente</span>
          {iModerate && (
            <span
              title="Puedes moderar esta sala"
              className="absolute -top-1 -right-1 h-1.5 w-1.5 rounded-full bg-(--color-amber)"
            />
          )}
        </button>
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
          {unread > 0 && !chatOpen && (
            <span
              title={unreadMention ? "Te han mencionado" : undefined}
              className={`absolute -top-1.5 -right-1.5 rounded-full px-1.5 py-px text-[9px] font-bold text-white ${
                unreadMention ? "animate-nexapulse bg-red" : "bg-cyan"
              }`}
            >
              {unreadMention ? `@${unread}` : unread}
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

// useSearchParams obliga a un límite de Suspense para poder prerenderizar la
// página (imprescindible con `output: "export"` en el build de escritorio).
export default function CallRoomPage() {
  return (
    <Suspense fallback={null}>
      <CallRoom />
    </Suspense>
  );
}

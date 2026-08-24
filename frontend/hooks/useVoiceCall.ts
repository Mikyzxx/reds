"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchIceServers, getToken, wsBase } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import {
  AV_SETTINGS_EVENT,
  applySink,
  camConstraints,
  getJoinMuted,
  micConstraints,
  setJoinMuted,
} from "@/lib/avSettings";
import { playSound } from "@/lib/sounds";
import type { PeerInfo } from "@/lib/types";

/** Fallback si /api/ice-servers no responde: solo STUN, o sea llamadas que
 * funcionan en la misma LAN pero no tras NAT simétrico. Mejor eso que no
 * poder llamar en absoluto. */
const FALLBACK_ICE: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
];

/** Reintentos de reconexión del WebSocket: backoff exponencial 1s→30s. */
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;
/** Latido hacia el servidor; el backend corta a los 45s de silencio. */
const PING_INTERVAL_MS = 20_000;
/** Intentos de restartIce() antes de dar la conexión con un peer por perdida. */
const MAX_ICE_RESTARTS = 2;

/** Cada cuánto se muestrea getStats() para el semáforo de calidad. */
const QUALITY_INTERVAL_MS = 3000;

export type CallQuality = "good" | "fair" | "poor";

/** Semáforo a partir del RTT y de los paquetes perdidos en el último intervalo.
 * Los umbrales son los típicos de voz: por encima de ~300ms de ida y vuelta la
 * conversación ya se pisa, y una pérdida sostenida se oye como cortes. */
function classifyQuality(
  rttMs: number | null,
  lostDelta: number,
): CallQuality {
  if ((rttMs != null && rttMs > 300) || lostDelta > 15) return "poor";
  if ((rttMs != null && rttMs > 150) || lostDelta > 3) return "fair";
  return "good";
}

/** iOS/Safari (y Chrome) no exponen `navigator.mediaDevices` fuera de un
 * contexto seguro (HTTPS o localhost): en http://<ip>:3000 desde un teléfono
 * no hay permisos que pedir, el navegador bloquea mic/cámara de raíz. */
function insecureMediaError(): string | null {
  if (typeof navigator !== "undefined" && navigator.mediaDevices) return null;
  return "El navegador bloquea micrófono y cámara porque la página no usa HTTPS. Abre la app desde un túnel https (p. ej. ngrok http 3000).";
}

export type CallStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error";

export interface CallPeer extends PeerInfo {
  speaking: boolean;
  connectionState: RTCPeerConnectionState | "signaling";
  /** streams de video recibidos; cámara vs pantalla se resuelve con shareStreamId */
  videoStreams: MediaStream[];
}

interface SignalMessage {
  type: string;
  [key: string]: unknown;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  /** perfect negotiation */
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  /** transceivers fijos (ver createEntry): togglear medios usa replaceTrack +
   * direction, nunca addTrack/removeTrack, para no romper el orden de m-lines
   * en renegociaciones futuras. */
  micTx: RTCRtpTransceiver;
  camTx: RTCRtpTransceiver;
  screenVideoTx: RTCRtpTransceiver;
  screenAudioTx: RTCRtpTransceiver;
  /** candidatos llegados antes del setRemoteDescription; se aplican después.
   * Sin esto se perdían en silencio y la conexión podía quedarse en "failed". */
  pendingCandidates: RTCIceCandidateInit[];
  /** restartIce() consumidos; a partir de MAX_ICE_RESTARTS se cierra la PC */
  iceRestarts: number;
}

/** Muestra puntual de getStats() sobre la conexión con un participante:
 * voz (mic) siempre, y cámara si está encendida. Los bytes son acumulados;
 * el bitrate se calcula por delta entre muestras (ver StatsOverlay). */
export interface PeerStatsSnapshot {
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

/** Muestra puntual de getStats() sobre el video compartido (acumulados). */
export interface ShareStatsSnapshot {
  timestamp: number;
  direction: "inbound" | "outbound";
  bytes: number;
  frameWidth: number | null;
  frameHeight: number | null;
  fps: number | null;
  codec: string | null;
  packetsLost: number | null;
  jitterMs: number | null;
  rttMs: number | null;
}

/**
 * Llamada WebRTC en malla (mesh): voz + cámara opcional + compartir pantalla.
 * - señalización por WebSocket contra el backend
 * - renegociación con "perfect negotiation" (polite = userId mayor)
 * - detección de "hablando" con AnalyserNode sobre cada stream de audio
 *
 * `groupId` null = sin llamada activa. Este hook vive en el layout (ver
 * CallProvider) para que la conexión sobreviva a la navegación entre
 * secciones; solo se desconecta cuando `groupId` pasa a null o cambia.
 */
export function useVoiceCall(groupId: number | null) {
  const [status, setStatus] = useState<CallStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  // mute persistente (estilo Discord): entra silenciado si salió silenciado
  const [micOn, setMicOn] = useState(() => !getJoinMuted());
  const [camOn, setCamOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [peers, setPeers] = useState<CallPeer[]>([]);
  const [selfSpeaking, setSelfSpeaking] = useState(false);
  const [localCamStream, setLocalCamStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] =
    useState<MediaStream | null>(null);
  // volumen local (solo de este espectador) del audio de pantalla remota
  const [shareVolume, setShareVolumeState] = useState(1);
  const shareVolumeRef = useRef(1);
  // volumen local de la voz de cada peer (userId → 0..1)
  const [peerVolumes, setPeerVolumesState] = useState<Record<number, number>>(
    {},
  );
  const peerVolumesRef = useRef<Record<number, number>>({});

  // instante (reloj local) en que empezó la llamada en curso, para el
  // cronómetro. Se deriva de los segundos transcurridos que manda el
  // servidor: una marca absoluta suya obligaría a que ambos relojes
  // coincidieran y a acertar con la zona horaria.
  const [callStartedAt, setCallStartedAt] = useState<number | null>(null);

  // calidad de red por participante (userId → good | fair | poor)
  const [peerQuality, setPeerQuality] = useState<Record<number, CallQuality>>(
    {},
  );

  // clave estable de participantes: evita reiniciar el muestreo en cada
  // re-render (los objetos CallPeer cambian de identidad constantemente)
  const peerIdsKey = peers
    .map((p) => p.userId)
    .sort((a, b) => a - b)
    .join(",");

  const wsRef = useRef<WebSocket | null>(null);
  // se puebla desde /api/ice-servers antes de crear ninguna PeerConnection
  const iceServersRef = useRef<RTCIceServer[]>(FALLBACK_ICE);
  const entriesRef = useRef<Map<number, PeerEntry>>(new Map());
  // un <audio> por stream (mic y audio de pantalla de un mismo peer conviven)
  const audioElsRef = useRef<Map<number, Map<string, HTMLAudioElement>>>(
    new Map(),
  );
  // shareStreamId anunciado por cada peer (accesible desde ontrack)
  const shareIdsRef = useRef<Map<number, string | null>>(new Map());
  // última sesión (epoch del backend) conocida de cada peer: permite descartar
  // señales de una sesión ya reemplazada (peer-left tardío tras un refresh)
  const peerSessionsRef = useRef<Map<number, number>>(new Map());
  const analysersRef = useRef<Map<number | "self", AnalyserNode>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  // Contenedores estables para el msid saliente: el stream asociado a un
  // transceiver se fija al crearlo y replaceTrack() NO lo cambia, así que el
  // id que ve el receptor es el de estos y no el de getDisplayMedia/getUserMedia.
  // Por eso "share-start" anuncia screenOut().id (ver toggleShare).
  const camOutRef = useRef<MediaStream | null>(null);
  const screenOutRef = useRef<MediaStream | null>(null);
  const camOut = useCallback(() => (camOutRef.current ??= new MediaStream()), []);
  const screenOut = useCallback(
    () => (screenOutRef.current ??= new MediaStream()),
    [],
  );
  const closedRef = useRef(false);
  const myIdRef = useRef<number>(getStoredUser()?.id ?? 0);
  // Las órdenes de moderación llegan en handleMessage, que se define antes que
  // toggleMic/toggleCam/stopShare; el ref rompe esa dependencia circular.
  const selfActionsRef = useRef<{
    mute: () => void;
    camOff: () => void;
    shareStop: () => void;
  } | null>(null);
  // ¿llegó a establecerse la conexión? gobierna el sonido de salida al colgar
  const wasConnectedRef = useRef(false);

  // motivo del último rechazo o de la última orden recibida, para avisar en la UI
  const [moderationNotice, setModerationNotice] = useState<string | null>(null);

  const send = useCallback((msg: SignalMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const updatePeer = useCallback(
    (userId: number, patch: Partial<CallPeer>) => {
      setPeers((prev) =>
        prev.map((p) => (p.userId === userId ? { ...p, ...patch } : p)),
      );
    },
    [],
  );

  const attachAnalyser = useCallback(
    (key: number | "self", stream: MediaStream) => {
      try {
        const ctx = (audioCtxRef.current ??= new AudioContext());
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        analysersRef.current.set(key, analyser);
      } catch {
        /* sin detección de voz; la llamada sigue funcionando */
      }
    },
    [],
  );

  /**
   * Sube el techo del encoder para la pantalla: hasta 60fps y 8 Mbps,
   * degradando resolución antes que fluidez si falta ancho de banda.
   */
  const boostScreenSenders = useCallback(() => {
    entriesRef.current.forEach(({ screenVideoTx }) => {
      const sender = screenVideoTx.sender;
      if (!sender.track) return;
      (async () => {
        try {
          const params = sender.getParameters();
          params.degradationPreference = "maintain-framerate";
          if (!params.encodings?.length) params.encodings = [{}];
          params.encodings[0].maxFramerate = 60;
          params.encodings[0].maxBitrate = 8_000_000;
          await sender.setParameters(params);
        } catch {
          /* navegadores viejos: se queda con los defaults */
        }
      })();
    });
  }, []);

  const createEntry = useCallback(
    (peerId: number): PeerEntry => {
      const existing = entriesRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });

      // Transceivers fijos: se crean una sola vez, en este orden, y nunca se
      // agregan/quitan m-lines después. Prender o apagar cámara/pantalla solo
      // cambia replaceTrack() + direction (ver toggleCam/toggleShare), nunca
      // addTrack/removeTrack — eso es lo que rompía la renegociación tras
      // varios toggles ("the order of m-lines in subsequent offer doesn't
      // match order from previous offer/answer").
      const micTrack = micStreamRef.current?.getAudioTracks()[0] ?? null;
      const micTx = micTrack
        ? pc.addTransceiver(micTrack, {
            direction: "sendrecv",
            streams: [micStreamRef.current!],
          })
        : pc.addTransceiver("audio", { direction: "recvonly" });

      // Los transceivers de cámara/pantalla se asocian SIEMPRE al contenedor
      // estable (camOut/screenOut), tanto si ya hay track como si no: así el
      // msid que recibe el peer coincide con el id anunciado por señalización.
      const camTrack = camStreamRef.current?.getVideoTracks()[0] ?? null;
      const camTx = pc.addTransceiver(camTrack ?? "video", {
        direction: camTrack ? "sendrecv" : "recvonly",
        streams: [camOut()],
      });

      const screenVideoTrack = screenStreamRef.current?.getVideoTracks()[0] ?? null;
      const screenVideoTx = pc.addTransceiver(screenVideoTrack ?? "video", {
        direction: screenVideoTrack ? "sendrecv" : "recvonly",
        streams: [screenOut()],
      });

      const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0] ?? null;
      const screenAudioTx = pc.addTransceiver(screenAudioTrack ?? "audio", {
        direction: screenAudioTrack ? "sendrecv" : "recvonly",
        streams: [screenOut()],
      });

      const entry: PeerEntry = {
        pc,
        polite: myIdRef.current > peerId,
        makingOffer: false,
        ignoreOffer: false,
        micTx,
        camTx,
        screenVideoTx,
        screenAudioTx,
        pendingCandidates: [],
        iceRestarts: 0,
      };
      entriesRef.current.set(peerId, entry);
      // si ya estamos compartiendo pantalla, el sender nuevo también va a 60fps
      boostScreenSenders();

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          send({
            type: "offer",
            target: peerId,
            sdp: pc.localDescription!.sdp,
          });
        } catch {
          /* la renegociación se reintenta en la próxima señal */
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          send({
            type: "ice-candidate",
            target: peerId,
            candidate: e.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (e) => {
        const stream = e.streams[0] ?? new MediaStream([e.track]);
        if (e.track.kind === "audio") {
          let els = audioElsRef.current.get(peerId);
          if (!els) {
            els = new Map();
            audioElsRef.current.set(peerId, els);
          }
          let audio = els.get(stream.id);
          if (!audio) {
            audio = new Audio();
            audio.autoplay = true;
            applySink(audio); // salida preferida (Ajustes)
            els.set(stream.id, audio);
          }
          audio.srcObject = stream;
          audio.play().catch(() => {});
          const isScreenAudio = stream.id === shareIdsRef.current.get(peerId);
          if (isScreenAudio) {
            audio.volume = shareVolumeRef.current;
            // al dejar de compartir, el track termina: retirar su <audio>
            e.track.onended = () => {
              const el = audioElsRef.current.get(peerId)?.get(stream.id);
              if (el) {
                el.srcObject = null;
                audioElsRef.current.get(peerId)?.delete(stream.id);
              }
            };
          } else {
            audio.volume = peerVolumesRef.current[peerId] ?? 1;
            // solo la voz del mic alimenta el detector de "hablando"
            attachAnalyser(peerId, stream);
          }
          return;
        }
        // video (cámara o pantalla)
        setPeers((prev) =>
          prev.map((p) =>
            p.userId === peerId
              ? {
                  ...p,
                  videoStreams: [
                    ...p.videoStreams.filter((s) => s.id !== stream.id),
                    stream,
                  ],
                }
              : p,
          ),
        );
        const dropIfEmpty = () => {
          if (stream.getVideoTracks().every((t) => t.readyState === "ended")) {
            setPeers((prev) =>
              prev.map((p) =>
                p.userId === peerId
                  ? {
                      ...p,
                      videoStreams: p.videoStreams.filter(
                        (s) => s.id !== stream.id,
                      ),
                    }
                  : p,
              ),
            );
          }
        };
        e.track.onended = dropIfEmpty;
        e.track.onmute = dropIfEmpty;
      };

      pc.onconnectionstatechange = () => {
        updatePeer(peerId, { connectionState: pc.connectionState });
        if (pc.connectionState === "closed") {
          entriesRef.current.delete(peerId);
          return;
        }
        if (pc.connectionState !== "failed") return;

        // "failed" no siempre es definitivo: un cambio de red (wifi→datos) o
        // un candidato caducado se recuperan con un ICE restart. Solo el lado
        // impolite renegocia, para no provocar glare.
        if (entry.iceRestarts < MAX_ICE_RESTARTS && !entry.polite) {
          entry.iceRestarts += 1;
          try {
            pc.restartIce();
          } catch {
            /* navegador sin restartIce: se cae al cierre en el próximo failed */
          }
          return;
        }
        // el polite espera a que el otro lado reinicie; si aun así no vuelve,
        // se agota el margen y se cierra
        if (entry.polite && entry.iceRestarts < MAX_ICE_RESTARTS) {
          entry.iceRestarts += 1;
          return;
        }
        pc.close();
        entriesRef.current.delete(peerId);
      };

      return entry;
    },
    [attachAnalyser, boostScreenSenders, camOut, screenOut, send, updatePeer],
  );

  /** Aplica los candidatos que llegaron antes de tener descripción remota. */
  const flushCandidates = useCallback(async (entry: PeerEntry) => {
    const queued = entry.pendingCandidates;
    entry.pendingCandidates = [];
    for (const candidate of queued) {
      try {
        await entry.pc.addIceCandidate(candidate);
      } catch {
        /* candidato de una negociación ya superada */
      }
    }
  }, []);

  const asCallPeer = (info: PeerInfo): CallPeer => ({
    ...info,
    speaking: false,
    connectionState: "signaling",
    videoStreams: [],
  });

  /** Destruye todo el estado de un peer: PC, <audio>, analizador y su tile.
   * Se usa al irse y también al detectar una sesión nueva del mismo usuario
   * (refresh): su PC vieja tiene el DTLS ya establecido y no puede aceptar la
   * offer de la conexión nueva, hay que recrearla desde cero. Los volúmenes
   * por peer (peerVolumesRef) se conservan: el ontrack nuevo los reaplica. */
  const destroyPeer = useCallback((userId: number) => {
    entriesRef.current.get(userId)?.pc.close();
    entriesRef.current.delete(userId);
    audioElsRef.current.get(userId)?.forEach((a) => {
      a.srcObject = null;
      a.remove();
    });
    audioElsRef.current.delete(userId);
    shareIdsRef.current.delete(userId);
    analysersRef.current.delete(userId);
    setPeers((prev) => prev.filter((p) => p.userId !== userId));
  }, []);

  const handleMessage = useCallback(
    async (msg: SignalMessage) => {
      switch (msg.type) {
        case "peers": {
          const infos = msg.peers as PeerInfo[];
          infos.forEach((p) => {
            // entry previa de una sesión distinta: destruirla antes de crear
            // la nueva (tras dropPeerConnections no debería quedar ninguna,
            // pero así el handler es robusto por sí mismo)
            if (
              entriesRef.current.has(p.userId) &&
              peerSessionsRef.current.get(p.userId) !== p.session
            ) {
              destroyPeer(p.userId);
            }
            if (p.session !== undefined) {
              peerSessionsRef.current.set(p.userId, p.session);
            }
          });
          infos.forEach((p) => shareIdsRef.current.set(p.userId, p.shareStreamId));
          setPeers(infos.map(asCallPeer));
          const elapsed = msg.elapsedSeconds as number | undefined;
          setCallStartedAt(
            elapsed == null ? null : Date.now() - elapsed * 1000,
          );
          setStatus("connected");
          // en una reconexión ya sonó al entrar: no repetirlo en cada corte
          if (!wasConnectedRef.current) playSound("entrada");
          wasConnectedRef.current = true;
          // crear la pc (con nuestros tracks) dispara onnegotiationneeded → offer
          infos.forEach((p) => createEntry(p.userId));
          break;
        }
        case "peer-joined": {
          const info = msg.peer as PeerInfo;
          // si ya teníamos una PC hacia este usuario, su sesión anterior murió
          // sin peer-left (refresh): destruirla y esperar su offer nueva
          if (entriesRef.current.has(info.userId)) destroyPeer(info.userId);
          if (info.session !== undefined) {
            peerSessionsRef.current.set(info.userId, info.session);
          }
          shareIdsRef.current.set(info.userId, info.shareStreamId);
          setPeers((prev) => [
            ...prev.filter((p) => p.userId !== info.userId),
            asCallPeer(info),
          ]);
          playSound("entrada"); // alguien entró
          // el recién llegado inicia la negociación hacia nosotros
          break;
        }
        case "peer-left": {
          const userId = msg.userId as number;
          const session = msg.session as number | undefined;
          const known = peerSessionsRef.current.get(userId);
          // peer-left tardío de una sesión ya reemplazada (el usuario refrescó
          // y su join nuevo llegó antes): no tocar la PC nueva
          if (session !== undefined && known !== undefined && session !== known) {
            break;
          }
          destroyPeer(userId);
          peerSessionsRef.current.delete(userId);
          playSound("salida"); // alguien salió
          break;
        }
        case "peer-mute": {
          updatePeer(msg.userId as number, { muted: msg.muted as boolean });
          break;
        }
        case "peer-cam": {
          const userId = msg.userId as number;
          const camOn = msg.camOn as boolean;
          setPeers((prev) =>
            prev.map((p) => {
              if (p.userId !== userId) return p;
              return {
                ...p,
                camOn,
                // cámara apagada: descartar el stream que no es pantalla
                videoStreams: camOn
                  ? p.videoStreams
                  : p.videoStreams.filter((s) => s.id === p.shareStreamId),
              };
            }),
          );
          break;
        }
        case "peer-share": {
          const userId = msg.userId as number;
          const shareStreamId = (msg.shareStreamId as string | null) ?? null;
          shareIdsRef.current.set(userId, shareStreamId);
          setPeers((prev) =>
            prev.map((p) => {
              if (p.userId !== userId) return p;
              return {
                ...p,
                shareStreamId,
                // dejó de compartir: descartar el stream de pantalla anterior
                videoStreams: shareStreamId
                  ? p.videoStreams
                  : p.videoStreams.filter((s) => s.id !== p.shareStreamId),
              };
            }),
          );
          break;
        }
        case "offer": {
          const from = msg.from as number;
          const session = msg.session as number | undefined;
          if (session !== undefined) {
            // offer de una sesión distinta a la de la PC que tenemos (el
            // peer-left del refresh se perdió o aún no llegó): recrearla
            if (
              entriesRef.current.has(from) &&
              peerSessionsRef.current.get(from) !== session
            ) {
              destroyPeer(from);
            }
            peerSessionsRef.current.set(from, session);
          }
          const entry = createEntry(from);
          const { pc } = entry;
          const collision =
            entry.makingOffer || pc.signalingState !== "stable";
          entry.ignoreOffer = !entry.polite && collision;
          if (entry.ignoreOffer) break;
          await pc.setRemoteDescription({
            type: "offer",
            sdp: msg.sdp as string,
          });
          await flushCandidates(entry);
          await pc.setLocalDescription();
          send({ type: "answer", target: from, sdp: pc.localDescription!.sdp });
          break;
        }
        case "answer": {
          const from = msg.from as number;
          const session = msg.session as number | undefined;
          const known = peerSessionsRef.current.get(from);
          // answer de una sesión reemplazada: descartarla
          if (session !== undefined && known !== undefined && session !== known) {
            break;
          }
          const entry = entriesRef.current.get(from);
          if (entry && entry.pc.signalingState === "have-local-offer") {
            await entry.pc.setRemoteDescription({
              type: "answer",
              sdp: msg.sdp as string,
            });
            await flushCandidates(entry);
          }
          break;
        }
        case "ice-candidate": {
          const from = msg.from as number;
          const session = msg.session as number | undefined;
          const known = peerSessionsRef.current.get(from);
          // candidato de una sesión reemplazada: descartarlo
          if (session !== undefined && known !== undefined && session !== known) {
            break;
          }
          const entry = entriesRef.current.get(from);
          if (entry && msg.candidate) {
            const candidate = msg.candidate as RTCIceCandidateInit;
            // sin descripción remota todavía addIceCandidate falla: encolar
            if (!entry.pc.remoteDescription) {
              entry.pendingCandidates.push(candidate);
              break;
            }
            try {
              await entry.pc.addIceCandidate(candidate);
            } catch {
              /* candidato de una offer ignorada o tardío */
            }
          }
          break;
        }
        // Órdenes de moderación: el servidor ya validó el rango de quien las
        // manda, así que aquí se aplican de verdad sobre los propios tracks.
        case "forced-mute": {
          selfActionsRef.current?.mute();
          setModerationNotice("Un moderador silenció tu micrófono");
          break;
        }
        case "forced-cam-off": {
          selfActionsRef.current?.camOff();
          setModerationNotice("Un moderador apagó tu cámara");
          break;
        }
        case "forced-share-stop": {
          selfActionsRef.current?.shareStop();
          setModerationNotice("Un moderador detuvo tu pantalla compartida");
          break;
        }
        case "moderation-denied": {
          setModerationNotice("No tienes permisos para hacer eso");
          break;
        }
      }
    },
    [createEntry, destroyPeer, send, updatePeer, flushCandidates],
  );

  // conexión: micrófono + websocket
  // `cancelled` es local al efecto: con el doble montaje de StrictMode cada
  // ejecución cancela solo su propia conexión, sin abrir dos WebSockets.
  useEffect(() => {
    let cancelled = false;
    closedRef.current = false;

    if (groupId == null) {
      // sin sala activa: nada que conectar. El estado ya está en sus valores
      // por defecto (montaje inicial) o fue reseteado por el cleanup de la
      // conexión anterior, más abajo, al salir de una llamada.
      return;
    }

    let ws: WebSocket | null = null;
    let retry = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    // En Safari/iOS un refresh puede no mandar el close frame del WS: cerrarlo
    // a mano acelera que el servidor libere la plaza. Solo mejora la latencia;
    // la correctitud ante refresh la da el epoch de sesión del backend.
    const onPageHide = () => wsRef.current?.close(1000);
    window.addEventListener("pagehide", onPageHide);

    /** Cierres definitivos: reintentar no arreglaría nada. */
    const fatalClose: Record<number, string> = {
      4401: "Sesión expirada, vuelve a iniciar sesión",
      4403: "No eres miembro de este grupo",
      4409: "Entraste a esta sala desde otra pestaña",
      4410: "Un moderador te sacó de la llamada",
      4429: "La sala está llena",
    };

    /** Al reconectar, los peers ya nos dieron por idos y cerraron sus
     * conexiones: hay que descartar las nuestras y renegociar desde cero con
     * la lista de peers que llegue en el próximo mensaje "peers". */
    const dropPeerConnections = () => {
      entriesRef.current.forEach((e) => e.pc.close());
      entriesRef.current.clear();
      audioElsRef.current.forEach((els) =>
        els.forEach((a) => {
          a.srcObject = null;
          a.remove();
        }),
      );
      audioElsRef.current.clear();
      shareIdsRef.current.clear();
      peerSessionsRef.current.clear();
      // el analyser "self" sigue siendo válido: solo se van los de los peers
      analysersRef.current.forEach((_, key) => {
        if (key !== "self") analysersRef.current.delete(key);
      });
      setPeers([]);
    };

    const openSocket = () => {
      if (cancelled || closedRef.current) return;
      const token = getToken() ?? "";
      ws = new WebSocket(`${wsBase()}/ws/call/${groupId}?token=${token}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        retry = 0;
        const socket = ws;
        // El servidor da por buenos los defaults (sin mute, sin cámara, sin
        // compartir); hay que reafirmar el estado real, que tras una
        // reconexión puede no ser el de entrada.
        const micTrack = micStreamRef.current?.getAudioTracks()[0];
        if (!micTrack || !micTrack.enabled) {
          socket?.send(JSON.stringify({ type: "mute" }));
        }
        if (camStreamRef.current) socket?.send(JSON.stringify({ type: "cam-on" }));
        if (screenStreamRef.current) {
          socket?.send(
            JSON.stringify({ type: "share-start", streamId: screenOut().id }),
          );
        }
        // latido: el backend corta la conexión a los 45s de silencio
        pingTimer = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "ping" }));
          }
        }, PING_INTERVAL_MS);
      };

      ws.onmessage = (e) => {
        let msg: SignalMessage;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return; // mensaje no-JSON, ignorar
        }
        // sin este catch un setRemoteDescription fallido (p. ej. una offer
        // sobre una PC obsoleta) abortaría la negociación en silencio
        handleMessage(msg).catch((err) => {
          console.error("[llamada] error procesando", msg.type, err);
        });
      };

      ws.onclose = (e) => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (cancelled || closedRef.current) return;

        const fatal = fatalClose[e.code];
        if (fatal) {
          setStatus("error");
          setError(fatal);
          return;
        }
        // corte de red, backend reiniciado, timeout de latido…: reintentar
        setStatus("reconnecting");
        setError(null);
        dropPeerConnections();
        const delay = Math.min(
          RECONNECT_BASE_MS * 2 ** retry,
          RECONNECT_MAX_MS,
        );
        retry += 1;
        reconnectTimer = setTimeout(openSocket, delay);
      };

      // onerror siempre viene seguido de onclose: la reconexión se maneja allí
      ws.onerror = () => {};
    };

    (async () => {
      setStatus("connecting");
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: micConstraints(),
          });
        } catch {
          // el mic preferido (Ajustes) puede ya no existir: caer al default
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        // respeta el mute persistido: el track nace deshabilitado
        if (getJoinMuted()) {
          stream.getAudioTracks().forEach((t) => (t.enabled = false));
        }
        micStreamRef.current = stream;
        attachAnalyser("self", stream);
      } catch {
        if (cancelled) return;
        setError(
          insecureMediaError() ??
            "No se pudo acceder al micrófono. Revisa permisos del navegador.",
        );
        // seguimos: se puede estar en la sala solo escuchando
      }
      if (cancelled) return;

      // TURN con credenciales efímeras; si falla seguimos con STUN a secas
      // (llamada posible en LAN, no tras NAT simétrico) en vez de no conectar.
      try {
        const servers = await fetchIceServers();
        if (servers.length) iceServersRef.current = servers;
      } catch {
        iceServersRef.current = FALLBACK_ICE;
      }
      if (cancelled) return;

      openSocket();
    })();

    return () => {
      cancelled = true;
      closedRef.current = true;
      window.removeEventListener("pagehide", onPageHide);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
      wsRef.current = null;
      entriesRef.current.forEach((e) => e.pc.close());
      entriesRef.current.clear();
      audioElsRef.current.forEach((els) =>
        els.forEach((a) => {
          a.srcObject = null;
          a.remove();
        }),
      );
      audioElsRef.current.clear();
      shareIdsRef.current.clear();
      peerSessionsRef.current.clear();
      analysersRef.current.clear();
      for (const ref of [micStreamRef, camStreamRef, screenStreamRef]) {
        ref.current?.getTracks().forEach((t) => t.stop());
        ref.current = null;
      }
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;

      // sonido de colgar, solo si la conexión llegó a establecerse (evita
      // sonar en el doble montaje de StrictMode o si el join falló)
      if (wasConnectedRef.current) playSound("salida");
      wasConnectedRef.current = false;

      // deja el estado listo para la próxima llamada (o para "idle" si no
      // hay ninguna otra): se ejecuta al salir de esta sala, ya sea porque
      // groupId pasó a null o porque cambió a otra sala distinta
      setStatus("idle");
      setError(null);
      setPeers([]);
      setMicOn(!getJoinMuted());
      setCamOn(false);
      setSharing(false);
      setSelfSpeaking(false);
      setLocalCamStream(null);
      setLocalScreenStream(null);
      setPeerVolumesState({});
      peerVolumesRef.current = {};
      setCallStartedAt(null);
    };
  }, [groupId, attachAnalyser, handleMessage, screenOut]);

  // sondeo de niveles de voz (¿quién habla?)
  useEffect(() => {
    const buf = new Uint8Array(256);
    const timer = setInterval(() => {
      analysersRef.current.forEach((analyser, key) => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        const speaking = Math.sqrt(sum / buf.length) > 0.04;
        if (key === "self") setSelfSpeaking(speaking && micOn);
        else updatePeer(key, { speaking });
      });
    }, 220);
    return () => clearInterval(timer);
  }, [micOn, updatePeer]);

  // Aplica en caliente los cambios de dispositivo hechos en /app/settings:
  // mic y cámara vía replaceTrack (nunca add/removeTrack, ver createEntry),
  // salida vía setSinkId sobre todos los <audio> existentes.
  useEffect(() => {
    const onAvSettings = (e: Event) => {
      const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind;

      if (kind === "audioOutput") {
        audioElsRef.current.forEach((els) =>
          els.forEach((audio) => applySink(audio)),
        );
        return;
      }

      if (kind === "audioInput" && micStreamRef.current) {
        void (async () => {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: micConstraints(),
            });
            const track = stream.getAudioTracks()[0];
            track.enabled = micOn; // conserva el estado de mute actual
            entriesRef.current.forEach(({ micTx }) => {
              void micTx.sender.replaceTrack(track);
            });
            micStreamRef.current?.getTracks().forEach((t) => t.stop());
            micStreamRef.current = stream;
            attachAnalyser("self", stream);
          } catch {
            /* dispositivo no disponible: se mantiene el mic actual */
          }
        })();
        return;
      }

      if (kind === "videoInput" && camStreamRef.current) {
        void (async () => {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({
              video: camConstraints(),
            });
            const track = stream.getVideoTracks()[0];
            track.onended = () => {
              // cámara desconectada/revocada (mismo manejo que toggleCam)
              camStreamRef.current = null;
              entriesRef.current.forEach(({ camTx }) => {
                camTx.sender.replaceTrack(null);
                camTx.direction = "recvonly";
              });
              setLocalCamStream(null);
              setCamOn(false);
              send({ type: "cam-off" });
            };
            entriesRef.current.forEach(({ camTx }) => {
              void camTx.sender.replaceTrack(track);
              camTx.sender.setStreams?.(camOut());
            });
            camStreamRef.current?.getTracks().forEach((t) => t.stop());
            camStreamRef.current = stream;
            setLocalCamStream(stream);
          } catch {
            /* dispositivo no disponible: se mantiene la cámara actual */
          }
        })();
      }
    };

    window.addEventListener(AV_SETTINGS_EVENT, onAvSettings);
    return () => window.removeEventListener(AV_SETTINGS_EVENT, onAvSettings);
  }, [micOn, attachAnalyser, camOut, send]);

  /** Ajusta (solo en local) el volumen del audio de pantalla compartida. */
  const setShareVolume = useCallback((v: number) => {
    const vol = Math.min(1, Math.max(0, v));
    shareVolumeRef.current = vol;
    setShareVolumeState(vol);
    audioElsRef.current.forEach((els, peerId) => {
      const shareId = shareIdsRef.current.get(peerId);
      if (shareId) {
        const el = els.get(shareId);
        if (el) el.volume = vol;
      }
    });
  }, []);

  /** Ajusta (solo en local) el volumen de la voz de un peer concreto. */
  const setPeerVolume = useCallback((userId: number, v: number) => {
    const vol = Math.min(1, Math.max(0, v));
    peerVolumesRef.current = { ...peerVolumesRef.current, [userId]: vol };
    setPeerVolumesState(peerVolumesRef.current);
    const els = audioElsRef.current.get(userId);
    const shareId = shareIdsRef.current.get(userId);
    els?.forEach((el, streamId) => {
      if (streamId !== shareId) el.volume = vol;
    });
  }, []);

  const toggleMic = useCallback(() => {
    const stream = micStreamRef.current;
    if (!stream) return;
    const next = !micOn;
    stream.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
    setJoinMuted(!next); // recordar el estado para la próxima llamada
    send({ type: next ? "unmute" : "mute" });
  }, [micOn, send]);

  const toggleCam = useCallback(async () => {
    if (camOn) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
      entriesRef.current.forEach(({ camTx }) => {
        camTx.sender.replaceTrack(null);
        camTx.direction = "recvonly";
      });
      setLocalCamStream(null);
      setCamOn(false);
      send({ type: "cam-off" });
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: camConstraints(),
        });
      } catch {
        // la cámara preferida (Ajustes) puede ya no existir: caer al default
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      }
      camStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      track.onended = () => {
        // cámara desconectada/revocada
        camStreamRef.current = null;
        entriesRef.current.forEach(({ camTx }) => {
          camTx.sender.replaceTrack(null);
          camTx.direction = "recvonly";
        });
        setLocalCamStream(null);
        setCamOn(false);
        send({ type: "cam-off" });
      };
      entriesRef.current.forEach(({ camTx }) => {
        camTx.sender.replaceTrack(track);
        camTx.sender.setStreams?.(camOut());
        camTx.direction = "sendrecv";
      });
      setLocalCamStream(stream);
      setCamOn(true);
      send({ type: "cam-on" });
    } catch {
      setError(
        insecureMediaError() ?? "No se pudo acceder a la cámara. Revisa permisos.",
      );
    }
  }, [camOn, send, camOut]);

  const stopShare = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    entriesRef.current.forEach(({ screenVideoTx, screenAudioTx }) => {
      screenVideoTx.sender.replaceTrack(null);
      screenVideoTx.direction = "recvonly";
      screenAudioTx.sender.replaceTrack(null);
      screenAudioTx.direction = "recvonly";
    });
    setLocalScreenStream(null);
    setSharing(false);
    send({ type: "share-stop" });
  }, [send]);

  // Publica en el ref lo que una orden de moderación debe ejecutar. Cada
  // acción es idempotente: silenciar a quien ya está mudo no lo desmutea.
  useEffect(() => {
    selfActionsRef.current = {
      mute: () => {
        if (micOn) toggleMic();
      },
      camOff: () => {
        if (camOn) void toggleCam();
      },
      shareStop: () => {
        if (sharing) stopShare();
      },
    };
  }, [micOn, camOn, sharing, toggleMic, toggleCam, stopShare]);

  const toggleShare = useCallback(async () => {
    if (sharing) {
      stopShare();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 60, max: 60 },
          width: { ideal: 2560 },
          height: { ideal: 1440 },
        },
        // audio de la pestaña/sistema, crudo (sin filtros de voz que
        // arruinen música); el navegador lo entrega solo si el usuario
        // marca "compartir audio" en el diálogo
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        // @ts-expect-error hint de Chrome 105+, ignorado por otros navegadores
        systemAudio: "include",
      });
      screenStreamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      // sesga el encoder hacia fluidez (movimiento) en vez de nitidez de texto
      videoTrack.contentHint = "motion";
      // el usuario puede cortar desde el propio chrome del navegador
      videoTrack.onended = stopShare;
      const audioTrack = stream.getAudioTracks()[0] ?? null;

      entriesRef.current.forEach(({ screenVideoTx, screenAudioTx }) => {
        screenVideoTx.sender.replaceTrack(videoTrack);
        // reafirma el msid: en algunos navegadores la asociación de
        // addTransceiver no sobrevive a un sender que estuvo sin track
        screenVideoTx.sender.setStreams?.(screenOut());
        screenVideoTx.direction = "sendrecv";
        if (audioTrack) {
          screenAudioTx.sender.replaceTrack(audioTrack);
          screenAudioTx.sender.setStreams?.(screenOut());
          screenAudioTx.direction = "sendrecv";
        }
      });
      boostScreenSenders();
      setLocalScreenStream(stream);
      setSharing(true);
      // el id anunciado es el del contenedor estable, que es el msid que
      // realmente viaja en el SDP (no el del stream de getDisplayMedia)
      send({ type: "share-start", streamId: screenOut().id });
    } catch {
      /* usuario canceló el diálogo de compartir */
    }
  }, [sharing, stopShare, send, boostScreenSenders, screenOut]);

  const samplePeerStats = useCallback(
    async (remoteUserId: number | null): Promise<PeerStatsSnapshot | null> => {
      // remoteUserId != null → lo que RECIBO de ese peer (su tile);
      // null → lo que ENVÍO yo, agregado sobre todos los peers (tile "Tú")
      const entries =
        remoteUserId != null
          ? [entriesRef.current.get(remoteUserId)].filter(
              (e): e is PeerEntry => e != null,
            )
          : [...entriesRef.current.values()];
      if (entries.length === 0) return null;

      const snap: PeerStatsSnapshot = {
        timestamp: performance.now(),
        direction: remoteUserId != null ? "inbound" : "outbound",
        audioBytes: 0,
        videoBytes: 0,
        audioCodec: null,
        videoCodec: null,
        frameWidth: null,
        frameHeight: null,
        fps: null,
        packetsLost: null,
        jitterMs: null,
        rttMs: null,
      };

      let audioDetailDone = false;
      let videoDetailDone = false;
      for (const entry of entries) {
        let report: RTCStatsReport;
        try {
          report = await entry.pc.getStats();
        } catch {
          continue;
        }
        const byId = new Map<string, Record<string, unknown>>();
        report.forEach((s) => byId.set(s.id, s as Record<string, unknown>));

        // los transceivers son fijos (ver PeerEntry): sus tracks identifican
        // los informes RTP de mic y cámara sin mezclar los del share
        const audioTrackId =
          snap.direction === "inbound"
            ? entry.micTx.receiver.track?.id
            : entry.micTx.sender.track?.id;
        const videoTrackId =
          snap.direction === "inbound"
            ? entry.camTx.receiver.track?.id
            : entry.camTx.sender.track?.id;

        report.forEach((raw) => {
          const s = raw as Record<string, unknown>;
          const codecOf = () =>
            s.codecId
              ? ((byId.get(s.codecId as string)?.mimeType as string) ?? null)
              : null;

          if (snap.direction === "inbound" && s.type === "inbound-rtp") {
            if (s.kind === "audio" && s.trackIdentifier === audioTrackId) {
              snap.audioBytes += (s.bytesReceived as number) ?? 0;
              if (!audioDetailDone) {
                snap.packetsLost = (s.packetsLost as number) ?? null;
                snap.jitterMs =
                  s.jitter != null
                    ? Math.round((s.jitter as number) * 1000)
                    : null;
                snap.audioCodec = codecOf();
                audioDetailDone = true;
              }
            }
            if (s.kind === "video" && s.trackIdentifier === videoTrackId) {
              snap.videoBytes += (s.bytesReceived as number) ?? 0;
              if (!videoDetailDone) {
                snap.frameWidth = (s.frameWidth as number) ?? null;
                snap.frameHeight = (s.frameHeight as number) ?? null;
                snap.fps = (s.framesPerSecond as number) ?? null;
                snap.videoCodec = codecOf();
                videoDetailDone = true;
              }
            }
          }

          if (snap.direction === "outbound" && s.type === "outbound-rtp") {
            const src = s.mediaSourceId
              ? byId.get(s.mediaSourceId as string)
              : undefined;
            if (s.kind === "audio" && src?.trackIdentifier === audioTrackId) {
              snap.audioBytes += (s.bytesSent as number) ?? 0;
              if (!audioDetailDone) {
                snap.audioCodec = codecOf();
                audioDetailDone = true;
              }
            }
            if (s.kind === "video" && src?.trackIdentifier === videoTrackId) {
              snap.videoBytes += (s.bytesSent as number) ?? 0;
              if (!videoDetailDone) {
                snap.frameWidth = (s.frameWidth as number) ?? null;
                snap.frameHeight = (s.frameHeight as number) ?? null;
                snap.fps = (s.framesPerSecond as number) ?? null;
                snap.videoCodec = codecOf();
                videoDetailDone = true;
              }
            }
          }

          if (
            s.type === "candidate-pair" &&
            s.state === "succeeded" &&
            s.nominated === true &&
            s.currentRoundTripTime != null &&
            snap.rttMs == null
          ) {
            snap.rttMs = Math.round((s.currentRoundTripTime as number) * 1000);
          }
        });
      }
      return snap;
    },
    [],
  );

  // --- Moderación (solo owner/admin; el servidor revalida el rango) ---

  const moderate = useCallback(
    (action: "force-mute" | "force-cam-off" | "force-share-stop" | "kick",
     targetUserId: number) => {
      send({ type: action, target: targetUserId });
    },
    [send],
  );

  const forceMute = useCallback(
    (userId: number) => moderate("force-mute", userId),
    [moderate],
  );
  const forceCamOff = useCallback(
    (userId: number) => moderate("force-cam-off", userId),
    [moderate],
  );
  const forceShareStop = useCallback(
    (userId: number) => moderate("force-share-stop", userId),
    [moderate],
  );
  const kickFromCall = useCallback(
    (userId: number) => moderate("kick", userId),
    [moderate],
  );
  const dismissModerationNotice = useCallback(
    () => setModerationNotice(null),
    [],
  );

  // Semáforo de calidad por participante. Los datos ya los da samplePeerStats
  // (RTT del candidate-pair y paquetes perdidos acumulados); aquí solo se
  // muestrean cada QUALITY_INTERVAL_MS y se convierten en verde/ámbar/rojo.
  useEffect(() => {
    const peerIds = peerIdsKey ? peerIdsKey.split(",").map(Number) : [];
    // sin peers no hay nada que medir; las entradas viejas no estorban porque
    // el tile solo consulta la de su propio userId y tick() rehace el objeto
    if (status !== "connected" || peerIds.length === 0) return;
    let stop = false;
    const lastLost = new Map<number, number>();

    const tick = async () => {
      const next: Record<number, CallQuality> = {};
      for (const id of peerIds) {
        const snap = await samplePeerStats(id);
        if (stop) return;
        if (!snap) continue;
        const prev = lastLost.get(id);
        const lost = snap.packetsLost ?? 0;
        // la primera muestra no tiene delta con el que comparar
        const lostDelta = prev == null ? 0 : Math.max(0, lost - prev);
        lastLost.set(id, lost);
        next[id] = classifyQuality(snap.rttMs, lostDelta);
      }
      if (!stop) setPeerQuality(next);
    };

    tick();
    const timer = setInterval(tick, QUALITY_INTERVAL_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [status, peerIdsKey, samplePeerStats]);

  const sampleShareStats = useCallback(
    async (
      track: MediaStreamTrack,
      remoteUserId: number | null,
    ): Promise<ShareStatsSnapshot | null> => {
      const entries =
        remoteUserId != null
          ? [entriesRef.current.get(remoteUserId)].filter(
              (e): e is PeerEntry => e != null,
            )
          : [...entriesRef.current.values()];
      if (entries.length === 0) return null;

      const snap: ShareStatsSnapshot = {
        timestamp: performance.now(),
        direction: remoteUserId != null ? "inbound" : "outbound",
        bytes: 0,
        frameWidth: null,
        frameHeight: null,
        fps: null,
        codec: null,
        packetsLost: null,
        jitterMs: null,
        rttMs: null,
      };

      let detailDone = false;
      for (const { pc } of entries) {
        let report: RTCStatsReport;
        try {
          report = await pc.getStats();
        } catch {
          continue;
        }
        const byId = new Map<string, Record<string, unknown>>();
        report.forEach((s) => byId.set(s.id, s as Record<string, unknown>));

        report.forEach((raw) => {
          const s = raw as Record<string, unknown>;
          if (
            snap.direction === "inbound" &&
            s.type === "inbound-rtp" &&
            s.kind === "video" &&
            s.trackIdentifier === track.id
          ) {
            snap.bytes += (s.bytesReceived as number) ?? 0;
            if (!detailDone) {
              snap.frameWidth = (s.frameWidth as number) ?? null;
              snap.frameHeight = (s.frameHeight as number) ?? null;
              snap.fps = (s.framesPerSecond as number) ?? null;
              snap.packetsLost = (s.packetsLost as number) ?? null;
              snap.jitterMs =
                s.jitter != null ? Math.round((s.jitter as number) * 1000) : null;
              const codec = s.codecId
                ? byId.get(s.codecId as string)
                : undefined;
              snap.codec = (codec?.mimeType as string) ?? null;
              detailDone = true;
            }
          }
          if (
            snap.direction === "outbound" &&
            s.type === "outbound-rtp" &&
            s.kind === "video"
          ) {
            const src = s.mediaSourceId
              ? byId.get(s.mediaSourceId as string)
              : undefined;
            if (src?.trackIdentifier === track.id) {
              snap.bytes += (s.bytesSent as number) ?? 0;
              if (!detailDone) {
                snap.frameWidth = (s.frameWidth as number) ?? null;
                snap.frameHeight = (s.frameHeight as number) ?? null;
                snap.fps = (s.framesPerSecond as number) ?? null;
                const codec = s.codecId
                  ? byId.get(s.codecId as string)
                  : undefined;
                snap.codec = (codec?.mimeType as string) ?? null;
                detailDone = true;
              }
            }
          }
          if (
            s.type === "candidate-pair" &&
            s.state === "succeeded" &&
            s.nominated === true &&
            s.currentRoundTripTime != null &&
            snap.rttMs == null
          ) {
            snap.rttMs = Math.round((s.currentRoundTripTime as number) * 1000);
          }
        });
      }
      return snap;
    },
    [],
  );

  return {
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
  };
}

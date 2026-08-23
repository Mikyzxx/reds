"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getToken, wsBase } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import {
  deleteMessage,
  editMessage,
  fetchMessages,
  sendMessage,
  type ChatAttachment,
  type ChatMessage,
} from "@/lib/chat";
import { playSound } from "@/lib/sounds";
import type { PeerInfo } from "@/lib/types";

/** Reconexión con backoff, igual que el canal de la llamada. */
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;
const PING_INTERVAL_MS = 20_000;
/** Cuánto se muestra "está escribiendo" sin recibir señal nueva. */
const TYPING_TTL_MS = 5000;
/** No se anuncia que escribes más de una vez cada tanto. */
const TYPING_THROTTLE_MS = 3000;

interface Typing {
  userId: number;
  displayName: string;
  at: number;
}

/**
 * Canal de sala: chat, "escribiendo…", quién mira la sala y quién está en la
 * llamada. **No** requiere llamada activa — antes el chat viajaba por el
 * WebSocket de señalización y quien no llamaba no recibía nada en vivo.
 *
 * `groupId` null = sin sala abierta.
 */
export function useRoomChannel(groupId: number | null) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  /** ¿alguno de los no leídos te menciona? destaca el contador */
  const [unreadMention, setUnreadMention] = useState(false);
  const [typing, setTyping] = useState<Typing[]>([]);
  /** quiénes están en la llamada de esta sala (aunque tú no estés) */
  const [callParticipants, setCallParticipants] = useState<PeerInfo[]>([]);
  /** ¿quedan mensajes más antiguos por cargar? */
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const openRef = useRef(false);
  const closedRef = useRef(false);
  const myIdRef = useRef<number>(getStoredUser()?.id ?? 0);
  const myHandleRef = useRef<string>(
    (getStoredUser()?.username ?? "").toLowerCase(),
  );
  const lastTypingSentRef = useRef(0);

  /** Inserta o reemplaza por id, manteniendo el orden cronológico.
   *
   * Si el mensaje viene borrado, además vacía la cita que otros mensajes
   * hacían de él: si no, el texto eliminado seguiría a la vista dentro de las
   * respuestas hasta recargar la página. */
  const upsert = useCallback((msg: ChatMessage) => {
    setMessages((prev) => {
      const deleted = msg.deletedAt != null;
      const next = prev.map((m) =>
        deleted && m.replyToId === msg.id && m.replyTo && !m.replyTo.deleted
          ? { ...m, replyTo: { ...m.replyTo, body: "", deleted: true } }
          : m,
      );
      const at = next.findIndex((m) => m.id === msg.id);
      if (at !== -1) {
        next[at] = msg;
        return next;
      }
      return [...next, msg];
    });
  }, []);

  /** Mensaje entrante nuevo: además cuenta como no leído y suena. */
  const receive = useCallback(
    (msg: ChatMessage) => {
      upsert(msg);
      const handle = myHandleRef.current;
      // La arroba debe abrir palabra (si no, "correo@demo.com" contaría como
      // mención) y no puede seguirle más nombre ("@demonio" no es "@demo").
      // \b no sirve: los handles admiten acentos y guion bajo.
      const mentionsMe =
        handle.length > 0 &&
        new RegExp(`(^|\\s)@${handle}(?![\\p{L}0-9_])`, "iu").test(msg.body);
      if (!openRef.current && msg.userId !== myIdRef.current) {
        setUnread((n) => n + 1);
        if (mentionsMe) setUnreadMention(true);
        playSound("mensaje");
      }
      // quien acaba de hablar ya no está escribiendo
      setTyping((prev) => prev.filter((t) => t.userId !== msg.userId));
    },
    [upsert],
  );

  /** El panel avisa si está visible; abrirlo marca todo como leído. */
  const setPanelOpen = useCallback((open: boolean) => {
    openRef.current = open;
    if (open) {
      setUnread(0);
      setUnreadMention(false);
    }
  }, []);

  // --- conexión ---------------------------------------------------------
  useEffect(() => {
    if (groupId == null) return;

    let cancelled = false;
    closedRef.current = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    // cierres definitivos: reintentar no arreglaría nada
    const fatal: Record<number, boolean> = { 4401: true, 4403: true };

    const open = () => {
      if (cancelled || closedRef.current) return;
      const token = getToken() ?? "";
      ws = new WebSocket(`${wsBase()}/ws/room/${groupId}?token=${token}`);
      wsRef.current = ws;

      ws.onopen = () => {
        retry = 0;
        const socket = ws;
        pingTimer = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "ping" }));
          }
        }, PING_INTERVAL_MS);
      };

      ws.onmessage = (e) => {
        let msg: { type: string; [k: string]: unknown };
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        switch (msg.type) {
          case "room-state":
            setCallParticipants(msg.participants as PeerInfo[]);
            break;
          case "call-participants":
            setCallParticipants(msg.participants as PeerInfo[]);
            break;
          case "chat-message":
            receive(msg.message as ChatMessage);
            break;
          case "chat-updated":
          case "chat-deleted":
            // una edición o un borrado no son "no leídos" ni suenan
            upsert(msg.message as ChatMessage);
            break;
          case "typing": {
            const userId = msg.userId as number;
            const displayName = msg.displayName as string;
            setTyping((prev) => [
              ...prev.filter((t) => t.userId !== userId),
              { userId, displayName, at: Date.now() },
            ]);
            break;
          }
        }
      };

      ws.onclose = (e) => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (cancelled || closedRef.current || fatal[e.code]) return;
        const delay = Math.min(RECONNECT_BASE_MS * 2 ** retry, RECONNECT_MAX_MS);
        retry += 1;
        reconnectTimer = setTimeout(open, delay);
      };

      // onerror siempre viene seguido de onclose
      ws.onerror = () => {};
    };

    // historial inicial (los 50 más recientes)
    fetchMessages(groupId)
      .then((msgs) => {
        if (cancelled) return;
        setMessages(msgs);
        // si vino la página completa, es probable que haya más hacia atrás
        setHasMore(msgs.length >= 50);
      })
      .catch(() => {
        /* el chat no debe romper la sala */
      });

    open();

    return () => {
      cancelled = true;
      closedRef.current = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
      wsRef.current = null;
      setMessages([]);
      setUnread(0);
      setUnreadMention(false);
      setTyping([]);
      setCallParticipants([]);
      setHasMore(false);
      openRef.current = false;
    };
  }, [groupId, receive, upsert]);

  // los avisos de "escribiendo" caducan solos
  useEffect(() => {
    if (typing.length === 0) return;
    const timer = setInterval(() => {
      const cutoff = Date.now() - TYPING_TTL_MS;
      setTyping((prev) => prev.filter((t) => t.at > cutoff));
    }, 1000);
    return () => clearInterval(timer);
  }, [typing.length]);

  // --- acciones ---------------------------------------------------------

  const notifyTyping = useCallback(() => {
    const ws = wsRef.current;
    const now = Date.now();
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (now - lastTypingSentRef.current < TYPING_THROTTLE_MS) return;
    lastTypingSentRef.current = now;
    ws.send(JSON.stringify({ type: "typing" }));
  }, []);

  const send = useCallback(
    async (
      body: string,
      attachment?: ChatAttachment,
      replyToId?: number | null,
    ) => {
      if (groupId == null) return;
      // el POST devuelve el mensaje ya persistido; el WS no nos lo reenvía a
      // nosotros (exclude), así que este upsert es el que lo pinta
      upsert(await sendMessage(groupId, body, attachment, replyToId));
      lastTypingSentRef.current = 0;
    },
    [groupId, upsert],
  );

  const edit = useCallback(
    async (messageId: number, body: string) => {
      if (groupId == null) return;
      upsert(await editMessage(groupId, messageId, body));
    },
    [groupId, upsert],
  );

  const remove = useCallback(
    async (messageId: number) => {
      if (groupId == null) return;
      upsert(await deleteMessage(groupId, messageId));
    },
    [groupId, upsert],
  );

  /** Carga la página anterior; sin esto solo existían los últimos 50. */
  const loadOlder = useCallback(async () => {
    if (groupId == null || loadingMore || !hasMore) return;
    const oldest = messages[0];
    if (!oldest) return;
    setLoadingMore(true);
    try {
      const older = await fetchMessages(groupId, oldest.id);
      setMessages((prev) => [...older, ...prev]);
      setHasMore(older.length >= 50);
    } finally {
      setLoadingMore(false);
    }
  }, [groupId, messages, hasMore, loadingMore]);

  return {
    messages,
    unread,
    unreadMention,
    typing,
    callParticipants,
    hasMore,
    loadingMore,
    setPanelOpen,
    notifyTyping,
    sendChatMessage: send,
    editChatMessage: edit,
    deleteChatMessage: remove,
    loadOlder,
  };
}

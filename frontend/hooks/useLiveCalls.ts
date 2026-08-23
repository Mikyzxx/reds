"use client";

import { useEffect, useRef, useState } from "react";
import { getToken, wsBase } from "@/lib/api";

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;
const PING_INTERVAL_MS = 20_000;

/**
 * Canal global del usuario: cuántas personas hay en llamada en cada una de
 * tus salas, en tiempo real. Sustituye al sondeo REST cada 10s de la lista de
 * salas, así que ahora una llamada que empieza se ve al instante.
 *
 * Devuelve `groupId -> nº de participantes`; las salas sin llamada no salen.
 */
export function useLiveCalls(): Record<number, number> {
  const [calls, setCalls] = useState<Record<number, number>>({});
  const closedRef = useRef(false);

  useEffect(() => {
    closedRef.current = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const open = () => {
      if (closedRef.current) return;
      const token = getToken() ?? "";
      ws = new WebSocket(`${wsBase()}/ws/user?token=${token}`);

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
        if (msg.type === "calls-state") {
          // estado completo al conectar: llamadas ya en curso
          const raw = msg.calls as Record<string, number>;
          setCalls(
            Object.fromEntries(
              Object.entries(raw).map(([id, n]) => [Number(id), n]),
            ),
          );
        } else if (msg.type === "call-participants") {
          const groupId = msg.groupId as number;
          const count = msg.count as number;
          setCalls((prev) => {
            const next = { ...prev };
            if (count > 0) next[groupId] = count;
            else delete next[groupId];
            return next;
          });
        }
      };

      ws.onclose = (e) => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        // 4401 = sesión inválida; reintentar no la arreglaría
        if (closedRef.current || e.code === 4401) return;
        const delay = Math.min(RECONNECT_BASE_MS * 2 ** retry, RECONNECT_MAX_MS);
        retry += 1;
        reconnectTimer = setTimeout(open, delay);
      };

      ws.onerror = () => {};
    };

    open();

    return () => {
      closedRef.current = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
    };
  }, []);

  return calls;
}

"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { useRoomChannel } from "@/hooks/useRoomChannel";
import { useVoiceCall } from "@/hooks/useVoiceCall";

type VoiceCall = ReturnType<typeof useVoiceCall>;
type RoomChannel = ReturnType<typeof useRoomChannel>;

interface CallContextValue extends VoiceCall, RoomChannel {
  /** id del grupo con la llamada activa; null si no hay ninguna en curso */
  activeGroupId: number | null;
  /** sala abierta (se esté o no en su llamada); gobierna el canal de sala */
  openRoomId: number | null;
  openRoom: (groupId: number | null) => void;
  joinCall: (groupId: number) => void;
  leaveCall: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

/**
 * Mantiene montadas a nivel de layout (fuera de las páginas de ruta) las dos
 * conexiones de una sala, para que sobrevivan a la navegación entre secciones:
 *
 * - la llamada WebRTC, que solo se corta con leaveCall();
 * - el canal de sala (chat, "escribiendo…", quién está en la llamada), que
 *   sigue a la sala abierta y funciona aunque no estés llamando.
 *
 * Si hay llamada activa, el canal de sala se ancla a ella: así el chat sigue
 * llegando aunque navegues a otra sección con la llamada en curso.
 */
export function CallProvider({ children }: { children: React.ReactNode }) {
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [viewingRoomId, setViewingRoomId] = useState<number | null>(null);
  const call = useVoiceCall(activeGroupId);
  const room = useRoomChannel(activeGroupId ?? viewingRoomId);

  const joinCall = useCallback((groupId: number) => setActiveGroupId(groupId), []);
  const leaveCall = useCallback(() => setActiveGroupId(null), []);
  const openRoom = useCallback(
    (groupId: number | null) => setViewingRoomId(groupId),
    [],
  );

  return (
    <CallContext.Provider
      value={{
        ...call,
        ...room,
        activeGroupId,
        openRoomId: activeGroupId ?? viewingRoomId,
        openRoom,
        joinCall,
        leaveCall,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCallSession() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error("useCallSession debe usarse dentro de CallProvider");
  return ctx;
}

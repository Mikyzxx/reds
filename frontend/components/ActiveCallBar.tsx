"use client";

import { MessageSquare, Mic, MicOff, PhoneOff } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallSession } from "@/contexts/CallContext";

/** Pastilla flotante para volver a / colgar la llamada activa mientras se
 * navega por otra sección; se oculta en la propia sala de llamada. */
export default function ActiveCallBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { activeGroupId, status, peers, micOn, toggleMic, leaveCall, unread, unreadMention } =
    useCallSession();

  if (activeGroupId == null) return null;
  // la sala se identifica con ?g=<id> (ver app/app/calls/room/page.tsx)
  if (
    pathname === "/app/calls/room" &&
    searchParams.get("g") === String(activeGroupId)
  )
    return null;

  const total = peers.length + 1;

  return (
    <div className="fixed right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-2.5 rounded-full border border-line bg-panel2 px-3 py-2 shadow-(--shadow-pop) sm:right-6 sm:bottom-6 sm:gap-3 sm:px-4 sm:py-2.5">
      <span
        className={`h-2 w-2 rounded-full ${
          status === "connected"
            ? "animate-nexapulse bg-red [animation-duration:1.6s]"
            : status === "reconnecting"
              ? "animate-nexapulse bg-amber [animation-duration:1s]"
              : "bg-fg3"
        }`}
      />
      <span className="text-xs font-medium text-fg2">
        {status === "reconnecting" ? (
          "Reconectando…"
        ) : (
          <>
            <span className="hidden sm:inline">En llamada · </span>
            {total}
            <span className="hidden sm:inline">
              {" "}
              participante{total === 1 ? "" : "s"}
            </span>
          </>
        )}
      </span>
      {unread > 0 && (
        <span
          title={unreadMention ? "Te han mencionado" : undefined}
          className={`flex items-center gap-1 rounded-full px-1.5 py-px text-[9px] font-bold text-white ${
            unreadMention ? "animate-nexapulse bg-red" : "bg-cyan"
          }`}
        >
          <MessageSquare size={10} strokeWidth={2.5} />
          {unread}
        </span>
      )}
      <button
        onClick={toggleMic}
        title={micOn ? "Silenciar" : "Activar micrófono"}
        className={`cursor-pointer ${micOn ? "text-cyan" : "text-red-hi"}`}
      >
        {micOn ? (
          <Mic size={14} strokeWidth={2} />
        ) : (
          <MicOff size={14} strokeWidth={2} />
        )}
      </button>
      <Link
        href={`/app/calls/room?g=${activeGroupId}`}
        className="cursor-pointer rounded-full border border-line2 px-2.5 py-1 text-[11px] font-medium text-fg2 hover:border-cyan hover:text-cyan"
      >
        Volver
      </Link>
      <button
        onClick={leaveCall}
        title="Salir de la llamada"
        className="cursor-pointer text-fg3 hover:text-red"
      >
        <PhoneOff size={14} strokeWidth={2} />
      </button>
    </div>
  );
}

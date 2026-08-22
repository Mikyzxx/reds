"use client";

import { MessageSquare, Mic, MicOff, PhoneOff } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallSession } from "@/contexts/CallContext";

/** Pastilla flotante para volver a / colgar la llamada activa mientras se
 * navega por otra sección; se oculta en la propia sala de llamada. */
export default function ActiveCallBar() {
  const pathname = usePathname();
  const { activeGroupId, status, peers, micOn, toggleMic, leaveCall, chatUnread } =
    useCallSession();

  if (activeGroupId == null) return null;
  if (pathname === `/app/calls/${activeGroupId}`) return null;

  const total = peers.length + 1;

  return (
    <div className="fixed right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-2.5 border border-cyan/40 bg-panel2 px-3 py-2 shadow-[0_0_24px_rgba(0,229,255,.15)] sm:right-6 sm:bottom-6 sm:gap-3 sm:px-4 sm:py-2.5">
      <span
        className={`h-2 w-2 rounded-full ${
          status === "connected"
            ? "animate-nexapulse bg-red [animation-duration:1.6s]"
            : "bg-fg3"
        }`}
      />
      <span className="font-mono text-[11px] text-fg2">
        <span className="hidden sm:inline">EN LLAMADA · </span>
        {total}
        <span className="hidden sm:inline">
          {" "}
          participante{total === 1 ? "" : "s"}
        </span>
      </span>
      {chatUnread > 0 && (
        <span className="flex items-center gap-1 bg-cyan px-1.5 py-px font-mono text-[9px] font-semibold text-[#04121a]">
          <MessageSquare size={10} strokeWidth={2.5} />
          {chatUnread}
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
        href={`/app/calls/${activeGroupId}`}
        className="cursor-pointer border border-line2 px-2.5 py-1 font-mono text-[10px] tracking-wide text-fg2 hover:border-cyan hover:text-cyan"
      >
        VOLVER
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

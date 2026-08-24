"use client";

import { useState } from "react";
import { Loader2, Radar } from "lucide-react";

// Puente expuesto por el preload de Electron (desktop/preload.js): escanea la
// red local vía mDNS buscando backends NEXA (`_nexa._tcp`).
declare global {
  interface Window {
    nexaDiscovery?: { scan(): Promise<{ name: string; url: string }[]> };
  }
}

/** Botón "Buscar en mi red" bajo el campo de servidor (solo escritorio: en la
 * web no existe el puente y no se renderiza nada). Al elegir un resultado se
 * rellena el campo vía `onPick`. */
export default function ServerDiscovery({
  onPick,
}: {
  onPick: (url: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  // null = aún no se ha escaneado (no mostrar "sin resultados")
  const [results, setResults] = useState<{ name: string; url: string }[] | null>(
    null,
  );

  if (typeof window === "undefined" || !window.nexaDiscovery) return null;

  async function scan() {
    setBusy(true);
    try {
      setResults(await window.nexaDiscovery!.scan());
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={scan}
        disabled={busy}
        className="flex w-fit cursor-pointer items-center gap-1.5 rounded-md border border-line2 px-2.5 py-1.5 text-[11px] font-semibold text-fg2 transition hover:border-cyan hover:text-cyan disabled:opacity-60"
      >
        {busy ? (
          <Loader2 size={12} strokeWidth={2} className="animate-spin" />
        ) : (
          <Radar size={12} strokeWidth={2} />
        )}
        {busy ? "Buscando en tu red…" : "Buscar en mi red"}
      </button>

      {results !== null && !busy && results.length === 0 && (
        <span className="text-[11px] text-fg3">
          No se encontró ningún servidor en tu red.
        </span>
      )}
      {results !== null && results.length > 0 && (
        <div className="flex flex-col gap-1">
          {results.map((r) => (
            <button
              key={r.url}
              type="button"
              onClick={() => onPick(r.url)}
              className="flex cursor-pointer items-baseline gap-2 rounded-md border border-line2 bg-field px-2.5 py-1.5 text-left transition hover:border-cyan"
            >
              <span className="text-xs font-semibold text-fg">{r.name}</span>
              <span className="text-[11px] text-fg3">{r.url}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

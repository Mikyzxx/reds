"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Radar } from "lucide-react";

// Puente expuesto por el preload de Electron (desktop/preload.js): escanea la
// red local vía mDNS buscando backends NEXA (`_nexa._tcp`).
declare global {
  interface Window {
    nexaDiscovery?: { scan(): Promise<{ name: string; url: string }[]> };
  }
}

/** Icono de radar dentro del campo de servidor (solo escritorio: en la web no
 * existe el puente y no se renderiza nada). Al pulsarlo escanea la red y
 * muestra los resultados en un popup bajo el input; elegir uno rellena el
 * campo vía `onPick`. Debe montarse dentro de un contenedor `relative` junto
 * al input (con padding derecho para no tapar el texto). */
export default function ServerDiscovery({
  onPick,
}: {
  onPick: (url: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<{ name: string; url: string }[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  // Cerrar el popup al hacer clic fuera
  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [open]);

  if (typeof window === "undefined" || !window.nexaDiscovery) return null;

  async function scan() {
    setBusy(true);
    setOpen(true);
    try {
      setResults(await window.nexaDiscovery!.scan());
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="contents">
      <button
        type="button"
        onClick={scan}
        disabled={busy}
        title="Buscar en mi red"
        aria-label="Buscar servidores en mi red"
        className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3.5 text-fg3 transition hover:text-cyan disabled:opacity-60"
      >
        {busy ? (
          <Loader2 size={16} strokeWidth={2} className="animate-spin" />
        ) : (
          <Radar size={16} strokeWidth={2} />
        )}
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1.5 flex flex-col gap-1 rounded-lg border border-line2 bg-panel p-1.5 shadow-(--shadow-card-lg)">
          {busy && (
            <span className="px-2 py-1.5 text-[11px] text-fg3">
              Buscando en tu red…
            </span>
          )}
          {!busy && results.length === 0 && (
            <span className="px-2 py-1.5 text-[11px] text-fg3">
              No se encontró ningún servidor en tu red.
            </span>
          )}
          {!busy &&
            results.map((r) => (
              <button
                key={r.url}
                type="button"
                onClick={() => {
                  onPick(r.url);
                  setOpen(false);
                }}
                className="flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1.5 text-left transition hover:bg-field"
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

"use client";

import { useState } from "react";
import { ghConnectUrl } from "@/lib/github";
import Github from "./GithubIcon";

export default function ConnectGitHub({ error }: { error: string | null }) {
  const [busy, setBusy] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const connect = async () => {
    setBusy(true);
    setConnectError(null);
    try {
      const { authorize_url } = await ghConnectUrl();
      window.location.href = authorize_url;
    } catch (e) {
      setConnectError(e instanceof Error ? e.message : "Error al conectar");
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center">
      <div className="relative rounded-xl border border-line bg-panel2 px-14 py-12 text-center shadow-[0_1px_2px_rgba(16,24,40,.05)]">
        <div className="mb-4 flex justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-cyan/10 text-cyan">
            <Github size={26} />
          </div>
        </div>
        <div className="mb-2 text-xs font-semibold text-cyan">IDE</div>
        <div className="mb-3 text-2xl font-bold">Conectar GitHub</div>
        <div className="mb-6 max-w-[360px] text-[13px] leading-relaxed text-fg2">
          Autoriza tu cuenta de GitHub para explorar tus repositorios, editar
          código y enviar commits sin salir de NEXA.
        </div>

        {(error || connectError) && (
          <div className="mb-4 rounded-lg border border-red/30 bg-red/10 px-3.5 py-2.5 text-xs font-medium text-red-hi">
            {connectError ?? `La conexión falló (${error})`}
          </div>
        )}

        <button
          onClick={connect}
          disabled={busy}
          className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg bg-cyan px-6 py-2.5 text-[13px] font-semibold text-white hover:bg-cyan-hi disabled:opacity-50"
        >
          <Github size={14} />
          {busy ? "Redirigiendo…" : "Conectar cuenta"}
        </button>
      </div>
    </div>
  );
}

"use client";

import { FormEvent, useState, useSyncExternalStore } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, Mail, Server } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ServerDiscovery from "@/components/ServerDiscovery";
import { getServerUrl, isDesktop, setServerUrl } from "@/lib/api";
import { login } from "@/lib/auth";

// isDesktop() no cambia durante la sesión: no hay nada que suscribir
const noSub = () => () => {};

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Solo escritorio: ahí el backend no va embebido en el build y se pide aquí.
  // El snapshot de servidor (false) mantiene intacta la hidratación del
  // export estático.
  const desktop = useSyncExternalStore(noSub, isDesktop, () => false);
  const [server, setServer] = useState(() => getServerUrl());

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (desktop && !server.trim()) {
      setError("Indica el servidor de tu equipo");
      return;
    }
    setBusy(true);
    try {
      if (desktop) setServerUrl(server);
      await login(email, password);
      router.replace("/app/calls");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión");
      setBusy(false);
    }
  }

  return (
    <div
      className="nexa-auth-bg relative flex h-dvh w-full items-center justify-center overflow-hidden px-4"
    >
      <form
        onSubmit={onSubmit}
        className="relative w-full max-w-[400px] overflow-hidden rounded-xl border border-line bg-panel shadow-(--shadow-card-lg)"
      >
        {/* banda de acento superior */}
        <div className="h-1 bg-cyan" />

        <div className="px-8 pt-9 pb-8 sm:px-10">
          <div className="mb-1.5 flex items-baseline gap-2">
            <span className="text-[26px] font-bold tracking-wide">NEXA</span>
            <span className="text-xs text-fg3">Espacio de equipo</span>
          </div>
          <div className="mb-7 text-[13px] text-fg2">
            Planner · Llamadas · IDE — para equipos pequeños
          </div>

          <div className="flex flex-col gap-4">
            {desktop && (
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-fg2">
                  <Server size={12} strokeWidth={2} className="text-fg3" />
                  Servidor de tu equipo
                </label>
                <div className="relative">
                  <input
                    value={server}
                    onChange={(e) => setServer(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="nexa.tu-equipo.com"
                    className="w-full rounded-lg border border-line2 bg-field py-[11px] pl-3.5 pr-11 text-[13px] text-fg outline-none focus:border-cyan"
                  />
                  <ServerDiscovery onPick={setServer} />
                </div>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-fg2">
                <Mail size={12} strokeWidth={2} className="text-fg3" />
                Correo electrónico
              </label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="tu@email.com"
                className="w-full rounded-lg border border-line2 bg-field px-3.5 py-[11px] text-[13px] text-fg outline-none focus:border-cyan"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-fg2">
                <KeyRound size={12} strokeWidth={2} className="text-fg3" />
                Contraseña
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-line2 bg-field py-[11px] pl-3.5 pr-11 text-[13px] text-fg outline-none focus:border-cyan"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3.5 text-fg3 transition hover:text-fg"
                >
                  {showPassword ? (
                    <EyeOff size={16} strokeWidth={2} />
                  ) : (
                    <Eye size={16} strokeWidth={2} />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red/30 bg-red/10 px-3.5 py-2.5 text-xs font-medium text-red-hi">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-cyan p-3 text-sm font-semibold text-white transition hover:bg-cyan-hi disabled:opacity-60"
            >
              {busy ? "Conectando…" : "Iniciar sesión"}
              {!busy && <ArrowRight size={16} strokeWidth={2.5} />}
            </button>
          </div>

          <div className="mt-5 text-center text-[13px] text-fg2">
            ¿Sin cuenta?{" "}
            <Link href="/register" className="font-semibold text-cyan hover:text-cyan-hi">
              Crear una cuenta
            </Link>
          </div>
        </div>

        <div className="flex justify-center border-t border-line bg-bg/60 px-4 py-3 text-[11px] text-fg3">
          Acceso demo: demo@nexa.dev · demo1234
        </div>
      </form>
    </div>
  );
}

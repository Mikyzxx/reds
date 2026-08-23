"use client";

import { FormEvent, useState } from "react";
import { ArrowRight, KeyRound, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { login } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      router.replace("/app/calls");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión");
      setBusy(false);
    }
  }

  return (
    <div
      className="relative flex h-dvh w-full items-center justify-center overflow-hidden px-4"
      style={{
        background:
          "radial-gradient(ellipse 55% 45% at 50% 38%,rgba(51,71,158,.05),transparent 70%),#f4f5f7",
      }}
    >
      <form
        onSubmit={onSubmit}
        className="relative w-full max-w-[400px] overflow-hidden rounded-xl border border-line bg-panel shadow-[0_12px_32px_rgba(16,24,40,.08),0_2px_6px_rgba(16,24,40,.04)]"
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
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="••••••••"
                className="w-full rounded-lg border border-line2 bg-field px-3.5 py-[11px] text-[13px] text-fg outline-none focus:border-cyan"
              />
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

"use client";

import { FormEvent, useState, useSyncExternalStore } from "react";
import { AtSign, KeyRound, Server, ShieldCheck, UserRoundPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ServerDiscovery from "@/components/ServerDiscovery";
import { getServerUrl, isDesktop, setServerUrl } from "@/lib/api";
import { register } from "@/lib/auth";

// isDesktop() no cambia durante la sesión: no hay nada que suscribir
const noSub = () => () => {};

export default function RegisterPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Igual que en el login: en escritorio se pide el servidor del equipo (ver
  // app/login/page.tsx).
  const desktop = useSyncExternalStore(noSub, isDesktop, () => false);
  const [server, setServer] = useState(() => getServerUrl());

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (desktop && !server.trim()) {
      setError("Indica el servidor de tu equipo");
      return;
    }
    if (password.length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres");
      return;
    }
    if (password !== confirm) {
      setError("Las contraseñas no coinciden");
      return;
    }
    setBusy(true);
    try {
      if (desktop) setServerUrl(server);
      await register(displayName, email, password);
      router.replace("/app/calls");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear la cuenta");
      setBusy(false);
    }
  }

  const field =
    "w-full rounded-lg border border-line2 bg-field px-3.5 py-[11px] text-[13px] text-fg outline-none focus:border-cyan";
  const label =
    "flex items-center gap-1.5 text-xs font-semibold text-fg2";
  const iconCls = "text-fg3";

  return (
    <div
      className="nexa-auth-bg relative flex h-dvh w-full items-center justify-center overflow-hidden px-4"
    >
      <form
        onSubmit={onSubmit}
        className="relative w-full max-w-[400px] overflow-hidden rounded-xl border border-line bg-panel shadow-(--shadow-card-lg)"
      >
        <div className="h-1 bg-cyan" />
        <div className="px-8 pt-9 pb-8 sm:px-10">
        <div className="mb-1.5 flex items-baseline gap-2">
          <span className="text-[26px] font-bold tracking-wide">NEXA</span>
          <span className="text-xs text-fg3">Espacio de equipo</span>
        </div>
        <div className="mb-0.5 text-xl font-bold">Crear cuenta</div>
        <div className="mb-8 text-[13px] text-fg2">
          Únete a tu equipo en NEXA
        </div>

        <div className="flex flex-col gap-3.5">
          {desktop && (
            <div className="flex flex-col gap-1.5">
              <label className={label}>
                <Server size={11} strokeWidth={2} className={iconCls} />
                Servidor de tu equipo
              </label>
              <input
                value={server}
                onChange={(e) => setServer(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="nexa.tu-equipo.com"
                className={field}
              />
              <ServerDiscovery onPick={setServer} />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label className={label}>
              <UserRoundPlus size={11} strokeWidth={2} className={iconCls} />
              Nombre
            </label>
            <input
              autoFocus
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="p. ej. Kevin Torres"
              autoComplete="name"
              required
              className={field}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={label}>
              <AtSign size={11} strokeWidth={2} className={iconCls} />
              Correo electrónico
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@equipo.dev"
              autoComplete="email"
              required
              className={field}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={label}>
              <KeyRound size={11} strokeWidth={2} className={iconCls} />
              Contraseña
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="mínimo 8 caracteres"
              autoComplete="new-password"
              required
              className={field}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={label}>
              <ShieldCheck size={11} strokeWidth={2} className={iconCls} />
              Confirmar contraseña
            </label>
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              required
              className={field}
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
            className="mt-2.5 flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-cyan p-3 text-sm font-semibold text-white transition hover:bg-cyan-hi disabled:opacity-60"
          >
            {busy ? "Creando…" : "Crear cuenta"}
            {!busy && <UserRoundPlus size={16} strokeWidth={2.5} />}
          </button>
        </div>

        <div className="mt-5 text-center text-[13px] text-fg2">
          ¿Ya tienes cuenta?{" "}
          <Link href="/login" className="font-semibold text-cyan hover:text-cyan-hi">
            Iniciar sesión
          </Link>
        </div>
        </div>
      </form>
    </div>
  );
}

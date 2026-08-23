"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  DoorOpen,
  PhoneCall,
  Plus,
  Trash2,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useLiveCalls } from "@/hooks/useLiveCalls";
import { api } from "@/lib/api";
import { getStoredUser } from "@/lib/auth";
import type { Group } from "@/lib/types";

export default function CallsPage() {
  const router = useRouter();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const me = getStoredUser();
  // contadores de llamada en vivo (push por WebSocket, sin sondeo)
  const liveCalls = useLiveCalls();

  const load = useCallback(() => {
    api<Group[]>("/api/groups")
      .then(setGroups)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    // Los contadores de llamada llegan por WebSocket, pero el resto (salas
    // nuevas, altas y bajas de miembros) ya no tiene sondeo: se recarga al
    // volver a la pestaña, que es cuando el dato desactualizado se vería.
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  async function createGroup(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api<Group>("/api/groups", {
        method: "POST",
        body: JSON.stringify({ name, description }),
      });
      setName("");
      setDescription("");
      setCreating(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear el grupo");
    }
  }

  async function join(g: Group) {
    await api<Group>(`/api/groups/${g.id}/join`, { method: "POST" });
    load();
  }

  async function leave(g: Group) {
    await api<Group>(`/api/groups/${g.id}/leave`, { method: "POST" });
    load();
  }

  async function remove(g: Group) {
    if (!confirm(`¿Borrar el grupo “${g.name}”?`)) return;
    await api(`/api/groups/${g.id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center gap-4 border-b border-line px-4 py-4 sm:px-7 sm:py-5">
        <div>
          <div className="text-xl font-bold">Salas de llamada</div>
          <div className="mt-0.5 text-xs text-fg3">
            {groups
              ? `${groups.length} grupos · voz por WebRTC`
              : "cargando…"}
          </div>
        </div>
        <button
          onClick={() => setCreating((v) => !v)}
          className="ml-auto flex cursor-pointer items-center gap-1.5 rounded-lg bg-cyan px-4 py-[9px] text-[13px] font-semibold text-white hover:bg-cyan-hi"
        >
          <Plus size={13} strokeWidth={2.5} />
          Nuevo grupo
        </button>
      </header>

      {creating && (
        <form
          onSubmit={createGroup}
          className="flex flex-col gap-3 border-b border-line bg-panel px-4 py-4 sm:flex-row sm:items-end sm:px-7"
        >
          <div className="flex flex-1 flex-col gap-1.5">
            <label className="text-xs font-semibold text-fg2">
              Nombre
            </label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="p. ej. daily-sync"
              className="rounded-lg border border-line2 bg-field px-3 py-2.5 text-[13px] text-fg outline-none focus:border-cyan"
            />
          </div>
          <div className="flex flex-[2] flex-col gap-1.5">
            <label className="text-xs font-semibold text-fg2">
              Descripción
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="opcional"
              className="rounded-lg border border-line2 bg-field px-3 py-2.5 text-[13px] text-fg outline-none focus:border-cyan"
            />
          </div>
          <button
            type="submit"
            className="cursor-pointer rounded-lg bg-cyan px-5 py-[10px] text-[13px] font-semibold text-white hover:bg-cyan-hi"
          >
            Crear
          </button>
        </form>
      )}

      {error && (
        <div className="mx-4 mt-4 rounded-lg border border-red/30 bg-red/10 px-3.5 py-2.5 text-xs font-medium text-red-hi sm:mx-7">
          {error}
        </div>
      )}

      <div className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4 overflow-auto p-4 sm:p-7">
        {groups?.map((g) => (
          <div
            key={g.id}
            className="flex flex-col gap-3 rounded-xl border border-line bg-panel2 p-4 shadow-(--shadow-card) transition hover:border-cyan/40"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">{g.name}</span>
              {(liveCalls[g.id] ?? 0) > 0 && (
                <span className="flex items-center gap-1.5 rounded-full bg-red/10 px-2.5 py-0.5 text-[10px] font-semibold text-red-hi">
                  <span className="animate-nexapulse h-1.5 w-1.5 rounded-full bg-red" />
                  En vivo · {liveCalls[g.id]}
                </span>
              )}
              {me != null && g.created_by === me.id && (
                <button
                  title="Borrar grupo"
                  onClick={() => remove(g)}
                  className="ml-auto cursor-pointer text-fg3 hover:text-red"
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                </button>
              )}
            </div>
            {g.description && (
              <div className="text-xs leading-relaxed text-fg2">
                {g.description}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              {g.members.slice(0, 6).map((m) => (
                <span
                  key={m.id}
                  title={m.display_name}
                  className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-cyan/10 text-[9px] font-semibold text-cyan"
                >
                  {m.initials}
                </span>
              ))}
              <span className="ml-1 flex items-center gap-1 text-[11px] text-fg3">
                <UsersRound size={11} strokeWidth={1.75} />
                {g.members.length} miembros
              </span>
            </div>
            <div className="mt-auto flex gap-2 pt-1">
              {g.is_member ? (
                <>
                  <button
                    onClick={() => router.push(`/app/calls/room?g=${g.id}`)}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-cyan px-3 py-2 text-[12px] font-semibold text-white hover:bg-cyan-hi"
                  >
                    <PhoneCall size={12} strokeWidth={2} />
                    Entrar a sala
                  </button>
                  <button
                    onClick={() => leave(g)}
                    className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line2 px-3 py-2 text-[12px] font-medium text-fg2 hover:border-red/40 hover:text-red-hi"
                  >
                    <DoorOpen size={12} strokeWidth={2} />
                    Salir
                  </button>
                </>
              ) : (
                <button
                  onClick={() => join(g)}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line2 px-3 py-2 text-[12px] font-medium text-fg2 hover:border-cyan/40 hover:text-cyan"
                >
                  <UserRoundPlus size={12} strokeWidth={2} />
                  Unirme
                </button>
              )}
            </div>
          </div>
        ))}
        {groups?.length === 0 && (
          <div className="col-span-full py-16 text-center text-[13px] text-fg3">
            No hay grupos aún — crea el primero con «Nuevo grupo»
          </div>
        )}
      </div>
    </div>
  );
}

import { api } from "@/lib/api";
import type { Group, GroupRole } from "@/lib/types";

/** ¿Puede moderar la sala (expulsar, silenciar, cambiar ajustes)? */
export function canModerate(role: GroupRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** Rango del rol; se usa para no dejar actuar sobre alguien de igual o mayor
 * nivel. El backend aplica la misma regla, esto solo evita el viaje. */
const RANK: Record<GroupRole, number> = { member: 0, admin: 1, owner: 2 };

export function outranks(
  actor: GroupRole | null | undefined,
  target: GroupRole | null | undefined,
): boolean {
  if (!actor || !target) return false;
  return RANK[actor] > RANK[target];
}

export const listGroups = () => api<Group[]>("/api/groups");

export const setMemberRole = (
  groupId: number,
  userId: number,
  role: Exclude<GroupRole, "owner">,
) =>
  api<Group>(`/api/groups/${groupId}/members/${userId}`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });

/** Expulsa de la sala (y corta su llamada en curso). */
export const removeMember = (groupId: number, userId: number) =>
  api<Group>(`/api/groups/${groupId}/members/${userId}`, { method: "DELETE" });

export const transferOwnership = (groupId: number, userId: number) =>
  api<Group>(`/api/groups/${groupId}/transfer/${userId}`, { method: "POST" });

export const updateGroupSettings = (
  groupId: number,
  settings: { is_private?: boolean; is_locked?: boolean },
) =>
  api<Group>(`/api/groups/${groupId}/settings`, {
    method: "PATCH",
    body: JSON.stringify(settings),
  });

/** Rota el código: invalida los enlaces repartidos hasta ahora. */
export const regenerateInviteCode = (groupId: number) =>
  api<Group>(`/api/groups/${groupId}/invite-code`, { method: "POST" });

export const joinByCode = (code: string) =>
  api<Group>("/api/groups/join-by-code", {
    method: "POST",
    body: JSON.stringify({ code }),
  });

export interface User {
  id: number;
  email: string;
  username: string;
  display_name: string;
  initials: string;
  avatar_url: string | null;
}

/** Rol dentro de una sala. Solo hay un `owner` por sala. */
export type GroupRole = "owner" | "admin" | "member";

export interface GroupMember extends User {
  role: GroupRole;
}

export interface Group {
  id: number;
  name: string;
  slug: string;
  description: string;
  created_by: number;
  created_at: string;
  members: GroupMember[];
  is_member: boolean;
  active_call_count: number;
  is_private: boolean;
  is_locked: boolean;
  /** rol de quien pide; null si no es miembro */
  my_role: GroupRole | null;
  /** solo llega si eres owner o admin de la sala */
  invite_code: string | null;
}

export type TaskStatus =
  | "pendiente"
  | "en_progreso"
  | "en_prueba"
  | "terminado";

export type TaskPriority = "alta" | "media" | "baja";

export interface Task {
  id: number;
  group_id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: number | null;
  assignee: User | null;
  created_by: number;
  position: number;
  /** ISO `YYYY-MM-DD`, opcionales */
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface PeerInfo {
  userId: number;
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  muted: boolean;
  camOn: boolean;
  shareStreamId: string | null;
  role: GroupRole;
  // epoch de sesión del backend: distingue conexiones sucesivas del mismo
  // usuario (refresh) para descartar señalización de sesiones reemplazadas
  session?: number;
}

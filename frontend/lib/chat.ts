import { api, apiUpload } from "@/lib/api";

export interface ChatAttachment {
  name: string;
  url: string;
  size: number;
  mime: string;
}

/** Cita compacta del mensaje respondido. */
export interface ChatReply {
  id: number;
  userId: number;
  displayName: string;
  body: string;
  deleted: boolean;
}

/** Mismo shape (camelCase) que el payload WS "chat-message" del backend. */
export interface ChatMessage {
  id: number;
  groupId: number;
  userId: number;
  /** "system" = aviso automático de la sala (fin de llamada); no tiene autor */
  kind: "user" | "system";
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  body: string;
  attachment: ChatAttachment | null;
  replyToId: number | null;
  replyTo: ChatReply | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

/** Respuesta snake_case del REST (ChatMessageOut de FastAPI). */
interface ApiMessage {
  id: number;
  group_id: number;
  user_id: number;
  kind: "user" | "system";
  body: string;
  attachment_name: string | null;
  attachment_url: string | null;
  attachment_size: number | null;
  attachment_mime: string | null;
  reply_to_id: number | null;
  reply_to: {
    id: number;
    user_id: number;
    display_name: string;
    body: string;
    deleted: boolean;
  } | null;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
  user: {
    display_name: string;
    initials: string;
    avatar_url: string | null;
  };
}

function fromApi(raw: ApiMessage): ChatMessage {
  const system = raw.kind === "system";
  return {
    id: raw.id,
    groupId: raw.group_id,
    userId: raw.user_id,
    kind: raw.kind ?? "user",
    // el aviso de sistema es de la sala, no de la persona cuya fila lo firma
    displayName: system ? "" : raw.user.display_name,
    initials: system ? "" : raw.user.initials,
    avatarUrl: system ? null : raw.user.avatar_url,
    body: raw.body,
    attachment: raw.attachment_url
      ? {
          name: raw.attachment_name ?? "archivo",
          url: raw.attachment_url,
          size: raw.attachment_size ?? 0,
          mime: raw.attachment_mime ?? "application/octet-stream",
        }
      : null,
    replyToId: raw.reply_to_id,
    replyTo: raw.reply_to
      ? {
          id: raw.reply_to.id,
          userId: raw.reply_to.user_id,
          displayName: raw.reply_to.display_name,
          body: raw.reply_to.body,
          deleted: raw.reply_to.deleted,
        }
      : null,
    editedAt: raw.edited_at,
    deletedAt: raw.deleted_at,
    createdAt: raw.created_at,
  };
}

export async function fetchMessages(
  groupId: number,
  beforeId?: number,
): Promise<ChatMessage[]> {
  const query = beforeId != null ? `?before_id=${beforeId}` : "";
  const rows = await api<ApiMessage[]>(`/api/groups/${groupId}/messages${query}`);
  return rows.map(fromApi);
}

export async function sendMessage(
  groupId: number,
  body: string,
  attachment?: ChatAttachment,
  replyToId?: number | null,
): Promise<ChatMessage> {
  const raw = await api<ApiMessage>(`/api/groups/${groupId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      body,
      attachment: attachment ?? null,
      reply_to_id: replyToId ?? null,
    }),
  });
  return fromApi(raw);
}

export async function editMessage(
  groupId: number,
  messageId: number,
  body: string,
): Promise<ChatMessage> {
  const raw = await api<ApiMessage>(
    `/api/groups/${groupId}/messages/${messageId}`,
    { method: "PATCH", body: JSON.stringify({ body }) },
  );
  return fromApi(raw);
}

/** Borrado lógico: el mensaje sigue en la lista, marcado como eliminado. */
export async function deleteMessage(
  groupId: number,
  messageId: number,
): Promise<ChatMessage> {
  const raw = await api<ApiMessage>(
    `/api/groups/${groupId}/messages/${messageId}`,
    { method: "DELETE" },
  );
  return fromApi(raw);
}

export const uploadAttachment = (
  groupId: number,
  file: File,
  onProgress?: (pct: number) => void,
) =>
  apiUpload<ChatAttachment>(
    `/api/groups/${groupId}/attachments`,
    file,
    onProgress,
  );

export const MAX_CHAT_FILE_BYTES = 1024 * 1024 * 1024; // 1GB

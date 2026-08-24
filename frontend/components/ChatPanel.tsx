"use client";

import {
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Maximize2,
  Paperclip,
  Pencil,
  Reply,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { assetUrl } from "@/lib/api";
import {
  MAX_CHAT_FILE_BYTES,
  type ChatAttachment,
  type ChatMessage,
} from "@/lib/chat";
import type { GroupMember } from "@/lib/types";

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function attachmentIcon(mime: string) {
  if (mime.includes("pdf") || mime.startsWith("text/")) return FileText;
  if (mime.includes("zip") || mime.includes("compressed")) return FileArchive;
  return FileIcon;
}

const isImage = (a: ChatAttachment) => a.mime.startsWith("image/");
const isVideo = (a: ChatAttachment) => a.mime.startsWith("video/");

/** src absoluta del adjunto (en prod el backend vive en otro origen). */
const mediaSrc = (a: ChatAttachment) => assetUrl(a.url);
/** href de descarga: `?name=` fija el nombre del archivo server-side, porque
 * el atributo `download` se ignora en enlaces cross-origin. */
const downloadHref = (a: ChatAttachment) =>
  assetUrl(`${a.url}?name=${encodeURIComponent(a.name)}`);

function Attachment({
  attachment,
  onPreview,
}: {
  attachment: ChatAttachment;
  onPreview: (a: ChatAttachment) => void;
}) {
  if (isImage(attachment)) {
    return (
      <button
        onClick={() => onPreview(attachment)}
        title={`${attachment.name} — ver en grande`}
        className="block cursor-zoom-in"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={mediaSrc(attachment)}
          alt={attachment.name}
          className="max-h-40 max-w-full rounded-lg border border-line2 object-contain hover:border-cyan/50"
        />
      </button>
    );
  }
  if (isVideo(attachment)) {
    return (
      <div className="rounded-lg border border-line2">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          src={mediaSrc(attachment)}
          controls
          preload="metadata"
          className="max-h-40 w-full bg-black"
        />
        <div className="flex items-center gap-2 bg-field px-2 py-1">
          <span className="min-w-0 flex-1 truncate text-[11px] text-fg2">
            {attachment.name} · {formatBytes(attachment.size)}
          </span>
          <button
            onClick={() => onPreview(attachment)}
            title="Ver en grande"
            className="flex-none cursor-pointer text-fg3 hover:text-cyan"
          >
            <Maximize2 size={11} strokeWidth={2} />
          </button>
          <a
            href={downloadHref(attachment)}
            download={attachment.name}
            title="Descargar"
            className="flex-none text-fg3 hover:text-cyan"
          >
            <Download size={11} strokeWidth={2} />
          </a>
        </div>
      </div>
    );
  }
  const Icon = attachmentIcon(attachment.mime);
  return (
    <a
      href={downloadHref(attachment)}
      download={attachment.name}
      className="flex items-center gap-2 rounded-lg border border-line2 bg-field px-2.5 py-2 hover:border-cyan/50"
    >
      <Icon size={14} strokeWidth={1.75} className="flex-none text-cyan/70" />
      <span className="min-w-0 flex-1 truncate text-[12px] text-fg">
        {attachment.name}
      </span>
      <span className="flex-none text-[10px] text-fg3">
        {formatBytes(attachment.size)}
      </span>
    </a>
  );
}

/** Visor a pantalla completa (overlay) para imágenes y videos del chat. */
function Lightbox({
  attachment,
  onClose,
}: {
  attachment: ChatAttachment;
  onClose: () => void;
}) {
  const mediaBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const goFullscreen = () => {
    mediaBoxRef.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-bg/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex flex-none items-center gap-3 border-b border-line bg-panel px-4 py-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="min-w-0 truncate text-[12px] text-fg">
          {attachment.name}
        </span>
        <span className="flex-none text-[11px] text-fg3">
          {formatBytes(attachment.size)}
        </span>
        <div className="ml-auto flex flex-none items-center gap-2">
          <button
            onClick={goFullscreen}
            title="Pantalla completa"
            className="cursor-pointer rounded-lg border border-line2 p-1.5 text-fg2 hover:border-cyan hover:text-cyan"
          >
            <Maximize2 size={13} strokeWidth={2} />
          </button>
          <a
            href={downloadHref(attachment)}
            download={attachment.name}
            title="Descargar"
            className="rounded-lg border border-line2 p-1.5 text-fg2 hover:border-cyan hover:text-cyan"
          >
            <Download size={13} strokeWidth={2} />
          </a>
          <button
            onClick={onClose}
            title="Cerrar (Esc)"
            className="cursor-pointer rounded-lg border border-line2 p-1.5 text-fg2 hover:border-red hover:text-red"
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div
        ref={mediaBoxRef}
        className="flex min-h-0 flex-1 items-center justify-center bg-transparent p-4"
        onClick={(e) => e.stopPropagation()}
      >
        {isVideo(attachment) ? (
          /* eslint-disable-next-line jsx-a11y/media-has-caption */
          <video
            src={mediaSrc(attachment)}
            controls
            autoPlay
            className="max-h-full max-w-full"
          />
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={mediaSrc(attachment)}
            alt={attachment.name}
            className="max-h-full max-w-full object-contain"
          />
        )}
      </div>
    </div>
  );
}

export default function ChatPanel({
  myUserId,
  messages,
  members = [],
  typing = [],
  canModerate = false,
  hasMore = false,
  loadingMore = false,
  onLoadOlder,
  onTyping,
  onSend,
  onEdit,
  onDelete,
  onClose,
  onUpload,
}: {
  myUserId: number;
  messages: ChatMessage[];
  /** miembros de la sala, para el autocompletado de menciones */
  members?: GroupMember[];
  typing?: { userId: number; displayName: string }[];
  /** owner/admin pueden borrar mensajes ajenos */
  canModerate?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadOlder?: () => void;
  onTyping?: () => void;
  onSend: (
    body: string,
    attachment?: ChatAttachment,
    replyToId?: number | null,
  ) => Promise<void>;
  onEdit?: (messageId: number, body: string) => Promise<void>;
  onDelete?: (messageId: number) => Promise<void>;
  onClose: () => void;
  onUpload: (
    file: File,
    onProgress?: (pct: number) => void,
  ) => Promise<ChatAttachment>;
}) {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ChatAttachment | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  // alto del contenido antes de anteponer historial, para no saltar el scroll
  const prependAnchorRef = useRef<number | null>(null);

  // auto-scroll al fondo solo si el usuario ya estaba abajo (no robar scroll)
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // acabamos de anteponer mensajes viejos: mantener la vista donde estaba
    if (prependAnchorRef.current != null) {
      el.scrollTop = el.scrollHeight - prependAnchorRef.current;
      prependAnchorRef.current = null;
      return;
    }
    if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const onListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    // llegar arriba carga la página anterior (el backend ya paginaba, pero
    // la interfaz nunca lo usaba: solo existían los últimos 50 mensajes)
    if (el.scrollTop < 60 && hasMore && !loadingMore && onLoadOlder) {
      prependAnchorRef.current = el.scrollHeight;
      onLoadOlder();
    }
  };

  const pickFile = (file: File | null) => {
    setError(null);
    if (file && file.size > MAX_CHAT_FILE_BYTES) {
      setError("El archivo supera 1GB");
      return;
    }
    setPendingFile(file);
  };

  // Todo el panel es zona de drop; el diálogo de archivos solo se abre con
  // el botón del clip (noClick) para no interferir con clicks en mensajes.
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted) => pickFile(accepted[0] ?? null),
    noClick: true,
    noKeyboard: true,
    multiple: false,
    disabled: busy,
  });

  const submit = async () => {
    const body = text.trim();
    if (busy) return;

    // en modo edición no hay adjuntos: solo se cambia el texto
    if (editing) {
      if (!body || !onEdit) return;
      setBusy(true);
      setError(null);
      try {
        await onEdit(editing.id, body);
        setEditing(null);
        setText("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo editar");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!body && !pendingFile) return;
    setBusy(true);
    setError(null);
    try {
      let attachment: ChatAttachment | undefined;
      if (pendingFile) {
        setUploadPct(0);
        attachment = await onUpload(pendingFile, setUploadPct);
      }
      await onSend(body, attachment, replyTo?.id ?? null);
      setText("");
      setPendingFile(null);
      setReplyTo(null);
      stickToBottomRef.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar");
    } finally {
      setBusy(false);
      setUploadPct(null);
    }
  };

  const startEdit = (m: ChatMessage) => {
    setEditing(m);
    setReplyTo(null);
    setText(m.body);
  };

  const cancelCompose = () => {
    setEditing(null);
    setReplyTo(null);
    setText("");
  };

  const remove = async (m: ChatMessage) => {
    if (!onDelete) return;
    try {
      await onDelete(m.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo borrar");
    }
  };

  /** Detecta la @mención en curso para ofrecer el autocompletado. */
  const onTextChange = (value: string) => {
    setText(value);
    onTyping?.();
    const match = /(?:^|\s)@([\p{L}0-9_]*)$/u.exec(value);
    setMentionQuery(match ? match[1].toLowerCase() : null);
  };

  const mentionMatches =
    mentionQuery == null
      ? []
      : members
          .filter(
            (m) =>
              m.id !== myUserId &&
              (m.display_name.toLowerCase().includes(mentionQuery) ||
                m.username.toLowerCase().includes(mentionQuery)),
          )
          .slice(0, 5);

  const applyMention = (member: GroupMember) => {
    setText((prev) => prev.replace(/@[\p{L}0-9_]*$/u, `@${member.username} `));
    setMentionQuery(null);
  };

  return (
    <div
      {...getRootProps()}
      className="fixed inset-0 z-50 flex flex-col border border-line bg-panel2 sm:relative sm:inset-auto sm:z-auto sm:w-[300px] sm:flex-none sm:rounded-xl sm:shadow-(--shadow-card)"
    >
      <input {...getInputProps()} />
      {isDragActive && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center border-2 border-dashed border-cyan bg-cyan/10">
          <span className="text-xs font-semibold text-cyan">
            Suelta el archivo aquí
          </span>
        </div>
      )}
      <div className="flex flex-none items-center gap-2 border-b border-line px-3 py-2.5">
        <span className="text-[13px] font-semibold text-fg">
          Chat de la sala
        </span>
        <button
          onClick={onClose}
          title="Cerrar chat"
          className="ml-auto cursor-pointer text-fg3 hover:text-fg"
        >
          <X size={13} strokeWidth={2} />
        </button>
      </div>

      <div
        ref={listRef}
        onScroll={onListScroll}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
      >
        {loadingMore && (
          <div className="py-2 text-center text-[10px] text-fg3">
            Cargando mensajes anteriores…
          </div>
        )}
        {!hasMore && messages.length > 0 && (
          <div className="py-2 text-center text-[10px] text-fg3">
            Principio de la conversación
          </div>
        )}
        {messages.length === 0 && (
          <div className="py-6 text-center text-xs text-fg3">
            Sin mensajes aún
          </div>
        )}
        {messages.map((m) => {
          // los avisos automáticos de la sala no tienen autor ni acciones
          if (m.kind === "system") {
            return (
              <div
                key={m.id}
                className="my-2 text-center text-[10.5px] font-medium text-fg3"
              >
                {m.body}
              </div>
            );
          }
          const mine = m.userId === myUserId;
          const deleted = m.deletedAt != null;
          return (
            <div key={m.id} className="group/msg relative mb-3">
              {m.replyTo && (
                <button
                  onClick={() => {
                    const el = document.getElementById(`msg-${m.replyTo!.id}`);
                    el?.scrollIntoView({ block: "center" });
                  }}
                  className="mb-0.5 flex w-full cursor-pointer items-center gap-1 truncate border-l-2 border-line2 pl-2 text-left text-[10.5px] text-fg3 hover:border-cyan hover:text-fg2"
                >
                  <Reply size={9} strokeWidth={2} className="flex-none" />
                  <span className="font-semibold">
                    {m.replyTo.displayName}
                  </span>
                  <span className="truncate">
                    {m.replyTo.deleted ? "mensaje eliminado" : m.replyTo.body}
                  </span>
                </button>
              )}
              <div id={`msg-${m.id}`} className="mb-1 flex items-center gap-2">
                {m.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={assetUrl(m.avatarUrl)}
                    alt={m.displayName}
                    className="h-5 w-5 flex-none rounded-full border border-line2 object-cover"
                  />
                ) : (
                  <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-cyan/10 text-[8px] font-semibold text-cyan">
                    {m.initials}
                  </span>
                )}
                <span
                  className={`truncate text-[11px] font-semibold ${mine ? "text-cyan" : "text-fg2"}`}
                >
                  {mine ? "tú" : m.displayName}
                </span>
                <span className="ml-auto flex-none text-[10px] text-fg3">
                  {formatTime(m.createdAt)}
                  {m.editedAt && !deleted ? " · editado" : ""}
                </span>
              </div>

              {deleted ? (
                <div className="pl-7 text-[12.5px] leading-snug text-fg3 italic">
                  Mensaje eliminado
                </div>
              ) : (
                <>
                  {m.body && (
                    <div className="pl-7 text-[12.5px] leading-snug break-words text-fg">
                      <Body text={m.body} />
                    </div>
                  )}
                  {m.attachment && (
                    <div className="mt-1 pl-7">
                      <Attachment
                        attachment={m.attachment}
                        onPreview={setPreview}
                      />
                    </div>
                  )}
                </>
              )}

              {!deleted && (
                <div className="absolute top-0 right-0 hidden gap-1 rounded-md border border-line2 bg-panel px-1 py-0.5 group-hover/msg:flex">
                  <IconAction
                    title="Responder"
                    onClick={() => {
                      setEditing(null);
                      setReplyTo(m);
                    }}
                  >
                    <Reply size={11} strokeWidth={2} />
                  </IconAction>
                  {mine && onEdit && (
                    <IconAction title="Editar" onClick={() => startEdit(m)}>
                      <Pencil size={11} strokeWidth={2} />
                    </IconAction>
                  )}
                  {(mine || canModerate) && onDelete && (
                    <IconAction
                      title="Eliminar"
                      danger
                      onClick={() => void remove(m)}
                    >
                      <Trash2 size={11} strokeWidth={2} />
                    </IconAction>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="relative flex-none border-t border-line px-3 py-2.5">
        {typing.length > 0 && (
          <div className="mb-1.5 truncate text-[10.5px] text-fg3 italic">
            {typing.length === 1
              ? `${typing[0].displayName} está escribiendo…`
              : `${typing.length} personas están escribiendo…`}
          </div>
        )}

        {mentionMatches.length > 0 && (
          <div className="absolute right-3 bottom-full left-3 mb-1 overflow-hidden rounded-lg border border-line2 bg-panel2 shadow-(--shadow-pop)">
            {mentionMatches.map((member) => (
              <button
                key={member.id}
                onClick={() => applyMention(member)}
                className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left hover:bg-field"
              >
                <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-cyan/10 text-[8px] font-semibold text-cyan">
                  {member.initials}
                </span>
                <span className="truncate text-[11.5px] text-fg">
                  {member.display_name}
                </span>
                <span className="ml-auto flex-none text-[10px] text-fg3">
                  @{member.username}
                </span>
              </button>
            ))}
          </div>
        )}

        {(replyTo || editing) && (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-line2 bg-field px-2 py-1.5">
            {editing ? (
              <Pencil size={11} className="flex-none text-cyan/70" />
            ) : (
              <Reply size={11} className="flex-none text-cyan/70" />
            )}
            <span className="min-w-0 flex-1 truncate text-[11px] text-fg2">
              {editing
                ? "Editando tu mensaje"
                : `Respondiendo a ${replyTo!.displayName}`}
            </span>
            <button
              onClick={cancelCompose}
              className="cursor-pointer text-fg3 hover:text-red"
              title="Cancelar"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {error && (
          <div className="mb-2 rounded-lg border border-red/30 bg-red/10 px-2.5 py-1.5 text-[11px] font-medium text-red-hi">
            ✕ {error}
          </div>
        )}
        {pendingFile && (
          <div className="mb-2 rounded-lg border border-line2 bg-field">
            <div className="flex items-center gap-2 px-2 py-1.5">
              <Paperclip size={11} className="flex-none text-cyan/70" />
              <span className="min-w-0 flex-1 truncate text-[11px] text-fg2">
                {pendingFile.name}
              </span>
              {uploadPct != null ? (
                <span className="flex-none text-[10px] font-medium text-cyan">
                  {uploadPct}%
                </span>
              ) : (
                <span className="flex-none text-[10px] text-fg3">
                  {formatBytes(pendingFile.size)}
                </span>
              )}
              <button
                onClick={() => pickFile(null)}
                disabled={busy}
                className="cursor-pointer text-fg3 hover:text-red disabled:opacity-40"
              >
                <X size={11} />
              </button>
            </div>
            {uploadPct != null && (
              <div className="h-[3px] w-full bg-line2">
                <div
                  className="h-full bg-cyan transition-[width] duration-150"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button
            onClick={open}
            disabled={busy || editing != null}
            title="Adjuntar archivo"
            className="flex-none cursor-pointer rounded-lg border border-line2 p-2 text-fg2 hover:border-cyan hover:text-cyan disabled:opacity-40"
          >
            <Paperclip size={13} strokeWidth={2} />
          </button>
          <input
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                // con el autocompletado abierto, Enter elige la primera opción
                if (mentionMatches.length > 0) {
                  applyMention(mentionMatches[0]);
                  return;
                }
                void submit();
              } else if (e.key === "Escape") {
                if (mentionMatches.length > 0) setMentionQuery(null);
                else cancelCompose();
              }
            }}
            placeholder={
              editing ? "Edita el mensaje…" : "Escribe un mensaje…"
            }
            className="min-w-0 flex-1 rounded-lg border border-line2 bg-field px-2.5 py-2 text-[13px] text-fg outline-none placeholder:text-fg3 focus:border-cyan"
          />
          <button
            onClick={() => void submit()}
            disabled={busy || (!text.trim() && !pendingFile)}
            title={editing ? "Guardar cambios" : "Enviar"}
            className="flex-none cursor-pointer rounded-lg bg-cyan p-2 text-white hover:bg-cyan-hi disabled:cursor-default disabled:bg-line disabled:text-fg3"
          >
            <Send size={13} strokeWidth={2} />
          </button>
        </div>
      </div>

      {preview && (
        <Lightbox attachment={preview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

/** Botón pequeño de la barra de acciones de un mensaje. */
function IconAction({
  title,
  onClick,
  danger = false,
  children,
}: {
  title: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`cursor-pointer p-0.5 ${
        danger ? "text-fg3 hover:text-red-hi" : "text-fg3 hover:text-cyan"
      }`}
    >
      {children}
    </button>
  );
}

/** Resalta las @menciones y convierte URLs en enlaces (nueva pestaña). */
function Body({ text }: { text: string }) {
  const parts = text.split(/(@[\p{L}0-9_]+|https?:\/\/\S+|www\.\S+)/u);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("@")) {
          return (
            <span
              key={i}
              className="rounded bg-cyan/12 px-0.5 font-medium text-cyan"
            >
              {part}
            </span>
          );
        }
        if (/^(https?:\/\/|www\.)/.test(part)) {
          // puntuación final (".", ")", "…") suele ser del texto, no del enlace
          const match = part.match(/[.,;:!?)\]}»"']+$/);
          const url = match ? part.slice(0, -match[0].length) : part;
          const trailing = match ? match[0] : "";
          const href = url.startsWith("www.") ? `https://${url}` : url;
          return (
            <span key={i}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="break-all text-cyan underline decoration-cyan/40 underline-offset-2 hover:decoration-cyan"
              >
                {url}
              </a>
              {trailing}
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

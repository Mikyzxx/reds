"use client";

import {
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Maximize2,
  Paperclip,
  Send,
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
  onSend,
  onClose,
  onUpload,
}: {
  myUserId: number;
  messages: ChatMessage[];
  onSend: (body: string, attachment?: ChatAttachment) => Promise<void>;
  onClose: () => void;
  onUpload: (
    file: File,
    onProgress?: (pct: number) => void,
  ) => Promise<ChatAttachment>;
}) {
  const [text, setText] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ChatAttachment | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  // auto-scroll al fondo solo si el usuario ya estaba abajo (no robar scroll)
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const onListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 40;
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
    if ((!body && !pendingFile) || busy) return;
    setBusy(true);
    setError(null);
    try {
      let attachment: ChatAttachment | undefined;
      if (pendingFile) {
        setUploadPct(0);
        attachment = await onUpload(pendingFile, setUploadPct);
      }
      await onSend(body, attachment);
      setText("");
      setPendingFile(null);
      stickToBottomRef.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar");
    } finally {
      setBusy(false);
      setUploadPct(null);
    }
  };

  return (
    <div
      {...getRootProps()}
      className="fixed inset-0 z-50 flex flex-col border border-line bg-panel2 sm:relative sm:inset-auto sm:z-auto sm:w-[300px] sm:flex-none sm:rounded-xl sm:shadow-[0_1px_2px_rgba(16,24,40,.05)]"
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
        {messages.length === 0 && (
          <div className="py-6 text-center text-xs text-fg3">
            Sin mensajes aún
          </div>
        )}
        {messages.map((m) => {
          const mine = m.userId === myUserId;
          return (
            <div key={m.id} className="mb-3">
              <div className="mb-1 flex items-center gap-2">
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
                </span>
              </div>
              {m.body && (
                <div className="pl-7 text-[12.5px] leading-snug break-words text-fg">
                  {m.body}
                </div>
              )}
              {m.attachment && (
                <div className="mt-1 pl-7">
                  <Attachment attachment={m.attachment} onPreview={setPreview} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex-none border-t border-line px-3 py-2.5">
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
            disabled={busy}
            title="Adjuntar archivo"
            className="flex-none cursor-pointer rounded-lg border border-line2 p-2 text-fg2 hover:border-cyan hover:text-cyan disabled:opacity-40"
          >
            <Paperclip size={13} strokeWidth={2} />
          </button>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder="Escribe un mensaje…"
            className="min-w-0 flex-1 rounded-lg border border-line2 bg-field px-2.5 py-2 text-[13px] text-fg outline-none placeholder:text-fg3 focus:border-cyan"
          />
          <button
            onClick={() => void submit()}
            disabled={busy || (!text.trim() && !pendingFile)}
            title="Enviar"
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

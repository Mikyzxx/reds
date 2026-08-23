"use client";

import { GitCommitHorizontal, X } from "lucide-react";
import { useState } from "react";

export default function CommitModal({
  dirtyPaths,
  busy,
  error,
  onCommit,
  onClose,
}: {
  dirtyPaths: string[];
  busy: boolean;
  error: string | null;
  onCommit: (message: string, paths: string[]) => void;
  onClose: () => void;
}) {
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set(dirtyPaths));

  const toggle = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const canCommit = message.trim().length > 0 && selected.size > 0 && !busy;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/80">
      <div className="w-[480px] max-w-[90vw] rounded-xl border border-line bg-panel shadow-[0_8px_24px_rgba(16,24,40,.12)]">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <GitCommitHorizontal size={14} className="text-cyan" />
          <span className="text-[13px] font-semibold text-fg">
            Commit y push
          </span>
          <button
            onClick={onClose}
            className="ml-auto cursor-pointer text-fg3 hover:text-fg"
          >
            <X size={14} />
          </button>
        </div>

        <div className="max-h-48 overflow-y-auto border-b border-line px-4 py-3">
          {dirtyPaths.map((path) => (
            <label
              key={path}
              className="flex cursor-pointer items-center gap-2 py-1 font-mono text-[11px] text-fg2 hover:text-fg"
            >
              <input
                type="checkbox"
                checked={selected.has(path)}
                onChange={() => toggle(path)}
                className="accent-cyan"
              />
              <span className="truncate">{path}</span>
              <span className="ml-auto text-[9px] text-amber">●</span>
            </label>
          ))}
        </div>

        <div className="px-4 py-3">
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Mensaje del commit…"
            rows={3}
            autoFocus
            className="w-full resize-none rounded-lg border border-line2 bg-field px-3 py-2 text-[13px] text-fg outline-none placeholder:text-fg3 focus:border-cyan"
          />
          {error && (
            <div className="mt-2 rounded-lg border border-red/30 bg-red/10 px-3.5 py-2.5 text-xs font-medium text-red-hi">
              {error}
            </div>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-line2 bg-panel px-4 py-2 text-[13px] font-medium text-fg2 hover:text-fg"
            >
              Cancelar
            </button>
            <button
              onClick={() => onCommit(message.trim(), [...selected])}
              disabled={!canCommit}
              className="cursor-pointer rounded-lg bg-cyan px-4 py-2 text-[13px] font-semibold text-white hover:bg-cyan-hi disabled:cursor-default disabled:opacity-40"
            >
              {busy ? "Enviando…" : `Commit (${selected.size})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

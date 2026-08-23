"use client";

import { DiffEditor } from "@monaco-editor/react";
import { GitPullRequestArrow } from "lucide-react";
import { useState } from "react";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useAppearance } from "@/lib/theme";
import { configureMonaco, EDITOR_OPTIONS, monacoTheme } from "./CodeEditor";

export interface PullConflict {
  path: string;
  remoteContent: string;
  localContent: string;
}

export default function PullConflictModal({
  conflicts,
  onResolve,
}: {
  conflicts: PullConflict[];
  /** decision: "mine" conserva la edición local sobre la base nueva; "remote" la descarta */
  onResolve: (path: string, decision: "mine" | "remote") => void;
}) {
  const [index, setIndex] = useState(0);
  const isMobile = useIsMobile();
  const { resolved } = useAppearance();
  const conflict = conflicts[index];
  if (!conflict) return null;

  const decide = (decision: "mine" | "remote") => {
    onResolve(conflict.path, decision);
    setIndex((i) => i + 1); // el padre desmonta el modal al resolver el último
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/80">
      <div className="flex h-[85dvh] w-[95vw] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-(--shadow-pop) sm:h-[80vh] sm:w-[85vw]">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <GitPullRequestArrow size={14} className="text-amber" />
          <span className="text-[13px] font-semibold text-fg">
            Conflicto {index + 1}/{conflicts.length}
          </span>
          <span className="truncate font-mono text-[11px] text-fg2">
            {conflict.path}
          </span>
          <span className="ml-auto text-[11px] text-fg3">
            ← remoto · local →
          </span>
        </div>

        <div className="min-h-0 flex-1">
          <DiffEditor
            original={conflict.remoteContent}
            modified={conflict.localContent}
            theme={monacoTheme(resolved)}
            beforeMount={configureMonaco}
            options={{
              ...EDITOR_OPTIONS,
              readOnly: true,
              // en móvil el diff lado a lado no cabe: vista inline
              renderSideBySide: !isMobile,
            }}
          />
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">
          <button
            onClick={() => decide("remote")}
            className="cursor-pointer rounded-lg border border-line2 bg-panel px-4 py-2 text-[13px] font-medium text-fg2 hover:text-fg"
          >
            Tomar remoto (descarta lo mío)
          </button>
          <button
            onClick={() => decide("mine")}
            className="cursor-pointer rounded-lg bg-cyan px-4 py-2 text-[13px] font-semibold text-white hover:bg-cyan-hi"
          >
            Mantener lo mío
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import Editor, { type Monaco } from "@monaco-editor/react";
import { FileWarning } from "lucide-react";
import { useEffect, useRef } from "react";
import { useIsMobile } from "@/hooks/useMediaQuery";

export const NEXA_THEME = "nexa-light";

/** Tema + diagnósticos. Cada archivo abierto es un modelo suelto (sin tsconfig
 * ni node_modules), así que la validación semántica de TS/JS marcaría en rojo
 * todos los imports; se deja solo la validación de sintaxis. */
export function configureMonaco(monaco: Monaco) {
  defineNexaTheme(monaco);
  const ts = monaco.languages.typescript;
  for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
    defaults.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSyntaxValidation: false,
    });
    defaults.setCompilerOptions({
      jsx: ts.JsxEmit.ReactJSX,
      allowJs: true,
      allowNonTsExtensions: true,
      target: ts.ScriptTarget.ESNext,
    });
  }
}

export function defineNexaTheme(monaco: Monaco) {
  monaco.editor.defineTheme(NEXA_THEME, {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "33479e" },
      { token: "string", foreground: "1a7f4b" },
      { token: "number", foreground: "b45309" },
      { token: "comment", foreground: "8a94a3", fontStyle: "italic" },
      { token: "type", foreground: "7c3aed" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#1c2430",
      "editor.lineHighlightBackground": "#f4f5f7",
      "editorLineNumber.foreground": "#a3adbb",
      "editorLineNumber.activeForeground": "#5c6675",
      "editorCursor.foreground": "#33479e",
      "editor.selectionBackground": "#33479e26",
      "editorIndentGuide.background1": "#e4e8ee",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#dbe0e8",
      "input.background": "#ffffff",
      "scrollbarSlider.background": "#dbe0e880",
      "scrollbarSlider.hoverBackground": "#dbe0e8",
    },
  });
}

export const EDITOR_OPTIONS = {
  fontFamily: "var(--font-jbmono), ui-monospace, monospace",
  fontSize: 13,
  minimap: { enabled: false },
  automaticLayout: true,
  scrollBeyondLastLine: false,
  renderLineHighlight: "all" as const,
  padding: { top: 8 },
};

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function ImageViewer({
  path,
  base64,
  size,
}: {
  path: string;
  base64: string;
  size: number;
}) {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const mime = IMAGE_MIME[ext] ?? "image/png";
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 overflow-auto p-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`data:${mime};base64,${base64}`}
        alt={path}
        className="max-h-[85%] max-w-full rounded-lg border border-line2 bg-panel2 object-contain"
        style={{
          backgroundImage:
            "linear-gradient(45deg, #e4e8ee 25%, transparent 25%, transparent 75%, #e4e8ee 75%), linear-gradient(45deg, #e4e8ee 25%, transparent 25%, transparent 75%, #e4e8ee 75%)",
          backgroundSize: "16px 16px",
          backgroundPosition: "0 0, 8px 8px",
        }}
      />
      <span className="text-[11px] text-fg3">
        <span className="font-mono">{path.split("/").pop()}</span> ·{" "}
        {formatBytes(size)} · solo lectura
      </span>
    </div>
  );
}

export default function CodeEditor({
  path,
  content,
  notEditable,
  imageSize,
  onChange,
  onSave,
}: {
  path: string;
  content: string;
  notEditable: "binary" | "too_large" | "image" | null;
  imageSize?: number;
  onChange: (value: string) => void;
  onSave: () => void;
}) {
  const isMobile = useIsMobile();
  // El comando Ctrl/Cmd+S de Monaco se registra una vez; refs para no re-montar
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  if (notEditable === "image") {
    return <ImageViewer path={path} base64={content} size={imageSize ?? 0} />;
  }

  if (notEditable) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-fg3">
        <FileWarning size={28} strokeWidth={1.5} />
        <span className="text-xs font-medium">
          {notEditable === "binary"
            ? "Archivo binario — no editable"
            : "Archivo demasiado grande (>1 MB)"}
        </span>
      </div>
    );
  }

  return (
    <Editor
      path={path}
      value={content}
      theme={NEXA_THEME}
      beforeMount={configureMonaco}
      onMount={(editor, monaco) => {
        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
          onSaveRef.current(),
        );
      }}
      onChange={(value) => onChange(value ?? "")}
      options={
        // En táctil: fuente algo mayor y sin plegado para ganar ancho útil
        isMobile
          ? { ...EDITOR_OPTIONS, fontSize: 14, folding: false, glyphMargin: false }
          : EDITOR_OPTIONS
      }
      loading={
        <span className="animate-nexapulse text-xs font-medium text-fg3">
          Cargando editor…
        </span>
      }
    />
  );
}

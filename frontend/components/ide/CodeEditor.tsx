"use client";

import Editor, { type Monaco } from "@monaco-editor/react";
import { FileWarning } from "lucide-react";
import { useEffect, useRef } from "react";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useAppearance } from "@/lib/theme";

export const NEXA_THEME = "nexa-light";
export const NEXA_THEME_DARK = "nexa-dark";

/** Nombre del tema Monaco según el tema efectivo de la app. */
export function monacoTheme(resolved: "light" | "dark") {
  return resolved === "dark" ? NEXA_THEME_DARK : NEXA_THEME;
}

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
  // Variante oscura (paleta de globals.css [data-theme="dark"]). Los colores
  // de sintaxis no siguen el acento elegido: solo cambian con claro/oscuro.
  monaco.editor.defineTheme(NEXA_THEME_DARK, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7d92e8" },
      { token: "string", foreground: "3fb27f" },
      { token: "number", foreground: "d98a2b" },
      { token: "comment", foreground: "6b7488", fontStyle: "italic" },
      { token: "type", foreground: "a78bfa" },
    ],
    colors: {
      "editor.background": "#181818",
      "editor.foreground": "#f3f5f7",
      "editor.lineHighlightBackground": "#1f1f1f",
      "editorLineNumber.foreground": "#555555",
      "editorLineNumber.activeForeground": "#9d9d9d",
      "editorCursor.foreground": "#7d92e8",
      "editor.selectionBackground": "#7d92e833",
      "editorIndentGuide.background1": "#2a2a2a",
      "editorWidget.background": "#101010",
      "editorWidget.border": "#363636",
      "input.background": "#101010",
      "scrollbarSlider.background": "#36363680",
      "scrollbarSlider.hoverBackground": "#363636",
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
            "linear-gradient(45deg, var(--color-line) 25%, transparent 25%, transparent 75%, var(--color-line) 75%), linear-gradient(45deg, var(--color-line) 25%, transparent 25%, transparent 75%, var(--color-line) 75%)",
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
  const { resolved } = useAppearance();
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
      theme={monacoTheme(resolved)}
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

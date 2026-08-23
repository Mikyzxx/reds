"use client";

// Apariencia (tema claro/oscuro + color de acento, estilo Twitter): se guarda
// en localStorage y se aplica en caliente vía atributos data-* en <html> y un
// CustomEvent (mismo patrón que lib/avSettings.ts). El CSS solo conoce dos
// temas — "system" se resuelve aquí con matchMedia.

import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";
export type AccentName =
  | "indigo"
  | "azul"
  | "verde"
  | "rosa"
  | "purpura"
  | "ambar";

const THEME_KEY = "nexa_theme";
const ACCENT_KEY = "nexa_accent";

export const THEME_EVENT = "nexa:theme-updated";

export interface AccentDef {
  label: string;
  /** base + hover en tema claro */
  light: [string, string];
  /** base + hover en tema oscuro (también el valor "vivid" sobre video) */
  dark: [string, string];
}

/** Fuente de verdad de los acentos: los mismos hex viven en globals.css
 * (bloques [data-accent]); aquí se usan para swatches, Monaco y QR. */
export const ACCENTS: Record<AccentName, AccentDef> = {
  indigo: { label: "Índigo", light: ["#33479e", "#263678"], dark: ["#7d92e8", "#93a5ee"] },
  azul: { label: "Azul", light: ["#1d6fd6", "#1558b0"], dark: ["#4d9fff", "#6cb0ff"] },
  verde: { label: "Verde", light: ["#1f8a5c", "#166b47"], dark: ["#34c98a", "#52d49c"] },
  rosa: { label: "Rosa", light: ["#c22a6c", "#a02058"], dark: ["#ea5f9c", "#f07eaf"] },
  purpura: { label: "Púrpura", light: ["#7a4fc9", "#6440a8"], dark: ["#a78bfa", "#b9a3fb"] },
  ambar: { label: "Ámbar", light: ["#b45309", "#92430a"], dark: ["#d98a2b", "#e39d47"] },
};

export const ACCENT_NAMES = Object.keys(ACCENTS) as AccentName[];

export function getTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  const v = localStorage.getItem(THEME_KEY);
  return v === "light" || v === "dark" ? v : "system";
}

export function getAccent(): AccentName {
  if (typeof window === "undefined") return "indigo";
  const v = localStorage.getItem(ACCENT_KEY);
  return v && v in ACCENTS ? (v as AccentName) : "indigo";
}

/** Tema efectivo (claro u oscuro) una vez resuelto "system". */
export function resolveTheme(mode: ThemeMode = getTheme()): "light" | "dark" {
  if (mode !== "system") return mode;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

/** Aplica los atributos en <html> y avisa a los consumidores montados. */
export function applyAppearance() {
  const root = document.documentElement;
  const resolved = resolveTheme();
  if (resolved === "dark") root.setAttribute("data-theme", "dark");
  else root.removeAttribute("data-theme");
  const accent = getAccent();
  if (accent !== "indigo") root.setAttribute("data-accent", accent);
  else root.removeAttribute("data-accent");
  window.dispatchEvent(
    new CustomEvent(THEME_EVENT, { detail: { resolved, accent } }),
  );
}

export function setTheme(mode: ThemeMode) {
  if (mode === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, mode);
  applyAppearance();
}

export function setAccent(accent: AccentName) {
  if (accent === "indigo") localStorage.removeItem(ACCENT_KEY);
  else localStorage.setItem(ACCENT_KEY, accent);
  applyAppearance();
}

export interface Appearance {
  /** preferencia guardada (puede ser "system") */
  mode: ThemeMode;
  /** tema efectivo tras resolver "system" */
  resolved: "light" | "dark";
  accent: AccentName;
}

/** Estado de apariencia reactivo: se actualiza con setTheme/setAccent y con
 * cambios del esquema del SO cuando el modo es "system". */
export function useAppearance(): Appearance {
  const [state, setState] = useState<Appearance>(() => ({
    mode: getTheme(),
    resolved: typeof window === "undefined" ? "light" : resolveTheme(),
    accent: getAccent(),
  }));

  useEffect(() => {
    const refresh = () =>
      setState({ mode: getTheme(), resolved: resolveTheme(), accent: getAccent() });
    refresh();
    window.addEventListener(THEME_EVENT, refresh);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    // en modo "system" el SO puede cambiar el tema sin pasar por setTheme
    const onSystem = () => {
      if (getTheme() === "system") applyAppearance();
    };
    mq.addEventListener("change", onSystem);
    return () => {
      window.removeEventListener(THEME_EVENT, refresh);
      mq.removeEventListener("change", onSystem);
    };
  }, []);

  return state;
}

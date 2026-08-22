"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Media query reactiva y segura en SSR (devuelve false en el servidor). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** true por debajo del breakpoint `sm` de Tailwind (640px). */
export function useIsMobile(): boolean {
  return useMediaQuery("(max-width: 639px)");
}

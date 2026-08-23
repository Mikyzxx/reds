"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useAppearance } from "@/lib/theme";

/** QR generado en el navegador: la dirección nunca sale hacia un servicio de
 * terceros y la sección funciona sin conexión. */
export default function QrCode({
  value,
  size = 148,
}: {
  value: string;
  size?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const { resolved, accent } = useAppearance();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    // colores del tema activo: módulos --color-fg sobre --color-panel2
    const styles = getComputedStyle(document.documentElement);
    QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 1,
      color: {
        dark: styles.getPropertyValue("--color-fg").trim() || "#1c2433",
        light: styles.getPropertyValue("--color-panel2").trim() || "#ffffff",
      },
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
    // resolved/accent solo fuerzan el redibujado cuando cambia la apariencia
  }, [value, size, resolved, accent]);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center border border-line2 font-mono text-[10px] tracking-[2px] text-fg3"
      >
        SIN QR
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="h-auto max-w-full border border-line2"
    />
  );
}

// Sonidos de la app (estilo Discord): entrar/salir de la sala y mensaje
// nuevo. Los .opus viven en public/sounds/ y se reproducen por el
// dispositivo de salida preferido (Ajustes) vía setSinkId.

import { applySink } from "./avSettings";

const SOUNDS = {
  entrada: "/sounds/entrada.opus",
  salida: "/sounds/salida.opus",
  mensaje: "/sounds/mensaje.opus",
} as const;

export type SoundName = keyof typeof SOUNDS;

export function playSound(name: SoundName, volume = 0.6) {
  if (typeof Audio === "undefined") return;
  const audio = new Audio(SOUNDS[name]);
  audio.volume = volume;
  applySink(audio);
  void audio.play().catch(() => {
    /* autoplay bloqueado (aún sin interacción del usuario): silencio */
  });
}

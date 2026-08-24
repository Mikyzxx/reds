// Exporta el frontend en modo estático y lo copia a desktop/out, que es lo que
// sirve el protocolo app:// dentro de Electron.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, "..");
const frontend = join(desktop, "..", "frontend");

// .env local (no versionado) con NEXA_API_URL / NEXA_WEB_URL
const envFile = join(desktop, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// Opcional: sin NEXA_API_URL el backend no va embebido y la app lo pide en el
// login ("Servidor de tu equipo"). Definirla lo deja fijo como valor por defecto.
const apiUrl = process.env.NEXA_API_URL ?? "";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
execFileSync(npm, ["run", "build"], {
  cwd: frontend,
  stdio: "inherit",
  // En Windows los .cmd solo pueden ejecutarse vía shell (Node >= 20.12)
  shell: process.platform === "win32",
  env: {
    ...process.env,
    DESKTOP: "1",
    NEXT_PUBLIC_API_URL: apiUrl.replace(/\/$/, ""),
    NEXT_PUBLIC_WEB_URL: (process.env.NEXA_WEB_URL ?? "").replace(/\/$/, ""),
  },
});

const out = join(desktop, "out");
rmSync(out, { recursive: true, force: true });
cpSync(join(frontend, "out"), out, { recursive: true });
console.log(
  `\nExport copiado a ${out} (backend: ${apiUrl || "se pedirá en el login"})`,
);

import type { NextConfig } from "next";

// El backend se proxea a través del frontend (/api y /ws → puerto 8000) para
// que un solo túnel (p. ej. `ngrok http 3000`) sirva la app completa.
const BACKEND = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  experimental: {
    // El proxy buffea el body en memoria; el default (10MB) rompería las
    // subidas de adjuntos del chat (límite propio: 1GB).
    proxyClientMaxBodySize: "1gb",
  },
  allowedDevOrigins: [
    "*.ngrok-free.app",
    "*.ngrok-free.dev",
    "*.ngrok.app",
    "*.ngrok.dev",
    "*.ngrok.io",
    "192.168.1.58"
  ],
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND}/api/:path*` },
      { source: "/ws/:path*", destination: `${BACKEND}/ws/:path*` },
    ];
  },
};

export default nextConfig;  

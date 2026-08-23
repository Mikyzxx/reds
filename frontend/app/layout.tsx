import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex",
});

const plexmono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plexmono",
});

export const metadata: Metadata = {
  title: "NEXA · Planner",
  description: "Planner · Llamadas · IDE — para equipos pequeños",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body
        className={`${plex.variable} ${plexmono.variable} bg-bg font-sans text-fg antialiased`}
      >
        {children}
      </body>
    </html>
  );
}

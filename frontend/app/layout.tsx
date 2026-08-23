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
  // Aplica tema y acento guardados antes del primer paint (evita el flash);
  // debe coincidir con la lógica de lib/theme.ts.
  const themeInit = `(function(){try{var t=localStorage.getItem("nexa_theme");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;if(d)r.setAttribute("data-theme","dark");var a=localStorage.getItem("nexa_accent");if(a&&a!=="indigo")r.setAttribute("data-accent",a);}catch(e){}})()`;

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body
        className={`${plex.variable} ${plexmono.variable} bg-bg font-sans text-fg antialiased`}
      >
        {children}
      </body>
    </html>
  );
}

"use client";

import { Suspense } from "react";
import {
  CalendarDays,
  Code2,
  HandCoins,
  Phone,
  Power,
  Settings,
  SquareKanban,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import ActiveCallBar from "@/components/ActiveCallBar";
import { CallProvider } from "@/contexts/CallContext";
import { logout, useSession } from "@/lib/auth";
import { assetUrl } from "@/lib/api";

const NAV_ITEMS = [
  { label: "Planner", href: "/app/planner", Icon: SquareKanban },
  { label: "Calendario", href: "/app/calendar", Icon: CalendarDays },
  { label: "Llamadas", href: "/app/calls", Icon: Phone },
  { label: "IDE", href: "/app/ide", Icon: Code2 },
  { label: "Donaciones", href: "/app/donaciones", Icon: HandCoins },
  { label: "Ajustes", href: "/app/settings", Icon: Settings },
];

export default function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading } = useSession();

  if (loading || !user) {
    return (
      <div className="flex h-dvh w-full items-center justify-center">
        <span className="animate-nexapulse text-[13px] font-medium text-fg2">
          Cargando NEXA…
        </span>
      </div>
    );
  }

  return (
    <CallProvider>
      <div className="flex h-dvh w-full overflow-hidden">
        {/* En móvil la navegación vive en la bottom-nav; el sidebar es solo desktop. */}
        <nav className="hidden w-[216px] flex-none flex-col border-r border-line bg-panel py-5 sm:flex">
          <div className="flex items-baseline gap-2 px-5 pb-6">
            <span className="text-[19px] font-bold tracking-wide">NEXA</span>
            <span className="text-[11px] text-fg3">Espacio de equipo</span>
          </div>

          <div className="flex flex-col gap-0.5 px-3">
            {NAV_ITEMS.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-[9px] text-[13px] ${
                    active
                      ? "bg-cyan/10 font-semibold text-cyan"
                      : "font-medium text-fg2 hover:bg-bg hover:text-fg"
                  }`}
                >
                  <item.Icon
                    size={16}
                    strokeWidth={1.5}
                    className="flex-none"
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="mt-auto flex items-center gap-2.5 border-t border-line px-5 pt-4">
            <Link
              href="/app/profile"
              title="Ver perfil"
              className="flex min-w-0 flex-1 items-center gap-2.5"
            >
              {user.avatar_url ? (
                <img
                  src={assetUrl(user.avatar_url)}
                  alt={user.display_name}
                  className="h-8 w-8 flex-none rounded-full border border-line2 object-cover"
                />
              ) : (
                <div className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-cyan/10 text-[11px] font-semibold text-cyan">
                  {user.initials}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">
                  {user.display_name}
                </div>
                <div className="text-[11px] text-green">En línea</div>
              </div>
            </Link>
            <button
              title="Cerrar sesión"
              onClick={() => {
                logout();
                router.replace("/login");
              }}
              className="ml-auto cursor-pointer text-fg3 hover:text-red"
            >
              <Power size={14} strokeWidth={2} />
            </button>
          </div>
        </nav>

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom))] sm:pb-0">
          {children}
        </main>

        {/* Bottom-nav móvil: 6 secciones + avatar → perfil */}
        <nav className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] items-stretch border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] sm:hidden">
          {NAV_ITEMS.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={`flex flex-1 flex-col items-center justify-center gap-1 border-t-2 ${
                  active
                    ? "border-cyan bg-cyan/5 text-cyan"
                    : "border-transparent text-fg2"
                }`}
              >
                <item.Icon size={20} strokeWidth={1.5} />
              </Link>
            );
          })}
          <Link
            href="/app/profile"
            title="Ver perfil"
            className={`flex flex-1 flex-col items-center justify-center border-t-2 ${
              pathname.startsWith("/app/profile")
                ? "border-cyan bg-cyan/10"
                : "border-transparent"
            }`}
          >
            {user.avatar_url ? (
              <img
                src={assetUrl(user.avatar_url)}
                alt={user.display_name}
                className="h-6 w-6 rounded-full border border-line2 object-cover"
              />
            ) : (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan/10 text-[9px] font-semibold text-cyan">
                {user.initials}
              </span>
            )}
          </Link>
        </nav>

        {/* ActiveCallBar lee ?g= con useSearchParams: necesita un límite de
            Suspense para que el export estático pueda prerenderizar. */}
        <Suspense fallback={null}>
          <ActiveCallBar />
        </Suspense>
      </div>
    </CallProvider>
  );
}

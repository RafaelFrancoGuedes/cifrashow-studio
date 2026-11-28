import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Library, Search, ListMusic, Guitar, UserRound } from "lucide-react";
import { useStore } from "@/lib/store";
import { useAccount } from "@/components/AccountSync";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/", label: "Biblioteca", icon: Library },
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/setlists", label: "Setlists", icon: ListMusic },
  { to: "/praticar", label: "Praticar", icon: Guitar },
  { to: "/conta", label: "Conta", icon: UserRound },
] as const;

export function ThemeSync() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle("dark", theme !== "claro");
    el.classList.toggle("palco", theme === "palco");
  }, [theme]);
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status } = useAccount();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const active = (to: string) => (to === "/" ? path === "/" : path.startsWith(to));
  return (
    <div className="min-h-screen md:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r bg-sidebar p-4 md:flex">
        <div className="mb-8 px-2 font-display text-2xl font-extrabold">Cifra<span className="text-primary">Show</span></div>
        <nav className="flex flex-col gap-1">
          {TABS.map((t) => (
            <Link key={t.to} to={t.to} className={cn("flex h-11 items-center gap-3 rounded-lg px-3 font-semibold transition-colors", active(t.to) ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>
              <t.icon className="size-5" /> {t.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="mx-auto max-w-4xl px-4 pt-5 pb-28 md:px-8 md:pb-10"><p className="mb-4 text-xs text-muted-foreground" role="status">{status}</p>{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold", active(t.to) ? "text-primary" : "text-muted-foreground")}>
            <t.icon className="size-5" /> {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-center justify-between gap-3">
      <h1 className="text-3xl font-extrabold">{children}</h1>
      {action}
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Globe,
  LogOut,
  Settings,
  Shield,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

interface AppShellProps {
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Subjects", icon: BookOpen },
  { href: "/library", label: "Library", icon: Globe },
  { href: "/progress", label: "Progress", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({
  title,
  subtitle,
  backHref,
  backLabel = "Back",
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut, isAdmin } = useAuth();

  async function handleLogout() {
    await signOut();
    router.replace("/");
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col pb-24">
      <header className="sticky top-0 z-20 border-b border-border bg-bg/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {backHref ? (
              <Link
                href={backHref}
                aria-label={backLabel}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text hover:border-accent/60"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
            ) : (
              <Link
                href="/"
                aria-label="PadhaDo home"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg"
              >
                <BookOpen className="h-5 w-5" />
              </Link>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight">{title}</h1>
              {subtitle && (
                <p className="truncate text-xs text-text-muted">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isAdmin && (
              <Link
                href="/admin"
                aria-label="Moderation queue"
                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-semibold text-accent hover:border-accent/60"
              >
                <Shield className="h-4 w-4" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}
            <ThemeToggle />
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Log out"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold text-text hover:border-accent/60"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 py-4">{children}</main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="App navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-bg/95 px-2 py-1.5 backdrop-blur"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-4 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href === "/dashboard" && pathname.startsWith("/subjects/")) ||
              (item.href === "/library" && pathname.startsWith("/library/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[11px] font-semibold transition-colors ${
                  active
                    ? "bg-accent/15 text-accent"
                    : "text-text-muted hover:text-text"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

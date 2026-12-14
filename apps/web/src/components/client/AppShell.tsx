"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, ChevronsLeft, ChevronsRight, ClipboardCheck, FolderKanban, LayoutDashboard, LogOut, Menu, ScrollText, Search, Server, Settings, X } from "lucide-react";
import { cx, Kbd } from "../ui";
import { apiFetch } from "./api";

export interface ShellUser {
  name: string;
  email: string;
  orgName: string;
  orgRole: string;
}
export interface SearchItem {
  label: string;
  hint: string;
  href: string;
}

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/reviews", label: "Review inbox", icon: ClipboardCheck },
  { href: "/audit", label: "Audit history", icon: ScrollText },
  { href: "/system", label: "Workers & storage", icon: Server, superOnly: true },
  { href: "/settings", label: "Settings", icon: Settings },
];

function Logo({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2 px-1 text-white" aria-label="SB VisualGuard home">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-sm font-black tracking-tight">SB</span>
      {!collapsed && (
        <span className="leading-tight">
          <span className="block text-[15px] font-bold">VisualGuard</span>
          <span className="block text-[10px] font-medium uppercase tracking-wider text-white/50">Visual regression</span>
        </span>
      )}
    </Link>
  );
}

export function AppShell({ user, search, children }: { user: ShellUser; search: SearchItem[]; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("sbvg.sidebar") === "1");
    } catch {}
  }, []);
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((x) => !x);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("sbvg.sidebar", c ? "0" : "1");
      } catch {}
      return !c;
    });
  };
  const nav = NAV.filter((n) => !n.superOnly || user.orgRole === "SUPER_ADMIN");
  const isActive = (href: string, exact?: boolean) => (exact ? pathname === href : pathname === href || pathname.startsWith(href + "/"));

  const navList = (compact: boolean) => (
    <nav aria-label="Main" className="mt-6 flex flex-1 flex-col gap-1">
      {nav.map((n) => {
        const active = isActive(n.href, n.exact) || (n.href === "/projects" && (pathname.startsWith("/runs") || pathname.startsWith("/comparisons")));
        return (
          <Link
            key={n.href}
            href={n.href}
            title={compact ? n.label : undefined}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-white/10 text-white" : "text-white/65 hover:bg-white/5 hover:text-white",
              compact && "justify-center px-0",
            )}
          >
            <n.icon className={cx("h-[18px] w-[18px] shrink-0", active && "text-brand")} aria-hidden />
            {!compact && n.label}
          </Link>
        );
      })}
    </nav>
  );

  const userBlock = (compact: boolean) => (
    <div className={cx("border-t border-white/10 pt-3", compact && "flex flex-col items-center")}>
      {!compact && (
        <div className="mb-2 px-1">
          <div className="truncate text-sm font-semibold text-white">{user.name}</div>
          <div className="truncate text-xs text-white/50">{user.orgName}</div>
        </div>
      )}
      <button
        onClick={async () => {
          await apiFetch("/api/auth/logout", { method: "POST", body: {} }).catch(() => undefined);
          router.push("/login");
          router.refresh();
        }}
        className={cx("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-white/65 hover:bg-white/5 hover:text-white", compact && "justify-center px-0")}
        title="Sign out"
      >
        <LogOut className="h-4 w-4" aria-hidden />
        {!compact && "Sign out"}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Desktop sidebar */}
      <aside className={cx("sticky top-0 hidden h-screen shrink-0 flex-col bg-navy px-3 py-4 lg:flex", collapsed ? "w-[72px]" : "w-64")}>
        <div className={cx("flex items-center", collapsed ? "justify-center" : "justify-between")}>
          <Logo collapsed={collapsed} />
        </div>
        {navList(collapsed)}
        <button onClick={toggle} className="mb-3 flex items-center justify-center gap-2 rounded-lg py-2 text-xs text-white/50 hover:bg-white/5 hover:text-white" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
        </button>
        {userBlock(collapsed)}
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-navy px-3 py-4" aria-label="Navigation drawer">
            <div className="flex items-center justify-between">
              <Logo />
              <button onClick={() => setDrawer(false)} className="rounded-lg p-2 text-white/70 hover:bg-white/10" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {navList(false)}
            {userBlock(false)}
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-6">
          <button onClick={() => setDrawer(true)} className="rounded-lg p-2 text-ink-2 hover:bg-gray-100 lg:hidden" aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <button onClick={() => setCmdOpen(true)} className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border border-line bg-gray-50 px-3 text-left text-sm text-muted hover:bg-white" aria-label="Search projects and pages">
            <Search className="h-4 w-4" aria-hidden />
            <span className="flex-1 truncate">Search projects, pages, runs…</span>
            <span className="hidden sm:inline">
              <Kbd>Ctrl K</Kbd>
            </span>
          </button>
          <div className="ml-auto hidden items-center gap-2 text-xs text-muted sm:flex">
            <Activity className="h-3.5 w-3.5" aria-hidden />
            <span className="max-w-[16rem] truncate">{user.email}</span>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
      {cmdOpen && <CommandPalette items={search} onClose={() => setCmdOpen(false)} />}
    </div>
  );
}

function CommandPalette({ items, onClose }: { items: SearchItem[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? items.filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(t)) : items).slice(0, 12);
  }, [q, items]);
  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[12vh]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Command search" className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="h-4 w-4 text-muted" aria-hidden />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") setIdx((i) => Math.min(results.length - 1, i + 1));
              if (e.key === "ArrowUp") setIdx((i) => Math.max(0, i - 1));
              if (e.key === "Enter" && results[idx]) go(results[idx]!.href);
            }}
            placeholder="Type a project, route or page…"
            className="h-12 flex-1 bg-transparent text-sm outline-none"
            aria-label="Search"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto py-2" role="listbox">
          {results.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">No matches</li>}
          {results.map((r, i) => (
            <li key={r.href + r.label} role="option" aria-selected={i === idx}>
              <button onClick={() => go(r.href)} onMouseEnter={() => setIdx(i)} className={cx("flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm", i === idx && "bg-gray-100")}>
                <span className="truncate font-medium">{r.label}</span>
                <span className="shrink-0 truncate text-xs text-muted">{r.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

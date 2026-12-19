"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CornerDownLeft,
  Inbox,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Plus,
  Search,
  Send,
  Plug,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  Webhook,
  X,
} from "lucide-react";
import { Brand } from "./brand";
import { cn } from "./ui";
import { APP_NAME } from "@/lib/brand";
import type { PublicSettings, UserRecord } from "@/lib/types";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  description: string;
  badge?: boolean;
  keywords?: string;
  /** Only highlight on an exact path match (used for parents that have children). */
  exact?: boolean;
};

type NavSection = { label: string; items: NavItem[] };

const OVERVIEW_ITEM: NavItem = {
  href: "/",
  label: "Overview",
  icon: LayoutDashboard,
  description: "All-channel pulse and recent leads",
  keywords: "home dashboard stats leads channels",
};

const NAV_SECTIONS: NavSection[] = [
  {
    label: "Leads",
    items: [
      { href: "/inbox", label: "Global Inbox", icon: Inbox, description: "Every lead and conversation in one pool", badge: true, keywords: "chat messages replies leads marketplace email" },
      { href: "/lead-sources", label: "Lead Sources", icon: Webhook, description: "Website form webhooks and lead capture", keywords: "forms webhooks custom sources capture website" },
      { href: "/audience", label: "Audience", icon: Users, description: "Contacts, imports, opt-outs and email audience", keywords: "contacts audience opt outs email suppression imports" },
    ],
  },
  {
    label: "Marketing",
    items: [
      { href: "/campaigns", label: "WhatsApp Campaigns", icon: Send, description: "Bulk WhatsApp sends and delivery", keywords: "whatsapp broadcast bulk sending campaigns" },
      { href: "/templates", label: "WhatsApp Templates", icon: LayoutTemplate, description: "Approved WhatsApp message library", keywords: "whatsapp messages content templates meta" },
      { href: "/email", label: "Email Marketing", icon: Mail, description: "Email campaigns, audience and deliverability", keywords: "email mail newsletter campaigns deliverability dkim spf" },
      { href: "/ads", label: "Meta Ads", icon: Megaphone, description: "Meta lead ads, CTWA and landing tracking", keywords: "ads meta facebook instagram campaigns ctwa lead forms tracking" },
      { href: "/schedules", label: "Schedules", icon: CalendarClock, description: "Scheduled WhatsApp, email and Meta Ads activities", keywords: "schedule calendar recurring automation queue" },
    ],
  },
  {
    label: "Configuration",
    items: [
      { href: "/settings/integrations", label: "Integrations", icon: Plug, description: "WhatsApp, Meta Ads, Email and Marketplaces", keywords: "integrations connections whatsapp meta email marketplaces credentials" },
      { href: "/settings/api", label: "API & Webhooks", icon: Webhook, description: "API keys, outbound webhooks and deliveries", keywords: "api keys webhooks developers tokens endpoints" },
      { href: "/api-docs", label: "API Docs", icon: Webhook, description: "Complete API reference and OpenAPI spec", keywords: "api documentation openapi reference endpoints developers" },
      { href: "/settings", label: "Settings", icon: Settings, description: "Workspace defaults and admin", keywords: "configuration defaults workspace admin", exact: true },
    ],
  },
];

const COMMANDS: Array<NavItem & { group: string }> = [
  { ...OVERVIEW_ITEM, group: "Go to" },
  ...NAV_SECTIONS.flatMap((section) =>
    section.items.map((item) => ({ ...item, group: "Go to" }))
  ),
  { href: "/lead-sources?new=1", label: "Create a lead source", icon: Webhook, description: "Add a website form webhook", group: "Create", keywords: "new form webhook source capture" },
  { href: "/campaigns/new", label: "Create a WhatsApp campaign", icon: Send, description: "Pick a template and launch a send", group: "Create", keywords: "new campaign launch whatsapp" },
  { href: "/templates/new", label: "Create a WhatsApp template", icon: LayoutTemplate, description: "Build a message for Meta review", group: "Create", keywords: "new template build whatsapp" },
  { href: "/email", label: "Create an email campaign", icon: Mail, description: "Write and send an email campaign", group: "Create", keywords: "new email campaign" },
];

const PAGE_META: Array<{ prefix: string; label: string; section: string }> = [
  { prefix: "/inbox", label: "Global Inbox", section: "Leads" },
  { prefix: "/lead-sources", label: "Lead Sources", section: "Leads" },
  { prefix: "/audience", label: "Audience", section: "Leads" },
  { prefix: "/templates/new", label: "New WhatsApp template", section: "WhatsApp" },
  { prefix: "/templates", label: "WhatsApp Templates", section: "WhatsApp" },
  { prefix: "/campaigns/new", label: "New WhatsApp campaign", section: "WhatsApp" },
  { prefix: "/campaigns", label: "WhatsApp Campaigns", section: "WhatsApp" },
  { prefix: "/email", label: "Email Marketing", section: "Email" },
  { prefix: "/ads", label: "Meta Ads", section: "Meta Ads" },
  { prefix: "/schedules", label: "Schedules", section: "Marketing" },
  { prefix: "/settings/integrations/whatsapp", label: "WhatsApp Cloud API", section: "Configuration" },
  { prefix: "/settings/integrations/meta-ads", label: "Meta Ads connection", section: "Configuration" },
  { prefix: "/settings/integrations/email", label: "Email sending", section: "Configuration" },
  { prefix: "/settings/integrations/marketplaces", label: "Marketplaces", section: "Configuration" },
  { prefix: "/settings/integrations", label: "Integrations", section: "Configuration" },
  { prefix: "/settings/api", label: "API & Webhooks", section: "Configuration" },
  { prefix: "/api-docs", label: "API Documentation", section: "Developers" },
  { prefix: "/settings", label: "Settings", section: "Configuration" },
];

function isActive(pathname: string, href: string, exact = false): boolean {
  if (href === "/") return pathname === "/";
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(href + "/");
}

function pageMeta(pathname: string): { label: string; section: string } {
  return PAGE_META.find((item) => isActive(pathname, item.prefix)) || { label: "Overview", section: "Workspace" };
}

function SidebarContent({
  user,
  live,
  pathname,
  unreadCount,
  onNavigate,
  onCommand,
}: {
  user: UserRecord;
  live: boolean;
  pathname: string;
  unreadCount: number;
  onNavigate?: () => void;
  onCommand: () => void;
}) {
  function NavLink({ item }: { item: NavItem }) {
    const active = isActive(pathname, item.href, item.exact);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        className={cn("nav-link group", active && "nav-link-active")}
        aria-current={active ? "page" : undefined}
      >
        <span className={cn("nav-icon", active && "nav-icon-active")}>
          <item.icon size={16} strokeWidth={active ? 2.1 : 1.8} />
        </span>
        <span className="flex-1">{item.label}</span>
        {item.badge && unreadCount > 0 ? (
          <span className={cn("nav-badge", active && "nav-badge-active")}>{unreadCount > 99 ? "99+" : unreadCount}</span>
        ) : null}
        {active ? <span className="nav-active-bar" /> : null}
      </Link>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-7 pt-6">
        <Brand light />
      </div>

      <div className="px-3">
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.035] px-3 py-2.5">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-[#d9ff57] text-[11px] font-bold text-[#141412]">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] font-semibold text-slate-200">{user.name}&apos;s workspace</p>
            <p className="text-[9px] uppercase tracking-[0.12em] text-slate-500">{user.role === "admin" ? "Admin" : "Member"}</p>
          </div>
          <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-emerald-400" : "bg-[#d9ff57]")} />
        </div>

        <button type="button" onClick={onCommand} className="sidebar-search">
          <Search size={14} />
          <span className="flex-1 text-left">Search or jump to...</span>
          <kbd>⌘K</kbd>
        </button>

        <button type="button" onClick={onCommand} className="sidebar-cta w-full text-left">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#141412] text-[#d9ff57]"><Plus size={15} /></span>
          <span className="flex-1">
            <span className="block text-[11.5px] font-semibold">Quick create</span>
            <span className="block text-[9.5px] text-[#596b13]">Campaign, email or source</span>
          </span>
          <ArrowRight size={14} />
        </button>

        <p className="nav-section-label">Workspace</p>
        <nav className="space-y-0.5" aria-label="Workspace">
          <NavLink item={OVERVIEW_ITEM} />
        </nav>

        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            <p className="nav-section-label mt-5">{section.label}</p>
            <nav className="space-y-0.5" aria-label={section.label}>
              {section.items.map((item) => <NavLink key={item.href} item={item} />)}
            </nav>
          </div>
        ))}
      </div>

      <div className="mt-auto space-y-3 px-3 pb-4">
        <div className="rounded-[15px] border border-white/[0.08] bg-white/[0.035] p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              {live ? "Integrations ready" : "Integrations pending"}
            </span>
            <span className={cn("live-dot", !live && "live-dot-test")} />
          </div>
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-400">
            {live
              ? "WhatsApp Cloud API connected. Manage Meta Ads, email and marketplaces in Integrations."
              : "Connect WhatsApp, Meta Ads, email or marketplace credentials to start capturing and sending."}
          </p>
          <Link
            href="/settings/integrations"
            onClick={onNavigate}
            className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--brand)] hover:text-[#e7ff91]"
          >
            Open Integrations <ArrowUpRight size={11} />
          </Link>
        </div>

        <div className="flex items-center gap-2.5 rounded-xl px-2 py-2">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#2a2a24] text-[11px] font-semibold text-white ring-1 ring-white/10">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-slate-200">{user.name}</p>
            <p className="truncate text-[10px] text-slate-500">{user.email}</p>
          </div>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              window.location.href = "/login";
            }}
            className="grid h-7 w-7 place-items-center rounded-md text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

function CommandPalette({
  open,
  onClose,
  pathname,
}: {
  open: boolean;
  onClose: () => void;
  pathname: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return COMMANDS;
    return COMMANDS.filter((item) =>
      (item.label + " " + item.description + " " + (item.keywords || "")).toLowerCase().includes(term)
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  function go(href: string) {
    onClose();
    router.push(href);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((value) => Math.min(results.length - 1, value + 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((value) => Math.max(0, value - 1));
      return;
    }
    if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      go(results[active].href);
    }
  }

  let lastGroup = "";

  return (
    <div className="command-overlay" role="presentation" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command menu"
        className="command-panel"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-4">
          <Search size={17} className="shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, campaigns or actions..."
            className="h-[54px] flex-1 bg-transparent text-[13.5px] text-[var(--ink)] outline-none placeholder:text-slate-400"
            aria-label="Search commands"
          />
          <kbd className="command-key">esc</kbd>
        </div>
        <div className="max-h-[min(62vh,440px)] overflow-y-auto p-2 scroll-thin">
          {results.length === 0 ? (
            <div className="px-3 py-10 text-center text-[12px] text-slate-400">
              No matches. Try &quot;campaign&quot;, &quot;template&quot; or &quot;settings&quot;.
            </div>
          ) : (
            results.map((item, index) => {
              const header = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              const selected = index === active;
              const current = isActive(pathname, item.href, item.exact) && item.href !== "/campaigns/new" && item.href !== "/templates/new";
              return (
                <div key={item.href + item.label}>
                  {header ? <p className="px-3 pb-1 pt-3 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-400">{header}</p> : null}
                  <button
                    type="button"
                    onMouseEnter={() => setActive(index)}
                    onClick={() => go(item.href)}
                    className={cn("command-item", selected && "command-item-active")}
                  >
                    <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", selected ? "bg-[#141412] text-[var(--brand)]" : "bg-slate-100 text-slate-500")}>
                      <item.icon size={15} />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-[12.5px] font-semibold text-[var(--ink)]">{item.label}</span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-slate-400">{item.description}</span>
                    </span>
                    {current ? <span className="rounded-md bg-[var(--brand-soft)] px-1.5 py-0.5 text-[9px] font-semibold text-[#596b13]">Current</span> : null}
                    <CornerDownLeft size={13} className={cn("shrink-0", selected ? "text-slate-500" : "text-slate-300")} />
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-[var(--line)] px-4 py-2.5 text-[9.5px] text-slate-400">
          <span className="flex items-center gap-1"><kbd className="command-key">↑</kbd><kbd className="command-key">↓</kbd> navigate</span>
          <span className="flex items-center gap-1"><kbd className="command-key">↵</kbd> open</span>
          <span className="ml-auto">ap_flow command</span>
        </div>
      </div>
    </div>
  );
}

export function AppShell({
  user,
  settings,
  unreadCount = 0,
  children,
}: {
  user: UserRecord;
  settings: PublicSettings;
  unreadCount?: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [unread, setUnread] = useState(unreadCount);
  const [navigating, setNavigating] = useState(false);
  const firstLoad = useRef(true);
  const live = Boolean(settings.meta.wabaId && settings.meta.hasToken);
  const meta = pageMeta(pathname);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch("/api/inbox/counts");
        if (!response.ok) return;
        const data = (await response.json()) as { unread?: number };
        if (active && typeof data.unread === "number") setUnread(data.unread);
      } catch {
        // Keep the current badge until the next poll.
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 30000);
    window.addEventListener("inbox:changed", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("inbox:changed", refresh);
    };
  }, []);

  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }
    const timer = window.setTimeout(() => setNavigating(false), 320);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((value) => !value);
      }
      if (event.key === "Escape") setCommandOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function captureNavigation(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const anchor = target.closest("a");
    if (!anchor) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href") || "";
    if (!href || href.startsWith("#") || href.startsWith("http") || href.startsWith("mailto:")) return;
    if (href !== pathname) setNavigating(true);
  }

  return (
    <div className="min-h-screen" onClickCapture={captureNavigation}>
      <div className={cn("nav-progress", navigating && "nav-progress-active")} aria-hidden="true" />

      <aside className="sidebar-grid fixed inset-y-0 left-0 z-30 hidden w-[262px] flex-col border-r border-white/[0.06] bg-[#121210] lg:flex">
        <SidebarContent
          user={user}
          live={live}
          pathname={pathname}
          unreadCount={unread}
          onCommand={() => setCommandOpen(true)}
        />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="sidebar-grid absolute inset-y-0 left-0 w-[286px] bg-[#121210] shadow-2xl">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 z-10 grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white/10"
            >
              <X size={17} />
            </button>
            <SidebarContent
              user={user}
              live={live}
              pathname={pathname}
              unreadCount={unread}
              onNavigate={() => setMobileOpen(false)}
              onCommand={() => {
                setMobileOpen(false);
                setCommandOpen(true);
              }}
            />
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[262px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-[var(--line)] bg-[var(--canvas)]/88 px-4 backdrop-blur-xl lg:hidden">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--line)] bg-white text-slate-600"
          >
            <Menu size={17} />
          </button>
          <Brand compact />
          <button
            type="button"
            aria-label="Open command menu"
            onClick={() => setCommandOpen(true)}
            className="ml-auto grid h-9 w-9 place-items-center rounded-lg border border-[var(--line)] bg-white text-slate-500"
          >
            <Search size={16} />
          </button>
          <span
            className={cn(
              "rounded-full px-2 py-1 text-[9px] font-semibold uppercase tracking-wide",
              live ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
            )}
          >
            {live ? "Live" : "Setup"}
          </span>
        </header>

        <header className="topbar hidden h-[62px] items-center gap-4 border-b border-[var(--line)] px-8 lg:flex">
          <div className="flex items-center gap-2 text-[11px]">
            <span className="font-medium text-slate-400">{meta.section}</span>
            <span className="text-slate-300">/</span>
            <span className="font-semibold text-slate-700">{meta.label}</span>
          </div>
          <button type="button" onClick={() => setCommandOpen(true)} className="topbar-search">
            <Search size={14} />
            <span className="flex-1 text-left">Search or jump to...</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className={cn("status-pill", live ? "status-pill-live" : "status-pill-test")}>
            <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-emerald-500" : "bg-amber-500")} />
            {live ? "Live connection" : "Connection needed"}
          </div>
          <Link href="/templates/new" className="topbar-action" title="New template">
            <Sparkles size={14} />
            <span>New template</span>
          </Link>
        </header>

        <main className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-7 sm:py-8 lg:px-9">
          <div key={pathname} className="page-enter">{children}</div>
        </main>

        <footer className="mx-auto flex w-full max-w-[1320px] flex-col gap-1 px-4 pb-7 text-[10px] text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-7 lg:px-9">
          <p className="flex items-center gap-1.5">
            <ShieldCheck size={12} /> Official WhatsApp Cloud API · Meta Graph {settings.meta.graphVersion}
          </p>
          <p>{APP_NAME} · Built for compliant bulk messaging</p>
        </footer>
      </div>

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} pathname={pathname} />
    </div>
  );
}


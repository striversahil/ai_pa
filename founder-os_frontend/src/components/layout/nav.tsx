import type { LucideIcon } from "lucide-react";
import { Sparkles, MessageCircle, Workflow, GitBranch, ShieldCheck, MessagesSquare, Mail, Settings, ListChecks, LayoutGrid, CalendarDays, Bell, Plug } from "lucide-react";

export type ViewType =
  | "session"
  | "workspace"
  | "briefing"
  | "delegation"
  | "leave"
  | "whatsapp"
  | "automations"
  | "chat"
  | "admin"
  | "email"
  | "notifications"
  | "integrations"
  | "workflows"
  | "settings";

export interface NavItem {
  view: ViewType;
  label: string;
  icon: LucideIcon;
  /** Show in the mobile bottom tab bar */
  mobile?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  // Dashboard tile grid (/session): the dashboards YOU may open. First, so a
  // login whose current view is denied lands here (page.tsx auto-routes to the
  // first accessible item).
  { view: "session", label: "Workspace", icon: LayoutGrid, mobile: true },
  // Position gallery (root-only): jump into anyone's dashboard + take control.
  { view: "workspace", label: "Positions", icon: LayoutGrid, mobile: false },
  // Automation REGISTRY console (admin only — canView gates it).
  { view: "automations", label: "Automations", icon: Workflow, mobile: true },
  { view: "workflows", label: "Workflow Automation", icon: GitBranch, mobile: false },
  // Operations platform: the coverage console that authors what every domain's
  // business events resolve to (grouped queue → classify once → auto-resolve).
  // Root/admin only (canView gates it; the API refuses others).
  { view: "notifications", label: "Ops Console", icon: Bell, mobile: false },
  // Ingestion hub: every outside service (IndiaMART, TradeIndia,
  // Meta, custom webhooks) in one feed. ROOT ONLY — canView gates it.
  { view: "integrations", label: "Integrations", icon: Plug, mobile: false },
  // Employee delegation board — every approved login, HR or not.
  { view: "delegation", label: "Delegation", icon: ListChecks, mobile: true },
  // Personal leave applications (full day / half day / short) — every approved
  // login; the server scopes the payload to the caller's own roster member.
  // Sidebar-only on purpose: the mobile bottom bar already holds six views.
  { view: "leave", label: "Leave", icon: CalendarDays, mobile: false },
  { view: "chat", label: "Chat", icon: MessagesSquare, mobile: true },
  { view: "briefing", label: "Founder AI", icon: Sparkles, mobile: true },
  { view: "whatsapp", label: "WhatsApp", icon: MessageCircle, mobile: true },
  // Founder email service — root-only (canView hides it from everyone else).
  { view: "email", label: "Email", icon: Mail },
  // Runtime application settings — root-only (provider priority + AI models).
  { view: "settings", label: "Settings", icon: Settings },
  { view: "admin", label: "Admin", icon: ShieldCheck },
];

export const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((i) => i.mobile);

/** Every routable top-level view (derived — add a view in NAV_ITEMS only). */
export const VIEW_TYPES: ViewType[] = NAV_ITEMS.map((i) => i.view);

// Navigation targets: a main view or a workspace (dashboard) slug.
export type NavTarget =
  | { type: "view"; view: ViewType }
  | { type: "dashboard"; slug: string };

export function navTargetPath(t: NavTarget): string {
  // Dashboards live under /session for everyone (workspaces); /automations is
  // the registry console only.
  if (t.type === "dashboard") return `/session/${t.slug}`;
  const paths: Record<ViewType, string> = {
    session: "/session",
    workspace: "/workspace",
    briefing: "/briefing",
    delegation: "/delegation",
    leave: "/leave",
    whatsapp: "/whatsapp",
    automations: "/automations",
    chat: "/chat",
    admin: "/admin",
    email: "/email",
    notifications: "/notifications",
    integrations: "/integrations",
    workflows: "/workflows",
    settings: "/settings",
  };
  return paths[t.view];
}

"use client";

import type { CSSProperties } from "react";

// Chat display prefs — colour is owned by the GLOBAL app theme (useTheme).
// This module keeps only the fixed layout prefs (cozy flat rows, 15px).
// The old per-chat ThemeSettingsPanel + THEMES/ACCENTS/chatStyle were removed
// (2026-11-15): chat surfaces inherit global tokens via CHAT_VARS in ChatRoom.

export interface ChatSettings {
  density: "cozy" | "compact";
  bubbles: boolean;
  clock24h: boolean;
  fontScale: number;
}

/**
 * Chat surfaces follow the global theme tokens so light/dark presets +
 * custom accents apply with zero per-chat settings. Portaled overlays
 * (DM picker, manage channel, emoji/context menus, file viewer) render under
 * <body>, outside ChatRoom's wrapper — each portal root must apply this map
 * itself or its `--chat-*` vars resolve to nothing and the panel goes
 * transparent.
 */
export const CHAT_VARS = {
  "--chat-bg": "var(--bg-card)",
  "--chat-side": "var(--bg-sidebar)",
  "--chat-panel": "var(--bg-card)",
  "--chat-float": "var(--surface-raised)",
  "--chat-input": "var(--bg-input)",
  "--chat-text": "var(--text-primary)",
  "--chat-muted": "var(--text-tertiary)",
  "--chat-border": "var(--border-card)",
  "--chat-hover": "var(--surface-sunken)",
  "--chat-active": "var(--surface-soft)",
  "--chat-bubble": "var(--surface-soft)",
  "--chat-divider": "var(--border-card)",
  "--chat-accent": "var(--color-brand-indigo)",
} as CSSProperties;

export const DEFAULT_SETTINGS: ChatSettings = {
  density: "cozy",
  bubbles: false,
  clock24h: false,
  fontScale: 1,
};

export function fontPx(s: Pick<ChatSettings, "fontScale">): number {
  return Math.round(15 * s.fontScale);
}

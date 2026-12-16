"use client";

// Overlay.tsx — the ONE overlay layer for the whole app.
//
// `position: fixed` alone does not escape a stacking context: any ancestor
// with a CSS animation on opacity/transform (`.animate-fade-in` runs with
// `forwards`) or with transform/blur/isolation becomes one, so a child
// `z-50` overlay paints UNDER sticky chrome (the Sales tab bar is `z-20`).
// Every overlay root therefore portals to <body> and uses OVERLAY_Z, which
// sits above every chrome layer (highest menu layer today: z-[131]).
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The overlay layer. Above all sticky chrome, menus and toasts. */
export const OVERLAY_Z = "z-[200]";

/** Transient menus (context menu, emoji picker) that open ON an overlay. */
export const OVERLAY_TOP_Z = "z-[210]";
/** The panel that follows an OVERLAY_TOP_Z backdrop. */
export const OVERLAY_PANEL_Z = "z-[211]";

/** Portal an overlay root to <body>, out of every ancestor stacking context. */
export function OverlayPortal({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost(document.body); }, []);
  if (!host) return null;
  return createPortal(children, host);
}

export default OverlayPortal;

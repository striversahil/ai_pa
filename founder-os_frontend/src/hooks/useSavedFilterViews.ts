"use client";

// useSavedFilterViews — local saved filter presets for the FilterPopover.
// Per-browser only (no new backend table): a saved view stores the selected
// status + each facet group's selected keys under a surface-specific key.
import { useCallback, useMemo } from "react";
import { useLocalStorage } from "./useLocalStorage";
import type { SavedFilterView } from "@/components/ui/FilterPopover";

export function useSavedFilterViews(storageKey: string) {
  const [views, setViews] = useLocalStorage<SavedFilterView[]>(storageKey, []);
  const safeViews = useMemo(() => (Array.isArray(views) ? views : []), [views]);

  const save = useCallback(
    (label: string, state: { status: string; groups: Record<string, string[]>; meta?: Record<string, unknown> }) => {
      const id = `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const view: SavedFilterView = {
        id,
        label: label.trim().slice(0, 60) || "Saved view",
        status: state.status,
        groups: state.groups,
        ...(state.meta ? { meta: state.meta } : {}),
      };
      setViews([...safeViews.filter((v) => v.label !== view.label), view].slice(-20));
    },
    [safeViews, setViews],
  );

  const remove = useCallback((id: string) => setViews(safeViews.filter((v) => v.id !== id)), [safeViews, setViews]);

  return { views: safeViews, save, remove };
}

"use client";

// DataTable — the shared dense table every list surface uses (Product Line
// rates-sheet conventions: sticky header, click-to-sort, drag-to-reorder,
// optional client paging). Rows are supplied by the caller; this component
// never fetches. See docs/REUSABLE_COMPONENTS.md.
import React, { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Pager } from "./Pager";
import { useColumnOrder } from "@/hooks/useColumnOrder";

export interface DataColumn<T> {
  key: string;
  label: ReactNode;
  align?: "left" | "right";
  /** When present the column sorts; return the raw comparable value. */
  sortValue?: (row: T) => string | number | null;
  render: (row: T) => ReactNode;
  width?: number;
  /** Extra classes for every body cell of this column. */
  className?: string;
}

const TH = "sticky top-0 z-10 whitespace-nowrap border-b border-[var(--border-card)] bg-[var(--surface-soft)] px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";
const TD = "border-b border-[var(--border-card)] px-3 py-2 align-middle text-[var(--text-secondary)]";

export function DataTable<T>({
  rows, columns, rowKey, storeKey, minWidth = 720, pageSize = 0, empty, footer,
}: {
  rows: readonly T[];
  columns: readonly DataColumn<T>[];
  rowKey: (row: T) => string;
  /** localStorage key enabling drag-to-reorder; omit to fix the order. */
  storeKey?: string;
  minWidth?: number;
  /** Rows per page; 0 = no pager (the caller already pages). */
  pageSize?: number;
  empty?: ReactNode;
  footer?: ReactNode;
}) {
  const defaultKeys = useMemo(() => columns.map((c) => c.key), [columns]);
  const { order, move } = useColumnOrder(storeKey ?? "", defaultKeys);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
  const ordered = order.map((k) => byKey.get(k)).filter((c): c is DataColumn<T> => !!c);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = byKey.get(sort.key);
    if (!col?.sortValue) return rows;
    const pick = col.sortValue;
    return [...rows].sort((a, b) => {
      const av = pick(a);
      const bv = pick(b);
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const cmp = typeof av === "number" && typeof bv === "number"
        ? av - bv
        : String(av).localeCompare(String(bv), "en-IN", { numeric: true, sensitivity: "base" });
      return cmp * sort.dir;
    });
  }, [rows, sort, byKey]);

  const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  useEffect(() => { setPage(1); }, [rows.length, pageSize]);
  const pageRows = pageSize > 0 ? sorted.slice((page - 1) * pageSize, page * pageSize) : sorted;

  const clickSort = (key: string) => {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 1 };
      if (prev.dir === 1) return { key, dir: -1 };
      return null;
    });
  };

  return (
    <div className="rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)]">
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full border-collapse text-xs" style={{ minWidth }}>
          <thead>
            <tr>
              {ordered.map((col) => {
                const active = sort?.key === col.key;
                const right = col.align === "right";
                return (
                  <th
                    key={col.key}
                    scope="col"
                    draggable={!!storeKey}
                    style={col.width ? { width: col.width } : undefined}
                    aria-sort={active ? (sort?.dir === 1 ? "ascending" : "descending") : undefined}
                    onDragStart={() => setDragging(col.key)}
                    onDragOver={(e) => { if (dragging) e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); if (dragging && dragging !== col.key) move(dragging, col.key); setDragging(null); }}
                    onDragEnd={() => setDragging(null)}
                    onClick={() => col.sortValue && clickSort(col.key)}
                    className={`${TH} ${right ? "text-right" : ""} ${col.sortValue ? "cursor-pointer select-none hover:text-[var(--text-primary)]" : ""} ${storeKey ? "cursor-grab" : ""} ${dragging === col.key ? "opacity-40" : ""} ${active ? "!text-[var(--color-brand-indigo)]" : ""}`}
                  >
                    <span className={`inline-flex items-center gap-1 ${right ? "justify-end" : ""}`}>
                      {col.label}
                      {col.sortValue && active ? <span aria-hidden="true">{sort?.dir === 1 ? "↑" : "↓"}</span> : null}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={rowKey(row)} className="transition-colors hover:bg-[var(--surface-soft)]">
                {ordered.map((col) => (
                  <td key={col.key} className={`${TD} ${col.align === "right" ? "text-right tabular-nums" : ""} ${col.className ?? ""}`}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
            {pageRows.length === 0 && (
              <tr>
                <td colSpan={ordered.length || 1} className="px-3 py-10 text-center text-xs text-[var(--text-secondary)]">
                  {empty ?? "No rows."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pageSize > 0 && sorted.length > pageSize && (
        <div className="border-t border-[var(--border-card)] px-2">
          <Pager page={page} limit={pageSize} total={sorted.length} totalPages={totalPages} onPage={setPage} noun="rows" />
        </div>
      )}
      {footer && <div className="border-t border-[var(--border-card)] px-3 py-2">{footer}</div>}
    </div>
  );
}

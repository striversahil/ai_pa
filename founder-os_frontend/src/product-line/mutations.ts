"use client";

// mutations.ts — the catalogue write surface (optimistic).
//
// Split out of hooks.ts (2026-12-15) to stay inside the 400-line budget. One
// request, BOTH datasets painted, authoritative row adopted, rollback on
// failure — see optimistic.ts for the pure patches.
import { useCallback, useRef } from "react";
import type { LiveQueryResult } from "@/hooks/useLiveData";
import { productLineApi } from "./api";
import type { GuideRow, LiveCatalog, Payload } from "./types";
import type { GuideWrite } from "./api";
import {
  catalogWithGuide,
  catalogWithoutGuide,
  catalogWithProduct,
  catalogWithoutProduct,
  draftProductRow,
  mergeGuideRow,
  payloadWithGuide,
  payloadWithProduct,
  payloadWithoutProduct,
  withGuideOrder,
} from "./optimistic";

/**
 * Catalogue mutations with an OPTIMISTIC paint.
 *
 * Every edit patches the two datasets the dashboard reads (the typed catalogue
 * and the payload's guide) BEFORE the request leaves, so adding/editing a spec
 * or a product never feels like waiting. The authoritative server row replaces
 * the guess on success; any failure restores the previous values and refetches
 * both, so the screen can never sit on a wrong row.
 *
 * Coupled pair, one request: deliberately NOT `useOptimisticMutation` (that
 * driver takes a single query) — the request must run once while BOTH datasets
 * are patched.
 */
export function useProductMutations(
  catalog: Pick<LiveQueryResult<LiveCatalog>, "data" | "setData" | "refresh">,
  payload: Pick<LiveQueryResult<Payload>, "data" | "setData" | "refresh">,
) {
  const catRef = useRef(catalog);
  catRef.current = catalog;
  const payRef = useRef(payload);
  payRef.current = payload;
  /** Per-guide request sequence so an older response can never overwrite a
   *  newer edit (or roll back a newer optimistic row). */
  const guideSeq = useRef<Map<string, number>>(new Map());

  /** Paint both datasets, fire ONE request, then reconcile or roll back. */
  const run = useCallback(
    async (
      patch: (cat: LiveCatalog | null, pay: Payload | null) => { cat: LiveCatalog | null; pay: Payload | null },
      request: () => Promise<unknown>,
      reconcile = false,
      isCurrent?: () => boolean,
    ) => {
      const prevCat = catRef.current.data;
      const prevPay = payRef.current.data;
      const next = patch(prevCat, prevPay);
      catRef.current.setData(next.cat);
      payRef.current.setData(next.pay);
      try {
        const res = await request();
        if (reconcile && (!isCurrent || isCurrent())) {
          catRef.current.refresh();
          payRef.current.refresh();
        }
        return res;
      } catch (e) {
        // A stale failure must not roll back a newer optimistic edit.
        if (isCurrent && !isCurrent()) throw e;
        // Never sit on a lie: put the previous values back and resync.
        catRef.current.setData(prevCat);
        payRef.current.setData(prevPay);
        catRef.current.refresh();
        payRef.current.refresh();
        throw e;
      }
    },
    [],
  );

  /** Overwrite one guide row in both datasets (used to adopt server truth). */
  const adoptGuide = useCallback((productId: string, row: GuideRow) => {
    catRef.current.setData((c) => (c ? catalogWithGuide(c, productId, row) : c));
    payRef.current.setData((p) => (p ? payloadWithGuide(p, productId, row, "upsert") : p));
  }, []);

  /** Edit an existing spec, or create one (the server owns the new id/key). */
  const saveGuide = useCallback(
    (productId: string, row: GuideRow | null, body: GuideWrite) => {
      const key = row ? `g:${row.id}` : `new:${productId}`;
      const seq = (guideSeq.current.get(key) ?? 0) + 1;
      guideSeq.current.set(key, seq);
      const isCurrent = () => guideSeq.current.get(key) === seq;
      return run(
        (cat, pay) => {
          if (!row) return { cat, pay };
          const next = mergeGuideRow(row, body);
          return {
            cat: cat ? catalogWithGuide(cat, productId, next) : cat,
            pay: pay ? payloadWithGuide(pay, productId, next, "upsert") : pay,
          };
        },
        async () => {
          if (row) {
            const saved = (await productLineApi.updateGuide(row.id, body)) as unknown as GuideRow;
            if (isCurrent()) adoptGuide(productId, saved);
            return saved;
          }
          const created = await productLineApi.createGuide({ ...body, productId });
          if (isCurrent()) adoptGuide(productId, created as unknown as GuideRow);
          return created;
        },
        false,
        isCurrent,
      );
    },
    [run, adoptGuide],
  );

  const deleteGuide = useCallback(
    (productId: string, row: GuideRow) =>
      run(
        (cat, pay) => ({
          cat: cat ? catalogWithoutGuide(cat, productId, row.attrKey) : cat,
          pay: pay ? payloadWithGuide(pay, productId, row, "remove") : pay,
        }),
        () => productLineApi.deleteGuide(row.id),
      ),
    [run],
  );

  const reorderGuides = useCallback(
    (productId: string, ids: string[]) =>
      run(
        (cat, pay) => {
          if (!cat || !pay) return { cat, pay };
          const next = withGuideOrder(cat, pay, productId, ids);
          return { cat: next.cat, pay: next.payload };
        },
        () => productLineApi.reorderGuide(productId, ids),
      ),
    [run],
  );

  const saveProduct = useCallback(
    (id: string | null, body: Record<string, unknown>) =>
      run(
        (cat, pay) => {
          const current = id ? cat?.products.find((p) => p.id === id) : null;
          if (!cat || !current) return { cat, pay };
          const aliases = Array.isArray(body.aliases) ? body.aliases.map(String) : current.aliases;
          const label = String(body.name ?? current.label);
          const category = String(body.category ?? current.category);
          const typeSpecKey = body.typeSpecKey !== undefined ? String(body.typeSpecKey) : current.typeSpecKey;
          const orderSheetEnabled = body.orderSheetEnabled !== undefined ? !!body.orderSheetEnabled : current.orderSheetEnabled;
          return {
            cat: catalogWithProduct(cat, { ...current, label, category, aliases, typeSpecKey, orderSheetEnabled }),
            pay: pay
              ? payloadWithProduct(pay, {
                  ...(pay.products ?? []).find((p) => p.id === id)!,
                  name: label,
                  category,
                  aliases,
                })
              : pay,
          };
        },
        () => (id ? productLineApi.updateProduct(id, body as any) : productLineApi.createProduct(body as any)),
        // No refetch: the patch is complete for a rename/re-file, and the row is
        // already on screen before the request leaves.
        false,
      ),
    [run],
  );

  /** Create-only helper: paint a placeholder row, then adopt the server row. */
  const createProduct = useCallback(
    async (body: Record<string, unknown>) => {
      const created: any = await productLineApi.createProduct(body as any);
      const id = String(created?.id ?? "");
      const row = draftProductRow(id, { ...body, name: created?.name ?? body.name }, String(created?.key ?? ""));
      catRef.current.setData((c) =>
        c
          ? catalogWithProduct(c, {
              id,
              key: row.key ?? String(created?.key ?? ""),
              label: String(created?.name ?? row.name),
              category: String(created?.category ?? row.category),
              categories: [String(created?.category ?? row.category)],
              aliases: row.aliases,
              ask: [],
              props: {},
              required: [],
              rules: [],
              active: true,
            } as any)
          : c,
      );
      payRef.current.setData((p) => (p ? payloadWithProduct(p, row) : p));
      return created;
    },
    [],
  );

  const deleteProduct = useCallback(
    (id: string) =>
      run(
        (cat, pay) => ({
          cat: cat ? catalogWithoutProduct(cat, id) : cat,
          pay: pay ? payloadWithoutProduct(pay, id) : pay,
        }),
        () => productLineApi.deleteProduct(id),
        false,
      ),
    [run],
  );

  /** Management: lock/reopen a product's whole definition (mig 0245). */
  const concludeProduct = useCallback(
    (id: string, concluded: boolean) =>
      run(
        (cat, pay) => ({
          cat: cat ? { ...cat, products: cat.products.map((p) => (p.id === id ? { ...p, concluded } : p)) } : cat,
          pay,
        }),
        () => productLineApi.concludeProduct(id, concluded),
        true,
      ),
    [run],
  );

  // Category edits touch many products at once: no local guess, just resync.
  const addCategory = useCallback(
    (name: string) => run((cat, pay) => ({ cat, pay }), () => productLineApi.addCategory(name), true),
    [run],
  );
  const renameCategory = useCallback(
    (from: string, to: string) => run((cat, pay) => ({ cat, pay }), () => productLineApi.renameCategory(from, to), true),
    [run],
  );
  const deleteCategory = useCallback(
    (name: string) => run((cat, pay) => ({ cat, pay }), () => productLineApi.deleteCategory(name), true),
    [run],
  );

  return { saveGuide, deleteGuide, reorderGuides, saveProduct, createProduct, deleteProduct, concludeProduct, addCategory, renameCategory, deleteCategory };
}

export type ProductMutations = ReturnType<typeof useProductMutations>;

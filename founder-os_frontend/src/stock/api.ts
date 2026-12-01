// api.ts — every Stock call in one place (components never fetch).
import { api } from "@/api/client";
import { pagedUrl } from "@/lib/paging";
import type {
  MovementQuery, Paged, PostMovementsInput, StockCatalog, StockItem, StockItemDetail, StockItemQuery,
  StockLocation, StockLocationSummary, StockMovement, StockOverview,
} from "./types";

const BASE = "/stock";

export const stockApi = {
  overview: () => api.get<StockOverview>(`${BASE}/overview`),
  catalog: () => api.get<StockCatalog>(`${BASE}/catalog`),

  item: (id: string) => api.get<StockItemDetail>(`${BASE}/items/${encodeURIComponent(id)}`),
  createItem: (body: Record<string, unknown>) => api.post<StockItem>(`${BASE}/items`, body),
  updateItem: (id: string, body: Record<string, unknown>) => api.patch<StockItem>(`${BASE}/items/${encodeURIComponent(id)}`, body),

  movements: (q: MovementQuery & { page?: number; limit?: number; q?: string }) =>
    api.get<Paged<StockMovement>>(pagedUrl(`${BASE}/movements`, {
      page: q.page, limit: q.limit, q: q.q, kind: q.kind, itemId: q.itemId,
      location: q.location, status: q.status, from: q.from, to: q.to,
    })),
  postMovements: (body: PostMovementsInput) =>
    api.post<{ posted: number; created: number; items: string[] }>(`${BASE}/movements`, body),
  approveMovement: (id: string) => api.post<{ approved: boolean }>(`${BASE}/movements/${id}/approve`, {}),
  voidMovement: (id: string) => api.del<{ ok: boolean }>(`${BASE}/movements/${id}`),

  locations: () => api.get<{ rows: StockLocationSummary[] }>(`${BASE}/locations`),
  createLocation: (body: { name: string; code?: string; kind?: string; notes?: string }) =>
    api.post<StockLocation>(`${BASE}/locations`, body),
  updateLocation: (id: string, body: Record<string, unknown>) =>
    api.patch<{ ok: boolean }>(`${BASE}/locations/${id}`, body),

  reserve: (body: { itemId: string; qty: number; refType?: string; refId?: string; day?: string }) =>
    api.post<{ id: string }>(`${BASE}/reserve`, body),
  releaseReservation: (id: string, mode: 'released' | 'consumed') =>
    api.post<{ ok: boolean }>(`${BASE}/reserve/${id}/${mode}`, {}),

  recalc: () => api.post<{ balances: number; items: number; reservations: number; receipts: number }>(`${BASE}/recalc`, {}),
  exportUrl: (q: StockItemQuery) => pagedUrl(`${BASE}/export`, {
    category: q.category, product: q.product, status: q.status, sort: q.sort,
    incomplete: q.incomplete, inactive: q.inactive, location: q.location, spec: q.spec,
  }),
};

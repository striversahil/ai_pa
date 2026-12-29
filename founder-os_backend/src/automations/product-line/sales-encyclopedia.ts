// sales-encyclopedia.ts — Sales → Products tab: the read-only Product Line
// catalogue with every spec, resolved required specs per type, and attachment
// counts. It never reads or returns rates/pricing, and it NEVER exposes the
// management formula (`conditions` / `rules`): required specs are resolved in
// sales-encyclopedia-pure.ts with the shared spec-conditions math and only the
// resolved labels leave.
import { getLiveCatalog } from './catalog-live';
import { attachmentCountsByProduct } from './attachments';
import { buildSalesEncyclopediaProduct, type SalesEncyclopediaProduct, type SalesEncyclopediaPayload } from './sales-encyclopedia-pure';

export type {
  SalesProductSpec,
  SalesTypeRequirement,
  SalesRequiredTypeGroup,
  SalesEncyclopediaProduct,
  SalesEncyclopediaPayload,
} from './sales-encyclopedia-pure';

export async function getSalesEncyclopedia(): Promise<SalesEncyclopediaPayload> {
  const [catalog, counts] = await Promise.all([getLiveCatalog(), attachmentCountsByProduct()]);
  const products = catalog.products
    .map((p) => buildSalesEncyclopediaProduct(p, counts.get(String(p.id)) ?? 0))
    .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));
  return {
    categories: catalog.categories,
    products,
    total: products.length,
    generatedAt: new Date().toISOString(),
  };
}

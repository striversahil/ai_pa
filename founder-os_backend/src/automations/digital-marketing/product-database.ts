// product-database.ts — Digital Marketing's Product Database tab reads the
// live Product Line catalogue (identity + type choices + attachment counts)
// WITHOUT rates or pricing. Attachments themselves stay in ProductAttachment
// and are managed through the shared attachment routes.
import { getLiveCatalog } from '../product-line/catalog-live';
import { getD1Database } from '../../shared/prisma-d1';

export interface DmProductDatabaseProduct {
  id: string;
  key: string;
  label: string;
  category: string;
  aliases: string[];
  active: boolean;
  concluded: boolean;
  typeSpecKey: string;
  typeSpecLabel: string;
  typeChoices: string[];
  attachmentCount: number;
}

export interface DmProductDatabasePayload {
  categories: string[];
  products: DmProductDatabaseProduct[];
  total: number;
  generatedAt: string;
}

async function attachmentCounts(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const db = getD1Database();
  if (!db || typeof db.prepare !== 'function') return out;
  try {
    const res: any = await db.prepare(
      'SELECT productId, COUNT(*) AS n FROM ProductAttachment GROUP BY productId',
    ).all();
    for (const r of ((res?.results ?? []) as any[])) {
      out.set(String(r.productId ?? ''), Number(r.n) || 0);
    }
  } catch { /* table not migrated yet — counts stay 0 */ }
  return out;
}

export async function getDmProductDatabase(): Promise<DmProductDatabasePayload> {
  const [catalog, counts] = await Promise.all([getLiveCatalog(), attachmentCounts()]);
  const products: DmProductDatabaseProduct[] = catalog.products.map((p) => {
    const typeSpecKey = String(p.typeSpecKey ?? '');
    const prop = typeSpecKey ? p.props?.[typeSpecKey] : null;
    const choices = Array.isArray(prop?.enum) ? prop.enum.map(String) : [];
    return {
      id: String(p.id),
      key: String(p.key ?? ''),
      label: String(p.label ?? ''),
      category: String(p.category ?? ''),
      aliases: Array.isArray(p.aliases) ? p.aliases.map(String) : [],
      active: p.active !== false,
      concluded: !!p.concluded,
      typeSpecKey,
      typeSpecLabel: typeSpecKey ? String(prop?.label ?? typeSpecKey) : '',
      typeChoices: choices,
      attachmentCount: counts.get(String(p.id)) ?? 0,
    };
  });
  return {
    categories: catalog.categories,
    products,
    total: products.length,
    generatedAt: new Date().toISOString(),
  };
}

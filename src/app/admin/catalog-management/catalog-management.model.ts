export interface CatalogText {
  readonly en: string;
  readonly ar: string;
}
export interface AdminCategory {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly imageUrl: string | null;
  readonly active: boolean;
  readonly productCount: number;
  readonly version: string;
}
export interface AdminCollection {
  readonly id: string;
  readonly slug: string;
  readonly name: CatalogText;
  readonly description: CatalogText;
  readonly eyebrow: CatalogText;
  readonly imageUrl: string | null;
  readonly imageAlt: CatalogText;
  readonly route: string;
  readonly audience: string;
  readonly published: boolean;
  readonly productCount: number;
  readonly version: string;
  readonly featured: boolean;
  readonly updatedAt: string | null;
  readonly automatic: boolean;
}
export interface CatalogSnapshot {
  readonly categories: readonly AdminCategory[];
  readonly collections: readonly AdminCollection[];
  readonly currency: string | null;
}
export interface CategoryInput {
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly imageUrl: string;
  readonly active: boolean;
}
export interface CollectionInput {
  readonly slug: string;
  readonly name: CatalogText;
  readonly description: CatalogText;
  readonly eyebrow: CatalogText;
  readonly imageUrl: string;
  readonly imageAlt: CatalogText;
  readonly published: boolean;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid catalog response');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid catalog text');
  return value;
}
function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid catalog flag');
  return value;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid catalog count');
  return value;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid catalog list');
  return value;
}
function localized(value: unknown): CatalogText {
  const row = object(value);
  return { en: text(row['en'] ?? ''), ar: text(row['ar'] ?? '') };
}
export function parseCatalog(value: unknown): CatalogSnapshot {
  const row = object(value);
  return {
    currency: row['currency'] === null ? null : text(row['currency']),
    categories: list(row['categories']).map((value) => {
      const c = object(value);
      return {
        id: text(c['id']),
        name: text(c['name']),
        slug: text(c['slug']),
        description: text(c['description'] ?? ''),
        imageUrl: c['imageUrl'] === null ? null : text(c['imageUrl']),
        active: flag(c['active']),
        productCount: count(c['productCount']),
        version: text(c['version']),
      };
    }),
    collections: list(row['collections']).map((value) => {
      const c = object(value);
      const imageUrl = c['imageUrl'] === null ? null : text(c['imageUrl']);
      if (imageUrl && new URL(imageUrl).protocol !== 'https:')
        throw new Error('Invalid catalog image');
      return {
        id: text(c['id']),
        slug: text(c['slug']),
        name: localized(c['name']),
        description: localized(c['description']),
        eyebrow: localized(c['eyebrow']),
        imageUrl,
        imageAlt: localized(c['imageAlt']),
        route: text(c['route']),
        audience: text(c['audience']),
        published: flag(c['published']),
        productCount: count(c['productCount']),
        version: text(c['version']),
        featured: c['featured'] === undefined ? false : flag(c['featured']),
        updatedAt: c['updatedAt'] == null ? null : text(c['updatedAt']),
        automatic: c['automatic'] === undefined ? false : flag(c['automatic']),
      };
    }),
  };
}

export interface CollectionProduct {
  readonly id: string;
  readonly name: CatalogText;
  readonly imageUrl: string | null;
  readonly currency: string;
  readonly price: number | null;
  readonly published: boolean;
  readonly available: boolean;
}
export interface CollectionDetails extends AdminCollection {
  readonly editorial: CatalogText;
  readonly campaignImages: readonly string[];
  readonly seoTitle: CatalogText;
  readonly seoDescription: CatalogText;
  readonly displayOrder: number;
  readonly ruleCategoryId: string;
  readonly ruleNewArrivals: boolean;
}
export interface CollectionEditorData {
  readonly collection: CollectionDetails | null;
  readonly products: readonly CollectionProduct[];
  readonly categories: readonly AdminCategory[];
  readonly membershipVersion: string;
}
export interface CollectionEditorInput extends CollectionInput {
  readonly editorial: CatalogText;
  readonly campaignImages: readonly string[];
  readonly seoTitle: CatalogText;
  readonly seoDescription: CatalogText;
  readonly displayOrder: number;
  readonly featured: boolean;
  readonly automatic: boolean;
  readonly ruleCategoryId: string;
  readonly ruleNewArrivals: boolean;
  readonly productIds: readonly string[];
}
export function parseCollectionEditor(value: unknown): CollectionEditorData {
  const row = object(value);
  const snapshot = parseCatalog({
    currency: null,
    categories: row['categories'],
    collections: row['collection'] ? [row['collection']] : [],
  });
  const c = row['collection'] ? object(row['collection']) : null;
  const base = snapshot.collections[0];
  return {
    collection:
      c && base
        ? {
            ...base,
            editorial: localized(c['editorial']),
            campaignImages: list(c['campaignImages']).map(text),
            seoTitle: localized(c['seoTitle']),
            seoDescription: localized(c['seoDescription']),
            displayOrder: count(c['displayOrder']),
            ruleCategoryId: text(c['ruleCategoryId'] ?? ''),
            ruleNewArrivals: flag(c['ruleNewArrivals']),
          }
        : null,
    categories: snapshot.categories,
    membershipVersion: text(row['membershipVersion']),
    products: list(row['products']).map((value) => {
      const p = object(value);
      const price = p['price'];
      if (price !== null && (typeof price !== 'number' || !Number.isFinite(price) || price < 0))
        throw new Error('Invalid collection price');
      return {
        id: text(p['id']),
        name: localized(p['name']),
        imageUrl: p['imageUrl'] === null ? null : text(p['imageUrl']),
        currency: text(p['currency']),
        price,
        published: flag(p['published']),
        available: flag(p['available']),
      };
    }),
  };
}

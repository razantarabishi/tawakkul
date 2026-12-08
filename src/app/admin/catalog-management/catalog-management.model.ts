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
      };
    }),
  };
}

export type FilterKind = 'category' | 'size' | 'color' | 'price' | 'availability';
export type CatalogSort = 'featured' | 'newest' | 'price_asc' | 'price_desc';
export type CatalogSelection = Readonly<Record<FilterKind, readonly string[]>>;

export interface CatalogCategory {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly imageUrl: string | null;
}

export function parseCategories(value: unknown): readonly CatalogCategory[] {
  return array(value).map((value) => {
    const row = record(value);
    return {
      id: text(row['id']),
      parentId: row['parent_id'] === null ? null : text(row['parent_id']),
      name: text(row['name']),
      slug: text(row['slug']),
      description: row['description'] === null ? '' : text(row['description']),
      imageUrl: url(row['image_url']),
    };
  });
}

export interface CatalogOption {
  readonly value: string;
  readonly label: string;
  readonly swatch: string | null;
}
export interface CatalogFilter {
  readonly kind: FilterKind;
  readonly label: string;
  readonly options: readonly CatalogOption[];
}
export interface CatalogProduct {
  readonly id: string;
  readonly slug: string | null;
  readonly badge: string | null;
  readonly isNewArrival: boolean;
  readonly name: string;
  readonly description: string;
  readonly price: number;
  readonly currency: string;
  readonly priceVaries: boolean;
  readonly imageUrl: string | null;
  readonly colors: readonly CatalogOption[];
  readonly sizes: readonly string[];
  readonly available: boolean;
}
export interface CatalogPage {
  readonly categoryTrail?: readonly { label: string; route: string }[];
  readonly editorial: string;
  readonly campaignImages: readonly string[];
  readonly seoTitle: string;
  readonly seoDescription: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly heroUrl: string | null;
  readonly heroAlt: string;
  readonly filters: readonly CatalogFilter[];
  readonly sorts: readonly { value: CatalogSort; label: string }[];
  readonly products: readonly CatalogProduct[];
  readonly total: number;
  readonly pageSize: number;
}

export const EMPTY_SELECTION: CatalogSelection = {
  category: [],
  size: [],
  color: [],
  price: [],
  availability: [],
};
export const FILTER_KINDS: readonly FilterKind[] = [
  'category',
  'size',
  'color',
  'price',
  'availability',
];
export const CATALOG_SORTS: readonly CatalogSort[] = [
  'featured',
  'newest',
  'price_asc',
  'price_desc',
];

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid catalog data.');
  return Object.fromEntries(Object.entries(value));
}
export function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid catalog text.');
  return value;
}
export function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid catalog list.');
  return value;
}
export function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Error('Invalid catalog number.');
  return value;
}
export function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid catalog flag.');
  return value;
}
export function url(value: unknown): string | null {
  if (value === null) return null;
  const candidate = text(value);
  if (new URL(candidate).protocol !== 'https:') throw new Error('Invalid catalog image.');
  return candidate;
}
export function option(value: unknown): CatalogOption {
  const row = record(value);
  const swatch = row['swatch'] === null ? null : text(row['swatch']);
  if (swatch && !/^#[0-9a-f]{6}$/i.test(swatch)) throw new Error('Invalid color swatch.');
  return { value: text(row['value']), label: text(row['label']), swatch };
}
export function isFilterKind(value: string): value is FilterKind {
  return FILTER_KINDS.some((kind) => kind === value);
}
export function isCatalogSort(value: string): value is CatalogSort {
  return CATALOG_SORTS.some((sort) => sort === value);
}
export function parseCatalogPage(value: unknown): CatalogPage {
  const row = record(value);
  const pageSize = number(row['page_size']);
  const total = number(row['total']);
  if (!Number.isInteger(total) || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 48)
    throw new Error('Invalid catalog pagination.');
  return {
    editorial: row['editorial'] === undefined ? '' : text(row['editorial']),
    campaignImages:
      row['campaign_images'] === undefined
        ? []
        : array(row['campaign_images']).map((value) => {
            const result = url(value);
            if (!result) throw new Error('Invalid campaign image');
            return result;
          }),
    seoTitle: row['seo_title'] === undefined ? '' : text(row['seo_title']),
    seoDescription: row['seo_description'] === undefined ? '' : text(row['seo_description']),
    eyebrow: text(row['eyebrow']),
    title: text(row['title']),
    description: text(row['description']),
    heroUrl: url(row['hero_url']),
    heroAlt: text(row['hero_alt']),
    total,
    pageSize,
    filters: array(row['filters']).map((value) => {
      const filter = record(value);
      const kind = text(filter['kind']);
      if (!isFilterKind(kind)) throw new Error('Unsupported catalog filter.');
      return { kind, label: text(filter['label']), options: array(filter['options']).map(option) };
    }),
    sorts: array(row['sorts']).map((value) => {
      const sort = record(value);
      const code = text(sort['value']);
      if (!isCatalogSort(code)) throw new Error('Unsupported catalog sort.');
      return { value: code, label: text(sort['label']) };
    }),
    products: array(row['products']).map(parseCatalogProduct),
  };
}

export function parseCatalogProduct(value: unknown): CatalogProduct {
  const product = record(value);
  const currency = text(product['currency']);
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Invalid catalog currency.');
  return {
    id: text(product['id']),
    slug: product['slug'] === undefined || product['slug'] === null ? null : text(product['slug']),
    badge:
      product['badge'] === undefined || product['badge'] === null ? null : text(product['badge']),
    isNewArrival: product['is_new_arrival'] === undefined ? true : bool(product['is_new_arrival']),
    name: text(product['name']),
    description: text(product['description']),
    price: number(product['price']),
    currency,
    priceVaries: bool(product['price_varies']),
    imageUrl: url(product['image_url']),
    colors: array(product['colors']).map(option),
    sizes: array(product['sizes']).map(text),
    available: bool(product['available']),
  };
}

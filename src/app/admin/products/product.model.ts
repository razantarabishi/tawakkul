export interface LocalizedText {
  readonly en: string;
  readonly ar: string;
}
export interface ProductOption {
  readonly swatch?: string | null;
  readonly id: string;
  readonly label: string;
  readonly active: boolean;
}
export interface ProductCollection {
  readonly id: string;
  readonly name: LocalizedText;
  readonly active: boolean;
  readonly currency: string;
  readonly automatic: boolean;
  readonly ruleCategoryId: string | null;
  readonly ruleNewArrivals: boolean;
}
export interface ProductOptions {
  readonly currency: string | null;
  readonly pageContent: boolean;
  readonly categories: readonly ProductOption[];
  readonly colors: readonly ProductOption[];
  readonly sizes: readonly ProductOption[];
  readonly collections: readonly ProductCollection[];
}
export interface ProductVariant {
  readonly id: string;
  readonly sku: string;
  readonly colorId: string | null;
  readonly sizeId: string | null;
  readonly price: number;
  readonly inStock: boolean;
  readonly enabled: boolean;
  /** Counted units of this colour/size; null when the variant has never been counted. */
  readonly stock: number | null;
  /** Units held back in the inventory screen; stock cannot go below this. */
  readonly reserved: number;
  /** Balance version the editor loaded, so concurrent stock changes are detected. */
  readonly stockVersion: string;
}
export interface ProductImage {
  readonly id: string;
  readonly url: string | null;
  readonly alt: LocalizedText;
  readonly enabled: boolean;
}
export interface ProductInput {
  readonly slug: string;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly categoryId: string;
  readonly currency: string;
  readonly imageUrl: string;
  readonly isNewArrival: boolean;
  readonly collections: readonly string[];
  readonly variants: readonly ProductVariant[];
  readonly images: readonly ProductImage[];
  readonly content?: ProductPageContent;
}
export interface AdminProduct extends Omit<ProductInput, 'imageUrl'> {
  readonly id: string;
  readonly imageUrl: string | null;
  readonly published: boolean;
  readonly updatedAt: string;
  readonly content: ProductPageContent | undefined;
}
export interface ProductRow {
  readonly id: string;
  readonly slug: string;
  readonly name: LocalizedText;
  readonly imageUrl: string | null;
  readonly categoryLabel: string;
  readonly currency: string;
  readonly published: boolean;
  readonly updatedAt: string;
  readonly price: number | null;
  readonly variantCount: number;
  readonly availableCount: number;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid product response.');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid product text.');
  return value;
}
function nullable(value: unknown): string | null {
  return value === null ? null : text(value);
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid product flag.');
  return value;
}
function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Error('Invalid product amount.');
  return value;
}
function integer(value: unknown): number {
  const result = number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Invalid product quantity.');
  return result;
}
function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid product array.');
  return value;
}
function localized(value: unknown): LocalizedText {
  const row = object(value);
  return {
    en: typeof row['en'] === 'string' ? row['en'] : '',
    ar: typeof row['ar'] === 'string' ? row['ar'] : '',
  };
}
function imageUrl(value: unknown): string | null {
  const result = nullable(value);
  if (result && new URL(result).protocol !== 'https:') throw new Error('Invalid image URL.');
  return result;
}
export function parseOptions(value: unknown): ProductOptions {
  const row = object(value);
  const options = (value: unknown): ProductOption[] =>
    array(value).map((item) => {
      const option = object(item);
      return {
        id: text(option['id']),
        label: text(option['label']),
        active: bool(option['active']),
      };
    });
  return {
    currency: nullable(row['currency']),
    pageContent: row['pageContent'] === true,
    categories: options(row['categories']),
    colors: options(row['colors']),
    sizes: options(row['sizes']),
    collections: array(row['collections']).map((item) => {
      const c = object(item);
      return {
        id: text(c['id']),
        name: localized(c['name']),
        active: bool(c['active']),
        currency: text(c['currency']),
        automatic: c['automatic'] === undefined ? false : bool(c['automatic']),
        ruleCategoryId: c['ruleCategoryId'] == null ? null : text(c['ruleCategoryId']),
        ruleNewArrivals: c['ruleNewArrivals'] === undefined ? false : bool(c['ruleNewArrivals']),
      };
    }),
  };
}
export function parseColorOptions(value: unknown): ProductOption[] {
  return array(value).map((item) => {
    const row = object(item);
    const swatch = nullable(row['hex_code']);
    if (swatch !== null && !/^#[0-9a-f]{6}$/i.test(swatch))
      throw new Error('Invalid color swatch.');
    return {
      id: text(row['id']),
      label: text(row['name']),
      active: bool(row['is_active']),
      swatch,
    };
  });
}
export function parseProduct(value: unknown): AdminProduct {
  const row = object(value);
  return {
    id: text(row['id']),
    slug: text(row['slug']),
    name: localized(row['name']),
    description: localized(row['description']),
    categoryId: text(row['categoryId']),
    currency: text(row['currency']),
    imageUrl: imageUrl(row['imageUrl']),
    isNewArrival: bool(row['isNewArrival']),
    published: bool(row['published']),
    updatedAt: text(row['updatedAt']),
    collections: array(row['collections']).map(text),
    variants: array(row['variants']).map((item) => {
      const v = object(item);
      return {
        id: text(v['id']),
        sku: text(v['sku']),
        colorId: nullable(v['colorId']),
        sizeId: nullable(v['sizeId']),
        price: number(v['price']),
        inStock: bool(v['inStock']),
        enabled: bool(v['enabled']),
        stock: v['stock'] == null ? null : integer(v['stock']),
        reserved: v['reserved'] == null ? 0 : integer(v['reserved']),
        stockVersion: v['stockVersion'] == null ? '0' : text(v['stockVersion']),
      };
    }),
    images: array(row['images']).map((item) => {
      const i = object(item);
      return {
        id: text(i['id']),
        url: imageUrl(i['url']),
        alt: localized(i['alt']),
        enabled: bool(i['enabled']),
      };
    }),
    content: row['content'] == null ? undefined : parsePageContent(row['content']),
  };
}

function parsePageContent(value: unknown): ProductPageContent {
  const data = object(value);
  const information = object(data['information']);
  const editorial = object(data['editorial']);
  return {
    information: {
      details: localized(information['details']),
      fabric: localized(information['fabric']),
      care: localized(information['care']),
      fit: localized(information['fit']),
      shipping: localized(information['shipping']),
    },
    editorial: {
      eyebrow: localized(editorial['eyebrow']),
      title: localized(editorial['title']),
      body: localized(editorial['body']),
      note: localized(editorial['note']),
      images: array(editorial['images']).map((entry) => {
        const image = object(entry);
        const link = text(image['url']);
        if (link && new URL(link).protocol !== 'https:')
          throw new Error('Invalid editorial image URL.');
        return {
          url: link,
          alt: localized(image['alt']),
          callouts: array(image['callouts']).map((entry) => {
            const callout = object(entry);
            return { title: localized(callout['title']), body: localized(callout['body']) };
          }),
        };
      }),
    },
  };
}
export function parseProducts(value: unknown): { total: number; items: ProductRow[] } {
  const row = object(value);
  return {
    total: number(row['total']),
    items: array(row['items']).map((item) => {
      const p = object(item);
      return {
        id: text(p['id']),
        slug: text(p['slug']),
        name: localized(p['name']),
        imageUrl: imageUrl(p['imageUrl']),
        categoryLabel: text(p['categoryLabel']),
        currency: text(p['currency']),
        published: bool(p['published']),
        updatedAt: text(p['updatedAt']),
        price: p['price'] === null ? null : number(p['price']),
        variantCount: number(p['variantCount']),
        availableCount: number(p['availableCount']),
      };
    }),
  };
}
import type { ProductPageContent } from './product-page-content';

import {
  CatalogOption,
  CatalogProduct,
  array,
  bool,
  number,
  option,
  parseCatalogProduct,
  record,
  text,
  url,
} from './catalog';
import type { HomeAnnotation, HomeMedia } from '../home/home-content';
import {
  PRODUCT_INFORMATION_FIELDS,
  ProductInformationField,
} from '../../shared/models/product-information';
export interface CatalogCollection {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly route: string;
  readonly imageUrl: string | null;
  readonly count: number;
}
export interface CollectionsContent {
  readonly title: string;
  readonly eyebrow: string;
  readonly collections: readonly CatalogCollection[];
}
export interface CatalogPromo {
  readonly id: string;
  readonly placement: 'featured' | 'secondary' | 'mobile';
  readonly title: string;
  readonly description: string;
  readonly route: string;
  readonly imageUrl: string | null;
}
export interface ProductImage {
  readonly id: string;
  readonly url: string | null;
  readonly alt: string;
  readonly caption: string;
}
/**
 * Images in the order the product gallery shows them. Colours map to images by
 * position (colour N shows image N), so the bag uses this too to keep each line's
 * photo matched to its colour.
 */
export function productGallery(
  images: readonly ProductImage[],
  cover: string | null,
  name: string,
  editorial: boolean,
): readonly ProductImage[] {
  if (!cover || (images.length && !editorial)) return images;
  const primary = images.find((image) => image.url === cover) ?? {
    id: 'primary',
    url: cover,
    alt: name,
    caption: '',
  };
  return [primary, ...images.filter((image) => image.url !== cover)];
}
export interface ProductSection {
  readonly id: string;
  readonly kind: 'information' | 'design';
  readonly title: string;
  readonly body: string;
  readonly imageUrl: string | null;
  readonly imageAlt: string;
}
export interface ProductVariant {
  readonly id: string;
  readonly color: CatalogOption | null;
  readonly size: CatalogOption | null;
  readonly price: number;
  readonly inStock: boolean;
}
export interface ProductDetail {
  readonly product: CatalogProduct;
  readonly collection: { readonly title: string; readonly route: string } | null;
  readonly variants: readonly ProductVariant[];
  readonly images: readonly ProductImage[];
  readonly sections: readonly ProductSection[];
  readonly related: readonly CatalogProduct[];
  readonly kids: KidsProductContent | null;
  readonly information: readonly { readonly key: ProductInformationField; readonly body: string }[];
  readonly editorial: ProductEditorial | null;
}

interface KidsProductContent {
  readonly title: string;
  readonly related: readonly CatalogProduct[];
}

interface ProductEditorial {
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly note: string;
  readonly images: readonly Pick<HomeMedia, 'id' | 'url' | 'alt' | 'annotations'>[];
}

function parseProductEditorial(value: unknown): ProductEditorial | null {
  if (value == null) return null;
  const editorial = record(value);
  const content = {
    eyebrow: text(editorial['eyebrow']),
    title: text(editorial['title']),
    body: text(editorial['body']),
    note: text(editorial['note']),
    images: array(editorial['images']).flatMap((item, index) => {
      const image = record(item);
      const imageUrl = url(image['url']);
      if (!imageUrl) return [];
      return [
        {
          id: String(index),
          url: imageUrl,
          alt: text(image['alt']),
          annotations: array(image['annotations']).flatMap<HomeAnnotation>((item, index) => {
            const annotation = record(item);
            const title = text(annotation['title']);
            const body = text(annotation['body']);
            if (!title && !body) return [];
            return [
              {
                id: String(index),
                title,
                body,
                position: index === 0 ? 'upper-right' : 'middle-left',
              },
            ];
          }),
        },
      ];
    }),
  };
  return content.body.trim() || content.note.trim() || content.images.length ? content : null;
}

function parseKidsProductContent(value: unknown): KidsProductContent | null {
  if (value == null) return null;
  const kids = record(value);
  return { title: text(kids['title']), related: array(kids['related']).map(parseCatalogProduct) };
}
function route(value: unknown): string {
  const result = text(value);
  if (!/^\/(shop|new-arrivals|kids|collections(?:\/[a-z0-9-]+)?|product\/[a-z0-9-]+)$/.test(result))
    throw new Error('Invalid storefront route.');
  return result;
}
export function parseCollections(value: unknown): CollectionsContent {
  const data = record(value);
  return {
    title: text(data['title']),
    eyebrow: text(data['eyebrow']),
    collections: array(data['collections']).map((value) => {
      const row = record(value);
      const count = number(row['count']);
      if (!Number.isSafeInteger(count)) throw new Error('Invalid collection count.');
      return {
        id: text(row['id']),
        slug: text(row['slug']),
        title: text(row['title']),
        subtitle: text(row['subtitle']),
        route: route(row['route']),
        imageUrl: url(row['image_url']),
        count,
      };
    }),
  };
}
export function parsePromos(value: unknown): readonly CatalogPromo[] {
  return array(value).map((value) => {
    const row = record(value);
    const placement = text(row['placement']);
    if (placement !== 'featured' && placement !== 'secondary' && placement !== 'mobile')
      throw new Error('Invalid navigation placement.');
    return {
      id: text(row['id']),
      placement,
      title: text(row['title']),
      description: text(row['description']),
      route: route(row['route']),
      imageUrl: url(row['image_url']),
    };
  });
}
export function parseProductDetail(value: unknown): ProductDetail {
  const data = record(value);
  const information = data['information'] == null ? {} : record(data['information']);
  const collection = data['collection'] === null ? null : record(data['collection']);
  return {
    product: parseCatalogProduct(data['product']),
    collection: collection
      ? { title: text(collection['title']), route: route(collection['route']) }
      : null,
    variants: array(data['variants']).map((value) => {
      const row = record(value);
      return {
        id: text(row['id']),
        color: row['color'] === null ? null : option(row['color']),
        size: row['size'] === null ? null : option(row['size']),
        price: number(row['price']),
        inStock: bool(row['in_stock']),
      };
    }),
    images: array(data['images']).map((value) => {
      const row = record(value);
      return {
        id: text(row['id']),
        url: url(row['url']),
        alt: text(row['alt']),
        caption: text(row['caption']),
      };
    }),
    sections: array(data['sections']).map((value) => {
      const row = record(value);
      const kind = text(row['kind']);
      if (kind !== 'information' && kind !== 'design') throw new Error('Invalid product section.');
      return {
        id: text(row['id']),
        kind,
        title: text(row['title']),
        body: text(row['body']),
        imageUrl: url(row['image_url']),
        imageAlt: text(row['image_alt']),
      };
    }),
    related: array(data['related']).map(parseCatalogProduct),
    kids: parseKidsProductContent(data['kids']),
    information: PRODUCT_INFORMATION_FIELDS.flatMap((key) => {
      const body = information[key];
      return typeof body === 'string' && body.trim() ? [{ key, body }] : [];
    }),
    editorial: parseProductEditorial(data['editorial']),
  };
}

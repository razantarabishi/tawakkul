import { array, parseCatalogProduct, record, text, url, CatalogProduct } from '../catalog/catalog';
import { CatalogCollection, parseCollections } from '../catalog/catalog-content';

export const HOME_SECTION_KEYS = [
  'hero',
  'intro',
  'collections',
  'signature',
  'anatomy',
  'sport',
  'fabric',
  'kids',
  'philosophy',
  'newsletter',
] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];
export type AnnotationPosition = 'upper-right' | 'middle-left' | 'lower-right' | 'bottom-left';
export interface HomeAnnotation {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly position: AnnotationPosition;
}
export interface HomeMedia {
  readonly id: string;
  readonly slot: string;
  readonly url: string | null;
  readonly alt: string;
  readonly title: string;
  readonly body: string;
  readonly annotations: readonly HomeAnnotation[];
}
export interface HomeSection {
  readonly key: HomeSectionKey;
  readonly eyebrow: string;
  readonly title: readonly string[];
  readonly body: string;
  readonly note: string;
  readonly primaryLabel: string;
  readonly primaryRoute: string | null;
  readonly secondaryLabel: string;
  readonly secondaryRoute: string | null;
  readonly media: readonly HomeMedia[];
  readonly items: readonly { readonly id: string; readonly label: string }[];
}
export interface HomeContent {
  readonly sections: readonly HomeSection[];
  readonly collections: readonly CatalogCollection[];
  readonly products: readonly CatalogProduct[];
}
function route(value: unknown): string | null {
  if (value === null) return null;
  const result = text(value);
  if (
    !/^\/(shop|new-arrivals|kids|our-story|privacy|collections(?:\/[a-z0-9-]+)?|product\/[a-z0-9-]+)$/.test(
      result,
    )
  )
    throw new Error('Invalid home link.');
  return result;
}
function sectionKey(value: unknown): HomeSectionKey {
  const result = text(value);
  const key = HOME_SECTION_KEYS.find((key) => key === result);
  if (!key) throw new Error('Invalid home section.');
  return key;
}
function annotation(value: unknown): HomeAnnotation {
  const row = record(value);
  const position = text(row['position']);
  if (
    position !== 'upper-right' &&
    position !== 'middle-left' &&
    position !== 'lower-right' &&
    position !== 'bottom-left'
  )
    throw new Error('Invalid home annotation.');
  return { id: text(row['id']), title: text(row['title']), body: text(row['body']), position };
}
export function parseHomeContent(value: unknown): HomeContent {
  const row = record(value);
  const sections = array(row['sections']).map((value): HomeSection => {
    const section = record(value);
    return {
      key: sectionKey(section['key']),
      eyebrow: text(section['eyebrow']),
      title: array(section['title']).map(text),
      body: text(section['body']),
      note: text(section['note']),
      primaryLabel: text(section['primary_label']),
      primaryRoute: route(section['primary_route']),
      secondaryLabel: text(section['secondary_label']),
      secondaryRoute: route(section['secondary_route']),
      media: array(section['media']).map((value) => {
        const media = record(value);
        return {
          id: text(media['id']),
          slot: text(media['slot']),
          url: url(media['url']),
          alt: text(media['alt']),
          title: text(media['title']),
          body: text(media['body']),
          annotations: array(media['annotations']).map(annotation),
        };
      }),
      items: array(section['items']).map((value) => {
        const item = record(value);
        return { id: text(item['id']), label: text(item['label']) };
      }),
    };
  });
  if (new Set(sections.map((section) => section.key)).size !== sections.length)
    throw new Error('Duplicate home section.');
  return {
    sections,
    collections: parseCollections({ title: '', eyebrow: '', collections: row['collections'] })
      .collections,
    products: array(row['products']).map(parseCatalogProduct),
  };
}

import { StorefrontCache } from '../../../shared/services/storefront-cache';
import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase';
import { listValue, objectValue, textValue } from '../../../shared/utils/data-value';

export const HOME_LAYOUTS = [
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
export type HomeLayout = (typeof HOME_LAYOUTS)[number];
export const HOME_POSITIONS = ['upper-right', 'middle-left', 'lower-right', 'bottom-left'] as const;
export const HOME_SLOTS: Readonly<Record<HomeLayout, readonly string[]>> = {
  hero: ['main', 'look'],
  intro: ['main', 'secondary'],
  collections: [],
  signature: [],
  anatomy: ['main'],
  sport: ['main', 'secondary'],
  fabric: ['tile-fabric', 'tile-stitching', 'tile-drape', 'figure-hood', 'figure-abaya'],
  kids: ['main'],
  philosophy: ['main'],
  newsletter: [],
};
export type HomeLocale = 'en' | 'ar';
export type HomeText = Readonly<Record<HomeLocale, string>>;
export interface HomeChoice {
  readonly id: string;
  readonly name: HomeText;
  readonly is_published: boolean;
}
export type HomeSelection = HomeChoice;
export interface HomeAnnotationAdmin {
  readonly id: string;
  readonly title: HomeText;
  readonly body: HomeText;
  readonly position: string;
  readonly is_published: boolean;
}
export interface HomeMediaAdmin {
  readonly id: string;
  readonly slot: string;
  readonly url: string | null;
  readonly alt: HomeText;
  readonly title: HomeText;
  readonly body: HomeText;
  readonly is_published: boolean;
  readonly annotations: readonly HomeAnnotationAdmin[];
}
export interface HomeItemAdmin {
  readonly id: string;
  readonly label: HomeText;
  readonly is_published: boolean;
}
export interface HomeSectionAdmin {
  readonly section_key: HomeLayout;
  readonly eyebrow: HomeText;
  readonly title_lines: Readonly<Record<HomeLocale, readonly string[]>>;
  readonly body: HomeText;
  readonly note: HomeText;
  readonly primary_label: HomeText;
  readonly secondary_label: HomeText;
  readonly primary_route: string | null;
  readonly secondary_route: string | null;
  readonly is_published: boolean;
  readonly media: readonly HomeMediaAdmin[];
  readonly items: readonly HomeItemAdmin[];
}
export interface HomeDocument {
  readonly version: string;
  readonly is_published: boolean;
  readonly sections: readonly HomeSectionAdmin[];
  readonly products: readonly HomeSelection[];
  readonly collections: readonly HomeSelection[];
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid home visibility');
  return value;
}
function copy(value: unknown): HomeText {
  const row = objectValue(value);
  return {
    en: row['en'] === undefined ? '' : textValue(row['en']),
    ar: row['ar'] === undefined ? '' : textValue(row['ar']),
  };
}
function nullable(value: unknown): string | null {
  return value === null ? null : textValue(value);
}
function choice(value: unknown): HomeChoice {
  const row = objectValue(value);
  return {
    id: textValue(row['id']),
    name: copy(row['name']),
    is_published: bool(row['is_published']),
  };
}
function parse(value: unknown): HomeDocument {
  const row = objectValue(value);
  return {
    version: textValue(row['version']),
    is_published: bool(row['is_published']),
    sections: listValue(row['sections']).map((value) => {
      const section = objectValue(value);
      const key = HOME_LAYOUTS.find((key) => key === section['section_key']);
      if (!key) throw new Error('Invalid home layout');
      const titles = objectValue(section['title_lines']);
      return {
        section_key: key,
        eyebrow: copy(section['eyebrow']),
        title_lines: {
          en: listValue(titles['en']).map(textValue),
          ar: listValue(titles['ar']).map(textValue),
        },
        body: copy(section['body']),
        note: copy(section['note']),
        primary_label: copy(section['primary_label']),
        secondary_label: copy(section['secondary_label']),
        primary_route: nullable(section['primary_route']),
        secondary_route: nullable(section['secondary_route']),
        is_published: bool(section['is_published']),
        media: listValue(section['media']).map((value) => {
          const media = objectValue(value);
          return {
            id: textValue(media['id']),
            slot: textValue(media['slot']),
            url: nullable(media['url']),
            alt: copy(media['alt']),
            title: copy(media['title']),
            body: copy(media['body']),
            is_published: bool(media['is_published']),
            annotations: listValue(media['annotations']).map((value) => {
              const annotation = objectValue(value);
              const position = textValue(annotation['position']);
              if (!HOME_POSITIONS.some((option) => option === position))
                throw new Error('Invalid home annotation');
              return {
                id: textValue(annotation['id']),
                title: copy(annotation['title']),
                body: copy(annotation['body']),
                position,
                is_published: bool(annotation['is_published']),
              };
            }),
          };
        }),
        items: listValue(section['items']).map((value) => {
          const item = objectValue(value);
          return {
            id: textValue(item['id']),
            label: copy(item['label']),
            is_published: bool(item['is_published']),
          };
        }),
      };
    }),
    products: listValue(row['products']).map(choice),
    collections: listValue(row['collections']).map(choice),
  };
}
@Injectable()
export class HomeAdminService {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly client = inject(SupabaseService).client;
  async load(signal: AbortSignal): Promise<HomeDocument> {
    const { data, error } = await this.client.rpc('get_admin_home').abortSignal(signal);
    if (error) throw new Error(error.code === 'PGRST202' ? 'SETUP_REQUIRED' : 'LOAD_ERROR');
    return parse(data);
  }
  async save(version: string, document: Readonly<Record<string, unknown>>): Promise<HomeDocument> {
    const { data, error } = await this.client.rpc('save_admin_home', {
      p_expected: version,
      p_document: document,
    });
    if (error) throw new Error(error.code === '40001' ? 'CONFLICT' : 'SAVE_ERROR');
    this.storefrontCache.invalidate();
    return parse(data);
  }
  async choices(
    kind: 'products' | 'collections',
    search: string,
    signal: AbortSignal,
  ): Promise<readonly HomeChoice[]> {
    const { data, error } = await this.client
      .rpc('search_admin_home_choices', { p_kind: kind, p_search: search })
      .abortSignal(signal);
    if (error) throw new Error('CHOICES_ERROR');
    return listValue(data).map(choice);
  }
  /** Cover images for published products, or collection page hero images, keyed by id. */
  async thumbnails(
    kind: 'products' | 'collections',
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const result = new Map<string, string>();
    if (!ids.length) return result;
    const { data, error } =
      kind === 'products'
        ? await this.client.from('products').select('id,image_url').in('id', [...ids])
        : await this.client
            .from('collections')
            .select('id,catalog_pages(hero_url)')
            .in('id', [...ids]);
    if (error) throw new Error('THUMBNAILS_ERROR');
    for (const value of listValue(data)) {
      const row = objectValue(value);
      const page = row['catalog_pages'];
      const url =
        kind === 'products'
          ? row['image_url']
          : page && typeof page === 'object' && !Array.isArray(page)
            ? objectValue(page)['hero_url']
            : null;
      if (typeof url === 'string' && url.startsWith('https://'))
        result.set(textValue(row['id']), url);
    }
    return result;
  }
}

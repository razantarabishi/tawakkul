import { StorefrontCache } from '../../../shared/services/storefront-cache';
import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase';
import { AppLanguage } from '../../../shared/services/language.service';

export const KIDS_COPY_SECTIONS = [
  { key: 'HERO', fields: ['title', 'intro'] },
  { key: 'INSPIRATION', fields: ['inspiration', 'story', 'story_detail', 'story_note'] },
  { key: 'COORDINATED', fields: ['coordinated', 'side_by_side', 'coordinated_detail'] },
] as const;

export const KIDS_IMAGES = [
  { key: 'HERO_IMAGE', url: 'hero_image_url', alt: 'hero_alt' },
  { key: 'EDITORIAL_FIRST', url: 'editorial_first_image_url', alt: 'editorial_first_alt' },
  { key: 'EDITORIAL_SECOND', url: 'editorial_second_image_url', alt: 'editorial_second_alt' },
] as const;

export const KIDS_TEXT_FIELDS = [
  ...KIDS_COPY_SECTIONS.flatMap((section) => [...section.fields]),
  ...KIDS_IMAGES.map(({ alt }) => alt),
];
const imageUrls: readonly string[] = KIDS_IMAGES.map(({ url }) => url);
const fields = [...KIDS_TEXT_FIELDS, ...imageUrls];

@Injectable()
export class KidsEditorService {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly client = inject(SupabaseService).client;

  async load(locale: AppLanguage, signal: AbortSignal) {
    const { data, error } = await this.client
      .from('kids_pages')
      .select([...fields, 'is_published', 'updated_at'].join(','))
      .eq('locale', locale)
      .abortSignal(signal)
      .single();
    if (error || typeof data !== 'object' || data === null) throw new Error('Invalid Kids page');

    const row: Record<string, unknown> = Object.fromEntries(Object.entries(data));
    const { is_published, updated_at } = row;
    if (typeof is_published !== 'boolean' || typeof updated_at !== 'string') {
      throw new Error('Invalid Kids page status');
    }
    const values = Object.fromEntries(
      fields.map((field) => {
        const value = row[field];
        if (typeof value === 'string') return [field, value];
        if (value === null && imageUrls.includes(field)) return [field, ''];
        throw new Error('Invalid Kids page content');
      }),
    );
    return { locale, values, published: is_published, version: updated_at };
  }

  async save(
    locale: AppLanguage,
    version: string,
    changes: Record<string, string>,
    published: boolean,
  ) {
    const payload = Object.fromEntries(
      fields
        .filter((field) => Object.hasOwn(changes, field))
        .map((field) => [
          field,
          imageUrls.includes(field) ? changes[field] || null : changes[field],
        ]),
    );
    const { data, error } = await this.client
      .from('kids_pages')
      .update({ ...payload, is_published: published })
      .eq('locale', locale)
      .eq('updated_at', version)
      .select('updated_at')
      .maybeSingle();
    if (error) throw new Error('Unable to save Kids page');
    const updated: unknown = data?.updated_at;
    if (typeof updated === 'string') this.storefrontCache.invalidate();
    return typeof updated === 'string' ? updated : null;
  }
}

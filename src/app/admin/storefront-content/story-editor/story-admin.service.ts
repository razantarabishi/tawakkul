import { StorefrontCache } from '../../../shared/services/storefront-cache';
import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase';
import { parseStoryContent, StoryContent } from '../../../shared/models/story-content';

export const STORY_LOCALES = ['en', 'ar'] as const;
export interface StoryAdminPage {
  locale: 'en' | 'ar';
  content: StoryContent;
  published: boolean;
  visibleSections: readonly string[];
}
export interface StoryDocument {
  version: string;
  pages: readonly StoryAdminPage[];
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parse(value: unknown): StoryDocument {
  if (!record(value) || typeof value['version'] !== 'string' || !Array.isArray(value['pages']))
    throw new Error('Invalid story document');
  const pages: StoryAdminPage[] = value['pages'].map((page: unknown) => {
    if (
      !record(page) ||
      (page['locale'] !== 'en' && page['locale'] !== 'ar') ||
      typeof page['is_published'] !== 'boolean' ||
      !Array.isArray(page['story_sections'])
    )
      throw new Error('Invalid story locale');
    return {
      locale: page['locale'],
      content: parseStoryContent(page),
      published: page['is_published'],
      visibleSections: page['story_sections']
        .filter((s: unknown) => record(s) && s['is_published'] === true)
        .map((s: unknown) => {
          if (!record(s) || typeof s['section_key'] !== 'string')
            throw new Error('Invalid section');
          return s['section_key'];
        }),
    };
  });
  if (
    pages.length !== 2 ||
    !STORY_LOCALES.every((locale) => pages.some((page) => page.locale === locale))
  )
    throw new Error('Missing story locales');
  return { version: value['version'], pages };
}
@Injectable()
export class StoryAdminService {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly supabase = inject(SupabaseService);
  async load(signal: AbortSignal): Promise<StoryDocument> {
    const { data, error } = await this.supabase.client.rpc('get_admin_story').abortSignal(signal);
    if (error) throw new Error('LOAD_ERROR');
    return parse(data);
  }
  async save(version: string, pages: readonly Record<string, unknown>[]): Promise<StoryDocument> {
    const { data, error } = await this.supabase.client.rpc('save_admin_story', {
      p_expected: version,
      p_pages: pages,
    });
    if (error) throw new Error(error.code === '40001' ? 'CONFLICT' : 'SAVE_ERROR');
    this.storefrontCache.invalidate();
    return parse(data);
  }
}

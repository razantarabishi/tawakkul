import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from '../../shared/services/language.service';
import { parseStoryContent, StoryContent } from './story-content';

@Injectable()
export class StoryContentService {
  private readonly supabase = inject(SupabaseService);

  async load(language: AppLanguage, signal: AbortSignal): Promise<StoryContent | null> {
    const { data, error } = await this.supabase.client
      .from('story_pages')
      .select(
        'title_lines,closing_lines,hero_image_url,hero_alt,story_sections(section_key,sort_order,layout,label,title_lines,body,note,images,cta_label,cta_route)',
      )
      .eq('locale', language)
      .eq('is_published', true)
      .eq('story_sections.is_published', true)
      .abortSignal(signal)
      .maybeSingle();
    if (error) throw new Error('Unable to load Our Story.');
    const content: unknown = data;
    return content === null ? null : parseStoryContent(content);
  }
}

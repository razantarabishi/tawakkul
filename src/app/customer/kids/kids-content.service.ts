import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from '../../shared/services/language.service';
import { KidsContent, parseKidsContent } from './kids-content';

@Injectable()
export class KidsContentService {
  private readonly supabase = inject(SupabaseService);

  async load(language: AppLanguage, signal: AbortSignal): Promise<KidsContent | null> {
    const { data, error } = await this.supabase.client
      .from('kids_pages')
      .select(
        'title,intro,inspiration,story,story_detail,story_note,coordinated,side_by_side,coordinated_detail,hero_image_url,hero_alt,editorial_first_image_url,editorial_first_alt,editorial_second_image_url,editorial_second_alt',
      )
      .eq('locale', language)
      .eq('is_published', true)
      .abortSignal(signal)
      .maybeSingle();
    if (error) throw new Error('Unable to load Tawakkul Kids.');
    const content: unknown = data;
    return content === null ? null : parseKidsContent(content);
  }
}

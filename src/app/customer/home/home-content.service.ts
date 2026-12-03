import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from '../../shared/services/language.service';
import { HomeContent, parseHomeContent } from './home-content';

@Injectable()
export class HomeContentService {
  private readonly client = inject(SupabaseService).client;
  async load(language: AppLanguage, signal: AbortSignal): Promise<HomeContent | null> {
    const { data, error } = await this.client
      .rpc('get_home_page', { p_locale: language })
      .abortSignal(signal);
    if (error) throw new Error('Unable to load the home page.');
    const value: unknown = data;
    return value === null ? null : parseHomeContent(value);
  }
}

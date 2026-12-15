import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { StorefrontCache } from '../../shared/services/storefront-cache';
import { AppLanguage } from '../../shared/services/language.service';
import { HomeContent, parseHomeContent } from './home-content';

@Injectable()
export class HomeContentService {
  private readonly client = inject(SupabaseService).client;
  private readonly cache = inject(StorefrontCache);
  async load(language: AppLanguage, signal: AbortSignal): Promise<HomeContent | null> {
    const value = await this.cache.read(
      'home:' + language,
      async (sharedSignal) => {
        const { data, error } = await this.client
          .rpc('get_home_page', { p_locale: language })
          .abortSignal(sharedSignal);
        if (error) throw new Error('Unable to load the home page.');
        const value: unknown = data;
        if (value !== null) parseHomeContent(value);
        return value;
      },
      signal,
    );
    return value === null ? null : parseHomeContent(value);
  }
}

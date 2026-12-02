import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from '../../shared/services/language.service';
import { CatalogPage, CatalogSelection, CatalogSort, parseCatalogPage } from './catalog';

@Injectable()
export class CatalogService {
  private readonly client = inject(SupabaseService).client;

  async load(
    language: AppLanguage,
    selection: CatalogSelection,
    sort: CatalogSort,
    page: number,
    signal: AbortSignal,
  ): Promise<CatalogPage | null> {
    const { data, error } = await this.client
      .rpc('get_new_arrivals', {
        p_locale: language,
        p_filters: selection,
        p_sort: sort,
        p_page: page,
      })
      .abortSignal(signal);
    if (error) throw new Error('Unable to load New Arrivals.');
    const value: unknown = data;
    return value === null ? null : parseCatalogPage(value);
  }
}

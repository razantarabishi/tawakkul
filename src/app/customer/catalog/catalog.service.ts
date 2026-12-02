import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from '../../shared/services/language.service';
import { CatalogPage, CatalogSelection, CatalogSort, parseCatalogPage } from './catalog';
import {
  CatalogPromo,
  CollectionsContent,
  ProductDetail,
  parseCollections,
  parseProductDetail,
  parsePromos,
} from './catalog-content';
@Injectable()
export class CatalogService {
  private readonly client = inject(SupabaseService).client;
  async load(
    slug: string,
    language: AppLanguage,
    selection: CatalogSelection,
    sort: CatalogSort,
    page: number,
    signal: AbortSignal,
  ): Promise<CatalogPage | null> {
    const args = { p_locale: language, p_filters: selection, p_sort: sort, p_page: page };
    const value = await this.request(
      slug === 'new-arrivals' ? 'get_new_arrivals' : 'get_catalog',
      slug === 'new-arrivals' ? args : { ...args, p_slug: slug },
      signal,
    );
    return value === null ? null : parseCatalogPage(value);
  }
  async collections(
    language: AppLanguage,
    signal: AbortSignal,
  ): Promise<CollectionsContent | null> {
    const value = await this.request('get_collections_page', { p_locale: language }, signal);
    return value === null ? null : parseCollections(value);
  }
  async product(
    reference: string,
    language: AppLanguage,
    signal: AbortSignal,
  ): Promise<ProductDetail | null> {
    const value = await this.request(
      'get_product_detail',
      { p_reference: reference, p_locale: language },
      signal,
    );
    return value === null ? null : parseProductDetail(value);
  }
  async navigation(language: AppLanguage, signal: AbortSignal): Promise<readonly CatalogPromo[]> {
    return parsePromos(
      await this.request('get_storefront_navigation', { p_locale: language }, signal),
    );
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<unknown> {
    const { data, error } = await this.client.rpc(name, args).abortSignal(signal);
    if (error) throw new Error('Unable to load storefront content.');
    return data;
  }
}

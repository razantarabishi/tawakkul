import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { StorefrontCache } from '../../shared/services/storefront-cache';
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
  private readonly cache = inject(StorefrontCache);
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
      parseCatalogPage,
    );
    return value === null ? null : parseCatalogPage(value);
  }
  async collections(
    language: AppLanguage,
    signal: AbortSignal,
  ): Promise<CollectionsContent | null> {
    const value = await this.request(
      'get_collections_page',
      { p_locale: language },
      signal,
      parseCollections,
    );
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
      parseProductDetail,
    );
    return value === null ? null : parseProductDetail(value);
  }
  async navigation(language: AppLanguage, signal: AbortSignal): Promise<readonly CatalogPromo[]> {
    return parsePromos(
      await this.request('get_storefront_navigation', { p_locale: language }, signal, parsePromos),
    );
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
    validate: (value: unknown) => unknown,
  ): Promise<unknown> {
    return this.cache.read(
      name + ':' + JSON.stringify(args),
      async (sharedSignal) => {
        const { data, error } = await this.client.rpc(name, args).abortSignal(sharedSignal);
        if (error) throw new Error('Unable to load storefront content.');
        const value: unknown = data;
        if (value !== null) validate(value);
        return value;
      },
      signal,
    );
  }
}

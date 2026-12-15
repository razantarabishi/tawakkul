import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { StorefrontCache } from '../../shared/services/storefront-cache';
import { AppLanguage } from '../../shared/services/language.service';
import { categoryRoute, categoryScope, categoryTrail } from './category-navigation';
import {
  CatalogCategory,
  CatalogPage,
  CatalogSelection,
  CatalogSort,
  parseCatalogPage,
  parseCategories,
  array,
} from './catalog';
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
  async categories(signal: AbortSignal): Promise<readonly CatalogCategory[]> {
    const value = await this.cache.read(
      'storefront:categories',
      async (sharedSignal) => {
        const rows: unknown[] = [];
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await this.client
            .from('categories')
            .select('id,parent_id,name,slug,description,image_url')
            .eq('is_active', true)
            .order('sort_order')
            .order('id')
            .range(offset, offset + 999)
            .abortSignal(sharedSignal);
          if (error) throw new Error('Unable to load storefront categories.');
          const batch = array(data);
          rows.push(...batch);
          if (batch.length < 1000) break;
        }
        parseCategories(rows);
        return rows;
      },
      signal,
    );
    return parseCategories(value);
  }
  async load(
    slug: string,
    language: AppLanguage,
    selection: CatalogSelection,
    sort: CatalogSort,
    page: number,
    signal: AbortSignal,
    categoryPath: readonly string[] = [],
  ): Promise<CatalogPage | null> {
    if (categoryPath.length) {
      const categories = await this.categories(signal);
      const route = '/shop/' + categoryPath.join('/');
      const category = categories.find((item) => categoryRoute(item, categories) === route);
      if (!category) return null;
      const scope = categoryScope(category, categories);
      const selected = selection.category.filter((id) => scope.includes(id));
      const data = await this.load(
        'shop',
        language,
        {
          ...selection,
          category: selected.length ? selected : scope,
        },
        sort,
        page,
        signal,
      );
      if (!data) return null;
      return {
        ...data,
        title: category.name,
        description: category.description,
        eyebrow: categories.find((item) => item.id === category.parentId)?.name ?? data.eyebrow,
        heroUrl: category.imageUrl,
        heroAlt: category.name,
        seoTitle: category.name,
        seoDescription: category.description,
        editorial: '',
        campaignImages: [],
        categoryTrail: categoryTrail(category, categories)
          .slice(0, -1)
          .map((item) => ({
            label: item.name,
            route: categoryRoute(item, categories),
          })),
        filters: data.filters
          .map((group) =>
            group.kind === 'category'
              ? {
                  ...group,
                  options: group.options.filter(
                    (option) => scope.includes(option.value) && option.value !== category.id,
                  ),
                }
              : group,
          )
          .filter((group) => group.options.length > 0),
      };
    }
    const args = {
      p_locale: language,
      p_filters: { ...selection, _page_size: 10 },
      p_sort: sort,
      p_page: page,
    };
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

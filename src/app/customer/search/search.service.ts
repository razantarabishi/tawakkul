import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from '../../shared/services/language.service';
import { array, number, record, text, url } from '../catalog/catalog';
import { CatalogService } from '../catalog/catalog.service';
import { categoryScope } from '../catalog/category-navigation';

export interface SearchPreviewItem {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly priceText: string;
  readonly priceVaries: boolean;
  readonly route: string;
}

export interface SearchResults {
  readonly items: readonly SearchPreviewItem[];
  readonly total: number;
}

@Injectable()
export class SearchService {
  private readonly client = inject(SupabaseService).client;
  private readonly catalog = inject(CatalogService);

  async search(
    term: string,
    language: AppLanguage,
    page: number,
    signal: AbortSignal,
  ): Promise<SearchResults> {
    const pageSize = term ? 12 : 4;
    const categories = await this.catalog.categories(signal);
    if (!categories.length) return { items: [], total: 0 };
    let query = this.client
      .from('products')
      .select('id,slug,name,currency,image_url,product_variants!inner(price)', { count: 'exact' })
      .eq('is_published', true)
      .in(
        'category_id',
        categories.map((category) => category.id),
      )
      .eq('product_variants.is_published', true);
    if (term) {
      // Quote PostgREST values and treat wildcard characters as literal input.
      const pattern =
        '"%' +
        term
          .replace(/[\\%_]/g, '\\$&')
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"') +
        '%"';
      const categoryIds = [
        ...new Set(
          categories
            .filter((category) =>
              category.name.toLocaleLowerCase().includes(term.toLocaleLowerCase()),
            )
            .flatMap((category) => categoryScope(category, categories)),
        ),
      ];
      query = query.or(
        [
          'name->>en.ilike.' + pattern,
          'name->>ar.ilike.' + pattern,
          'slug.ilike.' + pattern,
          ...(categoryIds.length ? ['category_id.in.(' + categoryIds.join(',') + ')'] : []),
        ].join(','),
      );
    }
    const { data, error, count } = await query
      .order('featured_order')
      .order('id')
      .range((page - 1) * pageSize, page * pageSize - 1)
      .abortSignal(signal);
    if (error) throw new Error('Unable to search products.');
    return {
      total: count ?? 0,
      items: array(data).map((value) => {
        const row = record(value);
        const names = record(row['name']);
        const prices = array(row['product_variants']).map((variant) =>
          number(record(variant)['price']),
        );
        return {
          id: text(row['id']),
          name: text(names[language] || names['en']),
          imageUrl: url(row['image_url']),
          route: '/product/' + text(row['slug']),
          priceVaries: new Set(prices).size > 1,
          priceText: new Intl.NumberFormat(language, {
            style: 'currency',
            currency: text(row['currency']),
          }).format(Math.min(...prices)),
        };
      }),
    };
  }
}

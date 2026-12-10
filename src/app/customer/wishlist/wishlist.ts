import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  resource,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../core/services/auth';
import { SupabaseService } from '../../core/services/supabase';
import { LanguageService } from '../../shared/services/language.service';
import {
  array,
  CatalogProduct,
  number,
  parseCatalogProduct,
  record,
  text,
} from '../catalog/catalog';
import { ProductCard } from '../catalog/product-card/product-card';
import { WishlistState } from './wishlist-state';
import { ProductQuickView } from '../catalog/product-quick-view/product-quick-view';

@Component({
  selector: 'app-wishlist',
  imports: [RouterLink, TranslatePipe, ProductCard, ProductQuickView],
  templateUrl: './wishlist.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Wishlist {
  readonly withinAccount = input(false);
  protected readonly wishlist = inject(WishlistState);
  private readonly auth = inject(AuthService);
  private readonly client = inject(SupabaseService).client;
  private readonly language = inject(LanguageService);
  protected readonly page = signal(1);
  protected readonly selected = signal<CatalogProduct | null>(null);
  private readonly userId = computed(() => this.auth.user()?.id);
  protected readonly saved = resource({
    params: () =>
      this.userId()
        ? {
            userId: this.userId(),
            locale: this.language.language(),
            page: this.page(),
            revision: this.wishlist.revision(),
          }
        : undefined,
    loader: async ({ params, abortSignal }) => {
      const { data, error } = await this.client
        .rpc('get_wishlist_products', { p_locale: params.locale, p_page: params.page })
        .abortSignal(abortSignal);
      if (error) throw new Error('Wishlist unavailable');
      const value = record(data);
      return {
        total: number(value['total']),
        items: array(value['items']).map((item) => {
          const row = record(item);
          return {
            id: text(row['id']),
            product: row['product'] === null ? null : parseCatalogProduct(row['product']),
          };
        }),
      };
    },
  });
  protected readonly totalPages = computed(() =>
    this.saved.hasValue() ? Math.max(1, Math.ceil(this.saved.value().total / 12)) : 1,
  );
  protected readonly previousPage = (value: number) => Math.max(1, value - 1);
  protected readonly nextPage = (value: number) => value + 1;
  constructor() {
    effect(() => {
      if (!this.saved.isLoading() && this.saved.hasValue() && this.page() > this.totalPages())
        this.page.set(this.totalPages());
    });
  }
}

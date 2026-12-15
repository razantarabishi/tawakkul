import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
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
  imports: [Pagination, RouterLink, TranslatePipe, ProductCard, ProductQuickView],
  templateUrl: './wishlist.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Wishlist {
  readonly withinAccount = input(false);
  protected readonly wishlist = inject(WishlistState);
  private readonly auth = inject(AuthService);
  private readonly language = inject(LanguageService);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);
  protected readonly selected = signal<CatalogProduct | null>(null);
  private readonly userId = computed(() => this.auth.user()?.id);
  protected readonly saved = resource({
    params: () =>
      this.userId()
        ? {
            userId: this.userId(),
            locale: this.language.language(),
            page: this.page(),
            pageSize: this.pageSize(),
            revision: this.wishlist.revision(),
          }
        : undefined,
    loader: async ({ params, abortSignal }) => {
      const value = record(
        await this.wishlist.loadPage(params.locale, params.page, params.pageSize, abortSignal),
      );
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
    this.saved.hasValue() ? Math.max(1, Math.ceil(this.saved.value().total / this.pageSize())) : 1,
  );
  protected changePage(event: PaginationChange): void {
    this.pageSize.set(event.pageSize);
    this.page.set(event.page);
  }

  constructor() {
    effect(() => {
      if (!this.saved.isLoading() && this.saved.hasValue() && this.page() > this.totalPages())
        this.page.set(this.totalPages());
    });
  }
}

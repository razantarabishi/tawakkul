import { TableSearch } from '../../../shared/components/table-search/table-search';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { TableModule } from 'primeng/table';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { Pagination, PaginationChange } from '../../../shared/components/pagination/pagination';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { LanguageService } from '../../../shared/services/language.service';
import { ImagePlaceholder } from '../../../shared/components/image-placeholder/image-placeholder';
import { ProductsService } from '../products.service';
import {
  DISPLAY_CURRENCY,
  DisplayCurrency,
} from '../../../shared/services/display-currency.service';
import { LocalizedText } from '../product.model';

@Component({
  selector: 'app-product-list',
  imports: [
    TableSearch,
    TranslatePipe,
    RouterLink,
    FormFields,
    Pagination,
    TableModule,
    ImagePlaceholder,
  ],
  providers: [ProductsService],
  templateUrl: './product-list.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductList {
  protected readonly language = inject(LanguageService);
  private readonly service = inject(ProductsService);
  private readonly currency = inject(DisplayCurrency);
  private readonly route = inject(ActivatedRoute);
  private readonly routeParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly initialSearch = (this.route.snapshot.queryParamMap.get('q') ?? '')
    .trim()
    .slice(0, 120);
  protected readonly search = new FormControl(this.initialSearch, { nonNullable: true });
  protected readonly status = new FormControl('all', { nonNullable: true });
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'products-search',
      labelKey: 'ADMIN.PRODUCT_EDITOR.SEARCH',
      placeholderKey: 'ADMIN.PRODUCT_EDITOR.SEARCH',
      control: this.search,
      type: 'search',
      maxLength: 120,
      hideLabel: true,
      icon: 'pi-search',
    },
  ];
  protected readonly statusFields: readonly FormField[] = [
    {
      kind: 'select',
      id: 'products-status',
      labelKey: 'ADMIN.PRODUCT_EDITOR.STATUS',
      control: this.status,
      hideLabel: true,
      options: ['all', 'published', 'draft'].map((value) => ({
        value,
        label: 'ADMIN.PRODUCT_EDITOR.' + value.toUpperCase(),
      })),
    },
  ];
  protected readonly query = signal({
    search: this.initialSearch,
    status: 'all',
    page: 1,
    size: 10,
  });
  protected readonly content = resource({
    params: () => this.query(),
    loader: ({ params, abortSignal }) =>
      this.service.list(params.search, params.status, params.page, params.size, abortSignal),
  });
  protected readonly data = computed(() => (this.content.hasValue() ? this.content.value() : null));
  protected readonly rows = computed(() => this.data()?.items ?? []);
  protected readonly totalItems = signal(0);
  constructor() {
    effect(() => {
      const search = (this.routeParams().get('q') ?? '').trim().slice(0, 120);
      untracked(() => {
        if (search !== this.search.value) {
          this.search.setValue(search, { emitEvent: false });
          this.status.setValue('all', { emitEvent: false });
          this.query.update((q) => ({ ...q, search, status: 'all', page: 1 }));
        }
      });
    });
    effect(() => {
      if (this.content.hasValue()) this.totalItems.set(this.content.value().total);
    });
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) =>
        this.query.update((q) => ({ ...q, search: search.trim().slice(0, 120), page: 1 })),
      );
    this.status.valueChanges.pipe(takeUntilDestroyed()).subscribe((status) => {
      if (['all', 'published', 'draft'].includes(status))
        this.query.update((q) => ({ ...q, status, page: 1 }));
    });
  }
  protected changePage(event: PaginationChange): void {
    const size = event.pageSize;
    if (![10, 20, 50].includes(size)) return;
    const page = event.page;
    this.query.update((q) => (q.page === page && q.size === size ? q : { ...q, page, size }));
  }
  protected label(value: LocalizedText): string {
    return value[this.language.language()] || value.en;
  }
  protected money(value: number | null, currency: string): string {
    return value === null
      ? '—'
      : new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
          value,
        );
  }
  /** Display-only euro price, converted with the store's saved rate. */
  protected euro(value: number | null, currency: string): string {
    const rate = this.currency.rate(currency, DISPLAY_CURRENCY);
    return rate === null || value === null ? '—' : this.money(value * rate, DISPLAY_CURRENCY);
  }
  protected date(value: string): string {
    return new Intl.DateTimeFormat(this.language.language(), { dateStyle: 'medium' }).format(
      new Date(value),
    );
  }
}

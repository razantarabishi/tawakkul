import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { DrawerModule } from 'primeng/drawer';
import { DialogModule } from 'primeng/dialog';
import { AutoFocus } from 'primeng/autofocus';
import { CdkMenuModule } from '@angular/cdk/menu';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { Dir } from '@angular/cdk/bidi';
import { LanguageService } from '../../shared/services/language.service';
import {
  CatalogPage,
  CatalogProduct,
  CatalogSelection,
  FILTER_KINDS,
  FilterKind,
  isCatalogSort,
} from '../catalog/catalog';
import { CatalogService } from '../catalog/catalog.service';
import { CatalogFilters } from '../catalog/catalog-filters/catalog-filters';
import { ProductCard } from '../catalog/product-card/product-card';

@Component({
  selector: 'app-new-arrivals',
  imports: [
    RouterLink,
    TranslatePipe,
    DrawerModule,
    DialogModule,
    AutoFocus,
    CdkMenuModule,
    Dir,
    CatalogFilters,
    ProductCard,
  ],
  templateUrl: './new-arrivals.html',
  providers: [CatalogService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewArrivals {
  protected readonly language = inject(LanguageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(CatalogService);
  private readonly document = inject(DOCUMENT);
  private readonly filterTrigger = viewChild<ElementRef<HTMLButtonElement>>('filterTrigger');
  private previewTrigger: HTMLElement | null = null;
  protected readonly drawerAttributes = {
    root: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'catalog-filters-title' },
  };
  protected readonly previewAttributes = {
    title: { class: 'sr-only' },
    header: { class: 'sticky top-0 z-10 !bg-white !px-5 !py-4 sm:!px-8' },
    content: { class: '!px-5 !pb-8 sm:!px-8' },
  };
  protected readonly sortMenuPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top' },
  ];
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected readonly selection = computed<CatalogSelection>(() => ({
    category: this.values('category'),
    size: this.values('size'),
    color: this.values('color'),
    price: this.values('price'),
    availability: this.values('availability'),
  }));
  protected readonly sort = computed(() => {
    const value = this.query().get('sort') ?? 'featured';
    return isCatalogSort(value) ? value : 'featured';
  });
  protected readonly page = computed(() => {
    const page = Number(this.query().get('page') ?? 1);
    return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 100000) : 1;
  });
  protected readonly catalog = resource({
    params: () => ({
      language: this.language.language(),
      selection: this.selection(),
      sort: this.sort(),
      page: this.page(),
    }),
    loader: ({ params, abortSignal }) =>
      this.service.load(params.language, params.selection, params.sort, params.page, abortSignal),
  });
  private readonly previous = signal<{ language: string; data: CatalogPage } | null>(null);
  protected readonly content = computed(() => {
    if (this.catalog.hasValue()) return this.catalog.value();
    const previous = this.previous();
    return previous?.language === this.language.language() ? previous.data : null;
  });
  protected readonly desktopFilters = signal(true);
  protected readonly mobileFilters = signal(false);
  protected readonly preview = signal<CatalogProduct | null>(null);
  protected readonly selectedSort = computed(() => {
    const sorts = this.content()?.sorts ?? [];
    return sorts.some((option) => option.value === this.sort())
      ? this.sort()
      : (sorts[0]?.value ?? 'featured');
  });
  protected readonly selectedSortLabel = computed(
    () => this.content()?.sorts.find((option) => option.value === this.selectedSort())?.label ?? '',
  );
  protected readonly placeholders = [0, 1, 2, 3, 4, 5];
  protected readonly selectedCount = computed(() =>
    FILTER_KINDS.reduce((count, kind) => count + this.selection()[kind].length, 0),
  );
  protected readonly chips = computed(
    () =>
      this.content()?.filters.flatMap((group) =>
        group.options
          .filter((option) => this.selection()[group.kind].includes(option.value))
          .map((option) => ({ ...option, kind: group.kind, id: group.kind + option.value })),
      ) ?? [],
  );
  protected readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.content()?.total ?? 0) / (this.content()?.pageSize ?? 12))),
  );
  protected readonly previewPrice = computed(() => {
    const product = this.preview();
    return product
      ? new Intl.NumberFormat(this.language.language(), {
          style: 'currency',
          currency: product.currency,
        }).format(product.price)
      : '';
  });

  constructor() {
    effect(() => {
      if (this.catalog.hasValue()) {
        const data = this.catalog.value();
        this.previous.set(data ? { language: this.language.language(), data } : null);
      }
    });
  }

  protected toggleDesktopFilters(): void {
    this.desktopFilters.update((value) => !value);
  }

  protected restoreFilterFocus(): void {
    this.filterTrigger()?.nativeElement.focus({ preventScroll: true });
  }

  protected openPreview(product: CatalogProduct): void {
    const active = this.document.activeElement;
    this.previewTrigger = active instanceof HTMLElement ? active : null;
    this.preview.set(product);
  }

  protected restorePreviewFocus(): void {
    this.previewTrigger?.focus({ preventScroll: true });
    this.previewTrigger = null;
  }

  protected toggleFilter(change: { kind: FilterKind; value: string }): void {
    const values = this.selection()[change.kind];
    const next = values.includes(change.value)
      ? values.filter((value) => value !== change.value)
      : [...values, change.value];
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParamsHandling: 'merge',
      queryParams: { [change.kind]: next.length ? next : null, page: null },
    });
  }

  protected clearFilters(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParamsHandling: 'merge',
      queryParams: {
        category: null,
        size: null,
        color: null,
        price: null,
        availability: null,
        page: null,
      },
    });
  }

  protected changeSort(value: string): void {
    if (isCatalogSort(value))
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParamsHandling: 'merge',
        queryParams: { sort: value, page: null },
      });
  }

  private values(kind: FilterKind): readonly string[] {
    return [
      ...new Set(
        this.query()
          .getAll(kind)
          .filter((value) => /^[a-zA-Z0-9_-]{1,64}$/.test(value)),
      ),
    ].slice(0, 100);
  }
}

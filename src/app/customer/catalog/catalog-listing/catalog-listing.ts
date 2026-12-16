import {
  ChangeDetectionStrategy,
  DestroyRef,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  untracked,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { DrawerModule } from 'primeng/drawer';
import { AutoFocus } from 'primeng/autofocus';
import { CdkMenuModule } from '@angular/cdk/menu';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { Dir } from '@angular/cdk/bidi';
import { LanguageService } from '../../../shared/services/language.service';
import {
  CatalogPage,
  CatalogProduct,
  CatalogSelection,
  CatalogSort,
  EMPTY_SELECTION,
  FILTER_KINDS,
  FilterKind,
  isCatalogSort,
} from '../catalog';
import { CatalogService } from '../catalog.service';
import { CatalogFilters } from '../catalog-filters/catalog-filters';
import { CatalogListingConfig } from '../catalog-pages';
import { ProductQuickView } from '../product-quick-view/product-quick-view';
import { ProductCard } from '../product-card/product-card';

@Component({
  selector: 'app-catalog-listing',
  imports: [
    RouterLink,
    TranslatePipe,
    DrawerModule,
    AutoFocus,
    CdkMenuModule,
    Dir,
    CatalogFilters,
    ProductCard,
    ProductQuickView,
  ],
  templateUrl: './catalog-listing.html',
  providers: [CatalogService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogListing {
  readonly config = input.required<CatalogListingConfig>();
  private readonly listingKey = computed(
    () => this.config().slug + ':' + (this.config().categoryPath ?? []).join('/'),
  );
  protected readonly language = inject(LanguageService);
  private readonly service = inject(CatalogService);
  private readonly route = inject(ActivatedRoute);
  private readonly routeQuery = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly document = inject(DOCUMENT);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly filterTrigger = viewChild<ElementRef<HTMLButtonElement>>('filterTrigger');
  private previewTrigger: HTMLElement | null = null;
  protected readonly drawerAttributes = {
    root: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'catalog-filters-title' },
  };
  protected readonly sortMenuPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top' },
  ];
  protected readonly selection = signal<CatalogSelection>(EMPTY_SELECTION);
  protected readonly sort = signal<CatalogSort>('featured');
  protected readonly page = signal(1);
  private readonly queryKey = computed(() =>
    JSON.stringify({
      listing: this.listingKey(),
      language: this.language.language(),
      selection: this.selection(),
      sort: this.sort(),
    }),
  );
  private readonly previous = signal<{ key: string; page: number; data: CatalogPage } | null>(null);
  protected readonly catalog = resource({
    params: () => ({
      key: this.queryKey(),
      slug: this.config().slug,
      language: this.language.language(),
      selection: this.selection(),
      sort: this.sort(),
      page: this.page(),
      categoryPath: this.config().categoryPath,
    }),
    loader: async ({ params, abortSignal }) => {
      const previous = untracked(this.previous);
      const data = await this.service.load(
        params.slug,
        params.language,
        params.selection,
        params.sort,
        params.page,
        abortSignal,
        params.categoryPath,
      );
      abortSignal.throwIfAborted();
      if (!data || params.page === 1) return data;
      if (previous?.key !== params.key || previous.page !== params.page - 1)
        throw new Error('Unable to append catalog page.');
      const ids = new Set(previous.data.products.map((product) => product.id));
      return {
        ...data,
        products: [
          ...previous.data.products,
          ...data.products.filter((product) => !ids.has(product.id)),
        ],
      };
    },
  });
  protected readonly content = computed(() => {
    if (this.catalog.hasValue()) return this.catalog.value();
    const previous = this.previous();
    return previous?.key === this.queryKey() ? previous.data : null;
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
  protected readonly hasMore = computed(() => {
    const data = this.content();
    return !!data && this.page() < Math.ceil(data.total / data.pageSize);
  });

  constructor() {
    const originalTitle = this.title.getTitle();
    const originalDescription = this.meta.getTag('name="description"')?.content;
    effect(() => {
      const page = this.content();
      this.title.setTitle(page?.seoTitle || originalTitle);
      if (page?.seoDescription)
        this.meta.updateTag({ name: 'description', content: page.seoDescription });
      else if (originalDescription !== undefined)
        this.meta.updateTag({ name: 'description', content: originalDescription });
      else this.meta.removeTag('name="description"');
    });
    inject(DestroyRef).onDestroy(() => {
      this.title.setTitle(originalTitle);
      if (originalDescription !== undefined)
        this.meta.updateTag({ name: 'description', content: originalDescription });
      else this.meta.removeTag('name="description"');
    });
    effect(() => {
      this.listingKey();
      this.language.language();
      const categories = this.routeQuery()
        .getAll('category')
        .filter((value) =>
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
        );
      untracked(() => {
        this.selection.set({ ...EMPTY_SELECTION, category: [...new Set(categories)] });
        this.sort.set('featured');
        this.page.set(1);
        this.previous.set(null);
        this.preview.set(null);
        this.mobileFilters.set(false);
      });
    });
    effect(() => {
      if (this.catalog.hasValue()) {
        const data = this.catalog.value();
        this.previous.set(
          data ? { key: this.queryKey(), page: this.page(), data } : null,
        );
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
    this.selection.update((selection) => ({ ...selection, [change.kind]: next }));
    this.page.set(1);
  }

  protected clearFilters(): void {
    this.selection.set(EMPTY_SELECTION);
    this.page.set(1);
  }

  protected changeSort(value: string): void {
    if (isCatalogSort(value)) {
      this.sort.set(value);
      this.page.set(1);
    }
  }

  protected loadMore(): void {
    if (!this.catalog.isLoading() && !this.catalog.error() && this.hasMore()) {
      this.page.update((page) => page + 1);
    }
  }
}

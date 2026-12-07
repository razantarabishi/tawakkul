import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { TableLazyLoadEvent, TableModule } from 'primeng/table';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { LanguageService } from '../../../shared/services/language.service';
import { ImagePlaceholder } from '../../../shared/components/image-placeholder/image-placeholder';
import { ProductsService } from '../products.service';
import { LocalizedText } from '../product.model';

@Component({
  selector: 'app-product-list',
  imports: [TranslatePipe, RouterLink, ReactiveFormsModule, TableModule, ImagePlaceholder],
  providers: [ProductsService],
  templateUrl: './product-list.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductList {
  protected readonly language = inject(LanguageService);
  private readonly service = inject(ProductsService);
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly query = signal({ search: '', status: 'all', page: 1, size: 10 });
  protected readonly content = resource({
    params: () => this.query(),
    loader: ({ params, abortSignal }) =>
      this.service.list(params.search, params.status, params.page, params.size, abortSignal),
  });
  protected readonly data = computed(() => (this.content.hasValue() ? this.content.value() : null));
  protected readonly rows = computed(() => this.data()?.items ?? []);
  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) =>
        this.query.update((q) => ({ ...q, search: search.trim().slice(0, 120), page: 1 })),
      );
  }
  protected changeStatus(event: Event): void {
    if (
      event.target instanceof HTMLSelectElement &&
      ['all', 'published', 'draft'].includes(event.target.value)
    ) {
      const status = event.target.value;
      this.query.update((q) => ({ ...q, status, page: 1 }));
    }
  }
  protected changePage(event: TableLazyLoadEvent): void {
    const size = event.rows ?? 10;
    if (![10, 20, 50].includes(size)) return;
    const page = Math.floor((event.first ?? 0) / size) + 1;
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
  protected date(value: string): string {
    return new Intl.DateTimeFormat(this.language.language(), { dateStyle: 'medium' }).format(
      new Date(value),
    );
  }
}

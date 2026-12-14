import { TableSearch } from '../../shared/components/table-search/table-search';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  resource,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { TableModule } from 'primeng/table';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { LanguageService } from '../../shared/services/language.service';
import { AdminCounts } from '../shared/services/admin-counts';
import { CustomersService } from './customers.service';

@Component({
  selector: 'app-customers',
  imports: [TableSearch, TranslatePipe, TableModule, FormFields, Pagination],
  providers: [CustomersService],
  templateUrl: './customers.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Customers {
  private readonly service = inject(CustomersService);
  private readonly counts = inject(AdminCounts);
  protected readonly language = inject(LanguageService);
  private readonly search = new FormControl('', { nonNullable: true });
  private readonly status = new FormControl('all', { nonNullable: true });
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'customers-search',
      control: this.search,
      labelKey: 'ADMIN.CUSTOMER_LIST.SEARCH',
      placeholderKey: 'ADMIN.CUSTOMER_LIST.SEARCH',
      type: 'search',
      maxLength: 120,
      hideLabel: true,
      icon: 'pi-search',
    },
  ];
  protected readonly statusFields: readonly FormField[] = [
    {
      kind: 'select',
      id: 'customers-status',
      control: this.status,
      labelKey: 'ADMIN.CUSTOMER_LIST.STATUS',
      hideLabel: true,
      options: ['all', 'confirmed', 'pending'].map((value) => ({
        value,
        label: 'ADMIN.CUSTOMER_LIST.' + value.toUpperCase(),
      })),
    },
  ];
  protected readonly query = signal({ search: '', status: 'all', page: 1, size: 10 });
  protected readonly content = resource({
    params: () => this.query(),
    loader: ({ params, abortSignal }) =>
      this.service.list(params.search, params.status, params.page, params.size, abortSignal),
  });
  protected readonly rows = computed(() =>
    this.content.hasValue() ? this.content.value().items : [],
  );
  protected readonly totalItems = signal(0);

  constructor() {
    effect(() => {
      if (this.content.hasValue()) this.totalItems.set(this.content.value().total);
    });
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) =>
        this.query.update((q) => ({
          ...q,
          search: search.trim().slice(0, 120),
          page: 1,
        })),
      );
    this.status.valueChanges.pipe(takeUntilDestroyed()).subscribe((status) => {
      if (['all', 'confirmed', 'pending'].includes(status)) {
        this.query.update((q) => ({ ...q, status, page: 1 }));
      }
    });
  }

  protected refresh(): void {
    this.content.reload();
    this.counts.refresh();
  }

  protected changePage(event: PaginationChange): void {
    if (![10, 20, 50].includes(event.pageSize)) return;
    this.query.update((q) => ({ ...q, page: event.page, size: event.pageSize }));
  }

  protected date(value: string | null): string {
    return value
      ? new Intl.DateTimeFormat(this.language.language(), {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(value))
      : '—';
  }
}

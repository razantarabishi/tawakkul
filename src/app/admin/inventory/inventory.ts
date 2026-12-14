import { TableSearch } from '../../shared/components/table-search/table-search';
import { DOCUMENT } from '@angular/common';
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
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Dialog } from 'primeng/dialog';
import { Popover } from 'primeng/popover';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { InventoryData, InventoryQuery, InventoryRow, InventoryText } from './inventory.model';
import { InventoryError, InventoryService } from './inventory.service';
import { AdminPdf } from '../shared/services/admin-pdf';

@Component({
  selector: 'app-inventory',
  imports: [
    TableSearch,
    TranslatePipe,
    ReactiveFormsModule,
    FormFields,
    Pagination,
    Dialog,
    Popover,
  ],
  providers: [InventoryService],
  templateUrl: './inventory.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Inventory {
  private readonly service = inject(InventoryService);
  protected readonly pdf = inject(AdminPdf);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly translate = inject(TranslateService);
  private readonly notifications = inject(NotificationService);
  protected readonly language = inject(LanguageService);
  protected readonly query = signal<InventoryQuery>({
    view: 'overview',
    search: '',
    stock: 'all',
    product: '',
    staff: '',
    direction: 'all',
    sort: 'available',
    ascending: true,
    page: 1,
    size: 10,
  });
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly stock = new FormControl('all', { nonNullable: true });
  protected readonly product = new FormControl('', { nonNullable: true });
  protected readonly staff = new FormControl('', { nonNullable: true });
  protected readonly direction = new FormControl('all', { nonNullable: true });
  protected readonly content = resource({
    params: () => this.query(),
    loader: ({ params, abortSignal }) => this.service.list(params, abortSignal),
  });
  protected readonly data = signal<InventoryData | null>(null);
  private readonly localOrder = signal<{ sort: string; ascending: boolean } | null>(null);
  private readonly silentSort = signal(false);
  protected readonly order = computed(
    () => this.localOrder() ?? { sort: this.query().sort, ascending: this.query().ascending },
  );
  protected readonly rows = computed(() => {
    if (this.content.error()) return [];
    const rows = this.data()?.items ?? [];
    const order = this.localOrder();
    if (!order) return rows;
    const value = (row: InventoryRow): string | number | null => {
      switch (order.sort) {
        case 'product':
          return row.name.en;
        case 'sku':
          return row.sku;
        case 'available':
          return row.available;
        case 'reserved':
          return row.reserved;
        case 'physical':
          return row.physical;
        case 'adjustment':
          return row.delta;
        default:
          return row.updatedAt === null ? null : Date.parse(row.updatedAt);
      }
    };
    return [...rows].sort((a, b) => {
      const left = value(a),
        right = value(b);
      if (left === null && right !== null) return 1;
      if (right === null && left !== null) return -1;
      const difference =
        typeof left === 'number' && typeof right === 'number'
          ? left - right
          : typeof left === 'string' && typeof right === 'string'
            ? left.localeCompare(right, 'en')
            : 0;
      const secondary =
        difference === 0 &&
        this.query().view === 'history' &&
        a.updatedAt !== null &&
        b.updatedAt !== null
          ? Date.parse(a.updatedAt) - Date.parse(b.updatedAt)
          : 0;
      return (
        (order.ascending ? difference || secondary : -(difference || secondary)) ||
        a.id.localeCompare(b.id)
      );
    });
  });
  protected readonly loading = computed(() => this.content.isLoading() && !this.silentSort());
  protected readonly loadError = computed(() => {
    const error = this.content.error();
    return 'ADMIN.INVENTORY.' + (error instanceof InventoryError ? error.key : 'REQUEST_ERROR');
  });
  protected readonly selected = signal<readonly string[]>([]);
  protected readonly allSelected = computed(
    () => this.rows().length > 0 && this.rows().every((row) => this.selected().includes(row.id)),
  );
  protected readonly adjusting = signal<readonly InventoryRow[]>([]);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly visibleColumns = new FormControl(
    ['sku', 'reserved', 'physical', 'status', 'updated'],
    { nonNullable: true },
  );
  protected readonly columns = signal(this.visibleColumns.value);
  protected readonly columnFields: readonly FormField[] = [
    {
      kind: 'checkbox-group',
      id: 'inventory-columns',
      labelKey: 'ADMIN.INVENTORY.COLUMNS',
      control: this.visibleColumns,
      options: ['sku', 'reserved', 'physical', 'status', 'updated'].map((value) => ({
        value,
        label: 'ADMIN.INVENTORY.' + value.toUpperCase(),
      })),
    },
  ];
  protected readonly form = new FormGroup({
    mode: new FormControl('set', { nonNullable: true }),
    quantity: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(-1000000000),
      Validators.max(1000000000),
      Validators.pattern(/^-?\d+$/),
    ]),
    reason: new FormControl('count', { nonNullable: true, validators: Validators.required }),
    note: new FormControl('', { nonNullable: true, validators: Validators.maxLength(500) }),
    threshold: new FormControl<number | null>(null, [
      Validators.min(0),
      Validators.max(1000000000),
      Validators.pattern(/^\d+$/),
    ]),
    cost: new FormControl<number | null>(null, [Validators.min(0), Validators.max(9999999999.99)]),
    setCost: new FormControl(false, { nonNullable: true }),
  });
  protected readonly adjustmentFields: readonly FormField[] = [
    {
      kind: 'select',
      truncateSelection: true,
      id: 'inventory-mode',
      labelKey: 'ADMIN.INVENTORY.MODE',
      control: this.form.controls.mode,
      options: ['set', 'delta', 'reserved'].map((value) => ({
        value,
        label: 'ADMIN.INVENTORY.MODE_' + value.toUpperCase(),
      })),
    },
    {
      kind: 'number',
      id: 'inventory-quantity',
      labelKey: 'ADMIN.INVENTORY.QUANTITY',
      control: this.form.controls.quantity,
      step: 1,
      min: -1000000000,
      max: 1000000000,
    },
    {
      kind: 'select',
      truncateSelection: true,
      id: 'inventory-reason',
      labelKey: 'ADMIN.INVENTORY.REASON',
      control: this.form.controls.reason,
      options: ['count', 'received', 'returned', 'damaged', 'correction', 'reservation'].map(
        (value) => ({ value, label: 'ADMIN.INVENTORY.REASON_' + value.toUpperCase() }),
      ),
    },
    {
      kind: 'number',
      id: 'inventory-threshold',
      labelKey: 'ADMIN.INVENTORY.THRESHOLD',
      hintKey: 'ADMIN.INVENTORY.THRESHOLD_HINT',
      control: this.form.controls.threshold,
      min: 0,
      max: 1000000000,
      step: 1,
      optional: true,
    },
    {
      kind: 'checkbox',
      id: 'inventory-set-cost',
      labelKey: 'ADMIN.INVENTORY.SET_COST',
      control: this.form.controls.setCost,
    },
    {
      kind: 'number',
      id: 'inventory-cost',
      labelKey: 'ADMIN.INVENTORY.COST',
      hintKey: 'ADMIN.INVENTORY.COST_HINT',
      control: this.form.controls.cost,
      min: 0,
      max: 9999999999.99,
      step: 0.01,
      optional: true,
    },
    {
      kind: 'textarea',
      id: 'inventory-note',
      labelKey: 'ADMIN.INVENTORY.NOTE',
      control: this.form.controls.note,
      rows: 3,
      maxLength: 500,
      fullWidth: true,
      optional: true,
    },
  ];
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'inventory-search',
      labelKey: 'ADMIN.INVENTORY.SEARCH',
      placeholderKey: 'ADMIN.INVENTORY.SEARCH',
      control: this.search,
      type: 'search',
      icon: 'pi-search',
      maxLength: 120,
      hideLabel: true,
    },
  ];
  protected readonly stockFields: readonly FormField[] = [
    {
      kind: 'select',
      truncateSelection: true,
      id: 'inventory-stock',
      labelKey: 'ADMIN.INVENTORY.STOCK',
      control: this.stock,
      options: ['all', 'in', 'low', 'out', 'uncounted'].map((value) => ({
        value,
        label: 'ADMIN.INVENTORY.STOCK_' + value.toUpperCase(),
      })),
    },
  ];
  protected readonly directionFields: readonly FormField[] = [
    {
      kind: 'select',
      truncateSelection: true,
      id: 'inventory-direction',
      labelKey: 'ADMIN.INVENTORY.DIRECTION',
      control: this.direction,
      options: ['all', 'increase', 'decrease', 'initial', 'settings'].map((value) => ({
        value,
        label: 'ADMIN.INVENTORY.DIR_' + value.toUpperCase(),
      })),
    },
  ];
  protected readonly productFields = computed<readonly FormField[]>(() => [
    {
      kind: 'select',
      truncateSelection: true,
      id: 'inventory-product',
      labelKey: 'ADMIN.INVENTORY.PRODUCT',
      control: this.product,
      filter: true,
      options: [
        { value: '', label: 'ADMIN.INVENTORY.ALL_PRODUCTS' },
        ...(this.data()?.products ?? []).map((p) => ({ value: p.id, label: this.label(p.name) })),
      ],
    },
  ]);
  protected readonly staffFields = computed<readonly FormField[]>(() => [
    {
      kind: 'select',
      truncateSelection: true,
      id: 'inventory-staff',
      labelKey: 'ADMIN.INVENTORY.STAFF',
      control: this.staff,
      filter: true,
      options: [
        { value: '', label: 'ADMIN.INVENTORY.ALL_STAFF' },
        ...(this.data()?.staff ?? []).map((s) => ({ value: s.id, label: s.label })),
      ],
    },
  ]);
  protected readonly metrics = computed(() => {
    const s = this.data()?.summary;
    return s
      ? [
          { key: 'TOTAL_UNITS', value: s.physical },
          { key: 'AVAILABLE', value: s.available },
          { key: 'RESERVED', value: s.reserved },
          { key: 'LOW', value: s.low },
          { key: 'OUT', value: s.out },
        ]
      : [];
  });
  constructor() {
    effect(() => {
      if (this.content.hasValue()) {
        this.data.set(this.content.value());
        this.localOrder.set(null);
      }
      if (!this.content.isLoading()) this.silentSort.set(false);
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const view = params.get('view') ?? 'overview';
      if (['overview', 'low', 'history'].includes(view) && view !== this.query().view) {
        this.localOrder.set(null);
        this.silentSort.set(false);
        this.stock.setValue('all', { emitEvent: false });
        this.direction.setValue('all', { emitEvent: false });
        this.query.update((q) => ({
          ...q,
          view,
          stock: 'all',
          direction: 'all',
          page: 1,
          sort: view === 'history' ? 'date' : 'available',
          ascending: view !== 'history',
        }));
        this.selected.set([]);
      }
    });
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) => this.filter({ search: search.trim().slice(0, 120) }));
    this.stock.valueChanges.pipe(takeUntilDestroyed()).subscribe((stock) => this.filter({ stock }));
    this.product.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((product) => this.filter({ product }));
    this.staff.valueChanges.pipe(takeUntilDestroyed()).subscribe((staff) => this.filter({ staff }));
    this.direction.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((direction) => this.filter({ direction }));
    this.visibleColumns.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.columns.set(value));
  }
  private filter(patch: Partial<InventoryQuery>): void {
    this.selected.set([]);
    const order = this.order();
    this.localOrder.set(null);
    this.silentSort.set(false);
    this.query.update((q) => ({ ...q, ...order, ...patch, page: 1 }));
  }
  protected view(view: string): void {
    if (!this.saving())
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { view: view === 'overview' ? null : view },
        queryParamsHandling: 'merge',
      });
  }
  protected changePage(event: PaginationChange): void {
    this.selected.set([]);
    const order = this.order();
    this.localOrder.set(null);
    this.silentSort.set(false);
    this.query.update((q) => ({ ...q, ...order, page: event.page, size: event.pageSize }));
  }
  protected sort(sort: string): void {
    this.selected.set([]);
    const previous = this.order();
    const order = { sort, ascending: previous.sort === sort ? !previous.ascending : true };
    const data = this.data();
    const complete =
      !this.content.isLoading() &&
      !this.content.error() &&
      data !== null &&
      data.total === data.items.length &&
      this.query().page === 1;
    this.localOrder.set(order);
    if (complete) return;
    this.silentSort.set(true);
    this.query.update((q) => ({ ...q, ...order, page: 1 }));
  }
  protected toggle(id: string): void {
    this.selected.update((ids) =>
      ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
    );
  }
  protected selectAll(): void {
    this.selected.set(this.allSelected() ? [] : this.rows().map((row) => row.id));
  }
  protected open(row?: InventoryRow): void {
    if (this.content.isLoading() || this.saving()) return;
    const rows = row ? [row] : this.rows().filter((row) => this.selected().includes(row.id));
    if (!rows.length) return;
    this.form.reset({
      mode: rows.length === 1 ? 'set' : 'delta',
      quantity: rows.length === 1 ? rows[0].physical : null,
      reason: 'count',
      note: '',
      threshold: rows.length === 1 ? rows[0].threshold : null,
      cost: rows.length === 1 ? rows[0].cost : null,
      setCost: false,
    });
    this.error.set('');
    this.adjusting.set(rows);
  }
  protected close(): void {
    if (!this.saving()) this.adjusting.set([]);
  }
  protected async save(): Promise<void> {
    if (this.saving() || !this.adjusting().length) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    if (v.quantity === null) return;
    if (
      (v.mode !== 'delta' && v.quantity < 0) ||
      (v.mode !== 'set' && this.adjusting().some((row) => row.physical === null))
    ) {
      this.error.set('ADMIN.INVENTORY.INVALID');
      return;
    }
    // Unit cost is currency-specific. Bulk edits with mixed currencies cannot set it.
    if (v.setCost && new Set(this.adjusting().map((row) => row.currency)).size > 1) {
      this.error.set('ADMIN.INVENTORY.MIXED_CURRENCY');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.form.disable();
    try {
      await this.service.adjust(
        this.adjusting().map((row) => ({ id: row.id, version: row.version })),
        v.mode,
        v.quantity,
        v.reason,
        v.note,
        v.threshold,
        v.cost,
        v.setCost,
      );
      this.adjusting.set([]);
      this.selected.set([]);
      const order = this.order();
      this.localOrder.set(null);
      this.query.update((query) => ({ ...query, ...order }));
      this.notifications.success('ADMIN.INVENTORY.SAVED');
    } catch (error) {
      this.error.set(
        'ADMIN.INVENTORY.' + (error instanceof InventoryError ? error.key : 'REQUEST_ERROR'),
      );
    } finally {
      this.saving.set(false);
      this.form.enable();
    }
  }
  protected label(text: InventoryText): string {
    return text[this.language.language()] || text.en;
  }
  protected date(text: string | null): string {
    return text
      ? new Intl.DateTimeFormat(this.language.language(), {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(text))
      : '—';
  }
  protected money(value: number | null, currency: string): string {
    return value === null
      ? '—'
      : new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
          value,
        );
  }
  protected count(value: number | null): string {
    return value === null ? '—' : new Intl.NumberFormat(this.language.language()).format(value);
  }
  protected ariaSort(key: string): 'ascending' | 'descending' | 'none' {
    return this.order().sort === key
      ? this.order().ascending
        ? 'ascending'
        : 'descending'
      : 'none';
  }
  protected async exportPage(): Promise<void> {
    if (this.content.isLoading() || !this.rows().length) return;
    const history = this.query().view === 'history';
    const keys = history
      ? ['PRODUCT', 'VARIANT', 'SKU', 'PREVIOUS', 'ADJUSTMENT', 'NEW', 'REASON', 'STAFF', 'UPDATED']
      : ['PRODUCT', 'VARIANT', 'SKU', 'AVAILABLE', 'RESERVED', 'PHYSICAL', 'STATUS', 'UPDATED'];
    const values = this.rows().map((row) =>
      history
        ? [
            this.label(row.name),
            [row.color, row.size].filter(Boolean).join(' / '),
            row.sku,
            row.previous,
            row.delta,
            row.physical,
            this.translate.instant('ADMIN.INVENTORY.REASON_' + row.reason.toUpperCase()),
            row.staff,
            this.date(row.updatedAt),
          ]
        : [
            this.label(row.name),
            [row.color, row.size].filter(Boolean).join(' / '),
            row.sku,
            row.available,
            row.reserved,
            row.physical,
            this.translate.instant('ADMIN.INVENTORY.STOCK_' + row.status.toUpperCase()),
            this.date(row.updatedAt),
          ],
    );
    await this.pdf.download({
      filename: 'inventory-' + this.query().view + '-page-' + this.query().page + '.pdf',
      title: this.translate.instant('ADMIN.SIDEBAR.INVENTORY'),
      subtitle: this.translate.instant('ADMIN.PDF.INVENTORY_SCOPE', { page: this.query().page }),
      landscape: true,
      sections: [
        {
          columns: keys.map((key) => this.translate.instant('ADMIN.INVENTORY.' + key)),
          rows: values,
        },
      ],
    });
  }
}

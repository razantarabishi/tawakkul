import { TableSearch } from '../../shared/components/table-search/table-search';
import { CdkMenuModule } from '@angular/cdk/menu';
import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  resource,
  signal,
} from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { OrderRequest, OrderRequestItem } from '../../shared/models/order-request';
import {
  allowedRequestStatuses,
  REQUEST_STATUSES,
  RequestStatus,
} from '../../shared/models/tailoring';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { OrderRequests } from '../../shared/services/order-requests';
import { AdminPdf } from '../shared/services/admin-pdf';

@Component({
  selector: 'app-orders',
  imports: [
    TableSearch,
    CdkMenuModule,
    DatePipe,
    RouterLink,
    TranslatePipe,
    TableModule,
    DialogModule,
    FormFields,
    Pagination,
  ],
  templateUrl: './orders.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Orders {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(OrderRequests);
  protected readonly pdf = inject(AdminPdf);
  private readonly translations = inject(TranslateService);
  private readonly notifications = inject(NotificationService);
  protected readonly language = inject(LanguageService);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected readonly detailId = computed(() => this.params().get('id'));
  protected readonly page = computed(() => {
    const value = Number(this.query().get('page') ?? 1);
    return Number.isSafeInteger(value) && value >= 1 && value <= 100000 ? value : 1;
  });
  protected readonly pageSize = computed(() => {
    const value = Number(this.query().get('size') ?? 10);
    return [10, 20, 50].includes(value) ? value : 10;
  });
  private readonly searchControl = new FormControl(
    this.route.snapshot.queryParamMap.get('q') ?? '',
    { nonNullable: true },
  );
  private readonly filterControl = new FormControl(
    this.route.snapshot.queryParamMap.get('status') ?? 'all',
    { nonNullable: true },
  );
  private readonly search = toSignal(this.searchControl.valueChanges, {
    initialValue: this.searchControl.value,
  });
  private readonly filter = toSignal(this.filterControl.valueChanges, {
    initialValue: this.filterControl.value,
  });
  protected readonly listQuery = computed(() => ({
    page: this.listPage(),
    size: this.pageSize(),
    q: this.search() || null,
    status: this.filter() === 'all' ? null : this.filter(),
  }));
  protected readonly listPage = computed(() =>
    (this.query().get('q') ?? '') === this.search() &&
    (this.query().get('status') ?? 'all') === this.filter()
      ? this.page()
      : 1,
  );
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'orders-search',
      hideLabel: true,
      labelKey: 'ORDERS.SEARCH',
      placeholderKey: 'ORDERS.SEARCH_PLACEHOLDER',
      control: this.searchControl,
      type: 'search',
      maxLength: 120,
      icon: 'pi pi-search',
    },
    {
      kind: 'select',
      id: 'orders-filter',
      hideLabel: true,
      labelKey: 'ORDERS.STATUS',
      placeholderKey: 'ORDERS.STATUS',
      control: this.filterControl,
      options: [
        { value: 'all', label: 'ORDERS.ALL' },
        ...REQUEST_STATUSES.map((value) => ({ value, label: 'TAILOR.STATUS.' + value })),
        { value: 'mixed', label: 'ORDERS.MIXED' },
      ],
    },
  ];
  protected readonly data = resource({
    params: () => ({
      page: this.listPage(),
      size: this.pageSize(),
      id: this.detailId(),
      search: this.search().trim().toLocaleLowerCase(),
      status: this.filter(),
    }),
    loader: async ({ params, abortSignal }) => {
      if (params.id) {
        const order = await this.service.findOrder(
          params.id,
          abortSignal,
          Math.floor(((params.page - 1) * params.size) / 20) + 1,
        );
        return { items: order ? [order] : [], hasNext: false, total: null };
      }
      return this.service.orderPage(
        params.page,
        abortSignal,
        params.search || params.status !== 'all'
          ? (order) =>
              (params.status === 'all' || this.status(order) === params.status) &&
              `${order.reference} ${order.customer_name} ${order.phone} ${order.checkout_contact?.['email'] ?? ''} ${order.items.map((item) => Object.values(item.product_name).join(' ')).join(' ')}`
                .toLocaleLowerCase()
                .includes(params.search)
          : undefined,
        params.size,
      );
    },
  });
  protected readonly selected = computed(() =>
    this.detailId() && this.data.hasValue() ? this.data.value().items[0] : undefined,
  );
  protected readonly rows = computed(() =>
    this.data.hasValue() ? [...this.data.value().items] : [],
  );
  protected readonly timeline = computed(() =>
    (this.selected()?.items ?? [])
      .flatMap((item) =>
        item.history.map((event, index) => ({
          ...event,
          id: item.id + '-' + index,
          item,
        })),
      )
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  );
  protected readonly manageableItems = computed(() =>
    (this.selected()?.items ?? []).filter(
      (item) => item.status !== 'completed' && item.status !== 'cancelled',
    ),
  );
  protected readonly orderEditing = signal(false);
  protected readonly orderStatuses = computed(() => {
    const items = this.manageableItems();
    return REQUEST_STATUSES.filter(
      (status) =>
        items.length > 0 &&
        items.every((item) => allowedRequestStatuses(item.status).includes(status)) &&
        items.some((item) => item.status !== status),
    );
  });
  protected readonly editingId = signal<string | null>(null);
  protected readonly editing = computed(() =>
    this.selected()?.items.find((item) => item.id === this.editingId()),
  );
  protected readonly busy = signal(false);
  private readonly statusControl = new FormControl('', {
    nonNullable: true,
    validators: Validators.required,
  });
  private readonly noteControl = new FormControl('', {
    nonNullable: true,
    validators: Validators.maxLength(1000),
  });
  protected readonly editFields = computed<readonly FormField[]>(() => {
    const item = this.editing();
    return [
      {
        kind: 'select',
        id: 'order-item-status',
        labelKey: 'ORDERS.STATUS',
        placeholderKey: 'ORDERS.STATUS',
        control: this.statusControl,
        options: item
          ? (this.orderEditing() ? this.orderStatuses() : allowedRequestStatuses(item.status)).map(
              (value) => ({
                value,
                label: 'TAILOR.STATUS.' + value,
              }),
            )
          : [],
      },
      {
        kind: 'textarea',
        id: 'order-item-note',
        labelKey: 'TAILOR.INTERNAL',
        placeholderKey: 'TAILOR.NOTE_PLACEHOLDER',
        control: this.noteControl,
        maxLength: 1000,
        rows: 3,
      },
    ];
  });

  constructor() {
    effect(() => {
      if (
        !this.detailId() &&
        !this.data.isLoading() &&
        this.data.hasValue() &&
        !this.data.value().items.length &&
        this.listPage() > 1 &&
        this.data.value().total === null
      )
        this.changePage({ page: this.listPage() - 1, pageSize: this.pageSize() });
    });
    effect(() => {
      this.searchControl.setValue(this.query().get('q') ?? '');
      this.filterControl.setValue(this.query().get('status') ?? 'all');
    });
  }

  protected openOrder(order: OrderRequest, event: Event): void {
    if (event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof Element && target.closest('a,button,input,select,textarea')) return;
    void this.router.navigate(['/admin/orders', order.id], { queryParams: this.listQuery() });
  }
  protected chooseOrderStatus(status: RequestStatus): void {
    const item = this.manageableItems()[0];
    if (!item || this.busy() || !this.orderStatuses().includes(status)) return;
    this.edit(item);
    this.orderEditing.set(true);
    this.statusControl.setValue(status);
  }
  protected async downloadOrder(): Promise<void> {
    const order = this.selected();
    if (!order) return;
    const label = (key: string): string => this.translations.instant('ORDERS.' + key);
    const quote = order.checkout_quote;
    const totals = quote
      ? [
          [label('SUBTOTAL'), this.money(quote.subtotal, quote.currency)],
          [label('DELIVERY'), this.money(quote.shipping, quote.currency)],
          [label('DISCOUNT'), this.money(quote.discount, quote.currency)],
          [label('TOTAL'), this.money(quote.total, quote.currency)],
        ]
      : this.subtotal(order).map((value) => [
          label('SUBTOTAL'),
          this.money(value.amount, value.currency),
        ]);
    await this.pdf.download({
      filename: 'order-' + order.reference + '.pdf',
      title: label('ORDER') + ' #' + order.reference,
      subtitle: new Intl.DateTimeFormat(this.language.language(), {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(order.created_at)),
      sections: [
        {
          columns: [],
          rows: [
            [label('CUSTOMER'), order.customer_name],
            [label('PHONE'), order.phone],
            [label('EMAIL'), order.checkout_contact?.['email'] ?? '—'],
            [label('ADDRESS'), this.address(order)],
            [
              label('STATUS'),
              this.translations.instant(
                this.status(order) === 'mixed'
                  ? 'ORDERS.MIXED'
                  : 'TAILOR.STATUS.' + this.status(order),
              ),
            ],
          ],
        },
        {
          title: label('ITEMS'),
          columns: [
            label('ITEM'),
            label('COLOUR'),
            label('SIZE'),
            label('QUANTITY'),
            label('UNIT_PRICE'),
            label('TOTAL'),
            label('STATUS'),
          ],
          rows: order.items.map((item) => [
            this.productName(item),
            item.color_name,
            item.size_name,
            item.quantity,
            this.money(item.unit_price, item.currency),
            this.money(item.unit_price * item.quantity, item.currency),
            this.translations.instant('TAILOR.STATUS.' + item.status),
          ]),
        },
        { columns: [], rows: totals },
        { title: label('PAYMENT'), columns: [], rows: [[label('PAYMENT_HINT')]] },
      ],
    });
  }
  protected manageOrder(): void {
    const item = this.manageableItems()[0];
    if (item) this.edit(item);
  }
  protected changeEditingItem(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    const item = this.manageableItems().find((item) => item.id === target.value);
    if (item) this.edit(item);
  }
  protected closeEditor(): void {
    if (!this.busy()) {
      this.editingId.set(null);
      this.orderEditing.set(false);
    }
  }
  protected customerInitials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join('');
  }
  protected changePage(event: PaginationChange): void {
    if (this.busy()) return;
    void this.router.navigate(['/admin/orders'], {
      queryParams: { ...this.listQuery(), page: event.page, size: event.pageSize },
    });
  }
  protected status(order: OrderRequest): string {
    const statuses = new Set(order.items.map((item) => item.status));
    return statuses.size === 1 ? order.items[0].status : 'mixed';
  }
  protected quantity(order: OrderRequest): number {
    return order.items.reduce((sum, item) => sum + item.quantity, 0);
  }
  protected address(order: OrderRequest): string {
    const contact = order.checkout_contact;
    return contact
      ? ['address', 'apartment', 'city', 'region', 'postal', 'country']
          .map((key) => contact[key])
          .filter(Boolean)
          .join('\n')
      : order.address;
  }
  protected customCount(order: OrderRequest): number {
    return order.items.filter((item) => item.measurements !== null).length;
  }
  protected productName(item: OrderRequestItem): string {
    return (
      item.product_name[this.language.language()] ||
      item.product_name['en'] ||
      Object.values(item.product_name)[0] ||
      '—'
    );
  }
  protected money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
      amount,
    );
  }
  protected subtotal(order: OrderRequest): readonly { currency: string; amount: number }[] {
    const totals = new Map<string, number>();
    for (const item of order.items)
      totals.set(item.currency, (totals.get(item.currency) ?? 0) + item.unit_price * item.quantity);
    return Array.from(totals, ([currency, amount]) => ({ currency, amount }));
  }
  protected edit(item: OrderRequestItem): void {
    if (this.busy() || item.status === 'completed' || item.status === 'cancelled') return;
    this.orderEditing.set(false);
    this.statusControl.setValue(item.status);
    this.noteControl.reset();
    this.editingId.set(item.id);
  }
  protected async save(): Promise<void> {
    const item = this.editing();
    const status =
      item &&
      (this.orderEditing() ? this.orderStatuses() : allowedRequestStatuses(item.status)).find(
        (value) => value === this.statusControl.value,
      );
    if (!item || !status || this.busy()) return;
    this.noteControl.markAsTouched();
    if (this.noteControl.invalid) return;
    const note = this.noteControl.value.trim();
    if (
      (this.orderEditing() ? this.manageableItems() : [item]).every(
        (target) => target.status === status,
      ) &&
      !note
    ) {
      this.notifications.warn('ORDERS.NO_CHANGE');
      return;
    }
    this.busy.set(true);
    this.statusControl.disable();
    this.noteControl.disable();
    try {
      const items = this.orderEditing() ? this.manageableItems() : [item];
      for (const target of items) {
        if (target.status !== status || note)
          await this.service.update(target.id, target.status, status, note);
      }
      this.editingId.set(null);
      this.data.reload();
      this.notifications.success('ORDERS.UPDATED');
    } catch {
      this.data.reload();
      this.notifications.error('ORDERS.UPDATE_ERROR');
    } finally {
      this.statusControl.enable();
      this.noteControl.enable();
      this.busy.set(false);
    }
  }
}

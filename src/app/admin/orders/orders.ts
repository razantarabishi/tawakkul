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
import { TranslatePipe } from '@ngx-translate/core';
import { TableModule } from 'primeng/table';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { OrderRequest, OrderRequestItem } from '../../shared/models/order-request';
import { allowedRequestStatuses, REQUEST_STATUSES } from '../../shared/models/tailoring';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { OrderRequests } from '../../shared/services/order-requests';

@Component({
  selector: 'app-orders',
  imports: [DatePipe, RouterLink, TranslatePipe, TableModule, FormFields, Pagination],
  templateUrl: './orders.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Orders {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(OrderRequests);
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
    page: this.page(),
    q: this.search() || null,
    status: this.filter() === 'all' ? null : this.filter(),
  }));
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
    params: () => ({ page: this.page(), id: this.detailId() }),
    loader: async ({ params, abortSignal }) => {
      if (params.id) {
        const order = await this.service.findOrder(params.id, abortSignal, params.page);
        return { items: order ? [order] : [], hasNext: false };
      }
      return this.service.orderPage(params.page, abortSignal);
    },
  });
  protected readonly selected = computed(() =>
    this.detailId() && this.data.hasValue() ? this.data.value().items[0] : undefined,
  );
  protected readonly rows = computed(() => {
    const search = this.search().trim().toLocaleLowerCase();
    return (this.data.hasValue() ? this.data.value().items : []).filter(
      (order) =>
        (this.filter() === 'all' || this.status(order) === this.filter()) &&
        `${order.reference} ${order.customer_name} ${order.phone} ${order.checkout_contact?.['email'] ?? ''} ${order.items.map((item) => Object.values(item.product_name).join(' ')).join(' ')}`
          .toLocaleLowerCase()
          .includes(search),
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
          ? allowedRequestStatuses(item.status).map((value) => ({
              value,
              label: 'TAILOR.STATUS.' + value,
            }))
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
      this.searchControl.setValue(this.query().get('q') ?? '');
      this.filterControl.setValue(this.query().get('status') ?? 'all');
    });
  }

  protected changePage(event: PaginationChange): void {
    if (this.busy()) return;
    void this.router.navigate(['/admin/orders'], {
      queryParams: { ...this.listQuery(), page: event.page },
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
    this.statusControl.setValue(item.status);
    this.noteControl.reset();
    this.editingId.set(item.id);
  }
  protected async save(): Promise<void> {
    const item = this.editing();
    const status =
      item &&
      allowedRequestStatuses(item.status).find((value) => value === this.statusControl.value);
    if (!item || !status || this.busy()) return;
    this.noteControl.markAsTouched();
    if (this.noteControl.invalid) return;
    const note = this.noteControl.value.trim();
    if (status === item.status && !note) {
      this.notifications.warn('ORDERS.NO_CHANGE');
      return;
    }
    this.busy.set(true);
    this.statusControl.disable();
    this.noteControl.disable();
    try {
      await this.service.update(item.id, item.status, status, note);
      this.editingId.set(null);
      this.data.reload();
      this.notifications.success('ORDERS.UPDATED');
    } catch {
      this.notifications.error('ORDERS.UPDATE_ERROR');
    } finally {
      this.statusControl.enable();
      this.noteControl.enable();
      this.busy.set(false);
    }
  }
}

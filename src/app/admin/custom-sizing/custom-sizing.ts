import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { TableModule } from 'primeng/table';
import { OrderRequests } from '../../shared/services/order-requests';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { MEASUREMENTS, REQUEST_STATUSES, RequestStatus } from '../../shared/models/tailoring';
import { OrderRequestItem } from '../../shared/models/order-request';

@Component({
  selector: 'app-custom-sizing',
  imports: [
    NgTemplateOutlet,
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    TableModule,
    Pagination,
  ],
  templateUrl: './custom-sizing.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomSizing {
  private readonly service = inject(OrderRequests);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);
  protected readonly language = inject(LanguageService);
  protected readonly page = signal(this.initialPage());
  protected readonly pageSize = signal(this.initialSize());
  private initialSize(): number {
    const size = Number(this.route.snapshot.queryParamMap.get('size') ?? 10);
    return [10, 20, 50].includes(size) ? size : 10;
  }
  private initialPage(): number {
    const page = Number(this.route.snapshot.queryParamMap.get('page') ?? 1);
    return Number.isInteger(page) && page >= 1 && page <= 100000 ? page : 1;
  }
  protected readonly search = signal(this.route.snapshot.queryParamMap.get('q') ?? '');
  protected readonly filter = signal(this.route.snapshot.queryParamMap.get('status') ?? 'all');
  protected readonly filters = ['all', ...REQUEST_STATUSES];
  protected readonly stages = REQUEST_STATUSES.filter((status) => status !== 'cancelled');
  protected readonly fields = MEASUREMENTS;
  protected readonly listQuery = computed(() => ({
    page: this.page(),
    size: this.pageSize(),
    q: this.search() || null,
    status: this.filter() === 'all' ? null : this.filter(),
  }));
  protected readonly requests = computed(() =>
    this.orders.hasValue() ? this.orders.value().items : [],
  );
  protected readonly counts = computed(() => {
    const rows = this.requests();
    return Object.fromEntries(
      ['all', ...REQUEST_STATUSES].map((status) => [
        status,
        rows.filter((row) => status === 'all' || row.item.status === status).length,
      ]),
    );
  });
  protected readonly busy = signal(false);
  protected readonly note = new FormControl('', { nonNullable: true });
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly orders = resource({
    params: () => ({ page: this.page(), size: this.pageSize(), id: this.params().get('id') }),
    loader: ({ params, abortSignal }) =>
      this.service.page(params.page, params.size, abortSignal, params.id),
  });
  protected readonly rows = computed(() =>
    this.requests().filter(
      ({ order, item }) =>
        (this.filter() === 'all' || item.status === this.filter()) &&
        `${this.requestLabel(item)} ${order.reference} ${order.customer_name} ${Object.values(item.product_name).join(' ')} ${item.color_name}`
          .toLowerCase()
          .includes(this.search().toLowerCase()),
    ),
  );
  protected readonly detailId = computed(() => this.params().get('id'));
  protected readonly selected = computed(() => {
    return this.requests().find(({ item }) => item.id === this.detailId());
  });
  protected changePage(event: PaginationChange): void {
    if (
      [10, 20, 50].includes(event.pageSize) &&
      Number.isInteger(event.page) &&
      event.page >= 1 &&
      event.page <= 100000
    ) {
      this.pageSize.set(event.pageSize);
      this.page.set(event.page);
    }
  }
  protected requestLabel(item: OrderRequestItem): string {
    return 'CS-' + item.id.slice(0, 8).toUpperCase();
  }
  protected openRequest(event: Event, id: string): void {
    if (event.target instanceof Element && event.target.closest('a, button')) return;
    if (
      event instanceof MouseEvent &&
      (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    )
      return;
    event.preventDefault();
    void this.router.navigate(['/admin/custom-sizing', id], { queryParams: this.listQuery() });
  }
  protected statusClass(status: RequestStatus): string {
    switch (status) {
      case 'submitted':
      case 'awaiting_customer':
        return 'border-[#f1d0b5] bg-[#fbf5ef] text-[#a34609]';
      case 'under_review':
        return 'border-[#c5d5ff] bg-[#f0f4ff] text-[#315dd6]';
      case 'approved':
      case 'completed':
        return 'border-[#bde1cf] bg-[#edf7f1] text-[#187347]';
      case 'cancelled':
        return 'border-[#e2e1e6] bg-[#f5f5f6] text-[#636369]';
      default:
        return 'border-[#e8c4d0] bg-[#f8f0f3] text-[#801e3e]';
    }
  }
  protected visited(item: OrderRequestItem, status: RequestStatus): boolean {
    return item.history.some((event) => event.status === status);
  }
  protected primaryStatus(item: OrderRequestItem): RequestStatus | null {
    if (item.status === 'completed' || item.status === 'cancelled') return null;
    return this.allowedStatuses(item.status)[0];
  }
  protected measurementCount(item: OrderRequestItem): number {
    return item.measurements ? this.fields.length : 0;
  }
  protected allowedStatuses(current: RequestStatus): readonly RequestStatus[] {
    const next: Record<RequestStatus, readonly RequestStatus[]> = {
      submitted: ['under_review'],
      under_review: ['approved', 'awaiting_customer'],
      awaiting_customer: ['under_review'],
      approved: ['in_production'],
      in_production: ['ready'],
      ready: ['completed'],
      completed: [],
      cancelled: [],
    };
    return current === 'completed' || current === 'cancelled'
      ? [current]
      : [...next[current], current, 'cancelled'];
  }
  protected money(item: OrderRequestItem): string {
    return new Intl.NumberFormat(this.language.language(), {
      style: 'currency',
      currency: item.currency,
    }).format(item.unit_price);
  }
  protected async update(item: OrderRequestItem, status: RequestStatus): Promise<void> {
    if (this.busy() || this.note.value.length > 1000) return;
    this.busy.set(true);
    try {
      await this.service.update(item.id, item.status, status, this.note.value.trim());
      this.note.reset();
      this.orders.reload();
      this.notifications.success('TAILOR.UPDATED');
    } catch {
      this.notifications.error('TAILOR.UPDATE_ERROR');
    } finally {
      this.busy.set(false);
    }
  }
}

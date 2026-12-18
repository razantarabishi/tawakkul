import { DOCUMENT } from '@angular/common';
import { computed, effect, inject, Injectable, resource, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, fromEvent } from 'rxjs';
import { AuthService } from '../../../core/services/auth';
import { SupabaseService } from '../../../core/services/supabase';
import { parseOrderRequests } from '../../../shared/models/order-request';
import { numericValue, objectValue } from '../../../shared/utils/data-value';

export type AdminCountKey = 'products' | 'customers' | 'orders' | 'customSizing';
type AdminCountValues = Readonly<Record<AdminCountKey, number | null>>;
/** Badges reload on return only after this long; pages refresh them after their own saves. */
const STALE_AFTER_MS = 5 * 60_000;

@Injectable()
export class AdminCounts {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  /** When the counts were last requested; returning to the tab sooner reuses them. */
  private loadedAt = 0;
  private readonly cached = signal<{
    user: string;
    values: AdminCountValues;
  } | null>(null);
  private readonly state = resource({
    params: () => this.auth.user()?.id,
    loader: ({ abortSignal }) => this.load(abortSignal),
  });
  readonly values = computed<AdminCountValues>(() => {
    const cached = this.cached();
    return cached && cached.user === this.auth.user()?.id
      ? cached.values
      : { products: null, customers: null, orders: null, customSizing: null };
  });

  constructor() {
    effect(() => {
      const user = this.auth.user()?.id;
      if (!user) {
        this.cached.set(null);
      } else if (this.state.hasValue()) {
        this.cached.set({ user, values: this.state.value() });
      }
    });
    // Refresh when the admin returns to a hidden tab with stale counts. Window "focus"
    // also fires for DevTools, the address bar and app switching, causing needless calls.
    fromEvent(this.document, 'visibilitychange')
      .pipe(
        filter(() => !this.document.hidden && Date.now() - this.loadedAt > STALE_AFTER_MS),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.refresh());
  }

  refresh(): void {
    this.state.reload();
  }

  private count(value: unknown): number {
    const number = numericValue(value);
    if (!Number.isSafeInteger(number) || number < 0) throw new Error('Invalid navigation count.');
    return number;
  }

  private async load(signal: AbortSignal): Promise<AdminCountValues> {
    this.loadedAt = Date.now();
    const [store, customers] = await Promise.all([
      this.loadStoreCounts(signal),
      this.client
        .rpc('get_admin_customers', {
          p_search: '',
          p_status: 'all',
          p_page: 1,
          p_size: 10,
        })
        .abortSignal(signal),
    ]);
    const cached = this.cached();
    return {
      ...store,
      customers: customers.error
        ? cached && cached.user === this.auth.user()?.id
          ? cached.values.customers
          : null
        : this.count(objectValue(customers.data)['total']),
    };
  }

  private async loadStoreCounts(signal: AbortSignal): Promise<Omit<AdminCountValues, 'customers'>> {
    const { data, error } = await this.client
      .rpc('get_admin_navigation_counts')
      .abortSignal(signal);
    if (!error) {
      const row = objectValue(data);
      return {
        products: this.count(row['products']),
        orders: this.count(row['orders']),
        customSizing: this.count(row['customSizing']),
      };
    }
    if (!['PGRST202', '42883'].includes(error.code))
      throw new Error('Unable to load navigation counts.');
    // Compatibility with stores awaiting the aggregate RPC. A short final batch
    // proves the exact total. A full batch must never be displayed as a total.
    const [catalog, orders] = await Promise.all([
      this.client.rpc('get_admin_dashboard', { p_days: 7 }).abortSignal(signal),
      this.client.rpc('list_tailoring_orders', { p_page: 1 }).abortSignal(signal),
    ]);
    const products = catalog.error
      ? null
      : this.count(objectValue(objectValue(catalog.data)['summary'])['products']);
    if (orders.error) return { products, orders: null, customSizing: null };
    const rows = parseOrderRequests(orders.data);
    return {
      products,
      orders: rows.length < 20 ? rows.length : null,
      customSizing:
        rows.length < 20
          ? rows.reduce(
              (total, order) =>
                total + order.items.filter((item) => item.measurements !== null).length,
              0,
            )
          : null,
    };
  }
}

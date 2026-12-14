import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, resource, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, fromEvent } from 'rxjs';
import { AuthService } from '../../../core/services/auth';
import { SupabaseService } from '../../../core/services/supabase';
import { parseOrderRequests } from '../../../shared/models/order-request';
import { numericValue, objectValue } from '../../../shared/utils/data-value';

export type AdminCountKey = 'products' | 'orders' | 'customSizing';
type AdminCountValues = Readonly<Record<AdminCountKey, number | null>>;

@Injectable()
export class AdminCounts {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly revision = signal(0);
  private readonly state = resource({
    params: () =>
      this.auth.user() ? { user: this.auth.user()?.id, revision: this.revision() } : undefined,
    loader: ({ abortSignal }) => this.load(abortSignal),
  });
  readonly values = computed<AdminCountValues>(() =>
    this.state.hasValue()
      ? this.state.value()
      : { products: null, orders: null, customSizing: null },
  );

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.refresh());
    const window = inject(DOCUMENT).defaultView;
    if (window)
      fromEvent(window, 'focus')
        .pipe(takeUntilDestroyed())
        .subscribe(() => this.refresh());
  }

  refresh(): void {
    this.revision.update((value) => value + 1);
  }

  private count(value: unknown): number {
    const number = numericValue(value);
    if (!Number.isSafeInteger(number) || number < 0) throw new Error('Invalid navigation count.');
    return number;
  }

  private async load(signal: AbortSignal): Promise<AdminCountValues> {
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

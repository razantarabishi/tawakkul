import { computed, effect, inject, Injectable, resource, signal } from '@angular/core';
import { ResponseCache } from '../../shared/utils/response-cache';
import { AppLanguage } from '../../shared/services/language.service';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth';
import { SupabaseService } from '../../core/services/supabase';
import { NotificationService } from '../../shared/services/notification.service';
import { array, number, record, text } from '../catalog/catalog';

@Injectable({ providedIn: 'root' })
export class WishlistState {
  private readonly auth = inject(AuthService);
  private readonly client = inject(SupabaseService).client;
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);
  private readonly userId = computed(() => this.auth.user()?.id);
  private readonly pages = new ResponseCache(12);
  private pageOwner: string | undefined;
  constructor() {
    effect(() => this.synchronizePages());
  }
  private synchronizePages(): void {
    const userId = this.userId();
    if (this.pageOwner !== userId) {
      this.pages.clear();
      this.pageOwner = userId;
    }
  }
  async loadPage(
    locale: AppLanguage,
    page: number,
    pageSize: number,
    signal: AbortSignal,
  ): Promise<unknown> {
    // The existing RPC returns batches of 12. Reuse cached batches to serve the
    // selected page size without changing the database contract.
    const batchSize = 12;
    const start = (page - 1) * pageSize;
    const firstBatch = Math.floor(start / batchSize) + 1;
    const first = record(await this.loadBatch(locale, firstBatch, signal));
    const total = number(first['total']);
    const end = Math.min(start + pageSize, total);
    const lastBatch = Math.ceil(end / batchSize);
    const remaining = await Promise.all(
      Array.from({ length: Math.max(0, lastBatch - firstBatch) }, (_, index) =>
        this.loadBatch(locale, firstBatch + index + 1, signal),
      ),
    );
    const items = [first, ...remaining.map(record)].flatMap((batch) => array(batch['items']));
    const offset = start % batchSize;
    return { total, items: items.slice(offset, offset + pageSize) };
  }

  private async loadBatch(
    locale: AppLanguage,
    page: number,
    signal: AbortSignal,
  ): Promise<unknown> {
    this.synchronizePages();
    if (!this.userId()) throw new Error('Wishlist unavailable');
    return this.pages.read(
      JSON.stringify([this.userId(), locale, page, this.revision()]),
      async (sharedSignal) => {
        const { data, error } = await this.client
          .rpc('get_wishlist_products', { p_locale: locale, p_page: page })
          .abortSignal(sharedSignal);
        if (error) throw new Error('Wishlist unavailable');
        const value: unknown = data;
        const document = record(value);
        array(document['items']);
        return value;
      },
      signal,
    );
  }
  readonly revision = signal(0);
  private readonly pending = signal<ReadonlySet<string>>(new Set());
  private readonly membership = resource({
    params: () => this.userId(),
    loader: async ({ params: userId, abortSignal }) => {
      const ids: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await this.client
          .from('wishlist_items')
          .select('product_id')
          .eq('user_id', userId)
          .order('product_id')
          .range(offset, offset + 999)
          .abortSignal(abortSignal);
        if (error) throw new Error('Wishlist unavailable');
        const rows = array(data);
        ids.push(...rows.map((row) => text(record(row)['product_id'])));
        if (rows.length < 1000) break;
      }
      return { userId, ids };
    },
  });
  readonly count = computed(() => this.ids().length);
  private ids(): readonly string[] {
    const value = this.membership.hasValue() ? this.membership.value() : undefined;
    return value?.userId === this.userId() ? (value?.ids ?? []) : [];
  }
  has(id: string): boolean {
    return this.ids().includes(id);
  }
  busy(id: string): boolean {
    return (
      this.pending().has(this.userId() + ':' + id) ||
      (!!this.userId() && this.membership.isLoading())
    );
  }
  async toggle(id: string): Promise<void> {
    try {
      await this.auth.initialize();
    } catch {
      this.notifications.error('CUSTOMER.WISHLIST.ERROR');
      return;
    }
    const userId = this.userId();
    if (!userId) {
      await this.router.navigate(['/login'], { queryParams: { returnUrl: '/account/wishlist' } });
      return;
    }
    if (this.busy(id)) return;
    if (!this.membership.hasValue() || this.membership.value().userId !== userId) {
      this.membership.reload();
      this.notifications.error('CUSTOMER.WISHLIST.ERROR');
      return;
    }
    const key = userId + ':' + id,
      saved = this.has(id);
    this.pending.update((values) => new Set([...values, key]));
    try {
      const result = saved
        ? await this.client
            .from('wishlist_items')
            .delete()
            .eq('user_id', userId)
            .eq('product_id', id)
        : await this.client.from('wishlist_items').insert({ user_id: userId, product_id: id });
      if (result.error && !(result.error.code === '23505' && !saved))
        throw new Error('Wishlist save failed');
      if (this.userId() !== userId) return;
      this.membership.update((current) => {
        if (!current || current.userId !== userId) return current;
        const ids = new Set(current.ids);
        if (saved) ids.delete(id);
        else ids.add(id);
        return { userId, ids: [...ids] };
      });
      this.revision.update((value) => value + 1);
      this.pages.clear();
      this.notifications.success('CUSTOMER.WISHLIST.' + (saved ? 'REMOVED' : 'ADDED'));
    } catch {
      if (this.userId() === userId) this.notifications.error('CUSTOMER.WISHLIST.ERROR');
    } finally {
      this.pending.update((values) => {
        const next = new Set(values);
        next.delete(key);
        return next;
      });
    }
  }
}

import { DOCUMENT } from '@angular/common';
import { computed, effect, inject, Injectable, resource, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth';
import { SupabaseService } from '../../../core/services/supabase';
import { NotificationService } from '../../../shared/services/notification.service';
import { listValue, numericValue, objectValue, textValue } from '../../../shared/utils/data-value';

export interface OrderNotification {
  readonly id: string;
  readonly orderId: string;
  readonly reference: number;
  readonly customer: string;
  readonly createdAt: string;
  readonly read: boolean;
}

@Injectable()
export class AdminOrderNotifications {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  private readonly toast = inject(NotificationService);
  readonly page = signal<number | undefined>(undefined);
  readonly busy = signal(false);
  readonly latest = resource({
    params: () => this.auth.user()?.id,
    loader: ({ abortSignal }) => this.load(1, 8, abortSignal),
  });
  readonly messages = resource({
    params: () => {
      const user = this.auth.user();
      const page = this.page();
      return user && page ? { page, user: user.id } : undefined;
    },
    loader: ({ params, abortSignal }) => this.load(params.page, 20, abortSignal),
  });
  readonly unread = computed(() => (this.latest.hasValue() ? this.latest.value().unread : null));

  constructor() {
    effect((cleanup) => {
      const user = this.auth.user()?.id;
      if (!user) return;
      const channel = this.client
        .channel(`admin-order-notifications-${user}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'admin_order_notifications' },
          () => this.refresh(),
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') this.refresh();
        });
      // Reconcile missed events, read receipts from other tabs, and reconnects.
      const timer = setInterval(() => {
        if (!this.document.hidden) this.refresh();
      }, 30_000);
      const focus = () => this.refresh();
      this.document.defaultView?.addEventListener('focus', focus);
      cleanup(() => {
        clearInterval(timer);
        this.document.defaultView?.removeEventListener('focus', focus);
        void this.client.removeChannel(channel);
      });
    });
  }

  refresh(): void {
    this.latest.reload();
    this.messages.reload();
  }

  async markRead(id: string): Promise<void> {
    await this.saveRead(id);
  }

  async markAllRead(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.saveRead(null);
    } finally {
      this.busy.set(false);
    }
  }

  private async saveRead(id: string | null): Promise<void> {
    try {
      const { error } = await this.client.rpc('mark_order_notifications_read', { p_id: id });
      if (error) throw new Error('Unable to save read receipt.');
      this.refresh();
    } catch {
      this.toast.error('ADMIN.NOTIFICATIONS.READ_ERROR');
    }
  }

  private async load(
    page: number,
    size: number,
    signal: AbortSignal,
  ): Promise<{
    items: readonly OrderNotification[];
    unread: number;
    total: number;
  }> {
    const { data, error } = await this.client
      .rpc('get_order_notifications', { p_page: page, p_size: size })
      .abortSignal(signal);
    if (error) throw new Error('Unable to load order notifications.');
    const result = objectValue(data);
    return {
      total: numericValue(result['total']),
      unread: numericValue(result['unread']),
      items: listValue(result['items']).map((value) => {
        const row = objectValue(value);
        if (typeof row['read'] !== 'boolean') throw new Error('Invalid notification receipt.');
        return {
          id: textValue(row['id']),
          orderId: textValue(row['order_id']),
          reference: numericValue(row['reference']),
          customer: textValue(row['customer_name']),
          createdAt: textValue(row['created_at']),
          read: row['read'],
        };
      }),
    };
  }
}

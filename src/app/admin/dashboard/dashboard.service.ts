import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { DashboardSnapshot, parseDashboard } from './dashboard.model';
import { OrderRequests } from '../../shared/services/order-requests';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class DashboardService {
  private readonly client = inject(SupabaseService).client;
  private readonly orders = inject(OrderRequests);
  private readonly inventory = inject(InventoryService);

  loadOrders(signal: AbortSignal) {
    return this.orders.list(1, signal);
  }

  loadInventory(signal: AbortSignal, history = false) {
    return this.inventory.list(
      {
        view: history ? 'history' : 'low',
        search: '',
        stock: 'all',
        product: '',
        staff: '',
        direction: 'all',
        page: 1,
        size: 10,
        sort: history ? 'date' : 'available',
        ascending: !history,
      },
      signal,
    );
  }

  async load(days: number, signal: AbortSignal): Promise<DashboardSnapshot> {
    const { data, error } = await this.client
      .rpc('get_admin_dashboard', { p_days: days })
      .abortSignal(signal);
    if (error) throw new Error('Unable to load dashboard.');
    const value: unknown = data;
    return parseDashboard(value);
  }
}

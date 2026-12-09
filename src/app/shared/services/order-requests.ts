import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { OrderRequest, parseOrderRequests } from '../models/order-request';
import { RequestStatus } from '../models/tailoring';

@Injectable({ providedIn: 'root' })
export class OrderRequests {
  private readonly client = inject(SupabaseService).client;
  async list(page: number): Promise<readonly OrderRequest[]> {
    const { data, error } = await this.client.rpc('list_tailoring_orders', { p_page: page });
    if (error || !data) throw new Error('Unable to load order requests.');
    return parseOrderRequests(data);
  }
  async update(
    id: string,
    expected: RequestStatus,
    status: RequestStatus,
    note: string,
  ): Promise<void> {
    const { error } = await this.client.rpc('update_tailoring_request', {
      p_id: id,
      p_expected: expected,
      p_status: status,
      p_note: note,
    });
    if (error) throw new Error('Unable to update request.');
  }
}

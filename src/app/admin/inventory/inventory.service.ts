import { StorefrontCache } from '../../shared/services/storefront-cache';
import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { InventoryQuery, parseInventory } from './inventory.model';

export class InventoryError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
@Injectable()
export class InventoryService {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly client = inject(SupabaseService).client;
  async list(query: InventoryQuery, signal: AbortSignal) {
    return parseInventory(await this.request('get_admin_inventory', { p_query: query }, signal));
  }
  async adjust(
    entries: readonly { readonly id: string; readonly version: string }[],
    mode: string,
    quantity: number,
    reason: string,
    note: string,
    threshold: number | null,
    cost: number | null,
    setCost: boolean,
  ) {
    await this.request('adjust_admin_inventory', {
      p_entries: entries,
      p_mode: mode,
      p_quantity: quantity,
      p_reason: reason,
      p_note: note,
      p_threshold: threshold,
      p_cost: cost,
      p_set_cost: setCost,
    });
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883')
        throw new InventoryError('MIGRATION_REQUIRED');
      if (error.code === '40001') throw new InventoryError('CONFLICT');
      if (error.code === '42501') throw new InventoryError('ACCESS_ERROR');
      if (['22023', '22P02', '23514', '22003'].includes(error.code))
        throw new InventoryError('INVALID');
      throw new InventoryError('REQUEST_ERROR');
    }
    if (name === 'adjust_admin_inventory') this.storefrontCache.invalidate();
    return data;
  }
}

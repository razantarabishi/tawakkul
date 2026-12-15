import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { StorefrontCache } from './storefront-cache';
import { OrderRequest, OrderRequestItem, parseOrderRequests } from '../models/order-request';
import { RequestStatus } from '../models/tailoring';

export interface TailoringRequestRow {
  readonly order: OrderRequest;
  readonly item: OrderRequestItem;
}
export interface TailoringRequestPage {
  readonly items: readonly TailoringRequestRow[];
  readonly total: number | null;
  readonly hasNext: boolean;
}

@Injectable({ providedIn: 'root' })
export class OrderRequests {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly client = inject(SupabaseService).client;
  async list(page: number, signal?: AbortSignal): Promise<readonly OrderRequest[]> {
    const request = this.client.rpc('list_tailoring_orders', { p_page: page });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error || !data) throw new Error('Unable to load order requests.');
    return parseOrderRequests(data);
  }
  async orderPage(
    page: number,
    signal: AbortSignal,
    matches?: (order: OrderRequest) => boolean,
    size = 20,
  ): Promise<{
    readonly items: readonly OrderRequest[];
    readonly hasNext: boolean;
    readonly total: number | null;
  }> {
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || ![10, 20, 50].includes(size))
      throw new Error('Invalid pagination.');
    const start = (page - 1) * size;
    const firstBatch = matches ? 1 : Math.floor(start / 20) + 1;
    const offset = (firstBatch - 1) * 20;
    const localStart = start - offset;
    const end = localStart + size;
    const items: OrderRequest[] = [];
    // The RPC returns fixed batches of 20 orders. Resolve the requested UI
    // page plus lookahead without changing the endpoint or inventing a total.
    for (let batch = firstBatch; batch <= 100000; batch++) {
      signal.throwIfAborted();
      const orders = await this.list(batch, signal);
      items.push(...(matches ? orders.filter(matches) : orders));
      const exhausted = orders.length < 20;
      if (exhausted || items.length > end)
        return {
          items: items.slice(localStart, end),
          hasNext: items.length > end,
          total: exhausted && (items.length > 0 || firstBatch === 1) ? offset + items.length : null,
        };
    }
    throw new Error('Unable to resolve order page.');
  }
  async findOrder(
    id: string,
    signal: AbortSignal,
    preferredPage = 1,
  ): Promise<OrderRequest | null> {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
    if (Number.isSafeInteger(preferredPage) && preferredPage > 1 && preferredPage <= 100000) {
      const match = (await this.list(preferredPage, signal)).find((order) => order.id === id);
      if (match) return match;
    }
    // Reuse the manager-only endpoint; no direct access to private order tables.
    for (let page = 1; page <= 100000; page++) {
      signal.throwIfAborted();
      const items = await this.list(page, signal);
      const match = items.find((order) => order.id === id);
      if (match) return match;
      if (items.length < 20) return null;
    }
    throw new Error('Unable to find order.');
  }
  async page(
    page: number,
    size: number,
    signal: AbortSignal,
    requestId: string | null = null,
  ): Promise<TailoringRequestPage> {
    if (!Number.isInteger(page) || page < 1 || page > 100000 || ![10, 20, 50].includes(size))
      throw new Error('Invalid pagination.');
    const start = (page - 1) * size;
    const end = start + size;
    const requests: TailoringRequestRow[] = [];
    // The existing RPC returns 20 orders per batch, potentially containing
    // several requests each. Read only enough batches for this page + lookahead.
    for (let batch = 1; batch <= 100000; batch++) {
      signal.throwIfAborted();
      const orders = await this.list(batch, signal);
      for (const order of orders)
        for (const item of order.items) {
          if (item.measurements !== null) requests.push({ order, item });
        }
      const exhausted = orders.length < 20;
      if (requestId) {
        const match = requests.find((row) => row.item.id === requestId);
        if (match || exhausted) return { items: match ? [match] : [], total: null, hasNext: false };
        continue;
      }
      if (exhausted || requests.length > end)
        return {
          items: requests.slice(start, end),
          total: exhausted ? requests.length : null,
          hasNext: requests.length > end,
        };
    }
    throw new Error('Unable to resolve request page.');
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
    this.storefrontCache.invalidate();
  }
}

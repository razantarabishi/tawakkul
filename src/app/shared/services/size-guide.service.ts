import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { StorefrontCache } from './storefront-cache';
import { GuideAdminState, SizeGuide, parseGuide, parseGuideAdmin } from '../models/size-guide';

@Injectable({ providedIn: 'root' })
export class SizeGuideService {
  private readonly client = inject(SupabaseService).client;
  private readonly cache = inject(StorefrontCache);
  async admin(signal: AbortSignal): Promise<GuideAdminState> {
    return parseGuideAdmin(await this.request('get_admin_size_guides', {}, signal));
  }
  async customer(product: string | null, signal: AbortSignal): Promise<SizeGuide[]> {
    const value = await this.cache.read(
      'size-guides:' + JSON.stringify(product),
      async (sharedSignal) => {
        const value = await this.request('get_size_guides', { p_product: product }, sharedSignal);
        if (!Array.isArray(value)) throw new Error('INVALID');
        value.map(parseGuide);
        return value;
      },
      signal,
    );
    if (!Array.isArray(value)) throw new Error('INVALID');
    return value.map(parseGuide);
  }
  async save(guide: SizeGuide, expected: string | null): Promise<SizeGuide> {
    return parseGuide(
      await this.request('save_admin_size_guide', {
        p_id: guide.id,
        p_expected: expected,
        p_guide: guide,
      }),
    );
  }
  async remove(guide: SizeGuide): Promise<void> {
    await this.request('delete_admin_size_guide', { p_id: guide.id, p_expected: guide.version });
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error)
      throw new Error(
        error.code === '40001' ? 'CONFLICT' : error.code === '23505' ? 'ASSIGNED' : 'REQUEST_ERROR',
      );
    if (name === 'save_admin_size_guide' || name === 'delete_admin_size_guide')
      this.cache.invalidate();
    return data;
  }
}

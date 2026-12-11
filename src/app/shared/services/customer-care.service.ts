import { Injectable, effect, inject } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AuthService } from '../../core/services/auth';
import { CareContent, CareDocument, CarePageKey, parseCareDocument } from '../models/customer-care';

@Injectable()
export class CustomerCareService {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly adminCache = new Map<CarePageKey, { value: CareDocument; expires: number }>();
  private cacheUser: string | null = null;
  constructor() {
    effect(() => {
      this.synchronizeCache();
    });
  }
  private synchronizeCache(): string | null {
    const userId = this.auth.user()?.id ?? null;
    if (userId !== this.cacheUser) {
      this.adminCache.clear();
      this.cacheUser = userId;
    }
    return userId;
  }
  async load(key: CarePageKey, signal: AbortSignal, admin = false) {
    signal.throwIfAborted();
    const userId = admin ? this.synchronizeCache() : null;
    const cached = admin && userId ? this.adminCache.get(key) : undefined;
    if (cached && cached.expires > Date.now()) return cached.value;
    let query = this.client
      .from('customer_care_pages')
      .select('content,is_published,updated_at')
      .eq('page_key', key);
    if (!admin) query = query.eq('is_published', true);
    const { data, error } = await query.abortSignal(signal).maybeSingle();
    if (error) throw new Error('Unable to load customer care content');
    const value = data ? parseCareDocument(data) : null;
    signal.throwIfAborted();
    if (admin && userId && this.synchronizeCache() === userId && value)
      this.adminCache.set(key, { value, expires: Date.now() + 30_000 });
    return value;
  }
  async save(key: CarePageKey, version: string, content: CareContent, published: boolean) {
    const userId = this.synchronizeCache();
    this.adminCache.delete(key);
    const { data, error } = await this.client.rpc('save_admin_customer_care', {
      p_key: key,
      p_expected: version,
      p_content: content,
      p_published: published,
    });
    if (error) throw new Error(error.code === '40001' ? 'CONFLICT' : 'SAVE_ERROR');
    const value = parseCareDocument(data);
    if (userId && this.synchronizeCache() === userId)
      this.adminCache.set(key, { value, expires: Date.now() + 30_000 });
    return value;
  }
}

import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { CareContent, CarePageKey, parseCareDocument } from '../models/customer-care';

@Injectable()
export class CustomerCareService {
  private readonly client = inject(SupabaseService).client;
  async load(key: CarePageKey, signal: AbortSignal, admin = false) {
    let query = this.client
      .from('customer_care_pages')
      .select('content,is_published,updated_at')
      .eq('page_key', key);
    if (!admin) query = query.eq('is_published', true);
    const { data, error } = await query.abortSignal(signal).maybeSingle();
    if (error) throw new Error('Unable to load customer care content');
    return data ? parseCareDocument(data) : null;
  }
  async save(key: CarePageKey, version: string, content: CareContent, published: boolean) {
    const { data, error } = await this.client.rpc('save_admin_customer_care', {
      p_key: key,
      p_expected: version,
      p_content: content,
      p_published: published,
    });
    if (error) throw new Error(error.code === '40001' ? 'CONFLICT' : 'SAVE_ERROR');
    return parseCareDocument(data);
  }
}

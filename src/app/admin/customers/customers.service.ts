import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { listValue, numericValue, objectValue, textValue } from '../../shared/utils/data-value';

export interface AdminCustomer {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly registered: string;
  readonly lastSignIn: string | null;
  readonly confirmed: boolean;
}

@Injectable()
export class CustomersService {
  private readonly client = inject(SupabaseService).client;

  async list(search: string, status: string, page: number, size: number, signal: AbortSignal) {
    const { data, error } = await this.client
      .rpc('get_admin_customers', {
        p_search: search,
        p_status: status,
        p_page: page,
        p_size: size,
      })
      .abortSignal(signal);
    if (error) throw error;
    const result = objectValue(data);
    const items = listValue(result['items']).map((value): AdminCustomer => {
      const row = objectValue(value);
      if (typeof row['confirmed'] !== 'boolean') throw new Error('Invalid confirmation status.');
      return {
        id: textValue(row['id']),
        name: textValue(row['name']),
        email: textValue(row['email']),
        phone: textValue(row['phone']),
        registered: textValue(row['registered']),
        lastSignIn: row['last_sign_in'] === null ? null : textValue(row['last_sign_in']),
        confirmed: row['confirmed'],
      };
    });
    return { items, total: numericValue(result['total']) };
  }
}

import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';

export interface Coupon {
  readonly code: string;
  readonly percentage: number;
  readonly minimum: number;
  readonly currency: string;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly active: boolean;
  readonly version: number;
}
export interface CouponInput {
  readonly percentage: number;
  readonly minimum_subtotal: number;
  readonly currency: string;
  readonly starts_at: string;
  readonly ends_at: string | null;
  readonly is_active: boolean;
}
export class CouponError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid coupon response.');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid coupon text.');
  return value;
}
function amount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Error('Invalid coupon amount.');
  return value;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid coupon list.');
  return value;
}
@Injectable()
export class CouponsService {
  private readonly client = inject(SupabaseService).client;
  async load(search: string, page: number, size: number, signal: AbortSignal) {
    const value = record(
      await this.request(
        'get_admin_coupons',
        { p_search: search, p_page: page, p_size: size },
        signal,
      ),
    );
    return {
      total: amount(value['total']),
      currencies: list(value['currencies']).map(text),
      items: list(value['items']).map((item): Coupon => {
        const row = record(item);
        if (typeof row['is_active'] !== 'boolean') throw new Error('Invalid coupon status.');
        const startsAt = text(row['starts_at']);
        const endsAt = row['ends_at'] === null ? null : text(row['ends_at']);
        if (
          !Number.isFinite(Date.parse(startsAt)) ||
          (endsAt && !Number.isFinite(Date.parse(endsAt)))
        )
          throw new Error('Invalid coupon dates.');
        return {
          code: text(row['code']),
          percentage: amount(row['percentage']),
          minimum: amount(row['minimum_subtotal']),
          currency: text(row['currency']),
          startsAt,
          endsAt,
          active: row['is_active'],
          version: amount(row['version']),
        };
      }),
    };
  }
  async save(code: string, expected: number | null, value: CouponInput): Promise<void> {
    await this.request('save_admin_coupon', { p_code: code, p_expected: expected, p_value: value });
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) {
      if (error.code === '42501') throw new CouponError('ACCESS_ERROR');
      if (error.code === '23505') throw new CouponError('DUPLICATE');
      if (error.code === '40001') throw new CouponError('CONFLICT');
      if (['PGRST202', '42883', '42P01'].includes(error.code))
        throw new CouponError('SETUP_REQUIRED');
      if (['22023', '22007', '22008', '22P02', '23514'].includes(error.code))
        throw new CouponError('INVALID');
      throw new CouponError('REQUEST_ERROR');
    }
    return data;
  }
}

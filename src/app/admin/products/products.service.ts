import { StorefrontCache } from '../../shared/services/storefront-cache';
import { inject, Injectable } from '@angular/core';
import { AdminMedia, AdminMediaError } from '../shared/services/admin-media';
import { SupabaseService } from '../../core/services/supabase';
import { AdminCounts } from '../shared/services/admin-counts';
import {
  AdminProduct,
  ProductInput,
  parseOptions,
  parseColorOptions,
  parseProduct,
  parseProducts,
} from './product.model';

export class ProductError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
@Injectable()
export class ProductsService {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly counts = inject(AdminCounts);
  private readonly client = inject(SupabaseService).client;
  private readonly media = inject(AdminMedia);

  async options(signal: AbortSignal) {
    const [options, colors] = await Promise.all([
      this.request('get_admin_product_options', {}, signal),
      this.request('manage_catalog_options', { p_kind: 'colors', p_option: null }, signal),
    ]);
    return { ...parseOptions(options), colors: parseColorOptions(colors) };
  }
  async list(search: string, status: string, page: number, size: number, signal: AbortSignal) {
    return parseProducts(
      await this.request(
        'get_admin_products',
        { p_search: search, p_status: status, p_page: page, p_size: size },
        signal,
      ),
    );
  }
  async detail(id: string, signal: AbortSignal): Promise<AdminProduct | null> {
    const value = await this.request('get_admin_product', { p_id: id }, signal);
    return value === null ? null : parseProduct(value);
  }
  async addColor(id: string, name: string, hexCode: string) {
    const colors = parseColorOptions(
      await this.request('manage_catalog_options', {
        p_kind: 'colors',
        p_option: { id, name: name.trim(), hex_code: hexCode, is_active: true },
      }),
    );
    const color = colors.find((option) => option.id === id);
    if (!color) throw new ProductError('SAVE_ERROR');
    return color;
  }
  async save(
    id: string,
    expected: string | null,
    product: ProductInput,
    publish: boolean,
  ): Promise<AdminProduct> {
    return parseProduct(
      await this.request('save_admin_product', {
        p_id: id,
        p_expected: expected,
        p_product: product,
        p_publish: publish,
      }),
    );
  }
  async upload(file: File): Promise<string> {
    try {
      return await this.media.upload(file);
    } catch (error) {
      throw new ProductError(error instanceof AdminMediaError ? error.key : 'UPLOAD_ERROR');
    }
  }
  canOptimize(url: string): boolean {
    return this.media.canOptimize(url);
  }
  async optimizeImage(url: string) {
    try {
      return await this.media.optimizeExisting(url);
    } catch {
      throw new ProductError('UPLOAD_ERROR');
    }
  }
  /** Saves the display rate from the store currency to `currency` (null removes it). */
  async saveCurrencyRate(currency: string, rate: number | null): Promise<void> {
    await this.request('save_currency_rate', { p_currency: currency, p_rate: rate });
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) {
      if (error.code === '23505' || error.message.includes('Option name already exists'))
        throw new ProductError('DUPLICATE');
      if (error.message.includes('INVENTORY_CONFLICT')) throw new ProductError('STOCK_CONFLICT');
      if (error.message.includes('STOCK_BELOW_RESERVED')) throw new ProductError('STOCK_RESERVED');
      if (error.code === '40001') throw new ProductError('CONFLICT');
      if (error.code === '42501') throw new ProductError('ACCESS_ERROR');
      if (error.message.includes('PRODUCT_PUBLISH_REQUIREMENTS'))
        throw new ProductError('PUBLISH_REQUIREMENTS');
      if (['22023', '22P02', '23514', '23503'].includes(error.code))
        throw new ProductError('INVALID');
      throw new ProductError('LOAD_ERROR');
    }
    if (name.startsWith('save_') || name.startsWith('delete_')) this.storefrontCache.invalidate();
    if (name === 'save_admin_product' || name === 'delete_admin_product') this.counts.refresh();
    return data;
  }
}

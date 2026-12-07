import { inject, Injectable } from '@angular/core';
import { AuthService } from '../../core/services/auth';
import { SupabaseService } from '../../core/services/supabase';
import {
  AdminProduct,
  ProductInput,
  parseOptions,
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
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  async options(signal: AbortSignal) {
    return parseOptions(await this.request('get_admin_product_options', {}, signal));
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
    const extensions: Readonly<Record<string, string>> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const extension = extensions[file.type];
    if (!extension || file.size === 0 || file.size > 5 * 1024 * 1024)
      throw new ProductError('UPLOAD_INVALID');
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
    } catch {
      throw new ProductError('UPLOAD_INVALID');
    }
    const user = this.auth.user();
    if (!user) throw new ProductError('ACCESS_ERROR');
    const path = user.id + '/' + crypto.randomUUID() + '.' + extension;
    const { error } = await this.client.storage
      .from('product-media')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new ProductError('UPLOAD_ERROR');
    return this.client.storage.from('product-media').getPublicUrl(path).data.publicUrl;
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) {
      if (error.code === '23505') throw new ProductError('DUPLICATE');
      if (error.code === '40001') throw new ProductError('CONFLICT');
      if (error.code === '42501') throw new ProductError('ACCESS_ERROR');
      if (error.message.includes('PRODUCT_PUBLISH_REQUIREMENTS'))
        throw new ProductError('PUBLISH_REQUIREMENTS');
      if (['22023', '22P02', '23514', '23503'].includes(error.code))
        throw new ProductError('INVALID');
      throw new ProductError('LOAD_ERROR');
    }
    return data;
  }
}

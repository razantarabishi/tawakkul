import { inject, Injectable } from '@angular/core';
import { AuthService } from '../../../core/services/auth';
import { SupabaseService } from '../../../core/services/supabase';
import { optimizeImage } from '../../../shared/utils/optimize-image';

export class AdminMediaError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
@Injectable()
export class AdminMedia {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  canOptimize(url: string): boolean {
    try {
      const prefix = new URL(
        this.client.storage.from('product-media').getPublicUrl('').data.publicUrl,
      );
      const target = new URL(url);
      const path = prefix.pathname.endsWith('/') ? prefix.pathname : prefix.pathname + '/';
      return (
        target.origin === prefix.origin &&
        target.pathname.startsWith(path) &&
        !target.search
      );
    } catch {
      return false;
    }
  }
  async optimizeExisting(
    url: string,
  ): Promise<{ url: string; originalBytes: number; optimizedBytes: number }> {
    if (!this.canOptimize(url) || !this.auth.user()) throw new AdminMediaError('UPLOAD_INVALID');
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new AdminMediaError('UPLOAD_ERROR');
    const blob = await response.blob();
    const file = new File([blob], 'image', { type: blob.type });
    const optimized = await this.prepare(file);
    return {
      url: optimized === file ? url : await this.store(optimized),
      originalBytes: file.size,
      optimizedBytes: optimized.size,
    };
  }
  async list(offset: number, signal: AbortSignal): Promise<readonly string[]> {
    const user = this.auth.user();
    if (!user) throw new AdminMediaError('ACCESS_ERROR');
    const { data, error } = await this.client.storage
      .from('product-media')
      .list(
        user.id,
        { limit: 24, offset, sortBy: { column: 'created_at', order: 'desc' } },
        { signal },
      );
    if (error) throw new AdminMediaError('UPLOAD_ERROR');
    return (data ?? [])
      .filter((file) => file.id && /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(file.name))
      .map(
        (file) =>
          this.client.storage.from('product-media').getPublicUrl(user.id + '/' + file.name).data
            .publicUrl,
      );
  }

  async upload(file: File): Promise<string> {
    return this.store(await this.prepare(file));
  }
  private async prepare(file: File): Promise<File> {
    const extensions: Readonly<Record<string, string>> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const extension = extensions[file.type];
    if (!extension || file.size === 0 || file.size > 5 * 1024 * 1024)
      throw new AdminMediaError('UPLOAD_INVALID');
    try {
      return await optimizeImage(file);
    } catch {
      throw new AdminMediaError('UPLOAD_INVALID');
    }
  }
  private async store(file: File): Promise<string> {
    const extensions: Readonly<Record<string, string>> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const user = this.auth.user();
    if (!user) throw new AdminMediaError('ACCESS_ERROR');
    const path = user.id + '/' + crypto.randomUUID() + '.' + extensions[file.type];
    const { error } = await this.client.storage
      .from('product-media')
      .upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
    if (error) throw new AdminMediaError('UPLOAD_ERROR');
    return this.client.storage.from('product-media').getPublicUrl(path).data.publicUrl;
  }
}

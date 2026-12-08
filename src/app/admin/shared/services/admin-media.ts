import { inject, Injectable } from '@angular/core';
import { AuthService } from '../../../core/services/auth';
import { SupabaseService } from '../../../core/services/supabase';

export class AdminMediaError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
@Injectable()
export class AdminMedia {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  async upload(file: File): Promise<string> {
    const extensions: Readonly<Record<string, string>> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const extension = extensions[file.type];
    if (!extension || file.size === 0 || file.size > 5 * 1024 * 1024)
      throw new AdminMediaError('UPLOAD_INVALID');
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
    } catch {
      throw new AdminMediaError('UPLOAD_INVALID');
    }
    const user = this.auth.user();
    if (!user) throw new AdminMediaError('ACCESS_ERROR');
    const path = user.id + '/' + crypto.randomUUID() + '.' + extension;
    const { error } = await this.client.storage
      .from('product-media')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new AdminMediaError('UPLOAD_ERROR');
    return this.client.storage.from('product-media').getPublicUrl(path).data.publicUrl;
  }
}

import { StorefrontCache } from '../../shared/services/storefront-cache';
import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import {
  CategoryInput,
  CollectionInput,
  CollectionEditorInput,
  parseCollectionEditor,
  parseCatalog,
} from './catalog-management.model';

export class CatalogError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
@Injectable()
export class CatalogManagementService {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly client = inject(SupabaseService).client;
  async editor(id: string | null, signal: AbortSignal) {
    return parseCollectionEditor(
      await this.request('get_admin_collection_editor', { p_id: id }, signal),
    );
  }
  async saveEditor(
    id: string,
    expected: string | null,
    membership: string,
    value: CollectionEditorInput,
  ) {
    return parseCollectionEditor(
      await this.request('save_admin_collection_editor', {
        p_id: id,
        p_expected: expected,
        p_membership: membership,
        p_value: value,
      }),
    );
  }
  async load(signal: AbortSignal) {
    return parseCatalog(await this.request('get_admin_catalog_management', {}, signal));
  }
  async saveCategory(id: string, expected: string | null, value: CategoryInput): Promise<void> {
    await this.request('save_admin_category', { p_id: id, p_expected: expected, p_value: value });
  }
  async saveCollection(id: string, expected: string | null, value: CollectionInput): Promise<void> {
    await this.request('save_admin_collection', { p_id: id, p_expected: expected, p_value: value });
  }
  async reorder(ids: readonly string[], expected: readonly { id: string; version: string }[]) {
    return parseCatalog(
      await this.request('reorder_admin_categories_and_load', { p_ids: ids, p_expected: expected }),
    );
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) {
      if (error.code === '40001') throw new CatalogError('CONFLICT');
      if (error.code === '23505') throw new CatalogError('DUPLICATE');
      if (error.code === '42501') throw new CatalogError('ACCESS_ERROR');
      if (['PGRST202', '42883'].includes(error.code)) throw new CatalogError('SETUP_REQUIRED');
      if (['22023', '22P02', '23514', '23503'].includes(error.code))
        throw new CatalogError('INVALID');
      throw new CatalogError('REQUEST_ERROR');
    }
    if (name.startsWith('save_') || name.startsWith('delete_') || name.startsWith('reorder_'))
      this.storefrontCache.invalidate();
    return data;
  }
}

import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth';
import { SupabaseService } from '../../core/services/supabase';

export interface CustomerProfile {
  readonly id: string;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly phone: string | null;
  readonly avatarUrl: string | null;
  readonly avatarDisplayUrl: string | null;
}

export interface ProfileDetails {
  readonly firstName: string;
  readonly lastName: string;
  readonly phone: string;
}

const AVATAR_BUCKET = 'customer-avatars';
const AVATAR_URL_SECONDS = 3600;
const AVATAR_REFRESH_MARGIN_MS = 60_000;

interface CachedAvatar {
  readonly userId: string;
  readonly avatarUrl: string;
  readonly displayUrl: string;
  readonly expiresAt: number;
}
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export class AvatarUploadError extends Error {
  constructor(readonly reason: 'type' | 'size' | 'invalid' | 'upload') {
    super('Unable to upload avatar.');
  }
}

function nullableText(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  if (value !== null && typeof value !== 'string') throw new Error('Invalid profile field.');
  return value;
}

function parseProfile(value: unknown): CustomerProfile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid customer profile.');
  }
  const row: Record<string, unknown> = Object.fromEntries(Object.entries(value));
  const id = row['id'];
  if (typeof id !== 'string') throw new Error('Invalid profile identifier.');
  const avatarUrl = nullableText(row, 'avatar_url');
  // Invalid historic image URLs fall back to initials without hiding profile details.
  let safeAvatarUrl: string | null = null;
  try {
    if (avatarUrl && new URL(avatarUrl).protocol === 'https:') safeAvatarUrl = avatarUrl;
  } catch {
    /* Keep the initials fallback. */
  }
  return {
    id,
    firstName: nullableText(row, 'first_name'),
    lastName: nullableText(row, 'last_name'),
    phone: nullableText(row, 'phone'),
    avatarUrl: safeAvatarUrl,
    avatarDisplayUrl: null,
  };
}

const PROFILE_COLUMNS = 'id,first_name,last_name,phone,avatar_url';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly client = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly avatar = signal<CachedAvatar | null>(null);
  private sessionVersion = 0;

  constructor() {
    let userId = this.auth.user()?.id;
    const { data } = this.client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || session?.user.id !== userId) {
        this.sessionVersion++;
        this.avatar.set(null);
      }
      userId = session?.user.id;
    });
    inject(DestroyRef).onDestroy(() => data.subscription.unsubscribe());
  }

  cachedAvatarDisplayUrl(userId: string): string | null {
    const cached = this.avatar();
    return cached?.userId === userId && cached.expiresAt > Date.now() ? cached.displayUrl : null;
  }

  async load(userId: string, signal: AbortSignal): Promise<CustomerProfile | null> {
    const sessionVersion = this.sessionVersion;
    const { data, error } = await this.client
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', userId)
      .abortSignal(signal)
      .maybeSingle();
    if (error) throw new Error('Unable to load customer profile.');
    const value: unknown = data;
    return value === null ? null : this.withAvatarDisplay(parseProfile(value), sessionVersion);
  }

  async update(userId: string, details: ProfileDetails): Promise<CustomerProfile> {
    const sessionVersion = this.sessionVersion;
    const { data, error } = await this.client
      .from('profiles')
      .update({
        first_name: details.firstName.trim(),
        last_name: details.lastName.trim(),
        phone: details.phone.trim() || null,
      })
      .eq('id', userId)
      .select(PROFILE_COLUMNS)
      .single();
    if (error) throw new Error('Unable to save customer profile.');
    const value: unknown = data;
    return this.withAvatarDisplay(parseProfile(value), sessionVersion);
  }

  async uploadAvatar(
    userId: string,
    file: File,
    previousUrl: string | null,
  ): Promise<CustomerProfile> {
    const sessionVersion = this.sessionVersion;
    const extension = AVATAR_EXTENSIONS[file.type];
    if (!extension) throw new AvatarUploadError('type');
    if (file.size === 0 || file.size > AVATAR_MAX_BYTES) throw new AvatarUploadError('size');
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
    } catch {
      throw new AvatarUploadError('invalid');
    }

    const bucket = this.client.storage.from(AVATAR_BUCKET);
    // Unique filenames avoid stale cached images and never overwrite the current photo.
    const path = `${userId}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await bucket.upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) throw new AvatarUploadError('upload');

    // This stable locator is stored in profiles. The bucket is private: this URL
    // does not grant public access, and is signed only when displaying the image.
    const avatarUrl = bucket.getPublicUrl(path).data.publicUrl;
    try {
      const expiresAt = Date.now() + AVATAR_URL_SECONDS * 1000 - AVATAR_REFRESH_MARGIN_MS;
      const { data: signed, error: signingError } = await bucket.createSignedUrl(
        path,
        AVATAR_URL_SECONDS,
      );
      if (signingError || !signed) throw new AvatarUploadError('upload');
      const { data, error } = await this.client
        .from('profiles')
        .update({ avatar_url: avatarUrl })
        .eq('id', userId)
        .select(PROFILE_COLUMNS)
        .single();
      if (error) throw new AvatarUploadError('upload');
      const value: unknown = data;
      const profile = parseProfile(value);
      this.cacheAvatar(profile, signed.signedUrl, expiresAt, sessionVersion);
      const previousPath = this.avatarPath(previousUrl, userId);
      if (previousPath) await this.removeUnreferencedAvatar(userId, previousPath);
      return { ...profile, avatarDisplayUrl: signed.signedUrl };
    } catch {
      // Re-read before cleanup: a network failure could follow a committed update.
      // Retain the file if the reference cannot be checked, rather than break a photo.
      await this.removeUnreferencedAvatar(userId, path);
      throw new AvatarUploadError('upload');
    }
  }

  private avatarPath(url: string | null, userId: string): string | null {
    const prefix = this.client.storage.from(AVATAR_BUCKET).getPublicUrl(`${userId}/`)
      .data.publicUrl;
    if (!url?.startsWith(prefix)) return null;
    const file = url.slice(prefix.length);
    return /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(file) ? `${userId}/${file}` : null;
  }

  private async withAvatarDisplay(
    profile: CustomerProfile,
    sessionVersion: number,
  ): Promise<CustomerProfile> {
    const path = this.avatarPath(profile.avatarUrl, profile.id);
    if (!path) {
      if (this.sessionVersion === sessionVersion) this.avatar.set(null);
      return { ...profile, avatarDisplayUrl: profile.avatarUrl };
    }
    const cached = this.avatar();
    if (
      cached?.userId === profile.id &&
      cached.avatarUrl === profile.avatarUrl &&
      cached.expiresAt > Date.now()
    ) {
      return { ...profile, avatarDisplayUrl: cached.displayUrl };
    }
    const expiresAt = Date.now() + AVATAR_URL_SECONDS * 1000 - AVATAR_REFRESH_MARGIN_MS;
    const { data, error } = await this.client.storage
      .from(AVATAR_BUCKET)
      .createSignedUrl(path, AVATAR_URL_SECONDS);
    if (!error && data) this.cacheAvatar(profile, data.signedUrl, expiresAt, sessionVersion);
    return { ...profile, avatarDisplayUrl: error ? null : (data?.signedUrl ?? null) };
  }

  private cacheAvatar(
    profile: CustomerProfile,
    displayUrl: string,
    expiresAt: number,
    sessionVersion: number,
  ): void {
    // Late requests from a previous session must not repopulate the private cache.
    if (
      this.sessionVersion !== sessionVersion ||
      this.auth.user()?.id !== profile.id ||
      !profile.avatarUrl
    )
      return;
    this.avatar.set({ userId: profile.id, avatarUrl: profile.avatarUrl, displayUrl, expiresAt });
  }

  private async removeUnreferencedAvatar(userId: string, path: string): Promise<void> {
    try {
      const { data, error } = await this.client
        .from('profiles')
        .select('avatar_url')
        .eq('id', userId)
        .single();
      if (error || !data) return;
      const row: unknown = data;
      if (typeof row !== 'object' || row === null || !('avatar_url' in row)) return;
      const url = row.avatar_url;
      if (url !== null && typeof url !== 'string') return;
      if (this.avatarPath(url, userId) === path) return;
      await this.client.storage.from(AVATAR_BUCKET).remove([path]);
    } catch {
      // Cleanup is best effort and must not turn a saved photo into a failed upload.
    }
  }
}

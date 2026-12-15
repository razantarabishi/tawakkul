import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';
import { AuthService } from '../../core/services/auth';
import { ResponseCache } from '../utils/response-cache';

const INVALIDATION_KEY = 'tawakkul:public-content-revision';

/** Only published storefront content belongs here; never profiles, orders or quotes. */
@Injectable({ providedIn: 'root' })
export class StorefrontCache {
  private readonly responses = new ResponseCache();
  private readonly auth = inject(AuthService);
  private readonly window = inject(DOCUMENT).defaultView;
  private owner: string | null | undefined;
  constructor() {
    effect(() => this.synchronize());
    if (this.window)
      fromEvent<StorageEvent>(this.window, 'storage')
        .pipe(takeUntilDestroyed())
        .subscribe((event) => {
          if (event.key === INVALIDATION_KEY) this.responses.clear();
        });
  }
  private synchronize(): void {
    const owner = this.auth.user()?.id ?? null;
    if (owner !== this.owner) {
      this.responses.clear();
      this.owner = owner;
    }
  }
  read(
    key: string,
    loader: (signal: AbortSignal) => Promise<unknown>,
    signal: AbortSignal,
  ): Promise<unknown> {
    this.synchronize();
    return this.responses.read(key, loader, signal);
  }
  invalidate(): void {
    this.responses.clear();
    try {
      this.window?.localStorage.setItem(INVALIDATION_KEY, crypto.randomUUID());
    } catch {
      /* Caching must also work when browser storage is unavailable. */
    }
  }
}

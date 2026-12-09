import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth';
import { CatalogProduct } from '../catalog/catalog';
import { ProductVariant } from '../catalog/catalog-content';
import { Tailoring } from '../../shared/models/tailoring';

export interface BagLine {
  readonly id: string;
  readonly product: CatalogProduct;
  readonly variant: ProductVariant;
  readonly quantity: number;
  readonly tailoring: Tailoring | null;
}

// Measurements stay in memory, scoped to this guest/account session. Signing out
// or changing account clears the bag rather than exposing another person's data.
@Injectable({ providedIn: 'root' })
export class CartState {
  private readonly auth = inject(AuthService);
  private readonly state = signal<{ owner: string | null; lines: readonly BagLine[] }>({
    owner: null,
    lines: [],
  });
  readonly lines = computed(() =>
    this.state().owner === (this.auth.user()?.id ?? null) ? this.state().lines : [],
  );
  readonly count = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));
  private readonly revision = signal(crypto.randomUUID());
  readonly pending = signal(false);
  readonly openRequested = signal(false);
  readonly requestKey = this.revision.asReadonly();
  constructor() {
    effect(() => {
      const owner = this.auth.user()?.id ?? null;
      if (this.state().owner !== owner)
        this.state.update((state) => ({
          owner,
          lines: state.owner === null && owner !== null ? state.lines : [],
        }));
    });
  }
  add(
    product: CatalogProduct,
    variant: ProductVariant,
    quantity: number,
    tailoring: Tailoring | null,
  ): boolean {
    if (
      this.pending() ||
      this.lines().length >= 50 ||
      this.lines()
        .filter((line) => line.variant.id === variant.id)
        .reduce((total, line) => total + line.quantity, quantity) > 99
    )
      return false;
    const owner = this.auth.user()?.id ?? null;
    this.state.set({
      owner,
      lines: [...this.lines(), { id: crypto.randomUUID(), product, variant, quantity, tailoring }],
    });
    this.revision.set(crypto.randomUUID());
    this.openRequested.set(true);
    return true;
  }
  remove(id: string): void {
    if (this.pending()) return;
    this.state.update((state) => ({
      ...state,
      lines: state.lines.filter((line) => line.id !== id),
    }));
    this.revision.set(crypto.randomUUID());
  }
  clear(): void {
    this.state.update((state) => ({ ...state, lines: [] }));
    this.revision.set(crypto.randomUUID());
  }
}

import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth';
import { CatalogProduct } from '../catalog/catalog';
import { ProductVariant } from '../catalog/catalog-content';
import { MEASUREMENTS, Tailoring } from '../../shared/models/tailoring';
import { LanguageService } from '../../shared/services/language.service';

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
  private readonly language = inject(LanguageService);
  private readonly state = signal<{ owner: string | null; lines: readonly BagLine[] }>({
    owner: null,
    lines: [],
  });
  readonly lines = computed(() =>
    this.state().owner === (this.auth.user()?.id ?? null) ? this.state().lines : [],
  );
  readonly count = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));
  readonly totals = computed(() => {
    const totals = new Map<string, number>();
    for (const line of this.lines())
      totals.set(
        line.product.currency,
        (totals.get(line.product.currency) ?? 0) + line.variant.price * line.quantity,
      );
    return [...totals].map(([currency, amount]) => ({ currency, amount }));
  });
  money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
      amount,
    );
  }
  setQuantity(id: string, quantity: number): boolean {
    const line = this.lines().find((line) => line.id === id);
    if (
      this.pending() ||
      !line ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      this.lines()
        .filter((other) => other.id !== id && other.variant.id === line.variant.id)
        .reduce((sum, other) => sum + other.quantity, quantity) > 99
    )
      return false;
    this.state.update((state) => ({
      ...state,
      lines: state.lines.map((line) => (line.id === id ? { ...line, quantity } : line)),
    }));
    this.revision.set(crypto.randomUUID());
    return true;
  }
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
    const matching = this.lines().find(
      (line) =>
        line.product.id === product.id &&
        line.variant.id === variant.id &&
        (line.tailoring === null
          ? tailoring === null
          : tailoring !== null &&
            line.tailoring.notes === tailoring.notes &&
            MEASUREMENTS.every(({ key }) => line.tailoring?.values[key] === tailoring.values[key])),
    );
    if (
      this.pending() ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      (!matching && this.lines().length >= 50) ||
      this.lines()
        .filter((line) => line.variant.id === variant.id)
        .reduce((total, line) => total + line.quantity, quantity) > 99
    )
      return false;
    const owner = this.auth.user()?.id ?? null;
    this.state.set({
      owner,
      lines: matching
        ? this.lines().map((line) =>
            line.id === matching.id ? { ...line, quantity: line.quantity + quantity } : line,
          )
        : [...this.lines(), { id: crypto.randomUUID(), product, variant, quantity, tailoring }],
    });
    this.revision.set(crypto.randomUUID());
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

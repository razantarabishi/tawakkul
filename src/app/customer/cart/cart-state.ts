import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { AuthService } from '../../core/services/auth';
import { CatalogProduct } from '../catalog/catalog';
import { ProductVariant } from '../catalog/catalog-content';
import { MEASUREMENTS, Tailoring } from '../../shared/models/tailoring';
import { LanguageService } from '../../shared/services/language.service';
import { SupabaseService } from '../../core/services/supabase';
import { StorefrontCache } from '../../shared/services/storefront-cache';
import { record } from '../catalog/catalog';
import { readBag, writeBag } from './cart-storage';

export interface BagLine {
  readonly id: string;
  readonly product: CatalogProduct;
  readonly variant: ProductVariant;
  /** Photo of the chosen colour, captured when added, so each colour line shows its own image. */
  readonly imageUrl: string | null;
  readonly quantity: number;
  readonly tailoring: Tailoring | null;
}
/** ADDED: saved. LIMIT: bag line/unit limits. STOCK: this colour/size cannot supply it. */
export type BagResult = 'ADDED' | 'LIMIT' | 'STOCK' | 'ERROR';

// The bag (measurements included) is scoped to this guest/account session and kept
// on this device across reloads. Signing out or changing account clears it, here
// and in storage, rather than exposing another person's data.
@Injectable({ providedIn: 'root' })
export class CartState {
  private readonly auth = inject(AuthService);
  private readonly language = inject(LanguageService);
  private readonly client = inject(SupabaseService).client;
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly storage = inject(DOCUMENT).defaultView?.localStorage;
  /** True once the saved bag was restored, so an empty start never overwrites it. */
  private readonly restored = signal(false);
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
  /** Changes a line's quantity; an increase is first checked against that colour/size's stock. */
  async setQuantity(id: string, quantity: number): Promise<BagResult> {
    const line = this.lines().find((line) => line.id === id);
    if (
      this.pending() ||
      !line ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      this.variantUnits(line.variant.id, id) + quantity > 99
    )
      return 'LIMIT';
    if (quantity > line.quantity) {
      const result = await this.check(
        line.variant.id,
        this.variantUnits(line.variant.id, id) + quantity,
      );
      if (result !== 'ADDED') return result;
    }
    this.state.update((state) => ({
      ...state,
      lines: state.lines.map((line) => (line.id === id ? { ...line, quantity } : line)),
    }));
    this.revision.set(crypto.randomUUID());
    return 'ADDED';
  }
  /** Units of a variant already in the bag, optionally leaving out one line. */
  private variantUnits(variantId: string, except = ''): number {
    return this.lines()
      .filter((line) => line.variant.id === variantId && line.id !== except)
      .reduce((sum, line) => sum + line.quantity, 0);
  }
  /**
   * Current availability of each colour/size of a product, read live (never cached) so
   * a size sold out or restocked since the page was cached shows correctly.
   */
  async availability(
    productId: string,
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, boolean>> {
    const { data, error } = await this.client
      .rpc('get_product_availability', { p_product_id: productId })
      .abortSignal(signal);
    if (error || !Array.isArray(data)) throw new Error('Unable to load availability.');
    return new Map(
      data.map((value: unknown) => {
        const row = record(value);
        if (typeof row['id'] !== 'string' || typeof row['inStock'] !== 'boolean')
          throw new Error('Invalid availability.');
        return [row['id'], row['inStock']];
      }),
    );
  }
  /**
   * Asks the server whether this exact colour/size variant can supply the units.
   * The answer is yes/no only; checkout validates again and deducts atomically.
   */
  private async check(variantId: string, units: number): Promise<BagResult> {
    this.pending.set(true);
    try {
      const { data, error } = await this.client.rpc('check_bag_availability', {
        p_items: [{ variant_id: variantId, quantity: units }],
      });
      if (error) return 'ERROR';
      const unavailable = record(data)['unavailable'];
      if (!Array.isArray(unavailable)) return 'ERROR';
      if (!unavailable.includes(variantId)) return 'ADDED';
      // Product pages reload current availability next time they are opened.
      this.storefrontCache.invalidate();
      return 'STOCK';
    } catch {
      return 'ERROR';
    } finally {
      this.pending.set(false);
    }
  }
  private readonly revision = signal(crypto.randomUUID());
  readonly pending = signal(false);
  readonly openRequested = signal(false);
  readonly requestKey = this.revision.asReadonly();
  constructor() {
    // Restore after the session is known, so the saved owner can be compared.
    effect(() => {
      if (!this.auth.ready() || this.restored()) return;
      const owner = this.auth.user()?.id ?? null;
      untracked(() => {
        const saved = readBag(this.storage);
        if (saved && saved.owner === owner && !this.state().lines.length)
          this.state.set({ owner, lines: saved.lines });
        this.restored.set(true);
      });
    });
    effect(() => {
      const state = this.state();
      if (this.restored()) writeBag(this.storage, state);
    });
    effect(() => {
      const owner = this.auth.user()?.id ?? null;
      if (this.state().owner !== owner)
        this.state.update((state) => ({
          owner,
          lines: state.owner === null && owner !== null ? state.lines : [],
        }));
    });
  }
  async add(
    product: CatalogProduct,
    variant: ProductVariant,
    quantity: number,
    tailoring: Tailoring | null,
    imageUrl: string | null = product.imageUrl,
  ): Promise<BagResult> {
    if (
      this.pending() ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      this.variantUnits(variant.id) + quantity > 99
    )
      return 'LIMIT';
    if (!variant.inStock) return 'STOCK';
    // Checkout counts every line of a variant, made-to-measure included, so check the same total.
    const result = await this.check(variant.id, this.variantUnits(variant.id) + quantity);
    if (result !== 'ADDED') return result;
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
      return 'LIMIT';
    const owner = this.auth.user()?.id ?? null;
    this.state.set({
      owner,
      lines: matching
        ? this.lines().map((line) =>
            line.id === matching.id ? { ...line, quantity: line.quantity + quantity } : line,
          )
        : [
            ...this.lines(),
            { id: crypto.randomUUID(), product, variant, imageUrl, quantity, tailoring },
          ],
    });
    this.revision.set(crypto.randomUUID());
    return 'ADDED';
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

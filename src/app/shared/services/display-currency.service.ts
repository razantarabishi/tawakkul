import { computed, inject, Injectable, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { SupabaseService } from '../../core/services/supabase';
import { LanguageService } from './language.service';

export interface CurrencyRate {
  /** Store currency the prices are saved and charged in, e.g. USD. */
  readonly base: string;
  /** Extra currency shoppers may view prices in, e.g. EUR. */
  readonly currency: string;
  /** Units of `currency` for one unit of `base`. */
  readonly rate: number;
}

/** Extra currency managers set a rate for, so shoppers can view prices in it. */
export const DISPLAY_CURRENCY = 'EUR';
const STORAGE_KEY = 'tawakkul.currency';
const CODE = /^[A-Z]{3}$/;

/**
 * Currency shoppers view prices in. Prices are stored and charged in the store
 * currency; another currency is display-only, converted with the rate a manager
 * set. Checkout and orders always use the store currency.
 */
@Injectable({ providedIn: 'root' })
export class DisplayCurrency {
  private readonly client = inject(SupabaseService).client;
  private readonly language = inject(LanguageService);
  private readonly document = inject(DOCUMENT);
  private readonly loaded = signal<readonly CurrencyRate[]>([]);
  private readonly chosen = signal<string | null>(this.restore());
  private loading: Promise<void> | null = null;

  readonly rates = this.loaded.asReadonly();
  /** Store currency, known once rates are loaded; null when no extra currency exists. */
  readonly base = computed(() => this.loaded()[0]?.base ?? null);
  /** Currencies offered to shoppers: the store currency first, then each rated currency. */
  readonly options = computed(() => {
    const base = this.base();
    return base ? [base, ...this.loaded().map((rate) => rate.currency)] : [];
  });
  /** Selected display currency; the store currency by default. */
  readonly selected = computed(() => {
    const chosen = this.chosen();
    return chosen && this.options().includes(chosen) ? chosen : this.base();
  });
  /** True while prices are shown in a currency other than the one charged. */
  readonly converted = computed(() => {
    const selected = this.selected();
    return selected !== null && selected !== this.base();
  });

  constructor() {
    void this.load();
  }

  /** Loads current rates (again after a manager changes one). */
  load(force = false): Promise<void> {
    if (this.loading && !force) return this.loading;
    this.loading = (async () => {
      const { data, error } = await this.client
        .from('currency_rates')
        .select('base_currency,currency,rate')
        .order('currency');
      if (error || !Array.isArray(data)) return;
      const rows: readonly unknown[] = data;
      const rates: CurrencyRate[] = [];
      for (const row of rows) {
        if (typeof row !== 'object' || row === null) continue;
        const base = 'base_currency' in row ? row.base_currency : null;
        const currency = 'currency' in row ? row.currency : null;
        const rate = 'rate' in row ? Number(row.rate) : NaN;
        if (
          typeof base === 'string' &&
          typeof currency === 'string' &&
          CODE.test(base) &&
          CODE.test(currency) &&
          Number.isFinite(rate) &&
          rate > 0
        )
          rates.push({ base, currency, rate });
      }
      // Only one store currency exists; ignore rows left from an older one.
      const base = rates[0]?.base;
      this.loaded.set(rates.filter((rate) => rate.base === base));
    })();
    return this.loading;
  }

  select(currency: string): void {
    if (!this.options().includes(currency)) return;
    this.chosen.set(currency);
    try {
      this.document.defaultView?.localStorage.setItem(STORAGE_KEY, currency);
    } catch {
      // The choice still applies for this visit when storage is unavailable.
    }
  }

  /** Rate from `from` to `to`, or null when no rate is set. */
  rate(from: string, to: string): number | null {
    if (from === to) return 1;
    return this.loaded().find((rate) => rate.base === from && rate.currency === to)?.rate ?? null;
  }

  /** Formats an amount saved in `currency`, converted to the selected currency when a rate exists. */
  format(amount: number, currency: string): string {
    const selected = this.selected();
    const rate = selected ? this.rate(currency, selected) : null;
    return rate === null || !selected
      ? this.money(amount, currency)
      : this.money(amount * rate, selected);
  }

  /** Short symbol of a currency in the current language, e.g. $ or €. */
  symbol(currency: string): string {
    return (
      new Intl.NumberFormat(this.language.language(), {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol',
      })
        .formatToParts(0)
        .find((part) => part.type === 'currency')?.value ?? currency
    );
  }

  /** Formats an amount in exactly the given currency, without conversion. */
  money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
      amount,
    );
  }

  private restore(): string | null {
    try {
      const saved = this.document.defaultView?.localStorage.getItem(STORAGE_KEY) ?? null;
      return saved && CODE.test(saved) ? saved : null;
    } catch {
      return null;
    }
  }
}

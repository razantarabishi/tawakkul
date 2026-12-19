import { StorefrontCache } from '../../shared/services/storefront-cache';
import { computed, inject, Injectable, resource, signal } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { NotificationService } from '../../shared/services/notification.service';
import { LanguageService } from '../../shared/services/language.service';
import { DisplayCurrency } from '../../shared/services/display-currency.service';
import { CartState } from '../cart/cart-state';
import { array, number, record, text } from '../catalog/catalog';

export interface CheckoutContact {
  name: string;
  email: string;
  phone: string;
  address: string;
  apartment: string;
  city: string;
  region: string;
  postal: string;
  country: string;
  notes: string;
}
export interface CheckoutQuote {
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  currency: string;
  code: string;
}
interface CheckoutMethod {
  id: string;
  title: { en: string; ar: string };
  amount: number;
  currency: string;
}
function parseQuote(value: unknown): CheckoutQuote {
  const q = record(value);
  return {
    subtotal: number(q['subtotal']),
    shipping: number(q['shipping']),
    discount: number(q['discount']),
    total: number(q['total']),
    currency: text(q['currency']),
    code: text(q['code']),
  };
}
@Injectable({ providedIn: 'root' })
export class CheckoutState {
  private readonly storefrontCache = inject(StorefrontCache);
  private readonly client = inject(SupabaseService).client;
  private readonly bag = inject(CartState);
  private readonly language = inject(LanguageService);
  private readonly notifications = inject(NotificationService);
  private readonly currency = inject(DisplayCurrency);
  /** Currency the order is quoted and placed in: the one chosen in the switch. */
  private readonly orderCurrency = computed(() => this.currency.selected() ?? '');
  readonly options = resource({
    loader: async ({ abortSignal }) => {
      const value = record(await this.request('get_checkout_options', {}, abortSignal));
      return {
        methods: array(value['methods']).map((value) => {
          const m = record(value);
          const title = record(m['title']);
          return {
            id: text(m['id']),
            title: { en: text(title['en']), ar: text(title['ar']) },
            amount: number(m['amount']),
            currency: text(m['currency']),
          };
        }),
      };
    },
  });
  readonly methodId = signal('');
  readonly coupon = signal('');
  readonly applying = signal(false);
  readonly codeError = signal('');
  async savedContact(signal: AbortSignal): Promise<CheckoutContact | null> {
    const data = await this.request('get_saved_checkout_contact', {}, signal);
    if (data === null) return null;
    const value = record(data);
    return {
      name: text(value['name']),
      email: text(value['email']),
      phone: text(value['phone']),
      address: text(value['address']),
      apartment: text(value['apartment']),
      city: text(value['city']),
      region: text(value['region']),
      postal: text(value['postal']),
      country: text(value['country']),
      notes: '',
    };
  }
  readonly method = computed<CheckoutMethod | undefined>(() => {
    const methods = this.options.hasValue() ? this.options.value().methods : [];
    return methods.find((method) => method.id === this.methodId()) ?? methods[0];
  });
  readonly methodTitle = computed(() => {
    const m = this.method();
    return m ? m.title[this.language.language()] || m.title.en || m.title.ar : '';
  });
  methodLabel(title: { en: string; ar: string }): string {
    return title[this.language.language()] || title.en || title.ar;
  }
  private items() {
    return this.bag.lines().map((line) => ({
      variant_id: line.variant.id,
      quantity: line.quantity,
      expected_price: line.variant.price,
      custom_size: line.tailoring !== null,
      measurements: line.tailoring?.values ?? null,
      notes: line.tailoring?.notes ?? '',
    }));
  }
  readonly quote = resource({
    params: () =>
      this.bag.lines().length && this.method()
        ? {
            key: this.bag.requestKey(),
            method: this.method()!.id,
            code: this.coupon(),
            items: this.items(),
            currency: this.orderCurrency(),
          }
        : undefined,
    loader: async ({ params, abortSignal }) =>
      parseQuote(
        await this.request(
          'get_currency_checkout_quote',
          {
            p_items: params.items,
            p_method: params.method,
            p_code: params.code,
            p_currency: params.currency,
          },
          abortSignal,
        ),
      ),
  });
  readonly ready = computed(
    () =>
      this.quote.hasValue() &&
      !this.quote.isLoading() &&
      !this.quote.error() &&
      !this.applying() &&
      !this.bag.pending(),
  );
  async applyCode(code: string): Promise<void> {
    const method = this.method();
    if (this.applying() || this.bag.pending()) return;
    this.codeError.set('');
    if (!method) {
      this.codeError.set('CHECKOUT.UNAVAILABLE');
      return;
    }
    this.applying.set(true);
    const key = this.bag.requestKey();
    try {
      const result = parseQuote(
        await this.request('get_currency_checkout_quote', {
          p_items: this.items(),
          p_method: method.id,
          p_code: code.trim().toUpperCase(),
          p_currency: this.orderCurrency(),
        }),
      );
      if (key !== this.bag.requestKey() || method.id !== this.method()?.id) return;
      this.coupon.set(result.code);
      this.notifications.success(
        code.trim() ? 'CHECKOUT.COUPON_APPLIED' : 'CHECKOUT.COUPON_REMOVED',
      );
    } catch (error) {
      this.codeError.set(this.errorKey(error));
      this.notifications.error(this.errorKey(error));
    } finally {
      this.applying.set(false);
    }
  }
  async submit(contact: CheckoutContact): Promise<{ reference: number; quote: CheckoutQuote }> {
    if (!this.ready() || !this.quote.hasValue() || !this.method()) throw new Error('UNAVAILABLE');
    const quote = this.quote.value();
    // The total shown must be the one charged: wait for a re-quote after a switch.
    if (quote.currency !== (this.orderCurrency() || quote.currency))
      throw new Error('CONFIG_CHANGED');
    this.bag.pending.set(true);
    try {
      const result = record(
        await this.request('submit_currency_checkout_order', {
          p_key: this.bag.requestKey(),
          p_contact: { ...contact, locale: this.language.language() },
          p_items: this.items(),
          p_method: this.method()!.id,
          p_code: this.coupon(),
          p_currency: quote.currency,
          p_expected_total: quote.total,
        }),
      );
      const reference = number(result['reference']);
      if (!Number.isSafeInteger(reference) || reference < 1) throw new Error('UNAVAILABLE');
      return { reference, quote: parseQuote(result) };
    } finally {
      this.bag.pending.set(false);
    }
  }
  errorKey(error: unknown): string {
    return (
      'CHECKOUT.' +
      (error instanceof Error &&
      [
        'PRICE_CHANGED',
        'STOCK_CHANGED',
        'INVALID_CODE',
        'CURRENCY_MISMATCH',
        'INVALID_CONTACT',
        'CONFIG_CHANGED',
      ].includes(error.message)
        ? error.message
        : 'UNAVAILABLE')
    );
  }
  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) throw new Error(error.message);
    if (name === 'submit_currency_checkout_order') this.storefrontCache.invalidate();
    return data;
  }
}

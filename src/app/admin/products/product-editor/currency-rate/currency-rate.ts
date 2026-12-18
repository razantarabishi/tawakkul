import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFields } from '../../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../../shared/components/form-fields/form-field';
import {
  DISPLAY_CURRENCY,
  DisplayCurrency,
} from '../../../../shared/services/display-currency.service';
import { NotificationService } from '../../../../shared/services/notification.service';
import { ProductError, ProductsService } from '../../products.service';

/**
 * Euro view of the product price and the store-wide exchange rate used for it.
 * Prices are entered and charged in the store currency; euro is display-only.
 */
@Component({
  selector: 'app-currency-rate',
  imports: [TranslatePipe, FormFields],
  templateUrl: './currency-rate.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CurrencyRate {
  /** Store currency the prices are entered in, e.g. USD. */
  readonly baseCurrency = input.required<string>();
  /** Current prices of the product (all colours), in the store currency. */
  readonly prices = input<readonly number[]>([]);
  readonly disabled = input(false);

  private readonly currency = inject(DisplayCurrency);
  private readonly service = inject(ProductsService);
  private readonly notifications = inject(NotificationService);
  protected readonly code = DISPLAY_CURRENCY;
  protected readonly saving = signal(false);
  protected readonly control = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(0.000001),
    Validators.max(1000000),
  ]);
  protected readonly fields: readonly FormField[] = [
    {
      kind: 'number',
      id: 'product-display-rate',
      labelKey: 'ADMIN.PRODUCT_EDITOR.EUR_RATE',
      errorKey: 'ADMIN.PRODUCT_EDITOR.EUR_RATE_INVALID',
      control: this.control,
      min: 0.000001,
      max: 1000000,
      step: 'any',
      direction: 'ltr',
    },
  ];
  /** Saved rate from the store currency to euro, or null when none is set. */
  protected readonly rate = computed(() => {
    const base = this.baseCurrency();
    return base ? this.currency.rate(base, DISPLAY_CURRENCY) : null;
  });
  /** Euro price (or range when colours differ) with the saved rate. */
  protected readonly euroPrice = computed(() => {
    const rate = this.rate();
    const prices = this.prices().filter((price) => Number.isFinite(price) && price >= 0);
    if (rate === null || !prices.length) return null;
    const low = this.currency.money(Math.min(...prices) * rate, DISPLAY_CURRENCY);
    const high = this.currency.money(Math.max(...prices) * rate, DISPLAY_CURRENCY);
    return low === high ? low : `${low} – ${high}`;
  });

  constructor() {
    // Show the saved rate unless the manager is editing it.
    effect(() => {
      const rate = this.rate();
      untracked(() => {
        if (!this.control.dirty) this.control.setValue(rate);
      });
    });
    effect(() => {
      if (this.disabled()) this.control.disable({ emitEvent: false });
      else this.control.enable({ emitEvent: false });
    });
  }

  protected async save(): Promise<void> {
    const rate = this.control.value;
    if (this.saving() || this.control.invalid || rate === null) {
      this.control.markAsTouched();
      return;
    }
    this.saving.set(true);
    try {
      await this.service.saveCurrencyRate(DISPLAY_CURRENCY, rate);
      await this.currency.load(true);
      this.control.markAsPristine();
      this.notifications.success('ADMIN.PRODUCT_EDITOR.EUR_RATE_SAVED');
    } catch (error) {
      this.notifications.error(
        error instanceof ProductError && error.key === 'ACCESS_ERROR'
          ? 'ADMIN.PRODUCT_EDITOR.ACCESS_ERROR'
          : 'ADMIN.PRODUCT_EDITOR.EUR_RATE_ERROR',
      );
    } finally {
      this.saving.set(false);
    }
  }
}

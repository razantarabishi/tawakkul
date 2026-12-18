import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { CartState } from '../cart-state';
import { CheckoutState } from '../../checkout/checkout-state';
import { BagItems } from '../bag-items/bag-items';
import { DisplayCurrency } from '../../../shared/services/display-currency.service';
@Component({
  selector: 'app-order-summary',
  imports: [TranslatePipe, RouterLink, FormFields, ReactiveFormsModule, BagItems],
  templateUrl: './order-summary.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderSummary {
  readonly checkoutPage = input(false);
  protected readonly bag = inject(CartState);
  protected readonly currency = inject(DisplayCurrency);
  protected readonly checkout = inject(CheckoutState);
  protected readonly code = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(40)],
  });
  protected readonly form = new FormGroup({ code: this.code });
  protected readonly fields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'checkout-discount',
      labelKey: 'CHECKOUT.DISCOUNT_CODE',
      placeholderKey: 'CHECKOUT.CODE_PLACEHOLDER',
      control: this.code,
      maxLength: 40,
    },
  ];
  constructor() {
    this.checkout.codeError.set('');
    effect(() => this.code.setValue(this.checkout.coupon(), { emitEvent: false }));
    effect(() => {
      if (this.checkout.applying() || this.bag.pending()) this.code.disable({ emitEvent: false });
      else this.code.enable({ emitEvent: false });
    });
  }
  protected apply(): void {
    this.code.markAsTouched();
    if (!this.code.value.trim()) {
      this.checkout.codeError.set('CHECKOUT.CODE_REQUIRED');
      return;
    }
    if (this.code.valid) void this.checkout.applyCode(this.code.value);
  }
}

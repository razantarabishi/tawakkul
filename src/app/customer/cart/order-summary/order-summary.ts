import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { CartState } from '../cart-state';
import { CheckoutState } from '../../checkout/checkout-state';
import { BagItems } from '../bag-items/bag-items';
@Component({
  selector: 'app-order-summary',
  imports: [TranslatePipe, RouterLink, FormFields, ReactiveFormsModule, BagItems],
  templateUrl: './order-summary.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderSummary {
  readonly checkoutPage = input(false);
  protected readonly bag = inject(CartState);
  protected readonly checkout = inject(CheckoutState);
  protected readonly code = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(40)],
  });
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
  protected apply(): void {
    if (this.code.valid) void this.checkout.applyCode(this.code.value);
  }
}

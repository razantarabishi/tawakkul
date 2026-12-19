import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { DisplayCurrency } from '../../services/display-currency.service';

/**
 * Compact switch between the store currency and each currency a manager saved a
 * rate for. Display only: orders are still charged in the store currency.
 */
@Component({
  selector: 'app-currency-switcher',
  imports: [TranslatePipe],
  templateUrl: './currency-switcher.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CurrencySwitcher {
  protected readonly currency = inject(DisplayCurrency);
}

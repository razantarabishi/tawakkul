import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CartState } from '../cart-state';
import { BagItems } from '../bag-items/bag-items';
import { OrderSummary } from '../order-summary/order-summary';
@Component({
  selector: 'app-bag-page',
  imports: [RouterLink, TranslatePipe, BagItems, OrderSummary],
  templateUrl: './bag-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BagPage {
  protected readonly bag = inject(CartState);
}

import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CartState, BagLine } from '../cart-state';
import { WishlistState } from '../../wishlist/wishlist-state';
import { NotificationService } from '../../../shared/services/notification.service';
import { DisplayCurrency } from '../../../shared/services/display-currency.service';

@Component({
  selector: 'app-bag-items',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './bag-items.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BagItems {
  readonly mode = input<'drawer' | 'bag' | 'summary'>('bag');
  readonly followed = output<void>();
  protected readonly bag = inject(CartState);
  /** Bag prices follow the shopper's display currency; the checkout summary shows charged amounts. */
  protected readonly currency = inject(DisplayCurrency);
  protected readonly wishlist = inject(WishlistState);
  private readonly notifications = inject(NotificationService);
  protected async quantity(line: BagLine, delta: number): Promise<void> {
    const result = await this.bag.setQuantity(line.id, line.quantity + delta);
    if (result === 'LIMIT') this.notifications.warn('TAILOR.BAG_LIMIT');
    else if (result === 'STOCK') this.notifications.warn('TAILOR.STOCK_LIMIT');
    else if (result === 'ERROR') this.notifications.error('TAILOR.CHECK_ERROR');
  }
  protected remove(id: string): void {
    this.bag.remove(id);
    this.notifications.success('CHECKOUT.REMOVED');
  }
  protected async save(line: BagLine): Promise<void> {
    if (!this.wishlist.has(line.product.id)) await this.wishlist.toggle(line.product.id);
    if (this.wishlist.has(line.product.id)) this.bag.remove(line.id);
  }
}

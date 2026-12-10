import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CartState, BagLine } from '../cart-state';
import { WishlistState } from '../../wishlist/wishlist-state';
import { NotificationService } from '../../../shared/services/notification.service';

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
  protected readonly wishlist = inject(WishlistState);
  private readonly notifications = inject(NotificationService);
  protected quantity(line: BagLine, delta: number): void {
    if (!this.bag.setQuantity(line.id, line.quantity + delta))
      this.notifications.warn('TAILOR.BAG_LIMIT');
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

import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { WishlistState } from '../wishlist-state';
@Component({
  selector: 'app-wishlist-button',
  imports: [TranslatePipe],
  templateUrl: './wishlist-button.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WishlistButton {
  readonly productId = input.required<string>();
  protected readonly wishlist = inject(WishlistState);
}

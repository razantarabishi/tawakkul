import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Wishlist } from '../../wishlist/wishlist';

@Component({
  selector: 'app-account-wishlist',
  imports: [Wishlist],
  templateUrl: './account-wishlist.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountWishlist {}

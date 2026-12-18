import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';
import { DisplayCurrency } from '../../../shared/services/display-currency.service';
import { CatalogProduct } from '../catalog';
import { WishlistButton } from '../../wishlist/wishlist-button/wishlist-button';

@Component({
  selector: 'app-product-card',
  imports: [TranslatePipe, RouterLink, WishlistButton],
  templateUrl: './product-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductCard {
  readonly product = input.required<CatalogProduct>();
  readonly collection = input<'kids' | null>(null);
  readonly opened = output<CatalogProduct>();
  private readonly currency = inject(DisplayCurrency);
  protected readonly price = computed(() =>
    this.currency.format(this.product().price, this.product().currency),
  );
}

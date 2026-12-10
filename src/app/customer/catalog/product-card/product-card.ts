import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';
import { LanguageService } from '../../../shared/services/language.service';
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
  private readonly language = inject(LanguageService);
  protected readonly price = computed(() =>
    new Intl.NumberFormat(this.language.language(), {
      style: 'currency',
      currency: this.product().currency,
    }).format(this.product().price),
  );
}

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CatalogListing } from '../../catalog/catalog-listing/catalog-listing';
import { SHOP_PAGE } from '../../catalog/catalog-pages';
@Component({
  selector: 'app-shop',
  imports: [CatalogListing],
  templateUrl: './shop.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shop {
  protected readonly config = SHOP_PAGE;
}

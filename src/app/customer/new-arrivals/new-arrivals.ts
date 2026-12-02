import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CatalogListing } from '../catalog/catalog-listing/catalog-listing';
import { NEW_ARRIVALS_PAGE } from '../catalog/catalog-pages';
@Component({
  selector: 'app-new-arrivals',
  imports: [CatalogListing],
  templateUrl: './new-arrivals.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewArrivals {
  protected readonly config = NEW_ARRIVALS_PAGE;
}

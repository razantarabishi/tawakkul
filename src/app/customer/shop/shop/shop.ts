import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { CatalogListing } from '../../catalog/catalog-listing/catalog-listing';
import { SHOP_PAGE } from '../../catalog/catalog-pages';
@Component({
  selector: 'app-shop',
  imports: [CatalogListing],
  templateUrl: './shop.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shop {
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly config = computed(() => ({
    ...SHOP_PAGE,
    categoryPath: [this.params().get('category'), this.params().get('subcategory')].filter(
      (value): value is string => value !== null,
    ),
  }));
}

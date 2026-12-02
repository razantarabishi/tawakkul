import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { CatalogListing } from '../../catalog/catalog-listing/catalog-listing';
import { CatalogListingConfig, WOMEN_COLLECTION_PAGES } from '../../catalog/catalog-pages';
@Component({
  selector: 'app-collection-page',
  imports: [CatalogListing],
  templateUrl: './collection-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionPage {
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly config = computed<CatalogListingConfig>(() => {
    const slug = this.params().get('slug') ?? '';
    return (
      WOMEN_COLLECTION_PAGES.find((page) => page.slug === slug) ?? {
        slug,
        labelKey: 'WOMEN.COLLECTION',
        eyebrowKey: 'NAVBAR.WOMEN',
        descriptionKey: 'WOMEN.COLLECTION_INTRO',
        women: true,
      }
    );
  });
}

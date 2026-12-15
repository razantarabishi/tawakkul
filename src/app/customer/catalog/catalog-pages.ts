export interface CatalogListingConfig {
  readonly slug: string;
  readonly labelKey: string;
  readonly eyebrowKey: string;
  readonly descriptionKey: string;
  readonly women: boolean;
  readonly categoryPath?: readonly string[];
}
export const NEW_ARRIVALS_PAGE: CatalogListingConfig = {
  slug: 'new-arrivals',
  labelKey: 'NAVBAR.NEW_ARRIVALS',
  eyebrowKey: 'CATALOG.EYEBROW',
  descriptionKey: 'CATALOG.INTRO',
  women: false,
};
export const SHOP_PAGE: CatalogListingConfig = {
  slug: 'shop',
  labelKey: 'NAVBAR.SHOP_ALL',
  eyebrowKey: 'NAVBAR.WOMEN',
  descriptionKey: 'WOMEN.SHOP_INTRO',
  women: true,
};
export const WOMEN_COLLECTION_PAGES: readonly CatalogListingConfig[] = [
  {
    slug: 'sport-chic',
    labelKey: 'NAVBAR.SPORT_CHIC',
    eyebrowKey: 'WOMEN.SPORT_EYEBROW',
    descriptionKey: 'WOMEN.SPORT_INTRO',
    women: true,
  },
  {
    slug: 'abayas',
    labelKey: 'NAVBAR.ABAYAS',
    eyebrowKey: 'WOMEN.ABAYAS_EYEBROW',
    descriptionKey: 'WOMEN.ABAYAS_INTRO',
    women: true,
  },
  {
    slug: 'scarves-accessories',
    labelKey: 'NAVBAR.SCARVES_ACCESSORIES',
    eyebrowKey: 'WOMEN.SCARVES_EYEBROW',
    descriptionKey: 'WOMEN.SCARVES_INTRO',
    women: true,
  },
  {
    slug: 'jackets-coats',
    labelKey: 'NAVBAR.JACKETS_COATS',
    eyebrowKey: 'WOMEN.COATS_EYEBROW',
    descriptionKey: 'WOMEN.COATS_INTRO',
    women: true,
  },
  {
    slug: 'swimwear',
    labelKey: 'NAVBAR.MODEST_SWIMWEAR',
    eyebrowKey: 'WOMEN.SWIM_EYEBROW',
    descriptionKey: 'WOMEN.SWIM_INTRO',
    women: true,
  },
];

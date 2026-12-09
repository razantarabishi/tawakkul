export const PRODUCT_INFORMATION_FIELDS = ['details', 'fabric', 'care', 'fit', 'shipping'] as const;
export type ProductInformationField = (typeof PRODUCT_INFORMATION_FIELDS)[number];

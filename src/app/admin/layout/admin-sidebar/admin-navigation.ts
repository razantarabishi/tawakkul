import type { AdminCountKey } from '../../shared/services/admin-counts';

export interface AdminDestination {
  readonly key: string;
  readonly icon: string;
  readonly route: string | null;
  /** 'unreadNotifications' shows only unread order notifications, and only when there are any. */
  readonly counter?: AdminCountKey | 'unreadNotifications';
}
export interface AdminNavigationItem extends AdminDestination {
  readonly children?: readonly AdminDestination[];
}

// Only assign routes when the corresponding Admin feature is implemented.
export const ADMIN_NAVIGATION: readonly AdminNavigationItem[] = [
  { key: 'DASHBOARD', icon: 'pi-objects-column', route: '/admin/dashboard' },
  { key: 'PRODUCTS', icon: 'pi-tag', route: '/admin/products', counter: 'products' },
  { key: 'CUSTOMERS', icon: 'pi-users', route: '/admin/customers', counter: 'customers' },
  { key: 'ORDERS', icon: 'pi-shopping-bag', route: '/admin/orders', counter: 'orders' },
  { key: 'CATEGORIES_COLLECTIONS', icon: 'pi-th-large', route: '/admin/categories-collections' },
  {
    key: 'CUSTOM_SIZING',
    icon: 'pi-sliders-h',
    route: '/admin/custom-sizing',
    counter: 'customSizing',
  },
  { key: 'INVENTORY', icon: 'pi-box', route: '/admin/inventory' },
  { key: 'COUPONS', icon: 'pi-ticket', route: '/admin/coupons' },
  { key: 'NEWSLETTER', icon: 'pi-envelope', route: '/admin/newsletter' },
  {
    key: 'STOREFRONT_CONTENT',
    icon: 'pi-desktop',
    route: null,
    children: [
      { key: 'HOME', icon: 'pi-home', route: '/admin/storefront-content/home' },
      { key: 'KIDS', icon: 'pi-heart', route: '/admin/storefront-content/kids' },
      { key: 'STORY', icon: 'pi-book', route: '/admin/storefront-content/story' },
    ],
  },
  {
    key: 'CUSTOMER_CARE_CONTENT',
    icon: 'pi-file-edit',
    route: null,
    children: [
      { key: 'FAQ', icon: 'pi-question-circle', route: '/admin/customer-care/faq' },
      { key: 'SIZE_GUIDE', icon: 'pi-arrows-h', route: '/admin/customer-care/size-guide' },
      { key: 'SHIPPING', icon: 'pi-truck', route: '/admin/customer-care/shipping' },
      { key: 'PRIVACY', icon: 'pi-shield', route: '/admin/customer-care/privacy' },
      { key: 'TERMS', icon: 'pi-file', route: '/admin/customer-care/terms' },
      { key: 'ABOUT', icon: 'pi-info-circle', route: '/admin/customer-care/about' },
    ],
  },
  { key: 'MESSAGES', icon: 'pi-bell', route: '/admin/messages', counter: 'unreadNotifications' },
  // { key: 'MEDIA', icon: 'pi-image', route: null },
  // { key: 'SETTINGS', icon: 'pi-cog', route: null },
];

export const ADMIN_NAVIGATION_SECTIONS = [
  { key: 'OVERVIEW', items: ADMIN_NAVIGATION.filter((item) => item.key === 'DASHBOARD') },
  {
    key: 'COMMERCE',
    items: ADMIN_NAVIGATION.filter((item) =>
      [
        'PRODUCTS',
        'CUSTOMERS',
        'ORDERS',
        'CATEGORIES_COLLECTIONS',
        'CUSTOM_SIZING',
        'INVENTORY',
        'COUPONS',
        'NEWSLETTER',
      ].includes(item.key),
    ),
  },
  {
    key: 'STOREFRONT',
    items: ADMIN_NAVIGATION.filter((item) =>
      ['STOREFRONT_CONTENT', 'CUSTOMER_CARE_CONTENT', 'MESSAGES', 'MEDIA'].includes(item.key),
    ),
  },
  // { key: 'SYSTEM', items: ADMIN_NAVIGATION.filter((item) => item.key === 'SETTINGS') },
] as const;

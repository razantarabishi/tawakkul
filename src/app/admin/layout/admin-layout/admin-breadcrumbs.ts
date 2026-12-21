export interface AdminBreadcrumb {
  readonly key: string;
  readonly route?: string;
  readonly queryParams?: { readonly tab: 'collections' };
}

export function adminBreadcrumbs(
  segments: readonly string[],
  tab: string | null,
): readonly AdminBreadcrumb[] {
  const home: AdminBreadcrumb = { key: 'COMMON.HOME', route: '/admin/dashboard' };
  const section = segments[1];
  const child = segments[2];
  if (section === 'messages') return [home, { key: 'ADMIN.SIDEBAR.MESSAGES' }];
  if (section === 'storefront-content' && child === 'home') {
    return [home, { key: 'ADMIN.SIDEBAR.STOREFRONT_CONTENT' }, { key: 'ADMIN.SIDEBAR.HOME' }];
  }
  if (section === 'customer-care') {
    const labels: Readonly<Record<string, string>> = {
      faq: 'FAQ',
      'size-guide': 'SIZE_GUIDE',
      shipping: 'SHIPPING',
      privacy: 'PRIVACY',
      terms: 'TERMS',
      about: 'ABOUT',
    };
    return [
      home,
      { key: 'ADMIN.SIDEBAR.CUSTOMER_CARE_CONTENT' },
      { key: 'ADMIN.SIDEBAR.' + (labels[child] ?? 'CUSTOMER_CARE_CONTENT') },
    ];
  }
  if (section === 'custom-sizing') return [home, { key: 'TAILOR.ADMIN_TITLE' }];
  if (section === 'customers') return [home, { key: 'ADMIN.CUSTOMER_LIST.TITLE' }];
  if (section === 'coupons') return [home, { key: 'ADMIN.COUPONS.TITLE' }];
  if (section === 'newsletter') return [home, { key: 'ADMIN.NEWSLETTER.TITLE' }];
  if (section === 'orders')
    return child
      ? [home, { key: 'ORDERS.TITLE', route: '/admin/orders' }, { key: 'ORDERS.DETAIL' }]
      : [home, { key: 'ORDERS.TITLE' }];
  if (section === 'storefront-content' && child === 'story') {
    return [home, { key: 'ADMIN.SIDEBAR.STOREFRONT_CONTENT' }, { key: 'ADMIN.SIDEBAR.STORY' }];
  }
  if (section === 'storefront-content' && child === 'kids') {
    return [home, { key: 'ADMIN.SIDEBAR.STOREFRONT_CONTENT' }, { key: 'ADMIN.SIDEBAR.KIDS' }];
  }
  if (section === 'products') {
    const products: AdminBreadcrumb = {
      key: 'ADMIN.PRODUCT_EDITOR.PRODUCTS',
      ...(child ? { route: '/admin/products' } : {}),
    };
    return child
      ? [
          home,
          products,
          {
            key:
              child === 'new'
                ? 'ADMIN.PRODUCT_EDITOR.NEW_PRODUCT'
                : 'ADMIN.PRODUCT_EDITOR.EDIT_PRODUCT',
          },
        ]
      : [home, products];
  }
  if (section === 'categories-collections') {
    const editor = child === 'collections' && !!segments[3];
    const collections = editor || tab === 'collections';
    const catalog: AdminBreadcrumb = {
      key: collections ? 'ADMIN.CATALOG.COLLECTIONS' : 'ADMIN.CATALOG.CATEGORIES',
      ...(editor
        ? { route: '/admin/categories-collections', queryParams: { tab: 'collections' as const } }
        : {}),
    };
    return editor
      ? [
          home,
          catalog,
          {
            key:
              segments[3] === 'new'
                ? 'ADMIN.CATALOG.CREATE_COLLECTION'
                : 'ADMIN.CATALOG.EDIT_COLLECTION',
          },
        ]
      : [home, catalog];
  }
  return [home, { key: section === 'inventory' ? 'ADMIN.INVENTORY.TITLE' : 'ADMIN.DASHBOARD' }];
}

import { Routes } from '@angular/router';
import { wishlistAccountRedirect } from './account/account-guard';
import { checkoutCanDeactivate } from './checkout/checkout-guard';

export const CUSTOMER_ROUTES: Routes = [
  {
    path: 'checkout',
    canDeactivate: [checkoutCanDeactivate],
    loadComponent: () => import('./checkout/checkout').then((m) => m.Checkout),
  },
  {
    path: '',
    loadComponent: () =>
      import('./layout/customer-layout/customer-layout').then((m) => m.CustomerLayout),
    children: [
      {
        path: 'bag',
        loadComponent: () => import('./cart/bag-page/bag-page').then((m) => m.BagPage),
      },
      { path: 'cart', redirectTo: 'bag', pathMatch: 'full' },
      { path: 'shop', loadComponent: () => import('./shop/shop/shop').then((m) => m.Shop) },
      {
        path: 'shop/:category/:subcategory',
        loadComponent: () => import('./shop/shop/shop').then((m) => m.Shop),
      },
      {
        path: 'shop/:category',
        loadComponent: () => import('./shop/shop/shop').then((m) => m.Shop),
      },
      {
        path: 'collections',
        loadComponent: () =>
          import('./collections/collections/collections').then((m) => m.Collections),
      },
      {
        path: 'collections/:slug',
        loadComponent: () =>
          import('./collections/collection-page/collection-page').then((m) => m.CollectionPage),
      },
      {
        path: 'product/:slug',
        loadComponent: () =>
          import('./product-details/product-details/product-details').then((m) => m.ProductDetails),
      },
      {
        path: 'new-arrivals',
        loadComponent: () => import('./new-arrivals/new-arrivals').then((m) => m.NewArrivals),
      },
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./home/home').then((m) => m.Home),
      },
      {
        path: 'kids',
        loadComponent: () => import('./kids/kids').then((m) => m.Kids),
      },
      {
        path: 'our-story',
        loadComponent: () => import('./our-story/our-story').then((m) => m.OurStory),
      },
      {
        path: 'account',
        loadChildren: () =>
          import('./account/account.routes').then((module) => module.ACCOUNT_ROUTES),
      },
      {
        path: 'login',
        loadComponent: () => import('./auth/auth-page').then((m) => m.AuthPage),
      },
      {
        path: 'register',
        loadComponent: () => import('./auth/auth-page').then((m) => m.AuthPage),
      },
      {
        path: 'forgot-password',
        loadComponent: () => import('./auth/auth-page').then((m) => m.AuthPage),
      },
      {
        path: 'reset-password',
        loadComponent: () => import('./auth/auth-page').then((m) => m.AuthPage),
      },
      {
        path: 'newsletter/unsubscribe',
        loadComponent: () =>
          import('./newsletter-unsubscribe/newsletter-unsubscribe').then(
            (m) => m.NewsletterUnsubscribe,
          ),
      },
      {
        path: 'wishlist',
        canActivate: [wishlistAccountRedirect],
        loadComponent: () => import('./wishlist/wishlist').then((m) => m.Wishlist),
      },
      {
        path: '',
        loadChildren: () =>
          import('./support/support.routes').then((module) => module.SUPPORT_ROUTES),
      },
    ],
  },
];

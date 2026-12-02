import { Routes } from '@angular/router';

export const CUSTOMER_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./layout/customer-layout/customer-layout').then((m) => m.CustomerLayout),
    children: [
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
        path: 'wishlist',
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

import { Routes } from '@angular/router';
import { accountGuard } from './account-guard';

export const ACCOUNT_ROUTES: Routes = [
  {
    path: '',
    canActivate: [accountGuard],
    canActivateChild: [accountGuard],
    loadComponent: () =>
      import('./customer-account/customer-account').then((module) => module.CustomerAccount),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'details' },
      {
        path: 'details',
        loadComponent: () =>
          import('./account-details/account-details').then((module) => module.AccountDetails),
      },
      {
        path: 'wishlist',
        loadComponent: () =>
          import('./account-wishlist/account-wishlist').then((module) => module.AccountWishlist),
      },
      { path: '**', redirectTo: 'details' },
    ],
  },
];

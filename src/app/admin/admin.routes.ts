import { Routes } from '@angular/router';
import { managerCanActivateChild } from '../core/guards/manager-guard';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    canActivateChild: [managerCanActivateChild],
    loadComponent: () => import('./layout/admin-layout/admin-layout').then((m) => m.AdminLayout),
    children: [
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full',
      },
      {
        path: 'dashboard',
        loadComponent: () => import('./dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'products',
        loadChildren: () => import('./products/products.routes').then((m) => m.PRODUCT_ROUTES),
      },
      { path: '**', redirectTo: 'dashboard' },
    ],
  },
];

import { Routes } from '@angular/router';
import { managerCanMatch } from './core/guards/manager-guard';

export const routes: Routes = [
  {
    path: 'admin',
    canMatch: [managerCanMatch],
    loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
  {
    path: '',
    loadChildren: () => import('./customer/customer.routes').then((m) => m.CUSTOMER_ROUTES),
  },
  {
    path: '**',
    redirectTo: '',
  },
];

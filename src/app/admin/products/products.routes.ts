import { CanDeactivateFn, Routes } from '@angular/router';
const unsavedProduct: CanDeactivateFn<{ canLeave(): boolean | Promise<boolean> }> = (component) =>
  component.canLeave();
export const PRODUCT_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./product-list/product-list').then((m) => m.ProductList),
  },
  {
    path: 'new',
    canDeactivate: [unsavedProduct],
    loadComponent: () => import('./product-editor/product-editor').then((m) => m.ProductEditor),
  },
  {
    path: ':id',
    canDeactivate: [unsavedProduct],
    loadComponent: () => import('./product-editor/product-editor').then((m) => m.ProductEditor),
  },
];

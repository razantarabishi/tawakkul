import { Routes } from '@angular/router';
import { CustomerCareService } from '../shared/services/customer-care.service';
import { managerCanActivateChild } from '../core/guards/manager-guard';
import { AdminMedia } from './shared/services/admin-media';
import { AdminCounts } from './shared/services/admin-counts';
import { AdminPdf } from './shared/services/admin-pdf';
import { AdminConfirm } from './shared/services/admin-confirm';
import { collectionEditorCanDeactivate } from './catalog-management/collection-editor/collection-editor-guard';
import { kidsEditorCanDeactivate } from './storefront-content/kids-editor/kids-editor-guard';
import { careEditorCanDeactivate } from './customer-care/care-editor-guard';
import { storyEditorCanDeactivate } from './storefront-content/story-editor/story-editor-guard';
import { sizeGuidesCanDeactivate } from './size-guides/size-guides-guard';
import { homeEditorCanDeactivate } from './storefront-content/home-editor/home-editor-guard';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    providers: [AdminMedia, CustomerCareService, AdminCounts, AdminPdf, AdminConfirm],
    canActivateChild: [managerCanActivateChild],
    loadComponent: () => import('./layout/admin-layout/admin-layout').then((m) => m.AdminLayout),
    children: [
      {
        path: 'messages',
        loadComponent: () => import('./messages/messages').then((m) => m.Messages),
      },
      {
        path: 'storefront-content/home',
        canDeactivate: [homeEditorCanDeactivate],
        loadComponent: () =>
          import('./storefront-content/home-editor/home-editor').then((m) => m.HomeEditor),
      },
      {
        path: 'customer-care/size-guide',
        canDeactivate: [sizeGuidesCanDeactivate],
        loadComponent: () => import('./size-guides/size-guides').then((m) => m.SizeGuides),
      },
      {
        path: 'storefront-content/story',
        canDeactivate: [storyEditorCanDeactivate],
        loadComponent: () =>
          import('./storefront-content/story-editor/story-editor').then((m) => m.StoryEditor),
      },
      {
        path: 'customer-care/:page',
        canDeactivate: [careEditorCanDeactivate],
        loadComponent: () => import('./customer-care/care-editor').then((m) => m.CareEditor),
      },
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
      {
        path: 'colors-sizes',
        redirectTo: 'custom-sizing',
        pathMatch: 'full',
      },
      {
        path: 'customers',
        loadComponent: () => import('./customers/customers').then((m) => m.Customers),
      },
      {
        path: 'orders',
        loadComponent: () => import('./orders/orders').then((m) => m.Orders),
      },
      {
        path: 'orders/:id',
        loadComponent: () => import('./orders/orders').then((m) => m.Orders),
      },
      {
        path: 'custom-sizing',
        loadComponent: () => import('./custom-sizing/custom-sizing').then((m) => m.CustomSizing),
      },
      {
        path: 'custom-sizing/:id',
        loadComponent: () => import('./custom-sizing/custom-sizing').then((m) => m.CustomSizing),
      },
      {
        path: 'inventory',
        loadComponent: () => import('./inventory/inventory').then((m) => m.Inventory),
      },
      {
        path: 'coupons',
        loadComponent: () => import('./coupons/coupons').then((m) => m.Coupons),
      },
      {
        path: 'newsletter',
        loadComponent: () => import('./newsletter/newsletter').then((m) => m.Newsletter),
      },
      {
        path: 'storefront-content/kids',
        canDeactivate: [kidsEditorCanDeactivate],
        loadComponent: () =>
          import('./storefront-content/kids-editor/kids-editor').then((m) => m.KidsEditor),
      },
      {
        path: 'categories-collections/collections/new',
        canDeactivate: [collectionEditorCanDeactivate],
        loadComponent: () =>
          import('./catalog-management/collection-editor/collection-editor').then(
            (m) => m.CollectionEditor,
          ),
      },
      {
        path: 'categories-collections/collections/:id',
        canDeactivate: [collectionEditorCanDeactivate],
        loadComponent: () =>
          import('./catalog-management/collection-editor/collection-editor').then(
            (m) => m.CollectionEditor,
          ),
      },
      {
        path: 'categories-collections',
        loadComponent: () =>
          import('./catalog-management/catalog-management').then((m) => m.CatalogManagement),
      },
      { path: '**', redirectTo: 'dashboard' },
    ],
  },
];

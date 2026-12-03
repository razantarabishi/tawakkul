import { inject } from '@angular/core';
import { CanActivateChildFn, CanMatchFn, Router, UrlTree } from '@angular/router';
import { AuthService } from '../services/auth';

async function authorizeManager(auth: AuthService, router: Router): Promise<boolean | UrlTree> {
  try {
    await auth.initialize();
    if (!auth.user()) {
      return router.createUrlTree(['/login'], { queryParams: { access: 'manager' } });
    }
    return (await auth.hasManagerAccess()) ? true : router.createUrlTree(['/']);
  } catch {
    return router.createUrlTree(['/login'], { queryParams: { access: 'verification-error' } });
  }
}

export const managerCanMatch: CanMatchFn = () =>
  authorizeManager(inject(AuthService), inject(Router));

export const managerCanActivateChild: CanActivateChildFn = () =>
  authorizeManager(inject(AuthService), inject(Router));

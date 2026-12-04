import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth';

export const accountGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    if (!auth.ready()) await auth.initialize();
    if (auth.user()) return true;
  } catch {
    // Keep the intended account section when session initialization fails.
  }
  return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

// Preserve the existing guest wishlist URL and send signed-in customers to their account.
export const wishlistAccountRedirect: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    if (!auth.ready()) await auth.initialize();
    return auth.user() ? router.createUrlTree(['/account/wishlist']) : true;
  } catch {
    return true;
  }
};

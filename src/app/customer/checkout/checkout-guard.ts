import { CanDeactivateFn } from '@angular/router';
import type { Checkout } from './checkout';
export const checkoutCanDeactivate: CanDeactivateFn<Checkout> = (checkout) => checkout.canLeave();

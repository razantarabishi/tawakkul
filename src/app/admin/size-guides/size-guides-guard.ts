import { CanDeactivateFn } from '@angular/router';
import type { SizeGuides } from './size-guides';
export const sizeGuidesCanDeactivate: CanDeactivateFn<SizeGuides> = (page) => page.canLeave();

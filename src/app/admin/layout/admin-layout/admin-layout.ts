import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../../core/services/auth';

@Component({
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslatePipe],
  templateUrl: './admin-layout.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayout {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly menuOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal(false);
  protected readonly groups = [
    {
      key: 'OVERVIEW',
      items: [
        { key: 'DASHBOARD', icon: 'pi-objects-column', route: '/admin/dashboard' },
        { key: 'ANALYTICS', icon: 'pi-chart-bar', route: null },
      ],
    },
    {
      key: 'COMMERCE',
      items: [
        { key: 'ORDERS', icon: 'pi-shopping-bag', route: null },
        { key: 'PRODUCTS', icon: 'pi-tag', route: null },
        { key: 'COLLECTIONS', icon: 'pi-clone', route: null },
        { key: 'CATEGORIES', icon: 'pi-th-large', route: null },
        { key: 'INVENTORY', icon: 'pi-box', route: null },
        { key: 'CUSTOM_SIZING', icon: 'pi-pencil', route: null },
        { key: 'CUSTOMERS', icon: 'pi-users', route: null },
      ],
    },
    {
      key: 'STOREFRONT',
      items: [
        { key: 'HOMEPAGE', icon: 'pi-home', route: null },
        { key: 'PAGES', icon: 'pi-file', route: null },
        { key: 'NAVIGATION', icon: 'pi-bars', route: null },
        { key: 'MEDIA', icon: 'pi-image', route: null },
        { key: 'APPEARANCE', icon: 'pi-palette', route: null },
      ],
    },
    {
      key: 'MARKETING',
      items: [
        { key: 'DISCOUNTS', icon: 'pi-ticket', route: null },
        { key: 'CAMPAIGNS', icon: 'pi-megaphone', route: null },
      ],
    },
  ];

  constructor() {
    effect(() => {
      if (this.auth.ready() && !this.auth.user()) {
        void this.router.navigate(['/login'], {
          queryParams: { access: 'manager' },
          replaceUrl: true,
        });
      }
    });
  }

  protected async signOut(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(false);
    try {
      await this.auth.signOut();
    } catch {
      this.error.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}

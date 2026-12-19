import { BreakpointObserver } from '@angular/cdk/layout';
import { CdkMenuModule, CdkMenuTrigger } from '@angular/cdk/menu';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { Dir } from '@angular/cdk/bidi';
import { DOCUMENT } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { Drawer } from 'primeng/drawer';
import { AutoFocus } from 'primeng/autofocus';
import { LanguageService } from '../../../shared/services/language.service';
import { AdminSidebar } from '../admin-sidebar/admin-sidebar';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../../core/services/auth';
import { NotificationService } from '../../../shared/services/notification.service';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { adminBreadcrumbs } from './admin-breadcrumbs';
import { OrderNotificationBell } from '../order-notification-bell/order-notification-bell';
import { CurrencySwitcher } from '../../../shared/components/currency-switcher/currency-switcher';
import { AdminOrderNotifications } from '../../shared/services/admin-order-notifications';
import { ConfirmDialog } from '../../shared/components/confirm-dialog/confirm-dialog';

@Component({
  selector: 'app-admin-layout',
  providers: [AdminOrderNotifications],
  imports: [
    RouterOutlet,
    OrderNotificationBell,
    CurrencySwitcher,
    RouterLink,
    TranslatePipe,
    Drawer,
    AutoFocus,
    AdminSidebar,
    CdkMenuModule,
    Dir,
    ReactiveFormsModule,
    ConfirmDialog,
    // FormFields,
  ],
  templateUrl: './admin-layout.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'handleShortcut($event)' },
})
export class AdminLayout {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  protected readonly menuOpen = signal(false);
  protected readonly sidebarCollapsed = signal(false);
  protected readonly busy = signal(false);
  private readonly notifications = inject(NotificationService);
  protected readonly language = inject(LanguageService);
  protected readonly languageBusy = signal(false);
  protected readonly desktop = signal(false);
  private readonly currentUrl = signal(this.router.url);
  protected readonly breadcrumbs = computed(() => {
    const url = this.router.parseUrl(this.currentUrl());
    return adminBreadcrumbs(
      url.root.children['primary']?.segments.map((segment) => segment.path) ?? [],
      typeof url.queryParams['tab'] === 'string' ? url.queryParams['tab'] : null,
    );
  });
  protected readonly accountName = computed(() => {
    const user = this.auth.user();
    // User metadata is presentation only; authorization remains in trusted guards/RPCs.
    const first: unknown = user?.user_metadata?.['first_name'];
    const last: unknown = user?.user_metadata?.['last_name'];
    const name = [first, last]
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim())
      .filter(Boolean)
      .join(' ');
    return name || user?.email || '';
  });
  protected readonly initials = computed(() =>
    this.accountName()
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toLocaleUpperCase(this.language.language()),
  );
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly searchForm = new FormGroup({ search: this.search });
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'admin-header-search',
      labelKey: 'ADMIN.HEADER.SEARCH',
      placeholderKey: 'ADMIN.HEADER.SEARCH',
      control: this.search,
      type: 'search',
      maxLength: 120,
      hideLabel: true,
      icon: 'pi-search',
      endText: 'Ctrl K',
    },
  ];
  protected readonly accountPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 8 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -8 },
  ];
  private readonly accountTrigger = viewChild(CdkMenuTrigger);
  private readonly headerSearch = viewChild<FormFields>('headerSearch');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  protected restoreMenuFocus(): void {
    if (!this.desktop()) this.menuButton()?.nativeElement.focus({ preventScroll: true });
  }

  constructor() {
    inject(BreakpointObserver)
      .observe('(min-width: 64rem)')
      .pipe(takeUntilDestroyed())
      .subscribe(({ matches }) => {
        this.desktop.set(matches);
        if (matches) this.menuOpen.set(false);
      });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
        this.menuOpen.set(false);
        this.accountTrigger()?.close();
      });
    effect(() => {
      if (this.auth.ready() && !this.auth.user()) {
        void this.router.navigate(['/login'], {
          queryParams: { access: 'manager' },
          replaceUrl: true,
        });
      }
    });
  }

  protected handleShortcut(event: KeyboardEvent): void {
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === 'k' &&
      this.document.getElementById('admin-header-search')?.getClientRects().length
    ) {
      event.preventDefault();
      this.headerSearch()?.focus('admin-header-search');
    }
  }

  protected async searchProducts(): Promise<void> {
    const query = this.search.value.trim().slice(0, 120);
    if (query) await this.router.navigate(['/admin/products'], { queryParams: { q: query } });
  }

  protected async toggleLanguage(): Promise<void> {
    if (this.languageBusy()) return;
    this.languageBusy.set(true);
    try {
      const next = this.language.language() === 'en' ? 'ar' : 'en';
      if (!(await this.language.setLanguage(next))) {
        this.notifications.error('ADMIN.LANGUAGE_ERROR');
      }
    } finally {
      this.languageBusy.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.auth.signOut();
      this.notifications.success('AUTH.SIGNED_OUT');
    } catch {
      this.notifications.error('AUTH.ERRORS.SIGN_OUT');
    } finally {
      this.busy.set(false);
    }
  }
}

import { BreakpointObserver } from '@angular/cdk/layout';
import {
  ChangeDetectionStrategy,
  Component,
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

@Component({
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, TranslatePipe, Drawer, AutoFocus, AdminSidebar],
  templateUrl: './admin-layout.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayout {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly menuOpen = signal(false);
  protected readonly sidebarCollapsed = signal(false);
  protected readonly busy = signal(false);
  private readonly notifications = inject(NotificationService);
  protected readonly language = inject(LanguageService);
  protected readonly desktop = signal(false);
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
      .subscribe(() => this.menuOpen.set(false));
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

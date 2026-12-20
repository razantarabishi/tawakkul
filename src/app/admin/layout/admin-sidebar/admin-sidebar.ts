import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { filter } from 'rxjs';
import { AdminCounts, AdminCountKey } from '../../shared/services/admin-counts';
import { AdminOrderNotifications } from '../../shared/services/admin-order-notifications';
import { LanguageService } from '../../../shared/services/language.service';
import {
  ADMIN_NAVIGATION,
  ADMIN_NAVIGATION_SECTIONS,
  AdminNavigationItem,
} from './admin-navigation';

@Component({
  selector: 'app-admin-sidebar',
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, TranslatePipe],
  templateUrl: './admin-sidebar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full' },
})
export class AdminSidebar {
  private readonly counts = inject(AdminCounts);
  protected readonly language = inject(LanguageService);
  private readonly notifications = inject(AdminOrderNotifications);
  protected count(key: AdminCountKey | 'unreadNotifications'): number | null {
    return key === 'unreadNotifications' ? this.notifications.unread() : this.counts.values()[key];
  }
  protected showCount(key: AdminCountKey | 'unreadNotifications'): boolean {
    return key !== 'unreadNotifications' || (this.notifications.unread() ?? 0) > 0;
  }
  readonly instanceId = input.required<string>();
  readonly navigated = output<void>();
  readonly collapsed = model(false);
  readonly collapsible = input(false);
  protected readonly items = ADMIN_NAVIGATION;
  protected readonly sections = ADMIN_NAVIGATION_SECTIONS;
  private readonly hiddenSections = signal<ReadonlySet<string>>(new Set());
  protected sectionExpanded(key: string): boolean {
    const section = this.sections.find((section) => section.key === key);
    this.navigation();
    const active = section?.items.some(
      (item) =>
        (item.route &&
          this.router.isActive(item.route, {
            paths: 'subset',
            queryParams: 'ignored',
            fragment: 'ignored',
            matrixParams: 'ignored',
          })) ||
        this.activeGroups().has(item.key),
    );
    return !!active || !this.hiddenSections().has(key);
  }
  protected toggleSection(key: string): void {
    this.hiddenSections.update((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  private readonly router = inject(Router);
  private readonly navigation = toSignal(
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)),
  );
  private readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly activeGroups = computed(() => {
    this.navigation();
    return new Set(
      this.items
        .filter((item) =>
          item.children?.some(
            (child) =>
              child.route &&
              this.router.isActive(child.route, {
                paths: 'subset',
                queryParams: 'ignored',
                fragment: 'ignored',
                matrixParams: 'ignored',
              }),
          ),
        )
        .map((item) => item.key),
    );
  });
  protected isExpanded(item: AdminNavigationItem): boolean {
    return this.expanded().has(item.key) || this.activeGroups().has(item.key);
  }
  protected toggle(item: AdminNavigationItem): void {
    const wasCollapsed = this.collapsed();
    if (wasCollapsed) this.collapsed.set(false);
    this.expanded.update((current) => {
      const next = new Set(current);
      if (!wasCollapsed && next.has(item.key)) next.delete(item.key);
      else next.add(item.key);
      return next;
    });
  }
}

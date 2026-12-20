import { NgTemplateOutlet } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AutoFocus } from 'primeng/autofocus';
import { Drawer } from 'primeng/drawer';
import { AppLanguage, LanguageService } from '../../services/language.service';
import { NavigationPromo, NavigationPromoContent } from '../navigation-promo/navigation-promo';
import { CurrencySwitcher } from '../currency-switcher/currency-switcher';

export interface NavbarLink {
  label: string;
  route?: string;
  queryParams?: Readonly<Record<string, readonly string[]>>;
  children?: readonly NavbarLink[];
}

export interface NavbarGroup {
  label: string;
  sections: readonly { label: string; links: readonly NavbarLink[] }[];
}

export interface NavbarAction extends NavbarLink {
  count?: number;
  icon: 'search' | 'account' | 'heart' | 'bag';
  inMobileMenu?: boolean;
  opensDialog?: boolean;
  onSelect?: (trigger: HTMLButtonElement) => void;
}

@Component({
  selector: 'app-navbar',
  imports: [
    AutoFocus,
    Drawer,
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    TranslatePipe,
    NavigationPromo,
    CurrencySwitcher,
  ],
  templateUrl: './navbar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'dismissOutside($event)',
    '(focusout)': 'dismissWhenFocusLeaves($event)',
    '(keydown.escape)': 'dismissWithEscape($event)',
  },
})
export class Navbar {
  readonly signedIn = input(false);
  readonly signingOut = input(false);
  readonly signOutRequested = output<void>();
  readonly brand = input.required<{
    nameKey: string;
    home: string;
  }>();
  readonly links = input.required<readonly (NavbarLink | NavbarGroup)[]>();
  readonly actions = input.required<readonly NavbarAction[]>();
  readonly navigationId = input('primary-navigation');
  readonly mobileSupportLinks = input<readonly NavbarLink[]>([]);
  readonly promos = input<readonly NavigationPromoContent[]>([]);
  protected readonly desktopPromoSlots = computed(() =>
    ['featured', 'secondary'].map(
      (placement) => this.promos().find((promo) => promo.placement === placement) ?? null,
    ),
  );
  protected readonly mobilePromo = computed(() =>
    this.promos().find((promo) => promo.placement === 'mobile'),
  );

  protected readonly languageService = inject(LanguageService);
  protected readonly languages = [
    { code: 'en', label: 'ENG', nameKey: 'COMMON.LANGUAGE_ENGLISH' },
    { code: 'ar', label: 'AR', nameKey: 'COMMON.LANGUAGE_ARABIC' },
  ] satisfies readonly { code: AppLanguage; label: string; nameKey: string }[];
  protected readonly mobileOpen = signal(false);
  protected readonly mobileGroup = signal<string | null>(null);
  protected readonly openGroup = signal<string | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly menuButton = viewChild.required<ElementRef<HTMLButtonElement>>('menuButton');
  private groupButton: HTMLButtonElement | null = null;
  private hoverOpened = false;
  private hoverCloseTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.hoverCloseTimer));
    inject(BreakpointObserver)
      .observe('(min-width: 72rem)')
      .pipe(takeUntilDestroyed())
      .subscribe(({ matches }) => {
        if (matches) {
          this.setMobileOpen(false);
        } else {
          this.closeDesktopGroup();
        }
      });
  }

  protected setMobileOpen(open: boolean): void {
    const wasOpen = this.mobileOpen();
    this.mobileOpen.set(open);
    if (open && !wasOpen) {
      this.mobileGroup.set(this.links().find((link) => 'sections' in link)?.label ?? null);
    }
    if (!open && wasOpen) {
      this.mobileGroup.set(null);
      this.menuButton().nativeElement.focus({ preventScroll: true });
    }
  }

  protected changeLanguage(language: AppLanguage): void {
    void this.languageService.setLanguage(language);
  }

  protected toggleMobileGroup(label: string): void {
    this.mobileGroup.update((current) => (current === label ? null : label));
  }

  protected clickGroup(label: string, button: HTMLButtonElement): void {
    this.cancelHoverClose();
    this.groupButton = button;
    // A menu that the pointer just opened stays open on the first click instead of toggling shut.
    if (this.hoverOpened && this.openGroup() === label) {
      this.hoverOpened = false;
      return;
    }
    this.hoverOpened = false;
    this.openGroup.update((open) => (open === label ? null : label));
  }

  protected hoverGroup(label: string, button: HTMLButtonElement, event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    this.cancelHoverClose();
    if (this.openGroup() === label) return;
    this.groupButton = button;
    this.hoverOpened = true;
    this.openGroup.set(label);
  }

  protected leaveGroup(label: string, event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || this.openGroup() !== label) return;
    this.cancelHoverClose();
    this.hoverCloseTimer = setTimeout(() => {
      if (this.openGroup() === label) this.closeDesktopGroup();
    }, 180);
  }

  private cancelHoverClose(): void {
    clearTimeout(this.hoverCloseTimer);
    this.hoverCloseTimer = undefined;
  }

  protected close(): void {
    this.setMobileOpen(false);
    this.closeDesktopGroup();
  }

  private closeDesktopGroup(): void {
    this.cancelHoverClose();
    this.hoverOpened = false;
    this.openGroup.set(null);
    this.groupButton = null;
  }

  protected dismissOutside(event: PointerEvent): void {
    if (!event.composedPath().includes(this.host.nativeElement)) {
      this.closeDesktopGroup();
    }
  }

  protected dismissWhenFocusLeaves(event: FocusEvent): void {
    if (
      event.relatedTarget instanceof Node &&
      !this.host.nativeElement.contains(event.relatedTarget)
    ) {
      this.closeDesktopGroup();
    }
  }

  protected dismissWithEscape(event: Event): void {
    if (this.openGroup()) {
      event.preventDefault();
      this.groupButton?.focus();
      this.closeDesktopGroup();
    }
  }
}

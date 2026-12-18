import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AutoFocus } from 'primeng/autofocus';
import { Drawer } from 'primeng/drawer';
import { CartState } from '../cart-state';
import { BagItems } from '../bag-items/bag-items';
import { LanguageService } from '../../../shared/services/language.service';
import { DisplayCurrency } from '../../../shared/services/display-currency.service';
@Component({
  selector: 'app-shopping-bag',
  imports: [AutoFocus, Drawer, RouterLink, TranslatePipe, BagItems],
  templateUrl: './shopping-bag.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingBag {
  readonly collectionRoute = input<string>('/shop');
  protected readonly bag = inject(CartState);
  protected readonly currency = inject(DisplayCurrency);
  private readonly document = inject(DOCUMENT);
  private readonly language = inject(LanguageService);
  protected readonly direction = this.language.direction;
  protected readonly emptyCount = computed(() => this.language.formatInteger(this.bag.count()));
  protected readonly visible = signal(false);
  protected readonly drawerAttributes = {
    root: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'shopping-bag-title' },
  };
  private trigger: HTMLElement | null = null;
  constructor() {
    effect(() => {
      if (!this.bag.openRequested()) return;
      untracked(() => {
        this.bag.openRequested.set(false);
        const active = this.document.activeElement;
        this.open(active instanceof HTMLElement ? active : null);
      });
    });
  }
  open(trigger: HTMLElement | null): void {
    this.trigger = trigger;
    this.visible.set(true);
  }
  protected setVisible(visible: boolean): void {
    this.visible.set(visible);
    if (!visible) {
      this.trigger?.focus({ preventScroll: true });
      this.trigger = null;
    }
  }
}

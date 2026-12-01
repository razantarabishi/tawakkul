import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AutoFocus } from 'primeng/autofocus';
import { Dialog } from 'primeng/dialog';
import { NavbarLink } from '../../shared/components/navbar/navbar';

export interface SearchPreviewItem {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string;
  readonly priceText: string;
  readonly route: string;
}

@Component({
  selector: 'app-search-overlay',
  imports: [AutoFocus, Dialog, ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './search-overlay.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchOverlay {
  readonly collections = input<readonly NavbarLink[]>([]);
  readonly trendingItems = input<readonly SearchPreviewItem[]>([]);

  protected readonly visible = signal(false);
  protected readonly recentSearches = signal<readonly string[]>([]);
  protected readonly submitted = signal(false);
  protected readonly query = new FormControl('', { nonNullable: true });
  protected readonly suggestions = ['SET', 'HOODIE', 'SPORT', 'COAT', 'SCARF', 'SWIM'];
  protected readonly emptySlots = [0, 1, 2, 3];
  protected readonly dialogAttributes = { root: { 'aria-labelledby': 'storefront-search-title' } };
  private readonly translate = inject(TranslateService);
  private trigger: HTMLButtonElement | null = null;

  open(trigger: HTMLButtonElement): void {
    this.trigger = trigger;
    this.submitted.set(false);
    this.visible.set(true);
  }

  protected setVisible(visible: boolean): void {
    this.visible.set(visible);
  }

  protected restoreFocus(): void {
    this.trigger?.focus({ preventScroll: true });
    this.trigger = null;
  }

  protected selectSuggestion(key: string): void {
    const translation: unknown = this.translate.instant(key);
    if (typeof translation === 'string') {
      this.search(translation);
    }
  }

  protected search(term = this.query.value): void {
    const query = term.trim().slice(0, 120);
    this.query.setValue(query);
    if (!query) {
      this.submitted.set(false);
      return;
    }
    this.recentSearches.update((recent) =>
      [
        query,
        ...recent.filter((entry) => entry.toLocaleLowerCase() !== query.toLocaleLowerCase()),
      ].slice(0, 6),
    );
    this.submitted.set(true);
  }
}

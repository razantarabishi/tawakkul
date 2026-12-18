import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  resource,
  signal,
  effect,
  untracked,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AutoFocus } from 'primeng/autofocus';
import { Dialog } from 'primeng/dialog';
import { NavbarLink } from '../../shared/components/navbar/navbar';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, map } from 'rxjs';
import { LanguageService } from '../../shared/services/language.service';
import { DisplayCurrency } from '../../shared/services/display-currency.service';
import { SearchResults, SearchService } from './search.service';
import { CatalogService } from '../catalog/catalog.service';

@Component({
  selector: 'app-search-overlay',
  imports: [AutoFocus, Dialog, ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './search-overlay.html',
  providers: [SearchService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchOverlay {
  readonly collections = input<readonly NavbarLink[]>([]);

  protected readonly visible = signal(false);
  protected readonly recentSearches = signal<readonly string[]>([]);
  protected readonly term = signal('');
  protected readonly language = inject(LanguageService);
  protected readonly currency = inject(DisplayCurrency);
  protected readonly page = signal(1);
  private readonly service = inject(SearchService);
  private readonly previous = signal<{ key: string; page: number; data: SearchResults } | null>(
    null,
  );
  private readonly key = computed(() => JSON.stringify([this.term(), this.language.language()]));
  protected readonly results = resource({
    params: () =>
      this.visible()
        ? {
            term: this.term(),
            language: this.language.language(),
            page: this.page(),
            key: this.key(),
          }
        : undefined,
    loader: async ({ params, abortSignal }) => {
      const previous = untracked(this.previous);
      const data = await this.service.search(
        params.term,
        params.language,
        params.page,
        abortSignal,
      );
      abortSignal.throwIfAborted();
      if (params.page === 1) return data;
      if (previous?.key !== params.key || previous.page !== params.page - 1)
        throw new Error('Missing search page.');
      const ids = new Set(previous.data.items.map((item) => item.id));
      return {
        ...data,
        items: [...previous.data.items, ...data.items.filter((item) => !ids.has(item.id))],
      };
    },
  });
  protected readonly content = computed(() =>
    this.results.hasValue()
      ? this.results.value()
      : this.previous()?.key === this.key()
        ? this.previous()?.data
        : null,
  );
  protected readonly hasMore = computed(
    () => !!this.term() && this.page() < Math.ceil((this.content()?.total ?? 0) / 12),
  );
  protected readonly query = new FormControl('', { nonNullable: true });
  private readonly catalog = inject(CatalogService);
  private readonly categories = resource({
    params: () => (this.visible() ? true : undefined),
    loader: ({ abortSignal }) => this.catalog.categories(abortSignal),
  });
  protected readonly suggestions = computed(() =>
    [
      ...new Set(
        (this.categories.hasValue() ? this.categories.value() : []).map(
          (category) => category.name,
        ),
      ),
    ].slice(0, 6),
  );
  protected readonly emptySlots = [0, 1, 2, 3];
  protected readonly dialogAttributes = { root: { 'aria-labelledby': 'storefront-search-title' } };
  private readonly translate = inject(TranslateService);
  private trigger: HTMLButtonElement | null = null;

  constructor() {
    this.query.valueChanges
      .pipe(
        map((value) => value.trim().replace(/\s+/g, ' ').slice(0, 120)),
        debounceTime(300),
        takeUntilDestroyed(),
      )
      .subscribe((term) => {
        if (term !== this.query.value.trim().replace(/\s+/g, ' ').slice(0, 120)) return;
        if (term === this.term()) return;
        this.page.set(1);
        this.term.set(term);
      });
    effect(() => {
      if (this.results.hasValue())
        this.previous.set({ key: this.key(), page: this.page(), data: this.results.value() });
    });
    effect(() => {
      this.language.language();
      untracked(() => this.page.set(1));
    });
  }

  open(trigger: HTMLButtonElement): void {
    this.trigger = trigger;
    this.page.set(1);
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
    const query = term.trim().replace(/\s+/g, ' ').slice(0, 120);
    this.query.setValue(query, { emitEvent: false });
    this.page.set(1);
    this.term.set(query);
    if (!query) {
      return;
    }
    this.recentSearches.update((recent) =>
      [
        query,
        ...recent.filter((entry) => entry.toLocaleLowerCase() !== query.toLocaleLowerCase()),
      ].slice(0, 6),
    );
  }

  protected loadMore(): void {
    if (this.hasMore() && !this.results.isLoading() && !this.results.error())
      this.page.update((page) => page + 1);
  }
}

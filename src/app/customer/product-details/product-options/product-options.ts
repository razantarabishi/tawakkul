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
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogOption } from '../../catalog/catalog';
import { ProductDetail } from '../../catalog/catalog-content';
@Component({
  selector: 'app-product-options',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './product-options.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductOptions {
  readonly detail = input.required<ProductDetail>();
  readonly idPrefix = input('product');
  private readonly language = inject(LanguageService);
  protected readonly color = signal<string | null>(null);
  protected readonly size = signal<string | null>(null);
  protected readonly quantity = signal(1);
  protected readonly colors = computed(() => {
    const options = new Map<string, CatalogOption>();
    for (const variant of this.detail().variants)
      if (variant.color) options.set(variant.color.value, variant.color);
    return [...options.values()];
  });
  protected readonly sizes = computed(() => {
    const options = new Map<string, CatalogOption>();
    for (const variant of this.detail().variants)
      if (variant.size) options.set(variant.size.value, variant.size);
    return [...options.values()];
  });
  protected readonly colorLabel = computed(
    () => this.colors().find((option) => option.value === this.color())?.label ?? '',
  );
  protected readonly variant = computed(() =>
    this.detail().variants.find(
      (variant) =>
        (variant.color?.value ?? null) === this.color() &&
        (variant.size?.value ?? null) === this.size(),
    ),
  );
  protected readonly available = computed(
    () =>
      this.variant()?.inStock ??
      this.detail().variants.some(
        (variant) => (variant.color?.value ?? null) === this.color() && variant.inStock,
      ),
  );
  protected readonly price = computed(() => {
    const variants = this.detail().variants.filter(
      (variant) => (variant.color?.value ?? null) === this.color(),
    );
    const price =
      this.variant()?.price ??
      (variants.length
        ? Math.min(...variants.map((variant) => variant.price))
        : this.detail().product.price);
    return new Intl.NumberFormat(this.language.language(), {
      style: 'currency',
      currency: this.detail().product.currency,
    }).format(price);
  });
  protected readonly formattedQuantity = computed(() =>
    this.language.formatInteger(this.quantity()),
  );
  constructor() {
    effect(() => {
      const first = this.detail().variants[0];
      untracked(() => {
        this.color.set(first?.color?.value ?? null);
        this.size.set(null);
        this.quantity.set(1);
      });
    });
  }
  protected selectColor(value: string): void {
    this.color.set(value);
    if (
      this.size() &&
      !this.detail().variants.some(
        (variant) =>
          variant.color?.value === value && variant.size?.value === this.size() && variant.inStock,
      )
    )
      this.size.set(null);
  }
  protected sizeAvailable(value: string): boolean {
    return this.detail().variants.some(
      (variant) =>
        (variant.color?.value ?? null) === this.color() &&
        variant.size?.value === value &&
        variant.inStock,
    );
  }
  protected changeQuantity(delta: number): void {
    this.quantity.update((value) => Math.max(1, Math.min(99, value + delta)));
  }
}

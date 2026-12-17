import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { CustomSize } from '../custom-size/custom-size';
import { isCustomSize, MEASUREMENTS, Tailoring } from '../../../shared/models/tailoring';
import { CartState } from '../../cart/cart-state';
import { NotificationService } from '../../../shared/services/notification.service';
import { DOCUMENT } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogOption } from '../../catalog/catalog';
import { ProductDetail, ProductVariant } from '../../catalog/catalog-content';
@Component({
  selector: 'app-product-options',
  imports: [RouterLink, TranslatePipe, CustomSize],
  templateUrl: './product-options.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductOptions {
  readonly detail = input.required<ProductDetail>();
  readonly idPrefix = input('product');
  /** Position of the chosen colour, so the gallery can show the image in the same position. */
  readonly colorSelected = output<number>();
  /** Colour position chosen elsewhere (e.g. a gallery thumbnail); ignored when no colour sits there. */
  readonly activeColor = input<number | null>(null);
  private readonly bag = inject(CartState);
  private readonly document = inject(DOCUMENT);
  private modalTrigger: HTMLElement | null = null;
  protected openCustom(): void {
    const active = this.document.activeElement;
    this.modalTrigger = active instanceof HTMLElement ? active : null;
    this.modal.set(true);
  }
  protected closeCustom(): void {
    this.modal.set(false);
    this.modalTrigger?.focus({ preventScroll: true });
    this.modalTrigger = null;
  }
  private readonly notifications = inject(NotificationService);
  protected readonly tailoring = signal<Tailoring | null>(null);
  protected readonly modal = signal(false);
  protected readonly fields = MEASUREMENTS;
  protected readonly custom = signal(false);
  protected selectCustom(): void {
    this.custom.set(true);
    this.size.set(null);
    this.openCustom();
  }
  protected readonly canAdd = computed(
    () =>
      !this.bag.pending() && !!this.variant()?.inStock && (!this.custom() || !!this.tailoring()),
  );
  protected selectSize(value: string): void {
    this.custom.set(false);
    this.size.set(value);
  }
  protected saveTailoring(value: Tailoring): void {
    this.tailoring.set(value);
    this.closeCustom();
  }
  protected add(): void {
    const variant = this.variant();
    if (!variant || !this.canAdd()) return;
    if (
      !this.bag.add(
        this.detail().product,
        variant,
        this.quantity(),
        this.custom() ? this.tailoring() : null,
      )
    ) {
      this.notifications.error('TAILOR.BAG_LIMIT');
      return;
    }
    this.notifications.success('TAILOR.ADDED');
  }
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
      if (variant.size && !isCustomSize(variant.size.label))
        options.set(variant.size.value, variant.size);
    return [...options.values()];
  });
  protected readonly colorLabel = computed(
    () => this.colors().find((option) => option.value === this.color())?.label ?? '',
  );
  // Prefer an explicitly priced custom variant. Otherwise a custom request uses
  // a real available variant of the selected colour as its catalogue reference.
  protected readonly customVariant = computed<ProductVariant | undefined>(() => {
    const variants = this.detail().variants.filter(
      (variant) => (variant.color?.value ?? null) === this.color(),
    );
    return (
      variants.find((variant) => isCustomSize(variant.size?.label ?? '')) ??
      [...variants].sort(
        (a, b) =>
          Number(b.inStock) - Number(a.inStock) || a.price - b.price || a.id.localeCompare(b.id),
      )[0]
    );
  });
  protected readonly variant = computed(() =>
    this.custom()
      ? this.customVariant()
      : this.detail().variants.find(
          (variant) =>
            (variant.color?.value ?? null) === this.color() &&
            (variant.size?.value ?? null) === this.size() &&
            !isCustomSize(variant.size?.label ?? ''),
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
      const index = this.activeColor();
      untracked(() => {
        const option = index === null ? undefined : this.colors()[index];
        if (option && option.value !== this.color()) this.selectColor(option.value);
      });
    });
    effect(() => {
      const first = this.detail().variants[0];
      untracked(() => {
        this.color.set(first?.color?.value ?? null);
        this.size.set(null);
        this.custom.set(false);
        this.quantity.set(1);
        this.tailoring.set(null);
        this.modal.set(false);
      });
    });
  }
  protected selectColor(value: string): void {
    this.color.set(value);
    this.colorSelected.emit(this.colors().findIndex((option) => option.value === value));
    if (
      !this.custom() &&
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

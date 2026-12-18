import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  resource,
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
import { DisplayCurrency } from '../../../shared/services/display-currency.service';
import { CatalogOption } from '../../catalog/catalog';
import {
  ProductDetail,
  productGallery,
  ProductImage,
  ProductVariant,
} from '../../catalog/catalog-content';
import { DialogModule } from 'primeng/dialog';
@Component({
  selector: 'app-product-options',
  imports: [RouterLink, TranslatePipe, CustomSize, DialogModule],
  templateUrl: './product-options.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductOptions {
  readonly detail = input.required<ProductDetail>();
  readonly idPrefix = input('product');
  /** Position of the chosen colour, so the gallery can show the image in the same position. */
  readonly colorSelected = output<number>();
  /** Emits after the item was added to the bag (e.g. so a quick view can close). */
  readonly added = output<void>();
  /** Colour position chosen elsewhere (e.g. a gallery thumbnail); ignored when no colour sits there. */
  readonly activeColor = input<number | null>(null);
  /** Matches the gallery's editorial (cover-first) ordering, so the bag photo matches too. */
  readonly editorial = input(false);
  /**
   * Image the gallery shows for the selected colour (same position as the colour),
   * falling back to the first gallery image as the gallery does.
   */
  private readonly colorImage = computed(
    () => this.imageFor(this.color())?.url ?? this.detail().product.imageUrl,
  );
  private readonly gallery = computed(() => {
    const { images, product } = this.detail();
    return productGallery(images, product.imageUrl, product.name, this.editorial());
  });
  private imageFor(value: string | null): ProductImage | null {
    const gallery = this.gallery();
    const index = this.colors().findIndex((option) => option.value === value);
    return gallery[index] ?? gallery[0] ?? null;
  }
  /** Colour previewed in the colour modal; null while the modal is closed. */
  protected readonly preview = signal<string | null>(null);
  protected readonly previewLabel = computed(
    () => this.colors().find((option) => option.value === this.preview())?.label ?? '',
  );
  protected readonly previewImage = computed(() => {
    const value = this.preview();
    return value === null ? null : this.imageFor(value);
  });
  /** True when no size of the previewed colour can be bought right now. */
  protected readonly previewSoldOut = computed(() => {
    const value = this.preview();
    return (
      value !== null &&
      !this.detail().variants.some(
        (variant) => (variant.color?.value ?? null) === value && this.inStock(variant),
      )
    );
  });
  private previewTrigger: HTMLElement | null = null;
  protected openPreview(value: string): void {
    const active = this.document.activeElement;
    this.previewTrigger = active instanceof HTMLElement ? active : null;
    this.preview.set(value);
  }
  /** Applies the previewed colour to the page (gallery, sizes and stock follow it). */
  protected confirmPreview(): void {
    const value = this.preview();
    this.preview.set(null);
    if (value !== null && value !== this.color()) this.selectColor(value);
  }
  protected restorePreviewFocus(): void {
    this.previewTrigger?.focus({ preventScroll: true });
    this.previewTrigger = null;
  }
  private readonly bag = inject(CartState);
  private readonly currency = inject(DisplayCurrency);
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
  protected readonly canAdd = computed(() => {
    const variant = this.variant();
    return (
      !this.bag.pending() &&
      !!variant &&
      this.inStock(variant) &&
      (!this.custom() || !!this.tailoring())
    );
  });
  protected selectSize(value: string): void {
    this.custom.set(false);
    this.size.set(value);
  }
  protected saveTailoring(value: Tailoring): void {
    this.tailoring.set(value);
    this.closeCustom();
  }
  protected async add(): Promise<void> {
    const variant = this.variant();
    if (!variant || !this.canAdd()) return;
    const result = await this.bag.add(
      this.detail().product,
      variant,
      this.quantity(),
      this.custom() ? this.tailoring() : null,
      this.colorImage(),
    );
    if (result === 'ADDED') {
      this.notifications.success('TAILOR.ADDED');
      this.added.emit();
    } else if (result === 'LIMIT') this.notifications.error('TAILOR.BAG_LIMIT');
    else if (result === 'STOCK') {
      this.notifications.error('TAILOR.STOCK_LIMIT');
      // Another order may have sold this colour/size out: show its current state.
      this.live.reload();
    } else this.notifications.error('TAILOR.CHECK_ERROR');
  }
  /**
   * Live availability of each colour/size, read when the product opens. The product
   * response itself may be cached for a short time; this keeps sold-out and restocked
   * sizes accurate. The server still enforces the quantity on add and at checkout.
   */
  private readonly live = resource({
    params: () => this.detail().product.id,
    loader: ({ params, abortSignal }) => this.bag.availability(params, abortSignal),
  });
  private inStock(variant: ProductVariant): boolean {
    const live = this.live.hasValue() ? this.live.value().get(variant.id) : undefined;
    return live ?? variant.inStock;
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
  /** Sizes offered in the selected colour; each is available or sold out on its own stock. */
  protected readonly sizes = computed(() => {
    const options = new Map<string, CatalogOption>();
    for (const variant of this.detail().variants)
      if (
        variant.size &&
        !isCustomSize(variant.size.label) &&
        (variant.color?.value ?? null) === this.color()
      )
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
          Number(this.inStock(b)) - Number(this.inStock(a)) ||
          a.price - b.price ||
          a.id.localeCompare(b.id),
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
  /** Exact colour + size availability once a size is chosen; otherwise any size of the colour. */
  protected readonly available = computed(() => {
    const selected = this.variant();
    return selected
      ? this.inStock(selected)
      : this.detail().variants.some(
          (variant) => (variant.color?.value ?? null) === this.color() && this.inStock(variant),
        );
  });
  protected readonly customAvailable = computed(() => {
    const variant = this.customVariant();
    return !!variant && this.inStock(variant);
  });
  protected readonly price = computed(() => {
    const variants = this.detail().variants.filter(
      (variant) => (variant.color?.value ?? null) === this.color(),
    );
    const price =
      this.variant()?.price ??
      (variants.length
        ? Math.min(...variants.map((variant) => variant.price))
        : this.detail().product.price);
    return this.currency.format(price, this.detail().product.currency);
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
      // A selected size that is now sold out can no longer be added.
      const selected = this.variant();
      if (selected && !this.custom() && !this.inStock(selected))
        untracked(() => this.size.set(null));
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
          variant.color?.value === value &&
          variant.size?.value === this.size() &&
          this.inStock(variant),
      )
    )
      this.size.set(null);
  }
  protected sizeAvailable(value: string): boolean {
    return this.detail().variants.some(
      (variant) =>
        (variant.color?.value ?? null) === this.color() &&
        variant.size?.value === value &&
        this.inStock(variant),
    );
  }
  protected changeQuantity(delta: number): void {
    this.quantity.update((value) => Math.max(1, Math.min(99, value + delta)));
  }
}

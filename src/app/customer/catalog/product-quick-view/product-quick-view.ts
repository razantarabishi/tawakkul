import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  resource,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { LanguageService } from '../../../shared/services/language.service';
import { DisplayCurrency } from '../../../shared/services/display-currency.service';
import { CatalogProduct } from '../catalog';
import { CatalogService } from '../catalog.service';
import { ProductOptions } from '../../product-details/product-options/product-options';
@Component({
  selector: 'app-product-quick-view',
  imports: [RouterLink, TranslatePipe, DialogModule, ProductOptions],
  providers: [CatalogService],
  templateUrl: './product-quick-view.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductQuickView {
  readonly product = input<CatalogProduct | null>(null);
  readonly collection = input<'kids' | null>(null);
  readonly closed = output<void>();
  readonly hidden = output<void>();
  private readonly language = inject(LanguageService);
  private readonly service = inject(CatalogService);
  private readonly currency = inject(DisplayCurrency);
  protected readonly imageIndex = signal(0);
  protected readonly detail = resource({
    params: () => {
      const product = this.product();
      return product
        ? { reference: product.slug ?? product.id, language: this.language.language() }
        : undefined;
    },
    loader: ({ params, abortSignal }) =>
      this.service.product(params.reference, params.language, abortSignal),
  });
  protected readonly imageUrl = computed(
    () =>
      (this.detail.hasValue() ? this.detail.value()?.images[this.imageIndex()]?.url : null) ??
      this.product()?.imageUrl ??
      null,
  );
  protected readonly price = computed(() => {
    const product = this.product();
    return product ? this.currency.format(product.price, product.currency) : '';
  });
  protected readonly attributes = {
    title: { class: 'sr-only' },
    header: { class: 'sticky top-0 z-10 !justify-end !bg-white !px-5 !py-4 sm:!px-8', dir: 'ltr' },
    content: { class: '!px-5 !pb-8 sm:!px-8' },
  };
  constructor() {
    effect(() => {
      this.product();
      this.imageIndex.set(0);
    });
  }
  /** Colours map to images by position (as on the product page): show the chosen colour's photo. */
  protected showColorImage(index: number): void {
    const images = this.detail.hasValue() ? (this.detail.value()?.images ?? []) : [];
    this.imageIndex.set(index >= 0 && index < images.length ? index : 0);
  }
}

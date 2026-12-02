import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogService } from '../../catalog/catalog.service';
import { CatalogProduct } from '../../catalog/catalog';
import { ProductCard } from '../../catalog/product-card/product-card';
import { ProductQuickView } from '../../catalog/product-quick-view/product-quick-view';
import { ProductGallery } from '../product-gallery/product-gallery';
import { ProductOptions } from '../product-options/product-options';
@Component({
  selector: 'app-product-details',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCard,
    ProductQuickView,
    ProductGallery,
    ProductOptions,
  ],
  providers: [CatalogService],
  templateUrl: './product-details.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDetails {
  protected readonly language = inject(LanguageService);
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(CatalogService);
  private readonly document = inject(DOCUMENT);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly content = resource({
    params: () => ({ slug: this.params().get('slug') ?? '', language: this.language.language() }),
    loader: ({ params, abortSignal }) =>
      this.service.product(params.slug, params.language, abortSignal),
  });
  protected readonly information = computed(() =>
    this.content.hasValue()
      ? (this.content.value()?.sections.filter((section) => section.kind === 'information') ?? [])
      : [],
  );
  protected readonly design = computed(() =>
    this.content.hasValue()
      ? (this.content.value()?.sections.filter((section) => section.kind === 'design') ?? [])
      : [],
  );
  protected readonly preview = signal<CatalogProduct | null>(null);
  private trigger: HTMLElement | null = null;
  protected openPreview(product: CatalogProduct): void {
    const active = this.document.activeElement;
    this.trigger = active instanceof HTMLElement ? active : null;
    this.preview.set(product);
  }
  protected restoreFocus(): void {
    this.trigger?.focus({ preventScroll: true });
    this.trigger = null;
  }
}

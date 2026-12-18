import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  resource,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogService } from '../../catalog/catalog.service';
import { CatalogOption, CatalogProduct } from '../../catalog/catalog';
import { ProductCard } from '../../catalog/product-card/product-card';
import { ProductQuickView } from '../../catalog/product-quick-view/product-quick-view';
import { ProductGallery } from '../product-gallery/product-gallery';
import { ProductOptions } from '../product-options/product-options';
import { HomeAnnotatedImage } from '../../home/home-annotated-image/home-annotated-image';

interface ProductInformationRow {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly link: string | null;
}

@Component({
  selector: 'app-product-details',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCard,
    ProductQuickView,
    ProductGallery,
    ProductOptions,
    HomeAnnotatedImage,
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
  private readonly translate = inject(TranslateService);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected readonly content = resource({
    params: () => ({ slug: this.params().get('slug') ?? '', language: this.language.language() }),
    loader: ({ params, abortSignal }) =>
      this.service.product(params.slug, params.language, abortSignal),
  });
  /** Position of the selected colour; resets to the first colour for each product. */
  protected readonly colorIndex = linkedSignal({
    source: () => (this.content.hasValue() ? this.content.value() : null),
    computation: () => 0,
  });
  /** Colours in the same order as the colour selector, for the gallery lightbox. */
  protected readonly colors = computed(() => {
    const options = new Map<string, CatalogOption>();
    for (const variant of this.content.hasValue() ? (this.content.value()?.variants ?? []) : [])
      if (variant.color) options.set(variant.color.value, variant.color);
    return [...options.values()];
  });
  protected readonly information = computed(() => {
    this.language.language();
    const detail = this.content.hasValue() ? this.content.value() : null;
    if (!detail) return [];
    const information = detail.information.map(({ key, body }) => ({
      id: key,
      title: this.translate.instant('PRODUCT_INFORMATION.' + key.toUpperCase()),
      body,
      link: key === 'fit' ? '/size-guide' : key === 'shipping' ? '/shipping-returns' : null,
    }));
    const titles = new Set(information.map(({ title }) => title.trim().toLowerCase()));
    const existing = detail.sections
      .filter(
        (section) =>
          section.kind === 'information' &&
          section.body.trim() &&
          !titles.has(section.title.trim().toLowerCase()),
      )
      .map(({ id, title, body }) => ({ id, title, body, link: null }));
    const rows: ProductInformationRow[] = [...information, ...existing];
    const shippingTitle = this.translate.instant('PRODUCT_INFORMATION.SHIPPING');
    if (!rows.some(({ title }) => title.trim().toLowerCase() === shippingTitle.toLowerCase())) {
      rows.push({
        id: 'shipping-policy',
        title: shippingTitle,
        body: '',
        link: '/shipping-returns',
      });
    }
    return rows;
  });
  protected readonly kidsView = computed(() => {
    const detail = this.content.hasValue() ? this.content.value() : null;
    return (
      detail?.collection?.route === '/kids' ||
      (!!detail?.kids && this.query().get('collection') === 'kids')
    );
  });
  protected readonly collection = computed(() => {
    const detail = this.content.hasValue() ? this.content.value() : null;
    return this.kidsView() && detail?.kids
      ? { route: '/kids', title: detail.kids.title }
      : (detail?.collection ?? null);
  });
  protected readonly editorial = computed(() =>
    this.content.hasValue() ? this.content.value()?.editorial : null,
  );
  protected readonly related = computed(() => {
    const detail = this.content.hasValue() ? this.content.value() : null;
    return (this.kidsView() ? detail?.kids?.related : undefined) ?? detail?.related ?? [];
  });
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

import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ImagePlaceholder } from '../../shared/components/image-placeholder/image-placeholder';
import { LanguageService } from '../../shared/services/language.service';
import { CatalogProduct, EMPTY_SELECTION } from '../catalog/catalog';
import { CatalogService } from '../catalog/catalog.service';
import { ProductCard } from '../catalog/product-card/product-card';
import { ProductQuickView } from '../catalog/product-quick-view/product-quick-view';
import { KidsContentService } from './kids-content.service';

@Component({
  selector: 'app-kids',
  imports: [ImagePlaceholder, ProductCard, ProductQuickView, RouterLink, TranslatePipe],
  templateUrl: './kids.html',
  providers: [KidsContentService, CatalogService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Kids {
  protected readonly language = inject(LanguageService);
  private readonly contentService = inject(KidsContentService);
  private readonly catalogService = inject(CatalogService);
  private readonly document = inject(DOCUMENT);
  private previewTrigger: HTMLElement | null = null;
  protected readonly preview = signal<CatalogProduct | null>(null);
  protected readonly productPage = signal(1);
  protected readonly content = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.contentService.load(params, abortSignal),
  });
  protected readonly catalog = resource({
    params: () =>
      this.content.hasValue() && this.content.value()
        ? { language: this.language.language(), page: this.productPage() }
        : undefined,
    loader: ({ params, abortSignal }) =>
      this.catalogService.load(
        'kids',
        params.language,
        EMPTY_SELECTION,
        'featured',
        params.page,
        abortSignal,
      ),
  });

  protected changePage(page: number, heading: HTMLElement): void {
    this.productPage.set(page);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView();
  }

  protected openPreview(product: CatalogProduct): void {
    const active = this.document.activeElement;
    this.previewTrigger = active instanceof HTMLElement ? active : null;
    this.preview.set(product);
  }

  protected restorePreviewFocus(): void {
    this.previewTrigger?.focus({ preventScroll: true });
    this.previewTrigger = null;
  }
}

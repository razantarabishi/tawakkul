import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../shared/services/language.service';
import { CatalogProduct } from '../catalog/catalog';
import { ProductCard } from '../catalog/product-card/product-card';
import { ProductQuickView } from '../catalog/product-quick-view/product-quick-view';
import { HomeContentService } from './home-content.service';
import { HomeSection } from './home-content';
import { HomeHeading } from './home-heading/home-heading';
import { HomeImage } from './home-image/home-image';
import { HomeAnnotatedImage } from './home-annotated-image/home-annotated-image';
import { HomeFabric } from './home-fabric/home-fabric';
import { NewsletterForm } from '../../shared/components/newsletter-form/newsletter-form';

@Component({
  selector: 'app-home',
  imports: [
    TranslatePipe,
    RouterLink,
    ProductCard,
    ProductQuickView,
    HomeHeading,
    HomeImage,
    HomeAnnotatedImage,
    HomeFabric,
    NewsletterForm,
  ],
  providers: [HomeContentService],
  templateUrl: './home.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  protected readonly language = inject(LanguageService);
  private readonly service = inject(HomeContentService);
  private readonly document = inject(DOCUMENT);
  protected readonly content = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  protected readonly quickView = signal<CatalogProduct | null>(null);
  private quickViewTrigger: HTMLElement | null = null;
  protected media(section: HomeSection, slot: string) {
    return section.media.find((media) => media.slot === slot);
  }
  protected openProduct(product: CatalogProduct): void {
    const active = this.document.activeElement;
    this.quickViewTrigger = active instanceof HTMLElement ? active : null;
    this.quickView.set(product);
  }
  protected restoreFocus(): void {
    this.quickViewTrigger?.focus({ preventScroll: true });
  }
}
